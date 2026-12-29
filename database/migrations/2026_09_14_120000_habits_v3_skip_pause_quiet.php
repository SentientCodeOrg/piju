<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Habits v3 — skip today, pause until, habit-reminder quiet-hours preference.
 *
 * Category C tables stay unprotected.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('habit_checkins', function (Blueprint $t) {
            $t->boolean('skipped')->default(false)->after('note');
        });

        Schema::table('habits', function (Blueprint $t) {
            $t->date('paused_until')->nullable()->after('starts_on');
        });

        Schema::table('habit_preferences', function (Blueprint $t) {
            $t->boolean('reminders_respect_quiet_hours')->default(true)->after('reward_currency');
        });
    }

    public function down(): void
    {
        Schema::table('habit_preferences', function (Blueprint $t) {
            $t->dropColumn('reminders_respect_quiet_hours');
        });

        Schema::table('habits', function (Blueprint $t) {
            $t->dropColumn('paused_until');
        });

        Schema::table('habit_checkins', function (Blueprint $t) {
            $t->dropColumn('skipped');
        });
    }
};
