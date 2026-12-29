<?php

use App\Support\Tenancy\TenantContext;
use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * The Gantt and the Timeline become one view.
 *
 * They shipped as two tabs over one chart — the same `.tasks-gantt` grid, the
 * same `TimelineWindow` placing every bar, the same zoom and the same opening
 * scroll — on the reading that the lighter one answers "how does this lay out"
 * and the heavier one "what depends on what".
 *
 * Then the Gantt's columns became foldable, because five of them is 790px spent
 * before a single day is drawn. A folded Gantt IS the Timeline. What actually
 * differed was two LAYERS — the board's columns, and the dependency arrows —
 * and the browser adds and removes both without asking the server. That is one
 * view at two detail levels, and the detail level is a switch on the chart's
 * own toolbar rather than a tab in the strip above it.
 *
 * ⚠️ `timeline` IS THE KEY THAT SURVIVES, AND IT IS THE OLDER ONE. It has been
 * in `ViewPreference::VIEWS` since before any of this, and it is what is
 * written in readers' preferences, in their saved views and in three locales'
 * translations. `gantt` existed for two days and only ever in development.
 *
 * ⚠️ AND THERE IS NO ALIAS BESIDE IT. This is a DATA RENAME, not
 * compatibility: `gantt` never left a development machine, so a stale
 * `?view=gantt` falls through to wherever the reader last was, which is what
 * every other unknown view has always done. A read-time translation for a key
 * nobody has ever stored is a rule that outlives everyone who could say why it
 * is there — and the rows this rewrites are exactly the ones that WOULD go
 * wrong: a `space_tabs` row saying `gantt` is filtered out of the answer, so a
 * board that offered the Gantt and not the timeline would offer neither.
 *
 * ⚠️ **AND IT RUNS PER TENANT, BECAUSE A MIGRATION HAS NO CONTEXT.** This is
 * the failure AGENTS.md spends a section on and it was written here first:
 * migrations run on the default connection as `piju_app`, which is
 * `FORCE ROW LEVEL SECURITY`, and a console process sets no `app.tenant_ids`.
 * Every one of these statements matched ZERO rows, `migrate` printed DONE, and
 * the rename silently did not happen — measured, `piju_app` counted 0 rows in
 * `view_preferences` where `piju_root` counted 3.
 *
 * ⚠️ AND THE LOOP IS `TenantContext::eachTenant()` RATHER THAN ONE OF ITS OWN.
 * The first fix wrote it out here — list over the reporting role, snapshot the
 * context, apply per tenant, restore in a `finally` — which is
 * `TenantAwareCommand::eachTenant()` line for line, minus the two guards that
 * class had already learned it needed. One implementation now, so both callers
 * get whatever either of them learns next.
 *
 * ⚠️ AND THE CONTEXT IS PUT BACK AFTERWARDS. `set_config(..., false)` is
 * session-scoped by design — the transaction-local form is a no-op outside a
 * transaction — so a value left behind here rides on whatever else this process
 * does next, which for `migrate --seed` is the seeder.
 *
 * @see dev-docs/2026-09-02-pijuapp-gantt-and-per-board-views.md
 */
return new class extends Migration
{
    public function up(): void
    {
        // ⚠️ ASKED ONCE, NOT ONCE PER WORKSPACE. Whether a table exists is a
        // fact about the schema and cannot change between tenants; asked inside
        // the loop it was three `information_schema` lookups per workspace
        // to answer three questions.
        $tables = [
            'space_tabs' => Schema::hasTable('space_tabs'),
            'view_preferences' => Schema::hasTable('view_preferences'),
            'saved_views' => Schema::hasTable('saved_views'),
        ];

        // ⚠️ AND IT THROWS RATHER THAN SKIPPING WHEN IT CANNOT ASK. See
        // TenantContext::eachTenant(): an instance that cannot list its
        // workspaces cannot do this in any of them, and returning quietly
        // there is the same silent no-op this migration was rewritten to stop.
        TenantContext::eachTenant(function () use ($tables): void {
            $this->renameIn($tables);
        });
    }

    /**
     * The rewrite itself, inside whichever workspace is active.
     *
     * @param array<string, bool> $tables Which of the three exist, asked once
     *        by the caller — the schema is the same in every workspace.
     * @return void
     */
    private function renameIn(array $tables): void
    {
        // ⚠️ THE TAB FIRST, AND A DELETE RATHER THAN A RENAME WHERE BOTH ARE
        // THERE. `uq_space_tabs_tab` is one row per tab per board, so a board
        // that offered both would collide on the update — and the answer for a
        // board that offered EITHER is that it offers the one that is left.
        if ($tables['space_tabs']) {
            $both = DB::table('space_tabs')
                ->where('tab', 'gantt')
                ->whereIn('space_id', function ($query): void {
                    $query->select('space_id')->from('space_tabs')->where('tab', 'timeline');
                })
                ->pluck('id');

            if ($both->isNotEmpty()) {
                DB::table('space_tabs')->whereIn('id', $both)->delete();
            }

            // What is left is a board that offered the Gantt and NOT the
            // Timeline. It keeps its tab; the tab is now called the other
            // thing.
            DB::table('space_tabs')->where('tab', 'gantt')->update(['tab' => 'timeline']);
        }

        // ⚠️ THE READER'S SEAT. `view_preferences` is one row per admin per
        // space and carries no unique index on the view, so this is a plain
        // rewrite: somebody whose seat was the Gantt sits in the Timeline,
        // which is the same chart they were looking at.
        if ($tables['view_preferences']) {
            DB::table('view_preferences')->where('view', 'gantt')->update(['view' => 'timeline']);
        }

        // ⚠️ AND THE NAMED ARRANGEMENTS. A saved view carries the screen it
        // opens; one that opened the Gantt opens the Timeline now, with every
        // filter it was saved with intact. Deleting them instead would be
        // destroying work to tidy a key.
        if ($tables['saved_views']) {
            DB::table('saved_views')->where('view', 'gantt')->update(['view' => 'timeline']);
        }
    }

    /**
     * ⚠️ THERE IS NO WAY BACK, and pretending otherwise would be worse than
     * saying so. Rolling this migration back cannot tell which rows said
     * `timeline` before it ran and which it rewrote — the information is gone,
     * deliberately, because the two keys now mean one thing. A rollback leaves
     * every reader in the Timeline, which is the view that exists.
     */
    public function down(): void
    {
        // Intentionally empty. See the note above.
    }
};
