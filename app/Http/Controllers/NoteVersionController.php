<?php

namespace App\Http\Controllers;

use App\Http\Controllers\Concerns\ResolvesTaskAccess;
use App\Models\Note;
use App\Services\NoteVersions;
use App\Services\Markdown\ProseContext;
use App\Services\NoteWikiLinks;
use App\Services\TaskAccessDenied;
use App\Services\TaskMarkdown;
use App\Services\TaskNoteService;
use App\Services\TaskRuleViolation;
use App\Support\Tenancy\TenantContext;
use Illuminate\Database\Eloquent\ModelNotFoundException;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Symfony\Component\HttpKernel\Exception\NotFoundHttpException;

/**
 * A note's History (D2 of dev-docs/2026-10-02-notes-bigger-items.md): JSON
 * only, web and `/v1` alike. Reading needs view rights on the board; restoring
 * needs edit rights, which {@see TaskNoteService::restoreVersion()} enforces.
 */
class NoteVersionController extends Controller
{
    use ResolvesTaskAccess;

    /** GET /notes/{note}/versions */
    public function index(int $note): JsonResponse
    {
        return response()->json(['success' => true, 'versions' => app(NoteVersions::class)->listFor($this->noteOr404($note))]);
    }

    /** GET /notes/{note}/versions/{version} */
    public function show(Request $request, int $note, int $version): JsonResponse
    {
        $found = $this->noteOr404($note);
        $row = DB::table('note_versions')->where('note_id', $found->id)->where('id', $version)->first(['title', 'body'])
            ?? throw new NotFoundHttpException();

        $wiki = new NoteWikiLinks((int) $found->space_id, $this->adminId(), (int) $found->id);
        $reply = [
            'success' => true,
            'title' => (string) $row->title,
            'body' => (string) $row->body,
            'prose' => ProseContext::for([(string) $row->body], $wiki),
        ];

        // ⚠️ `html` ONLY FOR A TAB THAT PREDATES `?prose=1`: its old JS reads it
        // and a plain fetch carries no asset version. Dropped in step 9.
        if (!$request->query->has('prose')) {
            $reply['html'] = TaskMarkdown::render((string) $row->body, $wiki);
        }

        return response()->json($reply);
    }

    /** POST /notes/{note}/versions/{version}/restore */
    public function restore(int $note, int $version): JsonResponse
    {
        $found = $this->noteOr404($note);

        try {
            $saved = DB::transaction(fn (): Note => app(TaskNoteService::class)
                ->restoreVersion($found, $version, $this->adminId()));
        } catch (ModelNotFoundException) {
            throw new NotFoundHttpException();
        } catch (TaskAccessDenied $e) {
            if (!$e->hadAnyRole) {
                throw new NotFoundHttpException();
            }

            return response()->json(['success' => false, 'error' => $e->getMessage()], 403);
        } catch (TaskRuleViolation $e) {
            return response()->json(['success' => false, 'error' => $e->getMessage()], 422);
        }

        return response()->json([
            'success' => true,
            'note_id' => (int) $saved->id,
            'title' => (string) $saved->title,
            'body' => (string) $saved->body,
        ]);
    }

    private function noteOr404(int $noteId): Note
    {
        $note = Note::visibleTo($this->adminId())->find($noteId) ?? throw new NotFoundHttpException();
        TenantContext::actIn((int) $note->tenant_id);

        return $note;
    }
}
