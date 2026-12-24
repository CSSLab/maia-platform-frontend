import { useTour } from 'src/contexts'
import { tourConfigs } from 'src/constants/tours'
import { ProvisionalMark, RatedUnit } from './Rating'

interface Props {
  title: string
  /** The page's tour, which the help button starts again. */
  tour: 'train' | 'turing'
  /** The player's rating on this page, when it is known. */
  rating?: number
  provisional?: boolean
  unit?: RatedUnit
  className?: string
}

/**
 * The slim row a phone's training page opens with: what the page is, the
 * player's rating on it, and the page's help.
 */
export const PhoneTitleRow: React.FC<Props> = ({
  title,
  tour,
  rating,
  provisional,
  unit,
  className = '',
}: Props) => {
  const { startTour } = useTour()

  return (
    <div
      className={`flex h-10 w-full items-center gap-2 pl-3 pr-1 ${className}`.trim()}
    >
      <h2 className="text-[15px] font-semibold text-white">{title}</h2>
      {rating != undefined ? (
        <span className="text-[13px] tabular-nums text-white/50">
          Your rating {rating}
          {provisional ? <ProvisionalMark own unit={unit} /> : null}
        </span>
      ) : null}
      <button
        type="button"
        aria-label={`How ${title} works`}
        className="material-symbols-outlined ml-auto flex h-10 w-10 touch-manipulation items-center justify-center !text-[20px] text-white/50 active:text-white"
        onClick={() => {
          const config = tourConfigs[tour]
          startTour(config.id, config.steps, true)
        }}
      >
        help
      </button>
    </div>
  )
}
