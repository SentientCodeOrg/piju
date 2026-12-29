<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * Folders hold folders, three levels deep — D4 of
 * dev-docs/2026-10-02-notes-bigger-items.md.
 *
 * ⚠️ NO FOREIGN KEY ON `parent_id`, `notes.folder_id`'s own rule:
 * {@see \App\Services\TaskNoteService::deleteFolder()} lifts the children
 * before the row goes, and a parent that is somehow not there reads as top
 * level ({@see \App\Models\NoteFolder::depthFirst()}).
 *
 * ⚠️ NAMES ARE UNIQUE AMONG SIBLINGS: `NULLS NOT DISTINCT` (PostgreSQL 15+),
 * or two top-level shelves with one name would both pass, NULL never being
 * equal to NULL. Cousins may share a name.
 */
return new class extends Migration
{
    public function up(): void
    {
        if (!Schema::hasColumn('note_folders', 'parent_id')) {
            DB::statement('ALTER TABLE note_folders ADD COLUMN parent_id bigint NULL');
        }

        DB::statement('ALTER TABLE note_folders DROP CONSTRAINT IF EXISTS uq_note_folder_name');
        DB::statement('DROP INDEX IF EXISTS uq_note_folder_name');
        DB::statement('CREATE UNIQUE INDEX uq_note_folder_name ON note_folders (space_id, parent_id, name) NULLS NOT DISTINCT');
        // The subtree walks (`NoteFolder::subtreeSql()`) join on it.
        DB::statement('CREATE INDEX IF NOT EXISTS idx_note_folders_parent ON note_folders (parent_id)');
    }

    public function down(): void
    {
        DB::statement('DROP INDEX IF EXISTS uq_note_folder_name');
        DB::statement('DROP INDEX IF EXISTS idx_note_folders_parent');
        DB::statement('ALTER TABLE note_folders DROP COLUMN parent_id');
        DB::statement('ALTER TABLE note_folders ADD CONSTRAINT uq_note_folder_name UNIQUE (space_id, name)');
    }
};
