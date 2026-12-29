<?php

namespace App\Http\Requests;

use App\Http\Requests\FormRequest;
use App\Support\Tenancy\Plans;
use App\Support\Tenancy\TenantContext;
use Illuminate\Validation\Rule;

/**
 * Moving a workspace between plans.
 *
 * ⚠️ THE PLAN IS CHECKED AGAINST THE CATALOGUE, not against the column. The
 * column is a plain `varchar` with no CHECK on it, so an unknown string stores
 * perfectly and then matches no branch anywhere — leaving a workspace whose
 * plan has no limits, no name on any screen, and no way back except a shell.
 *
 * ⚠️ `tenant_id` REQUIRED, for the reason {@see WorkspaceRequest} gives: this
 * screen can show any workspace the reader administers, and a plan change
 * that fell back to the session's workspace would move the wrong one's
 * billing.
 *
 * @package App\Http\Requests
 */
class WorkspacePlanRequest extends FormRequest
{
    /** A browser form, not a fetch(): fail back to the screen. */
    protected bool $respondsWithJson = false;

    /**
     * @return array<string, mixed>
     */
    public function rules(): array
    {
        return [
            'tenant_id' => ['required', 'integer', Rule::in(TenantContext::current()['ids'])],
            'plan' => ['required', 'string', Rule::in(Plans::keys())],
        ];
    }
}
