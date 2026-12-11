import { NewsItem } from 'src/types'

// The headlines of the homepage's news box, shown in this order: put the most
// important first. To announce something, add a line here; a blog post gets a
// line too, with its page as `href`.
//
// `href` is optional: a page of the site ("/blog/practice-mode") or a full URL.
export const NEWS_ITEMS: NewsItem[] = [
  {
    date: '2026-12-10',
    title: 'World Championship Game 13, through Maia’s eyes',
    description:
      'Javokhir Sindarov is the 19th World Chess Champion! Facing 54% winning chances for Gukesh after 56…Qe4+?, he found a string of only moves to hold the draw and clinch the title 7½–5½.',
    href: '/blog/wch-game-13',
  },
  {
    date: '2026-12-08',
    title: 'World Championship Game 12, through Maia’s eyes',
    description:
      'Gukesh’s king walk cost him a level Petroff, and Sindarov finished with the queen sacrifice 33…Qe2+!! He leads 7–5 with two games left.',
    href: '/blog/wch-game-12',
  },
  {
    date: '2026-12-07',
    title: 'World Championship Game 11, through Maia’s eyes',
    description:
      'Sindarov’s 54.Rc4?? cost him a drawn rook ending, and Gukesh won his first game of the match. Sindarov leads 6–5.',
    href: '/blog/wch-game-11',
  },
  {
    date: '2026-12-06',
    title: 'World Championship Game 10, through Maia’s eyes',
    description:
      'Maia gave Gukesh 43% to win, his best chance of the match. He let it slip, then found the only move with 90 seconds left to hold the draw.',
    href: '/blog/wch-game-10',
  },
  {
    date: '2026-12-04',
    title: 'World Championship Game 9, through Maia’s eyes',
    description:
      'Maia gave Sindarov 82% to win on move 22, but he let it slip in time trouble and Gukesh held a wild, fighting draw.',
    href: '/blog/wch-game-9',
  },
  {
    date: '2026-12-03',
    title: 'World Championship Game 8, through Maia’s eyes',
    description:
      'Gukesh castled queenside, a 0.5% move for his own Maia model, and Sindarov’s winning chances leapt from 5% to 42%.',
    href: '/blog/wch-game-8',
  },
  {
    date: '2026-12-02',
    title: 'World Championship Game 7, through Maia’s eyes',
    description:
      'Both players’ winning chances and Stockfish’s evaluation move by move, who predicted each move, Maia or Stockfish, and the five moments of a draw where Maia saw chances for both sides.',
    href: '/blog/wch-game-7',
  },
  {
    date: '2026-11-30',
    title: 'World Championship Game 6, through Maia’s eyes',
    description:
      'Both players’ winning chances and Stockfish’s evaluation move by move, who predicted each move, Maia or Stockfish, and the six moments that decided Sindarov’s second win in a row.',
    href: '/blog/wch-game-6',
  },
  {
    date: '2026-11-29',
    title: 'World Championship Game 5, through Maia’s eyes',
    description:
      'Both players’ winning chances move by move, who predicted each move, Maia or Stockfish, and the five moments that decided Sindarov’s win.',
    href: '/blog/wch-game-5',
  },
  {
    date: '2026-11-28',
    title: 'World Championship Game 4, through Maia’s eyes',
    description:
      'Both players’ winning chances move by move, who predicted each move, Maia or Stockfish, and the five moments that shaped the draw.',
    href: '/blog/wch-game-4',
  },
  {
    date: '2026-11-26',
    title:
      'Maia Challenges: play key positions from the World Championship against Maia',
    description:
      'One position from each game of the match. Pick a Maia level from 600 to 2600, play it out, and see how everyone else did.',
    href: '/wch/challenge',
  },
  {
    date: '2026-11-24',
    title:
      'The World Championship starts today: watch Gukesh vs Sindarov live with Maia',
    description:
      'Maia models of Gukesh and Sindarov, trained on their past games, predict each move as it\u2019s played. Guess the next move against Maia and Stockfish, and follow both players\u2019 win chances, time usage and blunder risk move by move.',
    href: '/wch',
  },
  {
    date: '2026-11-11',
    title: 'A big update to Maia Chess: what\u2019s new across the site',
    href: '/blog/2026-november-update',
  },
  {
    date: '2026-11-11',
    title: 'Practice mode: play Maia with takebacks and extra time',
    href: '/blog/practice-mode',
  },
  {
    date: '2026-11-11',
    title: 'A faster analysis page, with Stockfish 19',
    href: '/blog/faster-analysis',
  },
  {
    date: '2026-11-11',
    title: 'An improved rating system',
    href: '/blog/rating-system',
  },
  {
    date: '2025-07-10',
    title: 'Introducing Maia Platform v1',
    href: '/blog/platform-v1',
  },
  {
    date: '2024-10-18',
    title: 'Beta Testing Maia Chess v0',
    href: '/blog/platform-v0',
  },
  {
    date: '2020-08-24',
    title: 'Introducing Maia: a Human-Like Chess Engine',
    href: '/blog/maia-v1',
  },
]
