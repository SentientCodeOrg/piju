<?php

namespace App\Http\Requests;

use App\Http\Requests\FormRequest;
use App\Support\Locales;
use App\Support\Tenancy\TenantContext;
use Illuminate\Validation\Rule;

/**
 * Choosing the language a workspace speaks by default.
 *
 * ⚠️ THE PICKER'S SET IS THE VALIDATOR'S SET, the rule every language control
 * in this application follows. `Locales::shipped()` reads the `lang/`
 * directory, so a language this accepts is one that exists — which matters more
 * here than on the profile tab, because the value is concatenated onto `lang/`
 * and onto a Vite entry name for EVERY member of the workspace rather than for
 * the one person who chose it.
 *
 * ⚠️ `tenant_id` REQUIRED, for the reason {@see WorkspaceRequest} gives: the
 * Collaboration section can be pointed at any workspace the reader administers
 * with `?workspace=`, and a save that fell back to the session's would change the
 * language of a workspace whose name is not on the screen.
 *
 * ⚠️ AND IT IS REQUIRED, WITH NO EMPTY CHOICE. The picker has no blank in it:
 * a workspace is created speaking whatever language its maker was reading in,
 * so there is always a real answer, and "use the installation's" is not a state
 * any screen offers a way back to. `nullable` here would accept the `''` a
 * hand-made POST could still send and store a workspace language that reads
 * back as nothing chosen.
 *
 * @package App\Http\Requests
 */
class WorkspaceLocaleRequest extends FormRequest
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
            'locale' => ['required', 'string', Rule::in(Locales::shipped())],
        ];
    }
}
