import { Dispatch, SetStateAction } from 'react'
import { WorldChampionshipGameListEntry } from 'src/types'
import { useRouter } from 'next/router'
type Props = {
  id: string
  index: number
  currentId: string[] | null
  openIndex: number | null
  setOpenIndex: (index: number | null) => void
  loadingIndex: number | null
  setLoadingIndex: (index: number | null) => void
  openElement: React.RefObject<HTMLDivElement>
  selectedGameElement: React.RefObject<HTMLButtonElement>
  analysisTournamentList: Map<string, WorldChampionshipGameListEntry[]>
  setCurrentMove?: Dispatch<SetStateAction<number>>
  onGameSelected?: () => void
}

export const Tournament = ({
  id,
  index,
  currentId,
  openIndex,
  openElement,
  setOpenIndex,
  loadingIndex,
  setLoadingIndex,
  selectedGameElement,
  analysisTournamentList,
  onGameSelected,
}: Props) => {
  const router = useRouter()
  const games = analysisTournamentList.get(id)
  const [sectionId, title] = id.split('---')
  const opened = openIndex == index
  return (
    <div
      key={index}
      className="flex flex-col items-center"
      ref={openIndex == index ? openElement : null}
    >
      <button
        className={`flex w-full items-center justify-between border-b border-glass-border px-4 py-3 transition-colors ${opened ? 'bg-white/10' : 'hover:bg-white/5'}`}
        onClick={
          index == openIndex
            ? () => setOpenIndex(null)
            : () => setOpenIndex(index)
        }
      >
        <div className="text-left text-sm text-white/95">{title}</div>
        <span
          className={`material-symbols-outlined !text-xl text-white/60 transition-transform ${opened ? 'rotate-180' : ''}`}
        >
          expand_more
        </span>
      </button>
      <div
        className={`flex w-full flex-col ${openIndex === index ? 'block' : 'hidden'}`}
      >
        {games?.map((game, j) => {
          const routeType = currentId?.[1]
          const isTypedGameRoute =
            routeType === 'lichess' ||
            routeType === 'play' ||
            routeType === 'hand' ||
            routeType === 'brain' ||
            routeType === 'custom' ||
            routeType === 'stream'
          const selected =
            currentId && !isTypedGameRoute
              ? sectionId == currentId[0] &&
                game.game_index == Number.parseInt(currentId[1], 10)
              : false
          return (
            <button
              key={j}
              className={`group relative flex items-center justify-between border-b border-glass-border pr-4 text-left transition-colors ${selected ? 'bg-white/10 font-semibold' : 'hover:bg-white/5'}`}
              onClick={() => {
                setLoadingIndex(j)
                router.push(`/analysis/${sectionId}/${game.game_index}`)
                onGameSelected?.()
              }}
              ref={selected && opened ? selectedGameElement : null}
            >
              <div className="flex min-w-0 items-center justify-start gap-2">
                <div className="flex w-12 shrink-0 justify-center py-2.5">
                  {loadingIndex === j ? (
                    <div className="spinner" />
                  ) : (
                    <p className="text-sm text-secondary">{game.game_index}</p>
                  )}
                </div>
                <div className="truncate text-sm text-white/90">
                  {game.white.split(',')[0]} – {game.black.split(',')[0]}
                </div>
              </div>
              <div className="whitespace-nowrap text-sm font-light text-secondary">
                {game.result?.replace('1/2', '½').replace('1/2', '½')}
              </div>
            </button>
          )
        })}
      </div>
    </div>
  )
}
