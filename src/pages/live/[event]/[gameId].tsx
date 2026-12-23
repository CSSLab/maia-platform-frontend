import { useRouter } from 'next/router'

import { LiveGame } from 'src/components/Live/LiveGame'

/** One game of a live event. */
export default function LiveGamePage() {
  const router = useRouter()
  const { event, gameId } = router.query
  if (typeof event !== 'string' || typeof gameId !== 'string') return null
  return <LiveGame eventId={event} gameId={gameId} />
}
