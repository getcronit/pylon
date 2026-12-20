import {isAsyncIterable} from '@envelop/core'
import type {Plugin} from '../core'
import {asyncContext} from '../core/context'
import {getLogger, runWithLogger} from '../core/logger'

/**
 * Keep the request context while a streamed result (a subscription) is read.
 *
 * The server reads the stream after the request middleware has returned. The body of an
 * `async function*` resolver runs on those reads, so without this `getContext()` throws there
 * and `getLogger()` has lost its request. Every read enters both scopes again.
 *
 * Only these two, not every scope that was active: a plugin may have ended its own by then, e.g.
 * the transaction of `useDatabase({transactionPerRequest: true})`.
 */
export const useStreamContext = (): Plugin => ({
  name: 'stream-context',
  onResultProcess({result, setResult}) {
    const context = asyncContext.getStore()
    if (!context || !isAsyncIterable<any>(result)) return

    const log = getLogger()
    const inRequest = <T>(read: () => T): T =>
      asyncContext.run(context, () => runWithLogger(log, read))

    const stream = result[Symbol.asyncIterator]()
    const bound: AsyncIterableIterator<any> = {
      [Symbol.asyncIterator]: () => bound,
      next: () => inRequest(() => stream.next()),
      return: async value =>
        (await inRequest(() => stream.return?.(value))) ?? {done: true, value}
    }
    setResult(bound)
  }
})
