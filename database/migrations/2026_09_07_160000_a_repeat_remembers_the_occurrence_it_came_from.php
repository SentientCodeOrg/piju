<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * A recurrence remembers the occurrence its current one was spawned from.
 *
 * ⚠️ WHY: REOPENING A REPEATING TASK LEFT TWO. Completing one spawns its
 * successor ({@see \App\Services\TaskRecurrenceService::onCompleted()}) and
 * repoints the rule at it; `reopen()` only cleared `completed_at`, so a reader
 * who undid the completion was left with the task they reopened AND the
 * occurrence that completion had created. The front page now offers an "Undo"
 * beside a tick, which makes that the difference between a control that keeps
 * its promise and one that quietly adds a row.
 *
 * ⚠️ ON `recurrences`, NOT ON `tasks`. One step back is all an undo needs and a
 * series is one row, so the bookkeeping belongs with the rest of the series'
 * bookkeeping — beside `occurrences` and `next_run_on`, which `repoint()`
 * already writes in the same statement. A column on `tasks` would carry the
 * same fact on every occurrence for ever to answer a question only ever asked
 * about the newest one.
 *
 * ⚠️ NULLABLE, AND NULL IS THE HONEST ANSWER for every rule that predates this
 * and for the first occurrence of any series — neither was spawned from
 * anything, and neither has an undo to offer.
 *
 * ⚠️ NO FOREIGN KEY, matching `recurrences.task_id` beside it, which is a plain
 * `bigInteger` for the same reason: `tasks` is soft-deleted, so the row a
 * cascade would fire on is still there, and the series' own rules about a
 * vanished anchor ({@see \App\Services\TaskRecurrenceService::spawnDue()}) are
 * what actually end it.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('recurrences', function (Blueprint $t): void {
            $t->bigInteger('previous_task_id')->nullable()->after('task_id');
        });
    }

    public function down(): void
    {
        Schema::table('recurrences', function (Blueprint $t): void {
            $t->dropColumn('previous_task_id');
        });
    }
};
