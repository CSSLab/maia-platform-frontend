import { countdownParts, eventStart, shortEventName } from './countdown'
import type { LiveEvent, LiveRoundRef } from './feed'

const round = (
  id: string,
  status: LiveRoundRef['status'],
  starts_utc?: string | null,
) => ({ id, name: id, status, starts_utc }) as LiveRoundRef

const event = (...sections: LiveRoundRef[][]) =>
  ({
    event: 'e',
    name: 'E',
    sections: sections.map((rounds, i) => ({ id: `s${i}`, rounds })),
  }) as unknown as LiveEvent

describe('the countdown to an event', () => {
  it('takes the earliest round of any section', () => {
    const e = event(
      [round('a2', 'upcoming', '2026-12-26T12:30:00Z')],
      [
        round('b1', 'upcoming', '2026-12-26T11:05:00Z'),
        round('b2', 'upcoming', null),
      ],
    )
    expect(eventStart(e)).toBe(Date.parse('2026-12-26T11:05:00Z'))
  })

  it('is over once a round is being played or is done', () => {
    const later = round('a2', 'upcoming', '2026-12-26T12:30:00Z')
    expect(eventStart(event([round('a1', 'live'), later]))).toBeNull()
    expect(eventStart(event([round('a1', 'done'), later]))).toBeNull()
  })

  it('has nothing to count to without a time', () => {
    expect(eventStart(null)).toBeNull()
    expect(eventStart(event([]))).toBeNull()
    expect(eventStart(event([round('a1', 'upcoming')]))).toBeNull()
  })

  it('splits the time left', () => {
    const ms = ((2 * 24 + 9) * 3600 + 31 * 60 + 12) * 1000 + 400
    expect(countdownParts(ms)).toEqual({
      days: 2,
      hours: 9,
      minutes: 31,
      seconds: 12,
    })
    expect(countdownParts(999)).toEqual({
      days: 0,
      hours: 0,
      minutes: 0,
      seconds: 0,
    })
    expect(countdownParts(0)).toBeNull()
    expect(countdownParts(-5000)).toBeNull()
  })

  it('names the event without the organiser and the year', () => {
    expect(shortEventName('FIDE World Rapid & Blitz 2026')).toBe(
      'World Rapid & Blitz',
    )
    expect(shortEventName('Tata Steel Masters')).toBe('Tata Steel Masters')
    expect(shortEventName(undefined)).toBe('')
  })
})
