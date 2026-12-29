<?php

namespace App\Http\Requests;

use App\Http\Requests\FormRequest;
use App\Services\TaskCommentService;

/**
 * Posting or editing a comment.
 *
 * @package App\Http\Requests
 */
class CommentRequest extends FormRequest
{
    /**
     * @return array<string, mixed>
     */
    public function rules(): array
    {
        return [
            'body' => ['required', 'string', 'max:20000'],
            // Files chosen from the comment box. They are already rows in
            // `task_attachments`; posting says which comment carried them, and
            // TaskCommentService checks each one is on THIS task before it
            // believes an id from a browser.
            'attachment_ids' => ['sometimes', 'array', 'max:' . TaskCommentService::MAX_CARRIED],
            'attachment_ids.*' => ['integer', 'min:1'],
            // The client's idempotency key for ONE post attempt, read only by
            // store() — update() shares this request class and ignores the
            // key, since editing a comment already in place has no retry to
            // confuse with a second edit. Absent on every caller that existed
            // before this shipped.
            'client_token' => ['nullable', 'string', 'max:64'],
            // A note for the author alone — read by store() only. A comment's
            // privacy is fixed at creation, so update() never reads it.
            'personal' => ['sometimes', 'boolean'],
        ];
    }
}
