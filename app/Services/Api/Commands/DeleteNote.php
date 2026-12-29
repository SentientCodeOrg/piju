<?php

namespace App\Services\Api\Commands;

use App\Services\Api\CommandFailed;
use App\Services\Api\TaskCommand;
use App\Services\TaskNoteService;

/**
 * `note.delete` — bin one.
 *
 * ⚠️ SOFT, AND WITH NO WAY BACK ON SCREEN. {@see TaskNoteService::delete()}
 * writes `deleted_at` and nothing else; the product's bin lists TASKS and
 * restores them into a section, and a note has neither. That is the web's
 * behaviour, stated in its known gaps rather than half-built, and this command
 * takes it unchanged rather than inventing a restore the browser does not have.
 *
 * ⚠️ REPLAY-SAFE THE WAY {@see DeleteTask} AND {@see DeleteAttachment} ARE, AND
 * NOT BY ORDINARY IDEMPOTENCE. The first application soft-deletes the row; a
 * second can no longer find it through `Note::visibleTo()`, which does not
 * include trashed rows, so it answers 404 rather than deleting anything twice
 * or recording a second `deleted` event. Nothing is destroyed twice, but the
 * second answer is not the first one repeated — spelled out here rather than
 * left to read as an ordinary retry, because an outbox replaying a whole batch
 * will meet it.
 *
 * ⚠️ AND THE FEED TELLS EVERY OTHER DEVICE. `notes` walks incrementally, so a
 * row that merely stopped appearing would be indistinguishable from one nobody
 * touched — `TaskSyncFeed` answers that with the `note` tombstone bucket, which
 * this command's soft delete lands in with no work here.
 *
 * @package App\Services\Api\Commands
 */
final class DeleteNote extends TaskCommand
{
    /**
     * @return array<string, mixed>
     */
    public function rules(): array
    {
        return [
            'note_id' => ['required', 'integer'],
        ];
    }

    /**
     * @param array<string, mixed> $args
     * @param int $actorId
     * @return array<string, mixed>
     * @throws CommandFailed 404 `not_found` for a note this actor cannot see,
     *         including one an earlier application of this same command binned.
     */
    public function handle(array $args, int $actorId): array
    {
        $note = $this->note((int) $args['note_id'], $actorId);
        $spaceId = (int) $note->space_id;

        app(TaskNoteService::class)->delete($note, $actorId);

        return [
            'note_id' => (int) $note->id,
            'space_id' => $spaceId,
        ];
    }
}
