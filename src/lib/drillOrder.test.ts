import { shuffledDrillOrder } from './drillOrder'

describe('shuffledDrillOrder', () => {
  it('has every drill once', () => {
    const order = shuffledDrillOrder(600)
    expect(order).toHaveLength(600)
    expect(new Set(order).size).toBe(600)
  })

  it('starts somewhere new from one run to the next', () => {
    const firsts = new Set(
      Array.from({ length: 20 }, () => shuffledDrillOrder(600)[0]),
    )
    expect(firsts.size).toBeGreaterThan(1)
  })

  it("doesn't start with the drill just played", () => {
    // A random() that leaves the order as it was: 0 first.
    const keep = () => 0.999
    expect(shuffledDrillOrder(3, 0, keep)[0]).not.toBe(0)
    expect(shuffledDrillOrder(1, 0, keep)).toEqual([0])
    expect(shuffledDrillOrder(0)).toEqual([])
  })
})
