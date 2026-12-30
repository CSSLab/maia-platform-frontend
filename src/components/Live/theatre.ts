/*
 * A stream beside the boards: an event's own broadcast, or the link the
 * viewer pastes of a YouTube video, playlist or channel or a Twitch channel, and the page shows that site's own player. Only what
 * is recognised here is ever put in a frame, and the frame's address is built
 * from the video's id or the channel's name, never from the link as typed.
 */

export interface StreamEmbed {
  site: 'YouTube' | 'Twitch'
  /** The player's address, for a frame. */
  src: string
  /** The stream's own page, for a new tab. */
  watch: string
}

const YOUTUBE_ID = /^[\w-]{11}$/
const YOUTUBE_CHANNEL = /^UC[\w-]{22}$/
const YOUTUBE_LIST = /^[\w-]{12,64}$/
const TWITCH_NAME = /^\w{3,25}$/
const TWITCH_VIDEO = /^\d{6,12}$/

/**
 * The player for a pasted link, or null when it is not one we know. `host`
 * is the page's own host name: Twitch plays only inside a page it is told of.
 */
export const streamEmbed = (link: string, host: string): StreamEmbed | null => {
  const text = link.trim()
  if (!text) return null
  let url: URL
  try {
    url = new URL(/^https?:\/\//i.test(text) ? text : `https://${text}`)
  } catch {
    return null
  }
  const site = url.hostname.toLowerCase().replace(/^(www|m)\./, '')
  const parts = url.pathname.split('/').filter(Boolean)

  if (
    site === 'youtu.be' ||
    site === 'youtube.com' ||
    site === 'youtube-nocookie.com'
  ) {
    const id =
      site === 'youtu.be'
        ? parts[0]
        : parts[0] === 'watch'
          ? url.searchParams.get('v')
          : ['live', 'embed', 'shorts'].includes(parts[0] ?? '')
            ? parts[1]
            : null
    if (id && YOUTUBE_ID.test(id))
      return {
        site: 'YouTube',
        src: `https://www.youtube-nocookie.com/embed/${id}`,
        watch: `https://www.youtube.com/watch?v=${id}`,
      }
    // A playlist plays from its first video.
    const list = parts[0] === 'playlist' ? url.searchParams.get('list') : null
    if (list && YOUTUBE_LIST.test(list))
      return {
        site: 'YouTube',
        src: `https://www.youtube.com/embed/videoseries?list=${list}`,
        watch: `https://www.youtube.com/playlist?list=${list}`,
      }
    // A channel by its id: its live streams, the newest first (the one on
    // air or about to be, else the last). YouTube keeps that list for every
    // channel under the channel's id with another prefix; the player for "the
    // channel's live stream" shows an error whenever nothing is on air.
    const channel = parts[0] === 'channel' ? parts[1] : undefined
    if (channel && YOUTUBE_CHANNEL.test(channel))
      return {
        site: 'YouTube',
        src: `https://www.youtube.com/embed/videoseries?list=UULV${channel.slice(2)}`,
        watch: `https://www.youtube.com/channel/${channel}/streams`,
      }
    return null
  }

  if (site === 'twitch.tv' || site === 'player.twitch.tv') {
    const parent = encodeURIComponent(host)
    const video =
      parts[0] === 'videos' ? parts[1] : url.searchParams.get('video')
    const videoId = video?.replace(/^v/, '')
    if (videoId && TWITCH_VIDEO.test(videoId))
      return {
        site: 'Twitch',
        src: `https://player.twitch.tv/?video=v${videoId}&parent=${parent}&autoplay=false`,
        watch: `https://www.twitch.tv/videos/${videoId}`,
      }
    const name =
      site === 'player.twitch.tv'
        ? url.searchParams.get('channel')
        : parts.length === 1
          ? parts[0]
          : null
    if (name && TWITCH_NAME.test(name))
      return {
        site: 'Twitch',
        src: `https://player.twitch.tv/?channel=${name}&parent=${parent}&autoplay=false`,
        watch: `https://www.twitch.tv/${name}`,
      }
    return null
  }

  return null
}

/** A broadcast offered beside an event's boards, by the name on its button. */
export interface StreamSource {
  name: string
  link: string
  /** The links it had before: a viewer who kept one is shown today's. */
  was?: string[]
}

/**
 * The broadcasts offered beside an event's boards, each a channel (the
 * player shows its newest live stream) or one video. The first is shown
 * until the viewer picks another, or pastes a link of their own.
 */
export const EVENT_STREAMS: Record<string, StreamSource[]> = {
  'wrb-2026': [
    {
      // FIDE's commentary show for the day (30 December). Its channel also
      // streams a camera on each top board and lists those first, so the
      // channel's newest live stream is a board camera: this is the show
      // itself, a new video each day.
      name: 'FIDE',
      link: 'https://www.youtube.com/watch?v=ny_njHua2Zw',
      was: [
        'https://www.youtube.com/channel/UC9B47GnzCRFHTT1BIBWvStQ',
        'https://www.youtube.com/watch?v=Ns6UZ07gCu8',
        'https://www.youtube.com/watch?v=nags05nEWSs',
        'https://www.youtube.com/watch?v=0l4ua2QnSM8',
      ],
    },
    {
      // Chess.com's channel for the events it covers.
      name: 'Chess.com',
      link: 'https://www.youtube.com/channel/UCkTCNuQ2mGfW6-SpHpaze_g',
    },
    {
      name: 'ChessBase India',
      link: 'https://www.youtube.com/channel/UCIsEhwBMPkRHsEgqYAPQHsA',
    },
    {
      // Chess.com's Indian channel, which follows the Indian players.
      name: 'Chess.com India',
      link: 'https://www.youtube.com/channel/UCnqNvZFw6EuigqlaiIunMWg',
    },
  ],
}

/** The link a viewer kept, or today's when it is one a broadcast had before. */
export const currentLink = (sources: StreamSource[], kept: string) =>
  sources.find((source) => source.was?.includes(kept))?.link ?? kept

/*
 * The boards on screen, as the address keeps them: the game ids in order,
 * the main board first.
 */

/** The ids asked for that the round has, each once; `fallback` when none is. */
export const screenIds = (
  asked: string | undefined,
  has: (id: string) => boolean,
  fallback: string[],
  most: number,
) => {
  const ids = [...new Set((asked ?? '').split(',').filter(Boolean))].filter(has)
  return (ids.length > 0 ? ids : fallback).slice(0, most)
}

/** The small board `id` and the main one change places. */
export const promote = (ids: string[], id: string) => {
  const at = ids.indexOf(id)
  if (at <= 0) return ids
  const next = [...ids]
  ;[next[0], next[at]] = [next[at], next[0]]
  return next
}

/**
 * Board `id` to the main board: from among the small ones it changes places
 * with the main one; from off the screen it comes on as the main one, the
 * rest moving down (the old main one makes way when the screen is full).
 */
export const makeMain = (ids: string[], id: string, most: number) =>
  ids.includes(id)
    ? promote(ids, id)
    : [id, ...(ids.length < most ? ids : ids.slice(1))]

/** A board put on screen (last) or taken off; the only one stays. */
export const toggleScreen = (ids: string[], id: string, most: number) =>
  ids.includes(id)
    ? ids.length > 1
      ? ids.filter((other) => other !== id)
      : ids
    : ids.length < most
      ? [...ids, id]
      : ids

/*
 * The wall beside the main board: the stream above, the small boards under
 * it, each as large as the room allows.
 */

/**
 * How to lay `n` cards out in a box `w` by `h`: the number to a row that
 * leaves their (square) boards the largest, and that board's side. A card is
 * its board plus `padW` across and `padH` down; `gap` is between cards.
 */
export const fitCards = (
  n: number,
  w: number,
  h: number,
  gap: number,
  padW: number,
  padH: number,
  most: number,
) => {
  let best = { cols: 1, side: 0 }
  for (let cols = 1; cols <= n; cols++) {
    const rows = Math.ceil(n / cols)
    const side = Math.floor(
      Math.min(
        (w - gap * (cols - 1)) / cols - padW,
        (h - gap * (rows - 1)) / rows - padH,
        most,
      ),
    )
    if (side > best.side) best = { cols, side }
  }
  return best
}

/**
 * What a small board's card has around its board, and between cards.
 * `barsH` is what Maia's and Stockfish's bars under a board in play add to
 * `padH`.
 */
export const CARD = { padW: 16, padH: 90, barsH: 16, gap: 4, most: 300 }
/** A small board is no larger than this under a stream, which it shares the wall with. */
const MOST_UNDER_STREAM = 240
/**
 * The wall's row of controls (the streams to switch between, the boards to
 * choose), over the small boards: its height and the gap under it. It is
 * one line where the wall is at least `ROW_FITS` wide, two below that.
 */
const ROW_FITS = 660
const rowUnder = (w: number) => (w >= ROW_FITS ? 34 : 68) + 12

/** The wall: its width, the stream's (0 without one), and the small boards' grid. */
export interface Wall {
  width: number
  videoW: number
  cols: number
  side: number
}

const cardsWidth = (cols: number, side: number) =>
  cols * (side + CARD.padW) + (cols - 1) * CARD.gap

/**
 * The wall for `n` small boards in at most `maxW` by `h`. With a stream it
 * is one block, the stream as wide as the wall, the row of controls, and
 * the boards under it: of
 * the widths that fit, the one that leaves the boards and the stream the
 * largest together (a wider wall is a larger stream over smaller boards).
 * Without one, the boards as large as the box allows.
 */
export const wallFor = (
  maxW: number,
  h: number,
  n: number,
  stream: boolean,
  /** What a card has over and under its board. */
  padH = CARD.padH,
): Wall => {
  const { gap, padW, most } = CARD
  if (!stream) {
    // Wide enough for the row of controls, where there is the room.
    const least = Math.max(0, Math.min(maxW, ROW_FITS))
    if (n === 0) return { width: least, videoW: 0, cols: 1, side: 0 }
    const fit = fitCards(n, maxW, h - rowUnder(maxW), gap, padW, padH, most)
    return {
      width: Math.max(least, cardsWidth(fit.cols, fit.side)),
      videoW: 0,
      ...fit,
    }
  }
  if (n === 0) {
    const videoW = Math.floor(
      Math.max(0, Math.min(maxW, ((h - rowUnder(maxW)) * 16) / 9)),
    )
    return { width: videoW, videoW, cols: 1, side: 0 }
  }
  let best: (Wall & { score: number }) | null = null
  for (let w = Math.min(320, maxW); w <= maxW; w += 2) {
    const boxH = h - (w * 9) / 16 - rowUnder(w)
    const fit = fitCards(n, w, boxH, gap, padW, padH, MOST_UNDER_STREAM)
    if (fit.side < 56) continue
    const score = fit.side * Math.sqrt(w)
    if (!best || score >= best.score)
      best = { score, width: w, videoW: w, ...fit }
  }
  if (best) {
    const { width, videoW, cols, side } = best
    return { width, videoW, cols, side }
  }
  // Too little room for both: the stream alone.
  return wallFor(maxW, h, 0, true, padH)
}

/** The sizes of the theatre's parts around the main board, in a wide window. */
export interface Frame {
  /** Above the theatre's row and under it: the site's header, the page's line. */
  top: number
  /** The page's own padding, left and right together. */
  pad: number
  /** Between the main board's side and the wall. */
  gap: number
  /** The two bars beside the board, with their gaps. */
  bars: number
  /** Around the board with Maia's moves and the chart under it. */
  underAround: number
  /** Around the board with only the chart under it (the moves beside it). */
  besideAround: number
  /** The moves' panel beside the board: its least and most width, and its gap. */
  panelMin: number
  panelMax: number
  panelGap: number
  /** How far under the row's top the wall begins. */
  wallDrop: number
  /** What a small board's card has over and under its board (`CARD.padH` if not given). */
  cardH?: number
}

export interface TheatreLayout {
  /** Maia's moves under the main board, or in a panel beside it. */
  moves: 'under' | 'beside'
  board: number
  /** The panel's width; 0 when the moves are under the board. */
  panel: number
  /** The height of the row. */
  height: number
  /** The wall's height: the row's, less how far under its top it begins. */
  wallHeight: number
  wall: Wall
}

/**
 * A wide window's theatre: the wall first, as large as the height lets its
 * stream and boards be, then the main board's side in what is left across.
 * Where that is enough for a panel beside the board without the board
 * coming out much smaller (or would be with the wall a little narrower),
 * Maia's moves go in the panel and the board has the height they took;
 * otherwise they stay under the board.
 */
export const theatreLayout = (
  w: number,
  h: number,
  n: number,
  stream: boolean,
  frame: Frame,
): TheatreLayout => {
  const height = h - frame.top
  const wallHeight = height - frame.wallDrop
  const cardH = frame.cardH ?? CARD.padH
  const usable = w - frame.pad - frame.gap
  const underMost = Math.max(280, height - frame.underAround)
  const widest = wallFor(
    Math.max(320, usable - underMost - frame.bars),
    wallHeight,
    n,
    stream,
    cardH,
  )
  // Boards alone are as happy in a narrower wall, stacked: one that leaves
  // the main board its full height, where they come out nearly as large.
  const stacked = stream
    ? null
    : wallFor(
        usable -
          (height - frame.besideAround) -
          frame.bars -
          frame.panelGap -
          frame.panelMin,
        wallHeight,
        n,
        false,
        cardH,
      )
  const wall =
    stacked && stacked.side >= 0.8 * widest.side && stacked.side > 0
      ? stacked
      : widest
  const besideIn = (wall: Wall): TheatreLayout => {
    const rest = usable - wall.width - frame.bars - frame.panelGap
    const board = Math.floor(
      Math.min(height - frame.besideAround, rest - frame.panelMin),
    )
    return {
      moves: 'beside',
      board,
      panel: Math.floor(Math.min(frame.panelMax, rest - board)),
      height,
      wallHeight,
      wall,
    }
  }
  const under = Math.max(
    280,
    Math.min(underMost, usable - wall.width - frame.bars),
  )
  // Beside the wall as it is, when the board comes out no smaller for it.
  const beside = besideIn(wall)
  if (beside.board >= under) return beside
  // Or beside a somewhat narrower wall, the board as large as under it.
  const narrower = wallFor(
    usable - underMost - frame.bars - frame.panelGap - frame.panelMin,
    wallHeight,
    n,
    stream,
    cardH,
  )
  if (narrower.width >= 0.8 * wall.width && narrower.width > 0)
    return besideIn(narrower)
  return {
    moves: 'under',
    board: Math.floor(under),
    panel: 0,
    height,
    wallHeight,
    wall,
  }
}
