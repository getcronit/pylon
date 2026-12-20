---
'@getcronit/pylon': patch
---

Bug fixes in the schema builder, the runtime and the CLI.

**Schema builder**

- An input field is described by its own doc comment, not by the one of its type.
- Descriptions are written as valid block strings, also with `"""` or several lines.
- Functions stay out of input types.
- Only a labeled rest tuple is spread into arguments. Any other tuple is one list argument.
- Numeric literal unions and numeric enums are `Number`, mixed literal unions are `JSON`.
- A union member without a field of its own resolves when no other member matches.
- `async function*` and `AsyncIterable` resolvers are subscription streams.
- A `userErrors` of the result no longer breaks the payload of `mutation()`.

**Runtime**

- Async iterables pass through `wrapResolver` untouched.
- `@inContext`, `getContext()` and `getLogger()` work while a subscription is read.
- A `Response` returned by a plugin middleware is the answer, wherever it stands in the chain.
- Boot leaves the app's config and plugins untouched, so built-in plugins run once.
- A plugin is ordered after every plugin of the name it depends on.
- Responses are no longer gzipped twice on Cloudflare Workers.
- `useDatabase({nodeId: 'lease'})` and `useQueues()` end the process on the first shutdown signal.
- The discriminator of a type is remembered per interface or union.
- A bad `Number` variable is answered as a client error.

**Logging**

- Errors of subscriptions are logged.
- Expected refusals (a 4xx `statusCode`) are logged at debug.
- Yoga's own log goes through the runtime logger.

**Gateway, auth and Sentry**

- A `Date` argument reaches the remote as ISO-8601 text.
- A Zitadel issuer starts again after a failed start.
- Zitadel roles are read from the claim that carries them, so `roles` is no longer empty.
- A failed send to Sentry no longer ends the process.
- `eventIdKey` names the extension that carries the event id.

**CLI and build**

- `pylon mcp` runs the CLI entry.
- `pylon pull` keeps the nullability of list elements.
- The generated server entry starts on Cloudflare Workers and keeps a quiet subscription open on Bun.
- The landing page closes its docs link and shows instructions for v3.
