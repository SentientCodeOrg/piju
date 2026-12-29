<?php

namespace App\Http\Controllers\Concerns;

use App\Services\NonprofitWaivers;
use App\Services\WorkspaceDeletion;
use App\Services\WorkspaceImage;
use App\Services\WorkspaceSectionContext;
use App\Support\Locales;
use App\Support\Tenancy\PlanUsage;
use App\Support\Tenancy\Plans;
use App\Support\Tenancy\TenantContext;
use App\Support\Tenancy\TenantRole;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

/**
 * What all three workspace pages have to work out before they draw anything.
 *
 * ⚠️ THE SECTION'S SUBJECT IS NOT THE SESSION'S WORKSPACE, which is what
 * makes this a shared concern rather than three private methods. Every other
 * workspace-wide screen in the product answers for whichever workspace the
 * session is in and never says which; these pages can be pointed at any of
 * them, so the chosen one travels in `?workspace=` on every read and in the
 * PATH on every write — and each of the three has to resolve it the same way
 * or the tabs disagree about which company the reader is looking at.
 *
 * ⚠️ AND `?workspace=` IS CHECKED AGAINST THE MEMBERSHIP LIST, never taken as given.
 * `app.tenant_ids` is written once per request out of `tenant_users` by
 * {@see \App\Http\Middleware\SetTenantContext}, so the most a link can do is
 * name a workspace the reader is already in.
 *
 * @package App\Http\Controllers\Concerns
 */
trait ManagesWorkspace
{
    /**
     * What `workspace.sso` answers now that nothing signs anybody in from
     * outside (the Sentient OS handoff was removed on 2026-11-19).
     *
     * ponytail: kept only because desktop builds up to 0.1.32 bundle a
     * GeneralView that reads `workspace.sso.provider` off
     * `/api/v1/workspace/{id}/general` and throws without it. Delete the key
     * once no installed build is that old.
     */
    private const NO_SSO = ['provider' => null, 'label' => null, 'active' => false];

    /**
     * Which workspace this request is about.
     *
     * ⚠️ AN ID OUTSIDE THE LIST IS NOT AN ERROR. It is a link somebody kept
     * after leaving a workspace, or after being suspended from one, and
     * answering it with that person's own workspace is both correct and the
     * only thing they could act on. A 404 would be a puzzle; this is a page.
     *
     * ⚠️ AND IT IS THE SAME ANSWER THE CHROME GETS, from the same class.
     * {@see \App\Services\WorkspaceSectionContext} is what the section's
     * sidebar, its strip, its picker and `Chrome::section()` all ask; a
     * controller resolving it its own way is how a page ends up drawn about one
     * workspace and navigated as though it were about another.
     *
     * @param Request $request
     * @return int
     */
    protected function chosenWorkspace(Request $request): int
    {
        return WorkspaceSectionContext::forRequest($request)['chosen'];
    }

    /**
     * Refuse anybody but an admin of this workspace.
     *
     * ⚠️ THIS IS THE SECOND OF TWO GATES AND NEITHER REPLACES THE OTHER. Every
     * route in the section carries `tenant.admin`, which answers about the
     * ACTIVE workspace; this answers about the one in the payload. The case
     * only this can see is somebody who runs workspace A, arrives through
     * the middleware on that basis, and aims a form at workspace B where
     * they are merely a member.
     *
     * ⚠️ 403, NOT A REDIRECT, for the reason `ReminderSettingsController`
     * gives: a POST that may not happen is a refusal rather than a journey.
     *
     * @param int $tenantId
     * @return void
     */
    protected function assertAdminOf(int $tenantId): void
    {
        if (!TenantRole::isAdminOf($tenantId, $this->adminId())) {
            abort(403);
        }
    }

    /**
     * `?workspace=N` when the page is about a workspace other than the
     * session's, and nothing when it is the session's own — the rule the
     * section's sub-nav applies to every tab it draws.
     *
     * ⚠️ IT IS SAFE AFTER actIn() NOW, and it was not. The comparison used to
     * be against {@see TenantContext::active()}, which the move rewrites — so
     * asked afterwards the two were the same number and the answer was always
     * ''. {@see \App\Services\WorkspaceSectionContext::queryFor()} compares
     * against {@see TenantContext::applied()}, the workspace the request
     * ARRIVED in, which no `actIn()` touches. The caveat is kept as history:
     * this lived as a private copy in each of the two controllers that move
     * (Reminders, AI assist), each carrying it on its own.
     *
     * @param int $chosen
     * @return string
     */
    protected function workspaceQuery(int $chosen): string
    {
        return WorkspaceSectionContext::queryFor($chosen);
    }

    /**
     * Every workspace this reader is in: whether they run it, whether it is
     * their default, and whether it is the one on screen.
     *
     * ⚠️ THE WHOLE LIST, EVEN FOR SOMEBODY IN ONE. On every other screen a chip
     * naming the only workspace there is would be noise; this section's
     * subject IS the workspace, so a one-row table answers the question the
     * reader came with rather than decorating somebody else's page.
     *
     * ⚠️ EVERY ROW CARRIES ITS OWN PLAN AND ITS OWN USAGE, because the plan is
     * changed FROM the row now — a button per workspace, opening a dialog
     * about that one. A page that fetched only the chosen workspace's
     * numbers would have to show the wrong company's "3 of 5 teams" inside a
     * dialog titled after another, which is the one mistake this whole section
     * is arranged to prevent.
     *
     * ⚠️ AND THE USAGE IS TWO QUERIES FOR THE WHOLE TABLE, not two per row.
     * {@see PlanUsage::teamsForEach()} says why.
     *
     * @param int $chosen
     * @return array<int, array{id: int, name: string, admin: bool, active: bool, chosen: bool, plan: string, teams: int, seats: int, maxTeams: int|null, maxSeats: int|null}>
     */
    protected function workspacesOf(int $chosen): array
    {
        $context = TenantContext::current();

        if ($context['ids'] === []) {
            return [];
        }

        $teams = PlanUsage::teamsForEach($context['ids']);
        $seats = PlanUsage::seatsForEach($context['ids']);

        // ⚠️ ASKED THROUGH TenantRole rather than with a `pluck` of our own —
        // it memoises per (tenant, user), it is the same read `tenant.admin`
        // answers from, and it casts both sides of the lookup. Postgres hands
        // `bigint` back as a STRING through PDO, so a map keyed on it can miss
        // every integer lookup and report the whole list as members: a page
        // offering a Save the endpoint then refuses.
        $adminOf = TenantRole::adminTenantIds($this->adminId());

        // ⚠️ `applied()`, NOT `active()` — the same question
        // {@see \App\Services\WorkspaceSectionContext} asks, for the same
        // reason. Reminders and AI assist move the connection to the chosen
        // workspace before their view draws, and a row marked `active` from
        // `active()` would tell the strip that the workspace on screen IS the
        // session's, so every tab would be drawn without `?workspace=`. Both
        // controllers work around it today by reading this before their
        // `actIn()`; asked this way the answer is right whenever it is asked.
        $applied = TenantContext::applied();

        return DB::table('tenants')
            ->whereIn('id', $context['ids'])
            ->orderBy('name')
            ->orderBy('id')
            ->get(['id', 'name', 'plan', 'max_teams', 'max_admins'])
            ->map(static fn (object $row): array => [
                'id' => (int) $row->id,
                'name' => (string) $row->name,
                'admin' => in_array((int) $row->id, $adminOf, true),
                'active' => (int) $row->id === $applied,
                'chosen' => (int) $row->id === $chosen,
                'plan' => (string) $row->plan,
                'teams' => $teams[(int) $row->id] ?? 0,
                'seats' => $seats[(int) $row->id] ?? 0,
                // ⚠️ NULL IS UNLIMITED AND SURVIVES THE CAST, the rule
                // workspaceRow() states: `(int) null` is 0, which on these
                // two columns means the opposite of what null means.
                'maxTeams' => $row->max_teams === null ? null : (int) $row->max_teams,
                'maxSeats' => $row->max_admins === null ? null : (int) $row->max_admins,
            ])
            ->all();
    }

    /**
     * One workspace, with what it is using of what it is allowed.
     *
     * ⚠️ THE LIMITS ARE THE ROW'S, NOT THE CATALOGUE'S, and the screen has to
     * show the row's or it will disagree with the endpoint that refuses. The
     * two match for every workspace made through
     * {@see \App\Services\TenantProvisioner}, and are deliberately allowed to
     * differ for one a superadmin has adjusted by hand.
     *
     * @param int $tenantId
     * @return array<string, mixed>
     */
    protected function workspaceRow(int $tenantId): array
    {
        // ⚠️ MEMOISED FOR THE REQUEST, because the scaffold asks TWICE for the
        // same workspace — once as `sectionWorkspace` for the section header
        // and once as `workspace` for the page — and each answer costs a
        // `tenants` read, two PlanUsage aggregates, a deletion-due lookup and a
        // `settings` read for the language. Six queries were being paid twice
        // on every page in this section to build the same array.
        if (array_key_exists($tenantId, $this->workspaceRows)) {
            return $this->workspaceRows[$tenantId];
        }

        return $this->workspaceRows[$tenantId] = $this->readWorkspaceRow($tenantId);
    }

    /**
     * @var array<int, array<string, mixed>> Answered once per request per workspace.
     */
    private array $workspaceRows = [];

    /**
     * @param int $tenantId
     * @return array<string, mixed>
     */
    private function readWorkspaceRow(int $tenantId): array
    {
        $row = DB::table('tenants')->where('id', $tenantId)->first();

        if ($row === null) {
            // Nobody signed in, or a membership that vanished between the
            // context being written and this read. An empty shape rather than a
            // 404: the section is reachable from a rail drawn on every page.
            return ['id' => 0, 'name' => '', 'plan' => Plans::INDIVIDUAL, 'personal' => false,
                    'sso' => self::NO_SSO, 'maxTeams' => 0, 'maxSeats' => 0,
                    'teams' => 0, 'seats' => 0, 'deleteAfter' => null, 'locale' => null,
                    'imageUrl' => null,
                    'waiverStatus' => null, 'waiverUntil' => null];
        }

        return [
            'id' => (int) $row->id,
            'name' => (string) $row->name,
            'plan' => (string) $row->plan,
            // ⚠️ A personal workspace never has members, so it stays on the
            // individual plan: the plan picker is replaced by "create a
            // workspace" and `WorkspaceController::plan()` refuses the rest.
            // It may still be renamed. The label exists because a list showing
            // a person's own name beside three companies is otherwise puzzling.
            'personal' => $row->personal_for_user_id !== null,
            'sso' => self::NO_SSO,
            // ⚠️ NULL IS UNLIMITED AND SURVIVES THE CAST. `(int) null` is 0,
            // which on these two columns means the exact opposite — "none" —
            // so a workspace with no ceiling would be drawn as one that
            // may have nothing at all.
            'maxTeams' => $row->max_teams === null ? null : (int) $row->max_teams,
            'maxSeats' => $row->max_admins === null ? null : (int) $row->max_admins,
            'teams' => PlanUsage::teams($tenantId),
            'seats' => PlanUsage::seats($tenantId),
            'deleteAfter' => app(WorkspaceDeletion::class)->dueFor($tenantId),
            // ⚠️ ASKED ABOUT THIS WORKSPACE BY ID, not about the active one.
            // `Settings::get()` would answer for whichever workspace the session
            // is sitting in, and this page is pointed at one by `?workspace=` —
            // so an admin in two would be shown one workspace's language on the
            // other's page and, worse, would press Save on it.
            'locale' => Locales::forWorkspace($tenantId),
            // The picture it wears in the rail's switcher, as an address with a
            // cache token on it — null when it wears the glyph.
            // {@see \App\Services\WorkspaceImage::urlFor()}.
            'imageUrl' => WorkspaceImage::urlFor(
                $tenantId,
                property_exists($row, 'image_path') && is_string($row->image_path) ? $row->image_path : null,
                // A bearer token cannot pass the web route's session guard.
                request()->routeIs('api.*') ? 'api.v1.workspaces.image' : 'app.workspace.image.show'
            ),
            // The waiver, for PlanPrice::for(): what this workspace PAYS, which
            // is the catalogue price unless a granted waiver is in force.
            'waiverStatus' => $row->waiver_status === null ? null : (string) $row->waiver_status,
            'waiverUntil' => $row->waiver_until === null ? null : (string) $row->waiver_until,
        ];
    }

    /**
     * The plans on offer, each with what it allows.
     *
     * ⚠️ THE DESCRIPTION AND THE PRICE TRAVEL WITH THE LIMITS. Somebody
     * choosing between three plans is not choosing between three pairs of
     * numbers — "3 teams, unlimited seats" is beside the name already, and what
     * they need is which of the three they are. The picker draws all of it.
     *
     * @return array<int, array{key: string, label: string, description: string, price: int, maxTeams: int|null, maxSeats: int|null}>
     */
    protected function planCatalogue(): array
    {
        return array_map(static function (string $key): array {
            $limits = Plans::limits($key);

            return [
                'key' => $key,
                'label' => Plans::label($key),
                'description' => Plans::description($key),
                'price' => $limits['price'],
                'maxTeams' => $limits['max_teams'],
                'maxSeats' => $limits['max_admins'],
            ];
        }, Plans::keys());
    }

    /**
     * One workspace's name, for a message about it.
     *
     * @param int $tenantId
     * @return string
     */
    protected function workspaceName(int $tenantId): string
    {
        return (string) (DB::table('tenants')->where('id', $tenantId)->value('name') ?? $tenantId);
    }

    /**
     * What the section's shared header needs: which workspaces there are,
     * which one is on screen, and the plans a new one can be started on.
     *
     * ⚠️ THE KEYS ARE PREFIXED `section` ON PURPOSE, and it is not decoration.
     * Two of the five pages in this section were written for the settings bar
     * and already use `$workspaces` for something else — the Teams page
     * binds it to an `id => name` map for the heading over each workspace's
     * run of cards. A shared partial reading the unprefixed name would have
     * been handed a different shape on two of the five pages, and Blade does
     * not complain: it would render an empty picker, or a picker of nothing,
     * depending on which way the array fell.
     *
     * @param int $chosen
     * @return array<string, mixed>
     */
    protected function workspaceSectionHeader(int $chosen): array
    {
        return [
            'sectionWorkspaces' => $this->workspacesOf($chosen),
            'sectionWorkspace' => $this->workspaceRow($chosen),
            'sectionPlans' => $this->planCatalogue(),
        ];
    }

    /**
     * The payload every page in the section needs before it draws its own part.
     *
     * @param Request $request
     * @param int $chosen
     * @return array<string, mixed>
     */
    protected function workspaceScaffold(Request $request, int $chosen): array
    {
        return $this->workspaceSectionHeader($chosen) + [
            'workspaces' => $this->workspacesOf($chosen),
            'workspace' => $this->workspaceRow($chosen),
            'plans' => $this->planCatalogue(),
            'waiver' => app(NonprofitWaivers::class)->stateFor($chosen),
            // ⚠️ PRESENTATION ONLY, so a member of the chosen workspace is
            // not shown a button that would 403. Every write asks
            // `assertAdminOf()` about the workspace in the path and refuses
            // regardless.
            'canEdit' => TenantRole::isAdminOf($chosen, $this->adminId()),
            'bodyClass' => 'tasks-page',
            'translations' => Locales::forBrowser(),
        ];
    }
}
