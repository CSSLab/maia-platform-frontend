import { renderHook, waitFor } from '@testing-library/react'

import { useStats } from './useStats'

describe('useStats', () => {
  it('loads the rating and totals', async () => {
    const { result } = renderHook(() =>
      useStats(async () => ({ rating: 1500, gamesPlayed: 4, gamesWon: 3 })),
    )
    await waitFor(() => expect(result.current[0].rating).toBe(1500))
    expect(result.current[0].lifetime).toEqual({ gamesPlayed: 4, gamesWon: 3 })
  })

  it('shows no rating when they cannot be loaded', async () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined)
    const unhandled = jest.fn()
    process.on('unhandledRejection', unhandled)

    const { result } = renderHook(() =>
      useStats(() => Promise.reject(new Error('get_player_stats: HTTP 429'))),
    )
    await waitFor(() => expect(warn).toHaveBeenCalled())
    await new Promise((resolve) => setTimeout(resolve, 0))

    expect(unhandled).not.toHaveBeenCalled()
    expect(result.current[0].rating).toBeUndefined()
    expect(result.current[0].lifetime).toBeUndefined()

    process.off('unhandledRejection', unhandled)
    warn.mockRestore()
  })
})
