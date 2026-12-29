<?php

namespace App\Services\Api\Commands;

use App\Services\Api\TaskCommand;
use App\Services\TaskNoteService;
use Illuminate\Support\Facades\DB;

/**
 * `note.create` — write a new page of a board's shared knowledge.
 *
 * ⚠️ THE SIXTH PREFIX, AND THE FIRST ONE WHOSE SERVER HALF DID NOT ALREADY
 * EXIST. `space.`, `comment.`, `block.` and `attachment.` each arrived because
 * the sync feed was already sending the rows and the client could change none
 * of them; `notes` and `note_folders` have been in that feed since Phase 6 and
 * every client that reads them has been a reader. This is the verb.
 *
 * ⚠️ IDEMPOTENT THROUGH `client_token`, THE {@see CreateTask} WAY RATHER THAN
 * THE {@see CreateComment} WAY. `uq_notes_client_token` is global, exactly as
 * `tasks.client_token` is, and {@see TaskNoteService::create()} already checks
 * it before the insert AND catches the unique violation on the race — so a
 * replayed batch answers with the note the first attempt wrote. The token stays
 * `nullable` for `CreateTask`'s reason: a note written twice is a duplicate a
 * reader can see and delete, not an unreadable thread, and the web composer
 * creates plenty of notes with no token to lose.
 *
 * ⚠️ IT MINTS A NOTE AND THEREFORE CANNOT CARRY A `temp_id`.
 * {@see TaskCommand::mintsTask()} stays `false`, which is what
 * {@see \App\Http\Controllers\Api\TaskCommandController::store()} refuses a
 * `temp_id` on (`api.batch_temp_id_not_minting`) — `TempIdMap` binds a TASK's
 * id and nothing else. The id of a note this command made comes back in this
 * command's OWN answer as `note_id`, the way `block.create` answers `block_id`
 * and `comment.create` answers `comment_id`, and a client that queued an edit
 * against its own local id rewrites that edit when it settles. So a batch
 * carrying `note.create` followed by `note.update` of the same note is not a
 * shape this protocol can express, and the client is expected to send the
 * create alone; see `packages/core/store/queue.ts`'s `claim()`.
 *
 * ⚠️ `folder_id` AND NOT `folder_new`. The web composer can invent a shelf on
 * its way in — one gesture, two rows, which is why `NoteController::store()`
 * wraps the pair in a transaction. A queued client has no id for a folder it
 * has not created, and inventing one here would be a second minting story for
 * a table whose whole set the feed replaces on every pull. A note is filed
 * against a folder that already exists, or nowhere;
 * {@see TaskNoteService::folderFor()} refuses an id from another board.
 *
 * ⚠️ NOTHING IS SANITISED HERE AND THAT IS NOT AN OMISSION. A note's body is
 * stored as the Markdown somebody typed and made safe where it is rendered, by
 * {@see \App\Services\TaskMarkdown} — `html_input: strip`,
 * `allow_unsafe_links: false` — which is the same bargain a task description
 * and a comment already take. A handler that stripped at write time would be a
 * second, differently-spelled boundary for the same prose.
 *
 * @package App\Services\Api\Commands
 */
final class CreateNote extends TaskCommand
{
    /**
     * The web's own {@see \App\Http\Requests\NoteRequest} rules, minus
     * `folder_new`. The ceilings are the columns': 200 for the title, and a
     * body deliberately roomy enough to paste a meeting into.
     *
     * ⚠️ `client_token` IS `max:255` AND NOT `max:64`, which is the web's
     * decision and not a slip. {@see TaskNoteService::clientToken()} CUTS to
     * the column rather than refusing; a 422 would lose a note over the length
     * of an opaque string the client minted.
     *
     * @return array<string, mixed>
     */
    public function rules(): array
    {
        return [
            'space_id' => ['required', 'integer'],
            'title' => ['nullable', 'string', 'max:200'],
            'body' => ['nullable', 'string', 'max:100000'],
            'folder_id' => ['nullable', 'integer'],
            'client_token' => ['nullable', 'string', 'max:255'],
            // The day this note is the daily note OF: a personal board only, and a
            // day that already has a note answers that note (`existing`).
            'journal_day' => ['nullable', 'date_format:Y-m-d'],
        ];
    }

    /**
     * ⚠️ NONE, AND THE EMPTY LIST IS THE DECISION. A note names no task —
     * `space_id` names a BOARD and `folder_id` a shelf, neither of which a
     * batch ever mints — so a temp id substituted into either would be a
     * task's local id read as something else. The base class's default says
     * this already; it is restated because `space_id` is the kind of
     * reference a reader of this list expects to find on it.
     *
     * @return array<int, string>
     */
    public function taskRefs(): array
    {
        return [];
    }

    /**
     * @param array<string, mixed> $args
     * @param int $actorId
     * @return array<string, mixed>
     * @throws \App\Services\TaskAccessDenied 404/403 through the controller's
     *         own mapping when the board is invisible or read-only.
     * @throws \App\Services\TaskRuleViolation 422 when `folder_id` names a
     *         shelf on another board.
     */
    public function handle(array $args, int $actorId): array
    {
        // ⚠️ FOR THE TENANT CONTEXT AS MUCH AS FOR THE 404. `notes.tenant_id`
        // takes its value from a Postgres column DEFAULT that reads the
        // session's active tenant (see App\Support\Tenancy\Rls::protect()), so
        // an insert with no context is refused by the policy rather than filed
        // in the wrong workspace — and `space()` is where every write in this
        // API gets it, from the row it is acting on.
        $space = $this->space((int) $args['space_id'], $actorId);

        $attributes = [
            'title' => (string) ($args['title'] ?? ''),
            // ⚠️ PASSED THROUGH UNTOUCHED, INCLUDING ITS ABSENCE, the rule
            // `NoteController::store()` states: the service normalises, and a
            // missing key, an empty string and a non-string are all "no
            // token" — which is the one thing an empty string must not become
            // a valid one of.
            'folder_id' => $args['folder_id'] ?? null,
            'client_token' => $args['client_token'] ?? null,
            'journal_day' => $args['journal_day'] ?? null,
        ];

        // ⚠️ THE `body` KEY ONLY WHEN IT WAS SENT: a day note seeds its template from an
        // ABSENT body, and `''` means "start empty".
        if (array_key_exists('body', $args)) {
            $attributes['body'] = (string) $args['body'];
        }

        // ⚠️ ONE TRANSACTION, THE SHAPE `NoteController::store()` ALREADY HAS.
        // The service writes the note, then the backlinks index, then the
        // board's timeline row, and its own idempotent-retry path returns
        // early on `client_token`, so a failure AFTER the insert would leave
        // that note's backlinks unbuilt for ever: the replay finds the token,
        // hands back the row and never reaches the index again.
        $note = DB::transaction(fn () => app(TaskNoteService::class)->create((int) $space->id, $attributes, $actorId));

        return [
            'note_id' => (int) $note->id,
            // The day already had a note another create made: nothing was written. A replay of this token is not that.
            'existing' => $note->foundForDay,
            'space_id' => (int) $note->space_id,
            'folder_id' => $note->folder_id === null ? null : (int) $note->folder_id,
            'title' => (string) $note->title,
            'updated_at' => $note->updated_at?->toIso8601String(),
        ];
    }
}
