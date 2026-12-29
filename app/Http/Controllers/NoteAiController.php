<?php

namespace App\Http\Controllers;

use App\Contracts\HostAi;
use App\Http\Controllers\Concerns\AnswersAiCalls;
use App\Http\Controllers\Concerns\ResolvesTaskAccess;
use App\Models\Note;
use App\Services\Collab\CollabDocs;
use App\Models\SpaceMember;
use App\Services\Ai\AiAssistException;
use App\Services\Ai\AiSettings;
use App\Services\Ai\NotePrompts;
use App\Services\Ai\RephraseModes;
use App\Services\TaskAccessDenied;
use App\Support\Tenancy\TenantContext;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;
use Symfony\Component\HttpKernel\Exception\NotFoundHttpException;

/**
 * AI on notes (D6 of dev-docs/2026-10-02-notes-bigger-items.md): Summarise and
 * Rewrite, web and `/v1` alike. Both PROPOSE and stop: the answer comes back
 * with `base` (the body it read) and the client's Insert / Replace is an
 * ordinary body save with that base, so a concurrent writer still forks and
 * History is the undo.
 *
 * ⚠️ TWO SWITCHES: the tasks AI usable (key + `ai_tasks_enabled`) AND the
 * workspace's own `ai_notes_enabled`. Make tasks has no server half: it is
 * Plan with AI, which cannot tell its material came from a note, so needing
 * both switches for it is the client's gate (`noteAiMenu()`), not the server's. Metered as module `tasks` with surfaces
 * `note_summary` / `note_rewrite`, against the NOTE's workspace (`actIn`).
 */
class NoteAiController extends Controller
{
    use ResolvesTaskAccess;
    use AnswersAiCalls;

    /** GET /v1/notes/{note}/ai — which actions the note's menu draws (devices; the web gets `pane.note.ai`). */
    public function show(int $note): JsonResponse
    {
        $found = $this->noteOr404($note);

        return response()->json(['success' => true] + AiSettings::noteActionsFor((int) $found->tenant_id));
    }

    /** POST /notes/{note}/ai/summary — view rights. */
    public function summary(int $note): JsonResponse
    {
        $found = $this->noteOr404($note);

        return $this->ask($found, 'note_summary', NotePrompts::MAX_TEXT_CHARS, NotePrompts::SUMMARY_MAX_TOKENS, fn (string $instructions): string => NotePrompts::summarySystem($instructions, app()->getLocale()));
    }

    /**
     * POST /notes/{note}/ai/rewrite {mode} — edit rights: the only thing a
     * rewrite is for is Replace, so offering it to a reader who could not
     * replace would be a billed button that always fails.
     */
    public function rewrite(Request $request, int $note): JsonResponse
    {
        $found = $this->noteOr404($note);
        $mode = (string) $request->validate(['mode' => ['required', 'string', Rule::in(RephraseModes::all())]])['mode'];

        if (!$this->access()->canEdit((int) $found->space_id, $this->adminId())) {
            return $this->denied(TaskAccessDenied::needsRole((int) $found->space_id, $this->adminId(), SpaceMember::ROLE_EDITOR));
        }

        return $this->ask($found, 'note_rewrite', NotePrompts::REWRITE_MAX_CHARS, NotePrompts::REWRITE_MAX_TOKENS, fn (string $instructions): string => NotePrompts::rewriteSystem($mode, $instructions, app()->getLocale()), true);
    }

    /**
     * ⚠️ A SUMMARY MAY NAME NOTHING THE NOTE DOES NOT. Insert at top writes it
     * into the note, so a link or `<@id>` the model invented — or was talked
     * into by text inside the note — is refused (`new_links`), never inserted.
     *
     * @param callable(string): string $system
     */
    private function ask(Note $note, string $surface, int $maxChars, int $maxTokens, callable $system, bool $rewrite = false): JsonResponse
    {
        // The room's last unstored seconds (up to 10 s): asked before the body is read, outside any transaction.
        app(CollabDocs::class)->flush($note);
        $body = (string) $note->body;

        try {
            // The gate before the free refusals, `planFromMaterial()`'s order.
            if (!app(HostAi::class)->configured() || !AiSettings::notesEnabled()) {
                throw new AiAssistException('disabled');
            }

            // Free, so before the rate limit: a too-long note spends no budget.
            if (mb_strlen($body) > $maxChars) {
                return $this->aiError(new AiAssistException('too_long'), ['max' => number_format($maxChars)]);
            }

            $this->assertRateLimit();

            $result = app(HostAi::class)->complete(
                $system(AiSettings::forModule('tasks')->instructions),
                NotePrompts::user((string) $note->title, $body),
                $maxTokens,
                $surface,
                $this->adminId(),
            );

            if ($result['error'] !== null) {
                throw new AiAssistException($result['error']);
            }

            $text = NotePrompts::unfenced($result['text'], $body);

            if ($text === '') {
                throw new AiAssistException('invalid');
            }

            if ($rewrite && NotePrompts::protectedTokens($text) !== NotePrompts::protectedTokens($body)) {
                throw new AiAssistException('changed_links');
            }

            if (!$rewrite && NotePrompts::newTokens($text, $body) !== []) {
                throw new AiAssistException('new_links');
            }
        } catch (AiAssistException $e) {
            return $this->aiError($e);
        }

        return response()->json(['success' => true, 'text' => $text, 'base' => $body]);
    }

    private function noteOr404(int $noteId): Note
    {
        $note = Note::visibleTo($this->adminId())->find($noteId) ?? throw new NotFoundHttpException();
        TenantContext::actIn((int) $note->tenant_id);

        return $note;
    }
}
