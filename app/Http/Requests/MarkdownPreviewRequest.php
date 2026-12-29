<?php

namespace App\Http\Requests;

use App\Http\Requests\FormRequest;

/**
 * Text on its way to being shown as it will look.
 *
 * `body` is `present` and nullable: clearing the box is a real state, and the
 * preview for empty text is an empty preview rather than a validation error
 * appearing while somebody deletes a sentence.
 *
 * ⚠️ The ceiling matches what the fields it previews can hold. Without one this
 * is a route that runs a Markdown parser over whatever anybody posts, as often
 * as they can post it.
 *
 * @package App\Http\Requests
 */
class MarkdownPreviewRequest extends FormRequest
{
    /**
     * The most text this will render in one go.
     *
     * A task description and a comment are both prose written in a drawer; this
     * is far past either and still cheap to parse.
     */
    public const MAX_LENGTH = 20000;

    /**
     * @return array<string, mixed>
     */
    public function rules(): array
    {
        return [
            'body' => ['present', 'nullable', 'string', 'max:' . self::MAX_LENGTH],
        ];
    }
}
