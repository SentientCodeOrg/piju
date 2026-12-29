<?php

namespace App\Http\Requests;

use App\Models\BugReport;
use App\Services\BugReports\BugReportService;
use Illuminate\Validation\Rule;

/**
 * Multipart bug-report submit from the floating widget (and any React twin).
 *
 * ⚠️ `$respondsWithJson = true` (the base default): both callers use `fetch`
 * with `Accept: application/json` and read `{success, error}`. An Inertia
 * post still gets a redirect — {@see FormRequest::wantsJsonFailure()} checks
 * `X-Inertia` first.
 */
class BugReportStoreRequest extends FormRequest
{
    /**
     * @return array<string, mixed>
     */
    public function rules(): array
    {
        return [
            'title' => ['required', 'string', 'max:200'],
            'description' => ['required', 'string', 'max:5000'],
            'kind' => ['nullable', 'string', Rule::in(BugReport::KINDS)],
            'severity' => ['nullable', 'required_unless:kind,' . BugReport::KIND_FEATURE, 'string', Rule::in(BugReport::SEVERITIES)],
            'page_url' => ['nullable', 'string', 'max:2000'],
            'page_title' => ['nullable', 'string', 'max:255'],
            'route_name' => ['nullable', 'string', 'max:255'],
            'viewport' => ['nullable', 'string', 'max:32'],
            'attachments' => ['nullable', 'array', 'max:' . BugReportService::MAX_FILES],
            'attachments.*' => [
                'file',
                'max:' . (BugReportService::MAX_FILE_MB * 1024),
                'mimes:png,jpeg,jpg,gif,webp,pdf,txt,log',
            ],
        ];
    }

    /**
     * @return array<string, string>
     */
    public function messages(): array
    {
        return [
            'title.required' => __('bugreport.error_title_required'),
            'description.required' => __('bugreport.error_description_required'),
            'attachments.max' => __('bugreport.error_too_many_files', ['count' => BugReportService::MAX_FILES]),
            'attachments.*.max' => __('bugreport.error_file_too_large', ['size' => BugReportService::MAX_FILE_MB]),
            'attachments.*.mimes' => __('bugreport.error_file_type'),
        ];
    }
}
