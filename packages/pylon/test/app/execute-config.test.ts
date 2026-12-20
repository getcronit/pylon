/**
 * Boot hands the app's config to `executeConfig` twice ('first' plugins, then 'last'). Config and
 * plugins belong to the app: boot reads them, but writes nothing back.
 */
import {afterEach, describe, expect, it, vi} from 'vitest'
import type {Plugin} from '@/core'
import type {LogRecord} from '@/core/logger'
import {BASE_SDL, bootGraphql, post} from './_graphql-app'

const typeDefs = 'type Query { boom: String }'
const graphql = {
  Query: {
    boom: (): string => {
      throw new Error('boom')
    }
  }
}

afterEach(() => vi.unstubAllEnvs())

describe('executeConfig and the app config', () => {
  it('leaves the config and its plugins as they are', async () => {
    const setup = vi.fn()
    const plugin = Object.freeze({name: 'mine', setup}) as Plugin
    const config = Object.freeze({plugins: [plugin]})

    const app = await bootGraphql(typeDefs, graphql, config)

    expect(setup).toHaveBeenCalledTimes(1)
    expect(config.plugins).toEqual([plugin])
    const names = app.config!.plugins!.map(p => p.name)
    expect(names.filter(n => n === 'mine')).toHaveLength(1)
    expect(names.filter(n => n === 'in-context')).toHaveLength(1)
  })

  it('runs the built-in plugins once after a dev reload', async () => {
    vi.stubEnv('NODE_ENV', 'development')
    const records: LogRecord[] = []
    const logger = {sink: (r: LogRecord) => records.push(r)}
    const app = await bootGraphql(typeDefs, graphql, {logger})
    const swapSchema = (globalThis as any).__PYLON_DEV_SWAP_SCHEMA__

    swapSchema(BASE_SDL + typeDefs, graphql, {})
    await post(app, '{ boom }')

    expect(records.filter(r => r.msg === 'graphql error')).toHaveLength(1)
  })
})
