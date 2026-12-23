/** The page reaches its engine through its host's transport; here it is a `fetch` each spec stubs, at the address the original's API had. */
import { provideTransport } from '../src/client/workbench/api.ts'

export const BASE = '/plugins/dsh-studio/v2'

provideTransport({
  media: `${BASE}/media?t=1`,
  sign: (path) => Promise.resolve(`${BASE}${path}?t=1`),
  request: async (method, path, body) => {
    const response = await fetch(BASE + path, { method, ...(body === undefined ? {} : { body }) })
    return { status: response.status, body: await response.text() }
  },
})
