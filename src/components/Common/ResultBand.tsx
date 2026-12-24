const signed = (change: number) =>
  `${change > 0 ? '+' : '\u2212'}${Math.abs(change)}`

interface Props {
  headline: React.ReactNode
  detail?: React.ReactNode
  /** What the result did to the player's rating; nothing is said of none. */
  change?: number
  /** The rating after it, said under the change. */
  rating?: number
}

/**
 * A phone's status band under the board: what is asked of the player, or how
 * it went, and what that did to their rating. A right and a wrong answer look
 * the same, as a win and a loss do on the play screen; only the rating's
 * change takes a colour.
 */
export const ResultBand: React.FC<Props> = ({
  headline,
  detail,
  change,
  rating,
}: Props) => (
  <div className="flex min-h-[58px] w-full items-center justify-between gap-4 bg-white/[0.08] px-3 py-2">
    <div className="min-w-0">
      <p
        className="truncate text-[19px] font-bold leading-tight text-white"
        role="status"
      >
        {headline}
      </p>
      {detail ? (
        <p className="truncate text-[13px] leading-snug text-white/65">
          {detail}
        </p>
      ) : null}
    </div>
    {change ? (
      <div className="shrink-0 text-right">
        <p
          className={`text-[19px] font-bold tabular-nums leading-tight ${
            change > 0 ? 'text-green-400' : 'text-red-400'
          }`}
        >
          {signed(change)}
        </p>
        {rating != undefined ? (
          <p className="text-[13px] tabular-nums leading-snug text-white/65">
            Rating {rating}
          </p>
        ) : null}
      </div>
    ) : null}
  </div>
)

/** The quiet and the main button of a phone's row of actions. */
export const bandButton = {
  quiet:
    'h-11 flex-1 basis-0 touch-manipulation whitespace-nowrap rounded-md border border-glass-border bg-glass text-sm font-semibold text-white/90 transition-colors duration-200 active:bg-glass-stronger disabled:opacity-40',
  main: 'h-11 flex-1 basis-0 touch-manipulation whitespace-nowrap rounded-md bg-human-4 text-sm font-semibold text-white transition-colors duration-200 active:bg-human-4/80 disabled:bg-glass disabled:text-white/40',
}
