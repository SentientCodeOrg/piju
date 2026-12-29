<?php

namespace App\Http\Requests;

use App\Http\Requests\FormRequest;
use App\Models\SpaceMember;
use Illuminate\Validation\Rule;

/**
 * Granting a whole team a role on a space.
 *
 * No owner: ownership can change membership and delete the space, and that
 * should name a person who can be asked about it rather than a group whose
 * roster moves underneath it.
 *
 * @package App\Http\Requests
 */
class TeamGrantRequest extends FormRequest
{
    /**
     * @return array<string, mixed>
     */
    public function rules(): array
    {
        return [
            'team_id' => ['required', 'integer', 'exists:teams,id'],
            'role' => ['required', Rule::in([
                SpaceMember::ROLE_EDITOR,
                SpaceMember::ROLE_COMMENTER,
                SpaceMember::ROLE_VIEWER,
            ])],
        ];
    }
}
