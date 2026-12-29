<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * `calendar_preferences.arrange` — the Arrange panel's whole state for one
 * reader: `{open, due, group, space, hierarchy}`, written and read as one
 * JSON document by {@see \App\Services\CalendarPreference::rememberArrange()}/
 * `resolveArrange()`. Null is "never chosen", read back as
 * `CalendarPreference::ARRANGE_FALLBACK`.
 *
 * ⚠️ `mode`/`details` DROP THEIR DEFAULT HERE TOO, and become nullable —
 * NOT a fact about this migration's own column. `rememberArrange()` can
 * `INSERT` a fresh row carrying nothing but `arrange`; with the ORIGINAL
 * `default('month')`/`default('')` still in place, that insert would give
 * this admin's own row a `mode`/`details` NOBODY CHOSE, and
 * `CalendarPreference::resolve()`'s own-row-then-everyone-row fallback would
 * stop at that row and never reach the everyone row for either field again.
 * Nullable with no default is what lets `hydrate()` read the same row back as
 * "has not said" instead. Existing rows keep the values they were written
 * with; only a NEW insert can land a genuine null.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('calendar_preferences', function (Blueprint $t): void {
            $t->jsonb('arrange')->nullable();
            $t->string('mode', 10)->nullable()->default(null)->change();
            $t->string('details', 191)->nullable()->default(null)->change();
        });
    }

    public function down(): void
    {
        // ⚠️ BACKFILLED BEFORE THE `NOT NULL` RETURNS — a row `rememberArrange()`
        // inserted while this migration was up can genuinely hold a null
        // `mode`/`details`, and re-adding the original constraint straight onto
        // that row fails the migration rather than reversing it.
        DB::table('calendar_preferences')->whereNull('mode')->update(['mode' => 'month']);
        DB::table('calendar_preferences')->whereNull('details')->update(['details' => '']);

        Schema::table('calendar_preferences', function (Blueprint $t): void {
            $t->dropColumn('arrange');
            $t->string('mode', 10)->default('month')->change();
            $t->string('details', 191)->default('')->change();
        });
    }
};
