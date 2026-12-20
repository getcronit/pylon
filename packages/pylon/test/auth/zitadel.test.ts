import {generateKeyPairSync} from 'node:crypto'
import {afterEach, describe, expect, it, vi} from 'vitest'
import {getPrincipal} from '@/auth/index'
import {useIdentity} from '@/auth/plugin'
import {zitadelAuth, zitadelLogin, zitadelPrincipal} from '@/auth/zitadel'
import {executeConfig, Pylon} from '@/core'

describe('zitadelPrincipal (claims → Principal mapping)', () => {
  it('maps sub→id, roles, and claims→attributes by default', () => {
    const p = zitadelPrincipal('u_1', ['admin'], {sub: 'u_1', email: 'a@b.c'} as any, {
      issuer: 'x'
    })
    expect(p).toMatchObject({id: 'u_1', roles: ['admin'], permissions: []})
    expect((p.attributes as any).email).toBe('a@b.c')
  })

  it('honors id/tenant/permissions mappers', () => {
    const p = zitadelPrincipal(
      '42',
      [],
      {sub: '42', org_id: 'acme', perms: ['invoice:write']} as any,
      {
        issuer: 'x',
        id: u => Number(u.sub),
        tenant: u => u['org_id'] as string,
        permissions: u => (u['perms'] as string[]) ?? []
      }
    )
    expect(p).toMatchObject({id: 42, tenant: 'acme', permissions: ['invoice:write']})
  })
})

describe('zitadelAuth IdentityProvider', () => {
  it('returns undefined for an unauthenticated request (no token, no network)', async () => {
    const provider = zitadelAuth({issuer: 'https://example.zitadel.cloud'})
    const c = {
      req: {header: () => undefined, query: () => undefined, raw: {headers: new Headers()}}
    } as any
    await expect(provider(c)).resolves.toBeUndefined()
  })
})

describe('with an issuer', () => {
  const {privateKey} = generateKeyPairSync('rsa', {
    modulusLength: 2048,
    publicKeyEncoding: {type: 'pkcs1', format: 'pem'},
    privateKeyEncoding: {type: 'pkcs1', format: 'pem'}
  })
  const DISCOVERY = '/.well-known/openid-configuration'

  /** Answers `fetch` in place of the issuer, by path. A test may replace the answers. */
  const stubIssuer = (issuer: string) => {
    const answers: Record<string, () => Response> = {
      [DISCOVERY]: () =>
        Response.json({
          issuer,
          token_endpoint: `${issuer}/token`,
          introspection_endpoint: `${issuer}/introspect`,
          userinfo_endpoint: `${issuer}/userinfo`
        }),
      '/introspect': () => Response.json({active: true, sub: 'u_1'}),
      '/userinfo': () => Response.json({sub: 'u_1', email: 'a@b.c'})
    }
    const fetch = vi.fn(async (url: string) => answers[new URL(url).pathname]())
    vi.stubGlobal('fetch', fetch)
    const key = {keyId: 'k_1', key: privateKey, clientId: 'c_1'}
    vi.stubEnv('AUTH_KEY', JSON.stringify(key))
    return {answers, fetch}
  }

  const boot = async (issuer: string) => {
    const app = new Pylon()
    const plugins = [useIdentity(zitadelAuth({issuer})), zitadelLogin({issuer})]
    await executeConfig({logger: {level: 'fatal'}, plugins}, undefined, app)
    app.get('/me', c => c.json(getPrincipal() ?? null))
    return app
  }

  const headers = {authorization: 'Bearer some-token'}

  afterEach(() => {
    vi.unstubAllGlobals()
    vi.unstubAllEnvs()
  })

  it('starts an issuer again after a failed start, and only then', async () => {
    const issuer = 'https://down.zitadel.test'
    const {answers, fetch} = stubIssuer(issuer)
    const discovery = answers[DISCOVERY]
    const app = await boot(issuer)

    answers[DISCOVERY] = () => new Response(null, {status: 503})
    expect((await app.request('/me', {headers})).status).toBe(500)

    answers[DISCOVERY] = discovery
    const res = await app.request('/me', {headers})
    expect(res.status).toBe(200)
    expect(await res.json()).toMatchObject({id: 'u_1'})

    await app.request('/me', {headers})
    const starts = fetch.mock.calls.filter(([url]) => url.endsWith(DISCOVERY))
    expect(starts).toHaveLength(2)
  })

  it('reads the roles from the claim Zitadel sends them in', async () => {
    const issuer = 'https://roles.zitadel.test'
    const {answers} = stubIssuer(issuer)
    answers['/introspect'] = () =>
      Response.json({
        active: true,
        sub: 'u_1',
        'urn:zitadel:iam:org:project:roles': {
          admin: {'2801': 'acme.zitadel.test'},
          editor: {'2801': 'acme.zitadel.test'}
        }
      })
    const app = await boot(issuer)

    const res = await app.request('/me', {headers})

    expect(await res.json()).toMatchObject({roles: ['admin', 'editor']})
  })
})
