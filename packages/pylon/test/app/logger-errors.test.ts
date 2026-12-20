import {afterAll, beforeEach, describe, expect, it, vi} from 'vitest'
import {ForbiddenError} from '@/auth'
import {Pylon} from '@/core'
import {
  __setRootLogger,
  createLogger,
  getRootLogger,
  type LogRecord
} from '@/core/logger'
import {bootGraphql, post, subscribe} from './_graphql-app'

const original = getRootLogger()
let captured: LogRecord[] = []

beforeEach(() => {
  captured = []
  __setRootLogger(createLogger({level: 'trace', sink: r => captured.push(r)}))
})
afterAll(() => __setRootLogger(original))

const errorLogs = () => captured.filter(r => r.msg === 'unhandled route error')

describe('route error logging (Pylon.onError)', () => {
  it('logs unexpected route errors at error; expected denials stay quiet', async () => {
    const app = new Pylon({graphql: {Query: {ping: (): string => 'ok'}, Mutation: {}}})
    app.installBasePipeline()
    app.get('/throw', () => {
      throw new Error('boom')
    })
    app.get('/deny', () => {
      const e = new Error('nope') as Error & {statusCode?: number}
      e.statusCode = 403
      throw e
    })

    const r1 = await app.fetch(new Request('http://x/throw', {headers: {'x-request-id': 'rid-e'}}))
    expect(r1.status).toBe(500)
    expect(errorLogs()).toHaveLength(1)
    expect(errorLogs()[0].level).toBe('error')
    expect(errorLogs()[0].requestId).toBe('rid-e') // correlated (ALS reaches onError)
    expect((errorLogs()[0].err as {message?: string}).message).toBe('boom')

    const r2 = await app.fetch(new Request('http://x/deny'))
    expect(r2.status).toBe(403)
    // still just the one — the expected 403 denial did not log
    expect(errorLogs()).toHaveLength(1)
  })
})

describe('graphql error logging (useGraphqlErrorLogger)', () => {
  it('logs unexpected errors at error and client GraphQLErrors at debug', async () => {
    const {GraphQLError} = await import('graphql')
    const {useGraphqlErrorLogger} = await import('@/plugins/use-graphql-error-logger')

    // A GraphQLError wrapping a thrown exception = unexpected (server); a plain one = client.
    const serverErr = new GraphQLError('boom', {
      originalError: new Error('resolver failed'),
      path: ['boom']
    })
    const clientErr = new GraphQLError('bad query', {path: ['x']})

    const hooks = (
      useGraphqlErrorLogger() as {onExecute(): {onExecuteDone(p: unknown): unknown}}
    ).onExecute()
    hooks.onExecuteDone({result: {errors: [serverErr, clientErr]}, setResult() {}})

    const err = captured.find(r => r.msg === 'graphql error')
    const dbg = captured.find(r => r.msg === 'graphql client error')
    expect(err?.level).toBe('error')
    expect(err?.tag).toBe('graphql') // root + withTag('graphql') (no request scope here)
    expect((err?.err as {message?: string}).message).toBe('resolver failed')
    expect(dbg?.level).toBe('debug')
    expect(dbg?.message).toBe('bad query')
  })

  it('logs an expected refusal at debug, with its code', async () => {
    const {GraphQLError} = await import('graphql')
    const {useGraphqlErrorLogger} =
      await import('@/plugins/use-graphql-error-logger')

    // As a resolver throws it: `useIdentity` has not mapped it to a client error yet.
    const refusal = new GraphQLError('Not permitted.', {
      originalError: new ForbiddenError(),
      path: ['secret']
    })
    const plugin = useGraphqlErrorLogger() as any
    plugin.onExecute().onExecuteDone({result: {errors: [refusal]}})

    expect(captured).toHaveLength(1)
    expect(captured[0]).toMatchObject({
      level: 'debug',
      msg: 'graphql client error',
      message: 'Not permitted.',
      path: 'secret',
      code: 'FORBIDDEN'
    })
  })

  it('logs the errors of a subscription', async () => {
    const app = await bootGraphql(
      `type Query { hello: String }
       type Subscription { event: Int, stream: Int, resolver: Int }`,
      {
        Query: {hello: () => 'world'},
        Subscription: {
          event: async function* () {
            yield 'not a number'
          },
          stream: async function* () {
            yield 1
            throw new Error('stream failed')
          },
          resolver: () => {
            throw new Error('resolver failed')
          }
        }
      },
      {logger: {sink: r => captured.push(r)}}
    )

    await subscribe(app, 'subscription { event }')
    await subscribe(app, 'subscription { stream }')
    await subscribe(app, 'subscription { resolver }')

    const logged = captured.filter(r => r.msg === 'graphql error')
    expect(logged.map(r => [r.level, (r.err as Error).message])).toEqual([
      ['error', 'Int cannot represent non-integer value: "not a number"'],
      ['error', 'stream failed'],
      ['error', 'resolver failed']
    ])
  })
})

describe("Yoga's own log", () => {
  it('goes through the runtime logger, with one record per error', async () => {
    const consoleError = vi.spyOn(console, 'error').mockReturnValue()
    const app = await bootGraphql(
      'type Query { hello: String, broken: String }',
      {
        Query: {
          hello: () => 'world',
          broken: () => {
            throw new Error('resolver failed')
          }
        }
      },
      {
        logger: {sink: r => captured.push(r)},
        plugins: [
          {
            onParams({request}) {
              const fail = request.headers.has('x-fail')
              if (fail) throw new Error('plugin failed')
            }
          }
        ]
      }
    )

    await post(app, '{ broken }') // has a record from `useGraphqlErrorLogger`
    await post(app, '{ hello }', {headers: {'x-fail': '1'}}) // only Yoga sees it

    const logged = captured.filter(r => r.level === 'error')
    expect(logged.map(r => [r.msg, (r.err as Error).message])).toEqual([
      ['graphql error', 'resolver failed'],
      ['graphql error', 'plugin failed']
    ])
    expect(consoleError).not.toHaveBeenCalled()
    consoleError.mockRestore()
  })
})
