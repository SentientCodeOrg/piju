<?php

use App\Support\Tenancy\Rls;
use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Which screens a board offers, and in what order.
 *
 * Every board showed the same seven tabs — a literal in
 * `app.partials.view-switch`, the same on every board in every workspace.
 * A board with no dates on anything still offered a Timeline; a board nobody
 * writes notes on still offered Notes.
 *
 * ⚠️ A ROW PER **ENABLED** TAB, AND NO ROW MEANS THE DEFAULT. The other shape —
 * a row per tab carrying a boolean — has to be written for every board that has
 * ever existed, which is a backfill and a hook on space creation for a setting
 * most boards will never touch. Absence is the honest answer to "nobody has
 * shaped this board", and {@see \App\Services\SpaceTabs::DEFAULTS} is what
 * absence means.
 *
 * ⚠️ BOARD, LIST AND CALENDAR ARE NOT IN HERE AT ALL. They are the three ways
 * of reading work that need nothing OF the work — a board with no dates still
 * has a board and a list, and an empty calendar is a true statement about it —
 * so they are a floor rather than a default, and the service refuses a payload
 * that names one. A row for `board` would be a row somebody could delete.
 *
 * ⚠️ AND NO `user_id`. These are the BOARD's tabs: an owner shapes a board for
 * the team that reads it, which is the whole point of the setting — "where did
 * the Gantt go" asked of a colleague has an answer, and asked of a personal
 * preference does not. If per-reader hiding is ever wanted it is a second
 * table, never a nullable column on this one: a nullable owner is how "the
 * board's" and "mine" come to be one query with two meanings.
 *
 * @see \App\Services\SpaceTabs
 * @see dev-docs/2026-09-02-pijuapp-gantt-and-per-board-views.md
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('space_tabs', function (Blueprint $t) {
            $t->id();
            $t->foreignId('tenant_id')->constrained()->cascadeOnDelete();
            // ⚠️ NO FOREIGN KEY, the way every other per-board preference table
            // is written: a space is SOFT-deleted, so nothing would cascade
            // anyway, and the services sweep instead. {@see SpaceTabs::forgetSpace()}.
            $t->bigInteger('space_id');
            $t->string('tab', 20);
            // ⚠️ NOT NULL, because an ORDER BY reads it. Postgres sorts NULL
            // last ascending where MySQL and SQLite sort it first, and the
            // ordering code this module was ported from assumes first.
            $t->smallInteger('position');
            $t->timestampTz('created_at')->nullable();
            $t->timestampTz('updated_at')->nullable();
            $t->bigInteger('updated_by')->nullable();
            // One row per tab per board: the writer replaces the whole set, and
            // this is what makes a double-submit a conflict rather than a
            // board with two Timelines on it.
            $t->unique(['space_id', 'tab'], 'uq_space_tabs_tab');
            $t->index(['space_id'], 'idx_space_tabs_space');
        });

        Rls::protect('space_tabs');
    }

    public function down(): void
    {
        Schema::dropIfExists('space_tabs');
    }
};
