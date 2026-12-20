/**
 * Compression in the base pipeline. workerd encodes a body itself when the response names a
 * `Content-Encoding`, so a body the pipeline had already compressed would be gzipped twice.
 */
import {afterEach, describe, expect, it, vi} from 'vitest'
import {Pylon} from '@/app'

afterEach(() => vi.unstubAllGlobals())

/** The `Content-Encoding` a client that accepts gzip gets for a large text response. */
async function encodingOf(path: string): Promise<string | null> {
  const app = new Pylon()
  app.installBasePipeline()
  app.get('/text', c => c.text('pylon '.repeat(1000)))
  const res = await app.request(path, {headers: {'accept-encoding': 'gzip'}})
  expect(res.status).toBe(200)
  return res.headers.get('content-encoding')
}

describe('response compression', () => {
  it('compresses on Node', async () => {
    expect(await encodingOf('/text')).toBe('gzip')
  })

  it('leaves the encoding to the runtime on workerd', async () => {
    vi.stubGlobal('navigator', {userAgent: 'Cloudflare-Workers'})
    expect(await encodingOf('/text')).toBeNull()
  })
})
