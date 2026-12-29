<?php

namespace App\Http\Requests;

use App\Http\Requests\FormRequest;
use App\Models\SpaceMember;
use Illuminate\Validation\Rule;

/**
 * Granting an admin a role on a space.
 *
 * @package App\Http\Requests
 */
class MemberRequest extends FormRequest
{
    /**
     * @return array<string, mixed>
     */
    public function rules(): array
    {
        return [
            // ⚠️ THE INPUT KEY STAYS `admin_id` WHILE THE COLUMN IS `user_id`,
            // and the asymmetry is deliberate. `web/offline/offline.ts` stores queued request
            // bodies VERBATIM and replays them after the network returns, so a
            // write queued before this rename deployed arrives after it with the
            // old key. The wire name is a contract with a queue that outlives a
            // deploy; only the column moved.
            //
            // ⚠️ AND THE RULE ITSELF HAD BEEN RENAMED TO `user_id` ANYWAY,
            // which is what made the sentence above contradict itself. Every
            // browser file still posts `admin_id` — seven call sites, none
            // sending `user_id` — so the validator rejected, or `validated()`
            // dropped, the one key the request actually carried. Whatever the
            // column is called, THIS name is the one on the wire.
            'admin_id' => ['required', 'integer', 'exists:users,id'],
            'role' => ['required', Rule::in([
                SpaceMember::ROLE_OWNER,
                SpaceMember::ROLE_EDITOR,
                SpaceMember::ROLE_COMMENTER,
                SpaceMember::ROLE_VIEWER,
            ])],
        ];
    }
}
