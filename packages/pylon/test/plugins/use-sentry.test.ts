/**
 * `useSentry` against a stand-in for Sentry: the request that would carry an event is
 * answered by the test (`transportOptions.fetcher`), so nothing leaves the process.
 */
import {describe, expect, it} from 'vitest'
import {Pylon} from '@/app'
import {executeConfig} from '@/app/pylon-handler'
import {useSentry, type SentryPluginOptions} from '@/plugins/use-sentry'
import {bootGraphql, post} from '../app/_graphql-app'

const dsn = 'http://public@sentry.invalid/1'

/** An app with a failing route whose events are sent by `fetcher`. */
const appWithRoute = async (fetcher: typeof fetch) => {
  const app = new Pylon()
  await executeConfig(
    {logger: false, plugins: [useSentry({dsn, transportOptions: {fetcher}})]},
    undefined,
    app
  )
  app.get('/boom', () => {
    throw Object.assign(new Error('route down'), {statusCode: 503})
  })
  return app
}

/** The rejections nobody handled while `run` was going on. Node exits on one. */
const unhandledDuring = async (run: () => Promise<void>) => {
  const seen: unknown[] = []
  const listeners = process.listeners('unhandledRejection')
  process.removeAllListeners('unhandledRejection')
  process.on('unhandledRejection', reason => seen.push(reason))
  try {
    await run()
    await new Promise(resolve => setTimeout(resolve, 10))
  } finally {
    process.removeAllListeners('unhandledRejection')
    for (const listener of listeners) process.on('unhandledRejection', listener)
  }
  return seen
}

describe('sending an event', () => {
  it('leaves no rejection unhandled when Sentry cannot be reached', async () => {
    let attempts = 0
    const app = await appWithRoute(async () => {
      attempts++
      throw new TypeError('fetch failed')
    })

    const unhandled = await unhandledDuring(async () => {
      const res = await app.fetch(new Request('http://x/boom'))
      expect(res.status).toBe(503)
    })

    expect(attempts).toBe(1)
    expect(unhandled).toEqual([])
  })

  it('is handed to the ExecutionContext of a Worker', async () => {
    const app = await appWithRoute(async () => new Response())
    const pending: Promise<unknown>[] = []
    const executionCtx = {
      waitUntil: (promise: Promise<unknown>) => void pending.push(promise),
      passThroughOnException() {}
    }

    await app.fetch(new Request('http://x/boom'), {}, executionCtx as any)

    expect(pending).toHaveLength(1)
    expect(await pending[0]).toMatchObject({statusCode: 200})
  })
})

describe('the id of a resolver error', () => {
  /** The extensions of the error a failing resolver leaves in the response. */
  const extensionsWith = async (options: SentryPluginOptions<{}>) => {
    const app = await bootGraphql(
      'type Query { user: String }',
      {
        Query: {
          user: (): string => {
            throw new Error('db down')
          }
        }
      },
      // Unmasked, so the response shows the extensions of the error.
      {logger: false, maskedErrors: false, plugins: [useSentry(options)]}
    )
    const res = await post(app, '{ user }')
    const {errors} = (await res.json()) as any
    return errors[0].extensions
  }

  it('is carried under `eventIdKey`, or not at all for null', async () => {
    expect(await extensionsWith({})).toEqual({
      sentryEventId: expect.any(String)
    })
    expect(await extensionsWith({eventIdKey: 'traceId'})).toEqual({
      traceId: expect.any(String)
    })
    expect(await extensionsWith({eventIdKey: null})).toBeUndefined()
  })
})
