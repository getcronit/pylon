/**
 * A subscription resolver returns a STREAM: the `pubSub.subscribe()` repeater or an
 * async generator, which GraphQL then iterates. `wrapResolver` projects every object a
 * resolver returns onto the selected fields, so it has to hand the stream itself
 * through untouched. Only the values it yields are data.
 */
import {describe, expect, it} from 'vitest'
import {buildSchema, parse, subscribe} from 'graphql'
import {experimentalCreatePubSub} from '@/core'
import {resolversToGraphQLResolvers} from '@/core/define-pylon'

type Message = {id: string; text: string; author?: {name: string}}

/** Subscribe to `messageAdded` with Pylon's resolvers wired onto a plain schema. */
const open = async (
  messageAdded: () => AsyncIterable<Message>,
  source: string
) => {
  const schema = buildSchema(/* GraphQL */ `
    type Author {
      name: String!
    }
    type Message {
      id: ID!
      text: String!
      author: Author
    }
    type Query {
      ping: String!
    }
    type Subscription {
      messageAdded: Message!
    }
  `)

  const gql = resolversToGraphQLResolvers({
    Query: {ping: () => 'ok'},
    Subscription: {messageAdded}
  })
  Object.assign(
    schema.getSubscriptionType()!.getFields().messageAdded,
    gql.Subscription!.messageAdded
  )

  const stream = await subscribe({schema, document: parse(source)})
  // A refused subscription is a plain result carrying the errors, not a stream.
  if (!(Symbol.asyncIterator in stream)) throw stream.errors![0]
  return stream
}

describe('object-typed subscriptions', () => {
  it('streams what is published on a pubSub channel', async () => {
    const pubSub = experimentalCreatePubSub<{
      messageAdded: [payload: Message]
    }>()
    const stream = await open(
      () => pubSub.subscribe('messageAdded'),
      `subscription { messageAdded { id text } }`
    )

    const first = stream.next()
    pubSub.publish('messageAdded', {id: '1', text: 'hi'})
    expect((await first).value).toEqual({
      data: {messageAdded: {id: '1', text: 'hi'}}
    })

    const second = stream.next()
    pubSub.publish('messageAdded', {id: '2', text: 'there'})
    expect((await second).value).toEqual({
      data: {messageAdded: {id: '2', text: 'there'}}
    })

    await stream.return()
  })

  it('applies the selection to each value an async generator yields', async () => {
    const stream = await open(async function* () {
      yield {id: '1', text: 'hi', author: {name: 'Ada'}}
      yield {id: '2', text: 'there'}
    }, `subscription { messageAdded { body: text author { name } } }`)

    const seen: unknown[] = []
    for await (const result of stream) seen.push(result)

    expect(seen).toEqual([
      {data: {messageAdded: {body: 'hi', author: {name: 'Ada'}}}},
      {data: {messageAdded: {body: 'there', author: null}}}
    ])
  })
})
