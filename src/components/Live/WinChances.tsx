import React, { useMemo, useState } from 'react'

import { feedBar } from 'src/components/WCh/feed'
import { useElementSize } from 'src/components/WCh/ui'

import { chanceBands, moveTicks, scoreLine } from './chances'
import { LivePly, formatEval, formatShare } from './feed'

// The bar beside the board's colours: White's share white, the draw grey,
// Black's dark (a step lighter than the bar's, so it stands out from the
// page behind the chart).
const WHITE = '#f1eee9'
const BLACK = '#4d4748'
const DRAW = '#8f8a88'
/** Text for Black's numbers (its own colour can't be read on the page). */
const BLACK_INK = '#cfc9c4'
const FOCUS = '#ff967e'
const KEYLINE = '#1a181c'
const ENGINE = '#5a9dd7'
const MUTED = '#b7aeb3'
/** A live game's chart is at least this many plies wide, so an opening isn't stretched. */
const MIN_SPAN = 40

/** The chart's width from which the legend has room for Stockfish's reading. */
const LEGEND_FROM = 500

const clamp = (v: number, lo: number, hi: number) =>
  Math.max(lo, Math.min(v, hi))

/** "15. Nf3" or "15... Bf6" for the move that led to `ply`; "Start" for 0. */
const moveLabel = (ply: number, p: LivePly | undefined) =>
  ply === 0
    ? 'Start'
    : `${Math.ceil(ply / 2)}${ply % 2 ? '.' : '...'} ${p?.played?.san ?? ''}`

interface Props {
  plies: Map<number, LivePly>
  /** The last ply of the game so far. */
  last: number
  /** The ply on the board. */
  at: number
  onPick: (ply: number) => void
  className?: string
}

/**
 * Maia's win chances through the game as one 100% stack: Black's from the
 * top edge, White's from the bottom, the draw between them, with Stockfish's
 * expected score for White as a line over it. Pointing reads a move off;
 * clicking goes to it.
 */
export const WinChances: React.FC<Props> = ({
  plies,
  last,
  at,
  onPick,
  className = '',
}) => {
  const [ref, { width: w, height: h }] = useElementSize<HTMLDivElement>()
  const [hover, setHover] = useState<number | null>(null)

  const left = 36
  const right = 35
  const start = 4
  const end = Math.max(start + 40, h - 15)
  const width = Math.max(1, w - left - right)
  const span = Math.max(last, MIN_SPAN)
  const x = (p: number) => left + (width * p) / span

  const { bands, engine } = useMemo(() => {
    const bars = Array.from({ length: last + 1 }, (_, i) =>
      feedBar(plies.get(i)),
    )
    const scores = Array.from(
      { length: last + 1 },
      (_, i) => plies.get(i)?.sf_wp ?? null,
    )
    return {
      bands: chanceBands(bars, x, start, end),
      engine: scoreLine(scores, x, start, end),
    }
    // x depends on these only.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [plies, last, width, span, end])

  const plyAt = (event: React.MouseEvent<SVGSVGElement>) => {
    const rect = event.currentTarget.getBoundingClientRect()
    const px = ((event.clientX - rect.left) * w) / rect.width - left
    if (px < -3 || px > width + 4) return null
    const p = clamp(Math.round((px * span) / width), 0, span)
    return p <= last ? p : null
  }

  const focus = clamp(hover ?? at, 0, Math.max(0, last))
  const focused = plies.get(focus)
  const bar = feedBar(focused)
  const focusX = x(focus)
  const label = moveLabel(focus, focused)
  const labelHalf = label.length * 3.1 + 5
  const labelX = clamp(focusX, left + labelHalf, left + width - labelHalf)
  const ticks = moveTicks(span, width)
  const y = (fromTop: number) => start + (end - start) * fromTop
  // A side's name sits on its area where the area is tall enough at that edge.
  const firstBar = feedBar(plies.get(0)) ?? bar
  const roomFor = (share: number | undefined) =>
    share != null && share * (end - start) >= 20

  return (
    <div className={`flex min-h-0 flex-col ${className}`}>
      <div className="flex items-center justify-between gap-3 px-3 pt-2 text-xs">
        <span className="whitespace-nowrap font-semibold text-white">
          Maia win chances
        </span>
        <span className="flex items-center gap-3 whitespace-nowrap tabular-nums text-white/70">
          {bar ? (
            <>
              {(
                [
                  ['Black', BLACK, bar[2]],
                  ['Draw', DRAW, bar[1]],
                  ['White', WHITE, bar[0]],
                ] as [string, string, number][]
              ).map(([name, colour, share]) => (
                <span key={name} className="flex items-center gap-1">
                  <span
                    className="inline-block h-2.5 w-2.5 rounded-[2px] ring-1 ring-inset ring-white/40"
                    style={{ background: colour }}
                  />
                  {name} {formatShare(share)}
                </span>
              ))}
            </>
          ) : null}
          {/* Only where the line has room for it (a wide chart). */}
          {w >= LEGEND_FROM ? (
            <span className="flex items-center gap-1" style={{ color: ENGINE }}>
              <span
                className="inline-block h-0.5 w-3"
                style={{ background: ENGINE }}
              />
              Stockfish {formatEval(focused?.sf_eval_cp, focused?.sf_mate)}
            </span>
          ) : null}
        </span>
      </div>
      <div ref={ref} className="relative min-h-0 flex-1 tabular-nums">
        {w > 0 && h > 0 ? (
          <svg
            width={w}
            height={h}
            className="absolute inset-0 block cursor-crosshair"
            role="img"
            aria-label="Maia's win chances over the game, with Stockfish's expected score for White"
            onMouseMove={(e) => setHover(plyAt(e))}
            onMouseLeave={() => setHover(null)}
            onTouchEnd={() => setHover(null)}
            onClick={(e) => {
              const p = plyAt(e)
              if (p != null) {
                setHover(null)
                onPick(p)
              }
            }}
          >
            <rect
              x={left}
              y={start}
              width={width}
              height={end - start}
              rx={4}
              fill="#151215"
              fillOpacity={0.58}
            />
            <path d={bands.draw} fill={DRAW} />
            <path d={bands.top} fill={BLACK} />
            <path d={bands.bottom} fill={WHITE} />
            {/* The plot's edge, so Black's dark band shows against the page. */}
            <rect
              x={left}
              y={start}
              width={width}
              height={end - start}
              rx={4}
              fill="none"
              stroke="#ffffff70"
            />
            {ticks.map((move) => (
              <line
                key={move}
                x1={x(move * 2)}
                x2={x(move * 2)}
                y1={start}
                y2={end}
                stroke="#ffffff13"
              />
            ))}
            {[0.25, 0.5, 0.75].map((v) => (
              <line
                key={v}
                x1={left}
                x2={left + width}
                y1={y(v)}
                y2={y(v)}
                stroke={v === 0.5 ? '#00000070' : '#00000038'}
                strokeDasharray="3 4"
              />
            ))}
            <path
              d={engine}
              fill="none"
              stroke={KEYLINE}
              strokeOpacity={0.55}
              strokeWidth={3.2}
              strokeLinejoin="round"
            />
            <path
              d={engine}
              fill="none"
              stroke={ENGINE}
              strokeWidth={1.5}
              strokeLinejoin="round"
            />
            {/* Black's scale on the left, from the top; White's on the right. */}
            {[0, 50, 100].map((v) => (
              <React.Fragment key={v}>
                <text
                  x={left - 6}
                  y={clamp(y(v / 100), start + 6, end - 6)}
                  textAnchor="end"
                  dominantBaseline="central"
                  fontSize={10}
                  fill={BLACK_INK}
                >
                  {v}%
                </text>
                <text
                  x={left + width + 6}
                  y={clamp(y(1 - v / 100), start + 6, end - 6)}
                  dominantBaseline="central"
                  fontSize={10}
                  fill={WHITE}
                >
                  {v}%
                </text>
              </React.Fragment>
            ))}
            {roomFor(firstBar?.[2]) ? (
              <text
                x={left + 7}
                y={start + 13}
                fontSize={11.5}
                fontWeight={650}
                fill={WHITE}
                fillOpacity={0.85}
                pointerEvents="none"
              >
                Black wins
              </text>
            ) : null}
            {roomFor(firstBar?.[0]) ? (
              <text
                x={left + 7}
                y={end - 8}
                fontSize={11.5}
                fontWeight={650}
                fill="#171518"
                pointerEvents="none"
              >
                White wins
              </text>
            ) : null}
            {hover != null && at <= last ? (
              <line
                x1={x(at)}
                x2={x(at)}
                y1={start}
                y2={end}
                stroke="#ffffff60"
                strokeDasharray="2 2"
              />
            ) : null}
            {last >= 0 ? (
              <g pointerEvents="none">
                <line
                  x1={focusX}
                  x2={focusX}
                  y1={start}
                  y2={end}
                  stroke={KEYLINE}
                  strokeWidth={4.5}
                />
                <line
                  x1={focusX}
                  x2={focusX}
                  y1={start}
                  y2={end}
                  stroke={FOCUS}
                  strokeWidth={2}
                />
                {bar ? (
                  <>
                    <circle
                      cx={focusX}
                      cy={y(bar[2])}
                      r={3.2}
                      fill={BLACK}
                      stroke="#ffffffb0"
                      strokeWidth={1.4}
                    />
                    <circle
                      cx={focusX}
                      cy={y(1 - bar[0])}
                      r={3.2}
                      fill={WHITE}
                      stroke={KEYLINE}
                      strokeWidth={1.4}
                    />
                  </>
                ) : null}
              </g>
            ) : null}
            <text
              x={left - 6}
              textAnchor="end"
              y={h - 2}
              fontSize={10}
              fill={MUTED}
            >
              Move
            </text>
            {ticks
              .filter(
                (move) =>
                  Math.abs(x(move * 2) - labelX) > labelHalf + 10 &&
                  x(move * 2) < left + width - 5,
              )
              .map((move) => (
                <text
                  key={move}
                  x={x(move * 2)}
                  y={h - 2}
                  fontSize={10}
                  textAnchor="middle"
                  fill={MUTED}
                >
                  {move}
                </text>
              ))}
            {last >= 0 ? (
              <text
                x={labelX}
                y={h - 2}
                textAnchor="middle"
                fill={FOCUS}
                fontSize={11}
                fontWeight={600}
              >
                {label}
              </text>
            ) : null}
          </svg>
        ) : null}
      </div>
    </div>
  )
}
