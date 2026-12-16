// The one place the site takes next/link from (.eslintrc keeps it so).
// eslint-disable-next-line no-restricted-imports
import NextLink from 'next/link'
import { ComponentProps, forwardRef } from 'react'

/**
 * next/link, without fetching the page a link leads to as soon as the link is
 * on screen. Next does that by default, and on a first visit to the home page
 * it was half of the requests: about 30 script files and 4 data files for
 * pages most visitors never open, each one billed by the host. A link's page
 * is still fetched when the pointer comes over it or a finger touches it
 * (Next does that whatever `prefetch` says), which is before the click lands.
 *
 * `prefetch` (true) on a link brings the old behaviour back for that link.
 */
const Link = forwardRef<HTMLAnchorElement, ComponentProps<typeof NextLink>>(
  ({ prefetch = false, ...props }, ref) => (
    <NextLink ref={ref} prefetch={prefetch} {...props} />
  ),
)
Link.displayName = 'Link'

export default Link
