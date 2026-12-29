<?php

namespace Tests;

use Illuminate\Database\QueryException;
use Illuminate\Support\Facades\DB;

/**
 * Helper for tests that assert the database REFUSED something.
 *
 * ⚠️ POSTGRES ABORTS THE WHOLE TRANSACTION ON A FAILED STATEMENT, and
 * `RefreshDatabase` puts each test in one. So a bare try/catch around an
 * expected refusal leaves the transaction poisoned, and every later query in
 * the test dies with:
 *
 *     SQLSTATE[25P02]: current transaction is aborted,
 *                      commands ignored until end of transaction block
 *
 * MySQL does not behave this way, so this surprises anything ported from it.
 * Wrapping the expected failure in a nested transaction — which Laravel emits
 * as a SAVEPOINT — confines the abort and leaves the outer transaction usable.
 */
trait RefusesUnderRls
{
    /** Postgres: insufficient_privilege, which is what an RLS refusal raises. */
    public const RLS_REFUSED = '42501';

    /** Postgres: unique_violation. NOT 23000, which is only the class. */
    public const UNIQUE_VIOLATION = '23505';

    /**
     * Run $work expecting the database to refuse it, and return the SQLSTATE.
     *
     * @param callable():mixed $work
     */
    protected function assertDatabaseRefuses(callable $work, ?string $sqlstate = null): string
    {
        DB::beginTransaction();                       // → SAVEPOINT

        try {
            $work();
            DB::rollBack();
            $this->fail('Expected the database to refuse this, but it succeeded.');
        } catch (QueryException $e) {
            DB::rollBack();                           // → ROLLBACK TO SAVEPOINT

            if ($sqlstate !== null) {
                $this->assertSame($sqlstate, $e->getCode(), 'unexpected SQLSTATE');
            }

            return (string) $e->getCode();
        }
    }
}
