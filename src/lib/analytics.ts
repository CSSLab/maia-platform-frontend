'use client'

import type { CaptureOptions } from 'posthog-js'

import { capture } from 'src/lib/posthogClient'
import { STOCKFISH_ENGINE } from 'src/constants/analysis'
import { MAIA_DOWNLOAD_MB, MAIA_DOWNLOAD_MODEL } from 'src/constants/common'

type EventProperties = Record<string, unknown>

/**
 * Safe event tracking function with error handling
 */
const safeTrack = (
  eventName: string,
  properties?: EventProperties,
  ...options: CaptureOptions[]
) => {
  try {
    capture(eventName, properties, ...options)
  } catch (error) {
    console.error(`Failed to track event ${eventName}:`, error)
  }
}

// Model Download & Engine Events
export const trackDownloadModelModalShown = (
  trigger: 'page_load' | 'manual_retry',
  page: string,
) => {
  safeTrack('download_model_modal_shown', { trigger, page })
}

export const trackDownloadModelInitiated = (
  page: string,
  trigger: 'wall' | 'auto' | 'tap' | 'panel' | 'settings' | 'offer',
) => {
  safeTrack('download_model_initiated', {
    model_type: MAIA_DOWNLOAD_MODEL,
    model_size_mb: MAIA_DOWNLOAD_MB,
    page,
    trigger,
  })
}

/** The model has been saved, and whether the browser promises to keep it. */
export const trackMaiaModelProtected = (granted: boolean) => {
  safeTrack('maia_model_protected', { granted })
}

/** Downloaded, but the browser wouldn't save it: it's needed again next time. */
export const trackMaiaModelStoreFailed = (
  message: string,
  storage: { quota_mb?: number; usage_mb?: number },
) => {
  safeTrack('maia_model_store_failed', { message, ...storage })
}

/** Saved, but as plain bytes: the browser refused it as a Blob. */
export const trackMaiaModelStoredAsBytes = (blobError: string) => {
  safeTrack('maia_model_stored_as_bytes', { blob_error: blobError })
}

/** The browser no longer has a model it had saved. */
export const trackMaiaModelLost = (daysSinceSaved: number) => {
  safeTrack('maia_model_lost', { days_since_saved: daysSinceSaved })
}

export const trackDownloadModelCompleted = (
  downloadTimeSeconds: number,
  page: string,
) => {
  safeTrack('download_model_completed', {
    model_type: MAIA_DOWNLOAD_MODEL,
    download_time_seconds: downloadTimeSeconds,
    page,
  })
}

export const trackDownloadModelFailed = (
  errorType: string,
  retryCount: number,
  page: string,
) => {
  safeTrack('download_model_failed', {
    error_type: errorType,
    retry_count: retryCount,
    page,
  })
}

/** Maia's move in a game couldn't be fetched, even after retrying. */
export const trackMaiaMoveFailed = (message: string, status?: number) => {
  safeTrack('maia_move_failed', { message: message.slice(0, 300), status })
}

/**
 * A game couldn't be started (the visitor is then sent to /401). `status`:
 * the server's reply, if there was one.
 */
export const trackGameStartFailed = (
  gameType: 'play' | 'hand' | 'brain',
  error: unknown,
  status?: number,
) => {
  safeTrack('game_start_failed', {
    game_type: gameType,
    message: (error instanceof Error ? error.message : String(error)).slice(
      0,
      300,
    ),
    status,
    online: typeof navigator !== 'undefined' ? navigator.onLine : undefined,
    cookies_enabled:
      typeof navigator !== 'undefined' ? navigator.cookieEnabled : undefined,
  })
}

export const trackStockfishEngineLoading = (page: string) => {
  safeTrack('stockfish_engine_loading', { page })
}

export const trackStockfishEngineReady = (
  loadTimeSeconds: number,
  page: string,
  memoryRetries = 0,
) => {
  safeTrack('stockfish_engine_ready', {
    load_time_seconds: loadTimeSeconds,
    page,
    engine: STOCKFISH_ENGINE,
    memory_retries: memoryRetries,
  })
}

export const trackStockfishEngineFailed = (
  error: string,
  loadTimeSeconds: number,
  page: string,
  memoryRetries = 0,
) => {
  safeTrack('stockfish_engine_failed', {
    error: error.slice(0, 500),
    load_time_seconds: loadTimeSeconds,
    page,
    engine: STOCKFISH_ENGINE,
    memory_retries: memoryRetries,
  })
}

export const trackMaiaEngineLoading = (page: string) => {
  safeTrack('maia_engine_loading', { page })
}

export const trackMaiaEngineReady = (
  loadTimeSeconds: number,
  page: string,
  restarts = 0,
) => {
  safeTrack('maia_engine_ready', {
    load_time_seconds: loadTimeSeconds,
    page,
    restarts,
  })
}

export const trackMaiaEngineFailed = (
  error: string,
  loadTimeSeconds: number,
  page: string,
  restarts = 0,
) => {
  safeTrack('maia_engine_failed', {
    error: error.slice(0, 500),
    load_time_seconds: loadTimeSeconds,
    page,
    restarts,
  })
}

/**
 * A request to the running model failed (`restarts`: how often Maia had
 * started again by then). MaiaEngineContext sends a few per page at most.
 */
export const trackMaiaInferenceFailed = (
  error: string,
  page: string,
  restarts = 0,
) => {
  safeTrack('maia_inference_failed', {
    error: error.slice(0, 500),
    page,
    restarts,
  })
}

// The analysis page's timings: see src/lib/analysisTiming.ts
export const trackAnalysisEngineLoad = (properties: EventProperties) => {
  safeTrack('analysis_engine_load', properties)
}

export const trackAnalysisEngineSteps = (properties: EventProperties) => {
  safeTrack('analysis_engine_steps', properties)
}

export const trackAnalysisPageEndedUnexpectedly = (
  properties: EventProperties,
) => {
  safeTrack('analysis_page_ended_unexpectedly', properties)
}

export const trackOpeningSelectionModalOpened = (
  source: 'page_load' | 'change_selections_button',
  existingSelectionsCount: number,
) => {
  safeTrack('opening_selection_modal_opened', {
    source,
    existing_selections_count: existingSelectionsCount,
  })
}

export const trackOpeningSearchUsed = (
  searchTerm: string,
  resultsCount: number,
) => {
  safeTrack('opening_search_used', {
    search_term: searchTerm,
    results_count: resultsCount,
  })
}

export const trackOpeningPreviewSelected = (
  openingName: string,
  openingId: string,
  hasVariation: boolean,
  variationName?: string,
) => {
  safeTrack('opening_preview_selected', {
    opening_name: openingName,
    opening_id: openingId,
    has_variation: hasVariation,
    variation_name: variationName,
  })
}

export const trackOpeningQuickAddUsed = (
  openingName: string,
  playerColor: 'white' | 'black',
  maiaVersion: string,
  targetMoves: number | null,
) => {
  safeTrack('opening_quick_add_used', {
    opening_name: openingName,
    player_color: playerColor,
    maia_version: maiaVersion,
    target_moves: targetMoves,
  })
}

export const trackOpeningConfiguredAndAdded = (
  openingName: string,
  playerColor: 'white' | 'black',
  maiaVersion: string,
  targetMoves: number | null,
  variationName?: string,
) => {
  safeTrack('opening_configured_and_added', {
    opening_name: openingName,
    variation_name: variationName,
    player_color: playerColor,
    maia_version: maiaVersion,
    target_moves: targetMoves,
  })
}

export const trackOpeningRemovedFromSelection = (
  openingName: string,
  selectionId: string,
) => {
  safeTrack('opening_removed_from_selection', {
    opening_name: openingName,
    selection_id: selectionId,
  })
}

export const trackDrillConfigurationCompleted = (
  totalOpeningsSelected: number,
  totalDrillCount: number,
  uniqueOpenings: number,
  averageTargetMoves: number,
  maiaVersionsUsed: string[],
  colorDistribution: { white: number; black: number },
) => {
  safeTrack('drill_configuration_completed', {
    total_openings_selected: totalOpeningsSelected,
    total_drill_count: totalDrillCount,
    unique_openings: uniqueOpenings,
    average_target_moves: averageTargetMoves,
    maia_versions_used: maiaVersionsUsed,
    color_distribution: colorDistribution,
  })
}

export const trackDrillSessionStarted = (
  totalDrills: number,
  openingTypes: string[],
) => {
  safeTrack('drill_session_started', {
    total_drills: totalDrills,
    opening_types: openingTypes,
  })
}

export const trackDrillMoveMade = (
  drillIndex: number,
  moveNumber: number,
  moveUci: string,
  isPlayerMove: boolean,
  targetMoves: number,
) => {
  safeTrack('drill_move_made', {
    drill_index: drillIndex,
    move_number: moveNumber,
    move_uci: moveUci,
    is_player_move: isPlayerMove,
    target_moves: targetMoves,
  })
}

export const trackDrillCompleted = (
  openingName: string,
  maiaVersion: string,
  playerColor: 'white' | 'black',
  playerMovesMade: number,
  targetMoves: number | null,
  endReason: string | null,
  accuracy: number,
) => {
  safeTrack('drill_completed', {
    opening_name: openingName,
    maia_version: maiaVersion,
    player_color: playerColor,
    player_moves_made: playerMovesMade,
    target_moves: targetMoves,
    end_reason: endReason,
    accuracy,
  })
}

/**
 * A drill started again from its position: mid-drill, after it ended, or
 * after its review (`reviewed`).
 */
export const trackDrillRetried = (
  openingName: string,
  playerMovesMade: number,
  reviewed: boolean,
) => {
  safeTrack('drill_retried', {
    opening_name: openingName,
    player_moves_made: playerMovesMade,
    reviewed,
  })
}

/** A drill's review stopped before it finished, to see the moves at once. */
export const trackDrillReviewSkipped = (
  openingName: string,
  playerMovesMade: number,
) => {
  safeTrack('drill_review_skipped', {
    opening_name: openingName,
    player_moves_made: playerMovesMade,
  })
}

/**
 * A run of drills ended (drills go on until the player stops): `reconfigured`
 * for new drills chosen, `left` for the page left or closed. `drillsCompleted`
 * counts the drills played to their end.
 */
export const trackDrillSessionEnded = (
  outcome: 'reconfigured' | 'left',
  drillsInQueue: number,
  drillsCompleted: number,
  seconds: number,
) => {
  safeTrack('drill_session_ended', {
    outcome,
    drills_in_queue: drillsInQueue,
    drills_completed: drillsCompleted,
    seconds,
  })
}

// Analysis Page Events
export const trackAnalysisGameLoaded = (
  gameSource: 'tournament' | 'lichess' | 'play' | 'hand' | 'brain' | 'custom',
) => {
  safeTrack('analysis_game_loaded', {
    game_source: gameSource,
  })
}

export const trackCustomGameInputUsed = (
  inputType: 'pgn' | 'fen',
  inputLength: number,
  isValid: boolean,
) => {
  safeTrack('custom_game_input_used', {
    input_type: inputType,
    input_length: inputLength,
    is_valid: isValid,
  })
}

export const trackAnalysisComponentInteracted = (
  component: 'highlight' | 'move_map' | 'blunder_meter' | 'moves_by_rating',
  action: 'click' | 'hover' | 'selection_change',
  moveUci?: string,
  ratingLevel?: string,
) => {
  safeTrack('analysis_component_interacted', {
    component,
    action,
    move_uci: moveUci,
    rating_level: ratingLevel,
  })
}

export const trackMaiaModelChanged = (
  previousModel: string,
  newModel: string,
  page: 'analysis' | 'puzzles' | 'openings',
) => {
  safeTrack('maia_model_changed', {
    previous_model: previousModel,
    new_model: newModel,
    page,
  })
}

export const trackGameExported = (
  exportFormat: 'pgn' | 'fen',
  exportScope: 'full_game' | 'current_position',
) => {
  safeTrack('game_exported', {
    export_format: exportFormat,
    export_scope: exportScope,
  })
}

// Puzzle Training Events
export const trackPuzzleStarted = (puzzleId: string, userRating: number) => {
  safeTrack('puzzle_started', {
    puzzle_id: puzzleId,
    user_rating: userRating,
  })
}

export const trackPuzzleMoveAttempted = (
  puzzleId: string,
  moveUci: string,
  attemptNumber: number,
  isCorrect: boolean,
) => {
  safeTrack('puzzle_move_attempted', {
    puzzle_id: puzzleId,
    move_uci: moveUci,
    attempt_number: attemptNumber,
    is_correct: isCorrect,
  })
}

export const trackPuzzleCompleted = (
  puzzleId: string,
  result: 'correct' | 'forfeit',
  attemptsMade: number,
  // Since the puzzle came on show, and how much of it the page was hidden.
  time: { seconds: number; hiddenSeconds: number } | null,
  puzzleRating: number,
  ratingChange: number,
) => {
  safeTrack('puzzle_completed', {
    puzzle_id: puzzleId,
    result,
    attempts_made: attemptsMade,
    time_taken_seconds: time?.seconds ?? null,
    time_hidden_seconds: time?.hiddenSeconds ?? null,
    puzzle_rating: puzzleRating,
    rating_change: ratingChange,
  })
}

/**
 * The player gave up on a puzzle and was shown its solution, after
 * `wrongGuesses` wrong moves. (puzzle_completed says "forfeit" both for this
 * and for a wrong first move, so it can't tell them apart.)
 */
export const trackPuzzleSolutionShown = (
  puzzleId: string,
  wrongGuesses: number,
  time: { seconds: number; hiddenSeconds: number } | null,
) => {
  safeTrack('puzzle_solution_shown', {
    puzzle_id: puzzleId,
    wrong_guesses: wrongGuesses,
    time_taken_seconds: time?.seconds ?? null,
    time_hidden_seconds: time?.hiddenSeconds ?? null,
  })
}

export const trackContinueAgainstMaiaClicked = (
  sourcePage: 'puzzles' | 'openings' | 'analysis',
  positionFen: string,
) => {
  safeTrack('continue_against_maia_clicked', {
    source_page: sourcePage,
    position_fen: positionFen,
  })
}

// Bot-or-Not (Turing Test) Events
export const trackTuringGameStarted = (gameId: string, userRating: number) => {
  safeTrack('turing_game_started', {
    game_id: gameId,
    user_rating: userRating,
  })
}

export const trackTuringMoveNavigated = (
  moveNumber: number,
  navigationType: 'next' | 'previous' | 'jump',
) => {
  safeTrack('turing_move_navigated', {
    move_number: moveNumber,
    navigation_type: navigationType,
  })
}

export const trackTuringSubmissionMade = (
  gameId: string,
  guessedBot: 'white' | 'black',
  correct: boolean,
  newRating: number,
  hasComment: boolean,
) => {
  safeTrack('turing_submission_made', {
    game_id: gameId,
    guessed_bot: guessedBot,
    correct,
    new_rating: newRating,
    has_comment: hasComment,
  })
}

// Play vs Maia Events
export type PlayGameType = 'vs_maia' | 'hand_and_brain'

export const trackPlayGameStarted = (
  gameId: string,
  gameType: PlayGameType,
  maiaVersion: string,
  playerColor: 'white' | 'black',
  timeControl: string,
  customPosition: boolean,
  isBrain: boolean,
  loggedIn: boolean,
) => {
  safeTrack('play_game_started', {
    game_id: gameId,
    game_type: gameType,
    maia_version: maiaVersion,
    player_color: playerColor,
    time_control: timeControl,
    custom_position: customPosition,
    is_brain: isBrain,
    logged_in: loggedIn,
  })
}

// Both sides have moved, as opposed to a game opened and left untouched.
export const trackPlayGameFirstMoves = (
  gameId: string,
  gameType: PlayGameType,
  maiaVersion: string,
) => {
  safeTrack('play_game_first_moves', {
    game_id: gameId,
    game_type: gameType,
    maia_version: maiaVersion,
  })
}

export const trackPlayMoveMade = (
  gameId: string,
  moveNumber: number,
  moveUci: string,
  timeRemainingSeconds: number,
) => {
  safeTrack('play_move_made', {
    game_id: gameId,
    move_number: moveNumber,
    move_uci: moveUci,
    time_remaining_seconds: timeRemainingSeconds,
  })
}

export const trackPlayGameEnded = (
  gameId: string,
  gameType: PlayGameType,
  maiaVersion: string,
  result: 'win' | 'loss' | 'draw',
  terminationReason: string,
  totalMoves: number,
  gameDurationSeconds: number,
) => {
  safeTrack('play_game_ended', {
    game_id: gameId,
    game_type: gameType,
    maia_version: maiaVersion,
    result,
    termination_reason: terminationReason,
    total_moves: totalMoves,
    game_duration_seconds: gameDurationSeconds,
  })
}

/**
 * The answer to "Leave it?", asked when a player clicks away to another page
 * of the site with a game in progress. `destination` is the first path
 * segment only.
 */
export const trackLeaveGamePromptAnswered = (
  gameId: string,
  gameType: PlayGameType,
  stayed: boolean,
  plyCount: number,
  destination: string,
) => {
  safeTrack('leave_game_prompt_answered', {
    game_id: gameId,
    game_type: gameType,
    stayed,
    ply_count: plyCount,
    destination,
  })
}

/**
 * The answer to "You have a game in progress", asked when a play page is
 * opened for a game while the player has another going (see
 * useGameInProgressQuestion). `same_settings`: the page asked for a game
 * with the settings of the one in progress.
 */
export const trackGameInProgressPromptAnswered = (
  gameId: string,
  gameType: PlayGameType,
  startedNew: boolean,
  plyCount: number,
  sameSettings: boolean,
) => {
  safeTrack('game_in_progress_prompt_answered', {
    game_id: gameId,
    game_type: gameType,
    started_new: startedNew,
    ply_count: plyCount,
    same_settings: sameSettings,
  })
}

/**
 * The page of a game in progress closed: the tab closed or reloaded, or the
 * browser went to another site. (Another page of this site asks first; see
 * trackLeaveGamePromptAnswered.) The game itself goes on, so a later event
 * with the same game_id means the player came back.
 */
export const trackPlayGamePageLeft = (
  gameId: string,
  gameType: PlayGameType,
  maiaVersion: string,
  isBrain: boolean,
  plyCount: number,
) => {
  safeTrack('play_game_page_left', {
    game_id: gameId,
    game_type: gameType,
    is_brain: isBrain,
    maia_version: maiaVersion,
    ply_count: plyCount,
  })
}

/** What a finished game offers next. Same events as the post-game panel. */
export type PostGameCta = 'analyze' | 'play_again'

export const trackPostGameCtaShown = (
  cta: PostGameCta,
  gameId: string,
  gameType: PlayGameType,
  isBrain: boolean,
) => {
  safeTrack('post_game_cta_shown', {
    cta,
    game_id: gameId,
    game_type: gameType,
    is_brain: isBrain,
  })
}

export const trackPostGameCtaClicked = (
  cta: PostGameCta,
  gameId: string,
  gameType: PlayGameType,
  isBrain: boolean,
) => {
  safeTrack('post_game_cta_clicked', {
    cta,
    game_id: gameId,
    game_type: gameType,
    is_brain: isBrain,
  })
}

/**
 * "Return Home" on the prompt that blocks a page until Maia is downloaded:
 * leaving rather than downloading. `downloading` if a download was under way.
 */
export const trackDownloadPromptLeft = (
  page: string,
  downloading: boolean,
  progress: number,
) => {
  safeTrack('download_prompt_left', { page, downloading, progress })
}

/**
 * A setting changed on the settings page: sound (on/off), board theme, or the
 * downloaded Maia model deleted. (Downloading it again from there is a
 * download_model_initiated with trigger "settings".)
 */
export const trackSettingChanged = (
  setting: 'sound' | 'board_theme' | 'maia_model' | 'move_confirmation',
  value: string | boolean,
) => {
  safeTrack('setting_changed', { setting, value })
}

/**
 * The play setup dialog went away without a game: `closed` with its close
 * button, `navigated` to another page, or `page_closed`. With what it was
 * set to, and whether the player had a game in progress to go back to.
 */
export const trackPlaySetupLeft = (
  how: 'closed' | 'navigated' | 'page_closed',
  gameType: PlayGameType,
  maiaVersion: string,
  timeControl: string,
  hadGameInProgress: boolean,
  seconds: number,
) => {
  safeTrack('play_setup_left', {
    how,
    game_type: gameType,
    maia_version: maiaVersion,
    time_control: timeControl,
    had_game_in_progress: hadGameInProgress,
    seconds,
  })
}

/** What one visit to a game on the analysis page came to (analysisVisit). */
export const trackAnalysisVisitEnded = (visit: {
  how: 'next_game' | 'navigated' | 'page_closed'
  game_source: string
  game_plies: number
  seconds: number
  seconds_visible: number
  positions_viewed: number
  deepest_ply: number
  tools: string[]
}) => {
  safeTrack('analysis_visit_ended', visit)
}

// Navigation & Feature Discovery Events
export const trackHomepageFeatureClicked = (
  feature:
    | 'play_maia'
    | 'analysis'
    | 'puzzles'
    | 'hand_brain'
    | 'openings'
    | 'bot_or_not'
    | 'wch'
    | 'wch_report'
    | 'wch_challenge'
    | 'live_broadcast',
  userAuthenticated: boolean,
) => {
  safeTrack('homepage_feature_clicked', {
    feature,
    user_authenticated: userAuthenticated,
  })
}

/** A headline of the homepage's news box was followed. */
export const trackHomepageNewsClicked = (
  title: string,
  href: string,
  userAuthenticated: boolean,
) => {
  safeTrack('homepage_news_clicked', {
    title,
    href,
    user_authenticated: userAuthenticated,
  })
}

/** Where a "Sign in with Lichess" button was pressed. */
export type SignInSource =
  | 'homepage'
  | 'header'
  | 'header_menu'
  | 'error_page'
  | 'game_over'
  | 'analysis_lichess_tab'
  | 'auth_prompt'

/**
 * `signedInHereBefore`: whether this browser has been signed in before, which
 * tells a returning account (signing in again, or on another page) from what
 * is most likely a new one. Only browsers seen signed in since this was added
 * (Nov 10, 2026) are known, so for a while some returning accounts count as
 * new.
 */
export const trackLichessConnectionInitiated = (
  source: SignInSource,
  signedInHereBefore: boolean,
) => {
  safeTrack('lichess_connection_initiated', {
    source,
    signed_in_here_before: signedInHereBefore,
  })
}

/**
 * The visitor came back from Lichess's sign-in page (to the page they
 * started from), signed in or not. `seconds`: since the button was pressed.
 * `signedInHereBefore`: as above, before this sign-in.
 */
export const trackLichessSignInReturned = (
  completed: boolean,
  source: SignInSource,
  seconds: number,
  signedInHereBefore: boolean,
) => {
  safeTrack(
    completed ? 'lichess_sign_in_completed' : 'lichess_sign_in_not_completed',
    { source, seconds, signed_in_here_before: signedInHereBefore },
  )
}

export const trackLoggedOut = () => {
  safeTrack('logged_out')
}

/** A guided tour began: on a first visit to a page, or asked for again. */
export const trackTourStarted = (
  tourId: string,
  steps: number,
  manual: boolean,
) => {
  safeTrack('tour_started', { tour_id: tourId, steps, manual })
}

/**
 * How a guided tour ended: `finished` with its last button, `skipped` with
 * its close button, or `left` with the page closed during it. `step` counts
 * from 1.
 */
export const trackTourEnded = (
  tourId: string,
  outcome: 'finished' | 'skipped' | 'left',
  step: number,
  steps: number,
) => {
  safeTrack('tour_ended', { tour_id: tourId, outcome, step, steps })
}

export const trackHelpButtonClicked = (page: string) => {
  safeTrack('help_button_clicked', { page })
}

// Error Tracking
export const trackErrorEncountered = (
  errorType: string,
  page: string,
  userAction: string,
  errorMessage: string,
) => {
  safeTrack('error_encountered', {
    error_type: errorType,
    page,
    user_action: userAction,
    error_message: errorMessage,
  })
}

// Notifications (the bell in the header)
export const trackNotificationsOpened = (unreadCount: number) => {
  safeTrack('notifications_opened', { unread_count: unreadCount })
}

export const trackNotificationClicked = (kind: string, unread: boolean) => {
  safeTrack('notification_clicked', { kind, unread })
}

// Links to Maia's community outside the site (Discord, X, email)
export type CommunityPlatform = 'discord' | 'x' | 'email'
export type CommunityLinkPlacement =
  | 'header'
  | 'mobile_menu'
  | 'footer'
  | 'blog_post'
  | 'error_page'
  | 'server_error_page'

export const trackCommunityLinkClicked = (
  platform: CommunityPlatform,
  placement: CommunityLinkPlacement,
) => {
  safeTrack('community_link_clicked', { platform, placement })
}

/** How far a blog post has been read so far (src/lib/postReading.ts). */
export const trackBlogPostRead = (reading: {
  post: string
  percent: number
  section: string | null
  seconds_visible: number
}) => {
  // Not held for the next batch: a phone may drop the page before it is sent.
  safeTrack('blog_post_read', reading, { send_instantly: true })
}

// World Championship page (src/components/WCh/visit.ts)

export const trackWchVisitEnded = (visit: {
  how: 'navigated' | 'page_closed'
  mode: 'live' | 'demo' | 'feed_replay'
  game_id: string | null
  game_status: string | null
  game_plies: number
  seconds: number
  seconds_visible: number
  tabs: string[]
  moves_viewed: number
  moves_hovered: number
  guesses: number
  sources: string[]
  layouts: string[]
}) => {
  safeTrack('wch_visit_ended', visit)
}

/** A guess at the next move (made, or changed before the move). */
export const trackWchGuess = (guess: {
  game_id: string
  move_number: number
  color: 'white' | 'black'
  changed: boolean
  /** The guess is the move Maia rates highest. */
  maia_top: boolean
}) => {
  safeTrack('wch_guess', guess)
}

// The World Championship's Maia Challenges (/wch/challenge): who lands on the
// page, who plays a challenge, how it goes, and who shares it.

/** The challenges page was opened (at a challenge, from a shared link). */
export const trackWchChallengePageViewed = (props: {
  focus_round: number | null
  completed: number
  total: number
}) => safeTrack('wch_challenge_page_viewed', props)

/** Play Challenge N was clicked (it opens the play setup dialog). */
export const trackWchChallengePlayClicked = (props: {
  round: number
  tries_before: number
  passed_before: boolean
}) => safeTrack('wch_challenge_play_clicked', props)

/** A challenge game began (the player picked a level and started). */
export const trackWchChallengeGameStarted = (props: {
  round: number
  level: number | null
}) => safeTrack('wch_challenge_game_started', props)

/** A challenge game ended. */
export const trackWchChallengeGameFinished = (props: {
  round: number
  level: number | null
  outcome: 'win' | 'draw' | 'loss'
  passed: boolean
  moves: number
  practice: boolean
}) => safeTrack('wch_challenge_game_finished', props)

/** The share dialog was opened, from a card or after a game. */
export const trackWchChallengeShareOpened = (props: {
  round: number
  from: 'card' | 'after_game'
  has_result: boolean
}) => safeTrack('wch_challenge_share_opened', props)

/** Something was shared from the dialog: how, and what. */
export const trackWchChallengeShared = (props: {
  round: number
  method: 'copy' | 'native' | 'x' | 'reddit'
  shared: 'result' | 'challenge'
  passed: boolean | null
}) => safeTrack('wch_challenge_shared', props)

/** The feedback panel was shown after a game against Maia (once a game). */
export const trackGameFeedbackShown = (props: {
  game_id: string
  maia_version: string
  challenge: boolean
}) => safeTrack('game_feedback_shown', props)

/**
 * The player gave feedback after a game: a rating, or their comment. The
 * comment's text isn't sent here; the server keeps it (play/game_feedback).
 */
export const trackGameFeedbackGiven = (props: {
  game_id: string
  maia_version: string
  field: 'enjoyment' | 'humanlike' | 'strength' | 'comment'
  value?: number | string
}) => safeTrack('game_feedback_given', props)
