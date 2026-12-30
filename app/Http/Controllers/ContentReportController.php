<?php

namespace App\Http\Controllers;

use App\Http\Requests\ContentReportRequest;
use App\Models\Comment;
use App\Models\Note;
use App\Models\User;
use App\Services\ContentReports;
use App\Support\Tenancy\TenantContext;
use Illuminate\Http\JsonResponse;
use Illuminate\Support\Facades\Auth;
use Symfony\Component\HttpKernel\Exception\NotFoundHttpException;

/**
 * "Report" on a comment or a note, from the web, the desktop and the phones.
 */
class ContentReportController extends Controller
{
    /**
     * POST /content-reports
     *
     * The client names the row and never sends its text: what arrives is what
     * the reader could read, so a report cannot be made up.
     */
    public function store(ContentReportRequest $request, ContentReports $reports): JsonResponse
    {
        $reader = Auth::user();

        if (!$reader instanceof User) {
            abort(401);
        }

        $query = $request->validated('kind') === 'comment'
            ? Comment::visibleTo((int) $reader->getKey())
            : Note::visibleTo((int) $reader->getKey());

        $found = $query->find((int) $request->validated('id'));

        // The same 404 for "not yours to read" and "not there".
        if ($found === null) {
            throw new NotFoundHttpException();
        }

        // The workspace follows the row; see ResolvesTaskAccess::findTaskOr404().
        TenantContext::actIn((int) $found->tenant_id);

        return response()->json([
            'success' => true,
            'to' => $reports->send($reader, $found, (string) $request->validated('to'), $request),
        ]);
    }
}
