<?php

namespace App\Services;

use App\Contracts\HostDirectory;
use App\Support\Tenancy\Membership;
use App\Support\Tenancy\Workspaces;
use App\Support\Tenancy\TenantContext;
use App\Models\Task;
use App\Models\Label;
use App\Models\Section;
use App\Models\Space;
use Illuminate\Http\UploadedFile;
use App\Models\SpaceMember;
use App\Models\Team;
use App\Models\Note;
use App\Services\Collab\CollabDocs;
use App\Services\Ordering\Rank;
use App\Services\Ordering\TextFold;
use Illuminate\Database\QueryException;
use Illuminate\Support\Facades\DB;

/**
 * Spaces: creating them, deciding who is in them, and the sections and labels
 * that organise what is inside.
 *
 * Every write here is gated by `TaskAccessService`. Nothing in this class
 * decides access for itself.
 *
 * ⚠️ Every membership change invalidates the access cache, so each one calls
 * `flush()`. Skipping that does not merely serve a stale list — a caller that
 * removes somebody and then re-reads in the same request would be told they
 * still have access.
 *
 * @package App\Services
 */
class TaskSpaceService
{
    /**
     * The largest number of cards a column may be told it is meant to hold.
     *
     * ⚠️ NOT AN OPINION ABOUT WHAT A SENSIBLE LIMIT IS. What a good limit is
     * belongs to whoever works that board; this is a bound on what the column
     * head can draw, and on what a console or a stale form can store. Fifty is
     * comfortably past any column a person would run and comfortably short of
     * a number that breaks the heading.
     */
    public const MAX_WIP_LIMIT = 50;

    /**
     * The longest a section's description may be.
     *
     * ⚠️ THE SAME 1000 A SPACE'S DESCRIPTION TAKES, and for the same reason a
     * name is 120: a heading is short because it is a heading, and this exists
     * because a heading is not enough room. It is a bound on what three views
     * can draw and what a console or a stale form can store, not an opinion
     * about how much a team should write down.
     */
    public const MAX_SECTION_DESCRIPTION = 1000;

    /**
     * @param TaskAccessService $access
     * @param TaskNotifier $notifier
     */
    public function __construct(
        private readonly TaskAccessService $access,
        private readonly TaskNotifier $notifier
    ) {
    }

    /**
     * Create a space, with its creator as owner.
     *
     * The owner row is not decoration: a private space with no members is
     * reachable by NOBODY — not even a superadmin — so creating one without it
     * would lock the author out of their own space for good.
     *
     * @param array<string, mixed> $attributes name, description, colour, icon,
     *                                         icon_emoji, visibility.
     * @param int $actorId
     * @return Space
     * @throws TaskAccessDenied When the actor cannot edit in the module.
     * @throws TaskRuleViolation When `icon_emoji` is not one emoji.
     */
    public function create(array $attributes, int $actorId): Space
    {
        if (!$this->access->canEditApp($actorId)) {
            throw new TaskAccessDenied('Creating a space needs edit access to the Tasks module.', 0, $actorId, false);
        }

        $space = new Space(array_intersect_key(
            $attributes,
            array_flip(['name', 'description', 'color', 'icon', 'visibility'])
        ));

        // ⚠️ THE EMOJI IS NOT IN THE LIST ABOVE, AND CANNOT BE. `update()`
        // treats the face as a choice of one — picking an emoji uncovers
        // whatever was under it — so both methods normalise the column rather
        // than filling it, and both re-check the grapheme here rather than
        // trusting SpaceRequest: this method is the rule, the form is the
        // message on the screen, and the API and the seeders are neither.
        //
        // A create has nothing to uncover: there is no picture yet and no
        // glyph but the one in the same payload, and SpaceGlyph draws the
        // emoji over the glyph, which is what the dialog's tabs already say.
        $emoji = SpaceEmoji::normalise($attributes['icon_emoji'] ?? null);

        if ($emoji !== null && !SpaceEmoji::isOne($emoji)) {
            throw TaskRuleViolation::notASingleEmoji();
        }

        $space->icon_emoji = $emoji;

        $space->visibility = $attributes['visibility'] ?? Space::VISIBILITY_PRIVATE;
        $space->owner_user_id = $actorId;
        $space->created_by = $actorId;
        $space->updated_by = $actorId;
        $space->created_at = now();
        $space->updated_at = now();
        $space->save();

        // ⚠️ NO `client_token` HERE, DELIBERATELY — this insert cannot carry
        // one usefully. `task_spaces` itself has no `client_token` column in
        // this phase (Phase 2c scopes `task_sections`, `task_labels` and
        // `task_space_members` only, per
        // dev-docs/proposals/2026-08-31-tasks-full-offline-plan.md), and
        // `create()` above enforces no uniqueness on the space's own row — so
        // a retried "new space" request still makes a SECOND `Space`
        // today, token or no token. Tokening only this satellite insert
        // would not fix that; it would make it WORSE: a retry would create a
        // second space (id Y) and then try to write a `task_space_members`
        // row carrying the SAME token as the first attempt's row (space X) —
        // and `uniq_task_space_members_client_token` is a single-column
        // index, not `(space_id, client_token)`, so that insert collides.
        // The catch path would then look for a member row of THIS token in
        // space Y, find none (the existing one is in space X), and rethrow —
        // turning today's silent duplicate space into a hard 500 on retry.
        // Tokening this correctly needs `task_spaces` to dedupe the space
        // itself first, which is out of this phase's scope.
        DB::table('space_members')->insert([
            'space_id' => $space->id,
            'user_id' => $actorId,
            'role' => SpaceMember::ROLE_OWNER,
            'created_by' => $actorId,
            'created_at' => now(),
        ]);

        $this->access->flush();

        // ⚠️ THE BOARD'S OWN TIMELINE STARTS HERE, and the owner's member row
        // above is deliberately NOT recorded beside it: giving yourself the keys
        // to a board you have just made is not the fact "who could read this"
        // is asking about. Every LATER grant is recorded — see addMember().
        $this->events()->spaceCreated((int) $space->id, $actorId, (string) $space->name);

        return $space;
    }

    /**
     * Clone a board's vocabulary into a new private board in the same workspace.
     *
     * Never copies tasks, notes, files or activity. Membership is optional.
     *
     * @param Space $source
     * @param array{
     *     name?: string,
     *     parts?: list<string>,
     *     copy_access?: bool
     * } $options
     * @param int $actorId
     * @return array{space: Space, skipped: array{teams: int[], members: int[]}}
     * @throws TaskAccessDenied
     * @throws TaskRuleViolation
     */
    public function duplicate(Space $source, array $options, int $actorId): array
    {
        $this->assertCanManage($source, $actorId);
        $this->assertMaySeedStructure($source);

        $name = trim((string) ($options['name'] ?? ''));

        if ($name === '') {
            $name = __('app.copy_of', ['title' => (string) $source->name]);
        }

        $parts = is_array($options['parts'] ?? null) ? $options['parts'] : [];
        $copyAccess = (bool) ($options['copy_access'] ?? false);

        return DB::transaction(function () use ($source, $name, $parts, $copyAccess, $actorId): array {
            TenantContext::actIn($this->tenantOf($source));

            $space = $this->create([
                'name' => $name,
                'color' => $source->color,
                'icon' => $source->icon,
                'icon_emoji' => $source->icon_emoji,
                'visibility' => Space::VISIBILITY_PRIVATE,
            ], $actorId);

            $copier = app(SpaceStructureCopier::class);
            $copier->apply($space, $copier->capture($source, $parts), $actorId);

            $skipped = ['teams' => [], 'members' => []];

            if ($copyAccess) {
                $skipped = $this->copyAccessFrom($source, $space, $actorId);
            }

            $this->events()->spaceDuplicated(
                (int) $space->id,
                $actorId,
                (string) $space->name,
                (int) $source->id,
                (string) $source->name
            );

            return ['space' => $space, 'skipped' => $skipped];
        });
    }

    /**
     * Copy members and team grants from one board to another.
     *
     * Actor stays the sole owner; other owners land as editors. Refusals are
     * collected the way {@see \App\Http\Controllers\SpaceController}'s
     * shareOnCreate does.
     *
     * @param Space $source
     * @param Space $target
     * @param int $actorId
     * @return array{teams: int[], members: int[]}
     */
    private function copyAccessFrom(Space $source, Space $target, int $actorId): array
    {
        $skipped = ['teams' => [], 'members' => []];

        foreach (DB::table('space_members')->where('space_id', $source->id)->get() as $row) {
            if ((int) $row->user_id === $actorId) {
                continue;
            }

            $role = (string) $row->role;

            if ($role === SpaceMember::ROLE_OWNER) {
                $role = SpaceMember::ROLE_EDITOR;
            }

            try {
                $this->addMember($target, (int) $row->user_id, $role, $actorId);
            } catch (TaskAccessDenied | TaskRuleViolation) {
                $skipped['members'][] = (int) $row->user_id;
            }
        }

        foreach (DB::table('space_teams')->where('space_id', $source->id)->get() as $row) {
            try {
                $this->grantTeam($target, (int) $row->team_id, (string) $row->role, $actorId);
            } catch (TaskAccessDenied | TaskRuleViolation) {
                $skipped['teams'][] = (int) $row->team_id;
            }
        }

        return $skipped;
    }

    /**
     * Personal and demo boards refuse duplicate / save-as-template.
     *
     * @param Space $space
     * @return void
     * @throws TaskRuleViolation
     */
    private function assertMaySeedStructure(Space $space): void
    {
        if ($space->isPersonal()) {
            throw TaskRuleViolation::personalSpaceCannotSeedStructure();
        }

        if ($space->isDemo()) {
            throw TaskRuleViolation::demoSpaceCannotSeedStructure();
        }
    }

    /**
     * Turn a task into a space of its own.
     *
     * The Asana act people ask for by name when a task turns out to be a
     * project: its sub-tasks are the work, its description is the brief, and
     * "one card with eleven sub-tasks" has stopped being a useful shape.
     *
     * ⚠️ THE SHAPE IS {@see TaskNoteService::fromTask()}'s, deliberately. That
     * is this product's established answer to "this work moved out of here":
     * make the new thing, record an event on the task's own timeline naming it,
     * and send the task to the bin. A reader who restores it later finds the row
     * that says where the work went.
     *
     * ⚠️ THE SUB-TASKS ARE MOVED, NOT COPIED, so each one keeps its comments,
     * its files, its hours and its own children. That is the whole difference
     * between this and the note conversion, which keeps a title and a body and
     * bins everything else — and it is why the confirmation for this one can
     * promise that the work survives.
     *
     * ⚠️ AND THEIR ASSIGNEES ARE MADE MEMBERS. A new space is private to the
     * person who made it, and `moveToSpace()` refuses to hand somebody a task in
     * a space they cannot see — rightly, since assignment does not grant access
     * anywhere in this product. So a conversion of real work would be refused on
     * its first assigned sub-task. Granting the role here is the deliberate act
     * that stands in for that refusal, it is stated in the confirmation before
     * anybody agrees to it, and it is visible afterwards in the space's own
     * member list. Editor, not viewer: they are doing the work.
     *
     * ⚠️ THE PARENT'S OWN BELONGINGS GO TO THE BIN WITH IT — its comments, its
     * files, its labels, its hours. A space has nowhere to put a comment thread,
     * and inventing somewhere would be inventing a second kind of note.
     *
     * @param Task $task
     * @param int $actorId
     * @return Space
     * @throws TaskAccessDenied
     * @throws TaskRuleViolation
     * @throws AssigneeHasNoAccess When a sub-task is held by somebody the new
     *                             space cannot be shown to — a deactivated
     *                             account, or one whose Tasks grant has been
     *                             taken away. Being made a member above does
     *                             NOT settle it: visibleSpaceIds() returns
     *                             nothing at all for an admin who fails
     *                             canViewApp(), whatever the membership row
     *                             says. Callers must handle it; every other
     *                             endpoint that can reach moveToSpace() does.
     */
    public function fromTask(Task $task, int $actorId): Space
    {
        $tasks = app(TaskService::class);

        // ⚠️ ASKED BEFORE ANYTHING IS MADE. create() checks the module right and
        // delete() checks the task's, but a space created and then abandoned
        // because the delete was refused is a space nobody asked for that
        // nobody will find.
        if (!$this->access->canEditTask($task, $actorId)) {
            throw TaskAccessDenied::needsRole(
                (int) $task->space_id,
                $actorId,
                SpaceMember::ROLE_EDITOR
            );
        }

        // D-A: the task is binned below, inside a transaction where delete() cannot flush.
        app(CollabDocs::class)->flush($task, end: true);

        // ⚠️ READ BEFORE THE MOVE, because after it the children are no longer
        // this task's and the subtree is empty.
        //
        // access-checked: the actor's edit right on this task was asserted
        // above, and a sub-task always lives in its parent's space — the
        // product refuses to parent across one — so a child of a task this
        // reader may edit is a task this reader may edit.
        $children = Task::where('parent_task_id', (int) $task->id)
            ->inSiblingOrder()
            ->get();

        $helpers = $this->helpersUnder($task, $actorId);

        // ⚠️ ONE TRANSACTION, and `3` retries like every other multi-table write
        // in this product. Every step below can be refused — moveToSpace() alone
        // checks the assignee, the depth and the links on each child — and the
        // refusals arrive in the MIDDLE, when the space has been created,
        // membership granted and some of the children already carried across.
        // Unwrapped, that left a space in the rail with the task's name on it,
        // people notified they had been added to it, a parent still alive
        // holding whichever children had not been reached, and a second press
        // making a second space of the same name, since create() enforces no
        // uniqueness. Half a conversion has no owner: the reader cannot finish
        // it and cannot undo it.
        try {
            $space = DB::transaction(function () use ($task, $children, $helpers, $actorId, $tasks): Space {
                $space = $this->create([
                    'name' => $this->cleanSpaceName((string) $task->title),
                    // The brief, as it was written. A space's description is
                    // Markdown too, so nothing has to be converted.
                    'description' => (string) ($task->description ?? ''),
                ], $actorId);

                foreach ($helpers as $adminId) {
                    $this->addMember($space, $adminId, SpaceMember::ROLE_EDITOR, $actorId);
                }

                $this->access->flush();

                foreach ($children as $child) {
                    // ⚠️ PROMOTED FIRST, THEN MOVED, and both through the service
                    // that owns the rule. moveToSpace() refuses a sub-task
                    // outright — a sub-task lives in its parent's space — so the
                    // promotion is what makes the move legal, and doing it in one
                    // raw UPDATE would skip the cycle, depth and assignee checks
                    // both calls make.
                    // ⚠️ NO refresh() BETWEEN THEM. reparent() mutates and saves
                    // THIS instance through Eloquent rather than writing round
                    // it with the query builder, so `parent_task_id` is already
                    // null on the object moveToSpace() is about to read — and
                    // that pointer is the only thing it reads which reparent()
                    // touched. The re-read was one SELECT per child for a fact
                    // already in hand.
                    // ⚠️ AND AT THE END, SAID OUT LOUD. A promotion that names
                    // no place is refused now — see TaskService::place() and
                    // ReparentRequest — so this call, which named none, made
                    // "turn this task into a board" throw for every task that
                    // had a sub-task.
                    $tasks->reparent($child, null, $actorId, anchor: TaskService::AT_END);
                    $tasks->moveToSpace($child, (int) $space->id, $actorId);
                }

                // ⚠️ BEFORE THE DELETE, like the note conversion's. The row is
                // read when somebody restores the task from the bin and wonders
                // where the work went, so it has to be on the timeline the
                // restore brings back.
                app(TaskEventRecorder::class)
                    ->convertedToSpace($task, $actorId, (int) $space->id, (string) $space->name);

                // ⚠️ WITHOUT A `deleted` ROW, for the note conversion's
                // reason: the row above already says where the work went.
                $tasks->delete($task, $actorId, false, false);

                return $space;
            }, 3);
        } finally {
            // ⚠️ ON THE WAY OUT EITHER WAY. The flush inside the closure ran
            // before the rows it described were rolled back, so on a refusal the
            // cache would answer for memberships that no longer exist — and the
            // request does not end here, it goes on to render the refusal.
            $this->access->flush();
        }

        return $space;
    }

    /**
     * Everybody with work under this task who is not already the actor.
     *
     * ⚠️ THE WHOLE SUBTREE, not the direct children. A grandchild travels into
     * the new space with its parent and would otherwise arrive assigned to
     * somebody who cannot open it — which is the exact refusal
     * {@see TaskService::moveToSpace()} makes, one level further down where
     * nothing would have caught it.
     *
     * @param Task $task
     * @param int $actorId
     * @return int[]
     */
    private function helpersUnder(Task $task, int $actorId): array
    {
        $ids = app(TaskTree::class)->descendantIds((int) $task->id);

        if ($ids === []) {
            return [];
        }

        // access-checked: the ids are this task's own descendants, and the
        // actor's edit right on it was asserted one call up.
        return DB::table('tasks')
            ->whereIn('id', $ids)
            ->whereNull('deleted_at')
            ->whereNotNull('assigned_to')
            ->where('assigned_to', '!=', $actorId)
            ->distinct()
            ->pluck('assigned_to')
            ->map('intval')
            ->all();
    }

    /**
     * A task title, cut to what the column holds.
     *
     * ⚠️ `task_spaces.name` IS 160 AND `tasks.title` IS 255, so a long title
     * would be a SQL error at the end of a conversion that has already moved
     * every sub-task — the one moment in this method where a failure cannot be
     * rolled back into anything sensible.
     *
     * @param string $title
     * @return string
     */
    private function cleanSpaceName(string $title): string
    {
        $name = trim($title);

        if ($name === '') {
            return __('app.space_untitled');
        }

        return mb_substr($name, 0, 160);
    }

    /**
     * The id of the admin's own space, if they have one yet.
     *
     * ⚠️ IT NEVER MAKES ONE, and that is its whole reason for existing beside
     * {@see personalFor()}. The product's front page needs this id to find the
     * reader's saved views, and `/tasks` is a GET — AGENTS.md forbids a GET
     * that writes, and the two routes that take that exemption argue it one at
     * a time and say a third should not be added. A reader with no personal
     * space yet has no saved views either, so 0 is not a degraded answer, it is
     * the right one.
     *
     * ⚠️ NOR DOES IT RESTORE OR UNARCHIVE, unlike findPersonal(). Both are
     * writes, and a page that merely wants to know an id must not perform them.
     * A trashed personal space answers 0 here, which costs its owner the saved
     * views on their quick-link bar until they next open My tasks — where
     * personalFor() brings it back.
     *
     * @param int $adminId
     * @return int The space id, or 0 when there is not one.
     */
    /**
     * Every personal board this person has, one per workspace they are in.
     *
     * ⚠️ THIS IS WHAT MAKES MY TASKS ONE LIST. A personal board is per
     * workspace, so "everything on my own boards" is a question across all
     * of them; reads span every membership, and this is the set the page
     * walks. Ordered by id so the arrangement is stable between two loads.
     *
     * @return array<int, int>
     */
    public function personalSpaceIds(int $adminId): array
    {
        // access-checked: keyed to the admin asking, and a personal space is
        // theirs by definition.
        return Space::query()
            ->where('personal_user_id', $adminId)
            ->orderBy('id')
            ->pluck('id')
            ->map(fn ($id): int => (int) $id)
            ->all();
    }

    /**
     * The personal board this person has in ONE workspace.
     *
     * ⚠️ THE LENS'S HALF OF personalSpaceIds(). My tasks reads every personal
     * board there is and narrows to one when the reader picks a workspace out
     * of the pill row — and the two board-shaped tabs on that page, Notes and
     * Files, are ONE board's by definition. Without this they went on drawing
     * the active workspace's board under a pill naming another, which is the
     * page contradicting the control the reader had just pressed.
     *
     * ⚠️ NOT personalIdFor(), which reads the ACTIVE workspace and creates
     * nothing: this asks about a named one. 0 where the reader has no board in
     * it yet — a workspace they joined and have never written a note in — and
     * the caller falls back to the span rather than making one, because a GET
     * that creates is an exception this product takes exactly twice.
     *
     * @param int $adminId
     * @param int $tenantId
     * @return int The space id, or 0 when there is not one.
     */
    public function personalSpaceIn(int $adminId, int $tenantId): int
    {
        if ($tenantId <= 0) {
            return 0;
        }

        // access-checked: keyed to the admin asking, and a personal space is
        // theirs by definition. The workspace is checked by the caller against
        // the membership list — never believed from the request.
        $id = Space::query()
            ->where('personal_user_id', $adminId)
            ->where('tenant_id', $tenantId)
            ->orderBy('id')
            ->value('id');

        return $id === null ? 0 : (int) $id;
    }

    public function personalIdFor(int $adminId): int
    {
        // access-checked: keyed to the admin asking, and a personal space is
        // theirs by definition — this reads no space anybody else can own.
        $personalTenantId = (int) (DB::table('tenants')->where('personal_for_user_id', $adminId)->value('id') ?? 0);

        $id = Space::query()
            ->where('personal_user_id', $adminId)
            ->when($personalTenantId !== 0, fn ($q) => $q->where('tenant_id', $personalTenantId))
            ->when($personalTenantId === 0 && TenantContext::active() !== 0, fn ($q) => $q->where('tenant_id', TenantContext::active()))
            ->orderBy('id')
            ->value('id');

        return $id === null ? 0 : (int) $id;
    }

    /**
     * The admin's own space, made the first time it is needed.
     *
     * ⚠️ AN ORDINARY SPACE, deliberately. A task without a space would mean
     * `tasks.space_id` becoming nullable and "access is a property of the
     * space" — the sentence every scope, every leak surface and every write
     * check in this product rests on — acquiring an exception. A private space
     * owned by one admin says the same thing using the rules that already
     * exist, and costs the product nothing new to reason about.
     *
     * ⚠️ MADE LAZILY, on first use. Creating one for everybody who merely opens
     * the calendar would fill the space list with empty boards belonging to
     * people who never asked for one.
     *
     * ⚠️ The unique key on `personal_user_id` is what makes this safe against
     * two requests racing: the loser's insert fails rather than making a second
     * personal space, and it re-reads the winner's.
     *
     * @param int $adminId
     * @return Space
     * @throws TaskAccessDenied When they may not write in this module at all.
     */
    public function personalFor(int $adminId): Space
    {
        if (!$this->access->canEditApp($adminId)) {
            throw new TaskAccessDenied(
                'A personal space needs edit access to the Tasks module.',
                0,
                $adminId,
                false
            );
        }

        $existing = $this->findPersonal($adminId);

        if ($existing !== null) {
            return $existing;
        }

        $personalTenantId = (int) (DB::table('tenants')->where('personal_for_user_id', $adminId)->value('id') ?? 0);
        $was = TenantContext::active();
        if ($personalTenantId !== 0 && $personalTenantId !== $was) {
            TenantContext::actIn($personalTenantId);
        }

        try {
            $space = new Space();
            $space->name = __('app.personal_space');
            $space->visibility = Space::VISIBILITY_PRIVATE;
            $space->owner_user_id = $adminId;
            $space->personal_user_id = $adminId;
            if ($personalTenantId !== 0) {
                $space->tenant_id = $personalTenantId;
            }
            $space->icon = 'fas fa-user';
            $space->created_by = $adminId;
            $space->updated_by = $adminId;
            $space->created_at = now();
            $space->updated_at = now();

            try {
                $space->save();
            } catch (\Throwable $e) {
                // Lost the race for the unique key. The other request made it; this
                // one only has to find it.
                $winner = $this->findPersonal($adminId);

                if ($winner === null) {
                    throw $e;
                }

                return $winner;
            }

            // ⚠️ NO `client_token` HERE EITHER, but for the opposite reason to
            // `create()`'s: this one is ALREADY IDEMPOTENT, just not on
            // `updateOrInsert()`'s natural key — on the unique key on
            // `personal_user_id` plus the lookup-first shape of this whole
            // method. `findPersonal()` runs before anything is written, and this
            // insert is reached ONLY on the branch that just committed a brand
            // new personal space; any concurrent or replayed call that lands
            // after that commit returns at `findPersonal()` above and never
            // reaches here at all. So this insert cannot fire twice for one
            // admin's personal space by construction, the same guarantee
            // `addMember()`'s `updateOrInsert()` gives `task_space_members`
            // directly — a client_token would be a second mechanism proving
            // something the code already proves.
            DB::table('space_members')->insert([
                'space_id' => $space->id,
                'user_id' => $adminId,
                'role' => SpaceMember::ROLE_OWNER,
                'created_by' => $adminId,
                'created_at' => now(),
                ...($personalTenantId !== 0 ? ['tenant_id' => $personalTenantId] : []),
            ]);

            $this->access->flush();

            return $space;
        } finally {
            if ($was !== 0 && $was !== TenantContext::active()) {
                TenantContext::actIn($was);
            }
        }
    }

    /**
     * An admin's personal space, if they have one already.
     *
     * ⚠️ Un-archived on the way out. It is the one space a reader cannot
     * replace — every "add to my tasks" resolves to it — so leaving it archived
     * would mean the pickers that hide archived spaces could not offer it and
     * there would be nowhere for a personal task to go.
     *
     * ⚠️ AND UN-DELETED, which is not the same generosity. `deleted_at` is
     * invisible to Eloquent but NOT to the unique key on `personal_user_id`, so
     * a soft-deleted row is a row that cannot be replaced: without this, an
     * admin whose personal space was deleted by any route would meet a key
     * violation on every later "add to my tasks", forever. `delete()` refuses to
     * make one, and this is what recovers one made some other way.
     *
     * @param int $adminId
     * @return Space|null
     */
    private function findPersonal(int $adminId): ?Space
    {
        // access-checked: keyed to the admin asking, and a personal space is
        // theirs by definition — this reads no space anybody else can own.
        //
        // ⚠️ THE PERSONAL TENANT'S, NOT THE ACTIVE WORKSPACE'S. A personal
        // space is anchored to the reader's personal tenant (found through
        // tenants.personal_for_user_id), whatever the session is doing.
        $personalTenantId = (int) (DB::table('tenants')->where('personal_for_user_id', $adminId)->value('id') ?? 0);

        $space = Space::withTrashed()
            ->where('personal_user_id', $adminId)
            ->when($personalTenantId !== 0, fn ($q) => $q->where('tenant_id', $personalTenantId))
            ->when($personalTenantId === 0 && TenantContext::active() !== 0, fn ($q) => $q->where('tenant_id', TenantContext::active()))
            ->orderBy('id')
            ->first();

        if ($space === null) {
            return null;
        }

        if ($space->trashed()) {
            $was = TenantContext::active();
            if ((int) $space->tenant_id !== $was) {
                TenantContext::actIn((int) $space->tenant_id);
            }
            try {
                $space->deleted_by = null;
                $space->restore();
            } finally {
                if ($was !== 0 && $was !== TenantContext::active()) {
                    TenantContext::actIn($was);
                }
            }
        }

        if ($space->archived_at !== null) {
            $was = TenantContext::active();
            if ((int) $space->tenant_id !== $was) {
                TenantContext::actIn((int) $space->tenant_id);
            }
            try {
                $space->archived_at = null;
                $space->updated_by = $adminId;
                $space->updated_at = now();
                $space->save();
            } finally {
                if ($was !== 0 && $was !== TenantContext::active()) {
                    TenantContext::actIn($was);
                }
            }
        }

        return $space;
    }

    /**
     * Rename a space or change its presentation.
     *
     * Visibility is deliberately not settable here — it changes who can read
     * everything inside, so it goes through `changeVisibility()`.
     *
     * @param Space $space
     * @param array<string, mixed> $attributes
     * @param int $actorId
     * @return Space
     * @throws TaskAccessDenied
     */
    public function update(Space $space, array $attributes, int $actorId): Space
    {
        $this->assertCanManage($space, $actorId);
        // Name, colour, icon and the project link, all at once: a personal
        // space is the one every "add to my tasks" resolves to, so its name is
        // how the reader recognises it and a project link would roll their
        // private work into somebody else's budget.
        $this->assertNotPersonal($space);

        // ⚠️ READ BEFORE fill(), for the reason TaskService::update() gives: what
        // a board WAS called is unreadable a statement later, and it is the
        // whole of the sentence the record draws.
        $wasCalled = (string) $space->name;

        $space->fill(array_intersect_key(
            $attributes,
            array_flip(['name', 'description', 'color', 'icon'])
        ));

        // ⚠️ THE FACE IS A CHOICE OF ONE, AND THE KEY BEING PRESENT IS THE
        // CHOICE. A board can wear a glyph, an emoji or a picture — SpaceGlyph
        // draws the most deliberate of the three — so picking one has to
        // uncover the ones under it or the reader picks an emoji and goes on
        // seeing the logo. Absent keys change nothing, which is what lets a
        // rename from the board's masthead leave the face alone.
        $orphan = null;

        if (array_key_exists('icon', $attributes) && $attributes['icon'] !== null) {
            $space->icon_emoji = null;
            $orphan = $this->uncover($space);
        }

        if (array_key_exists('icon_emoji', $attributes)) {
            $emoji = SpaceEmoji::normalise($attributes['icon_emoji']);

            // ⚠️ RE-CHECKED HERE AND NOT ONLY IN THE REQUEST. This method is
            // the rule; SpaceRequest is the message on the screen. A caller
            // that is not that form — the API, a console command, a test —
            // must not be able to put a paragraph in the column.
            if ($emoji !== null && !SpaceEmoji::isOne($emoji)) {
                throw TaskRuleViolation::notASingleEmoji();
            }

            $space->icon_emoji = $emoji;

            if ($emoji !== null) {
                $orphan = $this->uncover($space) ?? $orphan;
            }
        }

        $space->updated_by = $actorId;
        $space->updated_at = now();
        $space->save();

        // ⚠️ AFTER THE SAVE, NEVER BEFORE IT — the order setImage() states and
        // this used to break. The unlink happened while the row still pointed
        // at the file, so a save that then failed (an RLS refusal, a dropped
        // connection) left every screen drawing a picture that was no longer
        // on disk, and nothing able to repair it: removeImage() cannot delete
        // a file that is already gone, and no row names it any more.
        app(SpaceImage::class)->forget($orphan);

        // ⚠️ THE NAME ONLY, AND ONLY WHEN IT MOVED. A colour and an icon are
        // decoration a reader changes on a whim; the name is what every link,
        // every rollup and every sentence in this product calls the board, so a
        // record that could not answer "what was this called in March" was
        // missing the one thing anybody asks of it.
        if ((string) $space->name !== $wasCalled) {
            $this->events()->spaceRenamed((int) $space->id, $actorId, $wasCalled, (string) $space->name);
        }

        return $space;
    }

    /**
     * Give a board a picture, in place of whatever face it wore.
     *
     * ⚠️ THE PERMISSION IS THE SAME ONE A RENAME NEEDS, and it is checked here
     * rather than in {@see SpaceImage}: one class decides who may change a
     * board, and it is this one. `assertNotPersonal()` too — the personal board
     * refuses every other identity change, so a picture on it would be the one
     * decoration that stuck to a board its owner cannot rename.
     *
     * ⚠️ THE FILE IS WRITTEN BEFORE THE ROW AND THE OLD ONE DELETED AFTER, the
     * order AvatarService argues at length: deleting first races a request
     * already serving it, and recording first points a row at a file that may
     * not have landed.
     *
     * @param Space $space
     * @param UploadedFile $file
     * @param int $actorId
     * @return Space
     * @throws TaskAccessDenied
     * @throws TaskRuleViolation
     * @throws \RuntimeException When the upload is not a picture we can read.
     */
    public function setImage(Space $space, UploadedFile $file, int $actorId): Space
    {
        $this->assertCanManage($space, $actorId);
        $this->assertNotPersonal($space);

        $images = app(SpaceImage::class);
        $previous = is_string($space->icon_path) ? $space->icon_path : null;
        $stored = $images->encodeAndStore($file, $space);

        // ⚠️ AND THE NEW FILE GOES BACK IF THE ROW WILL NOT TAKE IT. Written
        // and then not recorded, it is an orphan no row names and no later
        // removal can ever find — one per retry, for as long as somebody keeps
        // pressing the button at a database that is refusing them.
        try {
            $space->icon_path = $stored;
            $space->updated_by = $actorId;
            $space->updated_at = now();
            $space->save();
        } catch (\Throwable $e) {
            $space->icon_path = $previous;
            $images->forget($stored);

            throw $e;
        }

        $images->forget($previous);

        return $space;
    }

    /**
     * Take a board's picture off, uncovering whatever was under it.
     *
     * ⚠️ IT DOES NOT CLEAR THE EMOJI OR THE GLYPH, and that is the whole point
     * of the precedence in {@see SpaceGlyph}: removing the most deliberate face
     * puts back the one before it, so a board is never left with nothing.
     *
     * @param Space $space
     * @param int $actorId
     * @return Space
     * @throws TaskAccessDenied
     */
    public function removeImage(Space $space, int $actorId): Space
    {
        $this->assertCanManage($space, $actorId);

        $previous = is_string($space->icon_path) ? $space->icon_path : null;

        $space->icon_path = null;
        $space->updated_by = $actorId;
        $space->updated_at = now();
        $space->save();

        app(SpaceImage::class)->forget($previous);

        return $space;
    }

    /**
     * Take the picture off the model, and NAME the file the caller must forget.
     *
     * ⚠️ IT DELETES NOTHING, and that is the whole point of the shape. This
     * used to unlink the file here, before the caller's `save()` — so a save
     * that then failed left the row pointing at a path that was no longer on
     * disk. The file goes with the column, but only once the column has
     * actually changed.
     *
     * ⚠️ THE ROW IS NOT SAVED HERE EITHER. The caller is mid-`update()` and
     * saves once; a save inside this would be two writes and two `updated_at`s
     * for one edit.
     *
     * @param Space $space
     * @return string|null The path to delete once the row is written.
     */
    private function uncover(Space $space): ?string
    {
        $previous = is_string($space->icon_path) ? $space->icon_path : null;

        if ($previous === null) {
            return null;
        }

        $space->icon_path = null;

        return $previous;
    }

    /**
     * Change who can read the space.
     *
     * ⚠️ Narrowing from `module` to `private` or `team` takes the space away
     * from everybody who reached it only through the module grant — including,
     * quite possibly, the person doing it. So the actor is added as owner if
     * they would otherwise be left outside, and a space that would end up with
     * no owner at all is refused rather than stranded.
     *
     * @param Space $space
     * @param string $visibility One of Space::VISIBILITY_*.
     * @param int $actorId
     * @return Space
     * @throws TaskAccessDenied
     * @throws TaskRuleViolation
     */
    public function changeVisibility(Space $space, string $visibility, int $actorId): Space
    {
        $this->assertCanManage($space, $actorId);
        $this->assertNotPersonal($space);

        $narrowing = $space->visibility === Space::VISIBILITY_MODULE
            && $visibility !== Space::VISIBILITY_MODULE;

        $wasVisible = (string) $space->visibility;

        $space->visibility = $visibility;
        $space->updated_by = $actorId;
        $space->updated_at = now();
        $space->save();

        if ($narrowing) {
            $this->keepAnOwner($space, $actorId);
        }

        $this->access->flush();

        // ⚠️ THE WIDEST ACCESS FACT THE MODULE HAS. Going from private to
        // module-wide hands every task on this board to everybody with the
        // module in one act, and nothing recorded it.
        if ($wasVisible !== (string) $space->visibility) {
            $this->events()->spaceVisibility(
                (int) $space->id,
                $actorId,
                $wasVisible,
                (string) $space->visibility
            );
        }

        return $space;
    }

    /**
     * Archive a space. It keeps its membership and stays reachable by id.
     *
     * @param Space $space
     * @param int $actorId
     * @return Space
     * @throws TaskAccessDenied
     */
    public function archive(Space $space, int $actorId): Space
    {
        $this->assertCanManage($space, $actorId);
        // Archiving it would be undone by the next personal task anyway —
        // personalFor() un-archives — so the button was offering an act that
        // did not last.
        $this->assertNotPersonal($space);

        $space->archived_at = now();
        $space->updated_by = $actorId;
        $space->save();

        $this->events()->spaceArchived((int) $space->id, $actorId, true);

        return $space;
    }

    /**
     * Bring an archived space back.
     *
     * @param Space $space
     * @param int $actorId
     * @return Space
     * @throws TaskAccessDenied
     */
    public function restore(Space $space, int $actorId): Space
    {
        $this->assertCanManage($space, $actorId);

        $space->archived_at = null;
        $space->updated_by = $actorId;
        $space->save();

        $this->events()->spaceArchived((int) $space->id, $actorId, false);

        return $space;
    }

    /**
     * Soft-delete a space.
     *
     * Its tasks stay in the table — the FK cascade only fires on a hard delete
     * — but `TaskAccessService` stops returning the space, so nothing in the
     * product can reach them. That is what makes an undo possible.
     *
     * @param Space $space
     * @param int $actorId
     * @return void
     * @throws TaskAccessDenied
     */
    public function delete(Space $space, int $actorId): void
    {
        $this->assertCanManage($space, $actorId);

        $this->softDelete($space, $actorId);
    }

    /**
     * The same delete, for a board nobody holds a role on.
     *
     * ⚠️ IT SKIPS `assertCanManage()`, AND THAT IS THE POINT RATHER THAN A
     * SHORTCUT. {@see \App\Services\OrphanedSpaces} exists because an erasure
     * leaves boards whose every member has been deleted, and "nobody holds a
     * role on it" is the definition of the row this is handed — so the check
     * would refuse every single one, and refuse it for the reason the caller
     * has already established. A superadmin is not elevated on a `private`
     * board either ({@see TaskAccessService::roleIn()}), deliberately, so there
     * is no role to grant one and nothing to assert.
     *
     * ⚠️ SO THE CALLER OWES THE CHECK, and one caller does it:
     * {@see \App\Http\Controllers\SystemSpacesController::trash()} asks
     * `OrphanedSpaces::reasonFor()` again at write time rather than trusting
     * the page it rendered, and refuses a board whose people are merely
     * SUSPENDED — that one comes back the moment the suspension is lifted.
     *
     * @param Space $space
     * @param int $actorId
     * @return void
     */
    public function deleteUnreachable(Space $space, int $actorId): void
    {
        $this->softDelete($space, $actorId);
    }

    /**
     * The delete itself, with the access question already answered.
     *
     * @param Space $space
     * @param int $actorId
     * @return void
     */
    private function softDelete(Space $space, int $actorId): void
    {
        // ⚠️ Refused for a personal space, and the reason is the unique key
        // rather than sentiment — see TaskRuleViolation::personalSpaceCannotBeDeleted().
        if ($space->isPersonal()) {
            throw TaskRuleViolation::personalSpaceCannotBeDeleted();
        }

        // D-A: nobody can reach a binned space's docs, so a live room there closes on its next
        // store; what it still holds goes into the rows first.
        $docs = app(CollabDocs::class);
        $tasks = $docs->flush(Task::where('space_id', (int) $space->id), end: true);
        $notes = $docs->flush(Note::where('space_id', (int) $space->id), end: true);

        $space->deleted_by = $actorId;
        $space->save();
        $space->delete();
        $docs->end('task', $tasks);
        $docs->end('note', $notes);

        // ⚠️ Cascaded here because no foreign key can do it: the preference
        // table's `space_id` also holds 0, meaning "this admin's default", and
        // 0 references nothing. Rows left behind resolve to a view for a space
        // nobody can open — harmless, but they accumulate forever.
        app(ViewPreference::class)->forgetSpace((int) $space->id);
        // ⚠️ AND THE COLUMN ARRANGEMENT, for exactly the same reason: its
        // `space_id` holds 0 too. Two tables, one rule — a third preference
        // table added without a line here would leak rows quietly.
        app(ColumnPreference::class)->forgetSpace((int) $space->id);
        // ⚠️ AND THE REMEMBERED FILTERS — and this one DOES have a foreign key,
        // which is exactly why the call is still here. A space is SOFT-deleted:
        // the row stays, so nothing cascades, and a board restored from the bin
        // should not come back narrowed by a filter its owner set a month ago.
        app(ViewState::class)->forgetSpace((int) $space->id);
        // ⚠️ AND THE NAMED ONES, for the same reason as the line above: the
        // foreign key is real and a soft delete does not fire it. A board that
        // comes back out of the bin comes back with its saved views, which is
        // what somebody restoring it means — this is here for the board that
        // never does. {@see TaskPurgeService}, which sweeps the same four.
        app(TaskSavedViewService::class)->forgetSpace((int) $space->id);

        $this->access->flush();
    }

    // ------------------------------------------------------------ membership

    /**
     * Give an admin a role on the space, or change the one they have.
     *
     * ⚠️ IT REFUSES TO DEMOTE THE LAST OWNER, and that hole was open while
     * removeMember() next door has guarded the same invariant since it was
     * written. Both endpoints answer the same panel — the ✕ and the role select
     * on one roster row — and only one of them was checked, so a board with a
     * single owner could be left with none by choosing "Viewer" from a menu.
     * What is left then is a board nobody may share, rename or delete, and no
     * path back that does not go through the database: `assertCanManage()` asks
     * for `owner` and there is nobody holding it.
     *
     * ⚠️ THE ORDER MATTERS. It is checked BEFORE the upsert, not after: the
     * write is what would destroy the evidence, and a transaction rolled back
     * afterwards would still have fired the notifier.
     *
     * @param Space $space
     * @param int $adminId
     * @param string $role One of SpaceMember::ROLE_*.
     * @param int $actorId
     * @return void
     * @throws TaskAccessDenied
     * @throws TaskRuleViolation When it would leave the space with no owner.
     */
    /**
     * Which workspace a board is in, asked of the database when the model
     * cannot say.
     *
     * ⚠️ A SPACE STRAIGHT OUT OF `create()` CARRIES NO `tenant_id` AT ALL. The
     * column takes its value from the DEFAULT that TenantContext moves — which
     * is the whole design: nothing here passes `tenant_id` on a write — so
     * Eloquent, which only knows the attributes it sent, hands back a model
     * whose `tenant_id` is null. Cast, that is 0, and 0 is nobody's
     * workspace: every boundary check below refused every person on a board
     * the caller had just made.
     *
     * ⚠️ IT IS NOT A TEST-ONLY PATH. Over HTTP the board arrives from
     * `findSpaceOr404()` with every column loaded, which is exactly why this
     * survived: the refusal only fires for a caller holding a model it created
     * itself, and the suite is full of them.
     *
     * TaskSpaceLinkService::assertSameWorkspace() reads the same fact back
     * the same way, and says so in the same words.
     *
     * @param Space $space
     * @return int 0 when the row is gone, which no membership matches.
     */
    private function tenantOf(Space $space): int
    {
        if ($space->tenant_id !== null) {
            return (int) $space->tenant_id;
        }

        return (int) DB::table('spaces')->where('id', (int) $space->id)->value('tenant_id');
    }

    public function addMember(Space $space, int $adminId, string $role, int $actorId): void
    {
        $this->assertCanManage($space, $actorId);
        $this->assertNotPersonal($space);

        // ⚠️ THE WORKSPACE, ASKED HERE BECAUSE THE REQUEST CANNOT ASK IT.
        // `MemberRequest` runs before the controller — before `findSpaceOr404()`
        // has moved the active workspace to this board's — so its
        // `exists:users,id` is a question about the whole product. This is the
        // first point that knows both the board and the person.
        if (!Membership::has($this->tenantOf($space), $adminId)) {
            throw TaskRuleViolation::memberBelongsToAnotherWorkspace();
        }

        if ($role !== SpaceMember::ROLE_OWNER && $this->isLastOwner($space, $adminId)) {
            throw TaskRuleViolation::wouldOrphanSpace();
        }

        // ⚠️ NO `client_token` HERE — THIS IS THE GENUINELY CLIENT-INITIATED
        // CREATE among the five `task_space_members` inserts in this file
        // (the roster panel's "add member"), and it is ALREADY IDEMPOTENT
        // without one. `updateOrInsert()` is keyed on `(space_id, user_id)`
        // — the pair that identifies the membership itself, not the request
        // that asked for it — so a retried "add this admin as editor" is not
        // a second row, it is the same UPDATE run twice. A `client_token`
        // would be a second mechanism proving what `updateOrInsert()` already
        // proves; see the migration's own note on why
        // `uniq_task_space_members_client_token` exists as a SEPARATE index
        // from `uniq_space_member` all the same — it guards the *attempt*,
        // for a caller that has one to guard, and this caller does not.
        DB::table('space_members')->updateOrInsert(
            ['space_id' => $space->id, 'user_id' => $adminId],
            ['role' => $role, 'created_by' => $actorId, 'created_at' => now()]
        );

        // After the flush, or the notifier asks a cache that still says they
        // cannot see the space and stays silent.
        $this->access->flush();
        $this->notifier->addedToSpace((int) $space->id, (string) $space->name, $adminId, $actorId);

        // ⚠️ THE ROW AN AUDIT ACTUALLY ASKS FOR. `task_space_members` holds who
        // may read this board NOW and forgets every grant that has since been
        // revoked, so "who could see the payroll board in March" had no answer
        // anywhere in the product.
        $this->events()->spaceMember(
            (int) $space->id,
            $actorId,
            $adminId,
            $this->personName($adminId),
            $role,
            true
        );
    }

    /**
     * The recorder, resolved once per call rather than injected.
     *
     * ⚠️ NOT A CONSTRUCTOR ARGUMENT, because this class is built by hand in a
     * great many test fixtures and every one of them would have to learn a new
     * parameter. `TaskEventRecorder` holds no state and takes none.
     *
     * @return TaskEventRecorder
     */
    private function events(): TaskEventRecorder
    {
        return app(TaskEventRecorder::class);
    }

    /**
     * An admin's name, for a row that has to survive their account.
     *
     * ⚠️ READ AT WRITE TIME AND STORED, like every other name in this table:
     * "gave 41 access" is a row nobody can read a year later.
     *
     * @param int $adminId
     * @return string
     */
    private function personName(int $adminId): string
    {
        // access-checked: this reads a name for a person the caller has just
        // granted or revoked on a board they manage, and returns nothing else.
        //
        // ⚠️ THE FALLBACK IS NOW `?:`, NOT `??`. This line used to keep an
        // empty full_name as an empty string while every other name lookup in
        // the product fell through to the handle; HostDirectory settles on the
        // majority rule, so an admin with a blank full_name is written into
        // "gave ___ access" as their username rather than as nothing.
        return app(HostDirectory::class)->user($adminId)['name'] ?? '';
    }

    /**
     * A team's name, stored for the same reason a person's is.
     *
     * @param int $teamId
     * @return string
     */
    private function teamName(int $teamId): string
    {
        // access-checked: teams are module-wide and carry no content; this
        // reads one name for a team the caller has just granted or revoked.
        return (string) (DB::table('teams')->where('id', $teamId)->value('name') ?? '');
    }

    /**
     * Whether this admin is the only owner the space has.
     *
     * ⚠️ ONE PREDICATE FOR TWO ENDPOINTS. Removing a member and changing a
     * member's role are the same act from the roster's point of view — both can
     * take the last owner off the board — and they were two counts written
     * apart, one of which was simply never written. It is also what the panel
     * reads to lock the row: see app.partials.space-access, which draws the
     * sole owner's controls disabled rather than letting the reader discover
     * this rule by being refused.
     *
     * @param Space $space
     * @param int $adminId
     * @return bool False where they are not an owner at all.
     */
    public function isLastOwner(Space $space, int $adminId): bool
    {
        $isOwner = DB::table('space_members')
            ->where('space_id', $space->id)
            ->where('user_id', $adminId)
            ->where('role', SpaceMember::ROLE_OWNER)
            ->exists();

        if (!$isOwner) {
            return false;
        }

        return DB::table('space_members')
            ->where('space_id', $space->id)
            ->where('role', SpaceMember::ROLE_OWNER)
            ->where('user_id', '!=', $adminId)
            ->count() === 0;
    }

    /**
     * Take an admin's direct role away.
     *
     * They may still reach the space through a team or through module-wide
     * visibility; this removes one path, not access.
     *
     * @param Space $space
     * @param int $adminId
     * @param int $actorId
     * @return void
     * @throws TaskAccessDenied
     * @throws TaskRuleViolation When it would leave the space with no owner.
     */
    public function removeMember(Space $space, int $adminId, int $actorId): void
    {
        $this->assertCanManage($space, $actorId);

        if ($this->isLastOwner($space, $adminId)) {
            throw TaskRuleViolation::wouldOrphanSpace();
        }

        DB::table('space_members')
            ->where('space_id', $space->id)
            ->where('user_id', $adminId)
            ->delete();

        $this->access->flush();

        // ⚠️ RECORDED AFTER THE ROW IS GONE, which is exactly when the product
        // stops being able to answer for it. This row is the only place the
        // grant is remembered from here on.
        $this->events()->spaceMember(
            (int) $space->id,
            $actorId,
            $adminId,
            $this->personName($adminId),
            null,
            false
        );
    }

    /**
     * Grant a whole team a role on the space.
     *
     * There is no owner role for a team: ownership can change membership and
     * delete the space, and that should name a person who can be asked about
     * it, not a group whose roster moves underneath it.
     *
     * @param Space $space
     * @param int $teamId
     * @param string $role One of editor, commenter, viewer.
     * @param int $actorId
     * @return void
     * @throws TaskAccessDenied
     */
    public function grantTeam(Space $space, int $teamId, string $role, int $actorId): void
    {
        $this->assertCanManage($space, $actorId);
        $this->assertNotPersonal($space);

        // ⚠️ AND THE TEAM'S OWN WORKSPACE, for the reason addMember() gives
        // and one more: a grant is a ROSTER. Getting this wrong hands the board
        // not to one person from elsewhere but to everybody in that team, and
        // to everybody added to it afterwards, with nothing on this board's
        // settings page to say where the name came from.
        //
        // Read straight off the row rather than through Directory::groups():
        // that answers for the ACTIVE workspace, which is this board's by
        // the time we are here, so a foreign team would simply be absent — and
        // "absent" and "not yours" want the same refusal for different reasons.
        $teamTenant = (int) (Team::whereKey($teamId)->value('tenant_id') ?? 0);

        if ($teamTenant !== $this->tenantOf($space)) {
            throw TaskRuleViolation::teamBelongsToAnotherWorkspace();
        }

        if ($role === SpaceMember::ROLE_OWNER) {
            $role = SpaceMember::ROLE_EDITOR;
        }

        DB::table('space_teams')->updateOrInsert(
            ['space_id' => $space->id, 'team_id' => $teamId],
            ['role' => $role, 'created_by' => $actorId, 'created_at' => now()]
        );

        $this->access->flush();

        $this->events()->spaceTeam(
            (int) $space->id,
            $actorId,
            $teamId,
            $this->teamName($teamId),
            $role,
            true
        );
    }

    /**
     * Take a team's grant away.
     *
     * @param Space $space
     * @param int $teamId
     * @param int $actorId
     * @return void
     * @throws TaskAccessDenied
     */
    public function revokeTeam(Space $space, int $teamId, int $actorId): void
    {
        $this->assertCanManage($space, $actorId);

        DB::table('space_teams')
            ->where('space_id', $space->id)
            ->where('team_id', $teamId)
            ->delete();

        $this->access->flush();

        $this->events()->spaceTeam(
            (int) $space->id,
            $actorId,
            $teamId,
            $this->teamName($teamId),
            null,
            false
        );
    }

    // -------------------------------------------------------------- sections

    /**
     * The boards this admin may ADD a task to, by name.
     *
     * ⚠️ ONE COPY, TWO CALLERS, and the second is why it moved here: My tasks'
     * calendar asks it to fill a destination picker, and quick add asks it for
     * the same list under `/board`. Two copies of "which boards may I write in"
     * is two chances for one of them to keep offering an archived board.
     *
     * ⚠️ THE PERSONAL SPACE IS NOT IN IT. It is every picker's first option
     * under its own name — and it is reached by an endpoint that takes no space
     * id at all, because a personal space is not something a caller may name.
     * Listing it here as an ordinary board would offer the same destination
     * twice, by two routes, one of which is wrong.
     *
     * ⚠️ ARCHIVED BOARDS ARE LEFT OUT. They are hidden from every picker in the
     * product, and adding work to one is adding work nobody will look at.
     *
     * @param int $adminId
     * @return array<int, array{id: int, name: string, workspace: string|null}>
     */
    public function writableFor(int $adminId): array
    {
        // access-checked: Space::visibleTo() is the product's own scope, and
        // canEdit() then narrows it to the boards this admin may write in.
        // ⚠️ WHICH WORKSPACE EACH BOARD IS IN, said only where there is
        // more than one. Reads span every membership, so the add-task box
        // offers an account imported from three instances three
        // workspaces' boards in one list — and two called "Marketing"
        // were two identical rows. Null for the commonest account, in one
        // workspace, and the picker draws nothing.
        $workspaces = Workspaces::names();
        $several = Workspaces::several($workspaces);

        return Space::visibleTo($adminId)
            ->whereNull('archived_at')
            ->whereNull('personal_user_id')
            ->orderBy('name')
            ->get(['id', 'name', 'tenant_id'])
            ->filter(fn ($space): bool => $this->access->canEdit((int) $space->id, $adminId))
            ->map(fn ($space): array => [
                'id' => (int) $space->id,
                'name' => (string) $space->name,
                'workspace' => $several ? ($workspaces[(int) $space->tenant_id] ?? null) : null,
                // ⚠️ THE ID AS WELL AS THE NAME, because the picker groups by
                // it. Two workspaces may be named the same thing — nothing
                // stops it — and a list bucketed by a display string merges
                // them into one heading, which is the merger the spaces page's
                // team headings are keyed by id to avoid. Sent always: it is
                // the reader's own membership list, and the picker draws no
                // heading at all for somebody in one workspace.
                'tenant_id' => (int) $space->tenant_id,
            ])
            ->values()
            ->all();
    }

    /**
     * This admin's personal space if they already have one, WITHOUT making it.
     *
     * ⚠️ THE WHOLE POINT IS WHAT IT DOES NOT DO. {@see personalFor()} creates
     * the space on first use and un-archives a shelved one, which is why
     * `/tasks/mine` is the only GET in this product that may write. A reader
     * who merely opened a picker has not asked for a board
     * to be made, so anything that only needs to NAME the destination asks this
     * instead and lets the create endpoint make it on the way past.
     *
     * ⚠️ A SOFT-DELETED ONE READS AS ABSENT, deliberately: the caller offers
     * "my own board" anyway, and posting to it goes through `personalFor()`,
     * which restores it. Answering with a trashed space here would hand out an
     * id that every scoped read then refuses.
     *
     * @param int $adminId
     * @return Space|null
     */
    public function personalIfExists(int $adminId): ?Space
    {
        // access-checked: keyed to the admin asking, and a personal space is
        // theirs by definition — this reads no space anybody else can own.
        return Space::where('personal_user_id', $adminId)->first();
    }

    /**
     * A space's sections, in the order the board draws its columns.
     *
     * ⚠️ ONE ANSWER TO "WHAT ARE THIS BOARD'S COLUMNS", and it lives here
     * because every other thing that can be done to a section does. Four
     * screens were each carrying their own copy of this query — the board, the
     * settings page, My tasks and the drawer's payload — which is four places
     * that have to agree about ordering and about what counts as a column.
     *
     * ⚠️ NOT ACCESS-SCOPED, like Section::tasks(). Reaching a board's
     * columns is safe because the CALLER resolved the space first, through
     * Space::visibleTo() or a task it already had; there is nothing here
     * that would stop somebody asking for a space they cannot see.
     *
     * @param int $spaceId
     * @return \Illuminate\Database\Eloquent\Collection
     */
    public function sectionsFor(int $spaceId)
    {
        return Section::query()
            ->where('space_id', $spaceId)
            ->ordered()
            ->get();
    }

    /**
     * Add a section to the end of the board.
     *
     * ⚠️ IDEMPOTENT ON `client_token`, mirroring `TaskService::insert()` and
     * `TaskNoteService::create()` exactly — the same two-layer answer to the
     * same problem: a "new column" request whose response died in transport
     * AFTER the insert committed, and a client that cannot tell that apart
     * from a genuinely second, identically-named section, which nothing here
     * forbids.
     *
     *   - {@see clientToken()} is the lookup's polite path, checked before
     *     anything is written, so an ordinary retry never reaches the index
     *     at all.
     *   - `uniq_task_sections_client_token` is the guard, because two retries
     *     arriving at the SAME MOMENT both find nothing there and both
     *     insert. Only the database can break that tie; the loser reads the
     *     winner back rather than failing a create that, from outside,
     *     worked.
     *
     * @param Space $space
     * @param string $name
     * @param int $actorId
     * @param bool $isDoneSection Dropping a task here completes it.
     * @param mixed $clientToken The client's idempotency key for this create
     *        attempt, or anything that is not one — see {@see clientToken()}.
     * @return Section
     * @throws TaskAccessDenied
     */
    public function createSection(
        Space $space,
        string $name,
        int $actorId,
        bool $isDoneSection = false,
        mixed $clientToken = null
    ): Section {
        $this->assertCanEdit($space, $actorId);

        $token = $this->clientToken($clientToken);

        if ($token !== null) {
            $existing = $this->sectionForToken($token, (int) $space->id, $actorId);

            if ($existing !== null) {
                return $existing;
            }
        }

        $fields = [
            'space_id' => $space->id,
            'name' => $name,
            // ⚠️ PHASE 3 STAGE 2 DUAL WRITE — see
            // dev-docs/proposals/2026-08-31-tasks-full-offline-plan.md.
            // `rank` says the same thing `position` above just said —
            // "after everything this board already has" — in the
            // representation {@see nextSectionRank()} explains. Stage 4 has
            // since flipped the read over, so this is now the column that
            // decides where the new column DRAWS — `position` orders it only
            // where a rank is missing.
            'rank' => $this->nextSectionRank((int) $space->id),
            'is_done_section' => $isDoneSection,
            'created_by' => $actorId,
            'created_at' => now(),
            'updated_by' => $actorId,
            'updated_at' => now(),
        ];

        // ⚠️ ONLY WHERE THERE IS ONE, and not merely for tidiness — the same
        // reason TaskService gives at the same point. Writing
        // `client_token => null` would put the column in every INSERT this
        // method makes, and every fixture that builds `task_sections` from a
        // list of migrations would have to gain this one to create a section
        // at all. A create with no token says nothing about the column.
        if ($token !== null) {
            $fields['client_token'] = $token;
        }

        try {
            return Section::create($fields);
        } catch (QueryException $e) {
            // ⚠️ THE INDEX IS THE GUARD, the lookup above is only the polite
            // path — see this method's own docblock.
            $duplicate = $token === null ? null : $this->sectionForToken($token, (int) $space->id, $actorId);

            if ($duplicate === null) {
                throw $e;
            }

            return $duplicate;
        }
    }

    /**
     * A rank after the current last section in a board's own group.
     *
     * ⚠️ THE GROUP IS `space_id`, mirroring `idx_task_sections_rank
     * (space_id, rank)` — see
     * `2026_08_31_162249_add_rank_to_task_sections.php`, whose own header
     * argues the choice. A board's columns are ordered against each other and
     * nothing else, so that is the whole group this asks `MAX()` over.
     *
     * ⚠️ `MAX()`, NOT PHP'S `max()`. This is SQL's aggregate, which compares
     * under the column's own collation — the same comparison `ORDER BY`
     * makes — so it is exactly the database-side comparison
     * {@see Rank}'s header allows, never the PHP-level numeric-string
     * comparison it warns against.
     *
     * ⚠️ `MAX()` IGNORES NULL, which is what makes this safe over a group
     * that is a mixture of ranked and never-touched rows — the ordinary case
     * until the backfill (a later, separate commit) reaches every row. A
     * group where every rank is still NULL answers `null` here exactly as an
     * EMPTY group would, and {@see Rank::between()} reads a null "before" as
     * "no neighbour, put this one first" either way — so a board's first
     * ranked section always lands correctly, whether it is the board's first
     * section ever or merely the first one this dual write has touched.
     *
     * @param int $spaceId
     * @return string
     */
    private function nextSectionRank(int $spaceId): string
    {
        // access-checked: scoped to the space whose edit right the caller
        // asserted before reaching here.
        $last = DB::table('sections')
            ->where('space_id', $spaceId)
            ->whereNull('deleted_at')
            ->max('rank');

        return Rank::between($last === null ? null : (string) $last, null);
    }

    /**
     * The client's idempotency key for a create attempt, if it sent one.
     *
     * Shared by every idempotent create in this class — the columns differ
     * (`task_sections.client_token`, `task_labels.client_token`) but what
     * counts as "no token" does not.
     *
     * ⚠️ AN EMPTY STRING IS NOT A TOKEN. It would be a perfectly good unique
     * value, so the SECOND tokenless-but-present create would collide with
     * the first and be answered with somebody else's row. Normalised to
     * null, which a nullable unique index lets any number of rows share.
     *
     * ⚠️ `mixed`, NOT `?string`, and that is deliberate rather than lazy.
     * `createSection()` and `createLabel()` take the token as a plain
     * argument — unlike `TaskService::insert()`, which pulls it out of an
     * attributes array — and this file carries no `declare(strict_types=1)`,
     * so a `?string` parameter would silently COERCE a stray int or bool
     * into a string instead of refusing it. Accepting `mixed` and checking
     * `is_string()` here is what actually refuses a non-string, rather than
     * laundering it into one.
     *
     * @param mixed $token
     * @return string|null
     */
    private function clientToken(mixed $token): ?string
    {
        if (!is_string($token)) {
            return null;
        }

        $token = trim($token);

        // Cut to the column, not refused: a client that mints something
        // longer is still identifying one attempt, and a 500 would be a
        // worse answer than a shorter key.
        return $token === '' ? null : mb_substr($token, 0, 64);
    }

    /**
     * The section a given create attempt already produced, if it produced
     * one.
     *
     * ⚠️ SCOPED TO THE SPACE AND THE ACTOR, though the index is unique across
     * the whole table — the rule {@see TaskService} states for the same
     * lookup. What this is for is one client retrying ONE create, and that
     * retry carries the same board and the same signed-in admin; anything
     * else bearing that token is not the attempt being retried and must not
     * be handed back. Unscoped it would answer a create posted to a board the
     * caller CAN edit with a section from one they cannot see, for anybody
     * who came by a token they did not mint.
     *
     * ⚠️ withTrashed(), because the unique index does not care that a row was
     * soft-deleted — `Section` uses `SoftDeletes`. Skipping the bin here
     * would miss the winner and turn a collision into a 500 instead of an
     * answer.
     *
     * @param string $token
     * @param int $spaceId
     * @param int $actorId
     * @return Section|null
     */
    private function sectionForToken(string $token, int $spaceId, int $actorId): ?Section
    {
        // access-checked: keyed by a token the caller minted, on a board
        // whose edit right the caller asserted before it got here, and
        // narrowed to rows this same admin created.
        return Section::withTrashed()
            ->where('client_token', $token)
            ->where('space_id', $spaceId)
            ->where('created_by', $actorId)
            ->first();
    }

    /**
     * Say how many cards this column is meant to hold, or that it has no limit.
     *
     * ⚠️ ITS OWN METHOD AND ITS OWN ROUTE, not a fourth key on
     * {@see updateSection()}. Renaming a column and setting a limit on it are
     * different acts — the rule the goals reset states — and folding them
     * together would mean every limit change posting a name, which is a rename
     * race nobody asked for: two readers, one renaming and one setting a limit
     * from a page loaded a minute ago, and the rename silently reverts.
     *
     * ⚠️ AN EDITOR'S RIGHT, NOT A PERSONAL ONE. Unlike everything on the
     * appearance tab, this changes what EVERYBODY on the board sees — it is a
     * fact about how the team means to work, stated on their column head.
     *
     * ⚠️ AND IT REFUSES NOTHING. Nothing anywhere reads `wip_limit` to decide
     * whether a card may be created, moved or dropped here. A board that would
     * not accept a task teaches the reader to put it somewhere it does not
     * belong, and the product then loses the one thing it was tracking.
     *
     * @param Section $section
     * @param int|null $limit Null, or how many cards the column is meant to hold.
     * @param int $actorId
     * @return Section
     * @throws TaskAccessDenied
     */
    public function setSectionLimit(Section $section, ?int $limit, int $actorId): Section
    {
        $this->assertCanEditSpaceId((int) $section->space_id, $actorId);

        $section->wip_limit = self::clampWipLimit($limit);
        $section->updated_by = $actorId;
        $section->updated_at = now();
        $section->save();

        return $section;
    }

    /**
     * A limit a column can actually be measured against, or none.
     *
     * ⚠️ NOUGHT IS NO LIMIT, NOT A LIMIT OF NOUGHT. A column that is over its
     * limit the moment anything is put in it says nothing about the work; it is
     * a permanent warning, which is a warning nobody reads. The menu offers no
     * such row and this is the half no menu can reach.
     *
     * ⚠️ AND THE CEILING IS GENEROUS ON PURPOSE. This is not a rule about what
     * a sensible limit is — that is the reader's judgement about their own
     * board. It is a bound on what the column head can draw and what a console
     * or a stale form can store.
     *
     * @param int|null $limit
     * @return int|null
     */
    public static function clampWipLimit(?int $limit): ?int
    {
        if ($limit === null || $limit < 1) {
            return null;
        }

        return min(self::MAX_WIP_LIMIT, $limit);
    }

    /**
     * What a section is for, in the reader's own words.
     *
     * ⚠️ ITS OWN METHOD, not a third key on {@see updateSection()}. The reason
     * is the endpoint's — see {@see SpaceSettingsController::setSectionDescription()}
     * and {@see setSectionLimit()} above, which made the same argument first:
     * the request that renames has `name` required, so folding a description
     * into it makes every description save post a name it did not mean to
     * change.
     *
     * ⚠️ THE EDITOR'S RIGHT, NOT THE OWNER'S — the same assertion a rename
     * makes. Sections, labels and fields are the editor's throughout this
     * product; membership and the board's own identity are the owner's.
     *
     * ⚠️ `''` IS STORED AS NULL, and a box of spaces with it. "No description"
     * has to be one state or the "Add description" prompt appears for one
     * emptiness and not the other, on a column nobody can tell apart from the
     * one beside it. The request normalises too; this is the half a console
     * cannot get past.
     *
     * @param Section $section
     * @param string|null $description
     * @param int $actorId
     * @return Section
     * @throws TaskAccessDenied
     */
    public function setSectionDescription(Section $section, ?string $description, int $actorId): Section
    {
        $this->assertCanEditSpaceId((int) $section->space_id, $actorId);

        $said = trim((string) ($description ?? ''));

        $section->description = $said === ''
            ? null
            : mb_substr($said, 0, self::MAX_SECTION_DESCRIPTION);
        $section->updated_by = $actorId;
        $section->updated_at = now();
        $section->save();

        return $section;
    }

    /**
     * How a section is recognised in a row of six.
     *
     * ⚠️ ITS OWN METHOD FOR THE THIRD TIME, and the argument has not changed
     * since {@see setSectionLimit()} made it: the request that renames has
     * `name` required because it also creates, so folding a colour into it
     * makes every colour change post a name it did not mean to change.
     *
     * ⚠️ THE PALETTE IS CHECKED HERE TOO, not only in the request. This value
     * reaches a `style` attribute in four views; the request is what tells a
     * caller they were refused, and this is the half a console, an import or a
     * stale form cannot get past. Anything the palette does not offer is stored
     * as NO colour rather than as itself — a section drawn plain is a state the
     * board already has, and a section drawn in an unknown string is a broken
     * stylesheet.
     *
     * @param Section $section
     * @param string|null $colour
     * @param int $actorId
     * @return Section
     * @throws TaskAccessDenied
     */
    public function setSectionColour(Section $section, ?string $colour, int $actorId): Section
    {
        $this->assertCanEditSpaceId((int) $section->space_id, $actorId);

        $said = trim((string) ($colour ?? ''));

        $section->color = SpaceColours::offers($said) ? $said : null;
        $section->updated_by = $actorId;
        $section->updated_at = now();
        $section->save();

        return $section;
    }

    /**
     * Rename a section, or change whether dropping into it completes a task.
     *
     * ⚠️ THE DESCRIPTION IS NOT ONE OF THE KEYS IT FILLS, deliberately. The
     * intersect below is an allowlist, so a rename arriving without a
     * description can never clear one — the bug space-identity.js had to write
     * a paragraph about avoiding. {@see setSectionDescription()} is the only
     * way that column is written.
     *
     * @param Section $section
     * @param array<string, mixed> $attributes
     * @param int $actorId
     * @return Section
     * @throws TaskAccessDenied
     */
    public function updateSection(Section $section, array $attributes, int $actorId): Section
    {
        $this->assertCanEditSpaceId((int) $section->space_id, $actorId);

        $section->fill(array_intersect_key($attributes, array_flip(['name', 'is_done_section'])));
        $section->updated_by = $actorId;
        $section->updated_at = now();
        $section->save();

        return $section;
    }

    /**
     * Reorder a space's sections.
     *
     * Positions are rewritten from the given order rather than patched, so a
     * list that arrives with gaps or duplicates still comes out consecutive.
     * Ids belonging to another space are ignored rather than moved.
     *
     * ⚠️ PHASE 3 STAGE 2 DUAL WRITE. `rank` is rewritten alongside `position`
     * for exactly the ids this method already touches — see
     * dev-docs/proposals/2026-08-31-tasks-full-offline-plan.md. A whole
     * ordered list is what this method receives, so the correct rank for it
     * is not "after the last one" (that shape is `createSection()`'s, for an
     * append) but {@see Rank::sequence()} spread across the SAME final
     * arrangement `position` is about to record, so the two are never able to
     * disagree.
     *
     * @param Space $space
     * @param int[] $orderedSectionIds
     * @param int $actorId
     * @return void
     * @throws TaskAccessDenied
     */
    public function reorderSections(Space $space, array $orderedSectionIds, int $actorId): void
    {
        $this->assertCanEdit($space, $actorId);

        // access-checked: the actor's edit right on this space was asserted
        // above; this is the allowlist that keeps a foreign section id in the
        // request from being reordered into somebody else's board.
        $own = DB::table('sections')
            ->where('space_id', $space->id)
            ->whereNull('deleted_at')
            ->pluck('id')
            ->map(fn ($id) => (int) $id)
            ->all();

        // ⚠️ FILTERED FIRST, THEN RANKED — not filtered inside the write loop
        // below, the way `position` used to be. `Rank::sequence()` needs the
        // exact COUNT of rows it is about to hand a rank to, and that has to
        // be the count of ids actually kept: a foreign id from the request
        // consumes no position and must consume no rank slot either, or the
        // two arrays would fall out of step and a later entry's rank would
        // belong to the wrong index. Duplicates in the input are kept as
        // duplicates (mirroring `position`'s own tolerance for them, stated
        // above): the entry written LAST for one id is the one that survives
        // in the database, for `position` and `rank` alike, because both are
        // written together on every pass through the loop.
        $kept = array_values(array_filter(
            $orderedSectionIds,
            fn ($sectionId): bool => in_array((int) $sectionId, $own, true)
        ));

        $ranks = Rank::sequence(null, null, count($kept));

        foreach ($kept as $index => $sectionId) {
            // access-checked: constrained to an id from the allowlist above.
            DB::table('sections')
                ->where('id', (int) $sectionId)
                ->update([
                    'rank' => $ranks[$index],
                    'updated_by' => $actorId,
                    'updated_at' => now(),
                ]);
        }
    }

    /**
     * Soft-delete a section.
     *
     * ⚠️ Its memberships are detached first. `task_sections.deleted_at` is
     * invisible to the FK, so without this the cards would keep a `section_id`
     * pointing at a section every screen filters out — matching neither "in a
     * section" nor "unsectioned", and disappearing with no error. That exact
     * bug is recorded against the Projects module.
     *
     * ⚠️ MEMBERSHIPS, NOT TASKS. Where a card sits is a fact about the board
     * looking at it; a task filed here and elsewhere loses only this filing.
     *
     * @param Section $section
     * @param int $actorId
     * @return void
     * @throws TaskAccessDenied
     */
    public function deleteSection(Section $section, int $actorId): void
    {
        $this->assertCanEditSpaceId((int) $section->space_id, $actorId);

        // access-checked: the actor's edit right on the section's space was
        // asserted above, and the rows are keyed by that section's id.
        $affected = DB::table('space_links')
            ->where('section_id', $section->id)
            ->pluck('task_id')
            ->map(fn ($id): int => (int) $id)
            ->all();

        // access-checked: as above — the same rows, keyed by the same section.
        DB::table('space_links')
            ->where('section_id', $section->id)
            ->update(['section_id' => null]);

        // ⚠️ AND THE TASKS ARE STAMPED. Where a card sits moved, and
        // `task_space_links` has no audit columns to say so — `linked_at` and
        // `linked_by` record when the membership was CREATED and must not be
        // rewritten by a filing change. Without this a section delete moves
        // thirty cards and no row in either table records that anything
        // happened, so the MODIFIED order and the digest both miss it.
        if ($affected !== []) {
            // access-checked: the ids came from this section's own membership
            // rows one block up, on a board the actor's edit right was asserted
            // for, and this writes two audit columns and reads nothing.
            DB::table('tasks')
                ->whereIn('id', $affected)
                ->update(['updated_by' => $actorId, 'updated_at' => now()]);
        }

        $section->updated_by = $actorId;
        $section->save();
        $section->delete();
    }

    // ---------------------------------------------------------------- labels

    /**
     * Create a label, either for one space or org-wide.
     *
     * ⚠️ IDEMPOTENT ON `client_token`, the same shape {@see createSection()}
     * carries and argues at length — {@see clientToken()} is the polite path,
     * `uniq_task_labels_client_token` is the guard two simultaneous retries
     * actually need.
     *
     * ⚠️ THE TOKEN LOOKUP IS SCOPED TO `space_id` **INCLUDING NULL**, not just
     * to the actor. An org-wide label and a board's own label are different
     * rows a token could name, and the duplicate-name check three lines below
     * makes exactly this space/null split already — a token lookup that
     * ignored it could hand back an org-wide label for a board-scoped retry
     * that has not actually been made yet.
     *
     * @param Space|null $space Null creates an org-wide label.
     * @param string $name
     * @param string|null $color
     * @param int $actorId
     * @param mixed $clientToken The client's idempotency key for this create
     *        attempt, or anything that is not one — see {@see clientToken()}.
     * @return Label
     * @throws TaskAccessDenied
     * @throws TaskRuleViolation When a label of that name already exists here.
     */
    public function createLabel(
        ?Space $space,
        string $name,
        ?string $color,
        int $actorId,
        mixed $clientToken = null
    ): Label {
        if ($space === null) {
            // ⚠️ THE ROSTER, NOT THE ADMIN ROLE — unlike the rename and the
            // delete below, which are the same three lines with a different
            // gate. Nothing REACHES this branch from a request: both HTTP
            // creates pass a real space, so an org-wide label is made by
            // code and by seeders, and adding a word to a shared vocabulary
            // is not the act the admin gate exists for. What is still refused
            // here is somebody outside the workspace entirely.
            if (!$this->access->canEditApp($actorId)) {
                throw new TaskAccessDenied('Org-wide labels are the workspace\'s.', 0, $actorId, false);
            }
        } else {
            $this->assertCanEdit($space, $actorId);
        }

        $token = $this->clientToken($clientToken);
        $spaceId = $space === null ? null : (int) $space->id;

        if ($token !== null) {
            $existing = $this->labelForToken($token, $spaceId, $actorId);

            if ($existing !== null) {
                return $existing;
            }
        }

        // Uniqueness cannot be a database key: MySQL counts every NULL as
        // distinct, so an index on (space_id, name) would police the per-space
        // names and let duplicate org-wide ones through.
        //
        // ⚠️ AND THE COMPARISON ITSELF IS {@see TextFold}, NOT A BARE
        // `mb_strtolower()` NEEDLE AGAINST `LOWER(name)`. The two are different
        // case tables: PostgreSQL's `lower()` folds U+0130 `İ` — the dotted
        // capital I of Turkish and Azerbaijani, ordinary in a board label — to
        // a plain `i`, while `mb_strtolower()` folds it to `i` + U+0307, a byte
        // sequence `lower()` never produces. A needle folded the PHP way could
        // never equal `LOWER(name)` for such a label, so two labels reading
        // `İstanbul` and `İSTANBUL` — the same name under `lower()`, which is
        // exactly what this guard exists to catch — both passed it and both
        // got made. `TextFold` is the fold that agrees with `lower()`, swept
        // codepoint by codepoint against the live cluster by
        // {@see \Tests\Tasks\MyTasksScaleTest::test_the_php_fold_and_the_sql_fold_are_one_fold()}.
        $exists = Label::query()
            ->when($space === null, fn ($q) => $q->whereNull('space_id'))
            ->when($space !== null, fn ($q) => $q->where('space_id', $space->id))
            ->whereRaw(TextFold::sql('name') . ' = ?', [TextFold::fold($name)])
            ->exists();

        if ($exists) {
            throw TaskRuleViolation::duplicateLabel($name);
        }

        $fields = [
            'space_id' => $space?->id,
            'name' => $name,
            'color' => $color,
            'created_by' => $actorId,
            'created_at' => now(),
        ];

        // ⚠️ ONLY WHERE THERE IS ONE — see createSection()'s identical line.
        if ($token !== null) {
            $fields['client_token'] = $token;
        }

        try {
            return Label::create($fields);
        } catch (QueryException $e) {
            // ⚠️ THE INDEX IS THE GUARD, the lookup above is only the polite
            // path — see createSection()'s docblock.
            $duplicate = $token === null ? null : $this->labelForToken($token, $spaceId, $actorId);

            if ($duplicate === null) {
                throw $e;
            }

            return $duplicate;
        }
    }

    /**
     * The label a given create attempt already produced, if it produced one.
     *
     * ⚠️ SCOPED TO THE SPACE (NULL FOR ORG-WIDE) AND THE ACTOR, though the
     * index is unique across the whole table — the rule
     * {@see sectionForToken()} states for the same lookup. Unscoped it would
     * answer a create posted to a board the caller CAN edit with a label from
     * one they cannot see, for anybody who came by a token they did not mint.
     *
     * ⚠️ NO `withTrashed()`. Unlike `Section`, `Label` has no
     * `SoftDeletes` — `deleteLabel()` removes the row outright — so there is
     * no bin for a stale token to hide in, and calling a method the model
     * does not have would be a fatal error rather than a defensive no-op.
     *
     * @param string $token
     * @param int|null $spaceId Null for an org-wide label.
     * @param int $actorId
     * @return Label|null
     */
    private function labelForToken(string $token, ?int $spaceId, int $actorId): ?Label
    {
        // access-checked: keyed by a token the caller minted, on a board (or
        // module-wide) right the caller asserted before it got here, and
        // narrowed to rows this same admin created.
        return Label::query()
            ->where('client_token', $token)
            ->when($spaceId === null, fn ($q) => $q->whereNull('space_id'))
            ->when($spaceId !== null, fn ($q) => $q->where('space_id', $spaceId))
            ->where('created_by', $actorId)
            ->first();
    }

    /**
     * Rename or recolour a label.
     *
     * ⚠️ THE SAME GATE AS CREATING ONE, and for the same reason: an org-wide
     * label belongs to no space, so there is no space role to check and module
     * edit is the whole rule. Getting this wrong the other way — checking a
     * space that is null — would let anybody with any space rename a label the
     * whole workspace uses.
     *
     * ⚠️ AND THE SAME UNIQUENESS CHECK, excluding itself. Renaming "Urgent" to
     * "urgent" must not create a second label that looks identical everywhere
     * it is rendered, which is exactly what a rename could do where a create
     * could not.
     *
     * @param Label $label
     * @param string $name
     * @param string|null $color
     * @param int $actorId
     * @return Label
     * @throws TaskAccessDenied
     * @throws TaskRuleViolation
     */
    public function updateLabel(Label $label, string $name, ?string $color, int $actorId): Label
    {
        if ($label->space_id === null) {
            $this->assertMayShapeOrgWideLabels($actorId);
        } else {
            $this->assertCanEditSpaceId((int) $label->space_id, $actorId);
        }

        // ⚠️ {@see TextFold} AGAIN, NOT `mb_strtolower()` — see createLabel()'s
        // comment above for why a needle folded that way can miss a clash
        // `LOWER(name)` would have caught.
        $clash = Label::query()
            ->when($label->space_id === null, fn ($q) => $q->whereNull('space_id'))
            ->when($label->space_id !== null, fn ($q) => $q->where('space_id', $label->space_id))
            ->where('id', '!=', $label->id)
            ->whereRaw(TextFold::sql('name') . ' = ?', [TextFold::fold($name)])
            ->exists();

        if ($clash) {
            throw TaskRuleViolation::duplicateLabel($name);
        }

        $label->name = $name;
        $label->color = $color;
        $label->save();

        return $label;
    }

    /**
     * Delete a label. It comes off every task carrying it.
     *
     * @param Label $label
     * @param int $actorId
     * @return void
     * @throws TaskAccessDenied
     */
    public function deleteLabel(Label $label, int $actorId): void
    {
        if ($label->space_id === null) {
            $this->assertMayShapeOrgWideLabels($actorId);
        } else {
            $this->assertCanEditSpaceId((int) $label->space_id, $actorId);
        }

        $label->delete();
    }

    // ----------------------------------------------------------------- gates

    /**
     * A label on no space belongs to the whole workspace, so it is the
     * workspace's admins who shape it.
     *
     * ⚠️ THIS WAS `canEditApp()`, AND THAT STOPPED BEING A GATE. Upstream it
     * meant the host's `module_tasks_edit` permission; here it is MEMBERSHIP —
     * {@see \App\Support\Directory::editorIds()} returns the roster — so the
     * check read as a rule and refused nobody: `/labels/{id}/update` and its
     * delete take any label by id, so anybody in the workspace, including
     * somebody on no board at all, could rename or delete a word every board
     * draws. Same shape as the settings screens
     * {@see \App\Support\Tenancy\Membership::isAdmin()} exists for.
     *
     * Two neighbours are deliberately NOT this: the space-scoped branch, where
     * a label on a board is that board's business and its editors keep it; and
     * {@see createLabel()}, which no request reaches with a null space.
     *
     * @param int $actorId
     * @return void
     * @throws TaskAccessDenied
     */
    private function assertMayShapeOrgWideLabels(int $actorId): void
    {
        if (!Membership::isAdmin(TenantContext::active(), $actorId)) {
            throw new TaskAccessDenied(
                'Workspace-wide labels are an admin\'s to shape.',
                0,
                $actorId,
                false
            );
        }
    }

    /**
     * @param Space $space
     * @param int $actorId
     * @return void
     * @throws TaskAccessDenied
     */
    private function assertCanManage(Space $space, int $actorId): void
    {
        if (!$this->access->canView((int) $space->id, $actorId)) {
            throw TaskAccessDenied::invisible((int) $space->id, $actorId);
        }

        if (!$this->access->canManageSpace((int) $space->id, $actorId)) {
            throw TaskAccessDenied::needsRole((int) $space->id, $actorId, SpaceMember::ROLE_OWNER);
        }
    }

    /**
     * A personal space is not shared, by anybody, including its owner.
     *
     * ⚠️ NOT A PERMISSION CHECK — the owner passes every permission there is on
     * their own space. It is a rule about what the space IS: "my tasks" with a
     * second member is a shared board still called "my tasks", and the private
     * notes already inside it were written on the understanding that nobody
     * else would read them. Sharing work is what an ordinary space is for.
     *
     * ⚠️ HERE AND NOT IN THE CONTROLLER. The settings screen is gone for a
     * personal space, but a screen that is not drawn is not a rule — this is,
     * and it is what a hand-made POST meets.
     *
     * @param Space $space
     * @return void
     * @throws TaskRuleViolation
     */
    private function assertNotPersonal(Space $space): void
    {
        if ($space->isPersonal()) {
            throw TaskRuleViolation::personalSpaceIsNotShared();
        }
    }

    /**
     * @param Space $space
     * @param int $actorId
     * @return void
     * @throws TaskAccessDenied
     */
    private function assertCanEdit(Space $space, int $actorId): void
    {
        $this->assertCanEditSpaceId((int) $space->id, $actorId);
    }

    /**
     * @param int $spaceId
     * @param int $actorId
     * @return void
     * @throws TaskAccessDenied
     */
    private function assertCanEditSpaceId(int $spaceId, int $actorId): void
    {
        if (!$this->access->canView($spaceId, $actorId)) {
            throw TaskAccessDenied::invisible($spaceId, $actorId);
        }

        if (!$this->access->canEdit($spaceId, $actorId)) {
            throw TaskAccessDenied::needsRole($spaceId, $actorId, SpaceMember::ROLE_EDITOR);
        }
    }

    /**
     * Make sure the space still has somebody who can administer it.
     *
     * @param Space $space
     * @param int $actorId
     * @return void
     */
    private function keepAnOwner(Space $space, int $actorId): void
    {
        $hasOwner = DB::table('space_members')
            ->where('space_id', $space->id)
            ->where('role', SpaceMember::ROLE_OWNER)
            ->exists();

        if ($hasOwner) {
            return;
        }

        // ⚠️ NO `client_token` HERE. This is not a client-initiated create at
        // all — it is `changeVisibility()`'s own internal repair, run when
        // narrowing away from `module` visibility would otherwise strand a
        // space with no owner, and nothing the caller sent names it. It is
        // also already idempotent on `updateOrInsert()`'s `(space_id,
        // user_id)` key, for the same reason `addMember()` is.
        DB::table('space_members')->updateOrInsert(
            ['space_id' => $space->id, 'user_id' => $actorId],
            ['role' => SpaceMember::ROLE_OWNER, 'created_by' => $actorId, 'created_at' => now()]
        );

        // ⚠️ RECORDED LIKE ANY OTHER GRANT, AND THIS ONE MATTERS MOST. It is
        // the only path in the product that makes somebody the owner of a board
        // without anybody asking for it — narrowing away from module-wide
        // visibility would strand a board with no owner, so the actor becomes
        // one. A record that answers "who was given the keys" with every grant
        // except the one nobody requested is a record with a hole exactly where
        // an audit looks.
        $this->events()->spaceMember(
            (int) $space->id,
            $actorId,
            $actorId,
            $this->personName($actorId),
            SpaceMember::ROLE_OWNER,
            true
        );
    }
}
