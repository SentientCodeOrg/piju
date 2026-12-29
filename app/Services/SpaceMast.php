<?php

namespace App\Services;

use App\Contracts\HostDirectory;
use App\Models\Space;
use App\Models\SpaceMember;
use App\Models\Team;
use App\Services\Admin\AvatarService;
use App\Support\Tenancy\Workspaces;
use Inertia\Inertia;

/**
 * The masthead bundle: a board's identity, its audience, its pin, quick add and
 * the four popover write endpoints — everything five Blade partials
 * (`space-identity`, `space-share`, `quick-add-button`, `space-identity-pop`,
 * `space-access-pop`) used to draw, built once so Notes (page 7), My tasks
 * (page 11) and the board (page 12) reuse it rather than restating it.
 *
 * See dev-docs/2026-09-06-pijuapp-work-surfaces.md §4.4 (the `MAST` section)
 * for the wire contract this builds key for key —
 * `scratchpad/files-props-contract.md` is the same document.
 *
 * ⚠️ THREE STATIC METHODS, NOT AN INJECTED SERVICE. {@see self::for()} is the
 * `mast` prop, always sent; {@see self::access()} and
 * {@see self::identityCatalogue()} are the two heavy bundles a popover asks for
 * on OPEN — wrapped in `Inertia::optional()`, never in a plain closure,
 * because `optional()` is what Inertia omits from the FIRST render too.
 * {@see self::popoverProps()} is that wrapping done once, for the caller that
 * has a board in hand and simply wants the pair. Static, in the manner of
 * {@see SpaceGlyph} and {@see SpaceColours}
 * beside it, resolving its few collaborators through the container rather than
 * carrying them as constructor state nobody would otherwise instantiate this
 * class for.
 *
 * ⚠️ REACT RENDERS NONE OF THE `tasks-identity-*`, `tasks-space-access*` OR
 * `tasks-personal-note*` IDS THE VANILLA MODULES OWNED, and the rule outlived
 * the modules. `space-identity.js` captured its popover in a closure at import
 * time (`document.getElementById('tasks-identity-pop')`), so a React-rendered
 * popover satisfying that id on one Inertia visit would have gone stale the
 * moment the next visit replaced the node. That file and its two partials went
 * with the board flip (work surfaces page 12) — `IdentityEditor.tsx` is the
 * port — so nothing captures those ids any more; the reason not to re-emit
 * them from React is unchanged, which is why this paragraph stays. This class
 * states the FACTS; the ids belong to the Tier A/Tier B split that draws them
 * (4c/4d).
 *
 * @package App\Services
 */
final class SpaceMast
{
    /**
     * The masthead's own bundle — always sent, never wrapped.
     *
     * ⚠️ `$basePath` IS ACCEPTED FOR THE SAME REASON `FilesController::forSpace()`
     * TAKES ONE, but nothing in this bundle is built from it: `spaceUrl` and
     * `settingsHref` are both the board's CANONICAL address
     * (`space_path($space)`), because the copy-link button and the
     * settings gear must not hand a colleague `/mine`'s address — the same
     * reason `space-share.blade.php` and `space-identity-pop.blade.php` never
     * read the page's own `$spaceUrl` either, for as long as those two partials
     * existed — both went with the board flip (work surfaces page 12). Kept in
     * the signature so every
     * caller (Notes, My tasks, the board) passes the same three arguments the
     * page-level `spaceUrl`/`tabs` builder wants, without this bundle needing a
     * fourth thing to ignore.
     *
     * @param Space $space
     * @param int $adminId
     * @param string|null $basePath Unused within this method — see above.
     * @return array<string, mixed> MastProps.
     */
    public static function for(Space $space, int $adminId, ?string $basePath = null): array
    {
        $spaceId = (int) $space->id;
        $access = app(TaskAccessService::class);
        $canManage = $access->canManageSpace($spaceId, $adminId);
        $personal = $space->isPersonal();

        $color = preg_match('/^#[0-9a-fA-F]{6}$/', (string) $space->color) === 1
            ? $space->color
            : null;

        return [
            // ⚠️ THE DISCRIMINATOR, AND IT IS STATED RATHER THAN SNIFFED.
            // `/mine`'s masthead ({@see \App\Services\Mine\MineScreen::mast()})
            // and this one are two different bundles drawn by two different
            // components off ONE `mast` prop, and the screen has to know which
            // it was handed before it reads a single other key. A structural
            // test — "does it have `spaceId`?" — is the kind of branch that
            // silently picks the wrong arm the day a key is added to the other
            // shape, so both bundles carry this word and neither is inferred.
            // The value is fixed per METHOD, never per board: every caller of
            // `for()` is drawing a board.
            'kind' => 'board',
            'spaceId' => $spaceId,
            'spaceUrl' => space_path($space),
            'name' => (string) $space->name,
            'description' => (string) ($space->description ?? ''),
            'face' => SpaceGlyph::of($space),
            'color' => $color,
            'personal' => $personal,
            // ⚠️ NOT `$personal` ALONE — see Space::isPersonalMineTo()'s own
            // note. `Files.tsx` and `Notes.tsx` read this to light the rail's
            // "My tasks" pin on the reader's OWN personal board reached by its
            // numbered `/spaces/{id}` URL
            // (`?view=files`/`?view=notes` dispatch there before
            // `SpaceController::show()`'s own redirect to `/mine` runs) —
            // `TasksNavigation::resolve()` is pure path, so it cannot tell one
            // admin's numbered board from another's and lights Spaces instead.
            'personalMine' => $space->isPersonalMineTo($adminId),
            'canManage' => $canManage,
            // ⚠️ THE WORKSPACE CHIP, AND IT LEADS THE CHIPS ROW —
            // `space.blade.php:66-73`, restored. Every React host of this
            // bundle (Files, Notes) has been drawing the row WITHOUT it since
            // its own flip, because nothing here carried it: on an account in
            // two workspaces, two boards can share a name and the header is
            // where somebody checks which one they opened.
            // ⚠️ AND IT IS THIS BOARD'S ONE WORKSPACE, never `/mine`'s
            // `workspaceColumn`/`workspaceLens`. Those two are `MineWire`
            // COMMON_KEYS about a page that SPANS workspaces — whether to draw
            // a per-row column, and which lens narrows it. A board sits in
            // exactly one and states its name.
            'workspace' => self::workspace($space),
            'audience' => $personal ? null : self::audience($space),
            'personalNote' => $personal ? self::personalNote() : null,
            'pin' => $personal ? null : self::pin($space, $adminId),
            // ⚠️ THIS BOARD'S BIN, AND IT IS THE ONLY DOOR TO IT —
            // `space-header-menus.blade.php:80-107`, restored. That partial
            // argues the case at length and it is worth not losing: the page
            // has answered `?view=trash` since Phase 2
            // ({@see \App\Http\Controllers\TrashController::forSpace()}) and
            // nothing anywhere linked to it, so the only way in was typing the
            // URL. The rail's bin is every deletion across every board — the
            // right screen for "what did I delete last week" and the wrong one
            // for "put back the card I just lost off THIS board".
            //
            // ⚠️ HERE AND NOT IN THE VIEW SWITCH. {@see SpaceTabs::CATALOGUE}
            // and {@see SpaceTabs::REACT_VIEWS} both leave `trash` out on
            // purpose (`SpaceTabs.php:137-139`): the seven tabs are ways of
            // LOOKING at the work and a board's owner may turn them off, and
            // the bin is an errand nobody may turn off. So it rides on the
            // masthead bundle, where the gear it sits beside already does,
            // rather than becoming an eighth tab the strip would have to make
            // an exception for.
            //
            // ⚠️ BEFORE `settingsHref`, WHICH IS THE BLADE'S OWN ORDER AND THE
            // RAIL'S: neither is a place work happens, and the bin leads
            // because a deleted task is still work, nearer to the board than
            // its setup is.
            //
            // ⚠️ UNGATED, LIKE THE PAGE IT OPENS — and unlike `settingsHref`
            // below. Listing needs only VIEW rights and restoring needs EDIT;
            // the bin draws Restore for everybody and lets the server refuse.
            // A `canManage`/`canEdit` gate here would be this bundle
            // disagreeing with that page about who the bin is for.
            'bin' => [
                'href' => space_path($space, '?view=trash'),
                'label' => __('app.trash'),
                'glyph' => 'fas fa-trash-can',
            ],
            'settingsHref' => $canManage ? space_path($space, '/settings') : null,
            // ⚠️ A CHEVRON, AND IT REPLACES THE WORD "Spaces" — `files.blade.php`'s
            // own `<x-slot:back>` comment, kept: "The rail already says where you
            // are in the product twice over; what a board needs is the one step
            // out." The React bar lost it in the port because `AppBarPage` had no
            // slot for it, which is a control removed rather than a control
            // redesigned; both the href and the word are built here because a
            // screen's sentences come from its controller.
            'back' => [
                'href' => route('app.spaces'),
                'label' => __('app.spaces'),
            ],
            'quickAdd' => self::quickAdd(),
            'writes' => [
                'update' => route('app.spaces.update', $spaceId),
                'icon' => route('app.spaces.icon.store', $spaceId),
                'iconRemove' => route('app.spaces.icon.remove', $spaceId),
                'visibility' => route('app.spaces.visibility', $spaceId),
                'members' => route('app.members', $spaceId),
                'membersRemove' => route('app.members.remove', $spaceId),
                'teams' => route('app.teams.store.space', $spaceId),
                'teamsRemove' => route('app.teams.remove', $spaceId),
            ],
            'labels' => self::labels(),
        ];
    }

    /**
     * The audience roster's own reading, for the popover — asked for on OPEN,
     * never on load.
     *
     * ⚠️ THE CALLER WRAPS THIS IN `Inertia::optional()`, this method does not.
     * A top-level prop because Inertia's `only` names top-level keys and
     * cannot reach inside `mast`.
     *
     * @param Space $space
     * @param int $adminId
     * @return array<string, mixed>
     */
    public static function access(Space $space, int $adminId): array
    {
        $spaceId = (int) $space->id;
        $access = app(TaskAccessService::class);
        $canManage = $access->canManageSpace($spaceId, $adminId);

        $members = $space->members()->with('admin')->get();
        $teamGrants = $space->teamGrants()->with('team')->get();
        $ownerCount = $members->where('role', SpaceMember::ROLE_OWNER)->count();

        return [
            'canManage' => $canManage,
            'visibility' => [
                'value' => (string) $space->visibility,
                'choices' => array_map(static fn (string $visibility): array => [
                    'value' => $visibility,
                    'label' => __('app.visibility_' . $visibility),
                ], [
                    Space::VISIBILITY_PRIVATE,
                    Space::VISIBILITY_TEAM,
                    Space::VISIBILITY_MODULE,
                ]),
            ],
            'members' => $members->map(static function (SpaceMember $member) use ($ownerCount): array {
                $name = self::memberName($member);

                return [
                    'id' => (int) $member->user_id,
                    'name' => $name,
                    'initials' => PersonInitials::of($name),
                    'avatar' => AvatarService::urlFor((int) $member->user_id, $member->admin?->avatar_path),
                    'role' => (string) $member->role,
                    'roleLabel' => __('app.role_' . $member->role),
                    'locked' => $member->role === SpaceMember::ROLE_OWNER && $ownerCount === 1,
                ];
            })->values()->all(),
            'teams' => $teamGrants
                ->filter(static fn ($grant): bool => $grant->team !== null)
                ->map(static fn ($grant): array => [
                    'id' => (int) $grant->team_id,
                    'name' => (string) $grant->team->name,
                    'initials' => PersonInitials::of((string) $grant->team->name),
                    'role' => (string) $grant->role,
                    'roleLabel' => __('app.role_' . $grant->role),
                ])->values()->all(),
            // ⚠️ EMPTY UNLESS `canManage`: they feed only the add rows, which
            // `AccessRoster.tsx` draws for a manager alone — a viewer (or a
            // READ token on `/api/v1/spaces/{space}/access`) is not handed the
            // workspace's directory for a picker it is never shown.
            'assignable' => $canManage ? self::assignable($space, $access, $members) : [],
            'grantableTeams' => $canManage ? self::grantableTeams($space, $teamGrants) : [],
            'memberRoles' => array_map(static fn (string $role): array => [
                'value' => $role,
                'label' => __('app.role_' . $role),
            ], [SpaceMember::ROLE_OWNER, SpaceMember::ROLE_EDITOR, SpaceMember::ROLE_COMMENTER, SpaceMember::ROLE_VIEWER]),
            // ⚠️ SECURITY — A SEPARATE ORDER FOR THE ADD ROW, ON PURPOSE. This
            // is the ONLY role list `AccessRoster.tsx`'s add-member row may
            // seed its default from. `memberRoles` above is ordered
            // [owner, editor, commenter, viewer] because the EXISTING-member
            // select needs owner first (it must show a current owner's row
            // correctly); `space-access.blade.php:121`'s own add row used a
            // deliberately different order, [editor, commenter, viewer,
            // owner], so an untouched select posted `editor`. The regression:
            // `AccessRoster.tsx` seeded its add row from `memberRoles[0]`
            // (`owner`), so pressing + on an untouched picker granted a new
            // member OWNERSHIP of the board with no confirmation. Never
            // reorder `memberRoles` to "fix" this — the per-row select above
            // needs the order it has.
            'addMemberRoles' => array_map(static fn (string $role): array => [
                'value' => $role,
                'label' => __('app.role_' . $role),
            ], [SpaceMember::ROLE_EDITOR, SpaceMember::ROLE_COMMENTER, SpaceMember::ROLE_VIEWER, SpaceMember::ROLE_OWNER]),
            'teamRoles' => array_map(static fn (string $role): array => [
                'value' => $role,
                'label' => __('app.role_' . $role),
            ], [SpaceMember::ROLE_EDITOR, SpaceMember::ROLE_COMMENTER, SpaceMember::ROLE_VIEWER]),
            'empty' => [
                'members' => __('app.no_space_members'),
                'teams' => __('app.no_team_grants'),
            ],
            'lockedNote' => __('app.last_owner_locked'),
            // ⚠️ SIX STRINGS `AccessRoster.tsx` (4c) NAMES AND NEITHER THIS
            // METHOD NOR `MastLabels` CARRIED — reported in that file's own
            // docblock rather than invented into the wire silently. All six
            // are EXISTING `lang/{locale}/app.php` keys, already used by
            // `space-access.blade.php` today, so no `TODO(lang)` applies.
            'labels' => [
                'addMember' => __('app.add_member'),
                'addTeam' => __('app.add_team'),
                'role' => __('app.role'),
                'add' => __('app.add'),
                'removeMember' => __('app.remove_member'),
                'revokeTeam' => __('app.revoke_team'),
            ],
        ];
    }

    /**
     * The two heavy bundles above, already wrapped — the pair of TOP-LEVEL
     * props every screen that hosts this masthead must ship beside `mast`.
     *
     * ⚠️ A METHOD BECAUSE THE WRAPPING IS THE PART THAT GOES WRONG, not the
     * bundles. `FilesController.php:249-250` and `NotesScreen.php:476-477` are
     * already the same two lines twice, and both carry the same paragraph
     * explaining the two rules a third copy would have to restate: they are
     * TOP-LEVEL (Inertia's `only` names top-level keys and cannot reach inside
     * `mast`), and they are `Inertia::optional()` and never a plain closure —
     * `optional()` is what Inertia omits from the FIRST render too, which is
     * the whole point. `MastHost.tsx` keys each popover's body on its prop
     * ARRIVING, so a bundle made eager here would not merely cost a query, it
     * would remove the loading state that file was fixed to have.
     *
     * ⚠️ IT DOES NOT SHIP `mast` ITSELF. {@see self::for()} needs a
     * `$basePath` this method has no business guessing, and it is the one
     * prop that is always sent — mixing a never-wrapped bundle into a pair
     * that is always wrapped would be one list with two meanings in it.
     *
     * Merge it: `$props += SpaceMast::popoverProps($space, $adminId);`
     *
     * @param Space $space
     * @param int $adminId
     * @return array{access: \Inertia\OptionalProp, identityCatalogue: \Inertia\OptionalProp}
     */
    public static function popoverProps(Space $space, int $adminId): array
    {
        return [
            'access' => Inertia::optional(static fn (): array => self::access($space, $adminId)),
            'identityCatalogue' => Inertia::optional(static fn (): array => self::identityCatalogue()),
        ];
    }

    /**
     * The three face catalogues — colours, icons, emoji, and the picture
     * input's own rules. The same for every board, so no argument names one.
     *
     * ⚠️ THE CALLER WRAPS THIS IN `Inertia::optional()` TOO. Absent until the
     * identity editor is first opened.
     *
     * @return array<string, mixed>
     */
    public static function identityCatalogue(): array
    {
        return [
            'colours' => array_map(static fn (string $key, string $hex): array => [
                'key' => $key,
                'hex' => $hex,
                'label' => __('app.colour_' . $key),
            ], array_keys(SpaceColours::CHOICES), array_values(SpaceColours::CHOICES)),
            'icons' => array_map(static fn (string $group, array $choices): array => [
                'group' => $group,
                'label' => __('app.icon_group_' . $group),
                'choices' => array_map(static fn (string $key, string $class): array => [
                    'key' => $key,
                    'class' => $class,
                    'label' => __('app.icon_' . $key),
                ], array_keys($choices), array_values($choices)),
            ], array_keys(SpaceIcons::grouped()), array_values(SpaceIcons::grouped())),
            // ⚠️ LABELLED WITH `app.icon_group_*` — there is no `emoji_group_*`
            // key in any locale, and the group keys are identical between
            // SpaceIcons::GROUPS and SpaceEmoji::catalogue().
            'emoji' => array_map(static fn (string $group, array $choices): array => [
                'group' => $group,
                'label' => __('app.icon_group_' . $group),
                'choices' => $choices,
            ], array_keys(SpaceEmoji::catalogue()), array_values(SpaceEmoji::catalogue())),
            'picture' => [
                'accept' => SpaceImage::acceptAttribute(),
                'maxMb' => (int) (SpaceImage::MAX_BYTES / 1024 / 1024),
                'px' => SpaceImage::SIZE,
                'hint' => __('app.space_picture_hint', [
                    'size' => (int) (SpaceImage::MAX_BYTES / 1024 / 1024),
                    'px' => SpaceImage::SIZE,
                ]),
            ],
        ];
    }

    /**
     * `space.blade.php:66-73`'s workspace chip — the board's own workspace,
     * and `null` for the commonest account.
     *
     * ⚠️ THE CONDITION IS THE READER'S, THE NAME IS THE BOARD'S. Blade asks
     * {@see Workspaces::several()} over {@see Workspaces::names()} — which is
     * the set of workspaces THIS READER is acting across
     * (`TenantContext::current()['ids']`) — and then looks up
     * `$space->tenant_id` in it. So the chip appears because the READER is in
     * more than one workspace and says which workspace the BOARD is in. Both
     * halves matter: a reader in one workspace never sees it (the chip would
     * state the only possible answer), and a reader in several sees the
     * board's own name rather than the one they happen to be lensed on.
     *
     * ⚠️ `?? __('app.workspace')` IS BLADE'S OWN FALLBACK, KEPT. A board whose
     * workspace is not among the reader's applied ids cannot normally be
     * reached at all, but `names()` answers `[]` with no tenant context (see
     * its own note) and the generic word is a better chip than an empty one.
     *
     * @param Space $space
     * @return array{name: string, label: string, glyph: string}|null
     */
    private static function workspace(Space $space): ?array
    {
        $names = Workspaces::names();

        if (!Workspaces::several($names)) {
            return null;
        }

        return [
            'name' => (string) ($names[(int) $space->tenant_id] ?? __('app.workspace')),
            // The chip's own `title=` in Blade — what the word IS, for a chip
            // whose text is a proper noun that says nothing about its kind.
            'label' => __('app.workspace'),
            'glyph' => 'fas fa-building',
        ];
    }

    /**
     * `app.partials.space-share`'s own reading, as data.
     *
     * @param Space $space
     * @return array<string, mixed>
     */
    private static function audience(Space $space): array
    {
        $preview = app(SpaceAudience::class)->preview($space);

        $glyph = $space->visibility === Space::VISIBILITY_MODULE
            ? 'fas fa-globe'
            : ($space->isPersonal() ? 'fas fa-user' : 'fas fa-lock');

        $faces = [];

        foreach ($preview['people'] as $person) {
            $name = trim((string) ($person->full_name ?? '')) !== ''
                ? (string) $person->full_name
                : (string) ($person->username ?? '');

            $faces[] = [
                'initials' => PersonInitials::of($name),
                'avatar' => AvatarService::urlFor((int) $person->id, $person->avatar_path ?? null),
                'team' => false,
            ];
        }

        foreach ($preview['teams'] as $grant) {
            $teamName = (string) ($grant->team->name ?? '');

            $faces[] = [
                'initials' => PersonInitials::of($teamName),
                'avatar' => null,
                'team' => true,
            ];
        }

        return [
            'word' => $space->visibilityWord(),
            'label' => $space->visibilityLabel(),
            'glyph' => $glyph,
            'count' => $preview['count'],
            'countLabel' => trans_choice('app.access_count', $preview['count'], ['count' => $preview['count']]),
            'faces' => $faces,
        ];
    }

    /**
     * `app.partials.space-personal-pop`'s own reading, as data.
     *
     * @return array<string, mixed>
     */
    private static function personalNote(): array
    {
        return [
            'word' => __('app.visibility_short_personal'),
            'title' => __('app.visibility_personal'),
            'body' => __('app.personal_pop_body'),
            'points' => [
                ['glyph' => 'fas fa-table-columns', 'text' => __('app.personal_pop_task')],
                ['glyph' => 'fas fa-user-group', 'text' => __('app.personal_pop_person')],
            ],
        ];
    }

    /**
     * The pin toggle, for a non-personal board.
     *
     * @param Space $space
     * @param int $adminId
     * @return array{on: bool, label: string, endpoint: string}
     */
    private static function pin(Space $space, int $adminId): array
    {
        $spaceId = (int) $space->id;
        $isPinned = app(TaskSpacePins::class)->has($spaceId, $adminId);

        return [
            'on' => $isPinned,
            'label' => $isPinned ? __('app.unpin_space') : __('app.pin_space'),
            'endpoint' => route('app.spaces.pin', $spaceId),
        ];
    }

    /**
     * `app.partials.quick-add-button`'s own gate, as data.
     *
     * ⚠️ PUBLIC SINCE dev-docs/2026-09-09-pijuapp-my-tasks.md §6 stage 1 —
     * widened from `private` for exactly one caller,
     * {@see \App\Services\Mine\MineScreen}'s own masthead. `/mine` has no
     * space identity, no audience roster and no pin to reuse {@see self::for()}
     * for, but quick add is gated exactly the same way there as on a real
     * board (`canEditApp()`, then `aiAssistOffered()`), and that gate had
     * already been fixed once (see the `⚠️ GATED ON THE MODULE'S EDIT
     * PERMISSION` note on `app.partials.quick-add-button` itself) — reusing
     * this method rather than a second copy is what keeps it fixed once.
     *
     * @return array{add: array<string, string>, aiAssist: array<string, string>|null}|null
     */
    public static function quickAdd(): ?array
    {
        if (!function_exists('canEditApp') || !canEditApp()) {
            return null;
        }

        $add = [
            'glyph' => 'fas fa-circle-plus',
            'label' => __('app.add_task'),
            // ⚠️ PLAIN TEXT, NOT ukTooltip() — CORRECTED. This shipped the
            // helper's JSON (`{"title":"Quick add · Q"}`), which was right for
            // a UIkit `uk-tooltip` ATTRIBUTE and wrong for everything that
            // reads this key: `Mast.tsx:748,762` put it straight into a native
            // `title=`, so hovering Add task on Files and on Notes showed the
            // reader the literal JSON. {@see \App\Services\HomeScreen::quickAdd()}
            // sends the same plain text now too, for the shared tooltip
            // driver's `data-tip` (`Home.tsx:1276`) — the two stay separate
            // copies only because one feeds a native `title` and the other a
            // `data-tip`, not because their words differ.
            'tooltip' => __('app.js.quick_add_open') . ' · Q',
        ];

        $aiAssist = (function_exists('aiAssistOffered') && aiAssistOffered())
            ? [
                'glyph' => 'fas fa-wand-magic-sparkles',
                'label' => __('app.ai_extract_button'),
                'tooltip' => __('app.ai_extract_intro'),
            ]
            : null;

        return ['add' => $add, 'aiAssist' => $aiAssist];
    }

    /**
     * Admins who could be added to this space, minus the ones already in it —
     * `SpaceSettingsController::assignableAdmins()`, restated here so the mast
     * has its own copy rather than a dependency on that controller.
     *
     * @param Space $space
     * @param TaskAccessService $access
     * @param \Illuminate\Support\Collection<int, SpaceMember> $members
     * @return array<int, array{id: int, name: string, initials: string, avatar: ?string}>
     */
    private static function assignable(Space $space, TaskAccessService $access, $members): array
    {
        $ids = array_diff(
            $access->appViewerIds(),
            $members->pluck('user_id')->map(fn ($id): int => (int) $id)->all()
        );

        if ($ids === []) {
            return [];
        }

        $people = array_values(app(HostDirectory::class)->users($ids));

        usort($people, static fn (array $a, array $b): int => strcasecmp($a['name'], $b['name']));

        return array_map(static fn (array $person): array => [
            'id' => $person['id'],
            'name' => $person['name'],
            'initials' => PersonInitials::of($person['name']),
            'avatar' => $person['avatar_url'],
        ], $people);
    }

    /**
     * Active teams of this board's workspace that do not already hold a grant
     * here — `SpaceSettingsController::grantableTeams()`, restated.
     *
     * @param Space $space
     * @param \Illuminate\Support\Collection<int, \App\Models\SpaceTeam> $teamGrants
     * @return array<int, array{id: int, name: string, initials: string}>
     */
    private static function grantableTeams(Space $space, $teamGrants): array
    {
        $granted = $teamGrants->pluck('team_id')->map(fn ($id): int => (int) $id)->all();

        $teams = Team::active()
            ->where('tenant_id', (int) $space->tenant_id)
            ->when($granted !== [], fn ($q) => $q->whereNotIn('id', $granted))
            ->orderBy('name')
            ->get();

        return $teams->map(static fn (Team $team): array => [
            'id' => (int) $team->id,
            'name' => (string) $team->name,
            'initials' => PersonInitials::of((string) $team->name),
        ])->values()->all();
    }

    /**
     * What to call a member — `space-access.blade.php`'s own `$memberName`.
     *
     * @param SpaceMember $member
     * @return string
     */
    private static function memberName(SpaceMember $member): string
    {
        return $member->admin?->full_name
            ?: ($member->admin?->username ?: (string) $member->user_id);
    }

    /**
     * Every word the mast, the identity editor and the access roster draw.
     *
     * ⚠️ PUBLIC BECAUSE `/spaces` DRAWS THE IDENTITY EDITOR TOO. A card on the
     * boards list opens the same `IdentityEditor` this page's own popover
     * does, and the words are the same words — `SpacesScreen` sends this set
     * rather than restating eighteen `__()` calls that would then drift. It
     * takes no `Space`, which is what makes it safe to send for a page with
     * forty of them.
     *
     * @return array<string, string>
     */
    public static function labels(): array
    {
        return [
            'iconAndColour' => __('app.icon_and_colour'),
            'spaceName' => __('app.space_name'),
            'spaceDescription' => __('app.space_description'),
            'descriptionPlaceholder' => __('app.space_description_placeholder'),
            'colour' => __('app.colour'),
            'colourCustom' => __('app.colour_custom'),
            'icon' => __('app.icon'),
            'faceIcon' => __('app.face_icon'),
            'faceEmoji' => __('app.face_emoji'),
            'facePicture' => __('app.face_picture'),
            'emojiOwn' => __('app.emoji_own'),
            'emojiNone' => __('app.emoji_none'),
            // The face picker's search over the icon and emoji grids — the same
            // pair `SpacesScreen::createOptions()` sends, because the picker is
            // one component drawn in both places and it draws the field only
            // where the words arrive.
            'search' => __('app.search'),
            'searchNone' => __('app.face_search_none'),
            'pictureChoose' => __('app.space_picture_choose'),
            'pictureRemove' => __('app.space_picture_remove'),
            'save' => __('app.save'),
            'access' => __('app.access'),
            'whoCanSee' => __('app.who_can_see'),
            'members' => __('app.members'),
            'teams' => __('app.teams'),
            'copyLink' => __('app.copy_space_link'),
            'publishManage' => __('app.publish_manage'),
            'settings' => __('app.settings'),
            'spaces' => __('app.spaces'),
            'pin' => __('app.pin_space'),
            'unpin' => __('app.unpin_space'),
            'saveFailed' => __('app.js.save_failed'),
        ];
    }
}
