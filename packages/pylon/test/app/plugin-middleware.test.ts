/**
 * The plugin middleware chain. As in Hono, a middleware may answer by RETURNING a Response
 * instead of calling `next`, wherever it stands in the chain.
 */
import {cors} from 'hono/cors'
import {beforeEach, describe, expect, it} from 'vitest'
import {Pylon} from '@/app'
import {executeConfig} from '@/app/pylon-handler'
import {useIdentity} from '@/auth/plugin'
import type {Plugin} from '@/core'
import type {LogRecord} from '@/core/logger'

let records: LogRecord[] = []
beforeEach(() => {
  records = []
})

async function boot(...plugins: Plugin[]): Promise<Pylon<any>> {
  const app = new Pylon()
  const logger = {
    level: 'info' as const,
    sink: (r: LogRecord) => records.push(r)
  }
  await executeConfig({logger, plugins}, undefined, app)
  app.get('/hello', c => c.text('ok'))
  return app
}

// Awaits `next()` and returns nothing, like most middleware.
const identity = useIdentity(() => undefined)

describe('plugin middleware chain', () => {
  it('answers with the Response a later middleware returns', async () => {
    const app = await boot(identity, {
      middleware: async c => c.json({error: 'unauthorized'}, 401)
    })

    const res = await app.request('/hello')

    expect(res.status).toBe(401)
    expect(await res.json()).toEqual({error: 'unauthorized'})
    expect(records.map(r => [r.level, r.msg, r.status])).toEqual([
      ['info', 'request', 401]
    ])
  })

  it('answers a CORS preflight behind another middleware', async () => {
    const app = await boot(identity, {middleware: cors()})

    const res = await app.request('/hello', {
      method: 'OPTIONS',
      headers: {
        origin: 'https://a.example',
        'access-control-request-method': 'GET'
      }
    })

    expect(res.status).toBe(204)
    expect(res.headers.get('access-control-allow-origin')).toBe('*')
  })

  it('lets an earlier middleware add to the returned Response', async () => {
    const app = await boot(
      {
        middleware: async (c, next) => {
          await next()
          c.header('x-outer', String(c.res.status))
        }
      },
      {middleware: async c => c.text('busy', 503)}
    )

    const res = await app.request('/hello')

    expect(res.status).toBe(503)
    expect(res.headers.get('x-outer')).toBe('503')
  })

  it('passes the route answer through a middleware that returns next()', async () => {
    const app = await boot(identity, {middleware: (_c, next) => next()})

    const res = await app.request('/hello')

    expect(res.status).toBe(200)
    expect(await res.text()).toBe('ok')
  })
})
