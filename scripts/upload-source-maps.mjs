#!/usr/bin/env node
/**
 * Runs after `next build` (see "build" in package.json): gives PostHog the
 * browser code's source maps, so an error's stack trace shows the site's own
 * files and lines instead of "chunks/8679-0d5b….js:1:2345".
 *
 * PostHog can't fetch them from the site: the host's bot protection answers
 * its request for a chunk with a 429, and the site publishes no source maps.
 *
 * Only a build that has HOG_PERSONAL_API_KEY does anything here (the live
 * site's, from the host's settings): next.config.js writes the maps for that
 * build alone. `hog` (PostHog's command line) marks each chunk with an ID,
 * uploads its map under that ID and deletes the map, so none is published.
 * posthog.json names the project and the folder.
 *
 * A failed upload never fails the build: that deploy's stack traces stay
 * unreadable, which is better than not deploying.
 *
 * hog is run here rather than by PostHog's Next.js plugin
 * (@posthog/nextjs-config) because the plugin needs posthog-js 1.438.5 or
 * later, whose browser code is 121 KB gzipped against the 56 KB of the
 * version the site uses (1.257). That version already reads the chunk IDs.
 * With it the release goes on the symbol set ("releaseMode" in posthog.json),
 * not in the bundle, which only the later versions read.
 */
import { spawnSync } from 'node:child_process'
import { readdirSync, rmSync } from 'node:fs'
import path from 'node:path'

const ROOT = path.resolve(import.meta.dirname, '..')
const STATIC = path.join(ROOT, '.next', 'static')

if (!process.env.HOG_PERSONAL_API_KEY) {
  console.log('Source maps: not uploaded (no HOG_PERSONAL_API_KEY).')
  process.exit(0)
}

// --no-fail: exits 0 when PostHog refuses the key or can't be reached.
const hog = spawnSync(
  path.join(ROOT, 'node_modules', '.bin', 'hog'),
  ['error-tracking', 'process', '--delete-after', '--no-fail'],
  { cwd: ROOT, stdio: 'inherit' },
)
if (hog.error || hog.status !== 0) {
  console.error(
    'Source maps: hog did not run to the end, so this build has none in PostHog.',
    hog.error ?? `Exit code ${hog.status}.`,
  )
}

// hog deletes the maps it uploaded. Any still here were not, and would be
// published with the site.
let left = 0
try {
  for (const name of readdirSync(STATIC, { recursive: true })) {
    if (!name.endsWith('.map')) continue
    rmSync(path.join(STATIC, name))
    left += 1
  }
} catch (error) {
  console.error('Source maps: could not look for leftover maps.', error)
}
if (left > 0) {
  console.error(
    `Source maps: ${left} were not uploaded (see above) and were deleted.`,
  )
}
