export interface Post {
  id: string
  title: string
  content: string
  date: string
  tags: string[]
  excerpt: string
  arxiv?: string
  github?: string
  journal?: string
  image?: string
  // A post written as its own page: the path of its article file in public/.
  // The page loads it, and the script beside it (same name, .js), in place of the Markdown.
  article?: string
}
