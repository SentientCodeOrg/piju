<?php

/**
 * System › Orphaned workspaces: the ones nobody is in, and the clock.
 *
 * ⚠️ AN EMPTY WORKSPACE CANNOT WIND ITSELF UP, WHICH IS WHY THIS PAGE EXISTS.
 * Every route that would — schedule the deletion, cancel it, change the plan,
 * invite somebody back — carries `tenant.admin`, and a workspace whose last
 * member has gone has no admin to satisfy it. The row sits in `tenants` with
 * its boards and its tasks under it, reachable by nobody and removable by
 * nobody, and on an instance with billing it goes on being a subject of one.
 *
 * ⚠️ IT SCHEDULES RATHER THAN DELETES, and that is the product's own shape for
 * this rather than a softening. `tenants.delete_after` is a DEADLINE:
 * {@see \App\Services\WorkspaceDeletion} writes the date,
 * {@see \App\Console\Commands\PurgeWorkspaces} is the only thing that ever
 * issues the DELETE, and every one of the tenant tables cascades from that row
 * — there is no undo for it anywhere in this product. Seven days is what an
 * admin gets; a superadmin winding up somebody else's workspace gets the same,
 * and the cancel below is the only place that clock can be stopped.
 *
 * ⚠️ SUSPENDED IS LISTED AND NEVER OFFERED THE CLOCK, the rule
 * {@see SystemSpacesController} states one floor down: a suspension keeps every
 * row, role and roster precisely so that lifting it puts people back where they
 * were, and a workspace whose people are suspended is empty today and theirs
 * again tomorrow.
 *
 * ⚠️ READ OVER `pgsql_reporting`, WRITTEN UNDER THE POLICIES. A superadmin is a
 * member of none of these by construction, so the application connection would
 * answer with an empty page; and `TenantContext::actIn()` — which is what
 * `WorkspaceDeletion` calls — returns in SILENCE for a tenant that is not in
 * the membership list, so the UPDATE would be refused by the policy and report
 * nothing. The context is applied explicitly, restored in a `finally`, and the
 * write is read back past every policy.
 *
 * @package App\Http\Controllers
 */

namespace App\Http\Controllers;

use App\Http\Controllers\Concerns\RendersSystemScreen;
use App\Services\OrphanedWorkspaces;
use App\Services\SpaceFileLister;
use App\Services\System\WorkspaceRecord;
use App\Services\System\Pager;
use App\Services\SystemAudit;
use App\Services\WorkspaceDeletion;
use App\Services\WorkspacePicker;
use App\Support\Formatter;
use App\Support\Tenancy\Plans;
use App\Support\Tenancy\Reporting;
use App\Support\Tenancy\TenantContext;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Lang;
use Inertia\Response as InertiaResponse;
use RuntimeException;
use Symfony\Component\HttpKernel\Exception\NotFoundHttpException;
use Throwable;

class SystemWorkspacesController extends Controller
{
    use RendersSystemScreen;

    public function __construct(
        private readonly OrphanedWorkspaces $orphans,
        private readonly WorkspaceDeletion $deletion,
        private readonly SystemAudit $audit,
        private readonly WorkspaceRecord $record,
    ) {
    }

    /**
     * What the workspace page sends so a verb answers back on it.
     *
     * ⚠️ A TOKEN, NEVER A URL — the rule {@see SystemUsersController::RETURN_PERSON}
     * states, for the same reason: the body may say WHICH OF TWO PLACES and
     * never where.
     */
    public const RETURN_WORKSPACE = 'workspace';

    /**
     * GET /system/workspaces/{tenant} — one workspace, whole.
     *
     * ⚠️ THE LIST ABOVE IS DELIBERATELY ONLY THE ORPHANS, so until this page
     * existed the ordinary question had no screen: open workspace 42, who is
     * in it, what plan, is a clock running, what is it costing. The Usage
     * picker drills into COUNTS and answers none of the rest.
     *
     * ⚠️ AND IT REACHES EVERY WORKSPACE, NOT ONLY THIS SECTION'S. The verbs do
     * not: winding one up is still refused for a workspace somebody can reach,
     * and the page says which of the two it is looking at rather than drawing
     * a button that will say no.
     *
     * @param Request $request
     * @param int $tenant
     * @return InertiaResponse
     */
    public function workspace(Request $request, int $tenant): InertiaResponse
    {
        $found = $this->record->find($tenant);

        if ($found === null) {
            throw new NotFoundHttpException();
        }

        $dueDate = $found['delete_after'];
        $orphanReason = $found['orphan_reason'];

        // ⚠️ THE BLADE PAGE'S EXACT `@elseif` CHAIN. The verb is four-way here
        // because the page reaches every workspace while the verbs do not —
        // see SystemWorkspacesController's own class docblock and
        // WorkspaceView's.
        $verb = $dueDate !== null
            ? 'cancel'
            : ($orphanReason === null
                ? 'occupied'
                : ($orphanReason === OrphanedWorkspaces::REASON_SUSPENDED ? 'suspended' : 'schedule'));

        $verbHint = match ($verb) {
            'occupied' => __('app.system_workspace_occupied'),
            'suspended' => __('app.system_workspace_suspended_refused'),
            default => null,
        };

        $facts = [
            ['label' => __('app.system_users_col_tier'), 'value' => __(Plans::label($found['plan']))],
            ['label' => __('app.system_users_col_created'), 'value' => Formatter::date($found['created'])],
        ];

        if ($found['owner_email'] !== null) {
            $facts[] = ['label' => __('app.system_workspace_owner'), 'value' => $found['owner_email']];
        }

        $facts[] = ['label' => __('app.system_workspace_max_teams'), 'value' => Formatter::number($found['max_teams'], 0)];
        $facts[] = ['label' => __('app.system_workspace_max_admins'), 'value' => Formatter::number($found['max_admins'], 0)];
        // ⚠️ `system_workspace_due` IS THE BARE LABEL ("Winding up on"); the
        // dated sentence the list's chip prints is `system_workspace_deleting`.
        // They were one key defined twice in `lang/*/app.php`, the later
        // winning, and this card read "Deleting :date" for as long as it
        // existed — see the lang files' own note beside the renamed key.
        $facts[] = [
            'label' => __('app.system_workspace_due'),
            'value' => $dueDate === null ? __('app.field_no') : Formatter::date($dueDate),
        ];

        $people = array_map(fn (array $person): array => [
            'id' => $person['id'],
            'href' => '/system/users/' . $person['id'],
            'name' => $person['name'],
            'email' => $person['email'],
            'role' => __('profile.role_' . $person['role']),
            'lastLogin' => $person['last_login'] === null
                ? __('app.system_user_last_login_never')
                : Formatter::date($person['last_login'], true),
            // ⚠️ TWO SUSPENSIONS, KEPT APART — the Blade page's own note.
            'state' => !$person['active']
                ? ['label' => __('app.system_user_state_suspended'), 'chip' => true]
                : ($person['suspended_at'] !== null
                    ? ['label' => __('app.system_user_suspended_here'), 'chip' => true]
                    : ['label' => __('app.system_user_state_active'), 'chip' => false]),
        ], $found['people']);

        $teams = array_map(
            fn (array $team): string => $team['name'] . ' · ' . Formatter::number($team['people'], 0)
                . ($team['archived'] ? ' · ' . __('app.system_user_team_archived') : ''),
            $found['teams']
        );

        $counts = [];
        foreach ($found['counts'] as $key => $value) {
            $counts[] = [
                'label' => Lang::has('app.system_workspace_count_' . $key)
                    ? __('app.system_workspace_count_' . $key)
                    : $key,
                'value' => $key === 'files_bytes' ? SpaceFileLister::weightLabel((int) $value) : Formatter::number($value, 0),
            ];
        }

        $spacesCount = $found['counts']['spaces'] ?? 0;
        $tasksCount = $found['counts']['tasks'] ?? 0;

        $waiver = $found['waiver']['status'] === null ? null : [
            // ⚠️ TRANSLATED THROUGH THE SAME `app.waiver_status_*` KEYS THE
            // NON-PROFITS PAGE USES. The Blade page printed the raw code —
            // "granted" in an Italian reader's console — because it was
            // written after that page and never borrowed the line.
            'status' => __('app.waiver_status_' . $found['waiver']['status']),
            'until' => $found['waiver']['until'] === null ? null : Formatter::date($found['waiver']['until']),
            'note' => $found['waiver']['note'],
        ];

        $chips = [__(Plans::label($found['plan']))];
        $chips[] = $found['personal'] ? __('app.usage_tier_personal_one') : __('app.usage_tier_workspace_one');

        if ($dueDate !== null) {
            $chips[] = __('app.system_workspace_due_chip');
        }

        return $this->systemScreen($request, 'System/Workspace', $found['name'], [
            'workspace' => [
                'id' => $found['id'],
                'name' => $found['name'],
                'chips' => $chips,
                'links' => [
                    'back' => '/system/workspaces',
                    'usage' => '/system/usage?workspace=' . $found['id'],
                ],
                'facts' => $facts,
                'waiver' => $waiver,
                'people' => $people,
                'peopleCapped' => $found['capped']['people']
                    ? __('app.system_detail_capped', ['count' => count($people)])
                    : null,
                'nobody' => __('app.system_workspace_nobody'),
                'teams' => $teams,
                'noTeams' => __('app.system_workspace_no_teams'),
                'teamsCapped' => $found['capped']['teams']
                    ? __('app.system_detail_capped', ['count' => count($teams)])
                    : null,
                'counts' => $counts,
                'ai' => [
                    ['label' => __('app.system_workspace_ai_month'), 'value' => Formatter::currency($found['ai']['usd_month'], 'USD')],
                    ['label' => __('app.system_workspace_ai_all_time'), 'value' => Formatter::currency($found['ai']['usd_all_time'], 'USD')],
                    ['label' => __('app.system_workspace_ai_calls'), 'value' => Formatter::number($found['ai']['calls_month'], 0)],
                ],
                'verb' => $verb,
                'verbHint' => $verbHint,
                'confirmBody' => __('app.system_workspace_schedule_body', [
                    'days' => WorkspaceDeletion::GRACE_DAYS,
                    'name' => $found['name'],
                    'spaces' => trans_choice('app.system_workspace_spaces_count', $spacesCount, ['count' => $spacesCount]),
                    'tasks' => trans_choice('app.system_workspace_tasks_count', $tasksCount, ['count' => $tasksCount]),
                ]),
                'confirmTyped' => __('app.system_workspace_schedule_confirm', ['name' => $found['name']]),
            ],
            // See RETURN_WORKSPACE: a token the detail screen sends back on
            // every verb, so `answer()` redirects here rather than to the list.
            'returnToken' => self::RETURN_WORKSPACE,
            'labels' => [
                'back' => __('app.system_workspace_back'),
                'seeUsage' => __('app.system_workspace_see_usage'),
                'factsHeading' => __('app.system_workspace_facts'),
                'nonprofitsHeading' => __('app.system_nonprofits'),
                'peopleHeading' => __('app.system_workspace_people'),
                'teamsHeading' => __('app.system_workspace_teams'),
                'workHeading' => __('app.system_workspace_work'),
                'aiHeading' => __('app.ai_usage'),
                'verbsHeading' => __('app.system_user_verbs'),
                'scheduleNote' => __('app.system_workspace_schedule_note'),
                'colPerson' => __('app.usage_col_person'),
                'colEmail' => __('app.system_users_col_email'),
                'colRole' => __('app.system_user_role'),
                'colLastLogin' => __('app.system_users_col_last_login'),
                'colState' => __('app.system_users_col_state'),
                'cancel' => __('app.system_workspace_cancel'),
                'schedule' => __('app.system_workspace_schedule'),
                'dialogCancel' => __('app.js.confirm_cancel'),
            ],
        ]);
    }

    /**
     * GET /system/workspaces
     *
     * @param Request $request
     * @return InertiaResponse|JsonResponse
     */
    public function show(Request $request): InertiaResponse|JsonResponse
    {
        // ⚠️ THE ADDRESS THIS PAGE TOOK WAS THE PICKER'S, AND A BROWSER MAY
        // STILL BE HOLDING A PAGE THAT SAYS SO. The Usage page bakes its
        // `data-endpoint` into the markup, the service worker keeps serving old
        // HTML after a deploy (AGENTS.md says to plan for that window), and
        // workspace-select.js swallows a failed fetch into an empty list — so
        // the picker would have gone quiet rather than broken, which is worse.
        // It asks with `Accept: application/json` and a page load never does,
        // so the two are told apart exactly.
        //
        // Delete this once no browser can be holding markup from before
        // 2026-09-04; the picker's own address is /system/workspaces/picker.
        if ($request->expectsJson()) {
            return app(UsageController::class)->workspaces($request, app(WorkspacePicker::class));
        }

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

        $workspaces = array_map(function (array $workspace): array {
            $suspended = $workspace['reason'] === OrphanedWorkspaces::REASON_SUSPENDED;
            $due = $workspace['due'] !== null;

            return [
                'id' => $workspace['id'],
                'name' => $workspace['name'],
                'href' => '/system/workspaces/' . $workspace['id'],
                'dueChip' => $due
                    ? __('app.system_workspace_deleting', ['date' => Formatter::date($workspace['due'])])
                    : null,
                'plan' => __(Plans::label($workspace['plan'])),
                'members' => Formatter::number($workspace['members'], 0),
                'spaces' => Formatter::number($workspace['spaces'], 0),
                'tasks' => Formatter::number($workspace['tasks'], 0),
                'reason' => $workspace['reason'],
                'reasonLabel' => __('app.system_workspace_reason_' . $workspace['reason']),
                'reasonHint' => $suspended
                    ? __('app.system_workspace_reason_suspended_hint')
                    : ($workspace['reason'] === OrphanedWorkspaces::REASON_DANGLING
                        ? __('app.system_workspace_reason_dangling_hint', ['id' => $workspace['person']])
                        : null),
                'created' => Formatter::date($workspace['created']),
                'suspended' => $suspended,
                // ⚠️ THE BLADE PAGE'S EXACT BRANCH: cancel when due, schedule
                // when neither that nor a suspension is true, else nothing.
                'verb' => $due ? 'cancel' : ($suspended ? null : 'schedule'),
                'confirmBody' => __('app.system_workspace_schedule_body', [
                    'days' => WorkspaceDeletion::GRACE_DAYS,
                    'name' => $workspace['name'],
                    'spaces' => trans_choice('app.system_workspace_spaces_count', $workspace['spaces'], ['count' => $workspace['spaces']]),
                    'tasks' => trans_choice('app.system_workspace_tasks_count', $workspace['tasks'], ['count' => $workspace['tasks']]),
                ]),
                'confirmTyped' => __('app.system_workspace_schedule_confirm', ['name' => $workspace['name']]),
            ];
        }, $found['rows']);

        return $this->systemScreen($request, 'System/Workspaces', __('app.system_workspaces'), [
            'workspaces' => $workspaces,
            'matched' => $found['matched'],
            'matchedChip' => trans_choice('app.system_workspaces_count', $found['matched'], ['count' => $found['matched']]),
            'search' => $search,
            'lead' => __('app.system_workspaces_lead'),
            'scheduleNote' => __('app.system_workspace_schedule_note'),
            'pager' => $pager->props('/system/workspaces', ['q' => $search]),
            'labels' => [
                'colWorkspace' => __('app.system_workspaces_col_workspace'),
                'colPlan' => __('app.system_workspaces_col_plan'),
                'colMembers' => __('app.system_workspaces_col_members'),
                'colSpaces' => __('app.system_workspaces_col_spaces'),
                'colTasks' => __('app.system_workspaces_col_tasks'),
                'colReason' => __('app.system_workspaces_col_reason'),
                'colCreated' => __('app.system_workspaces_col_created'),
                'searchLabel' => __('app.system_workspaces_search'),
                'searchPlaceholder' => __('app.system_workspaces_search'),
                'go' => __('app.usage_workspace_go'),
                'cancel' => __('app.system_workspace_cancel'),
                'schedule' => __('app.system_workspace_schedule'),
                'dialogCancel' => __('app.js.confirm_cancel'),
                'none' => __('app.system_workspaces_none'),
                'pagerPrevious' => __('app.system_pager_previous'),
                'pagerNext' => __('app.system_pager_next'),
            ],
        ]);
    }

    /**
     * POST /system/workspaces/{tenant}/schedule
     *
     * @param Request $request
     * @param int $tenant
     * @return RedirectResponse
     */
    public function schedule(Request $request, int $tenant): RedirectResponse
    {
        $row = $this->rowFor($tenant);

        if ($row === null) {
            return $this->answer($request, __('app.system_workspace_unknown'), 'error');
        }

        if ($row->delete_after !== null) {
            return $this->answer($request, __('app.system_workspace_already_due'), 'error');
        }

        // ⚠️ ASKED AGAIN, NOT TAKEN FROM THE PAGE. Between the render and the
        // press somebody may have been invited back in, or a suspension lifted.
        $reason = $this->orphans->reasonFor($tenant);

        if ($reason === null) {
            return $this->answer($request, __('app.system_workspace_occupied'), 'error');
        }

        // ⚠️ REFUSED HERE AND NOT ONLY IN THE MARKUP. A button that is not
        // drawn is not a rule, and the form can be posted by hand.
        if ($reason === OrphanedWorkspaces::REASON_SUSPENDED) {
            return $this->answer($request, __('app.system_workspace_suspended_refused'), 'error');
        }

        if (!$this->confirmed($request, (string) $row->name)) {
            return $this->answer($request, __('app.system_workspace_name_mismatch'), 'error');
        }

        $when = $this->wrote($request, fn (): mixed => $this->inWorkspace(
            $tenant,
            fn (): mixed => $this->deletion->schedule($tenant)
        ));

        if ($when === null) {
            return $this->answer($request, __('app.system_workspace_not_written'), 'error');
        }

        // ⚠️ AND THE PROOF IS OUTSIDE THAT, DELIBERATELY. A write that FAILED
        // is a message; a write that reported success over a policy that
        // refused it in silence is the alarm this whole section is built
        // around, and swallowing it into the same sentence would hide the one
        // of the two that nobody would ever notice.
        $this->proveDue($tenant, true);

        // ⚠️ AFTER THE PROOF, NOT BEFORE IT. The proof is what tells a write
        // that reported success apart from a write a policy refused in silence,
        // and an audit entry written above it would assert the wind-up was set
        // on precisely the occasion it was not.
        $this->audit->workspace(SystemAudit::WORKSPACE_SCHEDULED, $tenant, (string) $row->name, [
            'delete_after' => (string) $when,
            'reason' => $reason,
        ]);

        return $this->answer($request, __('app.system_workspace_scheduled', [
            'name' => $row->name,
            'date' => Formatter::date($when),
        ]));
    }

    /**
     * POST /system/workspaces/{tenant}/cancel
     *
     * ⚠️ NO TYPED NAME, AND THE ASYMMETRY IS THE POINT. Stopping a clock is the
     * safe direction: the workspace it saves is one that was about to be
     * deleted for ever, and asking somebody to type a name to UNDO a deletion
     * is friction aimed at the wrong act.
     *
     * @param Request $request
     * @param int $tenant
     * @return RedirectResponse
     */
    public function cancel(Request $request, int $tenant): RedirectResponse
    {
        $row = $this->rowFor($tenant);

        if ($row === null) {
            return $this->answer($request, __('app.system_workspace_unknown'), 'error');
        }

        if ($row->delete_after === null) {
            return $this->answer($request, __('app.system_workspace_not_due'), 'error');
        }

        // ⚠️ AND IT IS ONE OF THIS PAGE'S, WHICH THE VERB HAS TO ASK FOR
        // ITSELF. Every workspace with a clock on it is not on this page —
        // most of them are healthy companies whose own admin pressed the
        // button on their own danger page, and this route takes an id. Without
        // this a stray post, or a press one row out on a list whose ids nobody
        // can see, calls off a deletion a customer asked for and tells neither
        // of them. A SUSPENDED one IS ours and IS allowed: stopping a clock is
        // the safe direction, and that workspace comes back the moment somebody
        // lifts the suspension.
        if ($this->orphans->reasonFor($tenant) === null) {
            return $this->answer($request, __('app.system_workspace_not_ours'), 'error');
        }

        if (!$this->wrote($request, fn (): mixed => $this->inWorkspace($tenant, function () use ($tenant): void {
            $this->deletion->cancel($tenant);
        }))) {
            return $this->answer($request, __('app.system_workspace_not_written'), 'error');
        }

        $this->proveDue($tenant, false);

        $this->audit->workspace(SystemAudit::WORKSPACE_CANCELLED, $tenant, (string) $row->name, [
            'delete_after_was' => (string) $row->delete_after,
        ]);

        return $this->answer($request, __('app.system_workspace_cancelled', ['name' => $row->name]));
    }

    /**
     * The workspace, read past every policy.
     *
     * @param int $tenantId
     * @return object|null
     */
    private function rowFor(int $tenantId): ?object
    {
        return DB::connection(Reporting::CONNECTION)
            ->table('tenants')->where('id', $tenantId)->first(['id', 'name', 'delete_after']);
    }

    /**
     * Whether the name was typed, case and padding forgiven.
     *
     * ⚠️ THE NAME IS TYPED, as the address is on /system/users. This button
     * sits in a row among many and the dialog is opened by whichever row was
     * pressed, so two clicks one row out schedules the deletion of a company
     * that had nothing wrong with it.
     *
     * @param Request $request
     * @param string $name
     * @return bool
     */
    private function confirmed(Request $request, string $name): bool
    {
        $typed = mb_strtolower(trim((string) $request->input('name', '')));

        return $typed !== '' && $typed === mb_strtolower(trim($name));
    }

    /**
     * Run something inside that workspace, and put the context back.
     *
     * ⚠️ `WorkspaceDeletion` MOVES THE ACTIVE TENANT WITH `actIn()`, WHICH
     * RETURNS IN SILENCE for a tenant that is not in the membership list — and
     * a superadmin is in none of these. Without the context applied here the
     * UPDATE is refused by the policy, reports `UPDATE 0`, and says so to
     * nobody: the failure this whole section is written against.
     *
     * ⚠️ RESTORED IN A `finally`, the shape {@see \App\Services\WorkspaceDeletion::purge()}
     * states: this runs inside a request whose session belongs to somebody, and
     * leaving the process pointed at a customer's workspace is how the next
     * query reads rows nobody asked for.
     *
     * @param int $tenantId
     * @param callable $work
     * @return mixed
     */
    private function inWorkspace(int $tenantId, callable $work): mixed
    {
        $restore = TenantContext::current();

        try {
            TenantContext::apply([$tenantId], $tenantId);

            return $work();
        } finally {
            $restore['ids'] === []
                ? TenantContext::clear()
                : TenantContext::apply($restore['ids'], $restore['active']);
        }
    }

    /**
     * Run the write, and say whether it ran at all.
     *
     * ⚠️ A FAILED WRITE IS A SENTENCE, NOT A 500. Everything else this section
     * answers is a line of prose on the page the operator is already looking
     * at; a deadlock on `tenants` or a timeout inside `WorkspaceDeletion` used
     * to be a blank error screen instead, with nothing to say whether the clock
     * had started. {@see proveDue()} is deliberately NOT inside this — a write
     * that reports success over a policy that refused it is the failure nobody
     * would notice, and it has to keep throwing.
     *
     * @param Request $request
     * @param callable $work
     * @return mixed The work's own answer, or null when it threw.
     */
    private function wrote(Request $request, callable $work): mixed
    {
        try {
            return $work() ?? true;
        } catch (Throwable $e) {
            report($e);

            return null;
        }
    }

    /**
     * That the clock really moved, read past every policy.
     *
     * @param int $tenantId
     * @param bool $due
     * @return void
     */
    private function proveDue(int $tenantId, bool $due): void
    {
        $now = DB::connection(Reporting::CONNECTION)
            ->table('tenants')->where('id', $tenantId)->value('delete_after');

        if (($now !== null) !== $due) {
            throw new RuntimeException(
                "Workspace {$tenantId}: delete_after is " . ($now === null ? 'still null' : (string) $now)
                . ', which is not what was just written. A policy refused the UPDATE in silence.'
            );
        }
    }

    /**
     * Back to the page, with the search it was reading and a word about what
     * happened.
     *
     * @param Request $request
     * @param string $message
     * @param string $type
     * @return RedirectResponse
     */
    private function answer(Request $request, string $message, string $type = 'success'): RedirectResponse
    {
        // See RETURN_WORKSPACE: a token chooses between two places, and the
        // address is built here from the route's own id.
        if ($request->input('return') === self::RETURN_WORKSPACE) {
            $tenant = (int) $request->route('tenant');

            if ($tenant > 0) {
                $this->setFlashMessage($message, $type);

                return redirect('/system/workspaces/' . $tenant);
            }
        }

        $this->setFlashMessage($message, $type);

        $search = WorkspacePicker::search($request->input('q'));

        return redirect('/system/workspaces' . ($search === '' ? '' : '?' . http_build_query(['q' => $search])));
    }
}
