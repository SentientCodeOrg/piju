<?php

namespace App\Http\Requests;

use App\Http\Requests\FormRequest;
use App\Services\ReactionEmoji;

/**
 * Reacting to a comment.
 *
 * @package App\Http\Requests
 */
class CommentReactionRequest extends FormRequest
{
    /**
     * @return array<string, mixed>
     */
    public function rules(): array
    {
        return [
            // ⚠️ THE SHAPE RULE, NOT `max:32`. Laravel's `max` on a string
            // counts CHARACTERS, and a family-of-four sequence is seven of them
            // in 25 bytes — the column counts bytes, so the two disagree in
            // both directions. ReactionEmoji owns the one answer.
            'emoji' => ['required', 'string', function ($attribute, $value, $fail): void {
                if (!ReactionEmoji::isOne((string) $value)) {
                    $fail(__('app.reaction_not_an_emoji'));
                }
            }],
        ];
    }
}
