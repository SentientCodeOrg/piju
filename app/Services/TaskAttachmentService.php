<?php

namespace App\Services;

use App\Contracts\HostFileStore;
use App\Contracts\HostFileStoreException;
use App\Jobs\ConvertAttachmentToPdf;
use App\Models\Note;
use App\Models\Task;
use App\Models\Attachment;
use App\Models\SpaceMember;
use App\Support\Tenancy\TenantContext;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\DB;
use RuntimeException;
use Throwable;

/**
 * Store and locate files attached to tasks.
 *
 * Files live under `tasks/{task}/{filename}` on the `local` disk, which roots
 * at storage/app/private since this project ships no config/filesystems.php to
 * move it. The path is always task-prefixed, so no filename can traverse into
 * another task's directory.
 *
 * Modelled on {@see \App\Services\Ticketing\TicketAttachmentService}, which
 * solves the same problem for tickets.
 *
 * ⚠️ Storing is gated here. SERVING is not — the download route must check the
 * task's space before it streams anything, because a stored file is readable by
 * anyone who can guess a path otherwise. That is leak surface #5, and a signed
 * URL does not close it.
 *
 * @package App\Services
 */
class TaskAttachmentService
{
    /**
     * Longest stored filename, matching the column and the old `sanitizeFilename()` cap.
     */
    private const MAX_NAME_LENGTH = 180;

    /**
     * How many `-1`, `-2` … names to try before giving up on one upload.
     *
     * A ceiling rather than a loop that cannot end: 200 files of one name on
     * one task is not a case to serve, it is a sign something is retrying.
     */
    private const MAX_NAME_ATTEMPTS = 200;

    /**
     * @param TaskAccessService $access
     * @param TaskEventRecorder $events
     * @param AttachmentDocumentConverter $converter
     * @param AttachmentArchiveLister $archives
     * @param TaskLiveBroadcaster $live Told when a file arrives or goes, so an
     *        open drawer somewhere else re-fetches the task — see
     *        {@see TaskLiveBroadcaster::touchTask()} for why every board the
     *        task is on hears about it and not just its home one.
     *        ⚠️ INJECTED, NEVER `new`ed OR RESOLVED AT THE CALL SITE. It is a
     *        singleton that COLLECTS touches and flushes when the request ends
     *        — a second instance would gather them and be thrown away with them
     *        still in it, which is a broadcaster that silently sends nothing.
     */
    public function __construct(
        private readonly TaskAccessService $access,
        private readonly TaskEventRecorder $events,
        private readonly AttachmentDocumentConverter $converter,
        private readonly AttachmentArchiveLister $archives,
        private readonly TaskLiveBroadcaster $live
    ) {
    }

    /**
     * Validate and store an uploaded file.
     *
     * Attaching needs the commenter role, not the editor one: contributing
     * evidence to somebody else's task is the same kind of act as saying
     * something about it.
     *
     * @param Task $task
     * @param UploadedFile $file
     * @param int $actorId
     * @return Attachment
     * @throws TaskAccessDenied
     * @throws RuntimeException When the file is too large or of a blocked type.
     */
    public function store(Task $task, UploadedFile $file, int $actorId): Attachment
    {
        $spaceId = (int) $task->space_id;

        if (!$this->access->canViewTask($task, $actorId)) {
            throw TaskAccessDenied::invisible($spaceId, $actorId);
        }

        if (!$this->access->canCommentTask($task, $actorId)) {
            throw TaskAccessDenied::needsRole($spaceId, $actorId, SpaceMember::ROLE_COMMENTER);
        }

        $attachment = $this->writeFile($file, sprintf('tasks/%d', (int) $task->id), ['task_id' => (int) $task->id], $actorId);

        // ⚠️ THE MOMENT THE ROW EXISTS, AND BEFORE THE SIDE EFFECTS. Nothing
        // here is inside a transaction, so a throw from the timeline recorder
        // or the preview warm-up below would otherwise 500 the request with the
        // file already stored and every other reader's drawer left stale until
        // they reloaded. It costs nothing to be early: the broadcaster COLLECTS
        // and flushes when the request ends.
        //
        // ⚠️ NOT FROM {@see duplicateTo()}. Its target task was created earlier
        // in the same unit of work, so `Task::created` has already touched that
        // board and the broadcaster collects both into one message either way —
        // pinned by AttachmentLiveBroadcastTest.
        $this->live->touchTask($task);

        $this->events->attached($task, $actorId, (int) $attachment->id, (string) $attachment->original_name);

        $this->warmPreview($attachment);

        return $attachment;
    }

    /**
     * Store a file in a note's own folder, `notes/{note}/…` — a note has no
     * files block, so the editor puts what this returns into the prose.
     *
     * Editor rights on the note's board ({@see TaskNoteService}'s
     * `assertCanWrite` rule): a note's words are the board's, and a file in
     * them is words.
     *
     * @param Note $note
     * @param UploadedFile $file
     * @param int $actorId
     * @return Attachment
     * @throws TaskAccessDenied
     * @throws RuntimeException When the file is too large or of a blocked type.
     */
    public function storeOnNote(Note $note, UploadedFile $file, int $actorId): Attachment
    {
        $this->assertCanEditNote($note, $actorId);

        $attachment = $this->writeFile($file, sprintf('notes/%d', (int) $note->id), ['note_id' => (int) $note->id], $actorId);

        $this->warmPreview($attachment);

        return $attachment;
    }

    /**
     * Validate, place and record one upload under `$directory`.
     *
     * @param UploadedFile $file
     * @param string $directory Relative to the `local` disk.
     * @param array<string, int> $owner `['task_id' => …]` or `['note_id' => …]`.
     * @param int $actorId
     * @return Attachment
     * @throws RuntimeException
     */
    private function writeFile(UploadedFile $file, string $directory, array $owner, int $actorId): Attachment
    {
        $originalName = $file->getClientOriginalName();
        $this->validateBasics($originalName, (int) $file->getSize());
        $this->assertQuotaRoom((int) $file->getSize());

        $relativePath = $this->reserveUniquePath($directory, $this->sanitizeFilename($originalName));

        // ⚠️ EVERYTHING AFTER THE RESERVATION IS GUARDED. reserveUniquePath()
        // has already created an empty file to claim the name, so a failure
        // between here and the row would leave bytes nothing points at AND burn
        // the name — the next upload of receipt.pdf would silently become
        // receipt-1.pdf with no receipt.pdf in sight.
        try {
            // ⚠️ The empty path is checked separately: PHP 8 raises a
            // ValueError from `fopen('')` rather than returning false, and an
            // upload whose temp file has already been swept — a tmp cleaner, a
            // slow request — would surface as a 500 instead of the 422 the
            // drawer knows how to show.
            $realPath = (string) $file->getRealPath();

            if ($realPath === '' || !is_file($realPath)) {
                throw new RuntimeException(__('app.attachment_unreadable'));
            }

            $stream = fopen($realPath, 'rb');

            if ($stream === false) {
                throw new RuntimeException(__('app.attachment_unreadable'));
            }

            try {
                $this->files()->put($relativePath, $stream);
            } finally {
                if (is_resource($stream)) {
                    fclose($stream);
                }
            }

            return Attachment::create($owner + [
                'filename' => basename($relativePath),
                'original_name' => $originalName,
                'mime_type' => $file->getClientMimeType() ?: null,
                'size_bytes' => (int) $file->getSize(),
                'storage_path' => $relativePath,
                'sha256' => hash_file('sha256', $this->files()->path($relativePath)) ?: null,
                'uploaded_by' => $actorId,
                'created_at' => now(),
            ]);
        } catch (Throwable $e) {
            $this->files()->delete($relativePath);

            throw $e;
        }
    }

    /**
     * Copy a file onto another task.
     *
     * ⚠️ A REAL COPY, never a second row pointing at the same path.
     * {@see self::delete()} deletes the file a row names, so two rows sharing
     * one would make removing a file from a duplicated task remove it from the
     * task it was copied from.
     *
     * ⚠️ NO PERMISSION CHECK, and that is deliberate — this is not an entry
     * point. The one caller is {@see SectionDuplicator}, which has already
     * asserted the actor's edit right on BOTH boards; asking again here would
     * be the same question with a worse answer, since the target task is one
     * this request has only just created.
     *
     * ⚠️ IT RETURNS NULL RATHER THAN THROWING when the source file has gone or
     * the copy cannot be written. The rows this belongs to are already
     * committed, and one unreadable file is not a reason to tell the reader the
     * whole duplicate failed — see the caller.
     *
     * ⚠️ OR ONTO A NOTE, into its own `notes/{id}` folder: a duplicated note's
     * body names its files by id, and a link to the ORIGINAL's file would 404 for
     * the copy's readers the moment the original is binned or moved away.
     *
     * @param Attachment $source
     * @param Task|Note $target
     * @param int $actorId
     * @return Attachment|null Null when the file could not be copied.
     */
    public function duplicateTo(Attachment $source, Task|Note $target, int $actorId): ?Attachment
    {
        $owner = $target instanceof Note ? 'note_id' : 'task_id';

        if (!$this->files()->exists($source->storage_path)) {
            return null;
        }

        $sanitized = $this->sanitizeFilename((string) $source->original_name);

        try {
            $this->assertQuotaRoom((int) $source->size_bytes);
            $relativePath = $this->reserveUniquePath(sprintf($target instanceof Note ? 'notes/%d' : 'tasks/%d', (int) $target->id), $sanitized);
        } catch (Throwable $e) {
            return null;
        }

        try {
            // ⚠️ `put` over the reserved path rather than `copy` onto it: the
            // reservation has already created an empty file to claim the name,
            // and Flysystem's copy refuses a destination that exists.
            $stream = $this->files()->readStream($source->storage_path);

            if ($stream === false || $stream === null) {
                throw new RuntimeException(__('app.attachment_unreadable'));
            }

            try {
                $this->files()->put($relativePath, $stream);
            } finally {
                if (is_resource($stream)) {
                    fclose($stream);
                }
            }
        } catch (Throwable $e) {
            $this->files()->delete($relativePath);

            return null;
        }

        $copy = Attachment::create([
            $owner => (int) $target->id,
            'filename' => basename($relativePath),
            'original_name' => $source->original_name,
            'mime_type' => $source->mime_type,
            'size_bytes' => (int) $source->size_bytes,
            'storage_path' => $relativePath,
            // ⚠️ THE SOURCE'S DIGEST, not a fresh one. The bytes are the same
            // bytes, and re-hashing a file this method has just written is work
            // to arrive at the number already in hand.
            'sha256' => $source->sha256,
            // ⚠️ THE PERSON DUPLICATING, not the original uploader. `uploaded_by`
            // is who put THIS file here, and it is what decides whether somebody
            // may delete it without the editor role.
            'uploaded_by' => $actorId,
            'created_at' => now(),
        ]);

        // ⚠️ THE COPY NEEDS ITS OWN WARM-UP. The cache is keyed on the STORED
        // name, and this file has a new one — `receipt-1.docx` beside the
        // `receipt.docx` it came from — so the source's converted PDF is not
        // this one's, and nothing would be ready for the first reader of the
        // duplicated task.
        $this->warmPreview($copy);

        return $copy;
    }

    /**
     * Queue the PDF conversion for an attachment that will want one.
     *
     * ⚠️ WARMING, NOT PRODUCING. The preview route converts on demand and is
     * correct with this never running — a stopped queue, a worker behind, an
     * instance with no LibreOffice. All it does is move the seconds LibreOffice
     * takes off the reader's first click and onto the write they were already
     * waiting through. Nothing may be written that assumes the cache exists.
     *
     * @param Attachment $attachment
     * @return void
     */
    private function warmPreview(Attachment $attachment): void
    {
        if (!AttachmentPreview::needsConversion((string) $attachment->filename)) {
            return;
        }

        if (!$this->converter->isAvailable()) {
            return;
        }

        // After the commit: a duplicate writes this row inside its transaction,
        // and a worker on its own connection would not find it yet.
        ConvertAttachmentToPdf::dispatch((int) $attachment->id)->afterCommit();
    }

    /**
     * Absolute path for streaming a download.
     *
     * ⚠️ Resolving a path is not permission to read it. The caller must have
     * checked the task's space first.
     *
     * @param Attachment $attachment
     * @return string
     */
    public function absolutePath(Attachment $attachment): string
    {
        return $this->files()->path($attachment->storage_path);
    }

    /**
     * The attachment a caller may read the bytes of, or null.
     *
     * ⚠️ ONE COPY OF THE RULE, BECAUSE TWO ROUTES SERVE THESE BYTES. The web's
     * {@see \App\Http\Controllers\AttachmentController::download()} sits
     * inside the session guard and
     * {@see \App\Http\Controllers\Api\TaskAttachmentController::download()}
     * answers a bearer token; both must resolve through
     * {@see Attachment::visibleTo()} — never `find()` — because module-level
     * access to a private space's file is leak surface #5. Written twice, the
     * two drift and only one of them is ever noticed.
     *
     * ⚠️ AND A MISSING FILE IS THE SAME ANSWER AS A FORBIDDEN ONE. The caller
     * has a 404 to give either way; `response()->download()` handed a path that
     * is not there throws, which is a 500 about somebody else's cleanup.
     *
     * @param int $attachmentId
     * @param int $actorId
     * @return Attachment|null
     */
    public function readableBy(int $attachmentId, int $actorId): ?Attachment
    {
        $found = Attachment::visibleTo($actorId)->find($attachmentId);

        if ($found === null || !is_file($this->absolutePath($found))) {
            return null;
        }

        return $found;
    }

    /**
     * Delete a file and its row.
     *
     * ⚠️ THE TASK, NOT ITS SPACE ID. A task can be on several boards and the
     * rights over it are the union of them; passing one id asked about the
     * board it calls home, so somebody deleting a file they had themselves
     * attached from a shared board was refused whenever the task's home board
     * was one they had no role in.
     *
     * ⚠️ A NOTE'S FILE ASKS THE NOTE'S BOARD — the same uploader-or-editor
     * rule, with the board's rights instead of the task's union.
     *
     * @param Attachment $attachment
     * @param int $actorId
     * @param Task|Note $owner The owning task or note, resolved by the caller.
     * @return void
     * @throws TaskAccessDenied
     */
    public function delete(Attachment $attachment, int $actorId, Task|Note $owner): void
    {
        $spaceId = (int) $owner->space_id;
        $isUploader = $attachment->uploaded_by !== null && (int) $attachment->uploaded_by === $actorId;

        if ($owner instanceof Note) {
            if (!$this->access->canView($spaceId, $actorId)) {
                throw TaskAccessDenied::invisible($spaceId, $actorId);
            }

            if (!$isUploader) {
                $this->assertCanEditNote($owner, $actorId);
            }
        } else {
            if (!$this->access->canViewTask($owner, $actorId)) {
                throw TaskAccessDenied::invisible($spaceId, $actorId);
            }

            if (!$isUploader && !$this->access->canEditTask($owner, $actorId)) {
                throw TaskAccessDenied::needsRole($spaceId, $actorId, SpaceMember::ROLE_EDITOR);
            }
        }

        // ⚠️ EVERY DERIVED PREVIEW GOES TOO — the converted PDF and the
        // rendered archive listing alike. Both are derived from bytes that are
        // about to stop existing, and the stored name they are keyed on can be
        // handed straight back out to the next upload of the same filename,
        // which would then be shown the previous file's contents.
        $this->converter->forget($attachment);
        $this->archives->forget($attachment);

        $this->files()->delete($attachment->storage_path);
        $attachment->delete();

        if ($owner instanceof Task) {
            $this->live->touchTask($owner);
        }
    }

    /**
     * Editor rights on a note's board, or the refusal the controllers answer.
     *
     * @param Note $note
     * @param int $actorId
     * @return void
     * @throws TaskAccessDenied
     */
    private function assertCanEditNote(Note $note, int $actorId): void
    {
        $spaceId = (int) $note->space_id;

        if (!$this->access->canView($spaceId, $actorId)) {
            throw TaskAccessDenied::invisible($spaceId, $actorId);
        }

        if (!$this->access->canEdit($spaceId, $actorId)) {
            throw TaskAccessDenied::needsRole($spaceId, $actorId, SpaceMember::ROLE_EDITOR);
        }
    }

    /**
     * Size and extension checks.
     *
     * @param string $originalName
     * @param int $sizeBytes
     * @return void
     * @throws RuntimeException
     */
    public function validateBasics(string $originalName, int $sizeBytes): void
    {
        $maxMb = (int) config('tasks.attachment_max_mb', 25);

        if ($sizeBytes > $maxMb * 1024 * 1024) {
            throw new RuntimeException(sprintf('Attachment exceeds the %d MB limit.', $maxMb));
        }

        $blocked = array_map('strtolower', (array) config('tasks.attachment_blocked_extensions', [
            'exe', 'bat', 'cmd', 'com', 'scr', 'msi', 'js', 'jar', 'vbs', 'ps1', 'sh', 'php', 'phar',
        ]));

        // Every dot-segment, not just the last: photo.pdf.exe is an executable.
        // ⚠️ AND THE NAME AS IT WILL BE STORED: "evil.exe\u{A0}" has the segment
        // "exe\u{A0}", which is not on the list, but sanitising turns the NBSP into
        // a dash and trims it, leaving evil.exe on disk.
        $segments = array_merge(
            explode('.', mb_strtolower($originalName)),
            explode('.', mb_strtolower($this->sanitizeFilename($originalName)))
        );

        foreach ($segments as $segment) {
            if (in_array($segment, $blocked, true)) {
                throw new RuntimeException(sprintf('Attachments of type .%s are not allowed.', $segment));
            }
        }
    }

    /**
     * Refuse a file that would take the workspace past its storage quota.
     *
     * The workspace is the ACTIVE one — the tenant the row is about to land
     * in, since every caller has already acted in the owner's workspace. Its
     * own `upload_quota_bytes` wins when set; 0 falls back to
     * `tasks.attachment_quota_mb_default`, and 0 there means no limit.
     *
     * ponytail: read-then-write, so two concurrent uploads can each pass and
     * overshoot by one file; a row lock on the tenant if that ever matters.
     *
     * @param int $sizeBytes
     * @return void
     * @throws RuntimeException
     */
    private function assertQuotaRoom(int $sizeBytes): void
    {
        $tenantId = TenantContext::active();
        $quota = (int) DB::table('tenants')->where('id', $tenantId)->value('upload_quota_bytes');

        if ($quota <= 0) {
            $quota = (int) config('tasks.attachment_quota_mb_default', 0) * 1024 * 1024;
        }

        if ($quota <= 0) {
            return;
        }

        $used = (int) Attachment::query()->where('tenant_id', $tenantId)->sum('size_bytes');

        if ($used + $sizeBytes > $quota) {
            throw new RuntimeException(sprintf('This workspace has used its %d MB of attachment storage.', intdiv($quota, 1024 * 1024)));
        }
    }

    /**
     * Claim a path under the task that no other attachment holds.
     *
     * The placement itself lives in {@see UploadedFileStore} — the exclusive
     * create, the directory check and the `-1`, `-2` suffixing were duplicated
     * across three modules and had already drifted apart. What stays here is
     * the task-specific part: the directory, and the translation.
     *
     * ⚠️ The suffix goes BEFORE the extension — `report-1.pdf`, never
     * `report.pdf-1`. {@see AttachmentPreview} reads the type from the stored
     * name's extension, so moving it would turn every second upload of a
     * previewable file into a download with no preview, which is a bug that
     * looks like a design decision. The store guarantees that ordering.
     *
     * @param string $directory `tasks/{id}` or `notes/{id}`.
     * @param string $sanitized A filename already reduced to [A-Za-z0-9._-].
     * @return string Path relative to the `local` disk, reserved and empty.
     * @throws RuntimeException When the directory is unwritable or no free name could be claimed.
     */
    private function reserveUniquePath(string $directory, string $sanitized): string
    {
        try {
            return $this->files()->reservePath(
                $directory,
                $sanitized,
                self::MAX_NAME_ATTEMPTS
            );
        } catch (HostFileStoreException $e) {
            // Retranslated here, not in the store: the store has no business
            // choosing between tasks.*, ticketing.* and bugreport.*.
            throw new RuntimeException(__(
                $e->reason === HostFileStoreException::REASON_UNWRITABLE
                    ? 'app.attachment_storage_unwritable'
                    : 'app.attachment_name_unavailable'
            ));
        }
    }

    /**
     * Reduce a client-supplied filename to something safe to write.
     *
     * @param string $originalName
     * @return string
     */
    private function sanitizeFilename(string $originalName): string
    {
        return $this->files()->sanitize($originalName, self::MAX_NAME_LENGTH);
    }

    /**
     * Where attachments live, as the host provides it.
     *
     * ⚠️ THE TWO NAME LIMITS TRAVEL WITH THE CALLS, not with this object. The
     * store is a shared singleton, so a limit held on it would be inherited by
     * whoever resolved it first — MAX_NAME_LENGTH matches THIS module's column.
     *
     * @return HostFileStore
     */
    private function files(): HostFileStore
    {
        return app(HostFileStore::class);
    }
}
