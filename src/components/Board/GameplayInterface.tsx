import {
  GameInfo,
  GameBoard,
  GameClock,
  ExportGame,
  StatsDisplay,
  PromotionOverlay,
  MovesContainer,
  BoardController,
} from 'src/components'
import { PlayerBar } from 'src/components/Board/PlayerBar'
import { MoveStrip } from 'src/components/Board/MoveStrip'
import { useUnload } from 'src/hooks/useUnload'
import { trackLeaveGamePromptAnswered } from 'src/lib/analytics'
import { LEAVE_GAME_ABORT, leaveGameDestination } from 'src/lib/leaveGame'
import { useRouter } from 'next/router'
import { Chess } from 'chess.ts'
import { useSettings } from 'src/contexts/SettingsContext'
import type { DrawShape } from 'chessground/draw'
import {
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import {
  AuthContext,
  WindowSizeContext,
  TreeControllerContext,
} from 'src/contexts'
import { PlayControllerContext } from 'src/contexts/PlayControllerContext'
import { CompactPlayContext } from 'src/contexts/CompactPlayContext'
import { formatPgnDate, pgnPlayerName } from 'src/lib/pgn'
import { pgnTimeControl } from 'src/lib/timeControl'
import { describeTermination } from 'src/lib/resignation'
import { isSetPosition } from 'src/lib/serverGames'

const LEAVE_GAME_QUESTION =
  'You have a game in progress. Leave it? (Its clock keeps running; you can come back to it from Play.)'

// Whether, on desktop, the game's details (the left column) go under the
// board: when keeping them beside it would leave the board under nine tenths
// of the size it has without them. The sizes are those of .play-desktop
// (tailwind.css), in px at 16px to the rem.
const playInfoBelowBoard = (width: number, height: number) => {
  if (!width || !height) return false
  const rem = 16
  const row = Math.max(0.9 * width, Math.min(width - 2 * rem, 76 * rem))
  const beside = Math.min(0.75 * height, row - 31.5 * rem)
  const below = Math.min(0.75 * height, row - 18.75 * rem)
  return beside < 0.9 * below
}

interface Props {
  boardShapes?: DrawShape[]
  resign?: () => void
  offerDraw?: () => void
  playAgain?: () => void
}

export const GameplayInterface: React.FC<React.PropsWithChildren<Props>> = (
  props: React.PropsWithChildren<Props>,
) => {
  const {
    game,
    stats,
    player,
    playType,
    gameTree,
    goToNode,
    plyCount,
    orientation,
    timeControl,
    currentNode,
    setCurrentNode,
    maiaVersion,
    playerActive,
    goToRootNode,
    goToNextNode,
    availableMoves,
    makePlayerMove,
    setOrientation,
    goToPreviousNode,
    premovesEnabled,
    setPremove,
    clearPremove,
    heldPremove,
    premoveResetKey,
    practice,
  } = useContext(PlayControllerContext)

  const { user } = useContext(AuthContext)
  const { isMobile, width, height } = useContext(WindowSizeContext)
  const infoBelowBoard = !isMobile && playInfoBelowBoard(width, height)

  const [promotionFromTo, setPromotionFromTo] = useState<
    [string, string] | null
  >(null)

  useEffect(() => {
    setPromotionFromTo(null)
  }, [game.id])

  // With move confirmation on (a setting), a move made on the board waits
  // here, shown on the board, until the player confirms it or calls it off.
  // So does a premove that came due (heldPremove, from the controller). The
  // move is kept with the position it is for, and is only on show there.
  const { settings } = useSettings()
  const [pending, setPending] = useState<{ uci: string; fen: string } | null>(
    null,
  )
  const pendingMove =
    pending && !game.termination && pending.fen === currentNode?.fen
      ? pending.uci
      : null
  const playMove = useCallback(
    (moveUci: string) => {
      if (settings.moveConfirmation) {
        setPending({ uci: moveUci, fen: currentNode.fen })
      } else {
        makePlayerMove(moveUci)
      }
    },
    [settings.moveConfirmation, makePlayerMove, currentNode],
  )
  // It lapses when the position on show becomes another or the game ends (on
  // time, say, while the player was deciding).
  useEffect(() => {
    setPending((held) =>
      held && !game.termination && held.fen === currentNode?.fen ? held : null,
    )
  }, [game.id, game.termination, currentNode])
  // After the above: a premove can come due in the same update as the move
  // it answers.
  useEffect(() => {
    if (heldPremove) setPending(heldPremove)
  }, [heldPremove])
  const confirmPendingMove = useCallback(() => {
    if (!pendingMove) return
    setPending(null)
    makePlayerMove(pendingMove)
  }, [pendingMove, makePlayerMove])
  const cancelPendingMove = useCallback(() => setPending(null), [])
  const pendingSan = useMemo(() => {
    if (!pendingMove || !currentNode?.fen) return null
    return (
      new Chess(currentNode.fen).move({
        from: pendingMove.slice(0, 2),
        to: pendingMove.slice(2, 4),
        promotion: pendingMove[4] as 'q' | 'r' | 'b' | 'n' | undefined,
      })?.san ?? null
    )
  }, [pendingMove, currentNode])
  // Enter confirms and Escape calls off, unless a button or a field has the
  // keyboard (Enter then presses that).
  useEffect(() => {
    if (!pendingMove) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        cancelPendingMove()
      } else if (
        event.key === 'Enter' &&
        !(event.target as HTMLElement | null)?.closest?.(
          'button, a, input, textarea, select',
        )
      ) {
        confirmPendingMove()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [pendingMove, confirmPendingMove, cancelPendingMove])

  const onPlayerMakeMove = useCallback(
    (move: [string, string] | null) => {
      if (move) {
        const matching = availableMoves.filter((m) => {
          return m.from == move[0] && m.to == move[1]
        })

        if (matching.length > 1) {
          // Multiple matching moves (i.e. promotion)
          clearPremove()
          setPromotionFromTo(move)
        } else if (matching[0]) {
          const moveUci =
            matching[0].from + matching[0].to + (matching[0].promotion ?? '')
          playMove(moveUci)
        }
      }
    },
    [availableMoves, clearPremove, playMove, setPromotionFromTo],
  )

  const onPlayerSelectPromotion = useCallback(
    (piece: string) => {
      if (!promotionFromTo) {
        return
      }
      setPromotionFromTo(null)
      const moveUci = promotionFromTo[0] + promotionFromTo[1] + piece
      playMove(moveUci)
    },
    [promotionFromTo, setPromotionFromTo, playMove],
  )

  useUnload((e) => {
    if (!game.termination) {
      e.preventDefault()
      return 'Are you sure you want to leave a game in progress?'
    }
  })

  // Clicking away to another page of the site, mid-game, asks first. (The
  // browser's own prompt, above, covers closing the tab and reloading.)
  const router = useRouter()
  const gameInProgress = !!game.id && !game.termination && plyCount > 0
  useEffect(() => {
    if (!gameInProgress) return
    const onRouteChangeStart = (url: string) => {
      // The game's own page changing its address (a new game's id) isn't
      // leaving.
      if (url.split('?')[0] === router.pathname) return
      const leave = window.confirm(LEAVE_GAME_QUESTION)
      trackLeaveGamePromptAnswered(
        game.id,
        playType === 'handAndBrain' ? 'hand_and_brain' : 'vs_maia',
        !leave,
        plyCount,
        leaveGameDestination(url),
      )
      if (leave) return
      // How a route change is called off in the pages router: the event that
      // ends it, then an error that stops it (swallowed below).
      router.events.emit('routeChangeError', LEAVE_GAME_ABORT, url)
      throw LEAVE_GAME_ABORT
    }
    const ignoreAbort = (event: PromiseRejectionEvent) => {
      if (event.reason === LEAVE_GAME_ABORT) event.preventDefault()
    }
    router.events.on('routeChangeStart', onRouteChangeStart)
    window.addEventListener('unhandledrejection', ignoreAbort)
    return () => {
      router.events.off('routeChangeStart', onRouteChangeStart)
      window.removeEventListener('unhandledrejection', ignoreAbort)
    }
  }, [gameInProgress, router, game.id, playType, plyCount])

  const availableMovesMapped = useMemo(() => {
    const result = new Map()

    for (const move of availableMoves) {
      const from = move.from
      const to = move.to

      if (result.has(from)) {
        result.get(from).push(to)
      } else {
        result.set(from, [to])
      }
    }

    return result
  }, [availableMoves])

  const maiaTitle = maiaVersion.replace('maia_kdd_', 'Maia-3 ')
  // A visitor who isn't signed in is "Guest": their account has no name, and
  // an exported game named them as missing.
  const humanName = pgnPlayerName(user)
  const blackPlayer = player == 'black' ? humanName : maiaTitle
  const whitePlayer = player == 'white' ? humanName : maiaTitle

  // The date and the player's rating as the game started, for its PGN: the
  // rating shown changes once a rated game ends. Only a game against Maia
  // has a rating for each side (Hand and Brain pairs the player with Maia).
  const [gameStart, setGameStart] = useState<{
    gameId: string
    date: string
    rating?: number
  } | null>(null)
  useEffect(() => {
    const rating = stats.rating || undefined
    setGameStart((previous) => {
      if (previous?.gameId !== game.id) {
        return { gameId: game.id, date: formatPgnDate(new Date()), rating }
      }
      // Stats load after the game may have started; once it's over, the
      // rating is the one after it.
      if (previous.rating || game.termination || !rating) return previous
      return { ...previous, rating }
    })
  }, [game.id, game.termination, stats.rating])

  const maiaRating = parseInt(maiaVersion.replace('maia_kdd_', ''), 10)
  const playerRating =
    playType === 'againstMaia' && gameStart?.gameId === game.id
      ? gameStart.rating
      : undefined
  const pgnDetails = {
    // A practice game's clocks can't be rebuilt from its move times: a
    // takeback keeps the time used, and added time isn't kept move by move.
    withClocks: !practice,
    date: gameStart?.gameId === game.id ? gameStart.date : undefined,
    timeControl: pgnTimeControl(timeControl),
    whiteElo:
      playType !== 'againstMaia'
        ? undefined
        : player === 'white'
          ? playerRating
          : maiaRating,
    blackElo:
      playType !== 'againstMaia'
        ? undefined
        : player === 'black'
          ? playerRating
          : maiaRating,
  }

  // On the last position of a finished game the board marks the kings: the
  // one that lost, or both after a draw.
  const ended =
    game.termination && currentNode === gameTree.getLastMainlineNode()
      ? game.termination.winner === 'white' ||
        game.termination.winner === 'black'
        ? game.termination.winner
        : 'draw'
      : undefined

  // A resignation, as the player reads it: "Maia resigned. You win.".
  const resultNote = describeTermination(game.termination, player)

  const Info = (
    <>
      <div className="flex w-full items-center justify-between text-secondary">
        <p>● {whitePlayer}</p>
        <p>
          {game.termination?.winner === 'white' ? (
            <span className="text-engine-3">1</span>
          ) : game.termination?.winner === 'black' ? (
            <span className="text-human-3">0</span>
          ) : game.termination ? (
            <span className="text-secondary">½</span>
          ) : null}
        </p>
      </div>
      <div className="flex w-full items-center justify-between text-secondary">
        <p>○ {blackPlayer}</p>
        <p>
          {game.termination?.winner === 'black' ? (
            <span className="text-engine-3">1</span>
          ) : game.termination?.winner === 'white' ? (
            <span className="text-human-3">0</span>
          ) : game.termination ? (
            <span>½</span>
          ) : null}
        </p>
      </div>{' '}
      {resultNote ? (
        <p className="text-center font-medium text-primary">{resultNote}</p>
      ) : game.termination ? (
        <p className="text-center capitalize text-secondary">
          {game.termination.winner !== 'none'
            ? `${game.termination.winner} wins`
            : 'draw'}
        </p>
      ) : null}
    </>
  )

  const gameInfo = (
    <GameInfo
      icon="swords"
      type={playType}
      title={
        playType === 'againstMaia' ? 'Play vs. Maia' : 'Play Hand and Brain'
      }
      embedded
    >
      {Info}
    </GameInfo>
  )
  const exportGame = (
    <ExportGame
      game={game}
      gameTree={gameTree}
      currentNode={currentNode}
      whitePlayer={whitePlayer}
      blackPlayer={blackPlayer}
      event={`Play vs. ${maiaTitle}`}
      type="play"
      {...pgnDetails}
    />
  )
  const statsDisplay = (
    <StatsDisplay
      stats={stats}
      hideSession={true}
      isGame={true}
      embedded
      hideEmbeddedBorder
    />
  )

  const desktopLayout = (
    <>
      {/* From the top, as on the analysis page: centred, the game sat under
          a band of empty space (about 100px in a 900px-tall window). */}
      <div className="flex h-full flex-1 flex-col justify-start gap-1 py-2 md:py-4">
        {/* The widths, and what gives way in a narrow window, are set by
            .play-desktop (tailwind.css). */}
        <div
          className={`play-desktop mx-auto mt-2 flex flex-col gap-3 ${infoBelowBoard ? 'play-desktop--info-below' : ''}`}
        >
          <div className="flex flex-row items-start justify-between gap-3">
            {infoBelowBoard ? null : (
              <div className="flex h-[var(--play-column-height)] min-w-[14rem] max-w-[22rem] shrink-[1000] grow-0 basis-[22rem] flex-col overflow-hidden">
                <div className="flex h-full w-full flex-col overflow-hidden rounded-md border border-glass-border bg-glass backdrop-blur-md">
                  {gameInfo}
                  <div className="mt-auto flex flex-col">
                    <div className="px-3 pb-4">{exportGame}</div>
                    <div className="h-3 border-y border-glass-border" />
                    {statsDisplay}
                  </div>
                </div>
              </div>
            )}
            <div
              id="play-page"
              className="relative flex aspect-square w-[var(--play-board-size)] flex-shrink-0"
            >
              <GameBoard
                key={game.id}
                game={game}
                availableMoves={availableMovesMapped}
                onPlayerMakeMove={onPlayerMakeMove}
                onSetPremove={([from, to]) => setPremove(from, to)}
                onUnsetPremove={clearPremove}
                shapes={props.boardShapes}
                currentNode={currentNode}
                orientation={orientation}
                movableColor={player}
                premovesEnabled={
                  premovesEnabled && !game.termination && !playerActive
                }
                premoveResetKey={premoveResetKey}
                pendingMove={pendingMove}
                onConfirmPendingMove={confirmPendingMove}
                onCancelPendingMove={cancelPendingMove}
                ended={ended}
              />
              {promotionFromTo ? (
                <PromotionOverlay
                  player={player}
                  file={promotionFromTo[1].slice(0)}
                  onPlayerSelectPromotion={onPlayerSelectPromotion}
                />
              ) : null}
            </div>
            <div className="flex h-[var(--play-column-height)] min-w-[16rem] shrink flex-grow basis-[18rem] flex-col gap-2 overflow-hidden">
              {timeControl != 'unlimited' ? (
                <GameClock
                  player={orientation == 'white' ? 'black' : 'white'}
                  reversed={false}
                />
              ) : null}
              <div className="flex h-full flex-col overflow-hidden rounded-lg border border-glass-border bg-glass backdrop-blur-md">
                {/* The moves give way to the controls (after a game: its
                  buttons and the feedback questions), down to a few rows;
                  past that the controls scroll. */}
                <div className="min-h-[6rem] flex-1 overflow-hidden border-b border-glass-border">
                  <MovesContainer
                    game={game}
                    termination={game.termination}
                    terminationNote={resultNote}
                    embedded
                    heightClass="h-full"
                  />
                </div>
                <div className="border-b border-glass-border">
                  <BoardController
                    orientation={orientation}
                    setOrientation={setOrientation}
                    currentNode={currentNode}
                    plyCount={plyCount}
                    goToNode={goToNode}
                    goToNextNode={goToNextNode}
                    goToPreviousNode={goToPreviousNode}
                    goToRootNode={goToRootNode}
                    gameTree={gameTree}
                    embedded
                  />
                </div>
                {/* A move waiting to be confirmed is settled on the board
                  (GameBoard); this says how. */}
                {pendingMove ? (
                  <div
                    className="border-b border-glass-border px-4 py-3 text-center"
                    aria-live="polite"
                  >
                    <p className="text-sm font-semibold uppercase tracking-wider text-white">
                      Play {pendingSan ?? 'this move'}?
                    </p>
                    <p className="mt-1 text-xs text-white/60">
                      Click the piece or press Enter to play it. Click anywhere
                      else on the board or press Esc to cancel.
                    </p>
                  </div>
                ) : null}
                <div className="red-scrollbar min-h-0 overflow-y-auto px-4 py-3">
                  {props.children}
                </div>
              </div>
              {timeControl != 'unlimited' ? (
                <GameClock player={orientation} reversed={true} />
              ) : null}
            </div>
          </div>
          {infoBelowBoard ? (
            <div className="flex flex-row overflow-hidden rounded-md border border-glass-border bg-glass backdrop-blur-md">
              <div className="flex w-[20rem] shrink-0 flex-col justify-between border-r border-glass-border">
                {gameInfo}
                {statsDisplay}
              </div>
              <div className="min-w-0 flex-1 p-3">{exportGame}</div>
            </div>
          ) : null}
        </div>
      </div>
    </>
  )

  const timed = timeControl != 'unlimited'

  // Whether a phone's screen has room for the full-size player rows with the
  // rest of the game on screen (header, board, moves, actions: the board's
  // width and 258px, and in Hand and Brain the row that picks a piece). It
  // goes by the shortest the screen has been at this width, so that a
  // browser's toolbar sliding away as the page scrolls doesn't resize the
  // rows under the player's thumb.
  const shortest = useRef({ width: 0, height: 0 })
  if (shortest.current.width !== width) {
    shortest.current = { width, height }
  } else if (height < shortest.current.height) {
    shortest.current.height = height
  }
  const boardWidth = Math.min(width, 768)
  const compactRows =
    shortest.current.height <
    boardWidth + 258 + (playType === 'handAndBrain' ? 88 : 0)
  // And whether, once the game is over, it has room for the result on a band
  // of its own over the two buttons (94px more than the actions they
  // replace). Most phones don't while their browser's bars are showing: the
  // result and the buttons then share a row.
  const compactResult =
    shortest.current.height < boardWidth + 352 - (compactRows ? 32 : 0)
  // Said under the actions when the game is not the usual kind.
  const gameKind = practice
    ? 'Practice game'
    : isSetPosition(gameTree.getRoot().fen)
      ? 'From a set position'
      : undefined

  // A phone's page, top to bottom: the opponent, the board, the player, the
  // moves, then a bar of actions (after the game: its result and what to do
  // next). The rows are edge to edge and slim, so that all of it is on screen
  // with the board.
  const mobileLayout = (
    <div className="mx-auto flex w-full max-w-3xl flex-col">
      <PlayerBar
        color={orientation == 'white' ? 'black' : 'white'}
        timed={timed}
        compact={compactRows}
      />
      <div id="play-page" className="relative flex aspect-square w-full">
        <GameBoard
          key={game.id}
          game={game}
          availableMoves={availableMovesMapped}
          onPlayerMakeMove={onPlayerMakeMove}
          onSetPremove={([from, to]) => setPremove(from, to)}
          onUnsetPremove={clearPremove}
          shapes={props.boardShapes}
          currentNode={currentNode}
          orientation={orientation}
          movableColor={player}
          premovesEnabled={
            premovesEnabled && !game.termination && !playerActive
          }
          premoveResetKey={premoveResetKey}
          pendingMove={pendingMove}
          onConfirmPendingMove={confirmPendingMove}
          onCancelPendingMove={cancelPendingMove}
          ended={ended}
        />
        {promotionFromTo ? (
          <PromotionOverlay
            player={player}
            file={promotionFromTo[1].slice(0)}
            onPlayerSelectPromotion={onPlayerSelectPromotion}
          />
        ) : null}
      </div>
      <PlayerBar color={orientation} timed={timed} compact={compactRows} />
      <div className="border-y border-glass-border bg-glass backdrop-blur-md">
        <MoveStrip
          placeholder={
            game.termination
              ? 'No moves were played.'
              : player === 'white'
                ? 'You play white. Your move.'
                : `You play black. ${maiaTitle} moves first.`
          }
        />
        {/* A move waiting to be confirmed takes the place of the game's bar
            of actions (which stays mounted: it holds state). */}
        {pendingMove ? (
          <div className="flex h-12 items-stretch border-t border-glass-border">
            <p className="sr-only" aria-live="polite">
              Play {pendingSan ?? 'this move'}?
            </p>
            <button
              onClick={cancelPendingMove}
              className="flex flex-1 touch-manipulation items-center justify-center gap-1.5 text-sm font-medium text-white/75 active:bg-white/10"
            >
              <span className="material-symbols-outlined !text-[20px] !leading-none">
                close
              </span>
              Cancel
            </button>
            <button
              onClick={confirmPendingMove}
              className="flex flex-[2] touch-manipulation items-center justify-center gap-1.5 bg-human-4 text-sm font-semibold text-white active:bg-human-4/80"
            >
              <span className="material-symbols-outlined !text-[20px] !leading-none">
                check
              </span>
              Play {pendingSan ?? 'move'}
            </button>
          </div>
        ) : null}
        <div
          className={`border-t border-glass-border ${pendingMove ? 'hidden' : ''}`}
        >
          <CompactPlayContext.Provider value={compactResult}>
            {props.children}
          </CompactPlayContext.Provider>
        </div>
        {gameKind && !game.termination ? (
          <p className="flex justify-between gap-3 border-t border-glass-border px-3 py-2 text-xs text-white/45">
            <span>{gameKind}</span>
            <span>Unrated</span>
          </p>
        ) : null}
      </div>
      {/* The position and the game as text, folded away under a finished
          game: there is nothing to do with them during one. */}
      {game.termination ? (
        <details className="group border-b border-glass-border">
          <summary className="flex h-11 cursor-pointer list-none items-center justify-between px-3 text-sm text-white/60 [&::-webkit-details-marker]:hidden">
            Copy FEN or PGN
            <span className="material-symbols-outlined !text-lg transition-transform group-open:rotate-180">
              expand_more
            </span>
          </summary>
          <div className="px-3 pb-3">{exportGame}</div>
        </details>
      ) : null}
    </div>
  )

  const layouts = isMobile ? mobileLayout : desktopLayout

  return (
    <>
      <TreeControllerContext.Provider
        value={{
          gameTree,
          currentNode,
          setCurrentNode,
          orientation,
          setOrientation,
          goToNode,
          goToNextNode,
          goToPreviousNode,
          goToRootNode,
          plyCount,
        }}
      >
        {layouts}
      </TreeControllerContext.Provider>
    </>
  )
}
