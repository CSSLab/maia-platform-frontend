import Head from 'next/head'
import { useRouter } from 'next/router'

import { LiveLobby } from 'src/components/Live/LiveLobby'

/** A live event's lobby: every board of a round. */
export default function LiveEventPage() {
  const router = useRouter()
  const event = typeof router.query.event === 'string' ? router.query.event : ''
  return (
    <>
      <Head>
        <title>Live with Maia · Maia Chess</title>
        <meta
          name="description"
          content="Every board of the round, read by Maia as it is played: the chances between the two players, how expected each move was, and Stockfish's eval."
        />
      </Head>
      {event ? <LiveLobby eventId={event} /> : null}
    </>
  )
}
