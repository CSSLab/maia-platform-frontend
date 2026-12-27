import {
  EVENT_STREAMS,
  fitCards,
  makeMain,
  promote,
  screenIds,
  streamEmbed,
  toggleScreen,
  wallLayout,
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

  it('gives the stream the width unless the boards under it would be squeezed', () => {
    // No small boards: the stream is as wide as the box.
    expect(wallLayout(800, 700, 0, true).videoW).toBe(800)
    // With boards: two fifths of the height stay theirs.
    const { videoW, side } = wallLayout(900, 780, 4, true)
    expect(videoW).toBeLessThan(900)
    expect(side).toBeGreaterThan(180)
    // No stream: the boards have the whole box.
    expect(wallLayout(900, 780, 4, false)).toEqual({
      videoW: 0,
      cols: 2,
      side: 298,
    })
  })

  it('is nothing until the box has been measured', () => {
    expect(wallLayout(0, 0, 4, true)).toEqual({ videoW: 0, cols: 1, side: 0 })
  })
})
