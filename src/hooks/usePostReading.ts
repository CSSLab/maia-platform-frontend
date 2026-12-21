import { RefObject, useEffect, useLayoutEffect } from 'react'

import { watchPostReading } from 'src/lib/postReading'

const useIsomorphicLayoutEffect =
  typeof window !== 'undefined' ? useLayoutEffect : useEffect

/**
 * Records how far a blog post is read while it is on the page, from when it is
 * `ready`. A layout effect, so that it ends while the post can still be
 * measured: a plain effect's clean-up runs once the post is gone. For the same
 * reason, give the component a `key` of the post's id.
 */
export const usePostReading = (
  id: string,
  post: RefObject<HTMLElement | null>,
  ready = true,
) => {
  useIsomorphicLayoutEffect(() => {
    if (ready && post.current) return watchPostReading(id, post.current)
  }, [id, post, ready])
}
