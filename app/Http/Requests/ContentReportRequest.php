<?php

namespace App\Http\Requests;

use App\Services\ContentReports;
use Illuminate\Validation\Rule;

/**
 * Reporting something another person wrote.
 */
class ContentReportRequest extends FormRequest
{
    /**
     * @return array<string, mixed>
     */
    public function rules(): array
    {
        return [
            'kind' => ['required', Rule::in(['comment', 'note'])],
            'id' => ['required', 'integer', 'min:1'],
            'to' => ['required', Rule::in([ContentReports::ADMINS, ContentReports::TEAM])],
        ];
    }
}
