<?php

use App\Models\Attachment;
use App\Support\Tenancy\TenantContext;
use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Schema;

/**
 * A file belongs to a task OR a note — A0 of
 * dev-docs/2026-10-02-notes-bigger-items.md (D1).
 *
 * ⚠️ NO CASCADE ON `note_id`: a row can never name a purged note, so
 * `TaskPurgeService::purgeNoteIds()` has to settle a note's files (re-home or
 * delete) before its row can go. No file moves on disk.
 *
 * ⚠️ IDEMPOTENT, every step checks first: the backfill only touches rows that
 * still have a `task_id`, so a second run moves nothing.
 *
 * ⚠️ NO LONG LOCK: outside a transaction ($withinTransaction), constraints
 * added NOT VALID then validated (VALIDATE takes no exclusive lock), the index
 * built CONCURRENTLY, and the backfill's updates commit one by one. A crash
 * half-way is re-run from the top.
 *
 * ⚠️ THE BACKFILL RUNS PER TENANT, THROUGH `TenantContext::eachTenant()`, for
 * the reason `create_task_reminders` gives: under FORCE a context-less UPDATE
 * matches nothing and reports success.
 */
return new class extends Migration
{
    public $withinTransaction = false;

    public function up(): void
    {
        if (!Schema::hasColumn('attachments', 'note_id')) {
            DB::statement('ALTER TABLE attachments ADD COLUMN note_id bigint NULL');
        }

        DB::statement('ALTER TABLE attachments ALTER COLUMN task_id DROP NOT NULL');

        $this->constraint('attachments_note_id_foreign', 'FOREIGN KEY (note_id) REFERENCES notes(id)');
        $this->constraint('attachments_one_owner', 'CHECK ((task_id IS NULL) <> (note_id IS NULL))');
        $this->constraint('attachments_note_file_has_no_comment', 'CHECK (note_id IS NULL OR comment_id IS NULL)');

        // ⚠️ A FAILED CONCURRENT BUILD LEAVES AN INVALID INDEX that IF NOT
        // EXISTS would then skip for ever; drop it so the re-run builds it.
        $invalid = DB::selectOne(
            "SELECT 1 AS one FROM pg_index i JOIN pg_class c ON c.oid = i.indexrelid "
            . "WHERE c.relname = 'idx_attachments_tenant_note' AND NOT i.indisvalid"
        );

        if ($invalid !== null) {
            DB::statement('DROP INDEX CONCURRENTLY IF EXISTS idx_attachments_tenant_note');
        }

        DB::statement('CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_attachments_tenant_note ON attachments (tenant_id, note_id)');

        TenantContext::eachTenant(function (object $tenant): void {
            $this->backfill((int) $tenant->id);
        });
    }

    /**
     * ⚠️ A NOTE FILE GOES BACK TO THE TASK WHOSE FOLDER HOLDS IT (a re-homed
     * file's new note names a different task, or none), where that task still
     * exists, and
     * the NOT NULL then fails loudly for any that cannot — a file is never
     * dropped to make a rollback pass.
     */
    public function down(): void
    {
        if (!Schema::hasColumn('attachments', 'note_id')) {
            return;
        }

        TenantContext::eachTenant(function (): void {
            DB::statement(
                "UPDATE attachments a SET task_id = t.id, note_id = NULL FROM tasks t "
                . "WHERE a.note_id IS NOT NULL AND t.id = substring(a.storage_path from '^tasks/([0-9]+)/')::bigint"
            );
        });

        DB::statement('ALTER TABLE attachments DROP CONSTRAINT IF EXISTS attachments_one_owner');
        DB::statement('ALTER TABLE attachments DROP CONSTRAINT IF EXISTS attachments_note_file_has_no_comment');
        DB::statement('ALTER TABLE attachments DROP CONSTRAINT IF EXISTS attachments_note_id_foreign');
        DB::statement('DROP INDEX IF EXISTS idx_attachments_tenant_note');
        DB::statement('ALTER TABLE attachments ALTER COLUMN task_id SET NOT NULL');
        DB::statement('ALTER TABLE attachments DROP COLUMN note_id');
    }

    private function constraint(string $name, string $definition): void
    {
        $exists = DB::selectOne('SELECT 1 AS one FROM pg_constraint WHERE conname = ?', [$name]);

        if ($exists === null) {
            DB::statement("ALTER TABLE attachments ADD CONSTRAINT {$name} {$definition} NOT VALID");
        }

        DB::statement("ALTER TABLE attachments VALIDATE CONSTRAINT {$name}");
    }

    /**
     * Every pre-fix conversion in the active tenant: the binned task's files go
     * to ONE note — live first, then the highest id, because convert → restore
     * → convert leaves two — by the same rule `fromTask()` applies. ⚠️ ONLY
     * WHEN THE BINNING WAS THE CONVERSION: a task converted, restored and later
     * deleted plainly is in the bin as a task, and its files stay with it. The
     * conversion bins the task in the same request that creates the note. No body
     * changes. Notes whose task is already purged and whose body names a file
     * that no longer exists are counted in the log; nothing can bring those back.
     */
    private function backfill(int $tenantId): void
    {
        $pairs = DB::select(
            'SELECT DISTINCT ON (n.converted_from_task_id) n.id, n.converted_from_task_id AS task_id, n.body '
            . 'FROM notes n JOIN tasks t ON t.id = n.converted_from_task_id AND t.deleted_at IS NOT NULL '
            . "AND t.deleted_at BETWEEN n.created_at - interval '1 minute' AND n.created_at + interval '10 minutes' "
            . 'ORDER BY n.converted_from_task_id, (n.deleted_at IS NULL) DESC, n.id DESC'
        );

        $moved = 0;

        foreach ($pairs as $pair) {
            $moved += Attachment::goingWithNote((int) $pair->task_id, (string) $pair->body)
                ->update(['task_id' => null, 'note_id' => (int) $pair->id, 'comment_id' => null]);
        }

        $missing = 0;

        $orphans = DB::table('notes')
            ->whereNotNull('converted_from_task_id')
            ->whereNotExists(fn ($q) => $q->from('tasks')->whereColumn('tasks.id', 'notes.converted_from_task_id'))
            ->get(['body']);

        foreach ($orphans as $note) {
            $named = Attachment::namedIn((string) $note->body);

            if ($named !== [] && DB::table('attachments')->whereIn('id', $named)->count() < count($named)) {
                $missing++;
            }
        }

        if ($moved > 0 || $missing > 0) {
            Log::warning(sprintf(
                'Note files backfill, workspace #%d: %d file(s) moved to their note; %d converted note(s) name a file whose task was already purged.',
                $tenantId,
                $moved,
                $missing
            ));
        }
    }
};
