import Head from 'next/head'
import { useEffect, useRef, useState } from 'react'
import Link from 'src/components/Common/Link'
import { useRouter } from 'next/router'
import { GetStaticPaths, GetStaticProps } from 'next'

import { Post } from 'src/types'
import { Markdown } from 'src/components'
import { DiscordIcon } from 'src/components/Common/Icons'
import { DISCORD_URL } from 'src/lib/communityLinks'
import { trackCommunityLinkClicked } from 'src/lib/analytics'
import { usePostReading } from 'src/hooks/usePostReading'
import { getSortedPostsData, getPostData } from 'src/lib/blog/posts'

const OG_IMAGE_URL = 'https://www.maiachess.com/assets/og-maia.png'

interface BlogPostProps {
  post: Post
}

/* A post that is its own page (charts, an explorer, its own styles). Its
   article and script are static files, fetched after the page loads, so the
   page itself stays small and they are cached like any other asset. */
const EmbeddedArticle = ({ id, src }: { id: string; src: string }) => {
  const ref = useRef<HTMLDivElement>(null)
  const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading')

  useEffect(() => {
    let gone = false
    const script = document.createElement('script')
    fetch(src)
      .then((r) => {
        if (!r.ok) throw new Error(String(r.status))
        return r.text()
      })
      .then((html) => {
        if (gone || !ref.current) return
        ref.current.innerHTML = html
        script.src = src.replace(/\.html$/, '.js')
        document.body.appendChild(script)
        setState('ready')
        const target = window.location.hash.slice(1)
        if (target) document.getElementById(target)?.scrollIntoView()
      })
      .catch(() => {
        if (!gone) setState('error')
      })
    return () => {
      gone = true
      script.remove()
    }
  }, [src])

  usePostReading(id, ref, state === 'ready')

  return (
    <>
      {state !== 'ready' && (
        <p className="mx-auto min-h-screen max-w-[1180px] px-6 py-14">
          {state === 'loading'
            ? 'Loading the post…'
            : 'The post could not be loaded. Please reload the page.'}
        </p>
      )}
      <div ref={ref} />
    </>
  )
}

/* A post written in Markdown. */
const MarkdownArticle = ({ id, content }: { id: string; content: string }) => {
  const ref = useRef<HTMLDivElement>(null)
  usePostReading(id, ref)

  return (
    <div
      ref={ref}
      className="prose prose-invert w-full max-w-none leading-relaxed md:prose-lg prose-headings:mb-2 prose-a:text-human-2 hover:prose-a:underline prose-ul:list-inside prose-ul:list-disc prose-img:mb-2 prose-hr:my-8 prose-hr:opacity-20 lg:max-w-[80ch]"
    >
      <div
        className={
          [
            'world-rapid-2026-day-1',
            'world-rapid-2026-day-2',
            'world-rapid-2026-final-day',
          ].includes(id)
            ? '[&_img]:mx-auto [&_img]:w-full [&_img]:max-w-[20rem]'
            : ''
        }
      >
        <Markdown>{content}</Markdown>
      </div>
    </div>
  )
}

const BlogPost = ({ post }: BlogPostProps) => {
  const router = useRouter()

  if (router.isFallback) {
    return <div>Loading...</div>
  }

  // A post can name its own link preview by a path on the site.
  const ogImage = post.image?.startsWith('/')
    ? `https://www.maiachess.com${post.image}`
    : OG_IMAGE_URL

  return (
    <>
      <Head>
        <title>{`${post.title} – Maia Chess`}</title>
        <meta name="description" content={post.excerpt} />

        {/* Open Graph */}
        <meta property="og:title" content={post.title} />
        <meta property="og:description" content={post.excerpt} />
        <meta property="og:type" content="article" />
        <meta
          property="og:url"
          content={`https://www.maiachess.com/blog/${post.id}`}
        />
        <meta key="og:image" property="og:image" content={ogImage} />
        <meta key="og:image:url" property="og:image:url" content={ogImage} />
        <meta
          key="og:image:secure_url"
          property="og:image:secure_url"
          content={ogImage}
        />
        <meta key="og:image:alt" property="og:image:alt" content={post.title} />
        <meta property="og:site_name" content="Maia Chess" />

        {/* Twitter Card */}
        <meta name="twitter:card" content="summary_large_image" />
        <meta name="twitter:title" content={post.title} />
        <meta name="twitter:description" content={post.excerpt} />
        <meta key="twitter:image" name="twitter:image" content={ogImage} />
        <meta
          key="twitter:image:src"
          name="twitter:image:src"
          content={ogImage}
        />
        <meta
          key="twitter:image:alt"
          name="twitter:image:alt"
          content={post.title}
        />

        {/* Article specific */}
        <meta property="article:published_time" content={post.date} />
        <meta property="article:author" content="Maia Chess Team" />
        {post.tags.map((tag, index) => (
          <meta key={index} property="article:tag" content={tag} />
        ))}

        {/* Additional SEO */}
        <meta name="author" content="Maia Chess Team" />
        <meta name="robots" content="index, follow" />
        <link
          rel="canonical"
          href={`https://www.maiachess.com/blog/${post.id}`}
        />
      </Head>
      {post.article ? (
        // A full page in the post's own light colours, under the usual header.
        <div className="relative z-[1] w-full bg-[#f7f5f1] text-[#3b3833]">
          <EmbeddedArticle key={post.id} id={post.id} src={post.article} />
        </div>
      ) : (
        <div className="relative flex h-full flex-col items-center justify-center gap-5 py-[10%] md:py-[2%]">
          <div className="flex max-w-[90%] flex-col items-center justify-center overflow-x-hidden md:max-w-[80ch]">
            <div className="mb-8 flex w-full flex-col gap-2">
              <Link href="/blog">
                <p className="hover:opacity-75">← Go back</p>
              </Link>
              <h1 className="text-2xl font-bold md:text-4xl">{post.title}</h1>
              <div className="flex flex-wrap items-center gap-2 md:gap-4">
                <p>
                  {new Date(post.date).toLocaleDateString('en-US', {
                    month: 'short',
                    day: 'numeric',
                    year: 'numeric',
                    // Post dates are days, parsed as UTC midnight.
                    timeZone: 'UTC',
                  })}
                </p>
                {post.github && (
                  <a
                    href={post.github}
                    target="_blank"
                    rel="noreferrer"
                    className="underline"
                  >
                    GitHub
                  </a>
                )}
                {post.arxiv && (
                  <a
                    href={post.arxiv}
                    target="_blank"
                    rel="noreferrer"
                    className="underline"
                  >
                    arXiv
                  </a>
                )}
                {post.journal && <p>{post.journal}</p>}
              </div>
              <div className="no-scrollbar mt-1 flex items-center gap-2 overflow-x-scroll">
                {post.tags.map((tag, index) => (
                  <div
                    key={index}
                    className="flex items-center justify-center gap-2 rounded bg-glass-strong px-3 py-1 backdrop-blur-md"
                  >
                    <div className="h-1.5 w-1.5 rounded-full bg-human-2" />
                    <p className="select-none whitespace-nowrap text-sm text-secondary">
                      {tag}
                    </p>
                  </div>
                ))}
              </div>
            </div>
            <MarkdownArticle
              key={post.id}
              id={post.id}
              content={post.content}
            />
            <a
              href={DISCORD_URL}
              onClick={() => trackCommunityLinkClicked('discord', 'blog_post')}
              target="_blank"
              rel="noreferrer"
              className="mt-10 flex w-full items-center gap-3 rounded-md border border-glass-border bg-glass px-4 py-3 transition-colors duration-200 hover:bg-glass-strong lg:max-w-[80ch]"
            >
              <span className="flex h-5 w-6 shrink-0 items-center justify-center text-primary/80 [&>svg]:h-full [&>svg]:w-full [&>svg]:fill-current">
                {DiscordIcon}
              </span>
              <span className="flex min-w-0 flex-col">
                <span className="text-sm font-medium text-primary">
                  Talk about this post on Discord
                </span>
                <span className="text-xs text-secondary">
                  Questions, ideas and bug reports are all welcome.
                </span>
              </span>
            </a>
          </div>
        </div>
      )}
    </>
  )
}

export const getStaticPaths: GetStaticPaths = async () => {
  const posts = getSortedPostsData()
  const paths = posts.map((post) => ({
    params: { id: post.id },
  }))

  // Every post is in the repository, so any other id is a 404.
  return { paths, fallback: false }
}

export const getStaticProps: GetStaticProps = async ({ params }) => {
  const post = getPostData(params?.id as string)
  if (!post) return { notFound: true }

  return {
    props: {
      post,
    },
  }
}

export default BlogPost
