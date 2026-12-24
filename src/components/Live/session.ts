/*
 * One open page's connection to the live feed. The page reads what it needs
 * once (the event, and its game if it shows one), then holds a single stream
 * (Server-Sent Events) down which the API sends each change as it arrives: a
 * move is on the page a fraction of a second after the feed has it, and
 * nothing is asked for while nothing changes.
 *
 * Only if a stream can't be had (it never opens, the API refuses it, or
 * nothing comes down it) does the page ask for the feed itself, slowly:
 * every SLOW_MS at the most. It tries for a stream again every
 * STREAM_RETRY_MS. There is no fast polling on any path.
 *
 * A tab out of sight for a while lets go of its stream and takes it up
 * again, from the cursor it had, when it is looked at.
 */
import { mergePlies } from 'src/components/WCh/feed'

import {
  LiveEvent,
  LiveGameAnswer,
  LiveManifest,
  LiveMissing,
  LivePly,
  LiveRound,
  LiveStreamWant,
  StreamEventMessage,
  StreamGameMessage,
  StreamRoundMessage,
  Timed,
  feedTime,
  mergeRound,
} from './feed'

/** Between the page's own requests for something being played, without a stream. */
export const SLOW_MS = 10000
/** The event's index, without a stream. */
export const EVENT_MS = 20000
/** A finished round or game is still gone over (the deeper Stockfish). */
export const DONE_MS = 60000
/** While the feed doesn't have it (not started, or a wrong address). */
export const MISSING_MS = 30000
export const ERROR_MS = 10000
/** Without a stream, how often one is tried for again. */
export const STREAM_RETRY_MS = 60000
/** The first try after losing one (a deploy, a busy moment) comes sooner, spread over this much again. */
export const STREAM_SOON_MS = 5000
/** A stream that hasn't opened by now isn't going to. */
export const OPEN_TIMEOUT_MS = 5000
/** The API sends something at least every 15 s: silence this long is a stream held up on the way. */
export const STALL_MS = 45000
/** What the page asks for settles (a round is chosen) before the stream is opened. */
export const OPEN_DELAY_MS = 50
/** A tab out of sight this long lets go of its stream. */
export const HIDDEN_MS = 30000
/** A stream that failed this many times in a row without opening is given up. */
const MAX_ERRORS = 3

export type LiveStatus = 'loading' | 'on' | 'missing' | 'error'

export interface EventState {
  status: LiveStatus
  event: LiveEvent | null
}

/**
 * A round's boards, and when we got them, by the feed's clock (asOf) and by
 * ours (fetchedAt): the running clocks count on from there.
 */
export interface RoundState {
  status: LiveStatus
  round: LiveRound | null
  asOf: number
  fetchedAt: number
}

export interface LiveGameState {
  status: LiveStatus
  manifest: LiveManifest | null
  plies: Map<number, LivePly>
  /** When the newest answer came: by the feed's clock and by ours. */
  asOf: number
  fetchedAt: number
}

export const NO_EVENT: EventState = { status: 'loading', event: null }
export const NO_ROUND: RoundState = {
  status: 'loading',
  round: null,
  asOf: 0,
  fetchedAt: 0,
}
export const NO_GAME: LiveGameState = {
  status: 'loading',
  manifest: null,
  plies: new Map(),
  asOf: 0,
  fetchedAt: 0,
}

/** As much of the browser's EventSource as is used. */
export interface StreamSource {
  readyState: number
  onopen: (() => void) | null
  onerror: (() => void) | null
  addEventListener(type: string, listener: (e: { data: string }) => void): void
  close(): void
}

export interface SessionDeps {
  /** Opens a stream, or null where there can't be one. */
  openStream: (url: string) => StreamSource | null
  streamUrl: (event: string, want: LiveStreamWant) => string
  fetchEvent: (event: string, signal?: AbortSignal) => Promise<Timed<LiveEvent>>
  fetchRound: (
    event: string,
    round: string,
    signal?: AbortSignal,
  ) => Promise<Timed<LiveRound>>
  fetchGame: (
    event: string,
    game: string,
    since: string | null,
    signal?: AbortSignal,
  ) => Promise<Timed<LiveGameAnswer>>
  hidden: () => boolean
  /** Calls back when the tab is hidden or shown; returns how to stop. */
  onVisibility: (changed: () => void) => () => void
}

type Kind = 'event' | 'round' | 'game'
type Timer = ReturnType<typeof setTimeout>

const CLOSED = 2

export class LiveSession {
  eventState: EventState = NO_EVENT
  roundState: RoundState = NO_ROUND
  gameState: LiveGameState = NO_GAME
  /** How the page is being kept up to date just now. */
  mode: 'starting' | 'stream' | 'poll' | 'parked' | 'stopped' = 'starting'

  private listeners = new Set<() => void>()
  private round: string | null = null
  private game: string | null = null
  private cursor: string | null = null
  private eventSettled = false
  private gameSettled = true
  private source: StreamSource | null = null
  private sourceOpen = false
  private errors = 0
  /** Tries for a stream since the last one that opened. */
  private tries = 0
  private abort = new AbortController()
  private gameAbort: AbortController | null = null
  private polls = new Map<
    Kind,
    { timer: Timer | null; abort: AbortController }
  >()
  /** When each was last asked for or sent (ours): the slow fallback asks again only once it is old. */
  private freshAt: Record<Kind, number> = { event: 0, round: 0, game: 0 }
  private openTimer: Timer | null = null
  private planTimer: Timer | null = null
  private retryTimer: Timer | null = null
  private stallTimer: Timer | null = null
  private hideTimer: Timer | null = null
  private stopWatching: (() => void) | null = null

  constructor(
    readonly event: string,
    private deps: SessionDeps,
  ) {}

  subscribe = (listener: () => void) => {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  private changed() {
    this.listeners.forEach((l) => l())
  }

  /** Reads the event and takes up the stream. */
  start() {
    if (this.stopWatching) return
    this.stopWatching = this.deps.onVisibility(() => this.visibility())
    // Opened in a tab that isn't looked at: read once, and let go of after a while like any other.
    if (this.deps.hidden()) this.visibility()
    void this.loadEvent()
  }

  stop() {
    this.mode = 'stopped'
    this.abort.abort()
    this.gameAbort?.abort()
    this.closeSource()
    this.stopPolling()
    ;[this.planTimer, this.retryTimer, this.hideTimer].forEach(
      (t) => t && clearTimeout(t),
    )
    this.planTimer = this.retryTimer = this.hideTimer = null
    this.stopWatching?.()
    this.stopWatching = null
  }

  /** The round whose boards the page shows (null for none). */
  setRound(round: string | null) {
    if (round === this.round) return
    this.round = round
    this.roundState = NO_ROUND
    this.freshAt.round = 0
    this.stopPoll('round')
    this.changed()
    this.plan()
  }

  /** The game the page shows (null for none): read whole once, then kept up by the stream. */
  setGame(game: string | null) {
    if (game === this.game) return
    this.game = game
    this.cursor = null
    this.gameState = NO_GAME
    this.freshAt.game = 0
    this.gameAbort?.abort()
    this.gameAbort = null
    this.stopPoll('game')
    this.gameSettled = !game
    this.changed()
    if (game) void this.loadGame(game)
    else this.plan()
  }

  private stopped() {
    return this.mode === 'stopped'
  }

  private async loadEvent() {
    await this.askEvent(this.abort.signal)
    if (this.stopped()) return
    this.eventSettled = true
    this.plan()
  }

  private async loadGame(game: string) {
    const abort = (this.gameAbort = new AbortController())
    await this.askGame(game, abort.signal)
    if (this.stopped() || this.game !== game || abort.signal.aborted) return
    this.gameSettled = true
    this.plan()
  }

  /* ---- The page's own requests: the first read, and the slow fallback ---- */

  /** Each returns how long until it should be asked again, were there no stream. */
  private async askEvent(signal: AbortSignal): Promise<number> {
    this.freshAt.event = Date.now()
    try {
      const { data } = await this.deps.fetchEvent(this.event, signal)
      if (signal.aborted) return EVENT_MS
      this.takeEvent(data)
      return EVENT_MS
    } catch (e) {
      if (signal.aborted) return EVENT_MS
      const missing = e instanceof LiveMissing
      const had = this.eventState.event
      this.eventState = {
        status: had ? 'on' : missing ? 'missing' : 'error',
        event: had,
      }
      this.changed()
      return missing ? MISSING_MS : ERROR_MS
    }
  }

  private async askRound(round: string, signal: AbortSignal): Promise<number> {
    this.freshAt.round = Date.now()
    try {
      const { data, serverNow } = await this.deps.fetchRound(
        this.event,
        round,
        signal,
      )
      if (signal.aborted || this.round !== round) return SLOW_MS
      this.takeRound({ full: true, round: data }, serverNow)
      return data.status === 'done' ? DONE_MS : SLOW_MS
    } catch (e) {
      if (signal.aborted || this.round !== round) return SLOW_MS
      const missing = e instanceof LiveMissing
      this.roundState = {
        ...this.roundState,
        status: this.roundState.round ? 'on' : missing ? 'missing' : 'error',
      }
      this.changed()
      return missing ? MISSING_MS : ERROR_MS
    }
  }

  private async askGame(game: string, signal: AbortSignal): Promise<number> {
    this.freshAt.game = Date.now()
    try {
      const { data, serverNow } = await this.deps.fetchGame(
        this.event,
        game,
        this.cursor,
        signal,
      )
      if (signal.aborted || this.game !== game) return SLOW_MS
      this.takeGame(data, serverNow)
      return over(data.manifest ?? this.gameState.manifest) ? DONE_MS : SLOW_MS
    } catch (e) {
      if (signal.aborted || this.game !== game) return SLOW_MS
      const missing = e instanceof LiveMissing
      this.gameState = {
        ...this.gameState,
        status: this.gameState.plies.size
          ? 'on'
          : missing
            ? 'missing'
            : 'error',
      }
      this.changed()
      return missing ? MISSING_MS : ERROR_MS
    }
  }

  /* ---- What arrives, by either way ---- */

  private takeEvent(event: LiveEvent) {
    this.freshAt.event = Date.now()
    this.eventState = { status: 'on', event }
    this.changed()
  }

  private takeRound(
    message: Pick<StreamRoundMessage, 'full' | 'round'>,
    serverNow: number | null,
  ) {
    const fetchedAt = (this.freshAt.round = Date.now())
    const round = mergeRound(this.roundState.round, message)
    this.roundState = {
      status: 'on',
      round,
      asOf: feedTime(serverNow, round.updated_utc, fetchedAt),
      fetchedAt,
    }
    this.changed()
  }

  private takeGame(answer: LiveGameAnswer, serverNow: number | null) {
    const fetchedAt = (this.freshAt.game = Date.now())
    const had = this.gameState
    this.cursor = answer.cursor
    const merged = mergePlies(had.plies, answer) as Map<number, LivePly>
    const changed = answer.plies.length > 0 || merged.size !== had.plies.size
    this.gameState = {
      status: 'on',
      manifest: answer.manifest ?? had.manifest,
      // The same map when no position changed, so the page doesn't work it all out again.
      plies: changed ? merged : had.plies,
      asOf: feedTime(serverNow, answer.manifest?.updated_utc, fetchedAt),
      fetchedAt,
    }
    this.changed()
  }

  /* ---- The stream ---- */

  /** (Re)opens the stream shortly, once the first reads are in and what is wanted has settled. */
  private plan() {
    if (this.stopped() || this.mode === 'parked') return
    if (!this.eventSettled || !this.gameSettled) return
    if (this.planTimer) clearTimeout(this.planTimer)
    this.planTimer = setTimeout(() => {
      this.planTimer = null
      // A game asked for in the meantime is read first: the stream then starts from its cursor.
      if (this.gameSettled) this.connect()
    }, OPEN_DELAY_MS)
  }

  private closeSource() {
    ;[this.openTimer, this.stallTimer].forEach((t) => t && clearTimeout(t))
    this.openTimer = this.stallTimer = null
    if (this.source) {
      this.source.onopen = this.source.onerror = null
      this.source.close()
    }
    this.source = null
    this.sourceOpen = false
  }

  private connect() {
    if (this.stopped() || this.mode === 'parked') return
    if (this.retryTimer) clearTimeout(this.retryTimer)
    this.retryTimer = null
    this.closeSource()
    // An event the feed doesn't have has no stream either: asked for now and again instead.
    const source =
      this.eventState.status === 'missing'
        ? null
        : this.deps.openStream(
            this.deps.streamUrl(this.event, {
              round: this.round,
              game: this.game,
              since: this.cursor,
            }),
          )
    if (!source) return this.withoutStream()
    this.source = source
    this.errors = 0
    this.tries += 1
    // Already asking for the feed itself: that goes on, for what is wanted now, until a stream opens.
    if (this.mode === 'poll') this.startPolling()
    const mine = () => this.source === source
    source.onopen = () => {
      if (!mine()) return
      this.sourceOpen = true
      this.errors = 0
      this.tries = 0
      this.mode = 'stream'
      if (this.openTimer) clearTimeout(this.openTimer)
      this.openTimer = null
      this.stopPolling()
      this.heard()
      this.changed()
    }
    source.onerror = () => {
      if (!mine()) return
      // Closed: the API refused it (or it isn't a stream at all), and the browser won't try again.
      // One that never opened isn't waited for either. One that was open and dropped (a deploy, the
      // network) the browser connects again by itself, from the last id it was sent: a few tries.
      this.errors += 1
      if (
        source.readyState === CLOSED ||
        !this.sourceOpen ||
        this.errors >= MAX_ERRORS
      )
        this.withoutStream()
    }
    const on = <T>(type: string, take: (message: T) => void) =>
      source.addEventListener(type, (e) => {
        if (!mine()) return
        this.heard()
        let message: T
        try {
          message = JSON.parse(e.data) as T
        } catch {
          return
        }
        take(message)
      })
    on<StreamEventMessage>('event', (m) => this.takeEvent(m.event))
    on<StreamRoundMessage>('round', (m) => {
      if (m.round?.round === this.round) this.takeRound(m, m.now)
    })
    on<StreamGameMessage>('game', (m) => {
      if (m.game?.game_id === this.game) this.takeGame(m.game, m.now)
    })
    on<{ now: number }>('ping', () => undefined)
    this.openTimer = setTimeout(() => {
      this.openTimer = null
      if (mine() && !this.sourceOpen) this.withoutStream()
    }, OPEN_TIMEOUT_MS)
  }

  /** Something came down the stream: it is alive. */
  private heard() {
    if (this.stallTimer) clearTimeout(this.stallTimer)
    this.stallTimer = setTimeout(() => {
      this.stallTimer = null
      this.withoutStream()
    }, STALL_MS)
  }

  /** No stream for now: the page asks for the feed itself, slowly, and tries for a stream again later. */
  private withoutStream() {
    this.closeSource()
    if (this.stopped() || this.mode === 'parked') return
    this.mode = 'poll'
    this.startPolling()
    if (!this.retryTimer)
      this.retryTimer = setTimeout(
        () => {
          this.retryTimer = null
          this.connect()
        },
        // Everyone loses their stream at once in a deploy: they don't all come back at once.
        this.tries < 1 ? STREAM_SOON_MS * (1 + Math.random()) : STREAM_RETRY_MS,
      )
    this.changed()
  }

  /* ---- The slow fallback ---- */

  private startPolling() {
    const wants: [
      Kind,
      number,
      ((signal: AbortSignal) => Promise<number>) | null,
    ][] = [
      ['event', EVENT_MS, (signal) => this.askEvent(signal)],
      [
        'round',
        SLOW_MS,
        this.round
          ? (
              (round) => (signal: AbortSignal) =>
                this.askRound(round, signal)
            )(this.round)
          : null,
      ],
      [
        'game',
        SLOW_MS,
        this.game
          ? (
              (game) => (signal: AbortSignal) =>
                this.askGame(game, signal)
            )(this.game)
          : null,
      ],
    ]
    wants.forEach(([kind, every, ask]) => {
      if (!ask || this.polls.has(kind)) return
      const poll = { timer: null as Timer | null, abort: new AbortController() }
      this.polls.set(kind, poll)
      const run = async () => {
        poll.timer = null
        const wait = await ask(poll.abort.signal)
        if (poll.abort.signal.aborted) return
        // Never sooner than SLOW_MS, whatever was answered.
        poll.timer = setTimeout(() => void run(), Math.max(SLOW_MS, wait))
      }
      // What was just read (or sent) isn't asked for again until it is that old.
      const age = Date.now() - this.freshAt[kind]
      const first = this.freshAt[kind] ? Math.max(0, every - age) : 0
      poll.timer = setTimeout(() => void run(), first)
    })
  }

  private stopPoll(kind: Kind) {
    const poll = this.polls.get(kind)
    if (!poll) return
    poll.abort.abort()
    if (poll.timer) clearTimeout(poll.timer)
    this.polls.delete(kind)
  }

  private stopPolling() {
    ;(['event', 'round', 'game'] as Kind[]).forEach((k) => this.stopPoll(k))
  }

  /* ---- Out of sight ---- */

  private visibility() {
    if (this.stopped()) return
    if (this.deps.hidden()) {
      if (this.hideTimer || this.mode === 'parked') return
      this.hideTimer = setTimeout(() => {
        this.hideTimer = null
        if (!this.deps.hidden() || this.stopped()) return
        this.closeSource()
        this.stopPolling()
        ;[this.planTimer, this.retryTimer].forEach((t) => t && clearTimeout(t))
        this.planTimer = this.retryTimer = null
        this.mode = 'parked'
        this.changed()
      }, HIDDEN_MS)
      return
    }
    if (this.hideTimer) clearTimeout(this.hideTimer)
    this.hideTimer = null
    if (this.mode !== 'parked') return
    // Seen again: the stream from where the page was (the game's cursor), which brings what it missed.
    this.mode = 'starting'
    this.plan()
  }
}

const over = (manifest: LiveManifest | null | undefined) =>
  !!manifest?.result && manifest.result !== '*'
