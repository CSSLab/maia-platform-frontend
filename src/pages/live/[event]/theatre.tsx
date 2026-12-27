import Head from 'next/head'
import { useRouter } from 'next/router'

import { LiveTheatre } from 'src/components/Live/LiveTheatre'

/** A round of a live event as a theatre: one board large, chosen others small beside it. */
export default function LiveTheatrePage() {
  const router = useRouter()
  const event = typeof router.query.event === 'string' ? router.query.event : ''
  return (
    <>
      <Head>
        <title>Live with Maia · Theatre · Maia Chess</title>
        <meta
          name="description"
          content="One board large and the others you choose small beside it, each read by Maia as it is played."
        />
      </Head>
      {event ? <LiveTheatre eventId={event} /> : null}
    </>
  )
}
