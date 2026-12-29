# AGENTS.md — PiJu

Project overview, local setup, and run/test commands live in [README.md](README.md). This file is the list of rules a change is bound by, in one line each; the reasoning, measurements, and traps behind each line live in **[docs/handbook/](docs/handbook/README.md)**, one page per scope.

> **OPEN THE HANDBOOK PAGES YOUR CHANGE TOUCHES AND NO OTHERS.** Every page you
> read is tokens somebody pays for: a copy fix does not need the erasure rules,
> a migration does not need the deploy sequence. The handbook's index maps a
> change — and a symptom — to the two or three pages that answer it. If a rule
> below applies to what you are doing, read its page before you write; if none
> of them do, this file was enough.

## The rules

**Tenancy** — [handbook/tenancy/](docs/handbook/tenancy/rls.md)

- Isolation is PostgreSQL row-level security, never a `where` clause. A new
  table holding tenant data gets `tenant_id` and `App\Support\Tenancy\Rls::protect()`
  (which emits `ENABLE` *and* `FORCE`). Never hand-write policies.
- `app.tenant_ids` is written in exactly one place, `TenantContext::apply()`,
  from `tenant_users` — never from a header, query parameter or body.
- Writes follow the row: a handler resolving a row by id calls
  `TenantContext::actIn()`. A create with no row takes an optional `tenant_id`
  validated by `ChoosesWorkspace` against the membership list.
- Three roles, three connections: `pgsql` serves requests, `pgsql_reporting`
  reads across tenants and writes nothing, `pgsql_provisioning` does signup.
  Signup cannot use the request connection.
- A command reading tenant data extends `App\Console\TenantAwareCommand` and
  lists its tables in `$readsFrom` — with no context every query returns zero
  rows and the run looks clean.
- Erasure goes through `App\Support\Tenancy\TenantSpan::erase()`, which spans
  every workspace still naming the person and proves nothing survives. Never as
  `BYPASSRLS`. A new table naming a person goes in a purge map or
  `KEPT_COLUMNS`; `PurgeMapGuardTest` fails the build otherwise.
- `DELETE` is filtered by RLS: a purge with the wrong context reports `DELETE 0`
  and changes nothing. `TRUNCATE` is not filtered.
- Node never touches Postgres; collab persists through `/api/v1/internal/collab/*`
  ([handbook/collab/server](docs/handbook/collab/server.md)).

**Schema** — [handbook/schema/](docs/handbook/schema/conventions.md)

- `bigint` identity keys, `timestamptz`, `jsonb`. `NOT NULL` on any column an
  `ORDER BY` reads. `client_token` is globally unique, never per tenant.
- Leave `users` and `notifications` to the framework. No Jetstream.
- **Never set `APP_TIMEZONE` to fix a displayed hour** — it is the STORAGE zone.
  Anything needing a person's day asks `App\Contracts\HostClock`.

**Naming** — [handbook/naming/module-prefix.md](docs/handbook/naming/module-prefix.md)

- The prefix is `app`, not `tasks`: `view('app.plan')`, `route('app.plan')`,
  `__('app.save_failed')`, `resources/js/app/`, `routes/app.php`. The `tasks`
  TABLE, `config/tasks.php`, `api/v1/tasks/*`, the CSS classes and the test
  directories deliberately keep the old word — never rename on the prefix alone.
- On screen a tenant is a **workspace**; the schema still says `tenant`.

**Routing** — [handbook/routing/](docs/handbook/routing/hosts.md)

- Two hosts, and the split is off unless `APP_HOST` and `AUTH_HOST` are both
  set. Neither redirect may read a request parameter.
- A space is `/spaces/13-marketing-site`; build the path with `SpacePath::for()`
  or `space_path()`, and match `where('space', SpacePath::PATTERN)`.
- `/p/{token}` renders as its publisher, read-only, unauthenticated —
  `published_spaces` can carry no `tenant_id`.
- On `piju.app` WordPress answers every path its own Traefik label (repo
  `piju-wp`) does not exclude. A new `auth_paths` entry, or a file a sign-in
  page loads, is a 404 there until that label names it; `php artisan
  piju:host-check` asks both hosts from outside. The sign-in host links no
  manifest.
- The shared demo account is refused by route in `RefuseInDemo`; a new web
  route behind `auth` goes in its map or `DemoLockdownTest`'s ALLOWED list, or
  the build fails ([auth/sign-in](docs/handbook/auth/sign-in.md)).

**Frontend** — [handbook/frontend/](docs/handbook/frontend/assets.md)

- Views name Vite **entries**; `public/build` is gitignored, so a deploy builds.
  A page entry's import order is the contract.
- A browser string is written in `lang/{locale}/app.php` under the `js` group
  and read through `PijuT`. A miss returns the key — never add a fallback
  argument.
- The mark is `App\Support\Mark`; `php scripts/build-icons.php` writes every
  SVG, PNG and the `.ico` from it — and stamps `site.webmanifest`'s icon `src`
  with a hash of each file, because an edge cache holds a bare path for hours.
  `IconsMatchTheMarkTest` reads them back. Commit what it writes.
- `resources/js/ui/` is Tier A (portable, no DOM); `resources/js/web/` is Tier B.
  Nothing in `packages/core` may import React, React Native, `expo-*` or the DOM.
  `@piju/ui` wraps real react-native-web, not a DOM stand-in.
- The product is unifying on React Native, staged. A React screen is a Tier A
  view (props and callbacks, no transport); Inertia lives in a web-only
  container that supplies them. See [frontend/react](docs/handbook/frontend/react.md).
- A screen whose sentences cannot change before the server speaks again gets
  them from its controller as props — `__()` and `Formatter`, never the `js`
  group; `/system` is built that way on `resources/js/ui/system/`.
- A popover raises its row AND every enclosing View up to the one whose later
  siblings it must cover, or hoists out of a scroller — every RNW View is its own
  stacking context. See [frontend/popovers](docs/handbook/frontend/popovers.md).
- The chrome around a React screen is `resources/js/web/chrome/`, fed by
  `App\Services\Chrome` through the shared `chrome` prop. A path that becomes
  an Inertia screen is added to `Chrome::REACT` in the same commit, or the
  rail full-loads it.

**The system section** — [handbook/system/](docs/handbook/system/superadmin.md)

- `/system/*` is superadmin-only, gated as a group. Superadmins are granted from
  a shell: `php artisan piju:superadmin grant you@example.com`.
- A superadmin verb that changes something records itself in
  `App\Services\SystemAudit` — never a credential, an exception message or a
  request body.
- Scheduled work records itself through `App\Services\System\ScheduleHealth`;
  `schedule_runs` is unprotected on purpose.

**Working** — [handbook/workflow/](docs/handbook/workflow/committing.md)

- Commit finished work before reporting it done. **Stage by name — never
  `git add -A`, `git add .` or `git add -u`.** Several sessions share this tree.
- A sweep across the tree (a rename, a codemod, a formatter) rebases onto
  production first, then runs the FULL suite. `.githooks/pre-commit` refuses a
  commit that would revert another one; `php artisan piju:tree-doctor` explains.
- A plan split into phases is one piece of work: finish every phase, run the
  full suite once at the end, report once.
- **One test suite at a time on this machine.** Never launch suites (vitest,
  phpunit, cargo test, Playwright) in parallel, from one agent or from
  several: concurrent runs have crashed the host and turn green suites into
  mass timeouts. Run the files your change touches; check `ps` before a full run.
- **Never build into a scratchpad or temp dir.** Cargo uses the one shared
  `apps/desktop/src-tauri/target` (never set `CARGO_TARGET_DIR` elsewhere);
  `xcodebuild` uses Xcode's default DerivedData (no `-derivedDataPath`). Each
  private copy is 5–8 GB and nothing cleans it — they filled the disk.
- Keep changes minimal: reuse before writing, the shortest correct diff, no
  speculative abstractions.
- Deploy with `git push production main` — never `--force`.
- Named parallel test runs (`PIJU_TEST_SUFFIX=<you>`) leave a `piju_test_<you>`
  database and storage tree on a 3.9 GB tmpfs; when it fills, Postgres fails
  with `no space left on device`. Run `php artisan piju:test-db prune` to drop
  leftovers.
