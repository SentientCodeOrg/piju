<?php

namespace App\Http\Controllers;

use App\Http\Controllers\Concerns\ResolvesTaskAccess;
use App\Models\Note;
use App\Services\Collab\CollabDocs;
use App\Services\NoteTemplateService;
use App\Services\RichEditorChrome;
use App\Services\TaskAccessDenied;
use App\Services\TaskMarkdown;
use App\Services\TaskRuleViolation;
use App\Support\Tenancy\TenantContext;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;
use Symfony\Component\HttpKernel\Exception\NotFoundHttpException;

/**
 * Note templates (D3 of dev-docs/2026-10-02-notes-bigger-items.md): JSON only,
 * web and `/v1` alike. Devices read them from the sync feed; these are the
 * online writes, and the web's own list.
 */
class NoteTemplateController extends Controller
{
    use ResolvesTaskAccess;

    public function __construct(private readonly NoteTemplateService $templates)
    {
    }

    /** GET /notes/templates?tenant_id=[&rich=1] — one workspace's, the asked one when it is the reader's. */
    public function index(Request $request): JsonResponse
    {
        $asked = (int) $request->query('tenant_id', 0);

        if ($asked !== 0 && in_array($asked, array_map('intval', TenantContext::current()['ids']), true)) {
            TenantContext::actIn($asked);
        }

        $tenant = (int) TenantContext::active();

        $rows = $this->templates->listFor($tenant, $this->adminId());

        // `?rich=1` — the manage modal's editor: each body rendered, and the editor's words (a root-group set `t()` cannot reach).
        if ($request->boolean('rich')) {
            $rows = array_map(static fn (array $row): array => $row + ['html' => TaskMarkdown::render($row['body'])], $rows);

            return $this->ok(['tenant_id' => $tenant, 'templates' => $rows, 'rich' => ['labels' => RichEditorChrome::labels()]]);
        }

        return $this->ok(['tenant_id' => $tenant, 'templates' => $rows]);
    }

    /** POST /notes/templates {note_id, name} — the note's title and body as they are. */
    public function store(Request $request): JsonResponse
    {
        $valid = $request->validate([
            'note_id' => ['required', 'integer'],
            'name' => ['nullable', 'string', 'max:120'],
        ]);
        $note = Note::visibleTo($this->adminId())->find((int) $valid['note_id']) ?? throw new NotFoundHttpException();
        TenantContext::actIn((int) $note->tenant_id);
        // D-A: the template copies what was typed in the live body. Outside the transaction, as flush() must be.
        app(CollabDocs::class)->flush($note);

        try {
            $row = DB::transaction(fn (): object => $this->templates->save($note, (string) ($valid['name'] ?? ''), $this->adminId()));
        } catch (TaskAccessDenied $e) {
            return $this->denied($e);
        } catch (TaskRuleViolation $e) {
            return $this->ruleBroken($e);
        }

        return $this->ok(['id' => (int) $row->id, 'name' => (string) $row->name, 'tenant_id' => (int) $row->tenant_id]);
    }

    /** POST /notes/templates/{id}/update {name?, title?, body?} — at least one; creator or workspace admin. */
    public function update(Request $request, int $id): JsonResponse
    {
        $valid = $request->validate([
            'name' => ['sometimes', 'nullable', 'string', 'max:120'],
            'title' => ['sometimes', 'nullable', 'string', 'max:200'],
            'body' => ['sometimes', 'nullable', 'string', 'max:100000'],
        ]);

        if ($valid === []) {
            throw ValidationException::withMessages(['name' => __('validation.required', ['attribute' => 'name'])]);
        }

        $template = $this->templateOr404($id);

        try {
            $this->templates->update($template, $valid, $this->adminId());
        } catch (TaskRuleViolation $e) {
            return $this->ruleBroken($e);
        }

        return $this->ok(['id' => (int) $template->id]);
    }

    /** POST /notes/templates/{id}/delete — creator or workspace admin. */
    public function destroy(int $id): JsonResponse
    {
        $template = $this->templateOr404($id);

        try {
            $this->templates->destroy($template, $this->adminId());
        } catch (TaskRuleViolation $e) {
            return $this->ruleBroken($e);
        }

        return $this->ok();
    }

    /** RLS reads it or nothing does: another workspace's id is a 404. */
    private function templateOr404(int $id): object
    {
        $template = DB::table('note_templates')->where('id', $id)->first(['id', 'tenant_id', 'created_by'])
            ?? throw new NotFoundHttpException();
        TenantContext::actIn((int) $template->tenant_id);

        return $template;
    }
}
