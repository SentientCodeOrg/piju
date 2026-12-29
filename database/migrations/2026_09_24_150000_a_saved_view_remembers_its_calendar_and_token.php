<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * `saved_views.mode` — the calendar window a saved arrangement keeps, only
 * when `view = 'calendar'` ({@see \App\Services\TaskSavedViewService::mode()});
 * every other view leaves it null, today's behaviour unchanged.
 *
 * `saved_views.client_token` — `view.create`'s replay guard, as
 * `habits.client_token` is `habit.create`'s (see
 * `2026_09_24_140000_a_habit_remembers_its_client_token.php`): a retried
 * create answers with the view it already made. Globally unique (the schema
 * convention — a replay survives a workspace switch), null for a view made
 * on the web.
 *
 * `saved_views` is already `Rls::protect()`ed, and neither column names a
 * person, so no purge-map change.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('saved_views', function (Blueprint $t): void {
            $t->string('mode', 8)->nullable();
            $t->string('client_token', 64)->nullable();
            $t->unique(['client_token'], 'uq_saved_views_client_token');
        });
    }

    public function down(): void
    {
        Schema::table('saved_views', function (Blueprint $t): void {
            $t->dropUnique('uq_saved_views_client_token');
            $t->dropColumn(['mode', 'client_token']);
        });
    }
};
