<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * `comments.private_user_id`: the one person who may read this comment, or NULL
 * for an ordinary one (D1 of dev-docs/2026-11-10-personal-notes-on-a-task.md).
 * Written once at creation, never updated. No RLS work: the table already has it.
 *
 * ⚠️ A USER ID, NOT A BOOLEAN BESIDE `user_id`. `user_id` is nulled when an
 * account closes; a boolean would leave a note nobody can ever read. This one
 * cascades, so erasing the person erases the notes.
 *
 * ⚠️ `…user…` IN THE NAME IS LOAD-BEARING: `PurgeMapGuardTest::personColumns()`
 * only asks `cascadedFromUsers()` about columns it recognises by name.
 *
 * No index: every read reaches these rows through `task_id`.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('comments', function (Blueprint $t): void {
            $t->foreignId('private_user_id')->nullable()->constrained('users')->cascadeOnDelete();
        });
    }

    public function down(): void
    {
        Schema::table('comments', function (Blueprint $t): void {
            $t->dropConstrainedForeignId('private_user_id');
        });
    }
};
