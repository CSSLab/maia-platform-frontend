/*
 * Before an event begins: when its first round starts, and how long that is
 * from now.
 */
import type { LiveEvent } from './feed'

/**
 * When the event's first round starts, while none has begun. Null once a
 * round is being played or is over, or when the feed gives no time.
 */
export const eventStart = (event: LiveEvent | null | undefined) => {
  const rounds = (event?.sections ?? []).flatMap((s) => s.rounds)
  if (rounds.some((r) => r.status !== 'upcoming')) return null
  const times = rounds
    .map((r) => (r.starts_utc ? Date.parse(r.starts_utc) : NaN))
    .filter((t) => !Number.isNaN(t))
  return times.length > 0 ? Math.min(...times) : null
}

/** The time left as days, hours, minutes and seconds; null when none is. */
export const countdownParts = (ms: number) => {
  if (!(ms > 0)) return null
  const s = Math.floor(ms / 1000)
  return {
    days: Math.floor(s / 86400),
    hours: Math.floor(s / 3600) % 24,
    minutes: Math.floor(s / 60) % 60,
    seconds: s % 60,
  }
}
