/*
 * Maia's report on each game of the match, once it's written: a blog post with
 * the game's infographic. The game summary on /wch links to it.
 */
export interface GameReport {
  round: number
  /** The blog post ("/blog/wch-game-4"). */
  href: string
  /** Its preview image, 1200x630. */
  image: string
}

export const WCH_REPORTS: GameReport[] = [
  { round: 4, href: '/blog/wch-game-4', image: '/blog/wch-game-4/og.png' },
  { round: 5, href: '/blog/wch-game-5', image: '/blog/wch-game-5/og.png' },
  { round: 6, href: '/blog/wch-game-6', image: '/blog/wch-game-6/og.png' },
  { round: 7, href: '/blog/wch-game-7', image: '/blog/wch-game-7/og.png' },
  { round: 8, href: '/blog/wch-game-8', image: '/blog/wch-game-8/og.png' },
  { round: 9, href: '/blog/wch-game-9', image: '/blog/wch-game-9/og.png' },
  { round: 10, href: '/blog/wch-game-10', image: '/blog/wch-game-10/og.png' },
  { round: 11, href: '/blog/wch-game-11', image: '/blog/wch-game-11/og.png' },
  { round: 12, href: '/blog/wch-game-12', image: '/blog/wch-game-12/og.png' },
  { round: 13, href: '/blog/wch-game-13', image: '/blog/wch-game-13/og.png' },
]

export const reportFor = (round: number | null) =>
  WCH_REPORTS.find((r) => r.round === round) ?? null
