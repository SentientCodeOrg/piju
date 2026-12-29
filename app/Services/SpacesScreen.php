<?php

namespace App\Services;

use App\Contracts\HostDirectory;
use App\Models\Space;
use App\Models\SpaceMember;
use App\Models\Team;
use App\Support\LikeSearch;
use App\Support\Tenancy\Lens;
use App\Support\Tenancy\TenantContext;
use App\Support\Tenancy\TenantRole;
use App\Support\Tenancy\Workspaces;
use Illuminate\Http\Request;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\Auth;

/**
 * The `/spaces` page's own sentences, rows and hrefs — every scalar
 * `resources/js/ui/app/SpacesView.tsx` draws, read once here instead of once
 * per card in a template.
 *
 * See dev-docs/2026-09-06-pijuapp-work-surfaces.md §4.5 for the contract this
 * builds, key for key — `scratchpad/spaces-props-contract.md` is the same
 * document. {@see App\Services\SpaceMast} (page 4) is this class's model:
 * static methods, one per bundle the page needs, resolving collaborators
 * through the container rather than carrying them as constructor state.
 *
 * ⚠️ `for()` DOES ITS OWN QUERY, UNLIKE `SpaceMast`/`ActivityScreen`. Those two
 * are handed an already-resolved model or an already-fetched bundle because
 * their callers (`FilesController`, `ActivityController`) had one anyway for a
 * second reason. `SpaceController::spaceList()` had no reason to fetch
 * `Space::visibleTo()` itself once this page's OWN reading of a row moved
 * here, so the query moved with it rather than leaving a controller that
 * fetches rows a service immediately re-shapes.
 *
 * ⚠️ THE LENS IS READ TWO DIFFERENT WAYS, ON PURPOSE. {@see self::for()} reads
 * {@see Lens::current()} — already narrowed by
 * `SpaceController::index()`'s `underLens()` wrapping before this runs, and
 * the SAME value `Space::visibleTo()` narrowed the query by, through
 * `TaskAccessService::visibleSpaceIds()`. Reading anything else here would let
 * the page's own "narrowed to :name" note disagree with what the query
 * actually returned. {@see self::createOptions()} cannot do that: it runs
 * inside `Inertia::optional()`, which Inertia resolves once the controller has
 * already returned — after `underLens()`'s `finally` has cleared the lens — so
 * it re-derives the same small fact from the request directly, the way
 * `App\Http\Controllers\Concerns\NarrowsToWorkspace::workspaceLens()` does for
 * a controller. Duplicated rather than shared because that trait's methods
 * need `$this` from a controller and this is a plain service.
 *
 * ⚠️ TWO EMPTY STATES, AND BLADE ONLY EVER DREW ONE — a bug this port fixes
 * deliberately. `index.blade.php:120` tested `$spaceCount === 0` for the blank
 * slate and `:206` tested it again inside the `@else`, so the "nothing
 * matches" line at `:207` was unreachable: a search with no matches fell into
 * the blank slate and told a reader with eleven boards "No spaces yet." See
 * `self::empty()`, keyed on whether `search` is empty, and confirmed against
 * the live Blade page before this was written
 * (`shots5/before-searched-empty-light-1280.txt`).
 *
 * ⚠️ THE `owner` EAGER-LOAD IS DROPPED. `index()` loaded
 * `->with(['teamGrants.team', 'owner'])`; grepping every template this page
 * (and its fetched Access fragment, `space-access.blade.php`) draws for
 * `->owner` found no reader of it — see `explore5-server.md:55`. Proven dead,
 * not assumed dead.
 *
 * ⚠️ `grantableTeams` IS BACK, AND IT IS A FIXER-ROUND ADDITION — see queue
 * §C1/§H (fixer round, page 5). 5a reported this batch's own contract named no
 * field for it and removed `SpaceController::grantableTeams()` as dead once
 * its only caller (`index.blade.php:112`'s `data-space-teams`) went, leaving
 * the "Add to team" chip's own picker nothing to populate from. `self::
 * grantableTeams()` below is that method, ported rather than reinvented: one
 * read of `Team::active()`, keyed by workspace, restricted to a workspace
 * where THIS reader manages at least one board — the same set `$manageableIds`
 * already is, so no second query decides who the chip is even offered to. Cast
 * to `(object)` before it leaves this class: a workspace map whose keys
 * happen to be small, contiguous integers starting at 0 would otherwise
 * `json_encode` as a JSON ARRAY rather than the `Record<string, …>` the
 * contract wants — `TaskSort.php:643`'s own `(object) $answers` is the same
 * guard for the same reason.
 *
 * ⚠️ `SpacesCreateLabels` IS NAMED IN THE CONTRACT AND NEVER DEFINED THERE. It
 * IS defined in `SpaceCreate.tsx` (5c wrote the TS interface, since the
 * component was the one with nowhere else to put it), which makes that
 * interface's field names the ones this method must agree with — see queue
 * §A2/§F1. `self::createOptions()`'s `labels` key sends exactly that
 * interface's fields: `create` (not `createSpace`, which is what this method
 * used to send — the component never read it), `addMember`/`role` (both
 * EXISTING top-level keys the deleted `space-create-pop.blade.php` drew and
 * this method never sent), `nameRequired`/`removeStaged` (both now top-level
 * `app.*` keys — `app.space_name_needed`/`app.space_share_off` — added in the
 * same pass that closed this gap; see `lang/en/app.php`), and `manageTeams`
 * (queue §A6, alongside the two hrefs below).
 *
 * ⚠️ `facePicture`/`pictureChoose`/`pictureRemove` ARE BACK, AND THE REASONING
 * THAT DROPPED THEM WAS HALF RIGHT. This method used to omit all three on the
 * grounds that "a board being CREATED has no id for a picture upload to
 * target" — true of `POST /spaces` itself, which is JSON and takes no file,
 * and false of the DIALOG. `SpaceCreateHost.tsx` stages the chosen file, lets
 * the create return an id, and posts the picture to `POST /spaces/{id}/icon`
 * straight afterwards, so the picture TAB is real and needs its three words.
 * They are the same three keys {@see SpaceMast::labels()} already sends the
 * identity editor, from the same `__()` calls — the two dialogs pick a face
 * with one component now ({@see resources/js/ui/app/FacePicker.tsx}) and must
 * not be given two different vocabularies for it.
 *
 * ⚠️ `iconHref` CARRIES A LITERAL `:space`, THE SAME WAY `self::for()`'s
 * `grantTeam`/`revokeTeam` DO. The container cannot know the board's id until
 * the create has answered, so the route is built here once — where every
 * other route on this page is built — and filled in per board by the caller,
 * rather than the browser concatenating `'/spaces/' + id + '/icon'` and
 * owning a copy of a path only `routes/app.php` should know.
 *
 * ⚠️ `memberRoles` IS `editor, commenter, viewer, owner` — NOT
 * OWNER-FIRST, and the order is the security control, not a cosmetic choice.
 * `AccessRoster.tsx`'s own docblock records the bug this reproduces verbatim
 * when it is wrong: seeding an untouched add row's role picker from
 * `memberRoles[0]` grants OWNERSHIP of the new board on a single press that
 * never touched the role field. That file was given a SEPARATE
 * `addMemberRoles` (editor-first) for exactly this reason; this dialog has no
 * EXISTING-member select the way `SpaceMast::access()` does, so it needs only
 * the one list, ordered so its first entry is always safe to default to.
 * `space-create-pop.blade.php`'s own add row (`['editor', 'commenter',
 * 'viewer', 'owner']`) is the same order, confirming it rather than inventing
 * it.
 *
 * ⚠️ `teams` NOW CARRIES `initials` — queue §A5. `space-create.js` and then
 * `SpaceCreate.tsx` each reimplemented `PersonInitials::of()`'s rule by hand
 * because the wire never sent one for a team the way it always has for a
 * person; sent from here now, with the server's own rule, so there is one
 * implementation instead of a second one kept deliberately in sync with it.
 *
 * ⚠️ `manageTeamsHref`/`invitePeopleHref` ARE NEW, NULLABLE, AND ASK ABOUT THE
 * OFFERED WORKSPACE, NOT THE SESSION'S — queue §A6. The vanilla's empty-picker
 * states (`space-create-pop.blade.php:264-268`, `:304-308`) linked to
 * `/workspace/teams`/`/workspace/people` only for a workspace admin, gated by
 * `$canManageWorkspaceTeams` — a global (`isTenantAdmin()`) that answers about
 * `TenantContext::applied()`, the workspace the SESSION arrived in, on
 * purpose (`app/Helpers/gates.php`'s own docblock on why it does not follow
 * `actIn()`). That is the right question for a link drawn once for the whole
 * session, and the wrong one here: the reader may pick a DIFFERENT workspace
 * in this dialog than the one they are in, and a link gated on the session
 * would show "Manage teams" for a workspace they cannot manage while hiding it
 * for the one they picked and can. `TenantRole::isAdminOf($workspaceId, …)` —
 * the same call `SpaceMast::access()` makes about a board's own workspace,
 * never `isAdminOfSession()` — asks about the workspace this offer is FOR.
 *
 * ⚠️ `manageTeamsHref` IS BUILT FROM `route('app.workspace.teams', …)`, NOT
 * `route('app.teams')` THE CONTRACT'S OWN COMMENT GUESSES AT (it hedges with
 * "-ish"). `app.teams.index` is a GET redirect from the OLD `/teams` address;
 * the actual destination Blade linked, `/workspace/teams`, is named
 * `app.workspace.teams` (`routes/app.php:914-915`).
 *
 * @package App\Services
 */
final class SpacesScreen
{
    /** Group spaces by team, then order their names. */
    public const SORT_TEAM = 'team';

    /** One flat grid, A to Z. */
    public const SORT_NAME = 'name';

    /** One flat grid, most recently touched first. */
    public const SORT_RECENT = 'recent';

    /**
     * ⚠️ AN ALLOWLIST, NOT A HINT — `sort` reaches `orderBy()`, so anything not
     * in here has to fall back rather than be passed along.
     *
     * @var string[]
     */
    private const SORTS = [self::SORT_NAME, self::SORT_TEAM, self::SORT_RECENT];

    /**
     * The page's own bundle — `SpacesProps`.
     *
     * @param Request $request
     * @param int $adminId
     * @return array<string, mixed>
     */
    public static function for(Request $request, int $adminId): array
    {
        $access = app(TaskAccessService::class);
        $lens = Lens::current();

        $search = trim((string) $request->query('q', ''));
        $sort = in_array($request->query('sort'), self::SORTS, true)
            ? (string) $request->query('sort')
            : self::SORT_NAME;
        $showArchived = $request->boolean('archived');

        $spaces = Space::visibleTo($adminId)
            // ⚠️ NO `owner` — see this class's own docblock.
            ->with(['teamGrants.team'])
            ->whereNull('personal_user_id')
            ->when(!$showArchived, fn ($q) => $q->whereNull('archived_at'))
            ->when($search !== '', function ($q) use ($search): void {
                $like = '%' . addcslashes($search, '%_\\') . '%';

                $q->where(function ($inner) use ($like): void {
                    $inner->where('name', LikeSearch::operator(), $like)
                        ->orWhere('description', LikeSearch::operator(), $like);
                });
            })
            ->when($sort === self::SORT_RECENT, fn ($q) => $q->orderByDesc('updated_at'))
            ->orderBy('name')
            ->get();

        $archivedCount = Space::visibleTo($adminId)
            ->whereNull('personal_user_id')
            ->whereNotNull('archived_at')
            ->count();

        $names = Workspaces::names();
        $workspaces = $names;

        $manageableIds = $spaces
            ->filter(fn (Space $space): bool => $access->canManageSpace((int) $space->id, $adminId))
            ->map(fn (Space $space): int => (int) $space->id)
            ->values()
            ->all();

        $navigation = collect(SpaceNavigation::for($adminId, $spaces))->keyBy('id');
        $rows = $spaces
            ->map(fn (Space $space): array => [...self::row($space, $manageableIds, $workspaces), 'pinned' => $navigation[$space->id]['pinned'], 'taskCount' => $navigation[$space->id]['taskCount']])
            ->values()
            ->all();

        $spaceCount = $spaces->count();

        $canManageWorkspaceTeams = function_exists('isTenantAdmin') && isTenantAdmin();

        $lensNote = WorkspaceLensNote::for($request);

        return [
            'title' => __('app.spaces'),
            'spaces' => $rows,
            'bands' => $sort === self::SORT_TEAM ? self::bands($spaces, $workspaces) : null,
            // ⚠️ queue §C1 — see this class's own docblock.
            'grantableTeams' => self::grantableTeams($spaces, $manageableIds),
            'countChip' => trans_choice('app.space_count', $spaceCount, ['count' => $spaceCount]),
            'sort' => $sort,
            'sortTabs' => array_map(static fn (string $key): array => [
                'key' => $key,
                'label' => __('app.spaces_sort_' . $key),
                'href' => self::url($search, $sort, $showArchived, $lens, ['sort' => $key === self::SORT_NAME ? null : $key]),
                'current' => $sort === $key,
            ], self::SORTS),
            'search' => $search,
            'clearHref' => $search === '' ? null : self::url($search, $sort, $showArchived, $lens, ['q' => null]),
            'archive' => [
                'showing' => $showArchived,
                'label' => $showArchived ? __('app.spaces') : __('app.show_archived'),
                'href' => self::url($search, $sort, $showArchived, $lens, [
                    'archived' => $showArchived ? null : '1',
                    'q' => null,
                    'sort' => null,
                ]),
                'count' => $archivedCount,
            ],
            'lens' => $lensNote === null ? null : [
                'note' => $lensNote['text'],
                'clearLabel' => $lensNote['clear']['label'],
                'clearHref' => $lensNote['clear']['href'],
            ],
            'canCreate' => $access->canEditApp($adminId),
            'manageTeamsHref' => $canManageWorkspaceTeams
                ? route('app.workspace.teams', $lens === null ? [] : ['workspace' => $lens])
                : null,
            'empty' => $spaceCount === 0 ? [
                'title' => $search !== '' ? __('app.spaces_none_match') : __('app.no_spaces'),
                'hint' => $search !== '' ? null : __('app.no_spaces_hint'),
            ] : null,
            'intro' => __('app.spaces_intro'),
            'archivedNote' => !$showArchived ? null : ($archivedCount === 0
                ? __('app.spaces_none_archived')
                : trans_choice('app.spaces_archived_count', $archivedCount, ['count' => $archivedCount])),
            'writes' => [
                'create' => route('app.spaces.store'),
                // ⚠️ NO `createOptions` HERE ANY MORE — queue §F7. The
                // container reaches the richer create-dialog bundle through
                // this page's OWN `Inertia::optional()` partial visit
                // (`self::createOptions()`, below), never through
                // `GET /spaces/new` — confirmed by 5d and by a search of
                // `resources/js/web/` for a reader of this field: there is
                // none. Dropped rather than kept unread.
                // ⚠️ A LITERAL `:space`, FILLED IN BY THE CONTAINER PER CARD —
                // see this class's own docblock and the contract's own
                // warning. `route()` does not URL-encode a colon in a path
                // segment, confirmed empirically before this was written.
                'grantTeam' => route('app.teams.store.space', ':space'),
                'revokeTeam' => route('app.teams.remove', ':space'),
                // ⚠️ THE SAME LITERAL `:space` THE TWO ABOVE USE, filled in
                // per card by the container. `SpacePath::PATTERN` is
                // `[0-9]+(?:-[^/]*)?`, so a bare id matches it and the slug is
                // decoration — which is what lets one URL serve forty cards.
                //
                // ⚠️ THE ICON IS ITS OWN ENDPOINT, not a field on `update`.
                // `routes/app.php`'s own note: it is multipart and everything
                // else on that panel is JSON, so `update` never learns what a
                // picture is.
                'updateSpace' => route('app.spaces.update', ':space'),
                'spaceIcon' => route('app.spaces.icon.store', ':space'),
                'spaceIconRemove' => route('app.spaces.icon.remove', ':space'),
                // The audience roster's own four, the same endpoints the
                // board's own popover posts to — one rule, one service, one
                // refusal, and the card is only a different place to press.
                'visibility' => route('app.spaces.visibility', ':space'),
                'members' => route('app.members', ':space'),
                'membersRemove' => route('app.members.remove', ':space'),
                'updateTemplate' => route('app.workspace.templates.update', ':id'),
                'deleteTemplate' => route('app.workspace.templates.delete', ':id'),
            ],
            // ⚠️ `$lens` NULL IS "All workspaces" — list every template RLS
            // can see, labelled by workspace when the reader has several.
            // A set lens is one workspace only; no workspace titles on those rows.
            'templates' => app(SpaceTemplateService::class)
                ->listForWorkspace(
                    $lens,
                    $adminId,
                    $lens === null && $workspaces !== [] ? $workspaces : []
                )
                ->values()
                ->all(),
            'labels' => [
                'searchPlaceholder' => __('app.spaces_search_placeholder'),
                'searchGo' => __('app.search'),
                // ⚠️ A BARE KEY, NOT `app.clear` — `index.blade.php:165` uses
                // it and it is kept exactly.
                'clear' => __('Clear'),
                'sort' => __('app.sort'),
                'newSpace' => __('app.new_space'),
                'manageTeams' => __('app.manage_teams'),
                'addToTeam' => __('app.add_to_team'),
                'revokeTeam' => __('app.revoke_team'),
                'access' => __('app.access'),
                'workspace' => __('app.workspace'),
                'editSpace' => __('app.edit_space'),
                'settings' => __('app.settings'),
                'templates' => __('app.space_templates'),
                'useTemplate' => __('app.js.use_space_template'),
                'renameTemplate' => __('app.rename'),
                'deleteTemplate' => __('app.delete'),
                'deleteTemplateConfirm' => __('app.js.delete_template_confirm'),
                'templateDeleted' => __('app.js.space_template_deleted'),
                'saveFailed' => __('app.js.save_failed'),
            ],
            // ⚠️ `SpaceMast`'s OWN SET, NOT A SECOND COPY OF IT. The card's
            // face tile opens the same `IdentityEditor` the board's mast does,
            // and eighteen `__()` calls restated here would drift from it the
            // first time one of them was reworded. The method takes no `Space`
            // — see its own docblock — which is what makes it sendable for a
            // page drawing forty.
            'identityLabels' => SpaceMast::labels(),
            // The "Add to team" popover, whose Blade original
            // (`space-teams-pop.blade.php`) went with page 5 and took the
            // control's only panel with it. Every sentence is that file's.
            'filing' => [
                // ⚠️ NO OWNER, the rule `SpaceTeam`'s own docblock gives:
                // ownership carries the right to change membership and delete
                // the board, and that names a person who can be asked about it
                // rather than a group whose roster moves underneath them.
                'roles' => self::roleOptions([
                    SpaceMember::ROLE_EDITOR,
                    SpaceMember::ROLE_COMMENTER,
                    SpaceMember::ROLE_VIEWER,
                ]),
                'labels' => [
                    'title' => __('app.add_to_team'),
                    'teams' => __('app.teams'),
                    'addTeam' => __('app.add_team'),
                    'role' => __('app.role'),
                    'add' => __('app.add'),
                    'manageTeams' => __('app.manage_teams'),
                    // Two empty menus, two different sentences — the original
                    // drew both and they are not interchangeable: one is a
                    // state to fix, the other is not.
                    'noTeamsHere' => __('app.no_teams_here'),
                    'everyTeamAlready' => __('app.every_team_already'),
                ],
                // ⚠️ ONE HREF PER WORKSPACE, NOT ONE TEMPLATE. Retargeting is
                // the rule `space-teams.js` kept: one panel serves forty
                // boards and those boards sit in different workspaces, so a
                // bare `/workspace/teams` answered "this workspace has no
                // teams yet" by opening a DIFFERENT workspace's teams page.
                //
                // ⚠️ AND A `:workspace` TEMPLATE CANNOT DO IT HERE, unlike the
                // `:space` ones in `writes` above. The workspace rides as a
                // QUERY parameter, and `route()` percent-encodes a colon there
                // — `?workspace=%3Aworkspace` — so the container's `replace()`
                // would never match. Measured before this was written. A map
                // keyed by the same workspaces `grantableTeams` is keyed by
                // also keeps every route name on this side of the wire.
                'manageTeamsHref' => $canManageWorkspaceTeams
                    ? self::manageTeamsHrefs($spaces, $manageableIds)
                    : null,
            ],
        ];
    }

    /**
     * One card's audience roster — `access`, asked for on OPEN and never on
     * load, exactly as the board's own popover asks for its.
     *
     * ⚠️ THE ONE OF THE THREE PANELS THAT CANNOT RIDE AS A PAGE-WIDE BUNDLE.
     * The icon catalogue is the same sixteen icons for every board, so it is
     * fetched once and reused; this reads a SPECIFIC board's members, grants
     * and assignable people, so a page drawing forty cards would be forty
     * rosters nobody asked for. The card names the board it wants in
     * `?access_space=`, on a partial visit for this key alone.
     *
     * ⚠️ SECURITY — RESOLVED THROUGH `Space::visibleTo()`, NOT `find()`. The
     * id arrives from the browser and names any row in the table; answering
     * with a roster for a board the reader cannot see would hand out its
     * members' names and avatars. The scope is the SAME one the list itself is
     * built from, plus the same `personal_user_id` exclusion, so this can only
     * ever answer about a card that is actually on the page. `null` — an
     * absent, unparseable or invisible id — serialises as no roster at all,
     * which the container draws as an empty panel rather than an error: a
     * board archived or revoked in another tab between the press and the fetch
     * is not an exceptional state.
     *
     * ⚠️ IT CARRIES `spaceId`, and the container needs it. One panel serves
     * forty cards, so a roster arriving without saying which board it is about
     * would be drawn over whichever card happened to be open — the second card
     * a reader pressed would show the first card's members until the fetch
     * landed.
     *
     * @param Request $request
     * @param int $adminId
     * @return array<string, mixed>|null
     */
    public static function accessFor(Request $request, int $adminId): ?array
    {
        $asked = $request->query('access_space');

        if (!is_numeric($asked)) {
            return null;
        }

        $space = Space::visibleTo($adminId)
            ->whereNull('personal_user_id')
            ->whereKey((int) $asked)
            ->first();

        if ($space === null) {
            return null;
        }

        $canManage = app(TaskAccessService::class)->canManageSpace((int) $space->id, $adminId);

        return array_merge(SpaceMast::access($space, $adminId), [
            'spaceId' => (int) $space->id,
            'spaceUrl' => space_path($space),
            // ⚠️ NULL UNLESS `canManage`, mirroring `mast.settingsHref` — the
            // roster's "Publish & manage" way out is a page that would refuse
            // the reader otherwise. The fragment lands on Share (`#tasks-
            // publish-url`); the board masthead's modal reads it as focusHash.
            'manageHref' => $canManage ? space_path($space, '/settings').'#tasks-publish-url' : null,
        ]);
    }

    /**
     * The create dialog's own bundle — `SpacesCreateOptions`.
     *
     * ⚠️ THE CALLER WRAPS THIS IN `Inertia::optional()`; this method does not.
     * See this class's own docblock for why it re-derives the lens from the
     * request rather than reading {@see Lens::current()}.
     *
     * @param Request $request
     * @return array<string, mixed>
     */
    public static function createOptions(Request $request): array
    {
        $adminId = (int) Auth::id();
        $access = app(TaskAccessService::class);

        $names = Workspaces::names();
        $several = Workspaces::several($names);

        // ⚠️ TWO KEYS, ONE PRECEDENCE — queue §H2. `tenant_id` is what the
        // dialog's OWN workspace picker asks with once it is open (the
        // container's re-fetch on a picker change), because it is a key
        // NEITHER `RemembersWorkspaceLens` NOR `NarrowsToWorkspace::
        // workspaceLens()` reads — switching the picker must never rewrite the
        // reader's session-wide lens (the failure this replaces: open "New
        // space", look at another workspace, press Cancel — Home, Focus, Plan
        // my day and `/spaces` were all narrowed from then on, silently).
        // `workspace` is read too, and wins ONLY when `tenant_id` is absent,
        // because it is what preselects the dialog to the workspace the
        // reader is ALREADY LOOKING AT on the very first open — the page's own
        // `?workspace=` lens, which `WorkspaceLensTest::
        // test_the_new_board_dialog_opens_on_the_workspace_being_looked_at`
        // pins and is not this batch's file to rewrite. Validated against the
        // membership list exactly as `ChoosesWorkspace` validates a write, and
        // the same shape `SpaceController::createOptions()` — the plain JSON
        // endpoint this replaces for the Inertia dialog — already reads for
        // `tenant_id` alone (`:1827-1834`).
        $askedTenant = (int) $request->query('tenant_id', 0);
        $askedLens = $request->query('workspace');
        $askedLens = is_string($askedLens) && ctype_digit($askedLens) ? (int) $askedLens : 0;
        $asked = $askedTenant !== 0 ? $askedTenant : $askedLens;

        // ⚠️ ALREADY `int[]` — `TenantContext::current()` casts on the way out.
        $memberships = TenantContext::current()['ids'];

        // ⚠️ ACT IN THE PICKED WORKSPACE BEFORE READING ITS ROSTER — queue
        // §H3. `self::invitablePeople()` reads `TaskAccessService::
        // appViewerIds()`, which is keyed by `TenantContext::active()` and by
        // no argument this method could pass it instead — without this line
        // the teams below refresh with the picker and the people never do
        // (`/spaces?workspace=9` gave workspace 9's teams and workspace 3's
        // people). A reader who switched the picker, staged somebody real from
        // the roster on screen, and pressed Create only found out they had
        // named nobody real once the board already existed, in a toast that
        // gives a count and not a name. `actIn()` is a no-op when `$asked` is
        // already the active workspace or is not one of `$memberships`, so
        // this is safe to call unconditionally.
        if ($asked !== 0 && in_array($asked, $memberships, true)) {
            TenantContext::actIn($asked);
        }

        $workspaceId = TenantContext::active();

        // ⚠️ ASKS ABOUT THE OFFERED WORKSPACE, NEVER THE SESSION'S — see this
        // class's own docblock on `manageTeamsHref`/`invitePeopleHref` for why
        // this is `TenantRole::isAdminOf($workspaceId, …)` and not the
        // `isTenantAdmin()` global `self::for()` uses for the page-level link.
        $canManageThisWorkspace = TenantRole::isAdminOf($workspaceId, $adminId);

        return [
            'workspaceId' => $workspaceId,
            'workspaces' => $several
                ? array_map(
                    static fn (int $id, string $name): array => ['id' => $id, 'name' => $name],
                    array_keys($names),
                    array_values($names)
                )
                : [],
            'teams' => Team::active()
                ->where('tenant_id', $workspaceId)
                ->orderBy('name')
                ->get()
                ->map(static fn (Team $team): array => [
                    'id' => (int) $team->id,
                    'name' => (string) $team->name,
                    // ⚠️ queue §A5 — see this class's own docblock.
                    'initials' => PersonInitials::of((string) $team->name),
                ])
                ->values()
                ->all(),
            'people' => self::invitablePeople($access, $adminId),
            'visibilities' => array_map(static fn (string $visibility): array => [
                'value' => $visibility,
                'label' => __('app.visibility_' . $visibility),
            ], [Space::VISIBILITY_PRIVATE, Space::VISIBILITY_TEAM, Space::VISIBILITY_MODULE]),
            // ⚠️ NO OWNER — a team cannot own a board, the rule `SpaceRequest`
            // enforces (`TEAM_ROLES`) and this mirrors.
            'teamRoles' => self::roleOptions([SpaceMember::ROLE_EDITOR, SpaceMember::ROLE_COMMENTER, SpaceMember::ROLE_VIEWER]),
            // ⚠️ EDITOR FIRST, NOT OWNER — the order IS the security control.
            // See this class's own docblock.
            'memberRoles' => self::roleOptions([
                SpaceMember::ROLE_EDITOR,
                SpaceMember::ROLE_COMMENTER,
                SpaceMember::ROLE_VIEWER,
                SpaceMember::ROLE_OWNER,
            ]),
            'catalogue' => SpaceMast::identityCatalogue(),
            // ⚠️ queue §A6 — nullable, and gated on THIS workspace, not the
            // session's. See this class's own docblock.
            'manageTeamsHref' => $canManageThisWorkspace
                ? route('app.workspace.teams', ['workspace' => $workspaceId])
                : null,
            'invitePeopleHref' => $canManageThisWorkspace
                ? route('app.workspace.people', ['workspace' => $workspaceId])
                : null,
            // ⚠️ A LITERAL `:space`, FILLED IN ONCE THE CREATE HAS ANSWERED —
            // see this class's own docblock. `route()` does not URL-encode a
            // colon in a path segment, which is what `self::for()`'s own
            // `grantTeam`/`revokeTeam` already rely on.
            'iconHref' => route('app.spaces.icon.store', ':space'),
            'templates' => app(SpaceTemplateService::class)
                ->listForWorkspace($workspaceId, $adminId)
                ->values()
                ->all(),
            // ⚠️ EVERY FIELD `SpaceCreate.tsx`'s OWN `SpacesCreateLabels`
            // NAMES, AND NOTHING ELSE — see this class's own docblock on the
            // rename (`create`, not `createSpace`) and the two additions
            // (`addMember`, `role`) this method never sent.
            'labels' => [
                // ⚠️ IDENTICAL WORDING TO THE EDIT PANEL — `SpaceMast::labels()`
                // builds the same six `__()` calls for that panel; restated
                // here rather than imported wholesale because that method
                // also carries words (`copyLink`, `pin`, …) this dialog does
                // not draw, and the wire contract for a create dialog should
                // not grow strings nothing here reads.
                'spaceName' => __('app.space_name'),
                'namePlaceholder' => __('app.name_this_space'),
                'spaceDescription' => __('app.space_description'),
                'descriptionPlaceholder' => __('app.space_description_placeholder'),
                'workspace' => __('app.workspace'),
                'colour' => __('app.colour'),
                'colourCustom' => __('app.colour_custom'),
                'icon' => __('app.icon'),
                'faceIcon' => __('app.face_icon'),
                'faceEmoji' => __('app.face_emoji'),
                // ⚠️ THE THREE PICTURE WORDS — see this class's own docblock on
                // why they are back. Identical calls to {@see SpaceMast::labels()}'s.
                'facePicture' => __('app.face_picture'),
                'pictureChoose' => __('app.space_picture_choose'),
                'pictureRemove' => __('app.space_picture_remove'),
                'emojiOwn' => __('app.emoji_own'),
                'emojiNone' => __('app.emoji_none'),
                // The search field over the icon/emoji grids. `app.search` is an
                // existing top-level key (`self::for()` already sends it as
                // `labels.searchGo`); the other two are new.
                'faceSearch' => __('app.search'),
                'faceSearchNone' => __('app.face_search_none'),
                'picturePostponed' => __('app.space_picture_postponed'),
                'whoCanSee' => __('app.who_can_see'),
                'teams' => __('app.teams'),
                'members' => __('app.members'),
                'addTeam' => __('app.add_team'),
                'addMember' => __('app.add_member'),
                'role' => __('app.role'),
                'add' => __('app.add'),
                'noTeamsHere' => __('app.no_teams_here'),
                'noOneToAdd' => __('app.no_one_to_add'),
                'manageTeams' => __('app.manage_teams'),
                'invitePeople' => __('app.invite_people'),
                'cancel' => __('app.space_create_cancel'),
                'create' => __('app.create_space'),
                'nameRequired' => __('app.space_name_needed'),
                'removeStaged' => __('app.space_share_off'),
                'startFromTemplate' => __('app.start_from_template'),
                'templateNone' => __('app.template_none'),
            ],
        ];
    }

    /**
     * One card — `SpaceRow`.
     *
     * @param Space $space
     * @param array<int, int> $manageableIds
     * @param array<int, string> $workspaces Already narrowed to `[]` for a
     *        reader in one workspace — see {@see self::for()}.
     * @return array<string, mixed>
     */
    private static function row(Space $space, array $manageableIds, array $workspaces): array
    {
        $id = (int) $space->id;
        $canManage = in_array($id, $manageableIds, true);
        $archived = $space->archived_at !== null;

        // ⚠️ VALIDATED HERE, ONCE — see this class's own docblock and the
        // contract's warning. Rows predating `SpaceRequest`'s regex reach
        // this unguarded otherwise.
        $color = preg_match('/^#[0-9a-fA-F]{6}$/', (string) $space->color) === 1
            ? $space->color
            : null;

        $teams = $space->teamGrants
            ->filter(static fn ($grant): bool => $grant->team !== null)
            ->unique(static fn ($grant): int => (int) $grant->team_id)
            ->map(static fn ($grant): array => [
                'teamId' => (int) $grant->team_id,
                'name' => (string) $grant->team->name,
                'roleLabel' => __('app.role_' . $grant->role),
            ])
            ->values()
            ->all();

        return [
            'id' => $id,
            'name' => (string) $space->name,
            'description' => (string) ($space->description ?? ''),
            'href' => space_path($space),
            'face' => SpaceGlyph::of($space),
            'color' => $color,
            'visibilityLabel' => $space->visibilityLabel(),
            'visibilityGlyph' => $space->isModuleWide()
                ? 'fas fa-globe'
                : ($space->isPersonal() ? 'fas fa-user' : 'fas fa-lock'),
            'workspace' => $workspaces === [] ? null : ($workspaces[(int) $space->tenant_id] ?? __('app.workspace')),
            // ⚠️ THE ID AS WELL AS THE NAME, and `grantableTeams` is why. That
            // map is keyed by workspace, the card's "Add to team" picker has to
            // read its own workspace's teams out of it, and `workspace` above
            // is null for a reader in ONE workspace — so a name could never
            // have been the key. Sent for every row, not only a `canFile` one:
            // a row's own workspace is not a permission.
            'workspaceId' => (int) $space->tenant_id,
            'teams' => $teams,
            'canManage' => $canManage,
            'archived' => $archived,
            'archivedLabel' => $archived ? __('app.archived') : null,
            // ⚠️ `canManage && !archived` — the "Add to team" chip's own
            // condition, a permission and not a layout choice.
            'canFile' => $canManage && !$archived,
        ];
    }

    /**
     * The team buckets — `SpaceBand[]`, in the same order the old Blade
     * `SpaceController::groupByTeam()` (now removed — see
     * `SpaceController.php`'s own note in its place) drew them.
     *
     * @param Collection<int, Space> $spaces
     * @param array<int, string> $workspaces Already narrowed to `[]` — see {@see self::for()}.
     * @return array<int, array<string, mixed>>
     */
    private static function bands(Collection $spaces, array $workspaces): array
    {
        $buckets = [];
        $loose = [];

        foreach ($spaces as $space) {
            $grants = $space->teamGrants
                ->filter(static fn ($grant): bool => $grant->team !== null)
                ->unique(static fn ($grant): int => (int) $grant->team_id);

            if ($grants->isEmpty()) {
                $loose[] = (int) $space->id;
                continue;
            }

            foreach ($grants as $grant) {
                $teamId = (int) $grant->team_id;

                $buckets[$teamId] ??= [
                    'key' => (string) $teamId,
                    'title' => (string) $grant->team->name,
                    'workspace' => $workspaces === [] ? null : ($workspaces[(int) $grant->team->tenant_id] ?? null),
                    'spaceIds' => [],
                ];
                $buckets[$teamId]['spaceIds'][] = (int) $space->id;
            }
        }

        // By team name, then by workspace — the old groupByTeam()'s own rule,
        // restated: two "Engineering"s sit together and are told apart by the
        // suffix, rather than scattered.
        usort($buckets, static fn (array $a, array $b): int => strcasecmp($a['title'], $b['title'])
            ?: strcasecmp((string) $a['workspace'], (string) $b['workspace']));

        if ($loose !== []) {
            $buckets[] = [
                'key' => 'none',
                'title' => __('app.no_team'),
                'workspace' => null,
                'spaceIds' => $loose,
            ];
        }

        return array_values($buckets);
    }

    /**
     * The "Add to team" chip's own picker, keyed by workspace — a port of
     * `SpaceController::grantableTeams()` (removed by 5a, restored here — see
     * this class's own docblock).
     *
     * ⚠️ ONLY A WORKSPACE THIS READER MANAGES AT LEAST ONE BOARD IN, exactly
     * as the original method restricted it: the chip itself only ever draws
     * on a `canFile` card, and a card's workspace is always one the reader
     * manages — so a workspace with no entry here is a workspace with no chip
     * asking for it, never a workspace whose teams were left off by mistake.
     *
     * @param Collection<int, Space> $spaces
     * @param array<int, int> $manageableIds
     * @return object A `Record<string, Array<{id, name}>>` on the wire — see
     *         this class's own docblock on the `(object)` cast.
     */
    private static function grantableTeams(Collection $spaces, array $manageableIds): object
    {
        $tenantIds = self::filingWorkspaceIds($spaces, $manageableIds);

        if ($tenantIds === []) {
            return (object) [];
        }

        $map = Team::active()
            ->whereIn('tenant_id', $tenantIds)
            ->orderBy('name')
            ->get()
            ->groupBy(static fn (Team $team): int => (int) $team->tenant_id)
            ->map(static fn (Collection $teams): array => $teams
                ->map(static fn (Team $team): array => [
                    'id' => (int) $team->id,
                    'name' => (string) $team->name,
                ])
                ->values()
                ->all())
            ->all();

        return (object) $map;
    }

    /**
     * `/workspace/teams?workspace=N` for each of those workspaces — the
     * picker's own way out when a workspace has no teams in it yet.
     *
     * ⚠️ ONE DEFINITION, TWO READERS. {@see self::grantableTeams()} keys its
     * map by the same workspace ids this one does; two lists that could
     * disagree would show a picker with no way out of it, or a way out to a
     * workspace with no picker.
     *
     * @param Collection<int, Space> $spaces
     * @param array<int, int> $manageableIds
     * @return object A `Record<string, string>` on the wire, cast for the
     *         reason this class's own docblock gives about contiguous keys.
     */
    private static function manageTeamsHrefs(Collection $spaces, array $manageableIds): object
    {
        $ids = self::filingWorkspaceIds($spaces, $manageableIds);

        return (object) array_combine(
            $ids,
            array_map(
                static fn (int $id): string => route('app.workspace.teams', ['workspace' => $id]),
                $ids
            )
        );
    }

    /**
     * The workspaces the "Add to team" chip can be pressed in — every
     * workspace holding at least one board THIS reader manages.
     *
     * @param Collection<int, Space> $spaces
     * @param array<int, int> $manageableIds
     * @return array<int, int>
     */
    private static function filingWorkspaceIds(Collection $spaces, array $manageableIds): array
    {
        return $spaces
            ->filter(static fn (Space $space): bool => in_array((int) $space->id, $manageableIds, true))
            ->map(static fn (Space $space): int => (int) $space->tenant_id)
            ->unique()
            ->values()
            ->all();
    }

    /**
     * `{action}?{query}` with `$changes` applied — `index.blade.php:22-40`'s
     * own `$spacesUrl` closure, restated server-side so the browser never
     * composes a route. "Overwrite rather than merge: a change to null MEANS
     * remove", kept from the original, verbatim.
     *
     * @param string $search
     * @param string $sort
     * @param bool $archived
     * @param int|null $lens
     * @param array<string, string|null> $changes
     * @return string
     */
    private static function url(string $search, string $sort, bool $archived, ?int $lens, array $changes): string
    {
        $query = array_filter([
            'q' => $search,
            'sort' => $sort === self::SORT_NAME ? null : $sort,
            'archived' => $archived ? '1' : null,
            'workspace' => $lens,
        ] + $changes, static fn ($value): bool => $value !== null && $value !== '');

        foreach ($changes as $key => $value) {
            if ($value === null || $value === '') {
                unset($query[$key]);
            } else {
                $query[$key] = $value;
            }
        }

        return '/spaces' . ($query === [] ? '' : '?' . http_build_query($query));
    }

    /**
     * @param array<int, string> $roles
     * @return array<int, array{value: string, label: string}>
     */
    private static function roleOptions(array $roles): array
    {
        return array_map(static fn (string $role): array => [
            'value' => $role,
            'label' => __('app.role_' . $role),
        ], $roles);
    }

    /**
     * Who the create dialog may put on the new board — `SpaceController::invitable()`,
     * restated because that method is private to the controller.
     *
     * ⚠️ THE CREATOR IS LEFT OUT, because create() has already made them the
     * owner — offering them is offering a row that exists.
     *
     * @param TaskAccessService $access
     * @param int $adminId
     * @return array<int, array{id: int, name: string, initials: string, avatar: ?string}>
     */
    private static function invitablePeople(TaskAccessService $access, int $adminId): array
    {
        $ids = array_values(array_diff($access->appViewerIds(), [$adminId]));

        if ($ids === []) {
            return [];
        }

        $people = array_values(app(HostDirectory::class)->users($ids));

        usort($people, static fn (array $a, array $b): int => strcasecmp($a['name'], $b['name']));

        return array_map(static fn (array $person): array => [
            'id' => (int) $person['id'],
            'name' => (string) $person['name'],
            'initials' => PersonInitials::of($person['name']),
            'avatar' => $person['avatar_url'],
        ], $people);
    }
}
