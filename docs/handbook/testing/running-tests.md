# Running the suite

```bash
php artisan test --parallel
```

> **The suite runs on PostgreSQL. There is no SQLite fallback** — `CREATE POLICY`
> is a syntax error there, so the migrations die and every test errors.
> `phpunit.xml` pins `pgsql` / `piju_test`. CI needs a Postgres service.

> **AND IT RUNS ON `piju-db-test`, PORT 5434 — NOT THE DEVELOPMENT CLUSTER.**
> `docker compose up -d` starts both. The test cluster keeps its data on a
> tmpfs with `fsync=off`, which is safe for a database whose entire contents
> `migrate:fresh` rebuilds on the first test of every process, and is worth
> having: `TRUNCATE` is this suite's dominant statement and it is fsync-bound.
> Measured on the same 121 tests, moving off the development cluster took 42s
> to 25s — and it keeps a test run from evicting the buffers of the database
> you are developing against.

> **A DATABASE PER WORKER AND PER RUN, WITHOUT ASKING.** Two runs sharing one
> database do not contend, they DEADLOCK — `40P01` on the `TRUNCATE` and `23505`
> on fixtures that had just been cleared, which reads as a wall of unrelated
> regressions in whatever you last touched. `tests/bootstrap.php` gives each
> parallel worker `piju_test_{TEST_TOKEN}` and **copies** it from a template.
> For a SECOND run alongside one already going — another person, another agent,
> a scoped run while a full one is in flight — name it:
> ```bash
> PIJU_TEST_SUFFIX=<you> php vendor/bin/phpunit tests/Tasks/BoardSortTest.php
> ```
> Five concurrent runs on one machine is what proved a rule you have to remember
> is a rule that gets forgotten.

> **AND THE SCHEMA IS COPIED, NEVER MIGRATED PER WORKER.** `Tests\TestCase` used
> to run `migrate:fresh` on the first test of EVERY process — measured on this
> schema, **14.7 seconds**, so a twelve-worker run replayed twenty-seven
> migrations twelve times. `tests/bootstrap.php` migrates once into
> `piju_test_tpl` and then `CREATE DATABASE .. TEMPLATE`s it: **350ms**, and
> identical by construction, because the copy *is* the template's files.
>
> The template is rebuilt when — and only when — anything under
> `database/migrations/` changes; its fingerprint is a hash of every one of
> those files, kept as the database's own COMMENT. A comment rather than a
> table, because a table would be copied into every worker database and
> `SchemaGuardTest` would rightly ask what a relation with no `tenant_id` is
> doing there.
>
> ⚠️ **IT IS BEST-EFFORT, AND THE FALLBACK IS THE OLD PATH.** No root
> credentials, a template that will not build, a worker database somebody is
> still connected to — each of them leaves `PIJU_TEST_SCHEMA_READY` unset and
> `migrate:fresh` runs as it always did. Slower, never wrong.

> ⚠️ **NOTHING DROPS THESE DATABASES, AND WHEN THE TMPFS FILLS POSTGRES STOPS
> ANSWERING AT ALL.** Every suffix you invent leaves ~22 MB behind on a 3.9 GB
> tmpfs; full, it refuses every connection with `could not write init file: No
> space left on device`, which arrives as a wall of unrelated test failures on a
> cluster that looks healthy. 181 of them had accumulated by the time this was
> written.
> ```bash
> php artisan piju:test-db prune
> ```
> Lists first, skips any database with a live connection (that is somebody's run
> in flight — `--force` includes them), keeps the schema template unless you say
> `--all`, and takes each dropped database's storage tree with it (below).
> Recovering a cluster that is already full means restarting the container,
> which is safe here and nowhere else: the compose file's whole point is that
> nothing on it survives.

> **AND A STORAGE TREE WITH IT, KEYED OFF THAT SAME NAME.** A database of its
> own is not a `storage/` of its own, and this suite writes real files:
> `Storage::fake()` CLEANS its root before handing it over, `ProfileAvatarTest`
> and `SpaceFaceTest` empty their own directory in `setUp()` because the
> truncation between tests reaches the database and nothing else, and
> `SystemLogTest` writes `logs/systemlogtest.log` under a fixed name. Two runs on
> one checkout therefore delete each other's files, and the failure lands in the
> run that did NOT do it — `Unable to find a file or directory at path
> [tasks/1/receipt.pdf]`, a 404 for an avatar stored a line earlier. Measured
> 2026-09-03: eight file-backed test files, started in concurrent pairs three
> times over, produced **32 non-passing tests that all pass when the file runs
> alone**, and never the same ones twice. `tests/bootstrap.php` moves the whole
> tree to `storage/test-runs/{database}` — **`LARAVEL_STORAGE_PATH`, not
> `filesystems.disks.*`**, because `Storage::fake()` roots itself inside the
> framework and `SystemLogTest` reads `storage_path('logs/..')` directly, so
> neither is reachable from that config. The tree is named after the worker's
> database on purpose: the files are isolated exactly as well as the schema is
> and never better, so **naming the second run separates both at once** — and
> so does `piju:test-db prune`, which removes the tree of every database it
> drops. A tree whose database is already gone is swept too, but only once it is
> half an hour old: `tests/bootstrap.php` creates the tree BEFORE the database
> and may spend 14.7 seconds building the schema template in between, so for
> those seconds a run that has only just started is indistinguishable from
> litter.

> ⚠️ **AND A SEPARATE DATABASE IS NOT A SEPARATE CONNECTION BUDGET.** The
> cluster's `max_connections` is 200 for every run on it at once. `DB::purge()`
> between tests drops the manager's reference, but the Connection it dropped is
> reachable from a reference cycle, so the server-side backend lives until PHP's
> cycle collector next runs — a sawtooth that took a single ten-worker run to a
> peak of **141** backends before `Tests\TestCase::resetConnections()` collected
> them itself. Over that ceiling the suite fails as
> `SQLSTATE[08006] .. FATAL: sorry, too many clients already`, spread across
> whatever was running: 49 of one run's 59 failures, every one a page 500ing in
> a test about something else. **A wall of page failures in unrelated tests is
> the pool, not your branch** — check
> `select count(*) from pg_stat_activity` before believing it.

Frontend suites:

```bash
npm run test:web           # vitest over resources/js, under jsdom
npm run test:core          # 511 tests, ~800ms
npm run typecheck:core
```
