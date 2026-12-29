<?php

namespace App\Http\Requests;

use App\Http\Requests\FormRequest;
use App\Support\Tenancy\Plans;
use Illuminate\Validation\Rule;

/**
 * Starting a new workspace.
 *
 * ⚠️ THE ONE FORM ON THIS TAB WITH NO `tenant_id`, and it is the reason it
 * needs saying: every other write here names the workspace it acts on and
 * is refused if the reader is not an admin of THAT one. This write has no
 * workspace to name — it makes one, and whoever makes it is its first admin
 * by construction. There is nothing for the membership list to check.
 *
 * ⚠️ THE PLAN IS CHECKED AGAINST THE CATALOGUE, for the reason
 * {@see WorkspacePlanRequest} gives: `tenants.plan` is a plain `varchar`
 * with no CHECK on it, so an unknown string stores perfectly and then matches
 * no branch anywhere.
 *
 * @package App\Http\Requests
 */
class NewWorkspaceRequest extends FormRequest
{
    /** A browser form, not a fetch(): fail back to the screen. */
    protected bool $respondsWithJson = false;

    /**
     * @return array<string, mixed>
     */
    public function rules(): array
    {
        return [
            // 255, because that is what the column is — the rule
            // WorkspaceRequest states, and the same 22001 without it.
            'name' => ['required', 'string', 'max:255'],
            'plan' => ['required', 'string', Rule::in(Plans::keys())],
        ];
    }
}
