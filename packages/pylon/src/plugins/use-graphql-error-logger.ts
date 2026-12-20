import {handleStreamOrSingleExecutionResult, isOriginalGraphQLError} from '@envelop/core'
import {getLogger} from '../core/logger'
import type {Plugin} from '../core'

// Errors that have a record. Yoga logs every error it masks, so it reports these once more.
const logged = new WeakSet<object>()

const logErrors = ({result}: {result: {errors?: readonly any[]}}) => {
  const errors = result.errors
  if (!errors?.length) return
  const log = getLogger().withTag('graphql')
  for (const err of errors) {
    // An expected refusal (ForbiddenError, NotFoundError, …) carries a 4xx `statusCode`, which
    // keeps it out of the error log on plain routes too. `useIdentity` and `useDatabase` turn it
    // into a client `GraphQLError`, but only after this plugin has run.
    const {statusCode, code} = err.originalError ?? {}
    const refused = statusCode >= 400 && statusCode < 500
    const fields = {
      path: err.path?.join('.'),
      code: err.extensions?.code ?? (refused ? code : undefined)
    }
    if (refused || isOriginalGraphQLError(err)) {
      log.debug('graphql client error', {message: err.message, ...fields})
    } else {
      log.error('graphql error', {err: err.originalError ?? err, ...fields})
      logged.add(err)
    }
  }
}

const forward =
  (level: 'debug' | 'info' | 'warn' | 'error') =>
  (...args: any[]) => {
    const err = args.find(arg => typeof arg === 'object')
    if (err && logged.has(err)) return
    if (err) logged.add(err)
    const msg = args.filter(arg => arg !== err).join(' ') || 'graphql error'
    const fields = err ? {err: err.originalError ?? err} : undefined
    getLogger().withTag('graphql')[level](msg, fields)
  }

/**
 * Yoga's `logging` option. By default Yoga writes to the console itself; this sends its log
 * through the runtime logger, so that `config.logger` covers it as well.
 */
export const yogaLogging = {
  debug: forward('debug'),
  info: forward('info'),
  warn: forward('warn'),
  error: forward('error')
}

/**
 * Logs GraphQL execution errors through the runtime logger (rfcs/RUNTIME_LOGGER.md — Phase 3).
 *
 * Runs inside the request pipeline, so `getLogger()` is request-correlated. It is INDEPENDENT of
 * `useSentry` — that plugin captures to Sentry (@sentry/node) separately; this one only produces
 * structured log records. UNEXPECTED errors (a resolver threw a non-`GraphQLError`) are logged at
 * `error`; pure client `GraphQLError`s (validation / user error, visible in the response) and
 * expected refusals are `debug` so they don't flood a production log but are one
 * `--verbose`/`LOG_LEVEL` away.
 */
export const useGraphqlErrorLogger = (): Plugin => ({
  onExecute: () => ({
    onExecuteDone: payload =>
      handleStreamOrSingleExecutionResult(payload, logErrors)
  }),
  // A subscription never reaches `onExecuteDone`. `onSubscribeError` is its stream itself
  // failing, e.g. an `async function*` that throws.
  onSubscribe: () => ({
    onSubscribeResult: payload =>
      handleStreamOrSingleExecutionResult(payload, logErrors),
    onSubscribeError: ({error}) => logErrors({result: {errors: [error]}})
  })
})
