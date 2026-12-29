<?php

namespace App\Http\Requests;

use App\Http\Requests\FormRequest;

/**
 * The words a note wears, set from the row's own menu.
 *
 * ⚠️ THE WHOLE SET, EVERY TIME. The menu sends what the note should wear when
 * it closes; an add/remove pair would need the page to know what was there,
 * which is exactly what goes stale while a menu is open. An empty array is "no
 * labels", which is a thing somebody means — so `label_ids` is `present` rather
 * than `required`, because `required` refuses an empty array.
 *
 * ⚠️ `label_ids.*` IS THE HALF THAT MATTERS. Without it the endpoint reached
 * the service with whatever shape it was handed, and `array_map('intval', …)`
 * turns a NESTED array into the integer 1 — so `{"label_ids": [["x"]]}` quietly
 * attached label 1 to the note and logged an array-to-int warning per element.
 * Refused at the edge, which is where the rest of this product refuses things.
 *
 * ⚠️ NOT `exists:task_labels,id`. Which labels are real is one question and
 * which the BOARD may use is another; the second is answered in
 * {@see \App\Services\TaskNoteService::setLabels()}, which drops an id
 * from another board rather than refusing it — a 422 would say "that label
 * exists", and silence says nothing.
 *
 * @package App\Http\Requests
 */
class NoteLabelsRequest extends FormRequest
{
    /**
     * ⚠️ TRUE, UNLIKE ITS TWO SIBLINGS. `NoteRequest` and `NoteFolderRequest`
     * are false because they were written for browser forms; this endpoint has
     * only ever been fetch() — it is fired from a menu over a list that has
     * already drawn the chips, and a redirect would reload the board under the
     * reader's pointer to tell them what they can see.
     *
     * @var bool
     */
    protected bool $respondsWithJson = true;

    /**
     * @return array<string, mixed>
     */
    public function rules(): array
    {
        return [
            'label_ids' => ['present', 'array'],
            // ⚠️ `integer` AND NOT `numeric`: "3abc" is numeric enough for PHP
            // to intval, and an id the caller did not mean is the whole failure
            // this rule closes.
            'label_ids.*' => ['integer'],
        ];
    }
}
