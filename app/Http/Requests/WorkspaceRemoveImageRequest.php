<?php

namespace App\Http\Requests;

use App\Http\Requests\FormRequest;
use App\Support\Tenancy\TenantContext;
use Illuminate\Validation\Rule;

/**
 * Taking a workspace's picture off.
 *
 * ⚠️ IT CARRIES `tenant_id` LIKE EVERY OTHER WRITE IN THIS SECTION, and for
 * the reason {@see WorkspaceRequest} gives: the Collaboration pages can be
 * pointed at any workspace the reader administers, so a remove that fell back
 * to the session's workspace would strip the logo off a company whose name is
 * not on the screen — the one write here with no field to say what it changed.
 *
 * @package App\Http\Requests
 */
class WorkspaceRemoveImageRequest extends FormRequest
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
        ];
    }
}
