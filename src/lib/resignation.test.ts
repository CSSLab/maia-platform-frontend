import {
  describeResult,
  describeTermination,
  resignTermination,
} from './resignation'

describe('a resignation', () => {
  it('is won by the side that did not resign, with the reason in the PGN', () => {
    expect(resignTermination('black', 'maia')).toEqual({
      result: '1-0',
      winner: 'white',
      type: 'resign',
      resignedBy: 'maia',
      condition: 'Black resigned',
    })
    expect(resignTermination('white', 'player')).toEqual({
      result: '0-1',
      winner: 'black',
      type: 'resign',
      resignedBy: 'player',
      condition: 'White resigned',
    })
  })

  it('says who resigned, as the player reads it', () => {
    expect(
      describeTermination(resignTermination('black', 'maia'), 'white'),
    ).toBe('Maia resigned. You win.')
    expect(
      describeTermination(resignTermination('white', 'maia'), 'black'),
    ).toBe('Maia resigned. You win.')
    expect(
      describeTermination(resignTermination('white', 'player'), 'white'),
    ).toBe('You resigned. Maia wins.')
  })

  it("tells who resigned from the winner when it isn't said", () => {
    const won = { result: '0-1', winner: 'black', type: 'resign' } as const
    expect(describeTermination(won, 'black')).toBe('Maia resigned. You win.')
    expect(describeTermination(won, 'white')).toBe('You resigned. Maia wins.')
  })

  it('says nothing more about other endings', () => {
    expect(describeTermination(undefined, 'white')).toBeUndefined()
    expect(
      describeTermination(
        { result: '1-0', winner: 'white', type: 'rules' },
        'white',
      ),
    ).toBeUndefined()
  })
})

describe("a finished game's result line", () => {
  it('says which side won and how', () => {
    expect(
      describeResult(
        { result: '1-0', winner: 'white', type: 'rules' },
        'white',
      ),
    ).toEqual({ headline: 'White won', detail: 'Checkmate' })
    expect(
      describeResult(
        { result: '1-0', winner: 'white', type: 'rules' },
        'black',
      ),
    ).toEqual({ headline: 'White won', detail: 'Checkmate' })
    expect(
      describeResult({ result: '0-1', winner: 'black', type: 'time' }, 'white'),
    ).toEqual({ headline: 'Black won', detail: 'You ran out of time' })
    expect(
      describeResult({ result: '0-1', winner: 'black', type: 'time' }, 'black'),
    ).toEqual({ headline: 'Black won', detail: 'Maia ran out of time' })
  })

  it('says who resigned', () => {
    expect(describeResult(resignTermination('black', 'maia'), 'white')).toEqual(
      { headline: 'White won', detail: 'Maia resigned' },
    )
    expect(
      describeResult(resignTermination('white', 'player'), 'white'),
    ).toEqual({ headline: 'Black won', detail: 'You resigned' })
  })

  it('calls a game with no winner a draw, and says why', () => {
    const draw = { result: '1/2-1/2', winner: 'none', type: 'rules' } as const
    expect(describeResult(draw, 'white')).toEqual({
      headline: 'Draw',
      detail: undefined,
    })
    expect(
      describeResult(draw, 'white', ['k7/8/1Q6/8/8/8/8/2K5 b - - 0 1']),
    ).toEqual({ headline: 'Draw', detail: 'Stalemate' })
    expect(
      describeResult(
        { result: '1/2-1/2', winner: 'none', type: 'time' },
        'black',
      ),
    ).toEqual({ headline: 'Draw', detail: 'Timeout vs insufficient material' })
  })
})
