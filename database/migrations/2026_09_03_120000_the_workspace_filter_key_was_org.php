<?php

/**
 * `org=` becomes `workspace=` in every remembered and saved filter state.
 *
 * The query parameter that narrows a page to one workspace was `org`, and the
 * rename of the whole concept moved it to `workspace`. Both halves of that
 * rename are in the code; this is the half that is in the DATABASE.
 *
 * ⚠️ WITHOUT THIS THE FILTER SILENTLY STOPS APPLYING, which is the failure this
 * repository keeps naming: nothing errors and the page is fuller than it was.
 * `ViewState::remember()` stores a query STRING — `http_build_query()` in, and
 * `parse_str()` out — so a row written before the rename reads `org=12`.
 * `ViewState::parameters()` filters what it reads to `ViewState::PARAMS`, which
 * now lists `workspace` and not `org`, so the key is dropped on the way out and
 * `SpaceFilters::from()` is handed no workspace at all. A reader who had
 * narrowed a board to one workspace, or SAVED a view that did, gets the
 * unnarrowed list back with no message and no way to tell why.
 *
 * ⚠️ TWO TABLES, BECAUSE TWO THINGS STORE THAT STRING. `view_states` is the
 * per-reader memory of a board; `saved_views.state` is a view somebody named
 * and may have shared. The second is the one worth the migration on its own —
 * a remembered state is re-made by using the page, and a saved view is not.
 *
 * ⚠️ AND IT RUNS PER WORKSPACE, because both tables are protected. AGENTS.md is
 * explicit: a migration is a console process, it sets no `app.tenant_ids`, and
 * under `FORCE ROW LEVEL SECURITY` every UPDATE here would match zero rows,
 * report success and change nothing. `TenantContext::eachTenant()` is the loop
 * — the same one the Gantt rename arrived at after making exactly this mistake.
 *
 * ⚠️ THE REWRITE IS ON THE PARSED QUERY, NOT A STRING REPLACE. `str_replace`
 * would also hit `org` inside a value — a search for "org" in `q=org`, a label
 * called `org` — and `sort=org` is not this key either. Parsing, moving the one
 * key, and re-encoding is the only version that cannot corrupt a neighbour.
 *
 * ⚠️ AND `down()` PUTS IT BACK, because a rollback that left `workspace=` in
 * the rows would hand the old code a key it drops just as silently.
 */

use App\Support\Tenancy\TenantContext;
use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

return new class extends Migration
{
    /** The tables carrying a query string, and the column it is in. */
    private const CARRIERS = [
        'view_states' => 'state',
        'saved_views' => 'state',
    ];

    public function up(): void
    {
        $this->move('org', 'workspace');
    }

    public function down(): void
    {
        $this->move('workspace', 'org');
    }

    /**
     * Rename one key in every stored query string, in every workspace.
     *
     * @param string $from
     * @param string $to
     * @return void
     */
    private function move(string $from, string $to): void
    {
        // Asked once: whether a table exists is a fact about the schema and
        // cannot differ between workspaces.
        $present = [];
        foreach (self::CARRIERS as $table => $column) {
            $present[$table] = \Illuminate\Support\Facades\Schema::hasTable($table);
        }

        TenantContext::eachTenant(function () use ($present, $from, $to): void {
            foreach (self::CARRIERS as $table => $column) {
                if (!$present[$table]) {
                    continue;
                }

                $this->rewrite($table, $column, $from, $to);
            }
        });
    }

    /**
     * @param string $table
     * @param string $column
     * @param string $from
     * @param string $to
     * @return void
     */
    private function rewrite(string $table, string $column, string $from, string $to): void
    {
        // ⚠️ NARROWED BY `LIKE` BEFORE ANYTHING IS PARSED. Most rows do not
        // carry the key at all, and this is a per-workspace loop — reading and
        // re-encoding every saved view in the installation to change a handful
        // is the version that gets noticed on a big instance.
        $rows = DB::table($table)
            ->where($column, 'like', '%' . $from . '=%')
            ->get(['id', $column]);

        foreach ($rows as $row) {
            parse_str((string) $row->{$column}, $parsed);

            // `like` matches `sort=org` and `q=org%3D` too; only a real key
            // counts, and a row that already carries the destination is left
            // alone rather than having one clobber the other.
            if (!array_key_exists($from, $parsed) || array_key_exists($to, $parsed)) {
                continue;
            }

            // ⚠️ IN PLACE, NOT APPENDED. ViewState::canonical() sorts the keys
            // it writes, and a value moved to the end of the string would make
            // every migrated row differ from the one the next save writes —
            // harmless to read, and a needless diff in anything comparing them.
            $moved = [];
            foreach ($parsed as $key => $value) {
                $moved[$key === $from ? $to : $key] = $value;
            }

            DB::table($table)->where('id', $row->id)->update([
                $column => http_build_query($moved),
            ]);
        }
    }
};
