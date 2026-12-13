const BASE_PATH = '/api/v1/'

export const buildUrl = (path: string) => `${BASE_PATH}${path}`

/**
 * The API's own host, which the site's /api proxy (a Vercel rewrite) passes
 * requests on to. Vercel bills each proxied request and its bytes both ways,
 * so what the API lets any site read is asked for here directly.
 */
export const API_HOST = 'https://dock2.csslab.ca'

export const connectLichessUrl = buildUrl('auth/lichess_login')
