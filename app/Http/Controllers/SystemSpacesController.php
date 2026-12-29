<?php

/**
 * System › Orphaned boards: what an erasure leaves behind, and the one verb
 * for it.
 *
 * ⚠️ THE ROWS THIS PAGE LISTS ARE INVISIBLE EVERYWHERE ELSE IN THE PRODUCT,
 * which is the whole reason it exists. Deleting an account takes their
 * `space_members` rows and nulls the columns that merely named them, so a
 * private board whose only member was that person keeps its tasks, its
 * sections and its labels and is reachable by nobody — no error, no listing,
 * no owner to notice. {@see \App\Services\OrphanedSpaces} carries the four ways
 * in and why missing any of them would offer to delete a board people use.
 *
 * ⚠️ SUSPENDED IS LISTED AND NEVER OFFERED THE BUTTON. A suspension — the
 * product's `users.is_active` or a workspace's `tenant_users.suspended_at` —
 * keeps every row, role and roster precisely so that lifting it puts somebody
 * back where they were. A board whose people are suspended is unreachable
 * *today*; pruning it destroys work somebody is about to come back to. The
 * page says which of the two it is looking at, and {@see trash()} refuses the
 * second even if the form is posted by hand.
 *
 * ⚠️ IT TRASHES RATHER THAN DELETES, and the honest note is that nobody can
 * take it back out through the product: the bin is drawn per reader from the
 * boards they can reach, and nobody can reach this one. What the soft delete
 * buys is a window — `tasks:purge-deleted` issues the DELETE after
 * `config('tasks.purge_retention_days')` — in which the row is still there for
 * somebody with a shell. So the board's name is typed into the dialog, the
 * rule /system/users states for an account.
 *
 * ⚠️ READ OVER `pgsql_reporting`, WRITTEN UNDER THE POLICIES. The superadmin
 * asking is, in the normal case, a member of none of the workspaces holding
 * these boards, so the application connection would answer with an empty page
 * and call it good news. The write applies that board's workspace as the
 * context and restores whatever was there — the shape
 * {@see \App\Services\WorkspaceDeletion::purge()} proves out — and then reads
 * back past every policy to check the row really moved.
 *
 * @package App\Http\Controllers
 */

namespace App\Http\Controllers;

use App\Http\Controllers\Concerns\RendersSystemScreen;
use App\Models\Space;
use App\Services\OrphanedSpaces;
use App\Services\System\Pager;
use App\Services\SystemAudit;
use App\Services\TaskRuleViolation;
use App\Services\TaskSpaceService;
use App\Services\WorkspacePicker;
use App\Support\Formatter;
use App\Support\Tenancy\Reporting;
use App\Support\Tenancy\TenantContext;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\DB;
use Inertia\Response as InertiaResponse;
use RuntimeException;

class SystemSpacesController extends Controller
{
    use RendersSystemScreen;

    public function __construct(
        private readonly OrphanedSpaces $orphans,
        private readonly TaskSpaceService $spaces,
        private readonly SystemAudit $audit,
    ) {
    }

    /**
     * GET /system/spaces
     *
     * ⚠️ EVERY SENTENCE IS BUILT HERE, NEVER IN THE BROWSER. `System/Spaces` is
     * a Tier A view (see `resources/js/ui/system/SpacesView.tsx`) that reads no
     * translator and formats no number — `reasonLabel`, `confirmBody`,
     * `confirmTyped` and every date/count below are the finished sentence, in
     * exactly the words `spaces.blade.php` used to print.
     *
     * @param Request $request
     * @return InertiaResponse
     */
    public function show(Request $request): InertiaResponse
    {
        // Guarded rather than cast — `?q[]=` hands `query()` an array, and
        // `(string)` on one is the literal "Array" plus a warning.
        $search = WorkspacePicker::search($request->query('q'));

        // ⚠️ THE PAGER IS BUILT BEFORE THE QUERY AND COMPLETED AFTER IT.
        // This list learns how many matched from a window function computed
        // WITH the rows, so the total does not exist until the offset has
        // already been applied. See Pager::withMatched().
        $pager = Pager::from($request->query('page'));

        $found = $this->orphans->all($search, $pager->offset());

        $pager = $pager->withMatched($found['matched']);

        $retention = (int) config('tasks.purge_retention_days');

        $boards = array_map(function (array $board) use ($retention): array {
            $suspended = $board['reason'] === OrphanedSpaces::REASON_SUSPENDED;

            return [
                'id' => $board['id'],
                'name' => $board['name'],
                'archived' => $board['archived'],
                'archivedChip' => $board['archived'] ? __('app.system_space_archived') : null,
                'workspace' => $board['workspace'],
                'tasks' => Formatter::number($board['tasks'], 0),
                'reason' => $board['reason'],
                'reasonLabel' => __('app.system_space_reason_' . $board['reason']),
                // ⚠️ THE REMEDY BESIDE THE REASON, for the two rows that are
                // not prunable — see spaces.blade.php's own `@if`/`@elseif`.
                'reasonHint' => match ($board['reason']) {
                    OrphanedSpaces::REASON_SUSPENDED => __('app.system_space_reason_suspended_hint'),
                    OrphanedSpaces::REASON_DANGLING => __('app.system_space_reason_dangling_hint'),
                    default => null,
                },
                'created' => Formatter::date($board['created']),
                'suspended' => $suspended,
                'canTrash' => !$suspended,
                'confirmBody' => __('app.system_space_trash_body', [
                    'name' => $board['name'],
                    'workspace' => $board['workspace'],
                    'tasks' => trans_choice(
                        'app.system_spaces_tasks_count',
                        $board['tasks'],
                        ['count' => $board['tasks']]
                    ),
                ]),
                'confirmTyped' => __('app.system_space_trash_confirm', ['name' => $board['name']]),
            ];
        }, $found['rows']);

        return $this->systemScreen($request, 'System/Spaces', __('app.system_spaces'), [
            'boards' => $boards,
            'matched' => $found['matched'],
            'matchedChip' => trans_choice(
                'app.system_spaces_count',
                $found['matched'],
                ['count' => $found['matched']]
            ),
            'search' => $search,
            // ⚠️ EXACTLY THIS SHAPE, UNDER EXACTLY THIS KEY. Every `/system`
            // screen's Pager.tsx and its own tests rely on it.
            'pager' => $pager->props('/system/spaces', ['q' => $search]),
            'lead' => __('app.system_spaces_lead'),
            'retentionNote' => __('app.system_space_trash_note', ['days' => $retention]),
            'labels' => [
                'colSpace' => __('app.system_spaces_col_space'),
                'colWorkspace' => __('app.system_spaces_col_workspace'),
                'colTasks' => __('app.system_spaces_col_tasks'),
                'colReason' => __('app.system_spaces_col_reason'),
                'colCreated' => __('app.system_spaces_col_created'),
                'searchLabel' => __('app.system_spaces_search'),
                'searchPlaceholder' => __('app.system_spaces_search'),
                'go' => __('app.usage_workspace_go'),
                'trash' => __('app.system_space_trash'),
                'cancel' => __('app.js.confirm_cancel'),
                'none' => __('app.system_spaces_none'),
                // `Pager.tsx` is Tier A and takes these as plain labels — see
                // `App\Services\System\Pager::props()`'s own docblock for why
                // they are not part of that array.
                'pagerPrevious' => __('app.system_pager_previous'),
                'pagerNext' => __('app.system_pager_next'),
            ],
        ]);
    }

    /**
     * POST /system/spaces/{space}/trash
     *
     * @param Request $request
     * @param int $space
     * @return RedirectResponse
     */
    public function trash(Request $request, int $space): RedirectResponse
    {
        // ⚠️ THE ROW FIRST, SO THE REFUSALS CAN TELL EACH OTHER APART.
        // {@see OrphanedSpaces::reasonFor()} answers null for four different
        // states — reachable, gone, already binned, workspace winding up — and
        // reporting all four as "somebody can open that space now" sends a
        // superadmin looking for a member who is not there.
        $row = DB::connection(Reporting::CONNECTION)
            ->table('spaces as s')
            ->join('tenants as t', 't.id', '=', 's.tenant_id')
            ->where('s.id', $space)
            ->first(['s.id', 's.name', 's.tenant_id', 's.deleted_at', 't.delete_after']);

        if ($row === null) {
            return $this->answer($request, __('app.system_space_unknown'), 'error');
        }

        if ($row->deleted_at !== null) {
            return $this->answer($request, __('app.system_space_already_binned'), 'error');
        }

        if ($row->delete_after !== null) {
            return $this->answer($request, __('app.system_space_workspace_closing'), 'error');
        }

        // ⚠️ ASKED AGAIN, NOT TAKEN FROM THE PAGE. The list is what was true
        // when it was rendered; between then and the press the board may have
        // been given a member, had a suspension lifted, or been opened to the
        // whole workspace.
        $reason = $this->orphans->reasonFor($space);

        if ($reason === null) {
            return $this->answer($request, __('app.system_space_reachable'), 'error');
        }

        // ⚠️ THE RECOVERABLE ONE IS REFUSED HERE AND NOT ONLY IN THE MARKUP.
        // A button that is not drawn is not a rule.
        if ($reason === OrphanedSpaces::REASON_SUSPENDED) {
            return $this->answer($request, __('app.system_space_suspended_refused'), 'error');
        }

        // ⚠️ THE NAME IS TYPED, as the address is on /system/users and in the
        // workspace's own danger dialog. This button sits in a row among many,
        // the dialog is opened by whichever row was pressed, and nobody in the
        // product can take the board back out of the bin afterwards.
        $typed = mb_strtolower(trim((string) $request->input('name', '')));

        if ($typed === '' || $typed !== mb_strtolower(trim((string) $row->name))) {
            return $this->answer($request, __('app.system_space_name_mismatch'), 'error');
        }

        try {
            if (!$this->trashIn((int) $row->tenant_id, $space)) {
                return $this->answer($request, __('app.system_space_unknown'), 'error');
            }
        } catch (TaskRuleViolation $refusal) {
            // ⚠️ A PERSONAL BOARD IS STILL REFUSED, AND A DANGLING ONE CAN BE
            // ONE. `TaskSpaceService` will not delete a board whose
            // `personal_user_id` is set — the unique key is why — and the
            // `dangling` reason is precisely the state where that column still
            // names an account that has gone. Uncaught, the one row type this
            // page exists to clean up answered the superadmin with a 500.
            return $this->answer($request, __('app.system_space_personal_refused'), 'error');
        }

        // ⚠️ THE WORKSPACE IS IN `details` AND NOT IN `subject_id`. The subject
        // is the board — that is what was binned — and the company it belonged
        // to is the fact somebody reading this back a year later needs in order
        // to know which customer they are looking at, with no row left to join
        // to once the wind-up completes.
        $this->audit->space(SystemAudit::SPACE_TRASHED, $space, (string) $row->name, [
            'workspace_id' => (int) $row->tenant_id,
            'reason' => $reason,
        ]);

        return $this->answer($request, __('app.system_space_trashed', ['name' => $row->name]));
    }

    /**
     * Back to the page, with the search it was reading and a word about what
     * happened — the shape {@see SystemUsersController::answer()} states for
     * the section.
     *
     * @param Request $request
     * @param string $message
     * @param string $type
     * @return RedirectResponse
     */
    private function answer(Request $request, string $message, string $type = 'success'): RedirectResponse
    {
        $this->setFlashMessage($message, $type);

        $search = WorkspacePicker::search($request->input('q'));

        return redirect('/system/spaces' . ($search === '' ? '' : '?' . http_build_query(['q' => $search])));
    }

    /**
     * The write, inside the board's own workspace.
     *
     * ⚠️ THE CONTEXT IS APPLIED AND RESTORED IN A `finally`, the shape
     * {@see \App\Services\WorkspaceDeletion::purge()} states: this runs inside
     * a request whose session belongs to somebody, and leaving the superadmin's
     * process pointed at a customer's workspace is how the next query on the
     * same request reads rows nobody asked for.
     *
     * ⚠️ AND IT IS PROVED AFTERWARDS, over the one role that can see the row
     * whatever the context is. A soft delete narrowed by a policy is an
     * `UPDATE 0`: silent, and about a board nobody is watching.
     *
     * @param int $tenantId
     * @param int $spaceId
     * @return void
     */
    private function trashIn(int $tenantId, int $spaceId): bool
    {
        $restore = TenantContext::current();
        $board = null;

        try {
            TenantContext::apply([$tenantId], $tenantId);

            // ⚠️ NULL IS AN ANSWER, NOT A FAILURE. The reporting read found the
            // row; this one asks under the policies and with `SoftDeletes` on,
            // so it can come back empty for a board somebody binned between the
            // two reads. That is a refusal to report to the operator, not a
            // 500 — the throw below is for the case where the delete DID run
            // and the row did not move.
            $board = Space::query()->find($spaceId);

            if ($board !== null) {
                $this->spaces->deleteUnreachable($board, (int) Auth::id());
            }
        } finally {
            $restore['ids'] === []
                ? TenantContext::clear()
                : TenantContext::apply($restore['ids'], $restore['active']);
        }

        if ($board === null) {
            return false;
        }

        $gone = DB::connection(Reporting::CONNECTION)
            ->table('spaces')->where('id', $spaceId)->whereNotNull('deleted_at')->exists();

        if (!$gone) {
            throw new RuntimeException(
                "Board {$spaceId} is still in its workspace after being trashed. The row is readable "
                . 'over the reporting connection with no deleted_at.'
            );
        }

        return true;
    }
}
