<?php

use App\Support\Tenancy\Rls;
use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * When each scheduled command last ran, and how it went.
 *
 * ⚠️ TWELVE COMMANDS RUN NIGHTLY AND NOTHING RECORDED THAT ANY OF THEM HAD.
 * `schedule:list` says what is REGISTERED and when it is next due; it cannot
 * say whether last night happened. So the failure mode of this product's most
 * important background work is silence: `piju:purge-workspaces` stops running,
 * every workspace past its `delete_after` sits there working normally, and the
 * only person who would notice is the customer who asked to be deleted.
 *
 * ⚠️ AND THE LOG PAGE NEXT DOOR CANNOT ANSWER IT EITHER. It shows what ERRORED.
 * A scheduler that is not running at all writes nothing to the log, so the
 * healthy screen and the broken one are the same screen — which is the shape
 * AGENTS.md warns about for the blind-command case, one level up: a run that
 * never happened and a run with nothing to do print the same thing.
 *
 * ⚠️ ONE ROW PER TASK, UPSERTED, NOT A HISTORY. What a superadmin asks is "did
 * it run, and is it failing" — answered by the last outcome plus a count of
 * consecutive failures, both of which fit in the row. A history table would
 * grow by twelve rows a day for ever to answer the same two questions, and
 * would need a retention window nobody would remember to set.
 *
 * ⚠️ NO `tenant_id`, and it would be wrong to add one twice over: the scheduler
 * has no tenant, and these commands SWEEP every workspace by design. Protecting
 * it would also hide the whole table from the only process that writes to it,
 * which runs with no context at all — the exact failure AGENTS.md describes for
 * console commands, where every query returns zero rows and the run looks
 * clean. Recorded in `Rls::UNPROTECTED`.
 *
 * ⚠️ `last_error` IS AN EXCEPTION CLASS, NEVER A MESSAGE. The rule
 * `system_audit` states, for the same reason: a message carries bound query
 * parameters, and this table is written by a process nobody is watching.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('schedule_runs', function (Blueprint $t) {
            $t->id();

            // ⚠️ THE SCHEDULER'S OWN NAME FOR THE TASK — what `->name()` sets,
            // which every entry in routes/console.php passes. Unique, because
            // this is one row per task rather than a log of runs.
            $t->string('name', 120)->unique();

            // What it actually runs, for a reader who needs to try it by hand.
            $t->string('command', 255)->nullable();

            $t->timestampTz('last_started_at')->nullable();
            $t->timestampTz('last_finished_at')->nullable();

            // ok | failed | skipped. Null until it has run once.
            $t->string('last_outcome', 16)->nullable();
            $t->bigInteger('last_duration_ms')->nullable();

            // ⚠️ BOTH, RATHER THAN ONE COLUMN AND THE OUTCOME. "It last worked
            // on Tuesday and has failed every night since" is one sentence made
            // of these two dates, and neither can be derived from the other.
            $t->timestampTz('last_ok_at')->nullable();
            $t->timestampTz('last_failed_at')->nullable();

            // The class of what went wrong. See the header.
            $t->string('last_error', 255)->nullable();

            $t->integer('consecutive_failures')->default(0);
            $t->bigInteger('runs')->default(0);

            $t->timestampsTz();
        });

        if (!array_key_exists('schedule_runs', Rls::UNPROTECTED)) {
            throw new RuntimeException('schedule_runs is not accounted for in Rls::UNPROTECTED.');
        }

        $reporting = config('database.connections.pgsql_reporting.username');
        if (is_string($reporting) && $reporting !== '') {
            DB::statement("GRANT SELECT ON schedule_runs TO {$reporting}");
        }
    }

    public function down(): void
    {
        Schema::dropIfExists('schedule_runs');
    }
};
