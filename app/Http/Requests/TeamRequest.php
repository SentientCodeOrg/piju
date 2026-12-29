<?php

namespace App\Http\Requests;

use App\Http\Requests\Concerns\ChoosesWorkspace;
use App\Http\Requests\FormRequest;

/**
 * Creating or renaming a team.
 *
 * @package App\Http\Requests
 */
class TeamRequest extends FormRequest
{
    use ChoosesWorkspace;

    /**
     * @return array<string, mixed>
     */
    public function rules(): array
    {
        return [
            'name' => ['required', 'string', 'max:120'],
            'description' => ['nullable', 'string'],
            // Which workspace a CREATE lands in; see ChoosesWorkspace.
            // Ignored by every update, whose row already has one.
            'tenant_id' => $this->workspaceRule(),
        ];
    }
}
