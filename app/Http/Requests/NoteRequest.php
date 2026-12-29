<?php

namespace App\Http\Requests;

use App\Http\Requests\FormRequest;

/**
 * Writing or rewriting a note.
 *
 * ⚠️ THE TITLE IS OPTIONAL AND THE PROSE IS NOT REQUIRED EITHER. A note is
 * something people start before they know what it is — a heading and nothing
 * under it is a legitimate state to save, and refusing it would lose whichever
 * half was written. {@see \App\Services\TaskNoteService::cleanTitle()}
 * gives an empty title the product's word for one.
 *
 * ⚠️ 200 MATCHES THE COLUMN. Anything longer is cut in the service rather than
 * refused, but a request an order of magnitude over is a bug or a probe, not a
 * long heading.
 *
 * @package App\Http\Requests
 */
class NoteRequest extends FormRequest
{
    /**
     * ⚠️ FALSE, UNLIKE ALMOST EVERY OTHER REQUEST IN THIS PRODUCT. The notes
     * screen posts a real browser form rather than fetch(), so a validation
     * failure has to be a redirect back with the input — a JSON body would be
     * rendered to the reader as text.
     *
     * @var bool
     */
    protected bool $respondsWithJson = false;

    /**
     * @return array<string, mixed>
     */
    public function rules(): array
    {
        return [
            'title' => ['nullable', 'string', 'max:200'],
            // The same ceiling a task's description carries. A note is the
            // thing people paste a meeting into, so it is deliberately roomy.
            'body' => ['nullable', 'string', 'max:100000'],
            // Which shelf. ⚠️ VALIDATED AS A NUMBER HERE AND AS THIS BOARD'S
            // FOLDER IN THE SERVICE — `exists:` would only say the row is
            // somewhere, and the question is whether it is on the board being
            // written to. See TaskNoteService::folderFor().
            'folder_id' => ['nullable', 'integer'],
            // ⚠️ AND A NAME, for the composer's "New folder…". Filing a note
            // somewhere that does not exist yet is one act from the reader's
            // side, and making them leave the note to make the folder first is
            // how a half-written note gets lost.
            'folder_new' => ['nullable', 'string', 'max:120'],
            // The client's idempotency key for ONE create attempt, so a first
            // save that failed in transport after committing can be retried
            // without writing a second note.
            // ⚠️ NOT `max:64` — it is CUT to the column in the service, not
            // refused. A client that mints something longer is still
            // identifying one attempt, and a 422 would lose the note over the
            // length of an opaque string.
            'client_token' => ['nullable', 'string', 'max:255'],
            // The day this note is the daily note OF; create-only (update() reads
            // named fields, never this one). The service refuses a board that is
            // not the writer's own personal one.
            'journal_day' => ['nullable', 'date_format:Y-m-d'],
            // ⚠️ `null` CLEARS IT, BACK TO "THE READER'S OWN DEFAULT" —
            // {@see \App\Services\TaskNoteService::update()} reads it the same
            // way it reads `folder_id`: present and null is a change, absent
            // is untouched.
            'postit_colour' => ['nullable', 'string', 'in:' . implode(',', \App\Services\AppearancePreference::postitColours())],
            // The body the client last knew the server held. A save whose base
            // the stored body has moved past forks into a copy — see
            // TaskNoteService::save(). ⚠️ LISTED, OR `validated()` DROPS IT.
            'base' => ['sometimes', 'array'],
            'base.body' => ['sometimes', 'nullable', 'string', 'max:100000'],
            // A save made after leaving a live room while disconnected: it forks
            // unless the note already says it (TaskNoteService::save()).
            'fork' => ['sometimes', 'boolean'],
        ];
    }
}
