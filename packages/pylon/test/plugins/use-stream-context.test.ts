/**
 * The server reads a subscription after the request middleware has returned. What runs on those
 * reads, such as the body of an `async function*`, still belongs to the request.
 */
import {AsyncLocalStorage} from 'node:async_hooks'
import {Repeater} from 'graphql-yoga'
import {describe, expect, it, vi} from 'vitest'
import type {Pylon} from '@/app'
import {getContext, getLogger, type PylonConfig} from '@/core'
import type {LogRecord} from '@/core/logger'
import {bootGraphql, post, subscribe} from '../app/_graphql-app'

const query = 'subscription { value }'
const headers = {'user-agent': 'test-agent', 'x-request-id': 'rid-1'}

const boot = (
  value: () => AsyncIterable<string>,
  config?: PylonConfig
): Promise<Pylon<any>> =>
  bootGraphql(
    'type Query { hello: String } type Subscription { value: String }',
    {Query: {hello: () => 'world'}, Subscription: {value}},
    config
  )

const userAgent = () => getContext().req.header('user-agent') ?? '(none)'

describe('the request context in a subscription', () => {
  it('is there for every event of an async generator', async () => {
    const app = await boot(async function* () {
      yield userAgent()
      await new Promise(r => setTimeout(r, 5))
      yield userAgent()
    })

    expect(await subscribe(app, query, {headers})).toEqual([
      {data: {value: 'test-agent'}},
      {data: {value: 'test-agent'}}
    ])
  })

  it('is there in the executor of a Repeater', async () => {
    const app = await boot(
      () =>
        new Repeater<string>(async (push, stop) => {
          await push(userAgent())
          stop()
        })
    )

    expect(await subscribe(app, query, {headers})).toEqual([
      {data: {value: 'test-agent'}}
    ])
  })

  it('is there when the client closes the stream', async () => {
    const closed = vi.fn()
    const app = await boot(async function* () {
      try {
        while (true) {
          yield userAgent()
          await new Promise(r => setTimeout(r, 5))
        }
      } finally {
        closed(userAgent())
      }
    })

    const res = await post(app, query, {
      headers: {accept: 'text/event-stream', ...headers}
    })
    const reader = res.body!.getReader()
    await reader.read()
    await reader.cancel()

    await vi.waitFor(() => expect(closed).toHaveBeenCalledWith('test-agent'))
  })

  it('keeps getLogger() correlated to the request', async () => {
    const records: LogRecord[] = []
    const app = await boot(
      async function* () {
        getLogger().info('in-stream')
        yield 'x'
      },
      {logger: {sink: r => records.push(r)}}
    )

    await subscribe(app, query, {headers})

    const record = records.find(r => r.msg === 'in-stream')
    expect(record?.requestId).toBe('rid-1')
  })

  it('does not enter the scope of another plugin again', async () => {
    // e.g. a per-request transaction: it is over once the response is returned
    const scope = new AsyncLocalStorage<string>()
    const app = await boot(
      async function* () {
        yield scope.getStore() ?? 'ended'
      },
      {plugins: [{middleware: (_c, next) => scope.run('open', next)}]}
    )

    expect(await subscribe(app, query)).toEqual([{data: {value: 'ended'}}])
  })
})
