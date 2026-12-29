<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * `habit_checkins.created_at` and `habit_reward_entries.created_at` were left
 * NULLable in the original migration (`2026_09_14_100000_create_habits_tables`,
 * lines 41 and 56); `HabitService::ledgerForUser()` orders by the latter. This
 * repo's rule is NOT NULL on any column an `ORDER BY` reads.
 *
 * Every insert already sets `created_at` explicitly (`now()` or a settle
 * timestamp), so there should be nothing to backfill — but production has
 * live rows and the column has always allowed NULL, so backfill first.
 */
return new class extends Migration
{
    public function up(): void
    {
        DB::statement('UPDATE habit_checkins SET created_at = NOW() WHERE created_at IS NULL');
        DB::statement('UPDATE habit_reward_entries SET created_at = NOW() WHERE created_at IS NULL');

        Schema::table('habit_checkins', function (Blueprint $t) {
            $t->timestampTz('created_at')->nullable(false)->change();
        });

        Schema::table('habit_reward_entries', function (Blueprint $t) {
            $t->timestampTz('created_at')->nullable(false)->change();
        });
    }

    public function down(): void
    {
        Schema::table('habit_checkins', function (Blueprint $t) {
            $t->timestampTz('created_at')->nullable()->change();
        });

        Schema::table('habit_reward_entries', function (Blueprint $t) {
            $t->timestampTz('created_at')->nullable()->change();
        });
    }
};
