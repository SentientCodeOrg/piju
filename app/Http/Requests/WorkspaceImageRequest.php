<?php

namespace App\Http\Requests;

use App\Http\Requests\FormRequest;
use App\Services\WorkspaceImage;
use App\Support\Tenancy\TenantContext;
use Illuminate\Validation\Rule;

/**
 * Giving a workspace a picture.
 *
 * ⚠️ `file`, NOT `image`. Laravel's `image` rule asks `getimagesize()` what the
 * upload is and takes its word for it — the same word a polyglot is built to
 * give. What decides here is {@see \App\Services\Images\SquarePhoto}, which
 * DECODES the bytes and writes them again: a file that survives that is a
 * picture, and a file that does not is refused with a sentence saying so. The
 * rule left here is the size, which is worth catching before a megabyte is read
 * into GD.
 *
 * ⚠️ `tenant_id` REQUIRED, for the reason {@see WorkspaceRequest} gives at
 * length: this section can be pointed at any workspace the reader administers
 * with `?workspace=`, so a save that fell back to the session's would put a
 * logo on a workspace whose name is not on the screen.
 *
 * @package App\Http\Requests
 */
class WorkspaceImageRequest extends FormRequest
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
            'image' => ['required', 'file', 'max:' . (int) (WorkspaceImage::MAX_BYTES / 1024)],
        ];
    }
}
