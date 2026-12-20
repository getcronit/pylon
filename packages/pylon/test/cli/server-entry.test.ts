/**
 * The generated `.pylon/server.mjs`, imported the way a host imports it. The suite runs on
 * Node, so for another host the one thing that differs there is changed in the file first.
 */
import {promises as fs} from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {afterEach, beforeEach, describe, expect, it} from 'vitest'
import {emitServerGlue} from '@/cli/builder/bundler/emit-server-glue'

// Like the compiler, declare every scalar the handler binds.
const typeDefs = `
type Query {
  hello: String!
}
scalar ID
scalar Number
scalar Date
scalar JSON
scalar JSONObject
scalar Void
`

let root: string
let entry: string

beforeEach(async () => {
  root = await fs.realpath(
    await fs.mkdtemp(path.join(os.tmpdir(), 'pylon-server-entry-'))
  )
  entry = path.join(root, '.pylon', 'server.mjs')
  await emitServerGlue({
    typeDefs,
    resolvers: {},
    outputDir: path.dirname(entry),
    appImport: '../app.js',
    configImport: null
  })
  await fs.writeFile(
    path.join(root, 'app.js'),
    `import {Pylon} from '@getcronit/pylon'\n` +
      `const app = new Pylon({graphql: {Query: {hello: () => 'world'}}})\n` +
      `export default app\n`
  )
})
afterEach(async () => {
  delete (globalThis as any).__PYLON_ROOT__
  await fs.rm(root, {recursive: true, force: true})
})

describe('generated server entry', () => {
  it('derives the app root from its own location', async () => {
    await import(entry)
    expect((globalThis as any).__PYLON_ROOT__).toBe(root)
  })

  it('boots where import.meta.url is undefined (Cloudflare Workers)', async () => {
    const source = await fs.readFile(entry, 'utf8')
    await fs.writeFile(entry, source.replaceAll('import.meta.url', 'undefined'))

    const {default: app} = await import(entry)
    const res = await app.request('/graphql?query={__typename}')
    expect(await res.json()).toEqual({data: {__typename: 'Query'}})
  })

  it('makes Bun wait longer than the 12 s between two stream pings', async () => {
    const {default: app} = await import(entry)
    expect(app.idleTimeout).toBeGreaterThan(12)
  })

  it('keeps an idleTimeout the app has set', async () => {
    await fs.appendFile(path.join(root, 'app.js'), 'app.idleTimeout = 120\n')
    const {default: app} = await import(entry)
    expect(app.idleTimeout).toBe(120)
  })
})
