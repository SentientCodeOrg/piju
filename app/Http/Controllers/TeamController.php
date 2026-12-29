<?php

/**
 * Team Controller
 *
 * Teams are workspace-level, not per-space: a team outlives any space it is
 * granted on, and its roster changes the access of every space at once. So
 * every route here carries `tenant.admin`: the roster is the workspace's,
 * and creating teams is what the tenant role is FOR.
 *
 * ⚠️ `tenant.admin` ASKS ABOUT THE SESSION'S WORKSPACE, and actOn() then
 * moves to the team's. TaskTeamService::assertCanManageTeams() asks again,
 * about the team's, so running some other workspace manages none of this
 * one's teams.
 *
 * @package App\Http\Controllers
 */

namespace App\Http\Controllers;

use App\Contracts\HostDirectory;
use App\Http\Controllers\Controller;
use App\Http\Controllers\Concerns\ManagesWorkspace;
use App\Http\Controllers\Concerns\RendersSectionScreen;
use App\Http\Controllers\Concerns\ResolvesTaskAccess;
use App\Http\Concerns\ReadsScalarRequestInput;
use App\Http\Requests\TeamRequest;
use App\Models\Team;
use App\Services\TaskAccessDenied;
use App\Services\TaskRuleViolation;
use App\Services\TaskTeamService;
use App\Services\WorkspaceSectionContext;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\RedirectResponse;
use App\Support\Tenancy\Plans;
use App\Support\Tenancy\PlanUsage;
use App\Support\Tenancy\TenantContext;
use App\Support\Tenancy\TenantRole;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Inertia\Response as InertiaResponse;

class TeamController extends Controller
{
    use ResolvesTaskAccess;
    use ReadsScalarRequestInput;
    use ManagesWorkspace;
    use RendersSectionScreen;

    /**
     * @param TaskTeamService $teams
     */
    public function __construct(private readonly TaskTeamService $teams)
    {
    }

    /**
     * GET /workspace/teams
     *
     * ⚠️ The PAGE moved under the product's settings tabs; the writes below did
     * not. Their URLs name the team they act on, not the screen they are
     * reached from, and moving them would have been a rename of every endpoint
     * team-admin.js posts to for no gain.
     *
     * ⚠️ NO LONGER `workspaceSectionHeader()`/`workspaceScaffold()`. Both built
     * `sectionWorkspaces`/`sectionWorkspace`/`sectionPlans` for the Blade
     * `app.workspace.nav` partial to draw the section's picker and sub-nav;
     * `Chrome::section()` resolves that itself now, from
     * {@see \App\Services\WorkspaceSectionContext}, shared on every Inertia
     * visit — a controller computing it again would be a second, unread copy.
     *
     * ⚠️ `canEditTeams` IS THE ADMIN OF THE WORKSPACE ON SCREEN. It was
     * `canEditApp()`, "an active member of the ACTIVE workspace", which drew
     * controls for a member the writes refuse:
     * `TaskTeamService::assertCanManageTeams()` asks whether the actor runs
     * the TEAM'S workspace, and `$chosen` is that workspace here. It now
     * answers what `canEdit` does; both props stay because the screen and
     * the shared chrome each read their own.
     *
     * ⚠️ THE MULTI-WORKSPACE HEADING, `data-workspaces` AND `activeWorkspace`
     * ARE GONE. They stood in for a picker that did not exist; the section's
     * header carries one now, above every tab, so a heading repeating which
     * workspace the narrowed list belongs to is the same word twice.
     *
     * @return InertiaResponse|JsonResponse
     */
    public function index(Request $request): InertiaResponse|JsonResponse|RedirectResponse
    {
        $showArchived = $request->boolean('archived');

        // Which workspace the section's header is pointed at. It falls back
        // to the one the request arrived in, so a reader in a single
        // workspace never sees a picker and never needs to.
        $chosen = $this->chosenWorkspace($request);
        $query = $this->workspaceQuery($chosen);

        // A personal workspace has no Teams tab: a kept link lands on General.
        if (!$request->routeIs('api.*') && WorkspaceSectionContext::forRequest($request)['personal']) {
            return redirect('/workspace?workspace=' . $chosen);
        }

        $teams = Team::query()
            // ⚠️ NARROWED TO THE WORKSPACE THE SECTION'S HEADER NAMES. This
            // page used to list every workspace's teams at once, with nothing
            // on screen to say which was which; the section's picker is what
            // replaced that, so a person in two workspaces reaches the other
            // one's teams by switching rather than by scrolling past them.
            ->where('tenant_id', $chosen)
            // ⚠️ `admins`, WHICH IS WHAT THIS MODEL CALLS THE RELATION and what
            // the view below reads. It said `users` — a name Team does not
            // define — and `with()` on a name that does not resolve throws
            // `Call to undefined relationship`. It threw ONLY once a team
            // existed to load: eager loading runs over the rows the query
            // returned, so a workspace with no teams rendered an empty
            // list and a perfectly healthy 200, which is the state this
            // application was developed and seeded in.
            ->with(['admins', 'spaceGrants'])
            ->when(!$showArchived, fn ($q) => $q->active())
            ->orderBy('name')
            ->orderBy('id')
            ->get();

        // The pool a team may be built from: admins who can already read the
        // module. Adding somebody who cannot changes no access — team grants
        // are read through the module gate — so offering them would be
        // offering a choice that does nothing. One workspace now, since the
        // list is narrowed to $chosen; the helper still moves the active
        // workspace there and back, because the directory answers for
        // whichever workspace the connection is acting in. Sent ONCE, as a
        // top-level prop beside `teams` — see the note there.
        $assignable = $this->assignableAdminsByWorkspace([$chosen])[$chosen] ?? [];

        $planMaxTeams = $this->planTeamCeiling($chosen);
        $planTeams = PlanUsage::teams($chosen);
        // ⚠️ WHETHER THIS WORKSPACE'S PLAN HAS TEAMS AT ALL, which is a
        // different question from whether the reader may make one. The
        // Individual plan allows none, and a page that drew an empty list
        // under a New team button would be offering a control
        // `TaskTeamService` refuses — so it says what the plan is instead,
        // and where to change it. Asked of the ROW, not the catalogue, like
        // every other limit check: a superadmin may have adjusted one by
        // hand, and the screen has to agree with the endpoint that refuses.
        // A personal workspace never has members, so it has no teams
        // whatever its plan says; TaskTeamService refuses the create too.
        $personal = $chosen !== 0 && DB::table('tenants')->where('id', $chosen)->whereNotNull('personal_for_user_id')->exists();
        $planAllowsTeams = !$personal && Plans::roomFor($planMaxTeams, 0);
        // Plans::label() answers a KEY ('app.plan_plus'), never a word — see
        // its own docblock — so it is finished with __() here, once, rather
        // than at every place that reads $planName.
        $planName = __(Plans::label($this->planOf($chosen)));

        $lockedHeading = $planAllowsTeams ? null : __('app.teams_locked');
        $planHref = '/workspace' . $query . '#workspace-plan';
        $lockedLines = $planAllowsTeams ? [] : [
            __('app.teams_tier_none', ['plan' => $planName]),
            __('app.teams_locked_hint', ['month' => Plans::billingMonth(app()->getLocale())]),
        ];

        // ⚠️ trans_choice, NOT __(). "1 teams made" is what a flat string
        // gives on the commonest number there is, and the plural rules differ
        // across the three locales this ships in. Two sentences, not one with
        // a number swapped: a plan with no ceiling has no "of 3" to print.
        $tierLine = $planMaxTeams === null
            ? trans_choice('app.teams_tier_unlimited', $planTeams, ['plan' => $planName, 'used' => $planTeams])
            : trans_choice('app.teams_tier_counted', $planTeams, ['plan' => $planName, 'used' => $planTeams, 'max' => $planMaxTeams]);

        $teamsProp = $teams->map(function (Team $team): array {
            $memberCount = $team->admins->count();
            $spaceCount = $team->spaceGrants->count();

            return [
                'id' => (int) $team->id,
                'name' => (string) $team->name,
                'description' => $team->description !== null ? (string) $team->description : null,
                'archived' => $team->archived_at !== null,
                'memberCountLine' => trans_choice('app.member_count', $memberCount, ['count' => $memberCount]),
                'spaceCountLine' => trans_choice('app.space_count', $spaceCount, ['count' => $spaceCount]),
                'members' => $team->admins->map(static fn (object $member): array => [
                    'id' => (int) $member->id,
                    'name' => (string) ($member->full_name ?: $member->username),
                ])->values()->all(),
            ];
        })->values()->all();

        // ⚠️ ARCHIVING TOGGLES A GET, SO IT CARRIES `?workspace=` TOO — the
        // same rule §1.0c states for every write URL this screen builds. A
        // link built without it would drop back to the session's own
        // workspace the moment a reader in another one pressed it.
        $archiveParams = [];
        if (!$showArchived) {
            $archiveParams[] = 'archived=1';
        }
        if ($query !== '') {
            $archiveParams[] = 'workspace=' . $chosen;
        }
        $archiveToggleHref = '/workspace/teams' . ($archiveParams === [] ? '' : '?' . implode('&', $archiveParams));

        return $this->sectionScreen($request, 'App/Workspace/Teams', __('app.teams'), [
            'workspaceId' => $chosen,
            'workspaceQuery' => $query,
            // The same answer twice: `canEdit` for the shared chrome every
            // one of the seven screens carries, `canEditTeams` for this
            // screen's controls — see the docblock.
            'canEdit' => $canEditTeams = TenantRole::isAdminOf($chosen, $this->adminId()),
            'canEditTeams' => $canEditTeams,
            'showArchived' => $showArchived,
            'planAllowsTeams' => $planAllowsTeams,
            'tierLine' => $tierLine,
            // ⚠️ THE FRAGMENT AFTER THE QUERY, NOT BEFORE — everything after
            // `#` is the fragment, so `#workspace-plan?workspace=7` would
            // read as a fragment naming a query string rather than a page
            // carrying one, and the workspace would be silently dropped.
            // `WorkspacePaymentsController`'s sibling link gets this order
            // right; this one has to match it.
            'tierChangeHref' => $planHref,
            'lockedHeading' => $lockedHeading,
            'lockedLines' => $lockedLines,
            'lockedGoHref' => $planHref,
            'teams' => $teamsProp,
            // ⚠️ ONE POOL FOR THE PAGE, NOT ONE PER CARD. The list above is
            // narrowed to $chosen, so every card's pool is the same array —
            // and repeating it per row is what put 60 teams x 150 admins at
            // 400 kB of `<script data-page="app">`, twice the 200 kB budget
            // `TeamsSettingsScreenTest` holds this screen to. The container
            // hands it to each card client-side, so `TeamCard` still reads
            // one already-scoped pool and its own contract does not move.
            'assignable' => $assignable,
            // The app bar's chip: trans_choice, not the raw count, so the
            // commonest number on this screen — one team, or none — reads as
            // a sentence rather than "1 teams".
            'countChip' => trans_choice('app.team_count', $teams->count(), ['count' => $teams->count()]),
            'archiveToggleHref' => $archiveToggleHref,
            'archiveToggleLabel' => $showArchived ? __('app.teams') : __('app.show_archived'),
            'text' => [
                'teams' => __('app.teams'),
                'newTeam' => __('app.new_team'),
                'noTeams' => __('app.no_teams'),
                'noMembers' => __('app.no_members'),
                'teamName' => __('app.team_name'),
                'addMember' => __('app.add_member'),
                'removeMember' => __('app.remove_member'),
                'memberSearch' => __('app.team_member_search'),
                'memberNoMatches' => __('app.team_member_no_matches'),
                'archive' => __('app.archive'),
                'restore' => __('app.restore'),
                'deleteTeam' => __('app.delete'),
                'deleteTeamHint' => __('app.delete_team_hint'),
                'archived' => __('app.archived'),
                'showArchived' => __('app.show_archived'),
                // ⚠️ NOT IN §1.5's LIST, ADDED HERE: the two link labels the
                // Blade draws beside tierLine/lockedHeading
                // (`teams_tier_change`, `teams_locked_go`) had nowhere else to
                // live — `text` is a `Record<string, string>` on every screen
                // precisely so a screen with more strings than the plan
                // enumerated can carry them without a shape change.
                'tierChangeLabel' => __('app.teams_tier_change'),
                'lockedGoLabel' => __('app.teams_locked_go'),
            ],
        ]);
    }

    /**
     * The workspace follows the team from here on.
     *
     * ⚠️ THIS IS WHAT MAKES A TEAM IN ANOTHER WORKSPACE WRITABLE. Every
     * other controller resolves its row through the two seams in
     * ResolvesTaskAccess, which move the active workspace to the row's own
     * before anything is written; this is the only controller that resolves
     * through route-model binding, so it has to say the same thing itself.
     * Without it the team is on the page — reads span every membership — and
     * archiving it is `42501 new row violates row-level security policy`
     * whenever the session is in a different workspace. And the roster
     * check behind every one of these writes asks the directory of the ACTIVE
     * workspace, so it also has to move before the service is asked.
     *
     * @param Team $team
     * @return void
     */
    private function actOn(Team $team): void
    {
        TenantContext::actIn((int) $team->tenant_id);
    }

    /**
     * Act in the workspace a create named, if it named one.
     *
     * `actIn()` refuses a tenant outside the membership list on its own, but
     * quietly — the request's rule is what turns a forged or stale id into a
     * 422 the caller can read, so the quiet refusal here is unreachable.
     *
     * @param Request $request
     * @return void
     */
    private function actInChosen(Request $request): void
    {
        $chosen = (int) $request->input('tenant_id', 0);

        if ($chosen !== 0) {
            TenantContext::actIn($chosen);
        }
    }

    /**
     * The pool for each workspace, keyed by tenant id.
     *
     * Asked by moving the active workspace to each in turn — which is what
     * the directory reads — and putting it back where the request left it, so
     * nothing after this page is rendered is acting somewhere it did not mean
     * to. `actIn()` refuses anything outside the membership list, and the ids
     * come from that list, so every move here is one the person may make.
     *
     * @param array<int, int> $tenantIds
     * @return array<int, array<int, array{id: int, name: string}>>
     */
    private function assignableAdminsByWorkspace(array $tenantIds): array
    {
        $was = TenantContext::active();
        $pools = [];

        foreach ($tenantIds as $tenantId) {
            TenantContext::actIn($tenantId);
            $pools[$tenantId] = $this->assignableAdmins();
        }

        if ($was !== 0) {
            TenantContext::actIn($was);
        }

        return $pools;
    }

    /**
     * Admins who may be put in a team, in the workspace acting now.
     *
     * @return array<int, array{id: int, name: string}>
     */
    private function assignableAdmins(): array
    {
        $ids = $this->access()->appViewerIds();

        if ($ids === []) {
            return [];
        }

        // ⚠️ SORTED ON THE NAME AS DRAWN rather than the raw `full_name` this
        // used to ORDER BY — an admin with no full name now sorts under the
        // handle the picker shows instead of ahead of everybody.
        $people = array_values(app(HostDirectory::class)->users($ids));

        usort($people, static fn (array $a, array $b): int => strcasecmp($a['name'], $b['name']));

        return array_map(static fn (array $person): array => [
            'id' => $person['id'],
            'name' => $person['name'],
        ], $people);
    }

    /**
     * POST /tasks/teams/{team}/archive
     *
     * Archiving keeps every grant the team carries — it only takes the team
     * out of the pickers. Deleting is the destructive one, and it is a
     * separate button.
     *
     * @param Team $team
     * @return JsonResponse
     */
    public function archive(Team $team): JsonResponse
    {
        $this->actOn($team);

        try {
            $this->teams->archive($team, $this->adminId());
        } catch (TaskAccessDenied $e) {
            return $this->denied($e);
        }

        return $this->ok();
    }

    /**
     * POST /tasks/teams/{team}/restore
     *
     * @param Team $team
     * @return JsonResponse
     */
    public function restore(Team $team): JsonResponse
    {
        $this->actOn($team);

        try {
            $this->teams->restore($team, $this->adminId());
        } catch (TaskAccessDenied $e) {
            return $this->denied($e);
        }

        return $this->ok();
    }

    /**
     * POST /tasks/teams
     *
     * @param TeamRequest $request
     * @return JsonResponse
     */
    public function store(TeamRequest $request): JsonResponse
    {
        // ⚠️ WHERE THE NEW TEAM GOES. A create has no row to follow, so the
        // workspace is the caller's to name — validated by TeamRequest
        // against the membership list `tenant_users` holds, never against the
        // body — and left unsaid it is the one the session is in, which is
        // what every create did before there was a choice.
        $this->actInChosen($request);

        try {
            $team = $this->teams->create(
                (string) $request->validated('name'),
                $request->validated('description'),
                $this->adminId()
            );
        } catch (TaskAccessDenied $e) {
            return $this->denied($e);
        } catch (TaskRuleViolation $e) {
            // ⚠️ THE PLAN'S TEAM ALLOWANCE, and it needs a catch of its own or
            // the refusal is a 500. Adding a member has had one since the
            // roster rule landed; creating a team could not break an invariant
            // until the plan gave it one to break.
            return $this->ruleBroken($e);
        }

        return $this->ok(['team_id' => (int) $team->id]);
    }

    /**
     * POST /tasks/teams/{team}/update
     *
     * @param TeamRequest $request
     * @param Team $team
     * @return JsonResponse
     */
    public function update(TeamRequest $request, Team $team): JsonResponse
    {
        $this->actOn($team);

        try {
            $this->teams->update($team, $request->validated(), $this->adminId());
        } catch (TaskAccessDenied $e) {
            return $this->denied($e);
        }

        return $this->ok();
    }

    /**
     * POST /tasks/teams/{team}/delete
     *
     * @param Team $team
     * @return JsonResponse
     */
    public function destroy(Team $team): JsonResponse
    {
        $this->actOn($team);

        try {
            $this->teams->delete($team, $this->adminId());
        } catch (TaskAccessDenied $e) {
            return $this->denied($e);
        }

        return $this->ok();
    }

    /**
     * POST /tasks/teams/{team}/members
     *
     * @param Request $request
     * @param Team $team
     * @return JsonResponse
     */
    public function addMember(Request $request, Team $team): JsonResponse
    {
        $this->actOn($team);

        try {
            $this->teams->addMember($team, $this->intValue($request->input('admin_id')), $this->adminId());
        } catch (TaskAccessDenied $e) {
            return $this->denied($e);
        } catch (TaskRuleViolation $e) {
            // ⚠️ THE ONE RULE THIS ENDPOINT CAN BREAK, and it needs a catch of
            // its own or the refusal is a 500. A roster is what grants access
            // to every space the team is on, so a person from another
            // workspace is refused rather than added; see
            // TaskTeamService::addMember().
            return $this->ruleBroken($e);
        }

        return $this->ok();
    }

    /**
     * POST /tasks/teams/{team}/members/remove
     *
     * @param Request $request
     * @param Team $team
     * @return JsonResponse
     */
    public function removeMember(Request $request, Team $team): JsonResponse
    {
        $this->actOn($team);

        try {
            $this->teams->removeMember($team, $this->intValue($request->input('admin_id')), $this->adminId());
        } catch (TaskAccessDenied $e) {
            return $this->denied($e);
        }

        return $this->ok();
    }
    /**
     * How many teams this workspace's row allows. `null` is unlimited.
     *
     * ⚠️ THE ONE ON SCREEN, NOT THE ACTIVE ONE. The section's header can point
     * this page at any workspace the reader belongs to, and a lock drawn
     * from the session's plan over another company's teams would be the wrong
     * answer confidently given.
     *
     * @param int $tenantId
     * @return int|null
     */
    /**
     * Which plan this workspace is on.
     *
     * @param int $tenantId
     * @return string
     */
    private function planOf(int $tenantId): string
    {
        if ($tenantId === 0) {
            return Plans::INDIVIDUAL;
        }

        return (string) (DB::table('tenants')->where('id', $tenantId)->value('plan') ?? Plans::INDIVIDUAL);
    }

    private function planTeamCeiling(int $tenantId): ?int
    {
        if ($tenantId === 0) {
            return 0;
        }

        $max = DB::table('tenants')->where('id', $tenantId)->value('max_teams');

        return $max === null ? null : (int) $max;
    }

}
