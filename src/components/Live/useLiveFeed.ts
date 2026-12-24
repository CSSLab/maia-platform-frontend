import { useEffect, useRef, useState, useSyncExternalStore } from 'react'

import {
  LiveBoard,
  LiveStandings,
  fetchLiveEvent,
  fetchLiveGame,
  fetchLiveRound,
  fetchLiveStandings,
  liveStreamUrl,
  sortBoards,
} from './feed'
import {
  EventState,
  LiveGameState,
  LiveSession,
  NO_EVENT,
  NO_GAME,
  NO_ROUND,
  RoundState,
  SessionDeps,
  StreamSource,
} from './session'

export type { LiveGameState, LiveStatus } from './session'

/** The browser's EventSource, as the session uses one. */
const openStream = (url: string): StreamSource | null => {
  if (typeof EventSource === 'undefined') return null
  const es = new EventSource(url)
  const source: StreamSource = {
    get readyState() {
      return es.readyState
    },
    onopen: null,
    onerror: null,
    addEventListener: (type, listener) =>
      es.addEventListener(type, (e) => listener(e as MessageEvent<string>)),
    close: () => es.close(),
  }
  es.onopen = () => source.onopen?.()
  es.onerror = () => source.onerror?.()
  return source
}

const browser: SessionDeps = {
  openStream,
  streamUrl: liveStreamUrl,
  fetchEvent: fetchLiveEvent,
  fetchRound: fetchLiveRound,
  fetchGame: fetchLiveGame,
  hidden: () => document.visibilityState === 'hidden',
  onVisibility: (changed) => {
    document.addEventListener('visibilitychange', changed)
    return () => document.removeEventListener('visibilitychange', changed)
  },
}

/*
 * One session (one stream) per event on a page, shared by the hooks below:
 * the page's parts each say what they show, and the session asks for all of
 * it down the one connection.
 */
const sessions = new Map<string, { session: LiveSession; users: number }>()

const acquire = (event: string) => {
  let held = sessions.get(event)
  if (!held) {
    held = { session: new LiveSession(event, browser), users: 0 }
    sessions.set(event, held)
    held.session.start()
  }
  held.users += 1
  return held.session
}

const release = (event: string) => {
  const held = sessions.get(event)
  if (!held) return
  held.users -= 1
  // Not at once: a part taken down and put straight back keeps its stream.
  setTimeout(() => {
    if (held.users > 0 || sessions.get(event) !== held) return
    sessions.delete(event)
    held.session.stop()
  }, 0)
}

const useSession = (event: string | null) => {
  const [session, setSession] = useState<LiveSession | null>(null)
  useEffect(() => {
    if (!event) return
    setSession(acquire(event))
    return () => {
      setSession(null)
      release(event)
    }
  }, [event])
  return session?.event === event ? session : null
}

const nothing = () => () => undefined

const useSlice = <T>(
  session: LiveSession | null,
  read: (session: LiveSession) => T,
  none: T,
) =>
  useSyncExternalStore(
    session ? session.subscribe : nothing,
    () => (session ? read(session) : none),
    () => none,
  )

/** The event's sections and rounds. */
export const useLiveEvent = (event: string | null): EventState =>
  useSlice(useSession(event), (s) => s.eventState, NO_EVENT)

/** A round's boards, kept up to date. */
export const useLiveRound = (
  event: string | null,
  round: string | null,
): RoundState => {
  const session = useSession(event)
  useEffect(() => {
    session?.setRound(round)
    // A page of the same event that shows no round (a game's) isn't sent one.
    return () => session?.setRound(null)
  }, [session, round])
  return useSlice(session, (s) => s.roundState, NO_ROUND)
}

/**
 * One game: every position once, then what changes as it changes. A
 * position is never final (the candidates' evals arrive, Stockfish deepens,
 * the finished game is gone over again), and the feed's cursor brings each
 * rewrite.
 */
export const useLiveGame = (
  event: string | null,
  gameId: string | null,
): LiveGameState => {
  const session = useSession(event)
  useEffect(() => {
    session?.setGame(gameId)
    return () => session?.setGame(null)
  }, [session, gameId])
  return useSlice(session, (s) => s.gameState, NO_GAME)
}

const NO_BOARDS: LiveBoard[] = []

/**
 * A round's boards in their order, read once: who plays on which, which does
 * not change while a round is played. For a page that only needs the way to
 * the other boards, without the round's every move coming down its stream.
 */
export const useRoundOnce = (
  event: string | null,
  round: string | null,
): LiveBoard[] => {
  const [held, setHeld] = useState<{ key: string; boards: LiveBoard[] }>()
  const key = event && round ? `${event}/${round}` : ''
  useEffect(() => {
    if (!event || !round) return
    const abort = new AbortController()
    fetchLiveRound(event, round, abort.signal)
      .then(({ data }) => {
        if (!abort.signal.aborted)
          setHeld({ key, boards: sortBoards(data.boards, 'board') })
      })
      // Without it the page has no way to the other boards, and is otherwise whole.
      .catch(() => undefined)
    return () => abort.abort()
  }, [event, round, key])
  return held && held.key === key ? held.boards : NO_BOARDS
}

/** Standings are asked for again at most this often, however fast the results come in. */
export const STANDINGS_EVERY_MS = 10000

/**
 * A section's standings. They change with a result, not a move, so they are
 * not on the stream: the event (which is) says when they were last written
 * (`stamp`, the section's standings_utc), and they are read again when that
 * moves on, at most every STANDINGS_EVERY_MS. Null while there are none.
 */
export const useLiveStandings = (
  event: string | null,
  section: string | null,
  stamp: string | null | undefined,
): LiveStandings | null => {
  const [held, setHeld] = useState<{
    key: string
    standings: LiveStandings
  } | null>(null)
  const last = useRef({ key: '', at: 0 })
  const key = event && section ? `${event}/${section}` : ''
  useEffect(() => {
    if (!event || !section || !stamp) return
    const abort = new AbortController()
    const since = last.current.key === key ? Date.now() - last.current.at : 1e12
    const timer = setTimeout(
      () => {
        last.current = { key, at: Date.now() }
        fetchLiveStandings(event, section, abort.signal)
          .then(({ data }) => {
            if (!abort.signal.aborted) setHeld({ key, standings: data })
          })
          // Not there yet, or the API can't be reached: the next result asks again.
          .catch(() => undefined)
      },
      Math.max(0, STANDINGS_EVERY_MS - since),
    )
    return () => {
      clearTimeout(timer)
      abort.abort()
    }
  }, [event, section, stamp, key])
  return held && held.key === key && stamp ? held.standings : null
}

/** The time now, refreshed every `ms` (for the clocks, which run between moves). */
export const useNow = (ms = 1000) => {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), ms)
    return () => clearInterval(id)
  }, [ms])
  return now
}
