/**
 * The default 404 landing page, as served by an app booted with the default config.
 */
import {describe, expect, it} from 'vitest'
import {Pylon} from '@/app'
import {executeConfig} from '@/app/pylon-handler'

/** Boot `app` with `config`, request `route` and return the body. */
async function get(route: string, config = {}, app = new Pylon()) {
  await executeConfig(config, undefined, app)
  return (await app.request(route)).text()
}

describe('404 landing page', () => {
  it('closes the docs link', async () => {
    expect(await get('/nope')).toMatch(/Read the Docs<\/a\s*>/)
  })
})
