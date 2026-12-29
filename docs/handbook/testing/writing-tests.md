# Writing tests

> **`RefreshDatabase` is deliberately not used.** It transacts only the default
> connection, so provisioning writes leak into the next test; and separate
> transactions against one database cannot see each other's uncommitted rows.
> `Tests\TestCase` truncates instead.

> **AND IT TRUNCATES WHAT THE LAST TEST WROTE, NOT EVERY TABLE.** `TRUNCATE`
> costs by the table rather than by the row — measured on this schema, 5 tables
> 67ms, 15 tables 87ms, **78 tables 816ms** — and a whole 16-test file was found
> to write 18 of the 78. So `Tests\TestCase` watches the statements a test
> issues (`beforeExecuting` for the ATTEMPT, which is what puts a sequence back
> after an RLS refusal; a `QueryExecuted` listener as well, because it survives a
> test that calls `DB::purge()`) and empties only those tables next time.
> Anything it cannot read as a write against a named table — DDL, a CTE — makes
> the next reset a full sweep, and so does every class boundary.
>
> ⚠️ **A WRITE THAT REACHES POSTGRES WITHOUT PASSING THROUGH A LARAVEL
> CONNECTION ESCAPES IT, AND ONE DOES.** `App\Services\Ai\AiUsage` takes a bare
> PDO and prepares its own INSERT, so `ai_usage` is named in
> `Tests\TestCase::ALWAYS_EMPTY` and truncated whatever the tally says. Before
> assuming a table is safe, grep for `->prepare(` outside the query builder: a
> raw writer that is not on that list leaks between tests in the direction that
> makes one pass for the wrong reason.

> **A test that needs the container but not the schema extends
> `Tests\UnitTestCase`**, which boots the application and skips the reset and
> the seed entirely — 19 such tests went from 9.9s to 0.9s. Most of `tests/Unit`
> needs no container at all and extends PHPUnit's own `TestCase`; reach for that
> first.

**Postgres aborts the whole transaction on a failed statement (`25P02`).** A test
asserting a refusal cannot query anything afterwards without a savepoint — use
`Tests\RefusesUnderRls::assertDatabaseRefuses()`.

SQLSTATEs worth knowing: **42501** RLS refusal · **23505** unique violation
(*not* 23000, which is only the class).

**Tests render views with `withoutVite()`** (in `tests/TestCase.php`), because
`@vite` throws without a build. That fake makes a missing entry invisible, so
`EveryViteEntryExistsTest` pays for it: it checks each named entry exists, is in
the config's globs, and that every module is reachable from some entry.
