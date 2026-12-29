<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * `habits.client_token` — `habit.create`'s replay guard, as `tasks.client_token`
 * is `task.create`'s: a retried create answers with the habit it already made.
 * Globally unique (the schema convention), null for a habit made on the web.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('habits', function (Blueprint $t): void {
            $t->string('client_token', 64)->nullable();
            $t->unique(['client_token'], 'uq_habits_client_token');
        });
    }

    public function down(): void
    {
        Schema::table('habits', function (Blueprint $t): void {
            $t->dropUnique('uq_habits_client_token');
            $t->dropColumn('client_token');
        });
    }
};
