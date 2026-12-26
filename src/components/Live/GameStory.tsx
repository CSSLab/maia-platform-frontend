/*
 * A finished game at a glance, as the World Championship's summary showed
 * it: each player's winning chances by Maia (White's up, Black's down) with
 * the key moments on the curve; under it, as a chart of its own, how likely
 * a blunder was in each position; then the key moments as a list. Pointing
 * at a chart reads a move; picking one (or a moment) puts it on the board.
 */
import React, { useEffect, useRef, useState } from 'react'

import { feedBar, feedMark } from 'src/components/WCh/feed'
import { MarkChip, useElementSize } from 'src/components/WCh/ui'

import { LivePlayer, LivePly, formatShare, surname } from './feed'
import { KeyMoment, Side, Why, moverOf } from './summary'

/** The summary's state: the moment on the board, if one is. */
export interface Story {
  /** The ply the picked move led to. */
  at: number | null
  onPick: (ply: number) => void
}

const MAIA = 'rgb(254 127 109)'
const RISK_INK = '#cfc9c4'
// The bar beside the board's colours: White white, Black dark (a step
// lighter than the bar's and outlined, so it stands out from the page).
const INK: Record<Side, string> = { white: '#f1eee9', black: '#4d4748' }
const EDGE = 'rgba(255,255,255,0.85)'
/** Text for a side's numbers. */
const TEXT: Record<Side, string> = { white: '#f1eee9', black: '#cfc9c4' }

const pct = (v: number) => `${Math.round(v * 100)}%`

/** "15. " or "15... " before the move that leads to `ply`. */
const moveNo = (ply: number) =>
  `${Math.ceil(ply / 2)}${ply % 2 ? '. ' : '... '}`

const thinkText = (seconds: number) => {
  const s = Math.round(seconds)
  return s < 60
    ? `${s} seconds on it`
    : `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')} on it`
}

interface Names {
  white: string
  black: string
}

const namesOf = (
  white: LivePlayer | undefined,
  black: LivePlayer | undefined,
): Names => ({
  white: surname(white?.name) || 'White',
  black: surname(black?.name) || 'Black',
})

export const GlanceChart: React.FC<{
  plies: Map<number, LivePly>
  last: number
  moments: KeyMoment[]
  story: Story
  white: LivePlayer | undefined
  black: LivePlayer | undefined
  who: string
}> = ({ plies, last, moments, story, white, black, who }) => {
  const [ref, { width: w }] = useElementSize<HTMLDivElement>()
  const [hover, setHover] = useState<number | null>(null)
  const names = namesOf(white, black)
  // The moves, each with Maia's chances after it.
  const known: { ply: number; W: number; B: number }[] = []
  for (let ply = 1; ply <= last; ply++) {
    const bar = feedBar(plies.get(ply))
    if (bar) known.push({ ply, W: bar[0], B: bar[2] })
  }
  if (known.length < 2) return null
  // Maia's chances see-saw a little with the side to move: each point is the
  // mean of two plies, so the curve shows the trend.
  const smooth = new Map<number, { W: number; B: number }>()
  known.forEach((p, k) => {
    const q = known[k - 1] ?? p
    smooth.set(p.ply, { W: (p.W + q.W) / 2, B: (p.B + q.B) / 2 })
  })
  const riskAt = (ply: number) => plies.get(ply - 1)?.blunder_risk ?? null
  const risks: { ply: number; risk: number }[] = []
  for (let ply = 1; ply <= last; ply++) {
    const risk = riskAt(ply)
    if (risk != null) risks.push({ ply, risk })
  }

  const n = Math.max(last, 2)
  const H = 104
  // The blunder-risk chart under it: bars RH high.
  const RH = 44
  const half = H / 2
  const top = Math.max(
    0.2,
    ...[...smooth.values()].map((b) => Math.max(b.W, b.B)),
  )
  // Round the scale up to a tenth, so its labels are round numbers.
  const scale = Math.ceil(top * 10) / 10
  const step = scale > 0.6 ? 0.5 : scale > 0.3 ? 0.2 : 0.1
  const levels: number[] = []
  for (let v = step; v <= scale + 1e-9; v += step) levels.push(v)
  // The y-axis labels sit at the right, past the end of the plot.
  const L = 4
  const R = 30
  const x = (ply: number) => L + ((w - L - R) * (ply - 1)) / (n - 1)
  const y = (v: number) => half - (v / scale) * (half - 5)
  const area = (side: 'W' | 'B') => {
    const sign = side === 'W' ? 1 : -1
    const pts = known.map(
      (p) => `${x(p.ply)},${y(sign * (smooth.get(p.ply)?.[side] ?? 0))}`,
    )
    return `M${x(known[0].ply)},${half}L${pts.join('L')}L${x(
      known[known.length - 1].ply,
    )},${half}Z`
  }
  // Its scale, rounded up to 5%.
  const riskTop =
    Math.ceil(Math.max(0.05, ...risks.map((r) => r.risk)) * 20) / 20
  const rBase = RH + 6
  const ry = (v: number) => rBase - (v / riskTop) * RH
  const cell = (w - L - R) / (n - 1)
  const bar = Math.max(1, cell * 0.7)
  const at = story.at
  const ticks: number[] = []
  for (let m = 10; m * 2 - 1 <= n; m += 10) ticks.push(m)

  // The move under the pointer, or the one picked.
  const plyAt = (e: React.MouseEvent<SVGRectElement>) => {
    const r = e.currentTarget.getBoundingClientRect()
    const i = Math.round(((e.clientX - r.left - L) / (w - L - R)) * (n - 1))
    return Math.max(1, Math.min(last, i + 1))
  }
  const shown = hover ?? at
  const sp = shown !== null ? plies.get(shown) : undefined
  const sb = shown !== null ? smooth.get(shown) : undefined
  const sr = shown !== null ? riskAt(shown) : null
  // Labels at the line go to its right, or its left near the axis.
  const flip = shown !== null && x(shown) > (w - R) * 0.75
  const lx = shown !== null ? x(shown) + (flip ? -6 : 6) : 0
  const anchor = flip ? 'end' : 'start'
  const halo = {
    stroke: '#1c1a19',
    strokeWidth: 3,
    paintOrder: 'stroke' as const,
  }
  const axis = (yy: number, label: string) => (
    <g key={`${label}-${yy}`}>
      <line
        x1={L}
        x2={w - R + 4}
        y1={yy}
        y2={yy}
        stroke="rgba(255,255,255,0.1)"
        strokeDasharray="2 3"
      />
      <text
        x={w - 2}
        y={yy + 3}
        fontSize={9}
        textAnchor="end"
        fill="rgba(255,255,255,0.4)"
      >
        {label}
      </text>
    </g>
  )

  const tickRow = (yy: number) =>
    ticks.map((m) => (
      <text
        key={m}
        x={x(m * 2 - 1)}
        y={yy}
        fontSize={9}
        textAnchor="middle"
        fill="rgba(255,255,255,0.4)"
      >
        {m}
      </text>
    ))
  // The line at the move pointed at, and at the one picked.
  const lines = (height: number) => (
    <>
      {hover !== null && hover !== at ? (
        <line
          x1={x(hover)}
          x2={x(hover)}
          y1={0}
          y2={height}
          stroke="rgba(255,255,255,0.35)"
        />
      ) : null}
      {at !== null ? (
        <line
          x1={x(at)}
          x2={x(at)}
          y1={0}
          y2={height}
          stroke="rgba(255,255,255,0.75)"
        />
      ) : null}
    </>
  )
  // Pointing and picking anywhere on a chart.
  const pointer = (height: number) => (
    <rect
      x={0}
      y={0}
      width={w}
      height={height}
      fill="transparent"
      className="cursor-pointer"
      onMouseMove={(e) => setHover(plyAt(e))}
      onMouseLeave={() => setHover(null)}
      onClick={(e) => story.onPick(plyAt(e))}
    />
  )
  const swatch = (side: Side) => (
    <span className="flex items-center gap-1.5">
      <span
        className="inline-block h-2.5 w-2.5 rounded-[2px] ring-1 ring-inset ring-white/50"
        style={{ background: INK[side] }}
      />
      <span className="text-white/80">{names[side]}</span>
    </span>
  )

  return (
    <div ref={ref} className="mt-5 select-none">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3">
        <h3 className="text-sm font-semibold text-white/85">Winning chances</h3>
        <span className="flex items-center gap-3 text-xs">
          {swatch('white')}
          {swatch('black')}
        </span>
      </div>
      <p className="mt-0.5 text-[11px] leading-4 text-white/45">
        {who}&apos;s chance that each player wins, after every move. The dots
        are the key moments.
      </p>
      <p className="mb-0.5 mt-1.5 flex h-4 items-baseline gap-2 text-xs">
        {shown !== null && sp?.played ? (
          <span className="min-w-0 truncate">
            <b className="font-semibold text-white">
              {moveNo(shown)}
              {sp.played.san}
            </b>{' '}
            <span className="text-white/70">{names[moverOf(shown)]}</span>
          </span>
        ) : (
          <span className="text-white/40">
            Point at or tap a move to read it
          </span>
        )}
      </p>
      {w > 0 ? (
        <svg width={w} height={H + 14} className="block">
          <path d={area('W')} fill={INK.white} fillOpacity={0.95} />
          <path
            d={area('B')}
            fill={INK.black}
            stroke={EDGE}
            strokeWidth={1.25}
          />
          {levels.flatMap((v) => [axis(y(v), pct(v)), axis(y(-v), pct(v))])}
          <line
            x1={L}
            x2={w - R + 4}
            y1={half}
            y2={half}
            stroke="rgba(255,255,255,0.3)"
          />
          <text
            x={w - 2}
            y={half + 3}
            fontSize={9}
            textAnchor="end"
            fill="rgba(255,255,255,0.4)"
          >
            0
          </text>
          {tickRow(H + 11)}
          {lines(H)}
          {pointer(H)}
          {moments.map((m) => {
            const b = smooth.get(m.ply)
            const v = b ? (m.side === 'white' ? b.W : -b.B) : 0
            const on = at === m.ply
            return (
              <g
                key={m.ply}
                className="cursor-pointer"
                onClick={() => story.onPick(m.ply)}
                onMouseEnter={() => setHover(m.ply)}
              >
                <circle cx={x(m.ply)} cy={y(v)} r={9} fill="transparent" />
                <circle
                  cx={x(m.ply)}
                  cy={y(v)}
                  r={on ? 5 : 3.5}
                  fill={MAIA}
                  stroke={on ? '#fff' : '#1c1a19'}
                  strokeWidth={on ? 2 : 1.5}
                />
              </g>
            )
          })}
          {/* The chances at the move on show, by its line. */}
          {shown !== null && sb ? (
            <g pointerEvents="none" fontSize={11} fontWeight={700}>
              <circle
                cx={x(shown)}
                cy={y(sb.W)}
                r={3}
                fill="#fff"
                stroke="#1c1a19"
                strokeWidth={1.5}
              />
              <circle
                cx={x(shown)}
                cy={y(-sb.B)}
                r={3}
                fill="#fff"
                stroke="#1c1a19"
                strokeWidth={1.5}
              />
              <text
                x={lx}
                y={Math.max(11, y(sb.W) - 4)}
                textAnchor={anchor}
                fill={TEXT.white}
                {...halo}
              >
                {pct(sb.W)}
              </text>
              <text
                x={lx}
                y={Math.min(H - 3, y(-sb.B) + 13)}
                textAnchor={anchor}
                fill={TEXT.black}
                {...halo}
              >
                {pct(sb.B)}
              </text>
            </g>
          ) : null}
        </svg>
      ) : null}

      {risks.length ? (
        <>
          <div className="mt-5 flex items-baseline justify-between gap-3">
            <h3 className="text-sm font-semibold text-white/85">
              Blunder risk
            </h3>
            {shown !== null && sr != null ? (
              <span className="text-xs text-white/60">
                {names[moverOf(shown)]} to move:{' '}
                <b className="font-semibold text-white">{formatShare(sr)}</b>
              </span>
            ) : null}
          </div>
          <p className="mt-0.5 text-[11px] leading-4 text-white/45">
            A different question: how likely the player to move was to blunder
            in each position, whoever stood better. A bar is white when White
            had to move and dark when Black did.
          </p>
          {w > 0 ? (
            <svg width={w} height={rBase + 14} className="mt-1.5 block">
              {[riskTop, riskTop / 2].map((v) => axis(ry(v), pct(v)))}
              <line
                x1={L}
                x2={w - R + 4}
                y1={rBase}
                y2={rBase}
                stroke="rgba(255,255,255,0.3)"
              />
              <text
                x={w - 2}
                y={rBase + 3}
                fontSize={9}
                textAnchor="end"
                fill="rgba(255,255,255,0.4)"
              >
                0
              </text>
              {risks.map((r) => (
                <rect
                  key={r.ply}
                  x={x(r.ply) - bar / 2}
                  y={ry(r.risk)}
                  width={bar}
                  height={rBase - ry(r.risk)}
                  fill={INK[moverOf(r.ply)]}
                  stroke={moverOf(r.ply) === 'black' ? EDGE : undefined}
                  strokeWidth={0.75}
                  opacity={shown === null || shown === r.ply ? 1 : 0.6}
                />
              ))}
              {tickRow(rBase + 11)}
              {lines(rBase)}
              {pointer(rBase)}
            </svg>
          ) : null}
        </>
      ) : null}
    </div>
  )
}

const reason = (m: Why, name: string, names: Names, who: string) => {
  switch (m.kind) {
    case 'surprise':
      return {
        tag: 'Surprise',
        color: MAIA,
        hint: `One of the moves ${who} gave the least chance`,
        text: `${who} gave it ${formatShare(m.p)}${
          m.rank > 1 ? `, its #${m.rank} choice` : ''
        }`,
      }
    case 'swing':
      return {
        tag: 'Turning point',
        color: '#ffffff',
        hint: `One of the moves that changed ${who}'s win chances the most`,
        text: `${names[m.side]}'s winning chances ${pct(m.before)} → ${pct(m.after)}`,
      }
    case 'danger':
      return {
        tag: 'Danger',
        color: RISK_INK,
        hint: `One of the positions where ${who} saw a blunder as likeliest`,
        text: `${formatShare(m.risk)} chance of a blunder, and ${name} ${
          m.slipped ? 'slipped' : 'held'
        }`,
      }
    case 'think':
      return {
        tag: 'Long think',
        color: 'rgba(255,255,255,0.6)',
        hint: 'One of the moves the players spent the most time on',
        text: thinkText(m.seconds),
      }
  }
}

export const KeyMoments: React.FC<{
  moments: KeyMoment[]
  story: Story
  white: LivePlayer | undefined
  black: LivePlayer | undefined
  who: string
}> = ({ moments, story, white, black, who }) => {
  const names = namesOf(white, black)
  // A moment picked on the chart: bring its row into view once it's selected.
  const rows = useRef(new Map<number, HTMLLIElement>())
  useEffect(() => {
    if (story.at === null) return
    rows.current
      .get(story.at)
      ?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
  }, [story.at])
  if (!moments.length) return null
  return (
    <>
      <div className="mt-4 flex items-baseline justify-between gap-2">
        <h3 className="text-sm font-semibold text-white/85">Key moments</h3>
        {story.at !== null ? (
          <button
            type="button"
            onClick={() => story.onPick(story.at as number)}
            className="text-xs font-medium text-human-1 hover:text-white"
          >
            Back to the final position
          </button>
        ) : (
          <span className="text-xs text-white/40">
            Pick one to see it on the board
          </span>
        )}
      </div>
      <ol className="relative mt-1.5">
        <span
          aria-hidden
          className="absolute bottom-3 left-[5px] top-3 w-px bg-white/15"
        />
        {moments.map((m) => {
          const mark = feedMark(m.grade)
          return (
            <li
              key={m.ply}
              ref={(el) => {
                if (el) rows.current.set(m.ply, el)
                else rows.current.delete(m.ply)
              }}
            >
              <button
                type="button"
                onClick={() => story.onPick(m.ply)}
                aria-pressed={story.at === m.ply}
                className={`relative flex w-full gap-3 rounded py-1.5 pr-2 text-left ${
                  story.at === m.ply
                    ? 'bg-white/[0.08] ring-1 ring-white/25'
                    : 'hover:bg-glass-stronger'
                }`}
              >
                <span
                  className={`relative mt-[5px] h-[11px] w-[11px] shrink-0 rounded-full ${
                    m.side === 'black' ? 'ring-1 ring-inset ring-white/80' : ''
                  }`}
                  style={{ background: INK[m.side] }}
                />
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-1.5 text-sm">
                    <span className="font-semibold text-white">
                      {moveNo(m.ply)}
                      {m.san}
                    </span>
                    {mark ? <MarkChip mark={mark} /> : null}
                    <span className="text-xs text-white/60">
                      {names[m.side]}
                    </span>
                  </span>
                  {m.why.map((why) => {
                    const r = reason(why, names[m.side], names, who)
                    return (
                      <span
                        key={why.kind}
                        className="mt-0.5 flex items-baseline gap-1.5 text-xs text-white/65"
                        title={r.hint}
                      >
                        <span
                          className="shrink-0 font-medium"
                          style={{ color: r.color }}
                        >
                          {r.tag}
                        </span>
                        <span className="min-w-0">{r.text}</span>
                      </span>
                    )
                  })}
                </span>
              </button>
            </li>
          )
        })}
      </ol>
    </>
  )
}
