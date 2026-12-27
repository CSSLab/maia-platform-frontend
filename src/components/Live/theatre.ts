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
}

/**
 * The broadcasts offered beside an event's boards, each a channel (the
 * player shows its newest live stream). The first is shown until the viewer
 * picks another, or pastes a link of their own.
 */
export const EVENT_STREAMS: Record<string, StreamSource[]> = {
  'wrb-2026': [
    {
      // FIDE's channel, as fide.com links it.
      name: 'FIDE',
      link: 'https://www.youtube.com/channel/UC9B47GnzCRFHTT1BIBWvStQ',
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
  ],
}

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

/** What a small board's card has around its board, and between cards. */
export const CARD = { padW: 16, padH: 90, gap: 4, most: 300 }
/** Under the stream: the row that switches it, and the gap to the boards. */
const UNDER_STREAM = 34 + 12

/**
 * The wall's layout in a box `w` by `h`: the stream's width (16:9, as wide
 * as the box unless that leaves the small boards under two fifths of the
 * height), then the `n` small boards fitted in what is left.
 */
export const wallLayout = (
  w: number,
  h: number,
  n: number,
  stream: boolean,
) => {
  if (w <= 0 || h <= 0) return { videoW: 0, cols: 1, side: 0 }
  const reserve = n > 0 ? Math.min(340, Math.max(240, h * 0.4)) : 0
  const videoH = stream
    ? Math.max(0, Math.min((w * 9) / 16, h - reserve - UNDER_STREAM))
    : 0
  const boxH = h - (stream ? videoH + UNDER_STREAM : 0)
  return {
    videoW: Math.floor((videoH * 16) / 9),
    ...fitCards(n, w, boxH, CARD.gap, CARD.padW, CARD.padH, CARD.most),
  }
}
