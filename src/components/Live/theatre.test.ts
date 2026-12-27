import {
  CARD,
  currentLink,
  EVENT_STREAMS,
  fitCards,
  makeMain,
  promote,
  screenIds,
  streamEmbed,
  toggleScreen,
  theatreLayout,
  wallFor,
} from './theatre'

describe('a pasted stream link', () => {
  const host = 'www.maiachess.com'

  it('knows a YouTube video however its link is written', () => {
    const src = 'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ'
    for (const link of [
      'https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=10s',
      'https://youtu.be/dQw4w9WgXcQ?si=abc',
      'youtube.com/live/dQw4w9WgXcQ',
      ' https://m.youtube.com/watch?v=dQw4w9WgXcQ ',
      'https://www.youtube.com/embed/dQw4w9WgXcQ',
    ])
      expect(streamEmbed(link, host)?.src).toBe(src)
  })

  it("shows a YouTube channel's newest live stream when given the channel's id", () => {
    const rest = 'a'.repeat(22)
    expect(
      streamEmbed(`https://www.youtube.com/channel/UC${rest}`, host),
    ).toEqual({
      site: 'YouTube',
      src: `https://www.youtube.com/embed/videoseries?list=UULV${rest}`,
      watch: `https://www.youtube.com/channel/UC${rest}/streams`,
    })
  })

  it('plays a YouTube playlist', () => {
    expect(
      streamEmbed(
        'https://www.youtube.com/playlist?list=PL0123456789abcdef',
        host,
      )?.src,
    ).toBe('https://www.youtube.com/embed/videoseries?list=PL0123456789abcdef')
  })

  it('has a player for every broadcast an event offers, each under its own name', () => {
    for (const sources of Object.values(EVENT_STREAMS)) {
      expect(sources.length).toBeGreaterThan(0)
      for (const { link } of sources)
        expect(streamEmbed(link, host)).not.toBeNull()
      expect(new Set(sources.map((s) => s.name)).size).toBe(sources.length)
      expect(new Set(sources.map((s) => s.link)).size).toBe(sources.length)
    }
  })

  it("gives today's link to a viewer who kept one the broadcast had before", () => {
    const sources = [
      {
        name: 'A',
        link: 'https://youtu.be/new',
        was: ['https://youtu.be/old'],
      },
      { name: 'B', link: 'https://youtu.be/b' },
    ]
    expect(currentLink(sources, 'https://youtu.be/old')).toBe(
      'https://youtu.be/new',
    )
    expect(currentLink(sources, 'https://youtu.be/b')).toBe(
      'https://youtu.be/b',
    )
    expect(currentLink(sources, 'https://youtu.be/mine')).toBe(
      'https://youtu.be/mine',
    )
    for (const sources of Object.values(EVENT_STREAMS))
      for (const { link, was } of sources) expect(was ?? []).not.toContain(link)
  })

  it('knows a Twitch channel and a Twitch video, and names the page to Twitch', () => {
    expect(streamEmbed('https://www.twitch.tv/chess', host)).toEqual({
      site: 'Twitch',
      src: 'https://player.twitch.tv/?channel=chess&parent=www.maiachess.com&autoplay=false',
      watch: 'https://www.twitch.tv/chess',
    })
    expect(streamEmbed('twitch.tv/videos/2345678901', host)?.src).toBe(
      'https://player.twitch.tv/?video=v2345678901&parent=www.maiachess.com&autoplay=false',
    )
  })

  it('takes nothing else', () => {
    for (const link of [
      '',
      'not a link',
      'https://example.com/watch?v=dQw4w9WgXcQ',
      'https://www.youtube.com/@somebody/live',
      'https://www.youtube.com/watch?v=short',
      'https://www.youtube.com/watch?v=dQw4w9WgXcQ"><script>',
      'https://www.twitch.tv/a/b/c',
      'javascript:alert(1)',
      'https://youtube.com.evil.example/watch?v=dQw4w9WgXcQ',
    ])
      expect(streamEmbed(link, host)).toBeNull()
  })
})

describe('the boards on screen', () => {
  const has = (id: string) => ['a', 'b', 'c', 'd'].includes(id)

  it('are the ones asked for that the round has, each once', () => {
    expect(screenIds('c,x,a,c', has, ['a', 'b'], 9)).toEqual(['c', 'a'])
  })

  it("are the round's first boards when none asked for is in the round", () => {
    expect(screenIds('x,y', has, ['a', 'b', 'c'], 2)).toEqual(['a', 'b'])
    expect(screenIds(undefined, has, ['a', 'b', 'c'], 9)).toEqual([
      'a',
      'b',
      'c',
    ])
  })

  it('swap a small board with the main one', () => {
    expect(promote(['a', 'b', 'c'], 'c')).toEqual(['c', 'b', 'a'])
    expect(promote(['a', 'b', 'c'], 'a')).toEqual(['a', 'b', 'c'])
    expect(promote(['a', 'b'], 'x')).toEqual(['a', 'b'])
  })

  it('take a board on at the end and off again, up to a limit, never down to none', () => {
    expect(toggleScreen(['a', 'b'], 'c', 3)).toEqual(['a', 'b', 'c'])
    expect(toggleScreen(['a', 'b', 'c'], 'd', 3)).toEqual(['a', 'b', 'c'])
    expect(toggleScreen(['a', 'b', 'c'], 'a', 3)).toEqual(['b', 'c'])
    expect(toggleScreen(['a'], 'a', 3)).toEqual(['a'])
  })
})

describe('a board made the main one', () => {
  it('changes places with the main one when it is already on screen', () => {
    expect(makeMain(['a', 'b', 'c'], 'c', 5)).toEqual(['c', 'b', 'a'])
    expect(makeMain(['a', 'b', 'c'], 'a', 5)).toEqual(['a', 'b', 'c'])
  })

  it('comes on as the main one from off the screen', () => {
    expect(makeMain(['a', 'b'], 'x', 5)).toEqual(['x', 'a', 'b'])
  })

  it("takes the main one's place when the screen is full", () => {
    expect(makeMain(['a', 'b', 'c'], 'x', 3)).toEqual(['x', 'b', 'c'])
  })
})

describe('the wall of small boards', () => {
  it('puts the cards as many to a row as leaves their boards largest', () => {
    // Four in a wide, low box: one row. In a tall, narrow one: one column.
    expect(fitCards(4, 900, 300, 4, 16, 90, 300)).toEqual({
      cols: 4,
      side: 206,
    })
    expect(fitCards(4, 300, 2000, 4, 16, 90, 300).cols).toBe(1)
    // Six in a squarer box: two rows of three.
    expect(fitCards(6, 800, 700, 4, 16, 90, 300).cols).toBe(3)
  })

  it('never makes a board larger than the most', () => {
    expect(fitCards(1, 2000, 2000, 4, 16, 90, 300).side).toBe(300)
  })

  it('makes the stream and the boards under it one block of one width', () => {
    const wall = wallFor(1200, 774, 4, true)
    expect(wall.videoW).toBe(wall.width)
    // Four in a row, about as wide as the stream.
    expect(wall.cols).toBe(4)
    const row = 4 * (wall.side + CARD.padW) + 3 * CARD.gap
    expect(wall.width - row).toBeGreaterThanOrEqual(0)
    expect(wall.width - row).toBeLessThan(12)
    // And the block fits the height.
    const tall = (wall.width * 9) / 16 + 46 + wall.side + CARD.padH
    expect(tall).toBeLessThanOrEqual(774)
    expect(tall).toBeGreaterThan(774 - 12)
  })

  it('keeps the stream large over one or two boards', () => {
    expect(wallFor(1200, 774, 1, true).width).toBeGreaterThan(680)
    expect(wallFor(1200, 774, 2, true).side).toBe(240)
  })

  it('is no wider than it is allowed', () => {
    const wall = wallFor(600, 774, 4, true)
    expect(wall.width).toBeLessThanOrEqual(600)
    expect(wall.side).toBeGreaterThan(56)
  })

  it('is the boards alone without a stream, and the stream alone without boards', () => {
    // Under the row of controls, two rows of two, in a wall as wide as
    // that row.
    expect(2 * (272 + CARD.padW) + CARD.gap).toBeLessThan(660)
    expect(wallFor(910, 774, 4, false)).toEqual({
      width: 660,
      videoW: 0,
      cols: 2,
      side: 272,
    })
    const alone = wallFor(2000, 774, 0, true)
    expect(alone.videoW).toBe(Math.floor(((774 - 46) * 16) / 9))
    // With neither, still the row of controls' width.
    expect(wallFor(900, 774, 0, false).width).toBe(660)
    expect(wallFor(400, 774, 0, false).width).toBe(400)
  })
})

describe('the theatre in a wide window', () => {
  const frame = {
    top: 126,
    pad: 48,
    gap: 24,
    bars: 68,
    underAround: 384,
    besideAround: 262,
    panelMin: 300,
    panelMax: 380,
    panelGap: 12,
    wallDrop: 0,
  }
  const across = (l: ReturnType<typeof theatreLayout>) =>
    (l.panel ? l.panel + frame.panelGap : 0) +
    l.board +
    frame.bars +
    frame.gap +
    l.wall.width +
    frame.pad

  it('keeps the moves under the board where there is no room beside it', () => {
    const l = theatreLayout(1440, 900, 4, true, frame)
    expect(l.moves).toBe('under')
    expect(l.board).toBe(900 - 126 - 384)
    expect(across(l)).toBeLessThanOrEqual(1440)
  })

  it('puts the moves beside a larger board in a wider window', () => {
    const l = theatreLayout(1920, 1000, 4, true, frame)
    expect(l.moves).toBe('beside')
    // Larger than it would be with the moves under it, within the height.
    expect(l.board).toBeGreaterThan(1000 - 126 - 384)
    expect(l.board).toBeLessThanOrEqual(1000 - 126 - 262)
    expect(l.panel).toBeGreaterThanOrEqual(300)
    expect(l.panel).toBeLessThanOrEqual(380)
    expect(across(l)).toBeLessThanOrEqual(1920)
  })

  it('begins the wall lower, and fits taller cards, within the same row', () => {
    const plain = theatreLayout(1440, 900, 3, true, frame)
    const lower = theatreLayout(1440, 900, 3, true, {
      ...frame,
      wallDrop: 36,
      cardH: CARD.padH + CARD.barsH,
    })
    expect(lower.height).toBe(plain.height)
    expect(lower.wallHeight).toBe(plain.height - 36)
    const { videoW, cols, side } = lower.wall
    const rows = Math.ceil(3 / cols)
    // The stream, the row of controls (one line or two), the boards.
    const used = (videoW * 9) / 16 + 80 + rows * (side + CARD.padH + CARD.barsH)
    expect(used).toBeLessThanOrEqual(lower.wallHeight)
    expect(side).toBeLessThanOrEqual(plain.wall.side)
  })

  it('never lays out wider than the window', () => {
    for (const [w, h] of [
      [1024, 768],
      [1150, 800],
      [1280, 720],
      [1366, 768],
      [1536, 864],
      [1728, 990],
      [2560, 1300],
    ])
      for (const n of [0, 1, 3, 4, 6, 12])
        for (const stream of [true, false]) {
          const l = theatreLayout(w, h, n, stream, frame)
          expect(across(l)).toBeLessThanOrEqual(w)
          expect(l.board).toBeGreaterThanOrEqual(280)
        }
  })
})
