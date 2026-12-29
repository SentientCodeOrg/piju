<?php

namespace SentientOS\Tests\Tasks;

use App\Services\TaskPurgeService;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use ReflectionClass;
use Tests\TestCase;

/**
 * The purge maps, held against the foreign keys they replace.
 *
 * ⚠️ THIS IS THE HALF THAT CATCHES DRIFT. {@see UserPurgeCascadeTest} proves the
 * sweep does what the maps say; this proves the maps say what the DATABASE
 * says. Without it, a task table added next month with a `user_id` and an
 * ON DELETE CASCADE would be swept by MySQL today and by nothing at all once
 * unit 9 drops the constraints — and every test would stay green.
 *
 * ⚠️ MYSQL ONLY, AND IT SKIPS ITSELF ELSEWHERE. sqlite has none of these
 * constraints, so under the suite's usual flags there is nothing to compare.
 * Run it deliberately, WITHOUT the sqlite flags:
 *
 *   docker exec sentient-os-app php vendor/bin/phpunit \
 *     tests/Tasks/TaskUserForeignKeyParityTest.php
 *
 * ⚠️ IT SPANS TWO SCHEMA ERAS AND MUST NORMALISE BETWEEN THEM. The maps speak
 * the post-rename vocabulary (`user_id`); a database that still has these
 * foreign keys is by definition pre-rename and speaks `user_id`. No database
 * ever has both — 091000 drops the constraints strictly before 092000 renames —
 * so comparing the two literally asserts a state no migration order can
 * produce. That is exactly what it did when the rename landed: four red tests
 * asserting a schema that cannot exist. Everything below compares CANONICAL
 * names, which is what makes it answerable in either era.
 *
 * ⚠️ AND IT WILL OUTLIVE THE THING IT CHECKS. Once the constraints are dropped
 * on an instance, the rule half finds nothing to compare and skips — which is
 * why it must be run and seen green BEFORE that migration. The COVERAGE half
 * below does not skip, and is what keeps proving the maps mean something
 * afterwards.
 */
final class TaskUserForeignKeyParityTest extends TestCase
{
    /** The host table the product's people columns point at. */
    private const HOST_TABLE = 'users';

    /**
     * @return array<int, object>
     */
    private function constraints(): array
    {
        if (DB::getDriverName() !== 'mysql') {
            $this->markTestSkipped('Foreign keys to ' . self::HOST_TABLE . ' exist only on MySQL.');
        }

        $rows = DB::select(
            'SELECT rc.TABLE_NAME AS t, kcu.COLUMN_NAME AS c, rc.DELETE_RULE AS r
             FROM information_schema.REFERENTIAL_CONSTRAINTS rc
             JOIN information_schema.KEY_COLUMN_USAGE kcu
               ON kcu.CONSTRAINT_NAME = rc.CONSTRAINT_NAME
              AND kcu.CONSTRAINT_SCHEMA = rc.CONSTRAINT_SCHEMA
             WHERE rc.CONSTRAINT_SCHEMA = ?
               AND rc.REFERENCED_TABLE_NAME = ?
               AND rc.TABLE_NAME LIKE ?',
            [DB::getDatabaseName(), self::HOST_TABLE, 'task%']
        );

        if ($rows === []) {
            $this->markTestSkipped(
                'This database has no task→' . self::HOST_TABLE . ' foreign keys left; '
                . 'the maps are now the only rule and there is nothing to compare.'
            );
        }

        return $rows;
    }

    /**
     * @param string $constant
     * @return array<mixed>
     */
    private function map(string $constant): array
    {
        return (new ReflectionClass(TaskPurgeService::class))->getConstant($constant);
    }

    /**
     * A column name in the vocabulary the maps use.
     *
     * ⚠️ THE ONE THING THAT LETS THIS FILE SPAN THE RENAME. `user_id` and
     * `user_id` are the same column either side of
     * `2026_09_01_092000_rename_task_admin_columns_to_user`, and a database
     * carrying these foreign keys has not run it yet.
     *
     * @param string $column
     * @return string
     */
    private function canonical(string $column): string
    {
        return str_replace('user_id', 'user_id', $column);
    }

    /**
     * Every CASCADE the schema has is a table the sweep deletes from.
     *
     * @return void
     */
    public function testEveryCascadeIsInTheOwnedMap(): void
    {
        $owned = $this->map('USER_OWNED_TABLES');
        $missing = [];

        foreach ($this->constraints() as $row) {
            if ($row->r !== 'CASCADE') {
                continue;
            }

            if (($owned[$row->t] ?? null) !== $this->canonical($row->c)) {
                $missing[] = $row->t . '.' . $row->c;
            }
        }

        $this->assertSame(
            [],
            $missing,
            "These columns cascade in the database and are not in TaskPurgeService::USER_OWNED_TABLES.\n"
            . "Once the constraints are dropped, nothing will delete them:\n  " . implode("\n  ", $missing)
        );
    }

    /**
     * Every SET NULL the schema has is a column the sweep clears.
     *
     * @return void
     */
    public function testEverySetNullIsInTheNamedMap(): void
    {
        $named = $this->map('USER_NAMED_COLUMNS');
        $missing = [];

        foreach ($this->constraints() as $row) {
            if ($row->r !== 'SET NULL') {
                continue;
            }

            if (!in_array($this->canonical($row->c), $named[$row->t] ?? [], true)) {
                $missing[] = $row->t . '.' . $row->c;
            }
        }

        $this->assertSame(
            [],
            $missing,
            "These columns are SET NULL in the database and are not in "
            . "TaskPurgeService::USER_NAMED_COLUMNS.\n"
            . "Once the constraints are dropped they will point at a deleted person:\n  "
            . implode("\n  ", $missing)
        );
    }

    /**
     * ⚠️ AND EVERY RESTRICT IS ANSWERED BY A NULLING, not by a refusal. There is
     * exactly one today — `task_time_entries.user_id` — and erasure nulls it
     * (it is in `TaskPurgeService::USER_NAMED_COLUMNS`; the hours stay and read
     * "Former member"). A second appearing without being nulled there would
     * make the database refuse the deletion of every person who has one.
     *
     * @return void
     */
    public function testEveryRestrictIsAccountedFor(): void
    {
        $restricted = [];

        foreach ($this->constraints() as $row) {
            if ($row->r === 'RESTRICT' || $row->r === 'NO ACTION') {
                $restricted[] = $row->t . '.' . $this->canonical($row->c);
            }
        }

        sort($restricted);

        $this->assertSame(
            ['time_entries.user_id'],
            $restricted,
            "A foreign key refuses this deletion and TaskPurgeService does not null "
            . "its column on erasure."
        );
    }

    /**
     * Nothing in the maps names a column the product does not have.
     *
     * ⚠️ EITHER NAME COUNTS. A database still carrying these foreign keys has
     * not run the rename, so its column is `user_id` while the map says
     * `user_id`. Asserting only the map's spelling is what made this file red
     * the day the rename landed.
     *
     * @return void
     */
    public function testTheMapsNameOnlyRealColumns(): void
    {
        $this->constraints();

        $pairs = [];

        foreach ($this->map('USER_OWNED_TABLES') as $table => $column) {
            $pairs[] = [$table, $column];
        }

        foreach ($this->map('USER_NAMED_COLUMNS') as $table => $columns) {
            foreach ($columns as $column) {
                $pairs[] = [$table, $column];
            }
        }

        foreach ($pairs as [$table, $column]) {
            $old = str_replace('user_id', 'user_id', $column);

            $this->assertTrue(
                Schema::hasColumn($table, $column) || Schema::hasColumn($table, $old),
                $table . '.' . $column . ' is swept but exists under neither name.'
            );
        }
    }

    /**
     * Person columns on task tables that NOTHING clears when somebody leaves.
     *
     * ⚠️ THIS IS A KNOWN GAP, PINNED SO IT CANNOT GROW. None of these carries a
     * foreign key, so the database has never cascaded or nulled them either —
     * the purge maps reproduce the constraints faithfully, and the constraints
     * were never there. Deleting somebody today leaves all seventeen pointing
     * at a person who is gone.
     *
     * ⚠️ IT IS NOT FIXED HERE ON PURPOSE. Ten of them are rows that are plainly
     * that person's and would have to be DELETED, which is a change to a
     * destructive path and wants its own decision rather than riding along with
     * a rename. The other seven only need nulling. Either way, this list is the
     * record: a new person column that nobody sweeps fails this test, and
     * fixing one means deleting its line.
     *
     * @var array<int, string>
     */
    private const UNSWEPT = [
        'board_preferences.user_id',
        'calendar_preferences.user_id',
        'calendar_subscriptions.user_id',
        'day_closes.user_id',
        'dependencies.created_by',
        'google_accounts.user_id',
        'note_folders.created_by',
        'notes.created_by',
        'notes.updated_by',
        'space_links.linked_by',
        'spaces.deleted_by',
        'subscription_events.user_id',
        'time_block_recurrences.user_id',
        'time_blocks.user_id',
        'week_closes.user_id',
        'week_intentions.user_id',
        'tasks.deleted_by',
    ];

    /**
     * Every person column is either swept, cleared, or a known exception.
     *
     * ⚠️ THIS HALF DOES NOT SKIP, and that is the point. Every other assertion
     * here reads the foreign keys, so all of them go quiet the moment unit 10
     * drops them — leaving nothing to prove the maps still describe the schema.
     * This one reads COLUMNS, so it keeps working afterwards, which is when the
     * maps stop being belt-and-braces and become the only rule.
     *
     * @return void
     */
    public function testEveryPersonColumnIsAccountedFor(): void
    {
        if (DB::getDriverName() !== 'mysql') {
            $this->markTestSkipped('Reads information_schema.');
        }

        $owned = $this->map('USER_OWNED_TABLES');
        $named = $this->map('USER_NAMED_COLUMNS');
        $exempt = array_flip(self::UNSWEPT);
        $orphans = [];

        $rows = DB::select(
            "SELECT TABLE_NAME AS t, COLUMN_NAME AS c
             FROM information_schema.COLUMNS
             WHERE TABLE_SCHEMA = ?
               AND TABLE_NAME LIKE 'task%'
               AND (COLUMN_NAME LIKE '%_by' OR COLUMN_NAME LIKE '%user_id'
                    OR COLUMN_NAME LIKE '%user_id' OR COLUMN_NAME = 'assigned_to')",
            [DB::getDatabaseName()]
        );

        foreach ($rows as $row) {
            $column = $this->canonical($row->c);
            $key = $row->t . '.' . $column;

            if (isset($exempt[$key])) {
                continue;
            }

            if (($owned[$row->t] ?? null) === $column) {
                continue;
            }

            if (in_array($column, $named[$row->t] ?? [], true)) {
                continue;
            }

            // The one column answered by a refusal rather than a sweep.
            if ($key === 'time_entries.user_id') {
                continue;
            }

            $orphans[] = $key;
        }

        sort($orphans);

        $this->assertSame(
            [],
            $orphans,
            "These name a person and nothing clears them when that person is deleted.\n"
            . "Add them to a TaskPurgeService map, or to UNSWEPT with a reason:\n  "
            . implode("\n  ", $orphans)
        );
    }
}
