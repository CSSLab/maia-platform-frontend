import {
  LiveBoard,
  LiveEvent,
  LiveGameAnswer,
  LiveMissing,
  LivePly,
  LiveRound,
  LiveStreamWant,
  mergeRound,
} from './feed'
import {
  HIDDEN_MS,
  LiveSession,
  OPEN_DELAY_MS,
  OPEN_TIMEOUT_MS,
  SLOW_MS,
  STALL_MS,
  STREAM_RETRY_MS,
  STREAM_SOON_MS,
  SessionDeps,
  StreamSource,
} from './session'

const EVENT = 'wrb-2026'
const ROUND = 'blitz-open-round-1'
const GAME = 'IWFVRK6f'

const event = (n = 0) =>
  ({
    event: EVENT,
    name: `World Rapid & Blitz ${n}`,
    sections: [],
  }) as LiveEvent

const board = (id: string, ply = 0) =>
  ({ game_id: id, board: 1, ply, status: 'live' }) as LiveBoard

const round = (boards: LiveBoard[], over: Partial<LiveRound> = {}) =>
  ({
    event: EVENT,
    round: ROUND,
    section: 'blitz-open',
    name: 'Round 1',
    number: 1,
    status: 'live',
    boards,
    ...over,
  }) as LiveRound

const ply = (n: number, v: number) =>
  ({ ply: n, v, fen: '8/8/8/8/8/8/8/8 w - - 0 1' }) as unknown as LivePly

const game = (plies: LivePly[], cursor: number, result = '*') =>
  ({
    game_id: GAME,
    manifest: { game_id: GAME, result },
    plies,
    last_ply: plies.length ? Math.max(...plies.map((p) => p.ply)) : 0,
    cursor: String(cursor),
  }) as LiveGameAnswer

/** A stand-in for the browser's EventSource. */
class Source implements StreamSource {
  readyState = 0
  onopen: (() => void) | null = null
  onerror: (() => void) | null = null
  closed = false
  private heard = new Map<string, ((e: { data: string }) => void)[]>()
  constructor(readonly url: string) {}
  addEventListener(type: string, listener: (e: { data: string }) => void) {
    this.heard.set(type, [...(this.heard.get(type) ?? []), listener])
  }
  close() {
    this.closed = true
    this.readyState = 2
  }
  open() {
    this.readyState = 1
    this.onopen?.()
  }
  send(type: string, message: unknown) {
    this.heard.get(type)?.forEach((l) => l({ data: JSON.stringify(message) }))
  }
  /** The API refused it: the browser gives up. */
  refuse() {
    this.readyState = 2
    this.onerror?.()
  }
  /** The connection dropped: the browser is connecting again by itself. */
  drop() {
    this.readyState = 0
    this.onerror?.()
  }
}

const setup = (over: { stream?: boolean } = {}) => {
  const sources: Source[] = []
  const asked: { kind: string; at: number; since?: string | null }[] = []
  const feed = {
    event: event() as LiveEvent | null,
    round: round([board('a'), board('b')]) as LiveRound | null,
    game: game([ply(0, 1), ply(1, 2)], 2) as LiveGameAnswer | null,
    hidden: false,
    seen: () => undefined as void,
  }
  const answer = <T>(kind: string, value: T | null, since?: string | null) => {
    asked.push({ kind, at: Date.now(), since })
    return value
      ? Promise.resolve({ data: value, serverNow: Date.now() + 500 })
      : Promise.reject(new LiveMissing('Not in the feed'))
  }
  const deps: SessionDeps = {
    openStream: (url) => {
      if (over.stream === false) return null
      const source = new Source(url)
      sources.push(source)
      return source
    },
    streamUrl: (e: string, want: LiveStreamWant) =>
      `/stream/${e}?${new URLSearchParams(
        Object.entries(want).filter(([, v]) => v) as [string, string][],
      )}`,
    fetchEvent: () => answer('event', feed.event),
    fetchRound: () => answer('round', feed.round),
    fetchGame: (_e, _g, since) => {
      const whole = feed.game
      return answer(
        'game',
        whole && {
          ...whole,
          plies: whole.plies.filter((p) => (p.v ?? 0) > Number(since ?? 0)),
        },
        since,
      )
    },
    hidden: () => feed.hidden,
    onVisibility: (changed) => {
      feed.seen = changed
      return () => undefined
    },
  }
  const session = new LiveSession(EVENT, deps)
  const count = (kind: string) => asked.filter((a) => a.kind === kind).length
  /** The shortest time between two requests of one kind. */
  const closest = (kind: string) => {
    const at = asked.filter((a) => a.kind === kind).map((a) => a.at)
    return Math.min(...at.slice(1).map((t, i) => t - at[i]))
  }
  return { session, sources, asked, feed, count, closest }
}

const pass = (ms: number) => jest.advanceTimersByTimeAsync(ms)

describe('a live page and its stream', () => {
  beforeEach(() => {
    jest.useFakeTimers()
    jest.setSystemTime(new Date('2026-12-29T15:00:00Z'))
    jest.spyOn(Math, 'random').mockReturnValue(0)
  })
  afterEach(() => {
    jest.useRealTimers()
    jest.restoreAllMocks()
  })

  it('reads a game once, then is sent its changes down one stream', async () => {
    const { session, sources, count } = setup()
    session.start()
    session.setGame(GAME)
    await pass(OPEN_DELAY_MS + 1)
    // One stream, from the cursor the page has the game at.
    expect(sources).toHaveLength(1)
    expect(sources[0].url).toBe(`/stream/${EVENT}?game=${GAME}&since=2`)
    expect(session.gameState.status).toBe('on')
    expect(Array.from(session.gameState.plies.keys())).toEqual([0, 1])
    sources[0].open()
    expect(session.mode).toBe('stream')

    const now = Date.now() + 250
    sources[0].send('game', { now, game: game([ply(1, 3), ply(2, 4)], 4) })
    expect(Array.from(session.gameState.plies.keys())).toEqual([0, 1, 2])
    expect(session.gameState.plies.get(1)?.v).toBe(3)
    // The players' clocks run on from the API's time, not the reader's.
    expect(session.gameState.asOf).toBe(now)
    expect(session.gameState.fetchedAt).toBe(Date.now())
    // A move taken back: nothing above last_ply is kept.
    const before = session.gameState.plies
    sources[0].send('game', { now, game: { ...game([], 5), last_ply: 1 } })
    expect(Array.from(session.gameState.plies.keys())).toEqual([0, 1])
    // The manifest alone (a clock, the result): the same positions, untouched.
    const held = session.gameState.plies
    sources[0].send('game', {
      now,
      game: { ...game([], 6, '1-0'), last_ply: 1 },
    })
    expect(session.gameState.plies).toBe(held)
    expect(held).not.toBe(before)
    expect(session.gameState.manifest?.result).toBe('1-0')
    // Another game's message, or one that isn't JSON, changes nothing.
    sources[0].send('game', {
      now,
      game: { ...game([ply(9, 9)], 9), game_id: 'x' },
    })
    expect(session.gameState.plies.has(9)).toBe(false)
    sources[0].send('event', { now, event: event(7) })
    expect(session.eventState.event?.name).toBe('World Rapid & Blitz 7')

    // An hour of a game, a ping every 15 s between moves: nothing more is asked for.
    for (let i = 0; i < 240; i++) {
      await pass(15000)
      sources[0].send('ping', { now: Date.now() })
    }
    expect(count('event')).toBe(1)
    expect(count('game')).toBe(1)
    expect(count('round')).toBe(0)
    expect(sources).toHaveLength(1)
    session.stop()
    expect(sources[0].closed).toBe(true)
  })

  it('is sent a round whole, then only the boards that changed', async () => {
    const { session, sources, count } = setup()
    session.start()
    // The page chooses its round once it has the event: the stream waits for that.
    await pass(OPEN_DELAY_MS - 10)
    expect(session.eventState.status).toBe('on')
    session.setRound(ROUND)
    await pass(OPEN_DELAY_MS + 1)
    expect(sources).toHaveLength(1)
    expect(sources[0].url).toBe(`/stream/${EVENT}?round=${ROUND}`)
    sources[0].open()
    expect(session.roundState.status).toBe('loading')
    const now = Date.now()
    sources[0].send('round', {
      now,
      full: true,
      round: round([board('a'), board('b'), board('c')]),
    })
    expect(session.roundState.status).toBe('on')
    sources[0].send('round', {
      now: now + 300,
      full: false,
      round: round([board('b', 12)], { status: 'done' }),
    })
    expect(session.roundState.round?.boards.map((b) => b.ply)).toEqual([
      0, 12, 0,
    ])
    expect(session.roundState.round?.status).toBe('done')
    expect(session.roundState.asOf).toBe(now + 300)
    // Another round is chosen: its own stream, and the old round's boards are gone.
    session.setRound('blitz-open-round-2')
    expect(session.roundState.round).toBeNull()
    await pass(OPEN_DELAY_MS + 1)
    expect(sources).toHaveLength(2)
    expect(sources[0].closed).toBe(true)
    expect(sources[1].url).toContain('round=blitz-open-round-2')
    sources[1].open()
    // A late message of the old round is not this round's.
    sources[1].send('round', { now, full: true, round: round([board('a')]) })
    expect(session.roundState.round).toBeNull()
    await pass(600000 / 40)
    expect(count('round')).toBe(0)
    expect(count('event')).toBe(1)
    session.stop()
  })

  it('goes from the lobby to a game with one new stream, from the game as read', async () => {
    const { session, sources, count } = setup()
    session.start()
    session.setRound(ROUND)
    await pass(OPEN_DELAY_MS + 1)
    sources[0].open()
    // The lobby is taken down and the game's page put up, at once.
    session.setRound(null)
    session.setGame(GAME)
    await pass(OPEN_DELAY_MS + 1)
    await pass(OPEN_DELAY_MS + 1)
    expect(sources).toHaveLength(2)
    expect(sources[0].closed).toBe(true)
    expect(sources[1].url).toBe(`/stream/${EVENT}?game=${GAME}&since=2`)
    expect([count('event'), count('round'), count('game')]).toEqual([1, 0, 1])
    session.stop()
  })

  it('asks for the feed itself, slowly, only while a stream cannot be had', async () => {
    const { session, sources, count, closest, feed } = setup()
    session.start()
    session.setRound(ROUND)
    session.setGame(GAME)
    await pass(OPEN_DELAY_MS + 1)
    expect(sources).toHaveLength(1)
    // The API refuses the stream (too many, or it is an older one without).
    sources[0].refuse()
    expect(session.mode).toBe('poll')
    await pass(1)
    // The round is read at once (the page has none); what was just read is not read again yet.
    expect(count('round')).toBe(1)
    expect(count('game')).toBe(1)
    expect(session.roundState.round?.boards).toHaveLength(2)

    feed.game = game([ply(0, 1), ply(1, 2), ply(2, 3)], 3)
    await pass(SLOW_MS)
    expect(count('game')).toBe(2)
    expect(Array.from(session.gameState.plies.keys())).toEqual([0, 1, 2])

    // A stream is tried for again every minute; each refused.
    expect(sources).toHaveLength(1)
    await pass(STREAM_RETRY_MS - SLOW_MS - 1000)
    expect(sources).toHaveLength(1)
    await pass(1000)
    expect(sources).toHaveLength(2)
    sources[1].refuse()
    await pass(STREAM_RETRY_MS)
    expect(sources).toHaveLength(3)
    sources[2].refuse()
    await pass(5 * 60 * 1000)
    // Five minutes and more without a stream: never faster than every ten seconds, for anything.
    expect(closest('game')).toBeGreaterThanOrEqual(SLOW_MS)
    expect(closest('round')).toBeGreaterThanOrEqual(SLOW_MS)
    expect(closest('event')).toBeGreaterThanOrEqual(2 * SLOW_MS)

    // The next try for a stream opens: the page stops asking.
    const tried = sources.length
    while (sources.length === tried) await pass(1000)
    const last = sources[sources.length - 1]
    expect(last.url).toContain('since=3')
    last.open()
    expect(session.mode).toBe('stream')
    const asked = [count('event'), count('round'), count('game')]
    for (let i = 0; i < 40; i++) {
      await pass(15000)
      last.send('ping', { now: Date.now() })
    }
    expect([count('event'), count('round'), count('game')]).toEqual(asked)
    session.stop()
  })

  it('gives up a stream that never opens, or that goes silent', async () => {
    const { session, sources, count } = setup()
    session.start()
    session.setRound(ROUND)
    await pass(OPEN_DELAY_MS + 1)
    await pass(OPEN_TIMEOUT_MS - 100)
    expect(session.mode).toBe('starting')
    await pass(200)
    expect(session.mode).toBe('poll')
    expect(sources[0].closed).toBe(true)
    expect(count('round')).toBe(1)

    await pass(STREAM_RETRY_MS)
    expect(sources).toHaveLength(2)
    sources[1].open()
    sources[1].send('round', { now: Date.now(), full: true, round: round([]) })
    expect(session.mode).toBe('stream')
    // Open, but something on the way holds the API's writes back: the pings never arrive.
    await pass(STALL_MS - 1000)
    expect(session.mode).toBe('stream')
    await pass(1500)
    expect(session.mode).toBe('poll')
    expect(sources[1].closed).toBe(true)
    session.stop()
  })

  it('leaves a dropped stream to the browser, which connects again by itself', async () => {
    const { session, sources, count } = setup()
    session.start()
    session.setGame(GAME)
    await pass(OPEN_DELAY_MS + 1)
    sources[0].open()
    sources[0].drop()
    expect(session.mode).toBe('stream')
    sources[0].open()
    sources[0].drop()
    sources[0].open()
    expect(sources).toHaveLength(1)
    expect(count('game')).toBe(1)
    // It keeps failing: after a few tries the page stops waiting for it.
    sources[0].drop()
    sources[0].drop()
    expect(session.mode).toBe('stream')
    sources[0].drop()
    expect(session.mode).toBe('poll')
    expect(sources[0].closed).toBe(true)
    // It had a stream a moment ago (a deploy, most likely): one try soon, then every minute. A try
    // that fails before it opens is not waited on.
    await pass(STREAM_SOON_MS - 100)
    expect(sources).toHaveLength(1)
    await pass(200)
    expect(sources).toHaveLength(2)
    expect(sources[1].url).toContain('since=2')
    sources[1].drop()
    expect(sources[1].closed).toBe(true)
    await pass(STREAM_RETRY_MS - 1000)
    expect(sources).toHaveLength(2)
    await pass(1000)
    expect(sources).toHaveLength(3)
    // In the meantime the game was asked for, slowly.
    expect(count('game')).toBeGreaterThan(2)
    session.stop()
  })

  it('lets go of the stream in a tab left out of sight, and takes it up where it was', async () => {
    const { session, sources, count, feed } = setup()
    session.start()
    session.setGame(GAME)
    await pass(OPEN_DELAY_MS + 1)
    sources[0].open()
    sources[0].send('game', { now: Date.now(), game: game([ply(2, 5)], 5) })
    const quiet = async (ms: number) => {
      await pass(ms)
      if (!sources[0].closed) sources[0].send('ping', { now: Date.now() })
    }
    // Away for a moment: nothing happens.
    feed.hidden = true
    feed.seen()
    await quiet(HIDDEN_MS - 1000)
    feed.hidden = false
    feed.seen()
    await quiet(HIDDEN_MS)
    expect(sources[0].closed).toBe(false)
    // Away for good.
    feed.hidden = true
    feed.seen()
    await quiet(HIDDEN_MS + 1)
    expect(sources[0].closed).toBe(true)
    expect(session.mode).toBe('parked')
    await pass(30 * 60 * 1000)
    expect(sources).toHaveLength(1)
    expect([count('event'), count('game')]).toEqual([1, 1])
    // Looked at again: one stream, from the cursor it had, which brings what was missed.
    feed.hidden = false
    feed.seen()
    await pass(OPEN_DELAY_MS + 1)
    expect(sources).toHaveLength(2)
    expect(sources[1].url).toBe(`/stream/${EVENT}?game=${GAME}&since=5`)
    expect([count('event'), count('game')]).toEqual([1, 1])
    session.stop()
  })

  it('shows what the feed does not have, and waits for it', async () => {
    const { session, sources, count, feed } = setup()
    feed.game = null
    session.start()
    session.setGame(GAME)
    await pass(OPEN_DELAY_MS + 1)
    // The game hasn't started: still a stream, down which it comes when it does.
    expect(session.gameState.status).toBe('missing')
    expect(sources[0].url).toBe(`/stream/${EVENT}?game=${GAME}`)
    sources[0].open()
    sources[0].send('game', { now: Date.now(), game: game([ply(0, 1)], 1) })
    expect(session.gameState.status).toBe('on')
    expect(count('game')).toBe(1)
    session.stop()

    // No such event: no stream to ask for, and the event is asked for now and again.
    const none = setup()
    none.feed.event = null
    none.session.start()
    await pass(OPEN_DELAY_MS + 1)
    expect(none.session.eventState.status).toBe('missing')
    expect(none.sources).toHaveLength(0)
    await pass(5 * 60 * 1000)
    expect(none.closest('event')).toBeGreaterThanOrEqual(2 * SLOW_MS)
    none.session.stop()
    const asked = none.count('event')
    await pass(5 * 60 * 1000)
    expect(none.count('event')).toBe(asked)
  })

  it('does without a stream where the browser has none', async () => {
    const { session, sources, count, closest } = setup({ stream: false })
    session.start()
    session.setRound(ROUND)
    await pass(OPEN_DELAY_MS + 1)
    expect(session.mode).toBe('poll')
    expect(sources).toHaveLength(0)
    await pass(3 * 60 * 1000)
    expect(count('round')).toBeGreaterThan(10)
    expect(closest('round')).toBeGreaterThanOrEqual(SLOW_MS)
    session.stop()
  })
})

describe('mergeRound', () => {
  it('puts the changed boards into the round the page has', () => {
    const had = round([board('a'), board('b'), board('c')])
    const next = mergeRound(had, {
      full: false,
      round: round([board('c', 4), board('d', 1)], { updated_utc: 'later' }),
    })
    expect(next.boards.map((b) => [b.game_id, b.ply])).toEqual([
      ['a', 0],
      ['b', 0],
      ['c', 4],
      ['d', 1],
    ])
    expect(next.updated_utc).toBe('later')
    // Untouched boards are the same objects: their cards aren't drawn again.
    expect(next.boards[0]).toBe(had.boards[0])
    // The whole round replaces what there was; so does a part with nothing to go into.
    const whole = round([board('z')])
    expect(mergeRound(had, { full: true, round: whole })).toEqual(whole)
    expect(mergeRound(null, { full: false, round: whole })).toBe(whole)
    const other = round([board('q')], { round: 'another' })
    expect(mergeRound(had, { full: false, round: other })).toBe(other)
  })

  it('keeps a board’s numbers until the new position’s arrive', () => {
    const live = (ply: number, more: object = {}) => ({
      ...board('a', ply),
      status: 'live' as const,
      ...more,
    })
    const had = round([
      live(10, { bar: [0.5, 0.3, 0.2], sf_cp: 40, risk: 0.1 }),
    ])
    // The move comes first, without its numbers: the bar and the eval stay as they were.
    const moved = mergeRound(had, { full: false, round: round([live(11)]) })
    expect(moved.boards[0].ply).toBe(11)
    expect(moved.boards[0].bar).toEqual([0.5, 0.3, 0.2])
    expect(moved.boards[0].sf_cp).toBe(40)
    expect(moved.boards[0].risk).toBe(0.1)
    // Then they arrive and take their place; a mate takes the eval's.
    const read = mergeRound(moved, {
      full: true,
      round: round([live(11, { bar: [0.6, 0.3, 0.1], sf_mate: 3 })]),
    })
    expect(read.boards[0].bar).toEqual([0.6, 0.3, 0.1])
    expect(read.boards[0].sf_mate).toBe(3)
    expect(read.boards[0].sf_cp).toBeUndefined()
    // A finished game is as the feed has it.
    const over = { ...board('a', 12), status: 'done' as const, result: '1-0' }
    expect(
      mergeRound(read, { full: false, round: round([over]) }).boards[0].bar,
    ).toBeUndefined()
  })
})
