/**
 * `pylon mcp` end-to-end: a client starts the built CLI (`dist/cli/index.js`) as a stdio server
 * and asks it about an app. The server answers by spawning the CLI once more, so this needs the
 * shipped layout, where the two are separate files.
 */
import path from 'node:path'
import {fileURLToPath} from 'node:url'
import {Client} from '@modelcontextprotocol/sdk/client/index.js'
import {StdioClientTransport} from '@modelcontextprotocol/sdk/client/stdio.js'
import {afterAll, beforeAll, describe, expect, it} from 'vitest'

const dir = path.dirname(fileURLToPath(import.meta.url))
const repoRoot = path.resolve(dir, '../../../..')
const cli = path.join(repoRoot, 'packages/pylon/dist/cli/index.js')
const app = path.join(repoRoot, 'e2e/fixtures/mcp-demo-app')

const client = new Client({name: 'mcp-test', version: '0.0.0'})

/** Call `name` on the server; return the JSON in its one text block. */
async function call(
  name: string,
  args: Record<string, unknown> = {}
): Promise<any> {
  const {content} = (await client.callTool({name, arguments: args})) as {
    content: Array<{text: string}>
  }
  return JSON.parse(content[0].text)
}

beforeAll(async () => {
  await client.connect(
    new StdioClientTransport({
      command: process.execPath,
      args: [cli, 'mcp', '--cwd', app]
    })
  )
})
afterAll(() => client.close())

describe('pylon mcp', () => {
  it('describe_app returns the app model', async () => {
    const model = await call('describe_app')
    expect(Object.keys(model.schema.entities)).toEqual([
      'Author',
      'Comment',
      'Post'
    ])
  })

  it('get_entity and get_operation return their part of it', async () => {
    expect((await call('get_entity', {name: 'Post'})).entity.table).toBe('post')
    expect(await call('get_operation', {name: 'posts'})).toMatchObject({
      root: 'Query'
    })
  })

  it('verify returns the verdict and its checks', async () => {
    const {verdict, checks} = await call('verify')
    expect(verdict).toBe('pass')
    expect(checks.map((c: {name: string}) => c.name)).toEqual([
      'build',
      'typecheck',
      'migrations'
    ])
  })
})
