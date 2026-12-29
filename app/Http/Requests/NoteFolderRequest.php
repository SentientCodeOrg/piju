<?php

namespace App\Http\Requests;

use App\Http\Requests\FormRequest;

/**
 * Making or renaming a folder on a board's notes screen.
 *
 * ⚠️ THE NAME IS REQUIRED HERE where a note's title is not. A note with no
 * title is a draft somebody will come back to; a folder with no name is a
 * heading nobody can aim at, and there is nothing under it yet to lose by
 * asking again.
 *
 * @package App\Http\Requests
 */
class NoteFolderRequest extends FormRequest
{
    /**
     * ⚠️ FALSE, like NoteRequest: the notes screen posts real browser forms, so
     * a validation failure has to be a redirect back rather than a JSON body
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
        // ⚠️ AN UPDATE MAY BE A MOVE ALONE (D4): `parent_id` present, null
        // meaning the top level, and no name. A create always needs a name.
        $moving = $this->route('folder') !== null && $this->has('parent_id');

        return [
            'name' => [$moving ? 'sometimes' : 'required', 'string', 'max:120'],
            'parent_id' => ['nullable', 'integer', 'min:1'],
        ];
    }
}
