import { AuthContext } from 'src/contexts'
import React, { ReactNode, useContext, useEffect, useState } from 'react'
import { MaiaGameListEntry, WorldChampionshipGameListEntry } from 'src/types'
import {
  fetchWorldChampionshipGameList,
  streamLichessGames,
  fetchMaiaGameList,
} from 'src/api'
import { formatMaiaName } from 'src/lib/maiaNames'
import { parseTimeMs } from 'src/lib/relativeTime'
import { backOff } from 'exponential-backoff'

interface IAnalysisListContext {
  analysisTournamentList: Map<string, WorldChampionshipGameListEntry[]> | null
  analysisLichessList: MaiaGameListEntry[]
  analysisPlayList: MaiaGameListEntry[]
  analysisHandList: MaiaGameListEntry[]
  analysisBrainList: MaiaGameListEntry[]
  analysisCustomList: MaiaGameListEntry[]
}

export const AnalysisListContext = React.createContext<IAnalysisListContext>({
  analysisTournamentList: null,
  analysisLichessList: [],
  analysisPlayList: [],
  analysisHandList: [],
  analysisBrainList: [],
  analysisCustomList: [],
})

export const AnalysisListContextProvider: React.FC<{ children: ReactNode }> = ({
  children,
}: {
  children: ReactNode
}) => {
  const { user } = useContext(AuthContext)

  const [analysisTournamentList, setAnalysisTournamentList] = useState<Map<
    string,
    WorldChampionshipGameListEntry[]
  > | null>(null)
  const [analysisLichessList, setAnalysisLichessList] = useState<
    MaiaGameListEntry[]
  >([])
  const [analysisPlayList, setAnalysisPlayList] = useState<MaiaGameListEntry[]>(
    [],
  )
  const [analysisHandList, setAnalysisHandList] = useState<MaiaGameListEntry[]>(
    [],
  )
  const [analysisBrainList, setAnalysisBrainList] = useState<
    MaiaGameListEntry[]
  >([])
  const [analysisCustomList, setAnalysisCustomList] = useState<
    MaiaGameListEntry[]
  >([])

  useEffect(() => {
    async function getAndSetData() {
      let response
      try {
        response = await backOff(fetchWorldChampionshipGameList, {
          numOfAttempts: 3,
        })
      } catch (error) {
        // The rest of the list (the visitor's own games) still works, and
        // the game on screen doesn't depend on it.
        console.error('Failed to load the tournament game list:', error)
        setAnalysisTournamentList(new Map())
        return
      }

      const newList = new Map(Object.entries(response))
      setAnalysisTournamentList(newList)
    }

    getAndSetData()
    // Once: the router object changes when the URL's query is filled in after
    // the first render, which fetched the list a second time.
  }, [])

  useEffect(() => {
    if (user?.lichessId) {
      // Lichess ids are the username in lower case.
      const lichessId = user.lichessId.toLowerCase()
      streamLichessGames(user?.lichessId, (data) => {
        // Lichess sends an error object instead of games (unknown user, rate
        // limit).
        if (!data?.pgn) return
        const result = data.pgn.match(/\[Result\s+"(.+?)"\]/)?.[1] || '?'

        const game: MaiaGameListEntry = {
          id: data.id,
          type: 'lichess',
          label: `${data.players.white.user?.id || 'Unknown'} vs. ${data.players.black.user?.id || 'Unknown'}`,
          result: result,
          pgn: data.pgn,
          playerColor:
            data.players.white.user?.id === lichessId
              ? 'white'
              : data.players.black.user?.id === lichessId
                ? 'black'
                : undefined,
          // Lichess sends both in epoch milliseconds.
          createdAt: parseTimeMs(data.createdAt),
          endedAt: parseTimeMs(data.lastMoveAt),
        }

        setAnalysisLichessList((x) => [...x, game])
      })
    }
  }, [user?.lichessId])

  useEffect(() => {
    if (user?.lichessId) {
      const playRequest = fetchMaiaGameList('play', 1)
      const handRequest = fetchMaiaGameList('hand', 1)
      const brainRequest = fetchMaiaGameList('brain', 1)
      const customRequest = fetchMaiaGameList('custom', 1)

      Promise.all([playRequest, handRequest, brainRequest, customRequest]).then(
        (data) => {
          const [play, hand, brain, custom] = data

          const parse = (
            game: {
              game_id: string
              maia_name: string
              result: string
              player_color: 'white' | 'black'
              created_time?: string
              ended_time?: string | null
            },
            type: 'play' | 'hand' | 'brain' | 'custom',
          ) => {
            const maia = formatMaiaName(game.maia_name, game.created_time)

            return {
              id: game.game_id,
              label:
                game.player_color === 'white'
                  ? `You vs. ${maia}`
                  : `${maia} vs. You`,
              result: game.result,
              type,
              createdAt: parseTimeMs(game.created_time),
              endedAt: parseTimeMs(game.ended_time),
            }
          }

          setAnalysisPlayList(
            play.games.map((game: never) => parse(game, 'play')),
          )
          setAnalysisHandList(
            hand.games.map((game: never) => parse(game, 'hand')),
          )
          setAnalysisBrainList(
            brain.games.map((game: never) => parse(game, 'brain')),
          )
          setAnalysisCustomList(
            custom.games.map((game: never) => parse(game, 'custom')),
          )
        },
      )
    }
  }, [user?.lichessId])

  return (
    <AnalysisListContext.Provider
      value={{
        analysisTournamentList,
        analysisLichessList,
        analysisPlayList,
        analysisHandList,
        analysisBrainList,
        analysisCustomList,
      }}
    >
      {children}
    </AnalysisListContext.Provider>
  )
}
