import {GraphQLError, Kind, OperationDefinitionNode, print} from 'graphql'
import {
  getDocumentString,
  handleStreamOrSingleExecutionResult,
  isOriginalGraphQLError,
  OnExecuteDoneHookResultOnNextHook,
  TypedExecutionArgs
} from '@envelop/core'
import * as Sentry from '@sentry/node'
import type {Span, TraceparentData} from '@sentry/types'
import {sentry} from '@hono/sentry'
import {Plugin} from '../core'

/** Options accepted by the @hono/sentry HTTP middleware (dsn, environment, …). */
type SentryMiddlewareOptions = NonNullable<Parameters<typeof sentry>[0]>

export type SentryPluginOptions<PluginContext extends Record<string, any>> = {
  /**
   * Starts a new transaction for every GraphQL Operation.
   * When disabled, an already existing Transaction will be used.
   *
   * @default true
   */
  startTransaction?: boolean
  /**
   * Renames Transaction.
   * @default false
   */
  renameTransaction?: boolean
  /**
   * Adds result of each resolver and operation to Span's data (available under "result")
   * @default false
   */
  includeRawResult?: boolean
  /**
   * Adds operation's variables to a Scope (only in case of errors)
   * @default false
   */
  includeExecuteVariables?: boolean
  /**
   * The key of the event id in the error's extension. `null` to disable.
   * @default sentryEventId
   */
  eventIdKey?: string | null
  /**
   * Adds custom tags to every Transaction.
   */
  appendTags?: (
    args: TypedExecutionArgs<PluginContext>
  ) => Record<string, unknown>
  /**
   * Callback to set context information onto the scope.
   */
  configureScope?: (
    args: TypedExecutionArgs<PluginContext>,
    scope: Sentry.Scope
  ) => void
  /**
   * Produces a name of Transaction (only when "renameTransaction" or "startTransaction" are enabled) and description of created Span.
   *
   * @default operation's name or "Anonymous Operation" when missing)
   */
  transactionName?: (args: TypedExecutionArgs<PluginContext>) => string
  /**
   * Produces tracing data for Transaction
   *
   * @default is empty
   */
  traceparentData?: (
    args: TypedExecutionArgs<PluginContext>
  ) => TraceparentData | undefined
  /**
   * Produces a "op" (operation) of created Span.
   *
   * @default execute
   */
  operationName?: (args: TypedExecutionArgs<PluginContext>) => string
  /**
   * Indicates whether or not to skip the entire Sentry flow for given GraphQL operation.
   * By default, no operations are skipped.
   */
  skip?: (args: TypedExecutionArgs<PluginContext>) => boolean
  /**
   * Indicates whether or not to skip Sentry exception reporting for a given error.
   * By default, this plugin skips all `GraphQLError` errors and does not report it to Sentry.
   */
  skipError?: (args: Error) => boolean
} & Partial<SentryMiddlewareOptions>

export const defaultSkipError = isOriginalGraphQLError

export const useSentry = <PluginContext extends Record<string, any> = {}>(
  options: SentryPluginOptions<PluginContext> = {}
): Plugin<PluginContext> => {
  function pick<K extends keyof SentryPluginOptions<PluginContext>>(
    key: K,
    defaultValue: NonNullable<SentryPluginOptions<PluginContext>[K]>
  ) {
    return options[key] ?? defaultValue
  }

  const startTransaction = pick('startTransaction', true)
  const includeRawResult = pick('includeRawResult', false)
  const includeExecuteVariables = pick('includeExecuteVariables', false)
  const renameTransaction = pick('renameTransaction', false)
  const skipOperation = pick('skip', () => false)
  const skipError = pick('skipError', defaultSkipError)

  // Not `pick`: null disables the key, it does not ask for the default.
  const eventIdKey =
    options.eventIdKey === undefined ? 'sentryEventId' : options.eventIdKey

  function addEventId(err: GraphQLError, eventId: string | null): GraphQLError {
    if (eventIdKey !== null && eventId !== null) {
      err.extensions[eventIdKey] = eventId
    }

    return err
  }

  // Split the options: GraphQL-instrumentation keys drive the envelop hooks below;
  // everything else (dsn, environment, …) configures the @hono/sentry HTTP middleware.
  const graphqlKeys = new Set<keyof SentryPluginOptions<PluginContext>>([
    'startTransaction',
    'renameTransaction',
    'includeRawResult',
    'includeExecuteVariables',
    'eventIdKey',
    'appendTags',
    'configureScope',
    'transactionName',
    'traceparentData',
    'operationName',
    'skip',
    'skipError'
  ])
  const middlewareOptions = Object.fromEntries(
    Object.entries(options).filter(([k]) => !graphqlKeys.has(k as never))
  ) as SentryMiddlewareOptions

  return {
    // A named Pylon plugin: it owns BOTH the HTTP Sentry middleware (per-request
    // context, error capture on plain routes) and the GraphQL-layer instrumentation
    // below. Opt in by adding `useSentry({dsn})` to `plugins` — it is no longer
    // auto-installed by the framework.
    name: 'sentry',
    middleware: (c, next) => {
      // Toucan hands every send to `context.waitUntil`. Where there is no
      // ExecutionContext, the stand-in of @hono/sentry leaves a failed send
      // unhandled, and Node exits on that.
      let context: Pick<typeof c.executionCtx, 'waitUntil'>
      try {
        context = c.executionCtx
      } catch {
        context = {waitUntil: send => void send.catch(() => {})}
      }
      return sentry({context, ...middlewareOptions} as SentryMiddlewareOptions)(
        c,
        next
      )
    },
    onExecute({args}) {
      if (skipOperation(args)) {
        return
      }

      const rootOperation = args.document.definitions.find(
        o => o.kind === Kind.OPERATION_DEFINITION
      ) as OperationDefinitionNode
      const operationType = rootOperation.operation

      const document = getDocumentString(args.document, print)

      const opName =
        args.operationName || rootOperation.name?.value || 'Anonymous Operation'
      const addedTags: Record<string, any> =
        (options.appendTags && options.appendTags(args)) || {}
      const traceparentData =
        (options.traceparentData && options.traceparentData(args)) || {}

      const transactionName = options.transactionName
        ? options.transactionName(args)
        : opName
      const op = options.operationName ? options.operationName(args) : 'execute'
      const tags = {
        operationName: opName,
        operation: operationType,
        ...addedTags
      }

      if (options.configureScope) {
        options.configureScope(args, Sentry.getCurrentScope())
      }

      return {
        onExecuteDone(payload) {
          const handleResult: OnExecuteDoneHookResultOnNextHook<{}> = ({
            result,
            setResult
          }) => {
            Sentry.startSpanManual(
              {
                op,
                name: opName,
                attributes: tags
              },
              span => {
                if (renameTransaction) {
                  span.updateName(transactionName)
                }

                span.setAttribute('document', document)

                if (includeRawResult) {
                  span.setAttribute('result', JSON.stringify(result))
                }

                if (result.errors && result.errors.length > 0) {
                  Sentry.withScope(scope => {
                    scope.setTransactionName(opName)
                    scope.setTag('operation', operationType)
                    scope.setTag('operationName', opName)
                    scope.setExtra('document', document)

                    scope.setTags(addedTags || {})

                    if (includeRawResult) {
                      scope.setExtra('result', result)
                    }

                    if (includeExecuteVariables) {
                      scope.setExtra('variables', args.variableValues)
                    }

                    const errors = result.errors?.map(err => {
                      if (skipError(err) === true) {
                        return err
                      }

                      const errorPath = (err.path ?? [])
                        .map((v: string | number) =>
                          typeof v === 'number' ? '$index' : v
                        )
                        .join(' > ')

                      if (errorPath) {
                        scope.addBreadcrumb({
                          category: 'execution-path',
                          message: errorPath,
                          level: 'debug'
                        })
                      }

                      const eventId = Sentry.captureException(
                        err.originalError,
                        {
                          fingerprint: [
                            'graphql',
                            errorPath,
                            opName,
                            operationType
                          ],
                          contexts: {
                            GraphQL: {
                              operationName: opName,
                              operationType,
                              variables: args.variableValues
                            }
                          }
                        }
                      )

                      return addEventId(err, eventId)
                    })

                    setResult({
                      ...result,
                      errors
                    })
                  })
                }

                span.end()
              }
            )
          }
          return handleStreamOrSingleExecutionResult(payload, handleResult)
        }
      }
    }
  }
}
