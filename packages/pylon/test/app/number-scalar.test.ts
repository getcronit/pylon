/**
 * The `Number` scalar over HTTP. A variable it refuses is a mistake of the client, so
 * the answer names it, the way the built-in scalars do. Yoga masks everything else
 * that is thrown as a fault of the server.
 */
import {describe, expect, it} from 'vitest'
import {Pylon} from '@/app'
import {executeConfig, handler} from '@/app/pylon-handler'

const typeDefs = /* GraphQL */ `
  scalar ID
  scalar Date
  scalar JSON
  scalar JSONObject
  scalar Number
  scalar Void

  type Query {
    half(n: Number!): Number
  }
`

const post = async (
  variables: object
): Promise<{status: number; body: any}> => {
  const app = new Pylon({graphql: {Query: {half: (n: number) => n / 2}}})
  await executeConfig({logger: false}, undefined, app)
  app.use(handler({typeDefs, graphql: app.graphql, resolvers: {}} as any, app))

  const res = await app.fetch(
    new Request('http://x/graphql', {
      method: 'POST',
      headers: {'content-type': 'application/json'},
      body: JSON.stringify({
        query: 'query ($n: Number!) { half(n: $n) }',
        variables
      })
    })
  )
  return {status: res.status, body: await res.json()}
}

describe('Number scalar variables', () => {
  it('accepts integers and floats', async () => {
    expect(await post({n: 4})).toEqual({status: 200, body: {data: {half: 2}}})
    expect(await post({n: 2.5})).toEqual({
      status: 200,
      body: {data: {half: 1.25}}
    })
  })

  it('tells the client which variable is not a number', async () => {
    const {status, body} = await post({n: 'abc'})

    expect(status).toBe(400)
    expect(body.errors).toHaveLength(1)
    expect(body.errors[0].message).toBe(
      'Variable "$n" got invalid value "abc"; Value is not a number: abc'
    )
    expect(body.errors[0].extensions?.code).not.toBe('INTERNAL_SERVER_ERROR')
  })
})
