import { useEffect, useState, useSyncExternalStore } from 'react'

import {
  fetchLiveEvent,
  fetchLiveGame,
  fetchLiveRound,
  liveStreamUrl,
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

/** The time now, refreshed every `ms` (for the clocks, which run between moves). */
export const useNow = (ms = 1000) => {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), ms)
    return () => clearInterval(id)
  }, [ms])
  return now
}
