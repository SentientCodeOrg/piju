<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Motivational quotes on a personal habit — Category C (user_id, orgless).
 *
 * Stock lines reference a stable key in {@see \App\Support\Habits\StockQuotes};
 * custom lines carry the body directly. Cascade with the parent habit.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('habit_quotes', function (Blueprint $t) {
            $t->id();
            $t->bigInteger('habit_id');
            $t->bigInteger('user_id');
            $t->string('source', 16);
            $t->string('stock_key', 64)->nullable();
            $t->text('body');
            $t->boolean('enabled')->default(true);
            $t->bigInteger('position')->default(0);
            $t->timestampsTz();

            $t->index(['habit_id', 'position'], 'idx_habit_quotes_habit_position');
            $t->index('user_id', 'idx_habit_quotes_user');
            $t->foreign('habit_id')->references('id')->on('habits')->cascadeOnDelete();
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('habit_quotes');
    }
};
