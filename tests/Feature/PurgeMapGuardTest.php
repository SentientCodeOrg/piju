<?php

namespace Tests\Feature;

use App\Services\AccountDeletion;
use App\Services\TaskPurgeService;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Lang;
use Illuminate\Support\Facades\Schema;
use Tests\TestCase;

/**
 * Structural guard over the erasure maps.
 *
 * ⚠️ THE PURGE MAPS ARE A HAND-WRITTEN COPY OF FORTY-FOUR FOREIGN KEYS THAT NO
 * LONGER EXIST, and AGENTS.md says why they were dropped: a package cannot ship
 * a foreign key into a table its host may not have. From that moment the lists
 * in {@see TaskPurgeService} are the only thing deleting these rows — and a
 * list is exactly the kind of thing a new table is added without.
 *
 * It had already rotted by the time this was written: twenty person-columns
 * across `preferences`, `notes`, `time_blocks`, `time_entries`, the calendar
 * tables, the mail tables, the Google tokens and the week planner were in
 * neither map, so an erasure walked past every one of them and reported
 * success. Nobody files that bug: the only person who would look is the one who
 * asked to be forgotten.
 *
 * So this asks the database, not a checklist. Every bigint column that names a
 * person must be reachable one of four ways, and a fifth answer — "it is new
 * and nobody thought about it" — fails the build.
 */
class PurgeMapGuardTest extends TestCase
{
    /** The languages the product ships, as `TasksTranslationsTest` lists them. */
    private const LOCALES = ['en', 'it', 'es'];

    /** What a `table.column`'s on-screen phrase is keyed by. See {@see phraseKey()}. */
    private const PHRASE_PREFIX = 'system_user_footprint_col_';

    public function test_every_column_naming_a_person_is_erased_nulled_cascaded_or_kept_on_purpose(): void
    {
        $unexplained = [];

        foreach ($this->personColumns() as $table => $columns) {
            foreach ($columns as $column) {
                if ($this->isAccountedFor($table, $column)) {
                    continue;
                }

                $unexplained[] = $table . '.' . $column;
            }
        }

        $this->assertSame(
            [],
            $unexplained,
            "Column(s) naming a person that an erasure would walk past. Add the table to "
            . 'TaskPurgeService::USER_OWNED_TABLES (the row goes) or USER_NAMED_COLUMNS (the row '
            . 'stays and the name is nulled), give it a foreign key to users ON DELETE CASCADE, or '
            . 'record why it survives in TaskPurgeService::KEPT_COLUMNS: ' . implode(', ', $unexplained)
        );
    }

    /**
     * ⚠️ AND THE OTHER DIRECTION, which is how a guard stops being one. A
     * column dropped or renamed leaves its excuse behind, and the excuse then
     * covers nothing while reading as though it covers something.
     */
    public function test_every_kept_column_is_still_there(): void
    {
        $present = [];

        foreach ($this->personColumns() as $table => $columns) {
            foreach ($columns as $column) {
                $present[] = $table . '.' . $column;
            }
        }

        $stale = array_diff(array_keys(TaskPurgeService::KEPT_COLUMNS), $present);

        $this->assertSame(
            [],
            array_values($stale),
            'TaskPurgeService::KEPT_COLUMNS names column(s) the schema no longer has: '
            . implode(', ', $stale)
        );
    }

    /**
     * ⚠️ THE MAPS ARE READ BACK AGAINST THE SCHEMA TOO. A table named in a map
     * and missing from the database is a delete that never runs, and the sweep
     * skips it in silence — the same `tableExists()` guard that makes a
     * mid-deploy safe makes a typo permanent.
     */
    public function test_every_mapped_column_exists(): void
    {
        $missing = [];

        // ⚠️ ASKED OF THE SCHEMA, NOT OF `personColumns()`. That list is already
        // filtered to columns whose NAME says they hold a person, so checking
        // the maps against it would report a correctly-mapped column with an
        // unusual name as one that does not exist — a red build over a column
        // that is there, which is how a guard gets switched off.
        foreach (TaskPurgeService::personColumns() as $table => $columns) {
            foreach ($columns as $column) {
                if (!Schema::hasTable($table) || !Schema::hasColumn($table, $column)) {
                    $missing[] = $table . '.' . $column;
                }
            }
        }

        $this->assertSame(
            [],
            $missing,
            'TaskPurgeService maps column(s) that do not exist: ' . implode(', ', $missing)
        );
    }

    /**
     * ⚠️ AND THE PAYLOADS THAT NAME A PERSON. `activity.payload` stores the
     * name of whom a follower or grant row is about; a map naming a column
     * that is gone, or is not jsonb, scrubs nothing and says so to nobody.
     */
    public function test_every_mapped_payload_is_a_jsonb_column(): void
    {
        $this->assertNotSame([], TaskPurgeService::USER_NAMED_PAYLOADS);

        foreach (TaskPurgeService::USER_NAMED_PAYLOADS as $table => $column) {
            $this->assertSame(
                'jsonb',
                DB::table('information_schema.columns')->where('table_name', $table)->where('column_name', $column)->value('data_type'),
                "TaskPurgeService::USER_NAMED_PAYLOADS names {$table}.{$column}, which is not a jsonb column"
            );
        }
    }

    /**
     * ⚠️ AND EVERY MAPPED COLUMN HAS A SENTENCE, IN EVERY LANGUAGE. The maps
     * are keyed `table.column` because the erasure proves itself column by
     * column, and `/system/users/{user}` printed those keys straight onto the
     * screen: the section that answers "what happens if I erase this person"
     * answered in `space_links.linked_by` and `field_values.updated_by`, in
     * English, whatever the reader's language.
     * {@see \App\Http\Controllers\SystemUsersController::footprintLabel()}
     * looks a phrase up per column, so a table added tomorrow — which the guard
     * above already forces into a map — reaches that page unnamed unless one is
     * written. This is the line that says so.
     *
     * ⚠️ ASKED OF EACH LOCALE WITH NO FALLBACK, which is the whole point.
     * `Lang::has()` falls back to `app.fallback_locale` by default, so a phrase
     * written in English alone would answer yes for Italian and Spanish and
     * this test would pass over the exact defect it exists to catch — the one
     * `TasksTranslationsTest` cannot see either, because it compares the
     * locales against each other and a key missing from all three agrees.
     */
    public function test_every_mapped_column_has_a_phrase_in_every_language(): void
    {
        $missing = [];

        foreach (self::LOCALES as $locale) {
            foreach ($this->mappedColumns() as $column) {
                if (!Lang::has(self::phraseKey($column), $locale, false)) {
                    $missing[] = $locale . ': ' . $column;
                }
            }
        }

        $this->assertSame(
            [],
            $missing,
            'Column(s) the account page would draw with no phrase to draw them by. Add '
            . "'system_user_footprint_col_<table>_<column>' to lang/{locale}/app.php: "
            . implode(', ', $missing)
        );
    }

    /**
     * ⚠️ AND THE FOLD MUST STAY ONE-TO-ONE. The lang key is `table.column` with
     * the dot turned into an underscore, which is a fold and not an encoding: a
     * table called `foo_bar` with a `baz` column and a table called `foo` with a
     * `bar_baz` column both arrive at `foo_bar_baz`. Two rows on the account
     * page would then draw the same sentence, one of them describing somebody
     * else's table, and every other test here would still pass — the key
     * exists, both columns are mapped, nothing is stale. This is the only place
     * that can see it.
     */
    public function test_no_two_columns_fold_to_the_same_phrase(): void
    {
        $byKey = [];

        foreach ($this->mappedColumns() as $column) {
            $byKey[self::phraseKey($column)][] = $column;
        }

        $collisions = array_values(array_filter(
            $byKey,
            static fn (array $columns): bool => count($columns) > 1
        ));

        $this->assertSame(
            [],
            $collisions,
            'Column(s) whose lang keys collide once the dot is folded to an underscore: '
            . implode(' / ', array_map(
                static fn (array $columns): string => implode(' + ', $columns),
                $collisions
            ))
        );
    }

    /**
     * ⚠️ AND THE OTHER DIRECTION, as {@see test_every_kept_column_is_still_there()}
     * asks of the excuses. A phrase for a column no map names any more is dead
     * copy that reads as though the page can still draw it, and the next person
     * to add that table back finds a translation they never wrote.
     */
    public function test_no_phrase_names_a_column_the_maps_have_dropped(): void
    {
        $known = array_map(static fn (string $column): string => self::phraseKey($column), $this->mappedColumns());
        $stale = [];

        foreach (self::LOCALES as $locale) {
            /** @var array<string, string> $lines */
            $lines = require base_path('lang/' . $locale . '/app.php');

            foreach (array_keys($lines) as $key) {
                $full = 'app.' . $key;

                if (str_starts_with($key, self::PHRASE_PREFIX) && !in_array($full, $known, true)) {
                    $stale[] = $locale . ': ' . $key;
                }
            }
        }

        $this->assertSame(
            [],
            $stale,
            'Phrase(s) naming a column no purge map has: ' . implode(', ', $stale)
        );
    }

    /**
     * Every `table.column` the account page can draw: what an erasure takes,
     * and what it deliberately leaves.
     *
     * ⚠️ THE MAPS THEMSELVES, NEVER A LIST HERE — the rule
     * {@see \App\Services\System\AccountFootprint} states for the page and
     * this file states for everything else. A third copy is how the guard comes
     * to pass over a table nobody named.
     *
     * @return array<int, string>
     */
    private function mappedColumns(): array
    {
        $columns = [];

        foreach (AccountDeletion::provenColumns() as $table => $names) {
            foreach ($names as $name) {
                $columns[] = $table . '.' . $name;
            }
        }

        foreach (array_keys(TaskPurgeService::KEPT_COLUMNS) as $column) {
            $columns[] = $column;
        }

        return array_values(array_unique($columns));
    }

    /**
     * The lang key one `table.column` is drawn by — the fold
     * {@see \App\Http\Controllers\SystemUsersController::footprintLabel()}
     * makes, written here so the two cannot disagree about it.
     *
     * @param string $column
     * @return string
     */
    private static function phraseKey(string $column): string
    {
        return 'app.' . self::PHRASE_PREFIX . str_replace('.', '_', $column);
    }

    /**
     * Whether this column is reached by something.
     *
     * @param string $table
     * @param string $column
     * @return bool
     */
    private function isAccountedFor(string $table, string $column): bool
    {
        if (in_array($column, TaskPurgeService::personColumns()[$table] ?? [], true)) {
            return true;
        }

        if (in_array($column, AccountDeletion::ERASED_HERE[$table] ?? [], true)) {
            return true;
        }

        if (isset(TaskPurgeService::KEPT_COLUMNS[$table . '.' . $column])) {
            return true;
        }

        return in_array($table . '.' . $column, $this->cascadedFromUsers(), true);
    }

    /**
     * Every bigint column in the schema that names a person.
     *
     * ⚠️ MATCHED ON THE NAME, WHICH IS THE ONLY THING LEFT TO MATCH ON. The
     * foreign keys that used to say so were dropped on purpose, so a column
     * holding a user id is now indistinguishable from any other bigint except
     * by what it is called. `users` itself is skipped — its own `id` is the
     * person, not a reference to one.
     *
     * @return array<string, array<int, string>>
     */
    private function personColumns(): array
    {
        $rows = DB::select(
            "SELECT c.table_name AS tbl, c.column_name AS col
               FROM information_schema.columns c
               JOIN information_schema.tables t
                 ON t.table_schema = c.table_schema AND t.table_name = c.table_name
              WHERE c.table_schema = 'public'
                AND t.table_type = 'BASE TABLE'
                AND c.data_type = 'bigint'
                AND c.table_name <> 'users'
                AND (c.column_name LIKE '%user%' OR c.column_name ~ '_by$' OR c.column_name = 'assigned_to')
              ORDER BY 1, 2"
        );

        $this->assertNotEmpty($rows, 'no person-columns found — the guard would pass vacuously');

        $columns = [];

        foreach ($rows as $row) {
            $columns[$row->tbl][] = $row->col;
        }

        return $columns;
    }

    /**
     * `table.column` for every foreign key into `users` that cascades.
     *
     * ⚠️ CASCADE AND NOT MERELY A FOREIGN KEY. `ON DELETE SET NULL` leaves the
     * row and clears the name, which is what `USER_NAMED_COLUMNS` is for and
     * wants saying explicitly; `NO ACTION` would refuse the deletion outright.
     * Only the cascading half needs nothing written down.
     *
     * @return array<int, string>
     */
    private function cascadedFromUsers(): array
    {
        $rows = DB::select(
            "SELECT c.conrelid::regclass::text AS tbl, a.attname AS col
               FROM pg_constraint c
               JOIN LATERAL unnest(c.conkey) AS k(attnum) ON true
               JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = k.attnum
              WHERE c.contype = 'f'
                AND c.confrelid = 'users'::regclass
                AND c.confdeltype = 'c'"
        );

        return array_map(static fn ($row): string => $row->tbl . '.' . $row->col, $rows);
    }
}
