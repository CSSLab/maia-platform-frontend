import fs from 'fs'
import path from 'path'

import { WCH_REPORTS, reportFor } from './reports'

describe('the game reports', () => {
  it('link to blog posts and images that exist', () => {
    for (const r of WCH_REPORTS) {
      const post = r.href.match(/^\/blog\/(.+)$/)?.[1]
      expect(post).toBeTruthy()
      expect(
        fs.existsSync(
          path.join(process.cwd(), 'src/lib/blog/posts', `${post}.md`),
        ),
      ).toBe(true)
      expect(fs.existsSync(path.join(process.cwd(), 'public', r.image))).toBe(
        true,
      )
    }
  })

  it('finds a game’s report, if it has one', () => {
    expect(reportFor(4)?.href).toBe('/blog/wch-game-4')
    expect(reportFor(1)).toBeNull()
    expect(reportFor(null)).toBeNull()
  })
})
