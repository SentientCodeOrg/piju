<?php

namespace App\Services\Api\Commands;

use App\Models\Note;
use App\Services\Api\CommandFailed;
use App\Services\Api\TaskCommand;
use App\Services\Collab\CollabDocs;
use App\Services\TaskNoteService;
use Illuminate\Database\Eloquent\ModelNotFoundException;
use Illuminate\Support\Facades\DB;

/**
 * `note.update` — rewrite one.
 *
 * ⚠️ ONLY THE FIELDS THE COMMAND ACTUALLY CARRIED, AND THE DISTINCTION IS THE
 * WHOLE HANDLER. {@see TaskNoteService::update()} reads its attributes with
 * `array_key_exists`, so an ABSENT `folder_id` leaves the note on its shelf
 * while an explicit `null` unfiles it — and `NoteController::writtenFields()`
 * exists on the web for exactly this reason: building the full three-key shape
 * from `validated()` turned every autosave of a body into "title: '', folder:
 * none", which renamed the note to the product's word for an untitled one and
 * tipped it off its shelf. `sometimes` in {@see rules()} is how that is said
 * here: Laravel leaves a key it never saw out of `validated()`, so the array
 * this handler forwards has the same keys the client sent and no others.
 *
 * ⚠️ A BODY CONFLICT FORKS, NOTHING ELSE CONFLICTS. An optional `base: {body}`
 * is the body the client last knew the server held; when the stored body has
 * moved past it, {@see TaskNoteService::save()} leaves the note alone and
 * writes the client's text as a new note, answered as `forked` (plus `theirs`,
 * the original as it stands). Title, shelf and colour stay last-write-wins, and
 * a command with no `base` is exactly that for every field. Replay-safe: the
 * values are absolute, and a fork's copy carries a deterministic
 * `client_token`, so a replayed batch answers the same copy.
 *
 * ⚠️ RESOLVED THROUGH `Note::visibleTo()` AND NEVER `find()` — withTrashed
 * only when a `base` came, so a note somebody else binned can fork. An
 * invisible note is a 404 rather than a 403, and {@see TaskCommand::space()}
 * is what moves the active tenant onto the note's board. The write
 * right itself is asked once, inside `TaskNoteService::assertCanWrite()`, and
 * never re-asked here — see {@see TaskCommand}'s own docblock on why a handler
 * that adds a check is asking the same question twice.
 *
 * @package App\Services\Api\Commands
 */
final class UpdateNote extends TaskCommand
{
    /** The fields a client may rewrite, in the order the service reads them. */
    private const WRITABLE = ['title', 'body', 'folder_id', 'postit_colour'];

    /**
     * @return array<string, mixed>
     */
    public function rules(): array
    {
        return [
            'note_id' => ['required', 'integer'],
            // ⚠️ `sometimes` ON ALL FOUR, which is what keeps an absent key
            // absent all the way into the service. `nullable` beside it is the
            // other half: a key that IS sent may be null, and null means
            // something — an empty title, an empty body, an unfiled note, a
            // colour cleared back to the reader's own default.
            'title' => ['sometimes', 'nullable', 'string', 'max:200'],
            'body' => ['sometimes', 'nullable', 'string', 'max:100000'],
            'folder_id' => ['sometimes', 'nullable', 'integer'],
            'postit_colour' => ['sometimes', 'nullable', 'string', 'in:' . implode(',', \App\Services\AppearancePreference::postitColours())],
            // ⚠️ LISTED, OR `validated()` DROPS IT and every save is last-write-wins.
            'base' => ['sometimes', 'array'],
            'base.body' => ['sometimes', 'nullable', 'string', 'max:100000'],
            // A save after leaving a live room while disconnected: always a fork
            // unless the note already says it (TaskNoteService::save()).
            'fork' => ['sometimes', 'boolean'],
        ];
    }

    /**
     * @param array<string, mixed> $args
     * @param int $actorId
     * @return array<string, mixed>
     * @throws CommandFailed 404 `not_found` for a note this actor cannot see.
     */
    public function handle(array $args, int $actorId): array
    {
        $base = isset($args['base']) && is_array($args['base']) && array_key_exists('body', $args['base'])
            ? (string) ($args['base']['body'] ?? '')
            : null;

        $fork = !empty($args['fork']);

        if ($base === null && !$fork) {
            $note = $this->note((int) $args['note_id'], $actorId);
        } else {
            $note = Note::withTrashed()->visibleTo($actorId)->find((int) $args['note_id'])
                ?? throw CommandFailed::notFound();
            $this->space((int) $note->space_id, $actorId);
        }

        $fields = [];

        foreach (self::WRITABLE as $field) {
            if (!array_key_exists($field, $args)) {
                continue;
            }

            // `folder_id` and `postit_colour` are forwarded raw — the first is
            // read by `folderFor()`, which refuses a shelf on another board and
            // reads anything non-numeric as unfiled; the second is `null` for
            // "back to the reader's own default", which a string cast would
            // turn into an empty string and the service would then reject.
            // `title`/`body` are cast the way the web casts them, so a null
            // title is the product's word for an untitled note rather than a
            // TypeError inside `cleanTitle()`.
            $fields[$field] = in_array($field, ['folder_id', 'postit_colour'], true)
                ? $args[$field]
                : (string) ($args[$field] ?? '');
        }

        // One transaction, for the reason `CreateNote` gives: the service
        // writes the row, the backlinks index and the timeline row, and the
        // web controller wraps this same call for the same reason. save()'s
        // row lock needs it too.
        // As the web save does: the room may hold a fork's text unstored; asked outside the transaction.
        if ($fork && array_key_exists('body', $fields)) {
            app(CollabDocs::class)->flush($note);
        }

        try {
            ['note' => $saved, 'forked' => $copy] = DB::transaction(
                fn () => app(TaskNoteService::class)->save($note, $fields, $base, $actorId, $fork)
            );
        } catch (ModelNotFoundException) {
            throw CommandFailed::notFound();
        }

        if ($copy !== null) {
            $this->logFork('note', (int) $saved->id, $actorId, $fork);
        }

        return [
            'note_id' => (int) $saved->id,
            'space_id' => (int) $saved->space_id,
            'folder_id' => $saved->folder_id === null ? null : (int) $saved->folder_id,
            'title' => (string) $saved->title,
            'postit_colour' => $saved->postit_colour,
            'updated_at' => $saved->updated_at?->toIso8601String(),
            // The copy the writer's text went to, and the original as it now
            // stands (null when it is in the bin). Both null when nothing forked.
            'forked' => $copy === null ? null : [
                'note_id' => (int) $copy->id,
                'title' => (string) $copy->title,
                'folder_id' => $copy->folder_id === null ? null : (int) $copy->folder_id,
            ],
            'theirs' => $copy === null || $saved->trashed() ? null : [
                'title' => (string) $saved->title,
                'body' => (string) ($saved->body ?? ''),
            ],
        ];
    }
}
