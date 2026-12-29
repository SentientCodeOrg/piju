<?php

namespace App\Services\System;

use App\Services\AccountDeletion;
use App\Services\TaskPurgeService;
use App\Support\Tenancy\Reporting;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * What an erasure of one account would take, and what it would leave.
 *
 * ⚠️ IT WAS WRITTEN TWICE AND IS NOW WRITTEN ONCE. `piju:erase-account --test`
 * had both halves as private methods, with a comment above one of them saying
 * exactly why a second copy is dangerous: "the same map
 * {@see AccountDeletion::prove()} refuses over, and a third copy of it here is
 * how this command comes to report 'nothing of theirs is left' over a row the
 * erasure would have thrown on". The account page needs the same two numbers,
 * so this is that seam rather than the third copy.
 *
 * ⚠️ THE MAPS ARE ASKED, NEVER A LIST OF TABLES. `provenColumns()` is what the
 * erasure PROVES over and `KEPT_COLUMNS` is what it deliberately does not
 * touch, so a table added to either tomorrow is counted here tomorrow — and a
 * table in neither fails `PurgeMapGuardTest` rather than quietly going
 * uncounted.
 *
 * ⚠️ READ OVER `pgsql_reporting`. A superadmin is a member of none of these
 * workspaces, so the application connection answers zero for a person whose
 * whole body of work is somewhere else — which is the number that would make
 * this page say an account is empty when it is not.
 *
 * @package App\Services\System
 */
final class AccountFootprint
{
    /**
     * `table.column` => whether it is there. See {@see has()}.
     *
     * @var array<string, bool>
     */
    private array $present = [];

    /**
     * `table.column` => rows, for everything an erasure would delete or null.
     *
     * @param int $userId
     * @return array<string, int>
     */
    public function goes(int $userId): array
    {
        $found = [];

        foreach (AccountDeletion::provenColumns() as $table => $columns) {
            foreach ($columns as $column) {
                if (!$this->has($table, $column)) {
                    continue;
                }

                $count = $this->count($table, $column, $userId);

                if ($count > 0) {
                    $found[$table . '.' . $column] = $count;
                }
            }
        }

        return $found;
    }

    /**
     * `table.column` => rows an erasure deliberately leaves behind.
     *
     * ⚠️ THE ONE LIST A PAGE CANNOT INFER FROM THE OTHER. These columns are not
     * in `provenColumns()`, so the proof never asks about them — which means a
     * screen built on the first list alone reports "nothing of theirs is left"
     * over rows that plainly are — the AI spend, the audit trail.
     *
     * @param int $userId
     * @return array<string, int>
     */
    public function stays(int $userId): array
    {
        $found = [];

        foreach (array_keys(TaskPurgeService::KEPT_COLUMNS) as $where) {
            [$table, $column] = explode('.', $where, 2);

            if (!$this->has($table, $column)) {
                continue;
            }

            $count = $this->count($table, $column, $userId);

            if ($count > 0) {
                $found[$where] = $count;
            }
        }

        return $found;
    }

    /**
     * @param string $table
     * @param string $column
     * @param int $userId
     * @return int
     */
    private function count(string $table, string $column, int $userId): int
    {
        return (int) DB::connection(Reporting::CONNECTION)
            ->table($table)->where($column, $userId)->count();
    }

    /**
     * Whether a column is there, asked at most once per instance.
     *
     * ⚠️ MEMOISED FOR THE REASON {@see \App\Services\TaskPurgeService} ALREADY
     * STATES: "`Schema::hasTable()` queries the information_schema every call
     * and is not memoised, so asking per delete meant sixteen round-trips per
     * purged space about a schema that cannot change mid-run." The maps this
     * walks resolve to 57 tables and 74 columns, so the unmemoised form was two
     * information_schema queries in front of each of 74 counts — around two
     * hundred round trips for one page view. The command that used to own this
     * code paid it once per invocation; a page pays it per view.
     *
     * @param string $table
     * @param string $column
     * @return bool
     */
    private function has(string $table, string $column): bool
    {
        $key = $table . '.' . $column;

        if (!array_key_exists($key, $this->present)) {
            $this->present[$key] = Schema::hasTable($table) && Schema::hasColumn($table, $column);
        }

        return $this->present[$key];
    }
}
