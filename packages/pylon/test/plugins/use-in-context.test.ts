/**
 * `@inContext` is declared on QUERY | MUTATION | SUBSCRIPTION, so a subscription has to honour it
 * too, although Yoga runs one through other hooks than a query. (Queries are covered by the root
 * `e2e/` workspace: in-context-serve.e2e.test.ts.)
 */
import {describe, expect, it} from 'vitest'
import {getLocale} from '@/core'
import {bootGraphql, subscribe} from '../app/_graphql-app'

const app = await bootGraphql(
  'type Query { hello: String } type Subscription { locale: String }',
  {
    Query: {hello: (): string => 'world'},
    Subscription: {
      locale: (): AsyncIterable<string> => {
        const locale = getLocale() ?? '(none)'
        return (async function* () {
          yield locale
        })()
      }
    }
  }
)

describe('@inContext on a subscription', () => {
  it('reads an inline literal', async () => {
    const query = 'subscription @inContext(locale: "de") { locale }'
    expect(await subscribe(app, query)).toEqual([{data: {locale: 'de'}}])
  })

  it('reads a variable', async () => {
    const query = 'subscription ($l: String) @inContext(locale: $l) { locale }'
    const results = await subscribe(app, query, {variables: {l: 'de'}})
    expect(results).toEqual([{data: {locale: 'de'}}])
  })

  it('leaves the locale unset when the operation states none', async () => {
    const results = await subscribe(app, 'subscription { locale }')
    expect(results).toEqual([{data: {locale: '(none)'}}])
  })
})
