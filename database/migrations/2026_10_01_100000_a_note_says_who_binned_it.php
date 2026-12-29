<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Who binned a note — `tasks.deleted_by`'s twin.
 *
 * Read by {@see \App\Services\TaskNoteService::save()}: a save carrying a
 * `base` onto a note SOMEBODY ELSE binned while the writer typed forks the
 * writer's text into a copy rather than answering 404 and losing it. A note
 * binned before this column existed keeps NULL and answers 404, as before.
 *
 * Names a person, so it is in `TaskPurgeService::USER_NAMED_COLUMNS['notes']`.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('notes', function (Blueprint $t): void {
            $t->bigInteger('deleted_by')->nullable();
        });
    }

    public function down(): void
    {
        Schema::table('notes', function (Blueprint $t): void {
            $t->dropColumn('deleted_by');
        });
    }
};
