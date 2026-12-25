import React, { useRef, useMemo, useState, useEffect, useContext } from 'react'
import { Tournament } from 'src/components'
import { FavoriteModal } from 'src/components/Common/FavoriteModal'
import { TimeAgo } from 'src/components/Common/TimeAgo'
import { AnalysisListContext, AuthContext } from 'src/contexts'
import { fetchMaiaGameList, deleteCustomGame } from 'src/api'
import { forgetImportedVariations } from 'src/lib/customGameVariations'
import {
  getFavoritesAsWebGames,
  addFavoriteGame,
  removeFavoriteGame,
  updateFavoriteName,
} from 'src/lib/favorites'
import { MaiaGameListEntry } from 'src/types'
import { formatMaiaName, formatSavedName } from 'src/lib/maiaNames'
import { parseTimeMs } from 'src/lib/relativeTime'
import { useRouter } from 'next/router'
import { AnalysisGameListName } from 'src/constants/analysis'

interface GameData {
  game_id: string
  maia_name: string
  result: string
  player_color: 'white' | 'black'
  created_time?: string
  ended_time?: string | null
  is_favorited?: boolean
  custom_name?: string
}

// When a listed game was started (a custom game: imported) and, where the
// backend kept it, ended.
const gameTimes = (game: {
  created_time?: string | null
  ended_time?: string | null
}) => ({
  createdAt: parseTimeMs(game.created_time),
  endedAt: parseTimeMs(game.ended_time),
})

type CachedGameEntry = MaiaGameListEntry & {
  is_favorited?: boolean
  custom_name?: string
}

// The lists, in the order the picker shows them.
const SOURCES: {
  name: AnalysisGameListName
  label: string
  // A Material Symbols name; the Lichess list shows Lichess's own mark.
  icon?: string
}[] = [
  { name: 'play', label: 'Games vs Maia', icon: 'swords' },
  { name: 'hb', label: 'Hand and Brain', icon: 'back_hand' },
  { name: 'lichess', label: 'Lichess games' },
  { name: 'custom', label: 'Imported games', icon: 'content_paste' },
  { name: 'favorites', label: 'Favorites', icon: 'star' },
  { name: 'tournament', label: 'World Championships', icon: 'trophy' },
]

// What a favourite is, beside its name (its own list says so already).
const TYPE_LABELS: Partial<Record<MaiaGameListEntry['type'], string>> = {
  hand: 'Hand',
  brain: 'Brain',
  lichess: 'Lichess',
  custom: 'Imported',
}

const EMPTY_MESSAGES: Record<AnalysisGameListName, string> = {
  play: 'No games yet. Play Maia and your games will show up here.',
  hb: 'No Hand and Brain games yet.',
  lichess: 'No Lichess games found.',
  custom: 'No imported games yet. Paste a PGN or FEN to add one.',
  favorites: 'No favorites yet. Star a game to keep it here.',
  tournament: '',
}

type Outcome = { label: string; tone: 'win' | 'loss' | 'draw' | 'plain' }

/**
 * A game's result as its row says it: from the visitor's side ("Win") where
 * the list knows which side they played, the score otherwise, and nothing
 * for a game without a result.
 */
export const outcomeOf = (
  result: string | undefined,
  playerColor?: 'white' | 'black',
): Outcome | null => {
  if (!result || result === '*' || result === '?') return null
  if (playerColor && result === '1/2-1/2') {
    return { label: 'Draw', tone: 'draw' }
  }
  if (playerColor && (result === '1-0' || result === '0-1')) {
    return (result === '1-0') === (playerColor === 'white')
      ? { label: 'Win', tone: 'win' }
      : { label: 'Loss', tone: 'loss' }
  }
  return { label: result.replace(/1\/2/g, '½'), tone: 'plain' }
}

const OUTCOME_CLASSES: Record<Outcome['tone'], string> = {
  win: 'bg-green-500/15 text-green-300',
  loss: 'bg-red-500/15 text-red-300',
  draw: 'bg-white/10 text-white/70',
  plain: 'text-white/70',
}

interface AnalysisGameListProps {
  currentId: string[] | null
  // false while the picker is closed (it stays mounted): the rename box
  // closes with it.
  active?: boolean
  onGameSelected?: () => void // Called when a game is chosen (the picker closes)
  refreshTrigger?: number // Used to trigger refresh when custom analysis is added
  // Switches to this list; a new nonce switches again (the site's Analysis
  // menu asks for a list each time it's used).
  requestedList?: { list: AnalysisGameListName; nonce: number } | null
}

export const AnalysisGameList: React.FC<AnalysisGameListProps> = ({
  currentId,
  active = true,
  onGameSelected,
  refreshTrigger,
  requestedList,
}) => {
  const router = useRouter()
  const { analysisLichessList, analysisTournamentList } =
    useContext(AnalysisListContext)
  const { user, connectLichess } = useContext(AuthContext)

  const [currentPage, setCurrentPage] = useState(1)
  const [totalPages, setTotalPages] = useState(1)
  const [loading, setLoading] = useState(false)

  const [gamesByPage, setGamesByPage] = useState<{
    [gameType: string]: { [page: number]: CachedGameEntry[] }
  }>({
    play: {},
    hand: {},
    brain: {},
    favorites: {},
    custom: {},
  })

  const [favoritedGameIds, setFavoritedGameIds] = useState<Set<string>>(
    new Set(),
  )
  const [customNameOverrides, setCustomNameOverrides] = useState<
    Record<string, string>
  >({})
  const [favoritesInitialized, setFavoritesInitialized] = useState(false)
  const [hbSubsection, setHbSubsection] = useState<'hand' | 'brain'>('hand')

  const [editModal, setEditModal] = useState<{
    isOpen: boolean
    game: CachedGameEntry | null
  }>({ isOpen: false, game: null })

  useEffect(() => {
    if (!active) setEditModal({ isOpen: false, game: null })
  }, [active])

  useEffect(() => {
    getFavoritesAsWebGames()
      .then((favorites) => {
        setFavoritedGameIds(new Set(favorites.map((f) => f.id)))
        setFavoritesInitialized(true)
      })
      .catch(() => {
        setFavoritedGameIds(new Set())
        setFavoritesInitialized(true)
      })
  }, [refreshTrigger])

  useEffect(() => {
    if (currentId?.[1] === 'custom') {
      setSelected('custom')
    }
  }, [currentId])

  const [fetchedCache, setFetchedCache] = useState<{
    [key: string]: { [page: number]: boolean }
  }>({
    play: {},
    hand: {},
    brain: {},
    custom: {},
    lichess: {},
    tournament: {},
    favorites: {},
  })

  const [totalPagesCache, setTotalPagesCache] = useState<{
    [key: string]: number
  }>({})

  const [currentPagePerTab, setCurrentPagePerTab] = useState<{
    [key: string]: number
  }>({
    play: 1,
    hand: 1,
    brain: 1,
    custom: 1,
    lichess: 1,
    tournament: 1,
    favorites: 1,
  })

  const listKeys = useMemo(() => {
    return analysisTournamentList
      ? Array.from(analysisTournamentList.keys()).sort(
          (a, b) =>
            b?.split('---')?.[1]?.localeCompare(a?.split('---')?.[1] ?? '') ??
            0,
        )
      : []
  }, [analysisTournamentList])

  const initialOpenIndex = useMemo(() => {
    if (analysisTournamentList && currentId) {
      return listKeys.map((m) => m?.split('---')?.[0]).indexOf(currentId[0])
    } else {
      return null
    }
  }, [analysisTournamentList, currentId, listKeys])

  const [selected, setSelected] = useState<AnalysisGameListName>(() => {
    if (currentId?.[1] === 'custom') {
      return 'custom'
    } else if (currentId?.[1] === 'lichess') {
      return 'lichess'
    } else if (currentId?.[1] === 'play') {
      return 'play'
    } else if (currentId?.[1] === 'hand') {
      return 'hb'
    } else if (currentId?.[1] === 'brain') {
      return 'hb'
    }
    return 'tournament'
  })
  useEffect(() => {
    if (requestedList) setSelected(requestedList.list)
  }, [requestedList])
  const [loadingIndex, setLoadingIndex] = useState<number | null>(null)
  const [openIndex, setOpenIndex] = useState<number | null>(initialOpenIndex)

  const openElement = useRef<HTMLDivElement>(null)
  const selectedGameElement = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    setLoadingIndex(null)
  }, [selected])

  useEffect(() => {
    if (selected === 'custom') {
      setFetchedCache((prev) => ({
        ...prev,
        custom: {},
      }))
    }
  }, [refreshTrigger, selected])

  useEffect(() => {
    if (
      selected !== 'tournament' &&
      selected !== 'lichess' &&
      selected !== 'hb'
    ) {
      const isAlreadyFetched = fetchedCache[selected]?.[currentPage]

      if (!isAlreadyFetched) {
        setLoading(true)

        setFetchedCache((prev) => ({
          ...prev,
          [selected]: { ...prev[selected], [currentPage]: true },
        }))

        fetchMaiaGameList(selected, currentPage)
          .then((data) => {
            let parsedGames: CachedGameEntry[] = []

            if (selected === 'favorites') {
              parsedGames = data.games.map((game: any) => {
                const type = game.game_type || game.type
                const customName = formatSavedName(
                  game.custom_name,
                  type,
                  game.created_time,
                )
                return {
                  id: game.game_id || game.id,
                  type,
                  label: customName || game.label || 'Untitled',
                  result: game.result || '*',
                  pgn: game.pgn,
                  is_favorited: true, // All games in favorites are favorited
                  custom_name: customName,
                  playerColor: game.player_color,
                  ...gameTimes(game),
                }
              })
            } else {
              if (selected === 'custom') {
                parsedGames = data.games.map((game: any) => ({
                  id: game.game_id || game.id,
                  type: 'custom',
                  label: game.custom_name || 'Custom Game',
                  result: game.result || '*',
                  is_favorited: game.is_favorited,
                  custom_name: game.custom_name,
                  ...gameTimes(game),
                }))
              } else {
                const parse = (
                  game: {
                    game_id: string
                    maia_name: string
                    result: string
                    player_color: 'white' | 'black'
                    created_time?: string
                    ended_time?: string | null
                    is_favorited?: boolean
                    custom_name?: string
                  },
                  type: string,
                ) => {
                  const maia = formatMaiaName(game.maia_name, game.created_time)
                  const customName = formatSavedName(
                    game.custom_name,
                    type,
                    game.created_time,
                  )

                  const defaultLabel =
                    game.player_color === 'white'
                      ? `You vs. ${maia}`
                      : `${maia} vs. You`

                  return {
                    id: game.game_id,
                    label: customName || defaultLabel,
                    result: game.result,
                    type,
                    is_favorited: game.is_favorited || false,
                    custom_name: customName,
                    playerColor: game.player_color,
                    ...gameTimes(game),
                  }
                }

                parsedGames = data.games.map((game: GameData) =>
                  parse(game, selected),
                )
              }
            }
            const calculatedTotalPages =
              data.total_pages || Math.ceil(data.total_games / 25)

            setTotalPagesCache((prev) => ({
              ...prev,
              [selected]: calculatedTotalPages,
            }))

            setGamesByPage((prev) => ({
              ...prev,
              [selected]: {
                ...prev[selected],
                [currentPage]: parsedGames,
              },
            }))

            const favoritedIds = new Set<string>(
              parsedGames
                .filter((game: any) => game.is_favorited)
                .map((game: any) => game.id as string),
            )
            setFavoritedGameIds(
              (prev) => new Set<string>([...prev, ...favoritedIds]),
            )

            setLoading(false)
          })
          .catch(() => {
            setFetchedCache((prev) => {
              const newCache = { ...prev }
              delete newCache[selected][currentPage]
              return newCache
            })
            setLoading(false)
          })
      }
    }
  }, [selected, currentPage, fetchedCache])

  useEffect(() => {
    if (selected === 'hb') {
      const gameType = hbSubsection === 'hand' ? 'hand' : 'brain'
      const isAlreadyFetched = fetchedCache[gameType]?.[currentPage]

      if (!isAlreadyFetched) {
        setLoading(true)

        setFetchedCache((prev) => ({
          ...prev,
          [gameType]: { ...prev[gameType], [currentPage]: true },
        }))

        fetchMaiaGameList(gameType, currentPage)
          .then((data) => {
            const parse = (
              game: {
                game_id: string
                maia_name: string
                result: string
                player_color: 'white' | 'black'
                created_time?: string
                ended_time?: string | null
                is_favorited?: boolean
                custom_name?: string
              },
              type: string,
            ) => {
              const maia = formatMaiaName(game.maia_name, game.created_time)
              const customName = formatSavedName(
                game.custom_name,
                type,
                game.created_time,
              )

              const defaultLabel =
                game.player_color === 'white'
                  ? `You vs. ${maia}`
                  : `${maia} vs. You`

              return {
                id: game.game_id,
                label: customName || defaultLabel,
                result: game.result,
                type,
                is_favorited: game.is_favorited || false,
                custom_name: customName,
                playerColor: game.player_color,
                ...gameTimes(game),
              }
            }

            const parsedGames = data.games.map((game: GameData) =>
              parse(game, gameType),
            )
            const calculatedTotalPages =
              data.total_pages || Math.ceil(data.total_games / 25)

            setTotalPagesCache((prev) => ({
              ...prev,
              [gameType]: calculatedTotalPages,
            }))

            setGamesByPage((prev) => ({
              ...prev,
              [gameType]: {
                ...prev[gameType],
                [currentPage]: parsedGames,
              },
            }))

            const favoritedIds = new Set<string>(
              parsedGames
                .filter((game: any) => game.is_favorited)
                .map((game: any) => game.id as string),
            )
            setFavoritedGameIds(
              (prev) => new Set<string>([...prev, ...favoritedIds]),
            )

            setLoading(false)
          })
          .catch(() => {
            setFetchedCache((prev) => {
              const newCache = { ...prev }
              delete newCache[gameType][currentPage]
              return newCache
            })
            setLoading(false)
          })
      }
    }
  }, [selected, hbSubsection, currentPage, fetchedCache])

  useEffect(() => {
    if (selected === 'hb') {
      const gameType = hbSubsection === 'hand' ? 'hand' : 'brain'
      if (totalPagesCache[gameType]) {
        setTotalPages(totalPagesCache[gameType])
      } else {
        setTotalPages(1)
      }
      setCurrentPage(currentPagePerTab[gameType] || 1)
    } else if (totalPagesCache[selected]) {
      setTotalPages(totalPagesCache[selected])
      setCurrentPage(currentPagePerTab[selected] || 1)
    } else if (selected === 'lichess' || selected === 'tournament') {
      setTotalPages(1)
      setCurrentPage(1)
    } else if (selected === 'custom') {
      setTotalPages(totalPagesCache['custom'] || 1)
      setCurrentPage(currentPagePerTab['custom'] || 1)
    } else {
      setTotalPages(1)
      setCurrentPage(currentPagePerTab[selected] || 1)
    }
  }, [selected, hbSubsection, totalPagesCache, currentPagePerTab])

  const handlePageChange = (newPage: number) => {
    if (newPage >= 1 && newPage <= totalPages) {
      setCurrentPage(newPage)
      if (selected === 'hb') {
        const gameType = hbSubsection === 'hand' ? 'hand' : 'brain'
        setCurrentPagePerTab((prev) => ({
          ...prev,
          [gameType]: newPage,
        }))
      } else {
        setCurrentPagePerTab((prev) => ({
          ...prev,
          [selected]: newPage,
        }))
      }
    }
  }

  const getDisplayName = (game: CachedGameEntry) => {
    return customNameOverrides[game.id] ?? game.custom_name ?? game.label
  }

  const openEditModal = (game: CachedGameEntry) => {
    const displayName = getDisplayName(game)
    setEditModal({
      isOpen: true,
      game: {
        ...game,
        custom_name: displayName,
        label: displayName,
      },
    })
  }

  const handleToggleFavorite = async (game: CachedGameEntry) => {
    const isCurrentlyFavorited = favoritedGameIds.has(game.id)
    const effectiveName = getDisplayName(game)

    setFavoritedGameIds((prev) => {
      const next = new Set(prev)
      if (isCurrentlyFavorited) {
        next.delete(game.id)
      } else {
        next.add(game.id)
      }
      return next
    })

    try {
      if (isCurrentlyFavorited) {
        await removeFavoriteGame(game.id, game.type)
      } else {
        await addFavoriteGame(
          {
            ...game,
            label: effectiveName,
          },
          effectiveName,
        )
      }
    } catch (error) {
      console.error('Failed to toggle favourite', error)
    }

    const reconcileFavoriteIds = () => {
      setFavoritedGameIds((prev) => {
        const next = new Set(prev)
        if (isCurrentlyFavorited) {
          next.delete(game.id)
        } else {
          next.add(game.id)
        }
        return next
      })
    }

    try {
      const updatedFavorites = await getFavoritesAsWebGames()
      const favoriteIds = new Set(updatedFavorites.map((f) => f.id))

      if (isCurrentlyFavorited) {
        favoriteIds.delete(game.id)
      } else {
        favoriteIds.add(game.id)
      }

      setFavoritedGameIds(favoriteIds)
      setFavoritesInitialized(true)
    } catch (error) {
      console.error('Failed to refresh favourites', error)
      reconcileFavoriteIds()
      setFavoritesInitialized(true)
    }

    const currentSectionKey =
      selected === 'hb'
        ? hbSubsection === 'hand'
          ? 'hand'
          : 'brain'
        : selected

    if (
      currentSectionKey === 'play' ||
      currentSectionKey === 'hand' ||
      currentSectionKey === 'brain' ||
      currentSectionKey === 'custom'
    ) {
      setGamesByPage((prev) => {
        const sectionPages = prev[currentSectionKey]
        if (!sectionPages) return prev

        const updatedSectionPages: { [page: number]: CachedGameEntry[] } = {}
        let sectionMutated = false

        Object.entries(sectionPages).forEach(([pageKey, gameList]) => {
          if (!gameList) return

          const index = gameList.findIndex((entry) => entry.id === game.id)
          if (index !== -1) {
            sectionMutated = true
            const newList = [...gameList]
            newList[index] = {
              ...newList[index],
              is_favorited: !isCurrentlyFavorited,
            }
            updatedSectionPages[Number(pageKey)] = newList
          } else {
            updatedSectionPages[Number(pageKey)] = gameList
          }
        })

        if (!sectionMutated) {
          return prev
        }

        return {
          ...prev,
          [currentSectionKey]: updatedSectionPages,
        }
      })
    }

    if (isCurrentlyFavorited) {
      setGamesByPage((prev) => {
        const favoritesPages = prev.favorites
        if (!favoritesPages) return prev

        const updatedFavorites: { [page: number]: CachedGameEntry[] } = {}
        let favoritesMutated = false

        Object.entries(favoritesPages).forEach(([pageKey, gameList]) => {
          if (!gameList) return
          const filtered = gameList.filter((entry) => entry.id !== game.id)
          if (filtered.length !== gameList.length) {
            favoritesMutated = true
          }
          updatedFavorites[Number(pageKey)] = filtered
        })

        if (!favoritesMutated) {
          return prev
        }

        return {
          ...prev,
          favorites: updatedFavorites,
        }
      })
    } else {
      setGamesByPage((prev) => ({
        ...prev,
        favorites: {},
      }))
    }

    setFetchedCache((prev) => ({
      ...prev,
      favorites: {},
    }))
  }

  const updateCachedGameNames = (gameId: string, newName: string) => {
    setGamesByPage((prev) => {
      let mutated = false
      const next = { ...prev }

      Object.entries(prev).forEach(([sectionKey, pages]) => {
        const sectionPages = { ...pages }
        let sectionMutated = false

        Object.entries(pages).forEach(([pageKey, gameList]) => {
          if (!gameList) return
          let pageMutated = false

          const updatedList = gameList.map((entry) => {
            if (entry.id === gameId) {
              pageMutated = true
              return {
                ...entry,
                label: newName,
                custom_name: newName,
              }
            }
            return entry
          })

          if (pageMutated) {
            sectionMutated = true
            mutated = true
            sectionPages[Number(pageKey)] = updatedList
          }
        })

        if (sectionMutated) {
          next[sectionKey] = sectionPages
        }
      })

      return mutated ? next : prev
    })
  }

  const handleSaveGameName = async (newName: string) => {
    if (!editModal.game) return
    const trimmedName = newName.trim()
    if (!trimmedName) return

    try {
      await updateFavoriteName(
        editModal.game.id,
        trimmedName,
        editModal.game.type,
      )
    } catch (error) {
      console.error('Failed to update game name', error)
      return
    }

    setCustomNameOverrides((prev) => ({
      ...prev,
      [editModal.game!.id]: trimmedName,
    }))

    updateCachedGameNames(editModal.game.id, trimmedName)
    setEditModal({ isOpen: false, game: null })
  }

  const handleDeleteCustomGame = async () => {
    if (!editModal.game || editModal.game.type !== 'custom') return
    const deletedGameId = editModal.game.id

    try {
      await deleteCustomGame(editModal.game.id)
    } catch (error) {
      console.error('Failed to delete custom game', error)
      return
    }
    forgetImportedVariations(deletedGameId)

    setGamesByPage((prev) => {
      const next = { ...prev }
      let mutated = false

      ;['custom', 'favorites'].forEach((sectionKey) => {
        const pages = prev[sectionKey]
        if (!pages) return

        const updatedPages: { [page: number]: CachedGameEntry[] } = {}
        let sectionMutated = false

        Object.entries(pages).forEach(([pageKey, gameList]) => {
          if (!gameList) return
          const filtered = gameList.filter(
            (entry) => entry.id !== deletedGameId,
          )
          if (filtered.length !== gameList.length) {
            sectionMutated = true
            mutated = true
          }
          updatedPages[Number(pageKey)] = filtered
        })

        if (sectionMutated) {
          next[sectionKey] = updatedPages
        }
      })

      return mutated ? next : prev
    })

    setCustomNameOverrides((prev) => {
      if (!(deletedGameId in prev)) {
        return prev
      }
      const { [deletedGameId]: _removed, ...rest } = prev
      return rest
    })

    setFavoritedGameIds((prev) => {
      if (!prev.has(deletedGameId)) {
        return prev
      }
      const next = new Set(prev)
      next.delete(deletedGameId)
      return next
    })

    setFetchedCache((prev) => ({
      ...prev,
      custom: {},
      favorites: {},
    }))

    try {
      const updatedFavorites = await getFavoritesAsWebGames()
      const favoriteIds = new Set(updatedFavorites.map((f) => f.id))
      favoriteIds.delete(deletedGameId)
      setFavoritedGameIds(favoriteIds)
      setFavoritesInitialized(true)
    } catch (error) {
      console.error('Failed to refresh favourites after deletion', error)
      setFavoritesInitialized(true)
    }

    setEditModal({ isOpen: false, game: null })
  }

  const getCurrentGames = (): CachedGameEntry[] => {
    if (selected === 'play') {
      return gamesByPage.play[currentPage] || []
    } else if (selected === 'hb') {
      const gameType = hbSubsection === 'hand' ? 'hand' : 'brain'
      return gamesByPage[gameType]?.[currentPage] || []
    } else if (selected === 'custom') {
      return gamesByPage['custom']?.[currentPage] || []
    } else if (selected === 'lichess') {
      return analysisLichessList as CachedGameEntry[]
    } else if (selected === 'favorites') {
      return gamesByPage.favorites[currentPage] || []
    }
    return []
  }

  const games = getCurrentGames()
  const paged = selected !== 'lichess' && selected !== 'tournament'
  const openGame = (game: CachedGameEntry) => {
    router.push(`/analysis/${game.id}/${game.type}`)
    onGameSelected?.()
  }

  return analysisTournamentList ? (
    // Escape closes the rename box alone when it is open, not the picker.
    // eslint-disable-next-line jsx-a11y/no-static-element-interactions
    <div
      id="analysis-game-list"
      className="relative flex min-h-0 w-full flex-1 flex-col md:flex-row"
      onKeyDown={(event) => {
        if (event.key === 'Escape' && editModal.isOpen) {
          event.stopPropagation()
          setEditModal({ isOpen: false, game: null })
        }
      }}
    >
      <div
        role="tablist"
        aria-label="Game lists"
        className="grid shrink-0 select-none grid-cols-2 gap-1 border-b border-glass-border p-2 sm:grid-cols-3 md:flex md:w-56 md:flex-col md:border-b-0 md:border-r md:p-3"
      >
        {SOURCES.map((source) => {
          const active = selected === source.name
          return (
            <button
              key={source.name}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setSelected(source.name)}
              className={`flex min-h-10 min-w-0 items-center gap-2 rounded-md px-2.5 py-2 text-left text-[13px] leading-tight transition-colors md:w-full md:px-3 md:text-sm ${
                active
                  ? 'bg-white/10 text-white'
                  : 'text-white/70 hover:bg-white/5 hover:text-white'
              }`}
            >
              {!source.icon ? (
                <img
                  src="/assets/icons/lichess.svg"
                  className={`h-[18px] w-[18px] shrink-0 ${active ? '' : 'opacity-70'}`}
                  alt=""
                />
              ) : (
                <span
                  className={`material-symbols-outlined !text-lg ${source.name === 'favorites' && active ? 'material-symbols-filled' : ''}`}
                >
                  {source.icon}
                </span>
              )}
              <span>{source.label}</span>
            </button>
          )
        })}
      </div>

      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        {selected === 'hb' && (
          <div className="flex shrink-0 gap-1 border-b border-glass-border px-4 py-2">
            {(
              [
                ['hand', 'Hand', 'back_hand'],
                ['brain', 'Brain', 'neurology'],
              ] as const
            ).map(([section, label, icon]) => (
              <button
                key={section}
                type="button"
                aria-pressed={hbSubsection === section}
                onClick={() => setHbSubsection(section)}
                className={`flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm transition-colors ${
                  hbSubsection === section
                    ? 'bg-white/10 text-white'
                    : 'text-white/70 hover:bg-white/5 hover:text-white'
                }`}
              >
                <span className="material-symbols-outlined !text-base">
                  {icon}
                </span>
                <span>{label}</span>
              </button>
            ))}
          </div>
        )}

        <div className="red-scrollbar flex min-h-0 flex-1 flex-col overflow-y-auto">
          {loading ? (
            <div className="flex flex-1 items-center justify-center py-10">
              <div className="h-8 w-8 animate-spin rounded-full border-b-2 border-white"></div>
            </div>
          ) : selected === 'tournament' ? (
            listKeys.map((id, i) => (
              <Tournament
                key={i}
                id={id}
                index={i}
                openIndex={openIndex}
                currentId={currentId}
                openElement={openElement as React.RefObject<HTMLDivElement>}
                setOpenIndex={setOpenIndex}
                loadingIndex={loadingIndex}
                setLoadingIndex={setLoadingIndex}
                selectedGameElement={
                  selectedGameElement as React.RefObject<HTMLButtonElement>
                }
                analysisTournamentList={analysisTournamentList}
                onGameSelected={onGameSelected}
              />
            ))
          ) : (
            games.map((game) => {
              const selectedGame = !!currentId && currentId[0] === game.id
              const isFavorited =
                favoritedGameIds.has(game.id) ||
                (!favoritesInitialized && Boolean(game.is_favorited))
              const displayName = getDisplayName(game)
              const outcome = outcomeOf(game.result, game.playerColor)
              const typeLabel =
                selected === 'favorites' ? TYPE_LABELS[game.type] : undefined
              return (
                <div
                  key={game.id}
                  data-game-row
                  className={`group flex w-full shrink-0 items-center border-b border-glass-border pr-2 transition-colors ${
                    selectedGame ? 'bg-white/10' : 'hover:bg-white/5'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => openGame(game)}
                    aria-current={selectedGame ? 'true' : undefined}
                    className="flex min-h-[3.25rem] min-w-0 flex-1 cursor-pointer items-center gap-3 py-2 pl-4 pr-2 text-left"
                  >
                    {/* The side the visitor played, where the list knows. */}
                    <span className="flex w-4 shrink-0 justify-center">
                      {game.playerColor ? (
                        <span
                          title={`You played ${game.playerColor}`}
                          className={`h-3 w-3 rounded-full ${
                            game.playerColor === 'white'
                              ? 'bg-white'
                              : 'border border-white/50 bg-black'
                          }`}
                        />
                      ) : (
                        <span className="material-symbols-outlined !text-base text-white/40">
                          chess
                        </span>
                      )}
                    </span>
                    <span className="flex min-w-0 flex-1 flex-col">
                      <span
                        data-game-name
                        className="truncate text-sm text-white/95"
                      >
                        {displayName}
                      </span>
                      <span className="flex items-center gap-1.5 truncate text-xs text-white/60">
                        <TimeAgo
                          time={game.createdAt}
                          end={game.endedAt}
                          format="long"
                        />
                        {typeLabel && <span>{typeLabel}</span>}
                        {selectedGame && (
                          <span className="text-human-2">Open now</span>
                        )}
                      </span>
                    </span>
                    {outcome && (
                      <span
                        data-game-outcome
                        className={`shrink-0 whitespace-nowrap rounded px-2 py-0.5 text-xs ${OUTCOME_CLASSES[outcome.tone]}`}
                      >
                        {outcome.label}
                      </span>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleToggleFavorite(game)}
                    className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-md transition hover:bg-white/10 ${
                      isFavorited
                        ? 'text-yellow-400 hover:text-yellow-300'
                        : 'text-white/50 hover:text-white'
                    }`}
                    aria-label={
                      isFavorited
                        ? 'Remove from favourites'
                        : 'Add to favourites'
                    }
                    title={
                      isFavorited
                        ? 'Remove from favourites'
                        : 'Add to favourites'
                    }
                  >
                    <span
                      className={`material-symbols-outlined !text-lg ${isFavorited ? 'material-symbols-filled' : ''}`}
                    >
                      star
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => openEditModal(game)}
                    className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md text-white/50 transition hover:bg-white/10 hover:text-white"
                    aria-label="Rename game"
                    title="Rename game"
                  >
                    <span className="material-symbols-outlined !text-lg">
                      edit
                    </span>
                  </button>
                </div>
              )
            })
          )}
          {selected === 'lichess' && user && !user.lichessId ? (
            // A guest's Lichess games can't be listed until they sign in.
            <div className="flex flex-1 flex-col items-center justify-center gap-3 px-6 py-10 text-center">
              <p className="max-w-xs text-sm text-white/80">
                Sign in with Lichess to see your recent Lichess games here and
                analyze them with Maia.
              </p>
              <button
                onClick={() => connectLichess('analysis_lichess_tab')}
                className="flex items-center gap-2 rounded-md bg-human-4 px-3 py-2 text-sm font-medium text-white transition-colors duration-200 hover:bg-human-4/80"
              >
                <img
                  src="/assets/icons/lichess.svg"
                  className="h-4 w-4"
                  alt=""
                />
                Sign in with Lichess
              </button>
            </div>
          ) : (
            selected !== 'tournament' &&
            games.length === 0 &&
            !loading && (
              <div className="flex flex-1 items-center justify-center px-6 py-10">
                <p className="max-w-xs text-center text-sm text-white/70">
                  {EMPTY_MESSAGES[selected]}
                </p>
              </div>
            )
          )}
        </div>

        {paged && totalPages > 1 && (
          <div className="flex shrink-0 items-center justify-between border-t border-glass-border px-4 py-2">
            <span className="text-xs text-white/70">
              Page {currentPage} of {totalPages}
            </span>
            <div className="flex items-center gap-1">
              {(
                [
                  ['first_page', 'First page', 1, currentPage === 1],
                  [
                    'arrow_back_ios',
                    'Newer games',
                    currentPage - 1,
                    currentPage === 1,
                  ],
                  [
                    'arrow_forward_ios',
                    'Older games',
                    currentPage + 1,
                    currentPage === totalPages,
                  ],
                  [
                    'last_page',
                    'Last page',
                    totalPages,
                    currentPage === totalPages,
                  ],
                ] as const
              ).map(([icon, label, page, disabled]) => (
                <button
                  key={icon}
                  type="button"
                  onClick={() => handlePageChange(page)}
                  disabled={disabled}
                  aria-label={label}
                  title={label}
                  className="flex h-9 w-9 items-center justify-center rounded-md text-white/80 transition hover:bg-white/10 hover:text-white disabled:opacity-30 disabled:hover:bg-transparent"
                >
                  <span
                    className={`material-symbols-outlined ${icon.endsWith('_ios') ? '!text-sm' : '!text-xl'}`}
                  >
                    {icon}
                  </span>
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
      <FavoriteModal
        isOpen={editModal.isOpen}
        currentName={editModal.game ? getDisplayName(editModal.game) : ''}
        onClose={() => setEditModal({ isOpen: false, game: null })}
        onSave={handleSaveGameName}
        onDelete={
          editModal.game && editModal.game.type === 'custom'
            ? handleDeleteCustomGame
            : undefined
        }
        title="Edit Game"
      />
    </div>
  ) : null
}
