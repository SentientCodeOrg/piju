<?php

namespace App\Http\Controllers;

use App\Http\Requests\BugReportStoreRequest;
use App\Services\BugReports\BugReportService;
use Illuminate\Http\JsonResponse;
use Illuminate\Support\Facades\Auth;

/**
 * Authenticated bug-report submit — the floating widget's POST.
 *
 * ⚠️ ANSWERS JSON FOR `fetch`. The Blade widget (and any React twin) posts
 * multipart and reads `{success: true}`; a 422 from the FormRequest base
 * carries `{success: false, error: "…"}`.
 */
class BugReportController extends Controller
{
    public function __construct(private readonly BugReportService $reports)
    {
    }

    /**
     * POST /bug-reports
     */
    public function store(BugReportStoreRequest $request): JsonResponse
    {
        $user = Auth::user();
        if ($user === null) {
            abort(401);
        }

        $files = $request->file('attachments', []);
        if (!is_array($files)) {
            $files = $files !== null ? [$files] : [];
        }

        $this->reports->submit($user, $request->validated(), $files, $request);

        // ⚠️ BOTH KEYS: the widget checks `success`; the brief asked for `ok`.
        return response()->json(['ok' => true, 'success' => true]);
    }
}
