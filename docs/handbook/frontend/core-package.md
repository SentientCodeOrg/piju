# The shared core lives in `packages/core`

The wire, the store and the queue, the view-models, dates, ranks and prose are
**one package consumed by two clients** — this repository's frontend and
`piju-mobile`, the Expo / React Native app in a sibling checkout. 10,833 lines
of TypeScript that import no renderer and no platform.

```bash
npm run test:core          # 511 tests, ~800ms
npm run typecheck:core
```

> **A VIEW-MODEL COMES IN TWO HALVES, AND ONLY ONE OF THEM NEEDS A DATABASE.**
> `home(db, today)` is a SQLite query plus a shaping; `shapeHome(cards, today)`
> is the shaping alone and takes rows from anywhere, which is how the web
> reaches the product's rules with data out of Postgres. Same for `shapeMyTasks`,
> `shapeSearch`, `wearLabels` and `cardsFrom`. Add a view-model and it gets both
> halves; put a rule about what a screen SAYS in the query half and the web
> silently stops sharing it.

> ⚠️ **AND THE CORE COMPUTES THE PHONE'S SUBSET.** Four of the web's eight Home
> cards read tables `TaskSyncFeed` does not send, and assigned-to-me cannot be
> computed at all — the feed sends a user id and the client has no directory
> endpoint. A web screen composes the shared shaping with its own server data;
> it does not replace one with the other. See §16 of the plan.

> **MANDATORY**: nothing in `packages/core` imports React, React Native,
> `expo-*` or the DOM. A file that needs a platform takes a **port** and the
> platform passes an implementation — `Driver` for SQLite, `Fetch` for the
> network, `RandomBytes`, `Sha256`, `SecureStore`. That rule is the only reason
> the suite runs on plain Node with no device, no server and no network, and it
> is what makes the package shareable at all.

> ⚠️ **A DRIVER IS IMPORTED BY PATH AND NEVER RE-EXPORTED FROM A BARREL.**
> `store/node.ts` imports `node:sqlite`; Metro has no shim for a `node:`
> specifier, so a barrel that re-exported it breaks **every phone build** the
> first time anything imports `@piju/core/store`. `store/index.ts` withholds
> both drivers and says which one is the dangerous one.

> ⚠️ **`piju-mobile` DEPENDS ON IT AS `file:../piju/packages/core`, WHICH npm
> INSTALLS AS A SYMLINK.** An edit here is live in the phone with no reinstall,
> including a breaking one — there is no version to bump that would tell
> anybody. Run both suites after changing anything in there: `npm run test:core`
> from here and `npx vitest run` from `piju-mobile`.

> **The package root is the source root — no `src/`, no `exports` map**, so
> `@piju/core/wire/types` resolves by plain `node_modules` lookup in all four
> resolvers that touch it (Metro, `tsc`, Vite, vitest). Do not add an `exports`
> map: serving both `@piju/core/wire` and `@piju/core/wire/types` needs array
> fallbacks, and support for those is exactly where the four disagree.

See [the React frontend plan](../../2026-09-05-pijuapp-react-frontend.md) and
[the mobile client](../../2026-09-04-pijuapp-mobile-client.md).
