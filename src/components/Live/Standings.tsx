import React, { useMemo, useState } from 'react'

import Link from 'src/components/Common/Link'

import { ColourDot, LiveDot } from './boardParts'
import { LiveStandings, StandingsGame, StandingsPlayer, fullName } from './feed'
import {
  findPlayers,
  formatPoints,
  gameOfRound,
  latestRound,
  playerKey,
} from './table'
import { Flag } from './players'

/** How many players are listed until all are asked for. */
const SHOWN = 20

const badge = (points: number) =>
  points >= 1
    ? 'bg-emerald-500/25 text-emerald-200'
    : points > 0
      ? 'bg-white/10 text-primary/85'
      : 'bg-rose-500/25 text-rose-200'

/** One of a player's games, a line of the list a row opens into. */
const GameLine: React.FC<{
  eventId: string
  game: StandingsGame
  opponent: StandingsPlayer | undefined
}> = ({ eventId, game, opponent }) => {
  const [round, colour, , points, gameId] = game
  const body = (
    <>
      <span className="text-right text-xs tabular-nums text-secondary/70">
        {round}
      </span>
      <ColourDot white={colour === 'w'} />
      <span className="min-w-0 truncate text-primary/90">
        {fullName(opponent?.name)}
      </span>
      <span className="flex justify-end">
        {points == null ? (
          <LiveDot className="mr-2" />
        ) : (
          <span
            title={points >= 1 ? 'Won' : points > 0 ? 'Drawn' : 'Lost'}
            className={`flex h-5 w-6 items-center justify-center rounded text-xs font-semibold tabular-nums ${badge(points)}`}
          >
            {formatPoints(points)}
          </span>
        )}
      </span>
    </>
  )
  const className =
    'grid h-8 grid-cols-[1.25rem_0.5rem_minmax(0,1fr)_1.75rem] items-center gap-2 rounded px-1.5 text-[13px]'
  return gameId ? (
    <Link
      href={`/live/${eventId}/${gameId}`}
      title="Open this game"
      className={`${className} transition-colors hover:bg-white/[0.08]`}
    >
      {body}
    </Link>
  ) : (
    <div className={className}>{body}</div>
  )
}

const Row: React.FC<{
  eventId: string
  player: StandingsPlayer
  players: StandingsPlayer[]
  open: boolean
  onToggle: () => void
}> = ({ eventId, player, players, open, onToggle }) => (
  <li className={open ? 'rounded-md bg-white/[0.05]' : ''}>
    <button
      type="button"
      onClick={onToggle}
      aria-expanded={open}
      title={open ? 'Hide the games' : 'Every game of this player'}
      className="grid h-9 w-full grid-cols-[1.75rem_minmax(0,1fr)_2.25rem] items-center gap-2.5 rounded-md px-2 text-left transition-colors hover:bg-white/[0.07]"
    >
      <span
        className={`text-right text-xs tabular-nums ${
          player.rank <= 3 ? 'font-bold text-human-2' : 'text-secondary/70'
        }`}
      >
        {player.rank}
      </span>
      <span className="flex min-w-0 items-center gap-2 text-sm text-primary">
        <Flag player={player} keep />
        <span className="min-w-0 truncate">{fullName(player.name)}</span>
      </span>
      <span className="text-right text-sm font-semibold tabular-nums text-primary">
        {formatPoints(player.points)}
      </span>
    </button>
    {open ? (
      <div className="px-2 pb-2">
        <p className="px-1.5 pb-1 text-xs text-secondary">
          {player.w} won, {player.d} drawn, {player.l} lost
        </p>
        {player.games.map((g) => (
          <GameLine
            key={g[0]}
            eventId={eventId}
            game={g}
            opponent={players[g[2]]}
          />
        ))}
      </div>
    ) : null}
  </li>
)

/**
 * A section's table: the place, the player, the points. A row opens into the
 * player's games, each a way into that game.
 */
export const Standings: React.FC<{
  eventId: string
  standings: LiveStandings
  /** What the page's search box holds. */
  query: string
  className?: string
}> = ({ eventId, standings, query, className = '' }) => {
  const [all, setAll] = useState(false)
  const [open, setOpen] = useState<string | null>(null)
  const round = latestRound(standings)
  const found = useMemo(
    () => findPlayers(standings.players, query),
    [standings, query],
  )
  const inPlay = useMemo(
    () =>
      standings.players.some((p) => {
        const g = gameOfRound(p, round)
        return !!g && g[3] == null
      }),
    [standings, round],
  )
  const listed = all || query.trim() ? found : found.slice(0, SHOWN)

  return (
    <section className={`flex min-h-0 flex-col ${className}`}>
      <div className="flex items-baseline gap-2 px-2 pb-2">
        <h2 className="text-base font-semibold text-primary">Standings</h2>
        {round != null ? (
          <span className="text-xs text-secondary">
            {inPlay ? `round ${round} in progress` : `after round ${round}`}
          </span>
        ) : null}
      </div>
      <ol className="min-h-0 flex-1 overflow-y-auto">
        {listed.map((p) => {
          const key = playerKey(p)
          return (
            <Row
              key={key}
              eventId={eventId}
              player={p}
              players={standings.players}
              open={open === key}
              onToggle={() => setOpen(open === key ? null : key)}
            />
          )
        })}
        {listed.length === 0 ? (
          <li className="px-2 py-6 text-sm text-secondary">
            No player matches.
          </li>
        ) : null}
        {listed.length < found.length ? (
          <li className="px-2 pt-2">
            <button
              type="button"
              onClick={() => setAll(true)}
              className="text-xs text-secondary underline-offset-2 hover:text-primary hover:underline"
            >
              Show all {found.length} players
            </button>
          </li>
        ) : null}
      </ol>
      <p className="px-2 pt-3 text-[11px] leading-snug text-secondary/70">
        From the games broadcast. The organisers&apos; table is the official
        one.
      </p>
    </section>
  )
}
