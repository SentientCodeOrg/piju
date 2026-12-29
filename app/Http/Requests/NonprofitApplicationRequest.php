<?php

namespace App\Http\Requests;

use App\Http\Requests\FormRequest;
use App\Support\Tenancy\TenantContext;
use Illuminate\Validation\Rule;

/**
 * Applying for the not-for-profit waiver.
 *
 * ⚠️ `tenant_id` REQUIRED AND CHECKED AGAINST THE MEMBERSHIP LIST, for the
 * reason WorkspacePlanRequest gives: the plan tab can show any workspace the
 * reader administers, and an application that fell back to the session's
 * workspace would ask for a waiver on the wrong one. The controller then asks
 * whether they are an ADMIN of it — membership is what this rule checks.
 *
 * ⚠️ THE PROOF IS A FILE, TYPED AND CAPPED. A PDF or an image, under ten
 * megabytes — a registry extract, a determination letter, a photograph of
 * one. Anything a browser could execute is refused by the mime list.
 *
 * @package App\Http\Requests
 */
class NonprofitApplicationRequest extends FormRequest
{
    /** A browser form with a file on it, not a fetch(): fail back to the screen. */
    protected bool $respondsWithJson = false;

    public const PROOF_MAX_KB = 10240;

    /**
     * @return array<string, mixed>
     */
    public function rules(): array
    {
        return [
            'tenant_id' => ['required', 'integer', Rule::in(TenantContext::current()['ids'])],
            'organisation_name' => ['required', 'string', 'max:191'],
            'country' => ['required', 'string', 'size:2', 'alpha'],
            'registry' => ['required', 'string', 'max:191'],
            'registration_number' => ['required', 'string', 'max:100'],
            'note' => ['nullable', 'string', 'max:2000'],
            'proof' => ['required', 'file', 'mimes:pdf,jpg,jpeg,png,webp,heic', 'max:' . self::PROOF_MAX_KB],
        ];
    }
}
