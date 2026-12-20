// Boots an app WITH its GraphQL handler, in-process and without a build: `typeDefs` stands in
// for the schema the compiler would emit.
import {Pylon, type Resolvers} from '@/app'
import {executeConfig, handler} from '@/app/pylon-handler'
import {IN_CONTEXT_SDL, type PylonConfig} from '@/core'

/** What every emitted schema declares, because the handler brings resolvers for it. */
export const BASE_SDL = `
  scalar ID
  scalar Date
  scalar JSON
  scalar JSONObject
  scalar Void
  scalar Number
  ${IN_CONTEXT_SDL}
`

/** The boot order of the generated entry: 'first' plugins, GraphQL handler, 'last' plugins. */
export async function bootGraphql(
  typeDefs: string,
  graphql: Resolvers,
  config: PylonConfig = {}
): Promise<Pylon<any>> {
  const app = new Pylon({graphql})
  await executeConfig(config, undefined, app)
  const options = {typeDefs: BASE_SDL + typeDefs, graphql, resolvers: {}}
  app.use(handler(options as never, app))
  await executeConfig(config, {pluginsStrategy: 'last'}, app)
  return app
}

interface RequestOptions {
  variables?: Record<string, unknown>
  headers?: Record<string, string>
}

/** Sends one GraphQL operation to the app. */
export async function post(
  app: Pylon<any>,
  query: string,
  {variables, headers}: RequestOptions = {}
): Promise<Response> {
  return app.request('/graphql', {
    method: 'POST',
    headers: {'content-type': 'application/json', ...headers},
    body: JSON.stringify({query, variables})
  })
}

/** Runs a subscription to its end and returns the result of every event. */
export async function subscribe(
  app: Pylon<any>,
  query: string,
  {variables, headers}: RequestOptions = {}
): Promise<any[]> {
  const res = await post(app, query, {
    variables,
    headers: {accept: 'text/event-stream', ...headers}
  })
  const events = (await res.text()).matchAll(/^data: (.+)$/gm)
  return [...events].map(([, data]) => JSON.parse(data))
}
