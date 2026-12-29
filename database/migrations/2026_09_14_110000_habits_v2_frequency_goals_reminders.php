<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * Habits v2 — frequency, countable goals, duration, reminders, check-in notes.
 *
 * Category C tables stay unprotected; `habit_reminder_sends` is also person-owned.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('habits', function (Blueprint $t) {
            $t->string('frequency', 16)->default('daily')->after('title');
            $t->string('goal_kind', 16)->default('binary')->after('schedule');
            $t->bigInteger('goal_target')->nullable()->after('goal_kind');
            $t->string('goal_unit_name', 64)->nullable()->after('goal_target');
            $t->string('check_mode', 16)->default('auto')->after('goal_unit_name');
            $t->string('duration_kind', 16)->default('forever')->after('check_mode');
            $t->bigInteger('duration_days')->nullable()->after('duration_kind');
            $t->date('ends_on')->nullable()->after('duration_days');
            $t->date('starts_on')->nullable()->after('ends_on');
            $t->jsonb('reminders')->default('[]')->after('starts_on');
        });

        // Backfill starts_on from created_at (UTC date is fine for existing rows;
        // new habits set starts_on explicitly in the person's zone).
        DB::statement('UPDATE habits SET starts_on = (created_at AT TIME ZONE \'UTC\')::date WHERE starts_on IS NULL');

        Schema::table('habit_checkins', function (Blueprint $t) {
            $t->bigInteger('amount')->default(1)->after('day');
            $t->text('note')->nullable()->after('amount');
        });

        Schema::create('habit_preferences', function (Blueprint $t) {
            $t->id();
            $t->bigInteger('user_id');
            $t->boolean('enabled')->default(true);
            $t->char('reward_currency', 3)->default('EUR');
            $t->timestampsTz();
            $t->unique(['user_id'], 'uq_habit_preferences_user');
        });

        Schema::create('habit_reminder_sends', function (Blueprint $t) {
            $t->id();
            $t->bigInteger('habit_id');
            $t->bigInteger('user_id');
            $t->date('day');
            $t->string('time', 5);
            $t->timestampTz('sent_at');

            $t->unique(['habit_id', 'day', 'time'], 'uq_habit_reminder_sends');
            $t->index(['user_id', 'day'], 'idx_habit_reminder_sends_user_day');
            $t->foreign('habit_id')->references('id')->on('habits')->cascadeOnDelete();
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('habit_reminder_sends');
        Schema::dropIfExists('habit_preferences');

        Schema::table('habit_checkins', function (Blueprint $t) {
            $t->dropColumn(['amount', 'note']);
        });

        Schema::table('habits', function (Blueprint $t) {
            $t->dropColumn([
                'frequency',
                'goal_kind',
                'goal_target',
                'goal_unit_name',
                'check_mode',
                'duration_kind',
                'duration_days',
                'ends_on',
                'starts_on',
                'reminders',
            ]);
        });
    }
};
