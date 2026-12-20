// Fixture for mutation_payload.test.ts: the result of a `mutation()` resolver has `userErrors` of
// its own. Driven by the real SchemaBuilder, because the in-memory harness cannot resolve
// `@getcronit/pylon` and the payload type under test is the one `mutation()` declares.
import {mutation, Pylon} from '@getcronit/pylon'

class Import {
  rows!: number
  userErrors!: string[]
}

export default new Pylon({
  graphql: {
    Query: {ok: (): boolean => true},
    Mutation: {
      importRows: mutation(async (csv: string) => new Import())
    }
  }
})
