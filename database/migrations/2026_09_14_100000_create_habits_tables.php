<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Personal habit tracker — Category C (user_id, orgless).
 *
 * Check-ins and the reward ledger hang off `habits` and cascade with it;
 * both also carry `user_id` so erasure and footprint see them as the person's.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('habits', function (Blueprint $t) {
            $t->id();
            $t->bigInteger('user_id');
            $t->string('title', 200);
            $t->jsonb('schedule');
            $t->string('color', 32)->nullable();
            $t->bigInteger('position')->default(0);
            $t->boolean('reward_enabled')->default(false);
            $t->bigInteger('reward_unit')->default(10);
            $t->string('reward_aim', 200)->nullable();
            $t->bigInteger('reward_target')->nullable();
            $t->date('reward_started_on')->nullable();
            $t->timestampTz('archived_at')->nullable();
            $t->timestampsTz();

            $t->index(['user_id', 'position'], 'idx_habits_user_position');
            $t->index(['user_id', 'archived_at'], 'idx_habits_user_archived');
        });

        Schema::create('habit_checkins', function (Blueprint $t) {
            $t->id();
            $t->bigInteger('habit_id');
            $t->bigInteger('user_id');
            $t->date('day');
            $t->timestampTz('created_at')->nullable();

            $t->unique(['habit_id', 'day'], 'uq_habit_checkins_habit_day');
            $t->index(['user_id', 'day'], 'idx_habit_checkins_user_day');
            $t->foreign('habit_id')->references('id')->on('habits')->cascadeOnDelete();
        });

        Schema::create('habit_reward_entries', function (Blueprint $t) {
            $t->id();
            $t->bigInteger('habit_id');
            $t->bigInteger('user_id');
            $t->date('day');
            $t->string('kind', 16);
            $t->bigInteger('amount');
            $t->string('reason', 16);
            $t->timestampTz('created_at')->nullable();

            $t->unique(['habit_id', 'day', 'reason'], 'uq_habit_reward_habit_day_reason');
            $t->index(['user_id', 'habit_id'], 'idx_habit_reward_user_habit');
            $t->foreign('habit_id')->references('id')->on('habits')->cascadeOnDelete();
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('habit_reward_entries');
        Schema::dropIfExists('habit_checkins');
        Schema::dropIfExists('habits');
    }
};
