<?php

/**
 * Task Access Service
 *
 * @package App\Services
 */

namespace App\Services;

use App\Contracts\HostDirectory;
use App\Models\Task;
use App\Models\Space;
use App\Models\SpaceMember;
use App\Services\ActivityNotificationRecipients;
use App\Support\Tenancy\Lens;
use App\Support\Tenancy\TenantContext;
use Illuminate\Support\Facades\DB;

/**
 * Who can see which task spaces, and what they may do there.
 *
 * ⚠️ THIS IS THE ONLY PLACE THE RULE LIVES. Access is a property of the SPACE
 * and never of an individual task, so every list, every controller and every
 * notification path resolves it here. A second implementation — an inlined
 * `whereIn`, a "quick check" in a controller — is how a private space leaks,
 * and `TaskQueryScopeTest` fails the build if one appears.
 *
 * Two ways in, resolved as a union:
 *
 *  1. the space is `module`-visible and the admin can view the Tasks module;
 *  2. the admin is a member, directly or through a team.
 *
 * ⚠️ THE MODULE GRANT IS A PRECONDITION FOR BOTH. An admin who cannot view
 * `module_tasks` gets an empty list even if a membership row still names them —
 * a stale grant must not keep feeding somebody digests and notifications after
 * the module was taken away from them.
 *
 * ⚠️ BEING A SUPERADMIN IS NOT A WAY IN, AND THAT IS THE POINT. A member-only
 * space — `private` or `team` — belongs to the people named on it, and nobody
 * else reads it: not the person who administers the instance, not the person
 * who can hand themselves the grant tomorrow. Every admin has a personal space
 * holding their own unshared work, so a blanket bypass here meant every
 * superadmin could read everybody's. What a superadmin still has, unchanged, is
 * everything the module opens to everyone: they hold the module grant without
 * being given it (see {@see adminIdsWithGrant()}), so every `module`-visible
 * space is theirs to read, and {@see roleIn()} makes them its owner. On a
 * member-only space they are whatever role they were granted, and null if they
 * were granted none.
 *
 * ⚠️ THE CONSEQUENCE, WRITTEN DOWN: a member-only space whose last owner is
 * deactivated is reachable by nobody, and no support path recovers it — there
 * is no longer an account that can look. {@see TaskSpaceService::removeMember()}
 * already refuses to remove the last owner, so the only way in is deactivating
 * the account itself. Recovery is a database write, deliberately.
 *
 * Answers about an ARBITRARY admin, not only the signed-in one, because the
 * digest and the notification fan-out iterate admins on background paths with
 * no authenticated user. That is why it cannot use
 * {@see \App\Services\Admin\ModuleConfigService::canViewApp()}, which reads
 * `Auth::user()`, and why the module grant is re-expressed as a query below —
 * exactly as {@see ActivityNotificationRecipients} already does for the bell.
 * `TaskAccessMatrixTest` pins the two together so they cannot drift.
 *
 * Registered as a container singleton so the memoisation below survives a
 * request. ⚠️ A long-lived process (a queue worker, an IMAP poller) must call
 * {@see flush()} between units of work, or it will answer from a permission set
 * that has since changed.
 */
class TaskAccessService
{
    /**
     * The module key governing every space.
     */
    public const MODULE = 'module_tasks';

    /**
     * Strength order. `roleIn()` returns the highest an admin reaches by any
     * path, so a direct `owner` row beats an `editor` inherited from a team.
     */
    private const ROLE_RANK = [
        SpaceMember::ROLE_VIEWER => 1,
        SpaceMember::ROLE_COMMENTER => 2,
        SpaceMember::ROLE_EDITOR => 3,
        SpaceMember::ROLE_OWNER => 4,
    ];

    /**
     * @var array<string, int[]> "{@see scope()}:adminId" => visible space ids
     */
    private array $spaceIdCache = [];

    /**
     * @var array<string, int[]> permission suffix => admin ids holding it
     */
    private array $grantCache = [];

    /**
     * @var array<string, string|null> "{@see scope()}:spaceId:adminId" => role
     */
    private array $roleCache = [];

    /**
     * @var array<int, bool> admin id => is an active superadmin
     */
    private array $superadminCache = [];

    /**
     * @var array<int, int[]> Active workspace => space ids readable by anyone
     *      holding the module.
     */
    private array $moduleVisibleCache = [];

    /**
     * Task id => its `task_space_links` space ids, for the duration of one
     * {@see withTaskSpacesPrimed()} call and null outside it.
     *
     * ⚠️ NOT CLEARED BY flush(), because it must not survive long enough to
     * need clearing — the closure drops it in a `finally`. It is deliberately
     * absent from flush() so that nothing reads this as a cache it may leave
     * lying around.
     *
     * @var array<int, array<int, int>>|null
     */
    private ?array $taskSpaceCache = null;

    /**
     * Every space the given admin may read, archived ones included.
     *
     * Archived is a listing concern, not an access one: a caller that wants to
     * hide archived spaces filters them, and one that is resolving whether a
     * link may be followed must still say yes.
     *
     * @param int $adminId
     * @return int[] Space ids, ascending. Empty means no access to anything —
     *               `whereIn('space_id', [])` compiles to a false predicate, so
     *               callers fail closed without a special case.
     */
    public function visibleSpaceIds(int $adminId): array
    {
        // ⚠️ THE LENS IS PART OF THE KEY. A page that narrows itself to one
        // workspace (see Lens) must not hand a later caller in the same
        // process the narrowed set as if it were everything.
        //
        // ⚠️ AND SO IS THE ACTIVE WORKSPACE (see scope()). The module grant
        // below is asked of the workspace the connection is acting in, so a
        // list computed for somebody while acting in one workspace says
        // nothing about them in the next.
        $lens = Lens::current();
        $key = $this->scope() . ':' . $adminId;

        if (isset($this->spaceIdCache[$key])) {
            return $this->spaceIdCache[$key];
        }

        if (!$this->canViewApp($adminId)) {
            return $this->spaceIdCache[$key] = [];
        }

        $ids = array_merge(
            $this->moduleVisibleSpaceIds(),
            $this->directMemberSpaceIds($adminId),
            $this->teamMemberSpaceIds($adminId)
        );

        $ids = array_values(array_unique(array_map('intval', $ids)));

        // Narrowed AFTER the access rules, never instead of them: the lens
        // can only take boards away from a set the rules already allowed.
        if ($lens !== null && $ids !== []) {
            $ids = DB::table('spaces')->whereIn('id', $ids)->where('tenant_id', $lens)
                ->pluck('id')->map('intval')->all();
        }

        sort($ids);

        return $this->spaceIdCache[$key] = $ids;
    }

    /**
     * The strongest role the admin holds on one space, or null for no access.
     *
     * ⚠️ Returns null — not a weak role — when the admin cannot reach the space
     * at all, including when the space does not exist. Callers should answer a
     * null with 404 rather than 403: a 403 on a private space confirms it is
     * there.
     *
     * The module's own edit permission caps the result. An admin holding
     * `module_tasks` view but not `module_tasks_edit` resolves to `viewer`
     * everywhere, even on a space they own — the space role narrows what the
     * module already allows and can never widen it.
     *
     * ⚠️ A superadmin is the owner of every `module`-visible space and nothing
     * more. On a `private` or `team` space they hold the role they were granted
     * — null included, which is the usual answer. See the class docblock.
     *
     * @param int $spaceId
     * @param int $adminId
     * @return string|null One of SpaceMember::ROLE_*.
     */
    public function roleIn(int $spaceId, int $adminId): ?string
    {
        $key = $this->scope() . ':' . $spaceId . ':' . $adminId;

        if (array_key_exists($key, $this->roleCache)) {
            return $this->roleCache[$key];
        }

        if (!in_array($spaceId, $this->visibleSpaceIds($adminId), true)) {
            return $this->roleCache[$key] = null;
        }

        // ⚠️ THE SUPERADMIN ELEVATION IS SCOPED TO `module`-VISIBLE SPACES. On
        // a space the module already opens to everybody it makes them its
        // owner, so somebody can always moderate and tidy up shared work. On a
        // member-only space it does not apply: they are whatever role the
        // people who own that space chose to give them, and being invited as a
        // viewer must not quietly make them able to rename it, change its
        // membership or delete it.
        $role = $this->isSuperadmin($adminId) && $this->isModuleVisible($spaceId)
            ? SpaceMember::ROLE_OWNER
            : $this->strongestGrantedRole($spaceId, $adminId);

        // A space reached only because it is module-visible confers editing,
        // which the cap below then reduces for a view-only admin.
        $role ??= SpaceMember::ROLE_EDITOR;

        if (!$this->canEditApp($adminId)) {
            $role = SpaceMember::ROLE_VIEWER;
        }

        return $this->roleCache[$key] = $role;
    }

    /**
     * {@see roleIn()}, for several spaces at once — two queries total, not
     * two per space.
     *
     * ⚠️ THE SYNC FEED CALLS THIS ONCE PER PULL, NOT `roleIn()` IN A LOOP.
     * `roleIn()` falls through to {@see strongestGrantedRole()}, which is
     * `space_members` plus `space_teams ⋈ team_members`, each scoped to one
     * space — fine for a single check, a query pair per visible board on
     * every sync otherwise. This runs both joins once with `whereIn` and
     * fills {@see $roleCache} exactly as `roleIn()` would have, one entry per
     * space, so a later `roleIn()` for any of these spaces is a cache hit.
     *
     * ⚠️ SAME RULE, NOT A SECOND ONE — the cap for a view-only admin, the
     * module-visible superadmin elevation and the editor fallback are copied
     * from `roleIn()` line for line; only the join that finds the GRANTED
     * role is batched.
     *
     * ⚠️ A SPACE OUTSIDE `visibleSpaceIds()` IS DROPPED, not queried and
     * discarded — `roleIn()` returns null for it without touching the
     * database, and skipping it here keeps that true.
     *
     * @param int[] $spaceIds
     * @param int $adminId
     * @return array<int, string> Space id => role, visible spaces only.
     */
    public function rolesIn(array $spaceIds, int $adminId): array
    {
        $spaceIds = array_values(array_unique(array_map(
            'intval',
            array_intersect($spaceIds, $this->visibleSpaceIds($adminId))
        )));

        if ($spaceIds === []) {
            return [];
        }

        $granted = [];

        $fill = static function (iterable $rows) use (&$granted): void {
            foreach ($rows as $row) {
                $spaceId = (int) $row->space_id;
                $role = (string) $row->role;

                if (
                    !isset($granted[$spaceId])
                    || (self::ROLE_RANK[$role] ?? 0) > (self::ROLE_RANK[$granted[$spaceId]] ?? 0)
                ) {
                    $granted[$spaceId] = $role;
                }
            }
        };

        $fill(DB::table('space_members')
            ->whereIn('space_id', $spaceIds)
            ->where('user_id', $adminId)
            ->get(['space_id', 'role']));

        $fill(DB::table('space_teams as tst')
            ->join('team_members as tm', 'tm.team_id', '=', 'tst.team_id')
            ->whereIn('tst.space_id', $spaceIds)
            ->where('tm.user_id', $adminId)
            ->get(['tst.space_id as space_id', 'tst.role as role']));

        $isEditor = $this->canEditApp($adminId);
        $isSuperadmin = $this->isSuperadmin($adminId);

        $scope = $this->scope();

        $result = [];

        foreach ($spaceIds as $spaceId) {
            $key = $scope . ':' . $spaceId . ':' . $adminId;

            if (array_key_exists($key, $this->roleCache)) {
                $result[$spaceId] = $this->roleCache[$key];

                continue;
            }

            $role = $isSuperadmin && $this->isModuleVisible($spaceId)
                ? SpaceMember::ROLE_OWNER
                : ($granted[$spaceId] ?? null);

            $role ??= SpaceMember::ROLE_EDITOR;

            if (!$isEditor) {
                $role = SpaceMember::ROLE_VIEWER;
            }

            $result[$spaceId] = $this->roleCache[$key] = $role;
        }

        return $result;
    }

    /**
     * Whether the admin may read the space at all.
     *
     * @param int $spaceId
     * @param int $adminId
     * @return bool
     */
    public function canView(int $spaceId, int $adminId): bool
    {
        return $this->roleIn($spaceId, $adminId) !== null;
    }

    /**
     * Whether the admin may comment and attach files.
     *
     * @param int $spaceId
     * @param int $adminId
     * @return bool
     */
    public function canComment(int $spaceId, int $adminId): bool
    {
        return $this->atLeast($spaceId, $adminId, SpaceMember::ROLE_COMMENTER);
    }

    /**
     * Whether the admin may create, edit, move and complete tasks.
     *
     * @param int $spaceId
     * @param int $adminId
     * @return bool
     */
    public function canEdit(int $spaceId, int $adminId): bool
    {
        return $this->atLeast($spaceId, $adminId, SpaceMember::ROLE_EDITOR);
    }

    /**
     * The strongest role this admin holds on ANY board a task is on.
     *
     * ⚠️ THE TASK-LEVEL COUNTERPART OF {@see roleIn()}, and the answer every
     * write about a task asks now that a task can be on several boards at once.
     * Reading is already a union — `Task::visibleTo()` returns a task reachable
     * through any of its boards — and editing is the same union, so that a
     * card on your own board is one you can actually work on. Asana decides it
     * the same way.
     *
     * ⚠️ THE CONSEQUENCE, WRITTEN DOWN: putting a task from a private board
     * onto a shared one hands every editor there the power to rename it,
     * reschedule it, complete it and delete it. That is deliberate, and the
     * gate on it is at LINK time — {@see TaskSpaceLinkService::link()} demands
     * editor on both ends — rather than here.
     *
     * ⚠️ `is_listed` IS NOT CONSULTED, for the same reason `visibleTo()` does
     * not consult it: a sub-task kept off a board is still part of the work on
     * that board, and an editor there who can open it can edit it.
     *
     * ⚠️ NULL, NOT A WEAK ROLE, when no board is reachable — the rule
     * {@see roleIn()} sets, for the same reason: a 403 on a task in a private
     * board confirms it is there.
     *
     * @param Task $task
     * @param int $adminId
     * @return string|null One of SpaceMember::ROLE_*.
     */
    public function roleInTask(Task $task, int $adminId): ?string
    {
        $strongest = null;

        foreach ($this->taskSpaceIds((int) $task->id, (int) $task->space_id) as $spaceId) {
            $role = $this->roleIn($spaceId, $adminId);

            if ($role === null) {
                continue;
            }

            if ($strongest === null || (self::ROLE_RANK[$role] ?? 0) > (self::ROLE_RANK[$strongest] ?? 0)) {
                $strongest = $role;
            }
        }

        return $strongest;
    }

    /**
     * Whether the admin may read a task through any board it is on.
     *
     * @param Task $task
     * @param int $adminId
     * @return bool
     */
    public function canViewTask(Task $task, int $adminId): bool
    {
        return $this->roleInTask($task, $adminId) !== null;
    }

    /**
     * Whether the admin may comment on a task and attach files to it.
     *
     * @param Task $task
     * @param int $adminId
     * @return bool
     */
    public function canCommentTask(Task $task, int $adminId): bool
    {
        return $this->taskRoleAtLeast($task, $adminId, SpaceMember::ROLE_COMMENTER);
    }

    /**
     * Whether the admin may edit, move and complete a task.
     *
     * @param Task $task
     * @param int $adminId
     * @return bool
     */
    public function canEditTask(Task $task, int $adminId): bool
    {
        return $this->taskRoleAtLeast($task, $adminId, SpaceMember::ROLE_EDITOR);
    }

    /**
     * Whether the admin owns any board a task is on.
     *
     * ⚠️ MODERATION, NOT MEMBERSHIP. It answers "may they remove somebody
     * else's comment, or somebody else's logged time" — a board owner moderates
     * the work on their own board whichever board the task calls home. Changing
     * a board's own membership is still {@see canManageSpace()}, on that board
     * alone, and is not this question.
     *
     * @param Task $task
     * @param int $adminId
     * @return bool
     */
    public function canManageTask(Task $task, int $adminId): bool
    {
        return $this->taskRoleAtLeast($task, $adminId, SpaceMember::ROLE_OWNER);
    }

    /**
     * Every board a task is on, home included.
     *
     * ⚠️ THE HOME IS ALWAYS IN THE LIST, membership row or not. After the
     * backfill the two agree, and the belt is here for the same reason the
     * scope keeps its `space_id` clause: a task whose membership row went
     * missing must not become one nobody can edit.
     *
     * ⚠️ NOT CACHED. Every other lookup in this class is keyed by a pair of
     * ids that cannot change mid-request; a task's boards can — linking one is
     * a write this same request may have just made — and a stale answer here
     * is a permission decided against a board the task has left.
     *
     * @param int $taskId
     * @param int $homeSpaceId
     * @return array<int, int>
     */
    public function taskSpaceIds(int $taskId, int $homeSpaceId): array
    {
        if ($this->taskSpaceCache !== null && array_key_exists($taskId, $this->taskSpaceCache)) {
            $ids = $this->taskSpaceCache[$taskId];
        } else {
            $ids = DB::table('space_links')
                ->where('task_id', $taskId)
                ->pluck('space_id')
                ->map('intval')
                ->all();
        }

        $ids[] = $homeSpaceId;

        return array_values(array_unique($ids));
    }

    /**
     * Answer {@see taskSpaceIds()} for a whole list of tasks out of one query,
     * for the duration of one read and no longer.
     *
     * ⚠️ SCOPED RATHER THAN CACHED, and the difference is the whole point. The
     * comment above says taskSpaceIds() is deliberately uncached because a
     * task's boards can change mid-request — and TaskSpaceLinkService does NOT
     * call flush() when it links one, so a cache keyed here would not be
     * cleared by the write that invalidated it. A closure cannot outlive the
     * read it was opened for: the map is dropped in a `finally`, so no later
     * write in the same request can be decided against it.
     *
     * Use it for a LOOP OVER MANY TASKS asking a permission question, which
     * otherwise costs one uncached SELECT per task — the merge picker filters
     * up to 120 candidates on every debounced keystroke. Do not wrap a write.
     *
     * @param array<int, int> $taskIds
     * @param callable $work
     * @return mixed Whatever $work returns.
     */
    public function withTaskSpacesPrimed(array $taskIds, callable $work): mixed
    {
        $ids = array_values(array_unique(array_map('intval', $taskIds)));

        if ($ids === []) {
            return $work();
        }

        // ⚠️ EVERY ASKED-FOR ID GETS A KEY, including the ones with no rows.
        // Without that, a task carrying no link row would miss the map and fall
        // through to its own query — which is correct but costs exactly the
        // round trip this exists to save, on precisely the tasks that are
        // cheapest to answer.
        $primed = array_fill_keys($ids, []);

        foreach (
            DB::table('space_links')
                ->whereIn('task_id', $ids)
                ->get(['task_id', 'space_id']) as $row
        ) {
            $primed[(int) $row->task_id][] = (int) $row->space_id;
        }

        $this->taskSpaceCache = $primed;

        try {
            return $work();
        } finally {
            $this->taskSpaceCache = null;
        }
    }

    /**
     * Which of these tasks this admin may change, as a lookup by id, in one
     * read of the board links rather than one per task.
     *
     * ⚠️ THE LOOP EXISTED THREE TIMES AND PRIMED ONCE. `canEditTask()` reaches
     * `taskSpaceIds()`, which is deliberately uncached (see its own note), so a
     * bare loop is one uncached SELECT per task — and of the three callers
     * asking this question, only the merge picker had wrapped itself in
     * {@see withTaskSpacesPrimed()}. Putting the loop here means the priming is
     * written once and cannot be the thing a fourth caller forgets.
     *
     * ⚠️ AND IT IS STILL SCOPED, NOT CACHED. The prime is dropped in the
     * `finally` inside `withTaskSpacesPrimed()` before this returns, so no later
     * write in the same request is decided against it — the whole reason that
     * method is a closure and not a flag.
     *
     * ⚠️ THE TASK AND NOT THE BOARD, which is why it takes models. A reader may
     * only view a task's home board and still edit it through another board it
     * is on ({@see roleInTask()} takes the strongest role across all of them),
     * so answering from `space_id` alone would hide rows the endpoints allow.
     *
     * @param iterable<int, Task> $tasks Any number of already-scoped tasks; the
     *        caller has decided what this admin may SEE, and this decides what
     *        they may change.
     * @return array<int, bool> Keyed by task id. Missing ids are not in the
     *         input; a `false` value is a task they may see and not edit.
     */
    public function editableAmong(iterable $tasks, int $adminId): array
    {
        $weighed = [];

        foreach ($tasks as $task) {
            $weighed[(int) $task->id] = $task;
        }

        if ($weighed === []) {
            return [];
        }

        return $this->withTaskSpacesPrimed(
            array_keys($weighed),
            function () use ($weighed, $adminId): array {
                $editable = [];

                foreach ($weighed as $id => $task) {
                    $editable[$id] = $this->canEditTask($task, $adminId);
                }

                return $editable;
            }
        );
    }

    /**
     * The same batch, at COMMENTER level rather than editor.
     *
     * ⚠️ TIME IS A COMMENTER'S, NOT AN EDITOR'S, and the distinction is not
     * pedantry — it is what `TaskTimeService::log()` and `startRun()` both
     * actually demand (view, then comment). A screen gating a timer control on
     * editability hides a ▶ from somebody the service would have let press it,
     * which is the same defect as offering one it would refuse, pointing the
     * other way.
     *
     * @param iterable<Task> $tasks
     * @param int $adminId
     * @return array<int, bool> Keyed by task id.
     */
    public function commentableAmong(iterable $tasks, int $adminId): array
    {
        $weighed = [];

        foreach ($tasks as $task) {
            $weighed[(int) $task->id] = $task;
        }

        if ($weighed === []) {
            return [];
        }

        return $this->withTaskSpacesPrimed(
            array_keys($weighed),
            function () use ($weighed, $adminId): array {
                $commentable = [];

                foreach ($weighed as $id => $task) {
                    $commentable[$id] = $this->canCommentTask($task, $adminId);
                }

                return $commentable;
            }
        );
    }

    /**
     * @param Task $task
     * @param int $adminId
     * @param string $minimum
     * @return bool
     */
    private function taskRoleAtLeast(Task $task, int $adminId, string $minimum): bool
    {
        $role = $this->roleInTask($task, $adminId);

        if ($role === null) {
            return false;
        }

        return (self::ROLE_RANK[$role] ?? 0) >= (self::ROLE_RANK[$minimum] ?? PHP_INT_MAX);
    }

    /**
     * Whether the admin may change membership, rename, archive or delete.
     *
     * @param int $spaceId
     * @param int $adminId
     * @return bool
     */
    public function canManageSpace(int $spaceId, int $adminId): bool
    {
        return $this->atLeast($spaceId, $adminId, SpaceMember::ROLE_OWNER);
    }

    /**
     * Active admins who may view the Tasks module.
     *
     * @return int[] Ascending.
     */
    public function appViewerIds(): array
    {
        return $this->adminIdsWithGrant('_view');
    }

    /**
     * Active admins who may edit in the Tasks module.
     *
     * @return int[] Ascending.
     */
    public function appEditorIds(): array
    {
        return $this->adminIdsWithGrant('_edit');
    }

    /**
     * Active admins who can read this space — the only people assignable to a
     * task in it.
     *
     * ⚠️ The assignee picker MUST be built from this. Assignment does not grant
     * access, so offering somebody who cannot see the space means offering a
     * choice the server will refuse — the user reads a 422 as a bug rather than
     * as a permission. Adding them to the space stays a separate, deliberate
     * act.
     *
     * @param int $spaceId
     * @return int[] User ids, ascending.
     */
    public function adminsWhoCanView(int $spaceId): array
    {
        $allowed = array_values(array_filter(
            $this->appViewerIds(),
            fn (int $adminId): bool => $this->canView($spaceId, $adminId)
        ));

        sort($allowed);

        return $allowed;
    }

    /**
     * The boards this person can see, narrowed to one workspace.
     *
     * ⚠️ `visibleSpaceIds()` ALONE SPANS EVERY WORKSPACE THE ACTOR BELONGS TO,
     * and that is correct for it: the SELECT policy is set to the UNION of
     * their memberships, because a person has ONE list of tasks across every
     * workspace. Anything answering a question ABOUT one workspace has to
     * intersect, and that intersection was written out twice — in
     * {@see \App\Services\Api\TaskSyncFeed} as "Rule 1" of its docblock, and
     * copied into {@see \App\Services\Api\WorkspacePeople} under a comment
     * pointing at that prose rather than at any code.
     *
     * ⚠️ WHICH IS DOCUMENTATION USED AS AN ENFORCEMENT MECHANISM, and this
     * codebase's own founding argument is that a rule spelled out per caller is
     * a rule the next caller misses. The failure is silent and does not error:
     * a colleague from another company in this workspace's assignee list, or
     * two workspaces' boards merged into one store on a phone.
     *
     * @param int $actorId
     * @param int $tenantId
     * @return array<int, int>
     */
    public function visibleSpaceIdsIn(int $actorId, int $tenantId): array
    {
        $inTenant = Space::query()
            ->where('tenant_id', $tenantId)
            ->pluck('id')
            ->map(static fn ($id): int => (int) $id)
            ->all();

        return array_values(array_intersect($this->visibleSpaceIds($actorId), $inTenant));
    }

    /**
     * Everybody who can view at least one of these spaces, asked once.
     *
     * ⚠️ ONE QUESTION PER PERSON, NOT ONE PER (PERSON, BOARD) PAIR.
     * {@see self::adminsWhoCanView()} answers for a single board, and a caller
     * that wants a whole workspace's roster had to call it in a loop: on a
     * workspace with thirty boards and forty seats that is twelve hundred
     * pairs, each one a `roleIn()` that misses the cache and reads
     * `space_members` and `space_teams ⋈ team_members`. `/api/v1/people` is
     * called beside every sync from every paired device, so it was roughly
     * 2,500 queries a poll.
     *
     * ⚠️ AND IT IS THE SAME RULE, NOT A SECOND ONE — which is the only reason
     * this is allowed to exist. {@see self::canView()} is `roleIn() !== null`,
     * and `roleIn()` returns null exactly when the space is absent from that
     * admin's `visibleSpaceIds()`; past that check it always resolves to a
     * role, falling back to editor and then capping at viewer. So "can view"
     * and "is in visibleSpaceIds" are the same predicate, and this asks the
     * cheaper half of it — memoised per admin, once, rather than per pair.
     *
     * @param array<int, int> $spaceIds
     * @return array<int, int> Admin ids, ascending.
     */
    public function adminsWhoCanViewAny(array $spaceIds): array
    {
        if ($spaceIds === []) {
            return [];
        }

        $allowed = array_values(array_filter(
            $this->appViewerIds(),
            fn (int $adminId): bool => array_intersect($this->visibleSpaceIds($adminId), $spaceIds) !== []
        ));

        sort($allowed);

        return $allowed;
    }

    /**
     * Whether the admin may view the module at all.
     *
     * @param int $adminId
     * @return bool
     */
    public function canViewApp(int $adminId): bool
    {
        return in_array($adminId, $this->appViewerIds(), true);
    }

    /**
     * Whether the admin holds the module's edit permission.
     *
     * @param int $adminId
     * @return bool
     */
    public function canEditApp(int $adminId): bool
    {
        return in_array($adminId, $this->appEditorIds(), true);
    }

    /**
     * Drop every memoised answer.
     *
     * Required between units of work in a long-lived process, and between
     * arrangements in a test.
     *
     * @return void
     */
    public function flush(): void
    {
        $this->spaceIdCache = [];
        $this->grantCache = [];
        $this->roleCache = [];
        $this->superadminCache = [];
        $this->moduleVisibleCache = [];

        // ⚠️ AND THE LAYER BELOW. The rosters and the superadmin answer are
        // resolved through HostDirectory now, which memoises them too — a flush
        // stopping at these properties would refill them from a stale cache on
        // the very next call.
        $this->directory()->flush();
    }

    /**
     * What every memoised answer about a person and a space depends on beyond
     * the two ids: the active workspace and the lens.
     *
     * ⚠️ `TenantContext::actIn()` MOVES THE ACTIVE WORKSPACE PER ROW, inside
     * one request — a bulk apply does it once per task — and the module grant
     * ({@see adminIdsWithGrant()}) is that workspace's roster. A memo keyed
     * by the ids alone answered the second workspace with the first one's
     * list: somebody in workspace A only read as a viewer of B's
     * module-visible board, and a bulk assign across the two handed them B's
     * task. Free to ask — `active()` is this process's own last write.
     *
     * @return string
     */
    private function scope(): string
    {
        return TenantContext::active() . ':' . (Lens::current() ?? '*');
    }

    /**
     * The host's answer to who its people are.
     *
     * Resolved from the container rather than injected: this service is built
     * by hand in a great many fixtures, and a constructor argument would break
     * every one of them to say something none of them is about.
     *
     * @return HostDirectory
     */
    private function directory(): HostDirectory
    {
        return app(HostDirectory::class);
    }

    /**
     * Whether the admin's role on a space meets a minimum.
     *
     * @param int $spaceId
     * @param int $adminId
     * @param string $minimum One of SpaceMember::ROLE_*.
     * @return bool
     */
    private function atLeast(int $spaceId, int $adminId, string $minimum): bool
    {
        $role = $this->roleIn($spaceId, $adminId);

        if ($role === null) {
            return false;
        }

        return (self::ROLE_RANK[$role] ?? 0) >= (self::ROLE_RANK[$minimum] ?? PHP_INT_MAX);
    }

    /**
     * The strongest role granted by membership, directly or through a team.
     *
     * @param int $spaceId
     * @param int $adminId
     * @return string|null
     */
    private function strongestGrantedRole(int $spaceId, int $adminId): ?string
    {
        $roles = DB::table('space_members')
            ->where('space_id', $spaceId)
            ->where('user_id', $adminId)
            ->pluck('role')
            ->all();

        $viaTeams = DB::table('space_teams as tst')
            ->join('team_members as tm', 'tm.team_id', '=', 'tst.team_id')
            ->where('tst.space_id', $spaceId)
            ->where('tm.user_id', $adminId)
            ->pluck('tst.role')
            ->all();

        $best = null;

        foreach (array_merge($roles, $viaTeams) as $role) {
            $role = (string) $role;

            if ($best === null || (self::ROLE_RANK[$role] ?? 0) > (self::ROLE_RANK[$best] ?? 0)) {
                $best = $role;
            }
        }

        return $best;
    }

    /**
     * Spaces readable by anyone holding the module.
     *
     * @return int[]
     */
    private function moduleVisibleSpaceIds(): array
    {
        // Keyed like every other memo here. `actIn()` alone does not change
        // what this reads — the SELECT policy is the membership list — but a
        // per-workspace sweep re-applies the context, and moves the active
        // workspace with it.
        $tenant = TenantContext::active();

        if (isset($this->moduleVisibleCache[$tenant])) {
            return $this->moduleVisibleCache[$tenant];
        }

        return $this->moduleVisibleCache[$tenant] = DB::table('spaces')
            ->whereNull('deleted_at')
            ->where('visibility', Space::VISIBILITY_MODULE)
            ->pluck('id')
            ->map(fn ($id) => (int) $id)
            ->all();
    }

    /**
     * Whether the space is one the module opens to everybody holding it.
     *
     * ⚠️ Not an access check on its own — it is the question
     * {@see roleIn()} asks before elevating a superadmin, and the answer for a
     * soft-deleted space is no, because the list it reads excludes them.
     *
     * @param int $spaceId
     * @return bool
     */
    private function isModuleVisible(int $spaceId): bool
    {
        return in_array($spaceId, $this->moduleVisibleSpaceIds(), true);
    }

    /**
     * Spaces the admin is named on directly.
     *
     * @param int $adminId
     * @return int[]
     */
    private function directMemberSpaceIds(int $adminId): array
    {
        return DB::table('space_members as m')
            ->join('spaces as s', 's.id', '=', 'm.space_id')
            ->whereNull('s.deleted_at')
            ->where('m.user_id', $adminId)
            ->pluck('m.space_id')
            ->map(fn ($id) => (int) $id)
            ->all();
    }

    /**
     * Spaces the admin reaches through a team grant.
     *
     * @param int $adminId
     * @return int[]
     */
    private function teamMemberSpaceIds(int $adminId): array
    {
        return DB::table('space_teams as tst')
            ->join('team_members as tm', 'tm.team_id', '=', 'tst.team_id')
            ->join('spaces as s', 's.id', '=', 'tst.space_id')
            ->whereNull('s.deleted_at')
            ->where('tm.user_id', $adminId)
            ->pluck('tst.space_id')
            ->map(fn ($id) => (int) $id)
            ->all();
    }

    /**
     * Whether the admin is an active superadmin.
     *
     * Inactive accounts are nobody, matching the module gate.
     *
     * @param int $adminId
     * @return bool
     */
    private function isSuperadmin(int $adminId): bool
    {
        if (isset($this->superadminCache[$adminId])) {
            return $this->superadminCache[$adminId];
        }

        return $this->superadminCache[$adminId] = $this->directory()->isSuperuser($adminId);
    }

    /**
     * Active admins holding the module grant with the given suffix.
     *
     * Mirrors {@see ActivityNotificationRecipients::forModule()} point for
     * point, because the same rule has to answer for `_edit` as well as
     * `_view`, and that class only answers the view question:
     *
     *  - superadmins short-circuit BEFORE the module-enabled check;
     *  - the bare `module_tasks` grant counts as well as the suffixed one;
     *  - deactivated accounts are nobody.
     *
     * `TaskAccessMatrixTest` asserts this agrees with that class on the view
     * question, so the mirror is enforced rather than merely intended.
     *
     * @param string $suffix '_view' or '_edit'.
     * @return int[] Ascending.
     */
    private function adminIdsWithGrant(string $suffix): array
    {
        // ⚠️ KEYED BY THE ACTIVE WORKSPACE, NOT BY THE SUFFIX ALONE. The
        // directory answers for the workspace the connection is acting in,
        // and `TenantContext::actIn()` moves that per row — so a teams write
        // that resolved its row after this was first asked would have been
        // checked against the roster of the workspace the SESSION was in,
        // and refused an editor of the one the team belongs to.
        $tenant = TenantContext::active();

        if (isset($this->grantCache[$tenant][$suffix])) {
            return $this->grantCache[$tenant][$suffix];
        }

        // ⚠️ THE RULES MOVED, NOT THE MEANING. Every clause this method used to
        // spell out — superadmins short-circuiting BEFORE the module-enabled
        // check, the bare `module_tasks` grant counting as well as the suffixed
        // one, deactivated accounts being nobody — is HostDirectory's now, and
        // a standalone host answers the same two questions its own way.
        // `TaskAccessMatrixTest` still holds this against
        // `ActivityNotificationRecipients::forModule()`, so the mirror is
        // enforced across the seam rather than merely intended.
        //
        // The local cache stays: this is asked once per board render, and the
        // property is what makes the second ask free. `flush()` drops both.
        return $this->grantCache[$tenant][$suffix] = $suffix === '_edit'
            ? $this->directory()->editorIds()
            : $this->directory()->viewerIds();
    }
}
