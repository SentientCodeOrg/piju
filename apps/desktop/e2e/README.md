# Desktop process recovery tests

Run `npm --prefix apps/desktop run test:e2e`. A suffix such as
`-- offline-restart` selects a scenario file. Requires the repository's Node
runtime with `node:sqlite`/`registerHooks` and installed workspace dependencies.

Each fixture binds a disposable HTTP server on loopback, allocates a temporary
profile directory, and forks a child running the actual desktop actions,
handoff/session parser, sync coordinator, updater controller and core store.
`kill()` sends and verifies SIGKILL; `restart()` opens the same SQLite file in a
new process. RPC and startup deadlines fail stalled runs. Cleanup terminates
children, closes HTTP connections and removes only the fixture's own directory.

The API starts from the committed Laravel wire fixture, validates bearer and
tenant headers, checks PKCE and single-use handoff exchange, and models
idempotent command replay. Scenario controls represent membership/credential
revocation, 409 command results, lost responses and interrupted downloads.
Unexpected methods fail instead of silently accepting unsupported commands.

`fixtures/schema-v1-v11.json` freezes the eleven SQL migrations from core at
`55c13fa2`; `fixtures/schema-v12.json` adds the twelfth and
`fixtures/schema-v13.json` the thirteenth. Tests build each historical schema
independently of current `migrate()`, insert a queued write, then launch and
kill/reopen the client. Keep these fixtures immutable; append a new migration
fixture and explicit scenario when the supported version advances.

`fixtures/schema-v17.json` is `create table if not exists`, so the v17 case
opens a profile that already holds `marks` and proves the branch is a no-op
over it rather than a throw — the second side the guarded V16 case also needs.

V13 is the first migration that only ALTERS: it adds `spaces.is_personal_mine`
and `links.is_listed`, so `snapshot`'s table list cannot see it — and
`schemaVersion` is stamped whether or not the branch ran, so it cannot either.
`snapshot` therefore reports `columns` as well, and the release scenario names
the two V13 adds; deleting the `from < 13` branch in `core/store/schema.ts`
turns every case below v13 red. A later version that adds columns rather than
tables needs its own assertion in the same place.

This is **process integration**, not packaged Tauri end-to-end evidence. Node
SQLite supplies the same database engine through core's driver seam; it does
not exercise Rust IPC or the WebView. The fixture vault is memory-only and
re-imports a synthetic pairing token on restart. The update port uses an
unsigned test archive and a version marker: it exercises controller recovery
and the sync lease, not cryptographic verification, native replacement, or OS
relaunch. Rust/desktop tests cover their own adapters separately.

Signed Tauri builds, OS credential persistence, actual browser/custom-scheme
dispatch, Gatekeeper/Authenticode, signed update rejection/installation and
physical macOS/Windows smoke checks remain release gates in
`docs/desktop-release.md`. Never substitute this suite for those checks.
