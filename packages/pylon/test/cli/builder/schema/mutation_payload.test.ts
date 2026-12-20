/**
 * The payload type of `mutation()` (full build). The wrapper replaces the `userErrors` of the
 * result, so the schema has to list the ones of the wrapper, whatever the result declares.
 */
import path from 'path'
import {fileURLToPath} from 'url'
import {buildSchema, GraphQLObjectType} from 'graphql'
import {describe, expect, it} from 'vitest'
import {SchemaBuilder} from '@/cli/builder/schema/builder'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const ENTRY = path.resolve(HERE, 'fixtures/mutation-payload/index.ts')

describe('full build: the payload of mutation()', () => {
  it('has the userErrors of the wrapper when the result declares its own', () => {
    const schema = buildSchema(new SchemaBuilder(ENTRY).build().typeDefs)
    const payload = schema.getType('ImportRows') as GraphQLObjectType

    expect(
      Object.values(payload.getFields()).map(f => `${f.name}: ${f.type}`)
    ).toEqual(['rows: Number', 'userErrors: [UserError!]!'])
  })
})
