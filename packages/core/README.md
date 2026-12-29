# `@piju/core`

The headless half of PiJu. The wire, the store and the queue, the view-models,
dates, ranks and prose — everything both clients need and neither renderer
owns.

Two consumers: this repository's web frontend, and `piju-mobile`, the Expo /
React Native client. It was written for the phone first
([the mobile client](../../dev-docs/2026-09-04-pijuapp-mobile-client.md),
phases 1–6) and lifted out here by Phase 1 of
[the React frontend plan](../../dev-docs/2026-09-05-pijuapp-react-frontend.md).

```
                 ┌──────────────┐        ┌──────────────┐
                 │ web (React)  │        │ piju-mobile  │
                 │ React DOM    │        │ React Native │
                 └──────┬───────┘        └───────┬──────┘
                        └───────┬────────────────┘
                        ┌───────┴────────┐
                        │   @piju/core   │
                        │ wire · store   │
                        │ view · when    │
                        │ prose · sync   │
                        │ actions·capture│
                        └───────┬────────┘
                                │  /api/v1
                          PiJu (Laravel)
```

## The layers

| | Lines | What |
|---|---|---|
| `wire/` | 2,631 | The protocol: requests, answers, ranks, batches, idempotency, the transport |
| `store/` | 3,442 | SQLite — the store, the queue, the drain, the schema |
| `view/` | 1,986 | The view-models: boards, cards, drawer, home, mine, notes, search, sync |
| `prose/` | 1,066 | The parser for what a person typed |
| `when/` | 693 | clock, day, format, pick, shift |
| `capture/` | 414 | Reading a task out of a sentence |
| `actions/` | 397 | Writes, as commands |
| `sync/` | 240 | The loop |

## The rules

> ⚠️ **NOTHING HERE IMPORTS A RENDERER OR A PLATFORM.** No React, no React
> Native, no `expo-*`, no DOM. That is not a style preference — it is the only
> reason the whole suite runs on plain Node with no device, no server and no
> network, and it is what makes the package shareable at all. A file here that
> needs a platform takes a **port** and the platform passes an implementation:
> `Driver` for SQLite, `Fetch` for the network, `RandomBytes` for entropy,
> `Sha256`, `SecureStore`.

> ⚠️ **A DRIVER IS IMPORTED BY PATH, NEVER THROUGH A BARREL.** `store/node.ts`
> imports `node:sqlite` and `store/expo.ts` describes `expo-sqlite`. Neither is
> re-exported from `store/index.ts`, because a barrel that did would put a
> `node:` specifier in front of Metro on every phone build, for a driver the
> phone never uses. `store/index.ts` says so at the top.

> ⚠️ **NO PARAMETER PROPERTIES, ANYWHERE.** `store/__tests__/crash.test.ts`
> spawns a real `node` on this source under its own type stripping, kills it
> mid-drain, and reopens the database to prove the queue survived. Type
> stripping erases types and refuses anything that emits code — a parameter
> property, an enum, a namespace. `tsconfig.json` sets `erasableSyntaxOnly` so
> that is a compile error here rather than a failure in a child process nobody
> is watching.

> ⚠️ **THE SERVER DEFINES THE WIRE, AND ITS TESTS LIVE ONE DIRECTORY UP.**
> `tests/Feature/ApiContractTest.php` pins the key names this package is
> written against and `tests/Feature/CaptureWireFixturesTest.php` records what
> the endpoints actually answer, into `wire/fixtures/`. That is why the package
> is in *this* repository and not a third one: a contract and the test that
> pins it do not get to live in two checkouts that can disagree.

## Running it

```bash
npm --prefix packages/core test
npm --prefix packages/core run typecheck
```

The store's tests run against `store/node.ts` — `node:sqlite`, which ships with
Node and needs no build. The phone runs against `store/expo.ts`.

## How each consumer gets it

Web and `apps/mobile` consume `@piju/core` as an npm workspace. Run `npm ci`
at the repository root; the root lockfile is authoritative. No package build
step is needed: Vite, Metro and TypeScript read source directly. Expo detects
the workspace layout without a sibling checkout or custom watchFolders.

Keep drivers imported by explicit paths. Changes are live in both clients;
run `npm run test:core` and `npm run test:mobile` after a core change.
