<?php

namespace App\Http\Controllers;

use App\Http\Controllers\Concerns\ResolvesTaskAccess;
use App\Models\Note;
use App\Models\Task;
use App\Models\User;
use App\Services\Api\DeviceTokens;
use App\Services\Collab\CollabDocs;
use App\Services\Collab\CollabTicket;
use App\Services\EditorEngine;
use App\Support\Tenancy\TenantContext;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Symfony\Component\HttpKernel\Exception\NotFoundHttpException;

/**
 * POST /notes/{note}/collab-ticket and /items/{task}/collab-ticket (web session), and the
 * /api/v1 twins (Sanctum): a short-lived ticket for one room, or `{collab: false, reason}`
 * (plan dev-docs/2026-10-05-collaborative-editing-build-plan.md §5.2, §5.8).
 *
 * ⚠️ THE ROLE IS READ HERE, ON A CLOCK. Node trusts the ticket for its lifetime and no
 * longer, so a member removed from the space is refused at their next refresh. A read-only
 * device token is never given `rw` however high its owner's role.
 *
 * ⚠️ THE GRANT RULE (§5.8) IS ONE CONDITION, NO NODE STATE: `collab=on` grants every
 * reader on the prose engine; `superadmins` grants a superadmin, and anyone on prose whose
 * document a room stored in the last three minutes — so they join it rather than race it.
 */
class CollabTicketController extends Controller
{
    use ResolvesTaskAccess;

    public function note(Request $request, int $note): JsonResponse
    {
        return $this->mint($request, 'note', $note);
    }

    public function task(Request $request, int $task): JsonResponse
    {
        return $this->mint($request, 'task', $task);
    }

    private function mint(Request $request, string $kind, int $id): JsonResponse
    {
        // Same rule as the internal door: one key for both would let a ticket key open it.
        abort_if(hash_equals((string) config('collab.internal_secret'), (string) config('collab.ticket_secret')), 503, 'collab secrets must differ');

        $me = $this->adminId();
        $row = ($kind === 'note' ? Note::withTrashed() : Task::withTrashed())->visibleTo($me)->find($id)
            ?? throw new NotFoundHttpException();
        TenantContext::actIn((int) $row->tenant_id);

        $reason = $this->refusal($request->user(), $kind, $row);

        if ($reason !== null) {
            return response()->json(['collab' => false, 'reason' => $reason])->header('Cache-Control', 'no-store');
        }

        $token = $request->user()?->currentAccessToken();
        $writes = $token === null || $token->can(DeviceTokens::WRITE);
        $editable = $row instanceof Task
            ? $this->access()->canEditTask($row, $me)
            : $this->access()->canEdit((int) $row->space_id, $me);
        $readOnly = !($writes && $editable);
        $doc = $kind . '.' . $row->id;

        return response()->json(CollabTicket::mint($me, (int) $row->tenant_id, $doc, $readOnly) + [
            'collab' => true,
            'role' => $readOnly ? 'ro' : 'rw',
            'doc' => $doc,
            'schema' => CollabTicket::SCHEMA,
            // ⚠️ NEVER ENDING IN A SLASH (2026-10-06): the provider strips it, `/collab` misses the `piju-collab`
            // router's PathPrefix(`/collab/`), and every socket reached Apache's 404 instead of Node.
            'url' => (string) config('collab.url') ?: preg_replace('#^http#', 'ws', rtrim((string) config('app.url'), '/')) . '/collab/ws',
        ])->header('Cache-Control', 'no-store');
    }

    private function refusal(User $user, string $kind, Model $row): ?string
    {
        $collab = EditorEngine::collab();

        return match (true) {
            $collab === 'off' => 'off',
            $row->trashed() => 'binned',
            mb_strlen((string) ($row instanceof Task ? $row->description : $row->body)) > (int) config('collab.max_bytes') => 'too_large',
            !str_starts_with(EditorEngine::meta($user), 'prose ') => 'cohort',
            $collab === 'superadmins' && !$user->is_superadmin && !CollabDocs::storedRecently($kind, (int) $row->id) => 'cohort',
            default => null,
        };
    }
}
