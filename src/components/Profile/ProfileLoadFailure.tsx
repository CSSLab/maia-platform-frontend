interface Props {
  // No Maia account under the name, rather than the server failing.
  notFound?: boolean
  onRetry: () => void
}

/** Shown on a profile page in place of stats that couldn't be loaded. */
export const ProfileLoadFailure = ({ notFound = false, onRetry }: Props) => (
  <div className="flex min-h-[60vh] w-full flex-col items-center justify-center gap-4 px-4 py-24 text-center">
    <h1 className="text-3xl font-bold md:text-4xl">
      {notFound ? 'Player not found' : "Couldn't load this profile"}
    </h1>
    <p className="max-w-md text-secondary">
      {notFound
        ? "There's no Maia profile under this name. It may be mistyped, or the player may not have signed in to Maia yet."
        : 'The server may be having trouble. Try again in a moment.'}
    </p>
    {!notFound && (
      <button
        type="button"
        onClick={onRetry}
        className="mt-2 rounded bg-human-4 px-5 py-2 font-medium text-white transition duration-200 hover:bg-human-4/80"
      >
        Try again
      </button>
    )}
  </div>
)
