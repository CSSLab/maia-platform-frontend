/**
 * The order drills are played in: every drill in the queue once, in a random
 * order, then all of them again in a new one. A category of endgames has
 * hundreds of positions, and a player who started over (or chose their drills
 * again) used to get the same first few every time.
 */
export const shuffledDrillOrder = (
  count: number,
  // The drill just played, which the new order doesn't start with (when
  // there's another).
  avoidFirst?: number,
  random: () => number = Math.random,
): number[] => {
  const order = Array.from({ length: count }, (_, i) => i)
  for (let i = order.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1))
    ;[order[i], order[j]] = [order[j], order[i]]
  }
  if (count > 1 && order[0] === avoidFirst) {
    ;[order[0], order[1]] = [order[1], order[0]]
  }
  return order
}
