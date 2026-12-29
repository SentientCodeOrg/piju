<?php

namespace App\Http\Requests\Concerns;

use App\Support\Tenancy\TenantContext;
use Illuminate\Validation\Rule;

/**
 * A create may say which workspace the new row belongs in.
 *
 * ⚠️ VALIDATED AGAINST THE MEMBERSHIP LIST, WHICH COMES FROM THE DATABASE.
 * `app.tenant_ids` is written once per request from `tenant_users` and never
 * from anything the request carried; this rule reads that back, so the most a
 * body can do is pick one of the workspaces the person is already in. An
 * id outside the list is a 422 rather than a quiet fallback, because a create
 * that landed somewhere other than where the reader pointed is the kind of
 * wrong that nobody notices until the row is looked for.
 *
 * Optional: left out, the row lands where the session is, which is what every
 * create did before there was a choice.
 */
trait ChoosesWorkspace
{
    /**
     * @return array<int, mixed> The rule set for `tenant_id`.
     */
    protected function workspaceRule(): array
    {
        return ['nullable', 'integer', Rule::in(TenantContext::current()['ids'])];
    }
}
