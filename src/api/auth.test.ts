import { fetchAccount } from './auth'

jest.mock('./guest', () => ({
  requestAccount: jest.fn(),
}))

const { requestAccount } = jest.requireMock('./guest')

describe('the account request', () => {
  it("gives the account's ids and name", async () => {
    requestAccount.mockResolvedValue({
      client_id: 'c1',
      display_name: 'Guest',
      lichess_id: null,
      // Still sent by the backend; no longer read.
      server_games: true,
    })
    expect(await fetchAccount()).toEqual({
      clientId: 'c1',
      displayName: 'Guest',
      lichessId: null,
    })
  })
})
