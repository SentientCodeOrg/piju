<?php

namespace App\Http\Requests;

use App\Http\Requests\FormRequest;

/**
 * Deleting a task, and what happens to the sub-tasks under it.
 *
 * `subtasks` is `sometimes` and defaults to taking them, which is what this
 * endpoint has always done and what every caller that predates the choice
 * expects. An absent key must not be read as "keep them": that would quietly
 * scatter a subtree across a board for anybody still posting the old payload.
 *
 * The two answers are named rather than a boolean because they are two claims
 * about the WORK, not a flag with an obvious off position — `delete` says the
 * sub-tasks only described how this task got done, `promote` says they are
 * pieces of work that outlive it. A `keep_subtasks=false` would read as the
 * absence of an answer, which is exactly the thing this must not do.
 *
 * ⚠️ NEITHER ANSWER REACHES THE SUB-TASKS THAT ARE ON A BOARD OF THEIR OWN.
 * Those are never deleted and are not what is being answered about here — see
 * TaskService::keepIndependentDescendants().
 *
 * @package App\Http\Requests
 */
class DeleteTaskRequest extends FormRequest
{
    /**
     * @return array<string, mixed>
     */
    public function rules(): array
    {
        return [
            'subtasks' => ['sometimes', 'string', 'in:delete,promote'],
        ];
    }
}
