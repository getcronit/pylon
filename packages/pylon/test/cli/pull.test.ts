/**
 * `pylon pull`: the TypeScript generated for a remote schema. The introspection
 * request is answered in-process, so no remote is needed.
 */
import {mkdtemp, readFile, rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import path from 'node:path'
import {buildSchema, introspectionFromSchema} from 'graphql'
import {afterEach, describe, expect, it, vi} from 'vitest'
import {generatePylonTypes} from '@/cli/pull'

afterEach(() => vi.unstubAllGlobals())

/** The module `pylon pull` writes for a remote that serves `sdl`. */
const pull = async (sdl: string): Promise<string> => {
  const data = introspectionFromSchema(buildSchema(sdl))
  vi.stubGlobal('fetch', async () => Response.json({data}))

  const dir = await mkdtemp(path.join(tmpdir(), 'pylon-pull-'))
  try {
    await generatePylonTypes('http://remote/graphql', `${dir}/remote.ts`)
    return await readFile(`${dir}/remote.ts`, 'utf8')
  } finally {
    await rm(dir, {recursive: true, force: true})
  }
}

describe('pylon pull list types', () => {
  it('keeps the nullability of the elements apart from that of the list', async () => {
    const out = await pull(/* GraphQL */ `
      type User {
        id: ID!
      }
      type Query {
        a: [User]!
        b: [User]
        c: [User!]
        d: [User!]!
        e: [[User]!]!
      }
    `)

    expect(out).toContain('  a: Array<User | null>;')
    expect(out).toContain('  b?: Array<User | null>;')
    expect(out).toContain('  c?: Array<User>;')
    expect(out).toContain('  d: Array<User>;')
    expect(out).toContain('  e: Array<Array<User | null>>;')

    // The registry types what `delegate` resolves to, so it has to agree.
    const returns = [...out.matchAll(/^ {6}return: (.*);$/gm)].map(m => m[1])
    expect(returns).toEqual([
      'Array<User | null>',
      'Array<User | null> | null',
      'Array<User> | null',
      'Array<User>',
      'Array<Array<User | null>>'
    ])
  })

  it('does so for arguments and input fields too', async () => {
    const out = await pull(/* GraphQL */ `
      input Filter {
        tags: [String]
        names: [String!]!
      }
      type Query {
        count(ids: [ID]!, filter: Filter): Int!
      }
    `)

    expect(out).toContain('  tags?: Array<String | null>;')
    expect(out).toContain('  names: Array<String>;')
    expect(out).toContain('count(ids: Array<ID | null>, filter?: Filter): Int;')
    expect(out).toContain('args: { ids: Array<ID | null>; filter?: Filter };')
  })
})
