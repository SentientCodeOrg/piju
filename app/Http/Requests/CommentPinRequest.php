<?php

namespace App\Http\Requests;

use App\Http\Requests\FormRequest;

/**
 * Holding a comment at the top of its thread, or letting it fall back.
 *
 * @package App\Http\Requests
 */
class CommentPinRequest extends FormRequest
{
    /**
     * @return array<string, mixed>
     */
    public function rules(): array
    {
        return [
            // ⚠️ `required`, AND THAT IS THE POINT OF THIS CLASS. The endpoint
            // read `$request->boolean('pinned')` off a bare Request, so a
            // missing field was indistinguishable from `false` — and false here
            // is destructive of somebody else's decision: a replayed request, a
            // probe, or a client that renamed the field silently UNPINNED the
            // remark at the top of a thread with nothing on screen saying why.
            // A 422 is the honest answer to a call that did not say which way
            // it meant.
            'pinned' => ['required', 'boolean'],
        ];
    }
}
