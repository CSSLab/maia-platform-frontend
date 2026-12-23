import Head from 'next/head'
import { useEffect, useState } from 'react'

import Link from 'src/components/Common/Link'
import { fetchLiveEvents } from 'src/components/Live/feed'

type Events = { event: string; name: string }[]

/** The events with a live feed, newest first. */
export default function LiveEventsPage() {
  const [events, setEvents] = useState<Events | null>(null)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    const controller = new AbortController()
    fetchLiveEvents(controller.signal)
      .then(({ data }) => setEvents(data.events))
      .catch(() => {
        if (!controller.signal.aborted) setFailed(true)
      })
    return () => controller.abort()
  }, [])
  return (
    <>
      <Head>
        <title>Live with Maia · Maia Chess</title>
        <meta
          name="description"
          content="Tournaments followed live by Maia: every board, how expected each move was, and who is winning in human terms."
        />
      </Head>
      <main className="mx-auto w-full max-w-[900px] px-4 py-10 md:px-6">
        <p className="text-xs uppercase tracking-[0.22em] text-human-2">
          Live with Maia
        </p>
        <h1 className="mt-1 text-3xl font-semibold tracking-tight text-primary">
          Tournaments, every board at once
        </h1>
        <div className="mt-6 flex flex-col gap-2">
          {(events ?? []).map((e) => (
            <Link
              key={e.event}
              href={`/live/${e.event}`}
              className="rounded-lg border border-glass-border bg-glass px-4 py-3 text-lg text-primary transition-colors hover:border-white/25 hover:bg-glass-strong"
            >
              {e.name}
            </Link>
          ))}
          {events && events.length === 0 ? (
            <p className="text-secondary">No event is being followed yet.</p>
          ) : null}
          {!events ? (
            <p className="text-secondary">
              {failed
                ? 'The live feed can not be reached.'
                : 'Fetching the events...'}
            </p>
          ) : null}
        </div>
      </main>
    </>
  )
}
