<?php

namespace App\Http\Requests;

use App\Http\Requests\FormRequest;
use App\Support\Tenancy\TenantContext;
use Illuminate\Validation\Rule;

/**
 * Renaming a workspace.
 *
 * ⚠️ A CLASSIC FORM, SO A CLASSIC FAILURE. `$respondsWithJson = false` sends a
 * bad name back to the screen with the error bag, the way the reminders tab
 * does, rather than answering a browser navigation with a JSON 422 nothing
 * would render.
 *
 * ⚠️ `tenant_id` IS REQUIRED HERE, unlike every create that carries one. A
 * create with no workspace named falls back to the session's, which is a
 * sensible default for a new row and a dangerous one for an UPDATE: this page
 * can show any workspace the reader administers, so a form that forgot to
 * say which would silently rename whichever one the session happened to be in.
 *
 * ⚠️ AND IT IS CHECKED AGAINST THE MEMBERSHIP LIST, never against the body —
 * {@see \App\Http\Requests\Concerns\ChoosesWorkspace} gives the reason at
 * length. `app.tenant_ids` is written once per request out of `tenant_users`,
 * so the most a payload can do is pick one the person is already in. Being IN
 * it is not the same as being allowed to rename it: the controller asks
 * `Membership::isAdmin()` as well.
 *
 * @package App\Http\Requests
 */
class WorkspaceRequest extends FormRequest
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
            // 255, because that is what the column is. A name longer than the
            // column truncates on MySQL and raises 22001 on Postgres, and the
            // second is this database — so without the rule the refusal is a
            // 500 rather than a sentence under the field.
            'name' => ['required', 'string', 'max:255'],
        ];
    }
}
