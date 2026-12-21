import {
  fetchGameMove,
  fetchPlayPlayerStats,
  forgetPlayPlayerStats,
  MoveRequestError,
  PLAY_STATS_REUSE_MS,
  retryUnlessRejected,
} from './play'

const respond = (status: number, body: unknown) => {
  global.fetch = jest.fn().mockResolvedValue({
    ok: status >= 200 && status < 300,
    status,
    json: () => Promise.resolve(body),
  }) as unknown as typeof fetch
}

describe('fetchGameMove', () => {
  it("returns Maia's move", async () => {
    respond(200, { top_move: 'e2e4', move_delay: 0.4 })
    await expect(fetchGameMove([])).resolves.toEqual({
      top_move: 'e2e4',
      move_delay: 0.4,
    })
  })

  it('sends the clocks, increment included', async () => {
    respond(200, { top_move: 'e2e4', move_delay: 0.4 })
    await fetchGameMove(['e2e4'], 'maia_kdd_1500', null, null, 600, 412.5, 5)
    const url = new URL(
      (global.fetch as jest.Mock).mock.calls[0][0],
      'https://example.com',
    )
    expect(Object.fromEntries(url.searchParams)).toEqual({
      maia_name: 'maia_kdd_1500',
      initial_clock: '600',
      increment: '5',
      current_clock: '412.5',
      maia_version: 'maia3',
    })
  })

  it('throws, with the status, when the server rejects the request', async () => {
    respond(400, { detail: 'Illegal move order given' })
    const error = await fetchGameMove(['e2e5']).catch((e) => e)
    expect(error).toBeInstanceOf(MoveRequestError)
    expect(error.status).toBe(400)
    expect(error.message).toBe("Maia's move: HTTP 400 Illegal move order given")
    expect(retryUnlessRejected(error)).toBe(false)
  })

  it('throws, and is retried, when the server fails', async () => {
    respond(500, null)
    const error = await fetchGameMove([]).catch((e) => e)
    expect(error).toBeInstanceOf(MoveRequestError)
    expect(retryUnlessRejected(error)).toBe(true)
  })

  it('throws when the answer has no move', async () => {
    respond(200, {})
    await expect(fetchGameMove([])).rejects.toBeInstanceOf(MoveRequestError)
  })

  it('retries a failed connection', () => {
    expect(retryUnlessRejected(new TypeError('Failed to fetch'))).toBe(true)
  })
})

describe('fetchPlayPlayerStats', () => {
  beforeEach(() => {
    forgetPlayPlayerStats()
    jest.useFakeTimers()
  })
  afterEach(() => jest.useRealTimers())

  const asked = () => (global.fetch as jest.Mock).mock.calls.length

  it('asks once for the boards drawn as a game starts', async () => {
    respond(200, { play_elo: 1500, play_games_played: 12, play_won: 5 })

    // The play page draws its board about four times as a game starts.
    const answers = await Promise.all([
      fetchPlayPlayerStats(),
      fetchPlayPlayerStats(),
      fetchPlayPlayerStats(),
      fetchPlayPlayerStats(),
    ])

    expect(asked()).toBe(1)
    expect((global.fetch as jest.Mock).mock.calls[0][0]).toBe(
      '/api/v1/play/get_player_stats',
    )
    for (const answer of answers) {
      expect(answer).toMatchObject({
        playElo: 1500,
        playGamesPlayed: 12,
        playWon: 5,
        playProvisional: false,
      })
    }
  })

  it('asks again once a game has ended', async () => {
    respond(200, { play_elo: 1500 })
    await fetchPlayPlayerStats()

    forgetPlayPlayerStats()
    respond(200, { play_elo: 1512 })

    await expect(fetchPlayPlayerStats()).resolves.toMatchObject({
      playElo: 1512,
    })
  })

  it('asks again after half a minute', async () => {
    respond(200, { play_elo: 1500 })
    await fetchPlayPlayerStats()

    jest.advanceTimersByTime(PLAY_STATS_REUSE_MS - 1)
    await fetchPlayPlayerStats()
    expect(asked()).toBe(1)

    jest.advanceTimersByTime(1)
    await fetchPlayPlayerStats()
    expect(asked()).toBe(2)
  })

  it('throws, with the status, when the answer is an error page', async () => {
    // The host's firewall answers some requests with a 429 and an HTML page.
    global.fetch = jest.fn().mockResolvedValue({
      ok: false,
      status: 429,
      json: () => Promise.reject(new SyntaxError('Unexpected token <')),
    }) as unknown as typeof fetch
    await expect(fetchPlayPlayerStats()).rejects.toThrow(
      'play/get_player_stats: HTTP 429',
    )
  })

  it("doesn't keep a failure", async () => {
    global.fetch = jest
      .fn()
      .mockRejectedValue(new TypeError('Failed to fetch')) as typeof fetch
    await expect(fetchPlayPlayerStats()).rejects.toThrow('Failed to fetch')

    respond(200, { play_elo: 1500 })
    await expect(fetchPlayPlayerStats()).resolves.toMatchObject({
      playElo: 1500,
    })
  })
})
