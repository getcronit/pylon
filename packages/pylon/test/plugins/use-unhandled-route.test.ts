/**
 * The default 404 landing page, as served by an app booted with the default config. The code
 * it shows is run here too, since it is what people paste to get rid of the page.
 */
import {promises as fs} from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {afterAll, beforeAll, describe, expect, it} from 'vitest'
import {Pylon} from '@/app'
import {executeConfig} from '@/app/pylon-handler'

let dir: string

beforeAll(async () => {
  dir = await fs.mkdtemp(path.join(os.tmpdir(), 'pylon-landing-page-'))
})
afterAll(() => fs.rm(dir, {recursive: true, force: true}))

/** Boot `app` with `config`, request `route` and return the body. */
async function get(route: string, config = {}, app = new Pylon()) {
  await executeConfig(config, undefined, app)
  return (await app.request(route)).text()
}

/** Save the page's nth code example as `file` and return its default export. */
async function runExample(n: number, file: string) {
  const examples = (await get('/nope')).matchAll(
    /<pre>\s*<code>(.*?)<\/code>/gs
  )
  await fs.writeFile(path.join(dir, file), [...examples][n][1])
  return (await import(path.join(dir, file))).default
}

describe('404 landing page', () => {
  it('closes the docs link', async () => {
    expect(await get('/nope')).toMatch(/Read the Docs<\/a\s*>/)
  })

  it('is gone with the config it shows in pylon.config.ts', async () => {
    expect(await get('/nope')).toContain('<code>pylon.config.ts</code>')
    const config = await runExample(0, 'pylon.config.ts')
    expect(await get('/nope', config)).toBe('404 Not Found')
  })

  it('makes way for the route it shows', async () => {
    const app = await runExample(1, 'index.ts')
    expect(await get('/', {}, app)).toBe('Hello, world!')
  })
})
