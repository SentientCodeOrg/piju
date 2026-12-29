<?php

namespace SentientOS\Tests\Tasks;

use App\Contracts\HostClock;
use App\Models\User;
use App\Models\Task;
use App\Models\Comment;
use App\Models\Activity;
use App\Models\Space;
use App\Models\SpaceMember;
use App\Services\DueLabel;
use App\Services\RichEditorChrome;
use App\Services\SpaceFileLister;
use App\Services\TaskAccessService;
use App\Services\TaskCommentService;
use App\Services\TaskEventRecorder;
use App\Services\TaskNotifier;
use App\Services\TaskService;
use App\Services\TaskSpaceLinkService;
use App\Services\TaskSpaceService;
use App\Support\Formatter;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Tests\TestCase;

/**
 * What the drawer is told it may do, per task and per comment.
 *
 * The drawer hides what the reader cannot use so it never offers a control
 * whose save would 403. That is presentation — every endpoint refuses anyway —
 * but a WRONG flag is worse than no flag: it puts a button in front of somebody
 * and then takes it back, which reads as a bug rather than as a permission.
 *
 * The move picker is the sharpest case: it is filtered by EDIT rights, not by
 * visibility, because the service refuses a target the reader can only read.
 *
 * Run with:
 *   docker exec -e DB_CONNECTION=sqlite -e DB_DATABASE=:memory: sentient-os-app \
 *     php vendor/bin/phpunit tests/Tasks/DrawerPermissionPayloadTest.php
 */
final class DrawerPermissionPayloadTest extends TestCase
{
    private const MIGRATIONS = [
        '2026_08_17_153236_create_task_teams_and_spaces',
        '2026_08_17_155804_create_task_sections_and_tasks',
        // Phase 3 stage 2 dual write: TaskSpaceService::createSection() and
        // reorderSections() now write a rank alongside every position — see
        // dev-docs/proposals/2026-08-31-tasks-full-offline-plan.md.
        '2026_08_31_162249_add_rank_to_task_sections',
        // ⚠️ A TASK'S BOARD MEMBERSHIP, written by TaskService::insert() on
        // every create — a task with no row here is invisible to every board
        // query in the product, so this is needed wherever `tasks` is.
        '2026_08_23_120000_create_task_space_links',
        // Where a card sits on a board is the membership's fact and no longer a
        // column on `tasks` — this drops the mirror, so a fixture without it
        // tests a schema that no instance has.
        '2026_08_23_150000_drop_section_and_position_from_tasks',
        // Every task carries the activity it is work on, and TaskService::insert()
        // writes the column on every create — so it is needed wherever `tasks` is.
        '2026_08_18_210000_add_project_activity_to_tasks',
        // The drawer payload reads the time logged on every open, so this is
        // needed wherever a task is read.
        '2026_08_18_214500_create_task_time_entries',
        // Every create goes through TaskService::insert(), which writes the
        // task's kind — so this is needed wherever `tasks` is.
        '2026_08_18_165746_add_type_and_approval_to_tasks',
        // The drawer payload asks a board for its own fields on every open,
        // so the tables have to exist wherever a task is read.
        '2026_08_18_165747_create_task_custom_field_tables',
        // The payload says whether the board is the READER's own, which is the
        // column that answers it.
        '2026_08_18_203900_add_personal_admin_to_task_spaces',
        '2026_08_17_172540_create_task_collaboration_tables',
        '2026_08_31_120000_add_space_id_to_task_events',
        '2026_08_31_140000_allow_board_rows_in_task_events',
        // A file can arrive with a comment, so `task_attachments` carries the
        // comment that brought it — the drawer payload eager-loads that
        // relation on every open.
        '2026_08_24_082314_add_comment_id_to_task_attachments',
        // A comment can be held at the top of its thread, and the payload says
        // so per comment — so the two columns have to exist wherever comments
        // are read.
        '2026_08_28_120000_add_pinning_to_task_comments',
        // And the nods on it: the payload eager-loads `comments.reactions` on
        // every open and groups them per emoji.
        '2026_08_28_120500_create_task_comment_reactions',
        '2026_08_18_103730_create_task_notifications_table',
        // Turns every `user_id` above into `user_id`. Its POSITION here does
        // not matter — buildSchema() runs it last whatever the order.
        '2026_09_01_092000_rename_task_admin_columns_to_user',
    ];

    private TaskAccessService $access;
    private TaskSpaceService $spaces;
    private TaskService $tasks;
    private TaskCommentService $comments;

    private User $owner;
    private User $mate;
    private int $spaceId = 0;
    private int $taskId = 0;

    protected function setUp(): void
    {
        parent::setUp();


        $this->buildSchema();

        $this->access = app(TaskAccessService::class);
        $this->access->flush();
        $this->spaces = new TaskSpaceService($this->access, new TaskNotifier($this->access));
        $this->tasks = new TaskService($this->access, new TaskEventRecorder(), new TaskNotifier($this->access));
        $this->comments = app(TaskCommentService::class);

        $this->owner = $this->admin('owner');
        $this->mate = $this->admin('mate');
        $this->access->flush();

        $this->spaceId = (int) $this->spaces->create(['name' => 'Ops'], (int) $this->owner->id)->id;
        $this->spaces->addMember(
            Space::find($this->spaceId),
            (int) $this->mate->id,
            SpaceMember::ROLE_EDITOR,
            (int) $this->owner->id
        );
        $this->access->flush();

        $this->taskId = (int) $this->tasks->create($this->spaceId, ['title' => 'Books'], (int) $this->owner->id)->id;
    }

    /**
     * TaskService follows the creator, so this starts true and the button has
     * to say so before anybody presses it.
     */
    public function test_the_creator_is_told_they_are_already_following(): void
    {
        $this->assertTrue($this->payload($this->owner)['task']['viewer_is_following']);
        $this->assertFalse($this->payload($this->mate)['task']['viewer_is_following']);
    }

    public function test_following_toggles_on_the_flag_the_drawer_sends_back(): void
    {
        $this->actingAs($this->mate)
            ->postJson('/items/' . $this->taskId . '/follow')
            ->assertStatus(200)
            ->assertJson(['following' => true]);

        $this->assertTrue($this->payload($this->mate)['task']['viewer_is_following']);

        $this->actingAs($this->mate)
            ->postJson('/items/' . $this->taskId . '/follow', ['unfollow' => true])
            ->assertStatus(200)
            ->assertJson(['following' => false]);

        $this->assertFalse($this->payload($this->mate)['task']['viewer_is_following']);
    }

    /**
     * Only the author may edit; the author or a space OWNER may delete.
     */
    public function test_a_comment_says_who_may_edit_and_who_may_delete_it(): void
    {
        $task = Task::find($this->taskId);
        $this->comments->create($task, 'From the owner', (int) $this->owner->id);

        $asMate = collect($this->payload($this->mate)['task']['comments'])->first();

        // An editor is neither the author nor an owner: they may do neither.
        $this->assertFalse($asMate['viewer_can_edit']);
        $this->assertFalse($asMate['viewer_can_delete']);

        $asOwner = collect($this->payload($this->owner)['task']['comments'])->first();

        $this->assertTrue($asOwner['viewer_can_edit']);
        $this->assertTrue($asOwner['viewer_can_delete']);
    }

    /**
     * The thread's sort toggle only reverses what arrives, so the wire must be
     * oldest-first — `created_at, id`, the native drawer's own order. Read
     * unordered, the order was whatever plan the planner chose: through
     * `idx_comments_task` it came out right by luck, through any other scan it
     * came out in heap order. The scan is forced here so luck cannot pass it.
     */
    public function test_comments_arrive_oldest_first(): void
    {
        $task = Task::find($this->taskId);
        $this->comments->create($task, 'Second', (int) $this->owner->id);
        $first = $this->comments->create($task, 'First', (int) $this->owner->id);
        $first->forceFill(['created_at' => now()->subHour()])->save();
        DB::statement('set enable_indexscan = off');

        try {
            $bodies = collect($this->payload($this->owner)['task']['comments'])->pluck('body')->all();
        } finally {
            DB::statement('reset enable_indexscan');
        }

        $this->assertSame(['First', 'Second'], $bodies);
    }

    public function test_a_space_owner_may_delete_somebody_elses_comment_but_not_edit_it(): void
    {
        $task = Task::find($this->taskId);
        $this->comments->create($task, 'From the editor', (int) $this->mate->id);

        $asOwner = collect($this->payload($this->owner)['task']['comments'])->first();

        $this->assertFalse($asOwner['viewer_can_edit'], 'nobody edits words they did not write');
        $this->assertTrue($asOwner['viewer_can_delete']);
    }

    /**
     * ⚠️ ROUND-TRIPPED THROUGH THE ENDPOINT, not through the service. What is
     * being pinned is that a press lands, the payload says so afterwards, and a
     * second press takes it back — three claims a direct call to pin() cannot
     * make.
     */
    public function test_a_comment_can_be_pinned_and_unpinned(): void
    {
        $task = Task::find($this->taskId);
        $comment = $this->comments->create($task, 'Read this one first', (int) $this->owner->id);

        $before = collect($this->payload($this->owner)['task']['comments'])->first();
        $this->assertFalse($before['pinned']);
        $this->assertNull($before['pinned_by_name']);

        $this->actingAs($this->owner)
            ->postJson('/comments/' . $comment->id . '/pin', ['pinned' => true])
            ->assertStatus(200)
            ->assertJson(['pinned' => true]);

        $after = collect($this->payload($this->owner)['task']['comments'])->first();
        $this->assertTrue($after['pinned']);
        $this->assertNotNull($after['pinned_at']);
        // The name is only resolved when something is actually pinned — see the
        // conditional load in TaskController::detailPayload().
        $this->assertSame($this->owner->full_name, $after['pinned_by_name']);

        $this->actingAs($this->owner)
            ->postJson('/comments/' . $comment->id . '/pin', ['pinned' => false])
            ->assertStatus(200)
            ->assertJson(['pinned' => false]);

        $back = collect($this->payload($this->owner)['task']['comments'])->first();
        $this->assertFalse($back['pinned']);
        $this->assertNull($back['pinned_by_name']);
    }

    /**
     * ⚠️ A MISSING `pinned` IS A 422, NOT AN UNPIN. The endpoint read the flag
     * off a bare Request, where an absent field and an explicit false were the
     * same answer — so a call that never said which way it meant quietly took
     * somebody else's decision off the top of the thread.
     */
    public function test_pinning_refuses_a_call_that_does_not_say_which_way(): void
    {
        $task = Task::find($this->taskId);
        $comment = $this->comments->create($task, 'Held up here', (int) $this->owner->id);

        $this->actingAs($this->owner)
            ->postJson('/comments/' . $comment->id . '/pin', ['pinned' => true])
            ->assertStatus(200);

        $this->actingAs($this->owner)
            ->postJson('/comments/' . $comment->id . '/pin', [])
            ->assertStatus(422);

        $this->assertNotNull(
            Comment::find($comment->id)->pinned_at,
            'A call with no `pinned` field must leave the pin alone, not drop it.'
        );
    }

    /**
     * ⚠️ THE TIMELINE HAS TO CARRY IT, because pinning is COMMENTER-level:
     * anybody in the discussion can take an owner's pin back down, and the
     * unpin nulls `pinned_by` as it goes. Without an event there is nothing
     * left in the product that can answer "who moved this".
     */
    public function test_pinning_and_unpinning_both_reach_the_timeline(): void
    {
        $task = Task::find($this->taskId);
        $comment = $this->comments->create($task, 'Worth keeping up', (int) $this->owner->id);

        $this->actingAs($this->owner)
            ->postJson('/comments/' . $comment->id . '/pin', ['pinned' => true])
            ->assertStatus(200);
        $this->actingAs($this->mate)
            ->postJson('/comments/' . $comment->id . '/pin', ['pinned' => false])
            ->assertStatus(200);

        $events = DB::table('activity')
            ->where('task_id', $this->taskId)
            ->where('event_type', Activity::TYPE_COMMENT_PINNED)
            ->orderBy('id')
            ->get();

        $this->assertCount(2, $events);
        $this->assertSame((int) $this->owner->id, (int) $events[0]->user_id);
        $this->assertTrue((bool) json_decode((string) $events[0]->payload, true)['pinned']);
        // The one that matters: who took it down, on a row the unpin itself
        // erased from the comment.
        $this->assertSame((int) $this->mate->id, (int) $events[1]->user_id);
        $this->assertFalse((bool) json_decode((string) $events[1]->payload, true)['pinned']);
    }

    /**
     * ⚠️ A TOGGLE, AND THE SAME ONE BOTH WAYS. The endpoint answers `reacted`
     * with the state it left behind, and the payload has to agree with it.
     */
    public function test_a_reaction_goes_on_and_comes_off_again(): void
    {
        $task = Task::find($this->taskId);
        $comment = $this->comments->create($task, 'Nod at this', (int) $this->owner->id);

        $this->actingAs($this->mate)
            ->postJson('/comments/' . $comment->id . '/react', ['emoji' => "\u{1F44D}"])
            ->assertStatus(200)
            ->assertJson(['reacted' => true]);

        $chip = collect($this->payload($this->mate)['task']['comments'])->first()['reactions'][0];

        $this->assertSame("\u{1F44D}", $chip['emoji']);
        $this->assertSame(1, $chip['count']);
        $this->assertTrue($chip['mine']);
        $this->assertSame([$this->mate->full_name], $chip['who']);

        // And the author, who did not react, sees the same chip as somebody
        // else's.
        $asOwner = collect($this->payload($this->owner)['task']['comments'])->first()['reactions'][0];
        $this->assertFalse($asOwner['mine']);
        $this->assertSame(1, $asOwner['count']);

        $this->actingAs($this->mate)
            ->postJson('/comments/' . $comment->id . '/react', ['emoji' => "\u{1F44D}"])
            ->assertStatus(200)
            ->assertJson(['reacted' => false]);

        $this->assertSame(
            [],
            collect($this->payload($this->mate)['task']['comments'])->first()['reactions']
        );
    }

    /**
     * ⚠️ THREE DISTINCT REACTIONS FROM ONE PERSON, which is the shape the
     * `emoji` column's collation broke. Under `utf8mb4_unicode_ci` — the schema
     * default this column inherited when it was created — 👍, 👀 and 🙌 all
     * compare EQUAL, so the unique key refused the second and a lookup by one
     * returned the row holding another: pressing 👀 deleted your 👍 and stored
     * nothing.
     *
     * ⚠️ THIS PASSES ON SQLITE WHATEVER THE COLLATION IS, because sqlite
     * compares TEXT as bytes. It is green here to stop the toggle logic
     * regressing; the collation itself is asserted in
     * {@see \SentientOS\Tests\Tasks\ReactionCollationTest}, which runs on MySQL.
     */
    public function test_one_person_may_hold_three_different_reactions_at_once(): void
    {
        $task = Task::find($this->taskId);
        $comment = $this->comments->create($task, 'All three', (int) $this->owner->id);

        foreach (["\u{1F44D}", "\u{1F440}", "\u{1F64C}"] as $emoji) {
            $this->actingAs($this->mate)
                ->postJson('/comments/' . $comment->id . '/react', ['emoji' => $emoji])
                ->assertStatus(200)
                ->assertJson(['reacted' => true]);
        }

        $chips = collect($this->payload($this->mate)['task']['comments'])->first()['reactions'];

        $this->assertSame(
            ["\u{1F44D}", "\u{1F440}", "\u{1F64C}"],
            array_column($chips, 'emoji'),
            'First-reacted first, and all three distinct.'
        );
        $this->assertSame([1, 1, 1], array_column($chips, 'count'));
    }

    /**
     * ⚠️ THE GATE IS THE SERVICE, and the payload only has to agree with it.
     * Both flags are commenter-level, so a VIEWER is refused and told so.
     */
    public function test_a_viewer_may_neither_pin_nor_react(): void
    {
        $watcher = $this->admin('watcher');
        $this->spaces->addMember(
            Space::find($this->spaceId),
            (int) $watcher->id,
            SpaceMember::ROLE_VIEWER,
            (int) $this->owner->id
        );
        $this->access->flush();

        $task = Task::find($this->taskId);
        $comment = $this->comments->create($task, 'Not for them to move', (int) $this->owner->id);

        $seen = collect($this->payload($watcher)['task']['comments'])->first();
        $this->assertFalse($seen['viewer_can_pin']);
        $this->assertFalse($seen['viewer_can_react']);

        $this->actingAs($watcher)
            ->postJson('/comments/' . $comment->id . '/pin', ['pinned' => true])
            ->assertStatus(403);
        $this->actingAs($watcher)
            ->postJson('/comments/' . $comment->id . '/react', ['emoji' => "\u{1F44D}"])
            ->assertStatus(403);

        $this->assertNull(Comment::find($comment->id)->pinned_at);
        $this->assertSame(
            [],
            collect($this->payload($this->owner)['task']['comments'])->first()['reactions']
        );
    }

    /**
     * ⚠️ A COMMENTER MAY DO BOTH, which is the whole reason these two writes are
     * not edit-gated. The role exists to take part in a discussion, and pinning
     * and reacting are the two shortest ways of doing that.
     */
    public function test_a_commenter_may_pin_and_react(): void
    {
        $talker = $this->admin('talker');
        $this->spaces->addMember(
            Space::find($this->spaceId),
            (int) $talker->id,
            SpaceMember::ROLE_COMMENTER,
            (int) $this->owner->id
        );
        $this->access->flush();

        $task = Task::find($this->taskId);
        $comment = $this->comments->create($task, 'Open to the floor', (int) $this->owner->id);

        $seen = collect($this->payload($talker)['task']['comments'])->first();
        $this->assertTrue($seen['viewer_can_pin']);
        $this->assertTrue($seen['viewer_can_react']);
        // And still not the editor rights, which are a different question.
        $this->assertFalse($seen['viewer_can_edit']);
        $this->assertFalse($seen['viewer_can_delete']);

        $this->actingAs($talker)
            ->postJson('/comments/' . $comment->id . '/pin', ['pinned' => true])
            ->assertStatus(200);
        $this->actingAs($talker)
            ->postJson('/comments/' . $comment->id . '/react', ['emoji' => "\u{2705}"])
            ->assertStatus(200);

        $this->assertNotNull(Comment::find($comment->id)->pinned_at);
    }

    /**
     * ⚠️ THE VALIDATOR IS REACHED THROUGH THE ROUTE, not only in its own unit
     * test: a rule that is right and not wired is a rule that does nothing.
     */
    public function test_a_reaction_that_is_not_an_emoji_is_refused(): void
    {
        $task = Task::find($this->taskId);
        $comment = $this->comments->create($task, 'Not a bin for text', (int) $this->owner->id);

        foreach (['looks good', '#', '5', '<script>alert(1)</script>', ''] as $notAnEmoji) {
            $this->actingAs($this->mate)
                ->postJson('/comments/' . $comment->id . '/react', ['emoji' => $notAnEmoji])
                ->assertStatus(422);
        }

        $this->assertSame(
            [],
            collect($this->payload($this->owner)['task']['comments'])->first()['reactions']
        );
    }

    /**
     * ⚠️ Filtered by EDIT rights. A target the reader can only read would be
     * refused by the service, so offering it is offering a 422.
     */
    public function test_the_move_picker_offers_only_spaces_the_reader_may_write_to(): void
    {
        $readable = $this->spaces->create(['name' => 'Read only', 'visibility' => 'tenant'], (int) $this->owner->id);
        $writable = $this->spaces->create(['name' => 'Writable', 'visibility' => 'tenant'], (int) $this->owner->id);

        // Module-visible spaces are readable by anyone with the module; a role
        // is what makes one writable.
        $this->spaces->addMember(
            Space::find($writable->id),
            (int) $this->mate->id,
            SpaceMember::ROLE_EDITOR,
            (int) $this->owner->id
        );
        $this->spaces->addMember(
            Space::find($readable->id),
            (int) $this->mate->id,
            SpaceMember::ROLE_VIEWER,
            (int) $this->owner->id
        );
        $this->access->flush();

        $names = collect($this->payload($this->mate)['task']['move_targets'])->pluck('name')->all();

        $this->assertContains('Writable', $names);
        $this->assertNotContains('Read only', $names);
    }

    public function test_the_current_space_is_never_a_move_target(): void
    {
        $names = collect($this->payload($this->owner)['task']['move_targets'])->pluck('name')->all();

        $this->assertNotContains('Ops', $names);
    }

    /**
     * Archived spaces are not somewhere to put new work.
     */
    public function test_an_archived_space_is_not_offered(): void
    {
        $archived = $this->spaces->create(['name' => 'Last year'], (int) $this->owner->id);
        $this->spaces->archive(Space::find($archived->id), (int) $this->owner->id);
        $this->access->flush();

        $names = collect($this->payload($this->owner)['task']['move_targets'])->pluck('name')->all();

        $this->assertNotContains('Last year', $names);
    }

    /**
     * ⚠️ THE DRAWER OPENS FROM PAGES THAT NAME NO BOARD — Overview, the
     * calendar, search — so the board has to arrive with the task. Without it
     * the panel shows a title and no way to place it.
     */
    public function test_the_payload_names_the_board_the_task_is_on(): void
    {
        $space = $this->payload($this->mate)['task']['space'];

        $this->assertSame($this->spaceId, $space['id']);
        $this->assertSame('Ops', $space['name']);
        // A shared board is nobody's personal one.
        $this->assertFalse($space['personal']);
    }

    /**
     * ⚠️ MOVED IN FROM `TaskController::page()` AT WORK-SURFACES PAGE 10
     * STAGE 2 — see that method's own docblock. The React task panel opens
     * from Home and Search, not only from the task's own page, and fetches
     * this same `show()` endpoint; before stage 2 `schedule` was assembled
     * only inside `page()`'s inlined Inertia props and never crossed here.
     * Asserted by exact key name, not merely `->has('schedule')`, per this
     * page's own §20: a green suite that only proved a key existed once
     * missed 29 defects on the fields inside it.
     */
    public function test_the_payload_carries_the_schedule_panels_chrome(): void
    {
        $schedule = $this->payload($this->owner)['schedule'];

        $this->assertSame(
            (int) \App\Services\TaskSettings::allDayHour(),
            $schedule['allDayHour']
        );
        $this->assertSame(__('app.due'), $schedule['labels']['due']);
        $this->assertSame(__('app.repeat_max_occurrences'), $schedule['labels']['repeatMaxOccurrences']);
    }

    /**
     * ⚠️ `personal` is answered against THE READER, not against the space. The
     * drawer says "Personal task" on the strength of this, and saying it about
     * a board that belongs to somebody else would be a lie the moment personal
     * boards stop being unreadable to everybody but their owner.
     */
    public function test_the_personal_board_is_reported_as_personal_to_its_owner(): void
    {
        $personal = $this->spaces->personalFor((int) $this->owner->id);
        $mine = $this->tasks->create(
            (int) $personal->id,
            ['title' => 'Buy milk'],
            (int) $this->owner->id
        );

        $space = $this->actingAs($this->owner)
            ->getJson('/items/' . $mine->id)
            ->assertStatus(200)
            ->json()['task']['space'];

        $this->assertSame((int) $personal->id, $space['id']);
        $this->assertTrue($space['personal']);
    }

    /**
     * `only_mine` — fix round, the personal-only Follow-hiding change
     * (`packages/core/view/drawer.ts`'s `onlyMine()`, `TaskSurface.tsx`'s
     * `isOnlyInMyTasks`). Computed over EVERY link (`boardsOf()`, `spaces`
     * above, is the LISTED, reader-visible half only) so the phone, desktop
     * and web can all hide Follow/add-person on the strength of one flag
     * rather than three different derivations from `spaces`.
     */
    public function test_only_mine_is_true_when_every_link_is_the_readers_own_personal_board(): void
    {
        $personal = $this->spaces->personalFor((int) $this->owner->id);
        $mine = $this->tasks->create((int) $personal->id, ['title' => 'Solo errand'], (int) $this->owner->id);

        $task = $this->actingAs($this->owner)
            ->getJson('/items/' . $mine->id)
            ->assertStatus(200)
            ->json()['task'];

        $this->assertTrue($task['only_mine']);
    }

    /**
     * `boardsOf()` narrows `spaces` to LISTED links — a sub-task carried onto
     * a board with "Include sub-tasks" off gets an `is_listed = 0` row there,
     * present and readable but never drawn. `only_mine` must still see it: the
     * sub-task is on a shared board other members of Ops can read, whatever
     * `spaces` says.
     */
    public function test_only_mine_is_false_for_an_unlisted_link_to_a_shared_board(): void
    {
        $personal = $this->spaces->personalFor((int) $this->owner->id);
        $parent = $this->tasks->create((int) $personal->id, ['title' => 'Parent errand'], (int) $this->owner->id);
        $child = $this->tasks->create(
            (int) $personal->id,
            ['title' => 'Sub errand', 'parent_task_id' => $parent->id],
            (int) $this->owner->id
        );

        app(TaskSpaceLinkService::class)->link($parent, $this->spaceId, null, (int) $this->owner->id, false);

        $task = $this->actingAs($this->owner)
            ->getJson('/items/' . $child->id)
            ->assertStatus(200)
            ->json()['task'];

        $this->assertFalse($task['only_mine']);
    }

    /**
     * A private board somebody else owns, linked while the reader was a
     * member and still linked after they were removed: `Space::visibleTo()`
     * — an application scope, not RLS — drops it from `spaces`, which is
     * exactly why `only_mine` must not be derived from that list.
     */
    public function test_only_mine_is_false_for_a_private_board_the_reader_lost_access_to(): void
    {
        $personal = $this->spaces->personalFor((int) $this->owner->id);
        $confidential = $this->spaces->create(['name' => 'Confidential'], (int) $this->mate->id);
        $this->spaces->addMember($confidential, (int) $this->owner->id, SpaceMember::ROLE_EDITOR, (int) $this->mate->id);
        $this->access->flush();

        $mine = $this->tasks->create((int) $personal->id, ['title' => 'Cross-team ask'], (int) $this->owner->id);
        app(TaskSpaceLinkService::class)->link($mine, (int) $confidential->id, null, (int) $this->owner->id);

        $this->spaces->removeMember($confidential, (int) $this->owner->id, (int) $this->mate->id);
        $this->access->flush();

        $task = $this->actingAs($this->owner)
            ->getJson('/items/' . $mine->id)
            ->assertStatus(200)
            ->json()['task'];

        // The private board dropped out of the LISTED, visible set...
        $this->assertSame([(int) $personal->id], array_column($task['spaces'], 'id'));
        // ...but `only_mine` still sees the link and answers false.
        $this->assertFalse($task['only_mine']);
    }

    /**
     * Whole-round review, item 4: `onlyMinePayload()` used to check links
     * only, disagreeing with core's own `onlyMine()`
     * (`packages/core/view/drawer.ts`), which also answers false once a
     * follower other than the reader is on the task. The server already
     * knows this synchronously — it must not leave that half to the
     * phone/desktop's own offline hardening.
     */
    public function test_only_mine_is_false_when_a_colleague_follows_it_even_off_personal_only_links(): void
    {
        $personal = $this->spaces->personalFor((int) $this->owner->id);
        $mine = $this->tasks->create((int) $personal->id, ['title' => 'Solo, but Mate follows it'], (int) $this->owner->id);

        $this->tasks->follow($mine, (int) $this->mate->id);

        $task = $this->actingAs($this->owner)
            ->getJson('/items/' . $mine->id)
            ->assertStatus(200)
            ->json()['task'];

        $this->assertFalse($task['only_mine']);
    }

    /** Same disagreement, the assignee half: neither null nor the reader. */
    public function test_only_mine_is_false_when_the_assignee_is_somebody_else(): void
    {
        $personal = $this->spaces->personalFor((int) $this->owner->id);
        $links = app(TaskSpaceLinkService::class);

        // Created on the shared board, where Mate is a real editor and may be
        // assigned; then moved solo — assignment outlives a board's own
        // membership by design (unlink's own docblock).
        $task = $this->tasks->create(
            $this->spaceId,
            ['title' => 'Assigned then moved solo', 'assigned_to' => (int) $this->mate->id],
            (int) $this->owner->id
        );
        $links->link($task, (int) $personal->id, null, (int) $this->owner->id);
        $links->setHome($task, (int) $personal->id, (int) $this->owner->id);
        $links->unlink($task, $this->spaceId, (int) $this->owner->id, true);

        $response = $this->actingAs($this->owner)
            ->getJson('/items/' . $task->id)
            ->assertStatus(200)
            ->json()['task'];

        $this->assertFalse($response['only_mine']);
    }

    /**
     * The board's columns, so the drawer can say which one the task is in and
     * move it to another. Sent with the task because the drawer opens from My
     * Tasks, the calendar and search, where the page could not fetch them.
     *
     * ⚠️ IN BOARD ORDER, and the unsectioned bucket is NOT one of them: it has
     * no row in `task_sections`, and the drawer draws that option itself.
     */
    public function test_the_payload_carries_the_boards_sections_in_order(): void
    {
        $space = Space::find($this->spaceId);

        $doing = $this->spaces->createSection($space, 'Doing', (int) $this->owner->id);
        $done = $this->spaces->createSection($space, 'Done', (int) $this->owner->id, true);

        $sections = $this->payload($this->mate)['task']['sections'];

        $this->assertSame(
            [
                ['id' => (int) $doing->id, 'name' => 'Doing', 'done' => false],
                ['id' => (int) $done->id, 'name' => 'Done', 'done' => true],
            ],
            $sections
        );

        // A task in none of them: the picker's empty option is what says so.
        //
        // ⚠️ ASKED OF THE BOARD ROW, and there is no other place to ask. The
        // payload carried a top-level `section_id` while `tasks` held a mirror
        // of the home board's answer; a task on three boards has three answers
        // and the drawer draws one picker per row.
        $boards = $this->payload($this->mate)['task']['spaces'];
        $this->assertCount(1, $boards);
        $this->assertNull($boards[0]['section_id']);
    }

    /**
     * ⚠️ A SUB-TASK IS SENT NO COLUMNS, however many its board has. It is drawn
     * under its parent in every view, so it gets no picker — and reading a
     * board's sections to hand over a list nobody will draw is a query per
     * drawer open for nothing. The drawer reaches the same answer on its own
     * from `parent`; this is the half that saves the work.
     */
    public function test_a_subtask_is_sent_no_sections(): void
    {
        $space = Space::find($this->spaceId);
        $this->spaces->createSection($space, 'Doing', (int) $this->owner->id);

        $child = $this->tasks->create(
            $this->spaceId,
            ['title' => 'A step', 'parent_task_id' => $this->taskId],
            (int) $this->owner->id
        );

        $payload = $this->actingAs($this->owner)
            ->getJson('/items/' . $child->id)
            ->assertStatus(200)
            ->json()['task'];

        $this->assertNotNull($payload['parent']);
        $this->assertSame([], $payload['sections']);

        // And the parent, on the same board, still gets them.
        $this->assertCount(1, $this->payload($this->owner)['task']['sections']);
    }

    /**
     * A board with no columns sends an empty list, which is what the drawer
     * hides the picker on — a control offering only "No section" can do
     * nothing.
     */
    public function test_a_board_with_no_sections_sends_an_empty_list(): void
    {
        $this->assertSame([], $this->payload($this->owner)['task']['sections']);
    }

    /**
     * Another board's columns are never offered: the list is scoped to the
     * space the task is on, so a picker cannot move a task off its own board.
     * Moving between boards is the separate act in the actions menu.
     */
    public function test_another_boards_sections_are_not_offered(): void
    {
        $other = $this->spaces->create(['name' => 'Elsewhere'], (int) $this->owner->id);
        $this->spaces->createSection($other, 'Theirs', (int) $this->owner->id);
        $mine = $this->spaces->createSection(
            Space::find($this->spaceId),
            'Mine',
            (int) $this->owner->id
        );

        $names = array_column($this->payload($this->owner)['task']['sections'], 'name');

        $this->assertSame(['Mine'], $names);
        $this->assertSame([(int) $mine->id], array_column($this->payload($this->owner)['task']['sections'], 'id'));
    }

    /**
     * What the drawer's picker posts: the same move endpoint dragging uses, so
     * a section change resequences and completes exactly as a drop does.
     *
     * ⚠️ A POSITION LARGER THAN THE COLUMN means the END of it —
     * TaskService::resequence() clamps it — which is what lets the drawer move
     * a task without inventing a place for it in a column it cannot see.
     */
    public function test_the_picker_moves_a_task_to_the_end_of_a_done_column(): void
    {
        $space = Space::find($this->spaceId);
        $done = $this->spaces->createSection($space, 'Done', (int) $this->owner->id, true);

        $this->actingAs($this->mate)
            ->postJson('/items/' . $this->taskId . '/move', [
                'section_id' => (int) $done->id,
                // ⚠️ THIS WAS `position: 100000`, the magic number that meant
                // "the end" before an end could be named. See ReparentRequest.
                'at' => \App\Services\TaskService::AT_END,
            ])
            ->assertStatus(200)
            ->assertJson(['completed' => true]);

        $task = Task::find($this->taskId);
        // ⚠️ WHERE IT SITS IS THE BOARD'S FACT, on the membership row.
        $link = DB::table('space_links')
            ->where('task_id', $this->taskId)
            ->where('space_id', $this->spaceId)
            ->first();

        $this->assertSame((int) $done->id, (int) $link->section_id);
        $this->assertNotNull($task->completed_at);
        // ⚠️ A RANK, WHERE THIS READ A CLAMPED INDEX. `position` is gone from
        // the membership row — "the end of a column" is named rather than
        // counted to now — so what the move owes is a place, and the place is a
        // string the next card can be ordered against.
        $this->assertNotNull($link->rank);
        $this->assertNotSame('', (string) $link->rank);
    }

    /**
     * ⚠️ `assignee` IS FLATTENED, THE SAME WAY `parent`/`space` ALREADY ARE —
     * never the raw `User` row, which carries `email` and `is_superadmin` and
     * is not this drawer's business to hand to anybody who can open the task.
     * The `Person` shape (`id`, `name`, `initials`, `avatar`, `assignee`) is
     * everything the panel draws, and it is `peopleOn()`'s own row for this
     * person — the same one `people[]` already carries — reused here rather
     * than resolved a second time, so the two can never disagree.
     */
    public function test_the_assignee_is_flattened_and_never_the_raw_user_row(): void
    {
        $this->tasks->assign(Task::find($this->taskId), (int) $this->mate->id, (int) $this->owner->id);

        $task = $this->payload($this->owner)['task'];

        $this->assertSame(['id', 'name', 'initials', 'avatar', 'assignee'], array_keys($task['assignee']));
        $this->assertSame((int) $this->mate->id, $task['assignee']['id']);
        $this->assertSame($this->mate->full_name, $task['assignee']['name']);
        $this->assertTrue($task['assignee']['assignee']);

        // The same row `people[]` carries for this person — never a second,
        // independently-resolved answer that could quietly disagree with it.
        $inPeople = collect($task['people'])->firstWhere('assignee', true);
        $this->assertSame($inPeople, $task['assignee']);
    }

    public function test_an_unassigned_task_sends_a_null_assignee(): void
    {
        $this->assertNull($this->payload($this->owner)['task']['assignee']);
    }

    /**
     * ⚠️ `author` IS FLATTENED, THE IDENTICAL DEFECT `assignee` HAD: it is
     * eager-loaded (`comments.author`) and an unflattened comment ships it as
     * the raw `User` row — `email`, `is_superadmin`, the works — to anyone who
     * can open the task. The `PersonRef` shape (`id`, `name`, `initials`,
     * `avatar`) is everything the thread draws, and no more.
     */
    public function test_a_comments_author_is_flattened_and_never_the_raw_user_row(): void
    {
        DB::table('users')->where('id', $this->owner->id)->update(['is_superadmin' => true]);

        $task = Task::find($this->taskId);
        $this->comments->create($task, 'From the owner', (int) $this->owner->id);

        $comment = collect($this->payload($this->mate)['task']['comments'])->first();

        $this->assertSame(['id', 'name', 'initials', 'avatar'], array_keys($comment['author']));
        $this->assertSame((int) $this->owner->id, $comment['author']['id']);
        $this->assertSame($this->owner->full_name, $comment['author']['name']);
        $this->assertArrayNotHasKey('email', $comment['author']);
        $this->assertArrayNotHasKey('is_superadmin', $comment['author']);
    }

    /**
     * ⚠️ THE HANDLE IS THE FALLBACK, THE SAME RULE `peopleOn()` FOLLOWS. A
     * comment's author is resolved through `HostDirectory::users()`, whose
     * `name` is already "full name, or the login handle when it was never
     * filled in" — reading `full_name` off the raw row instead would
     * reintroduce the fallback the server already owns and draw nothing at
     * all for somebody who never set one.
     */
    public function test_a_comment_by_someone_with_no_full_name_is_drawn_under_their_handle(): void
    {
        $scribe = $this->adminWithNoFullName('scribe');
        $this->spaces->addMember(
            Space::find($this->spaceId),
            (int) $scribe->id,
            SpaceMember::ROLE_COMMENTER,
            (int) $this->owner->id
        );
        $this->access->flush();

        $task = Task::find($this->taskId);
        $this->comments->create($task, 'No name on file', (int) $scribe->id);

        $comment = collect($this->payload($this->owner)['task']['comments'])->first();

        $this->assertSame('scribe', $comment['author']['name']);
    }

    /**
     * ⚠️ TWO FINISHED STRINGS, NOT TWO RAW COLUMNS — see the same warning in
     * `TaskController::detailPayload()`'s `$describe` closure. Both the
     * task's own `attachments` and each `comments[].attachments` are
     * SEPARATE relation instances, so this covers both rather than trusting
     * one closure call to have reached the other.
     */
    public function test_an_attachment_carries_a_finished_size_and_a_finished_when(): void
    {
        $when = now();

        DB::table('attachments')->insert([
            'task_id' => $this->taskId,
            'filename' => 'quote.pdf',
            'original_name' => 'quote.pdf',
            'mime_type' => 'application/pdf',
            'size_bytes' => 2_500_000,
            'storage_path' => 'tasks/' . $this->taskId . '/quote.pdf',
            'uploaded_by' => (int) $this->owner->id,
            'created_at' => $when,
        ]);

        $task = Task::find($this->taskId);
        $comment = $this->comments->create($task, 'See attached', (int) $this->owner->id);

        DB::table('attachments')->insert([
            'task_id' => $this->taskId,
            'comment_id' => $comment->id,
            'filename' => 'photo.png',
            'original_name' => 'photo.png',
            'mime_type' => 'image/png',
            'size_bytes' => 900,
            'storage_path' => 'tasks/' . $this->taskId . '/photo.png',
            'uploaded_by' => (int) $this->owner->id,
            'created_at' => $when,
        ]);

        $payload = $this->payload($this->owner)['task'];

        $onTask = collect($payload['attachments'])->firstWhere('original_name', 'quote.pdf');
        $this->assertSame(SpaceFileLister::sizeLabel(2_500_000), $onTask['size_label']);
        $this->assertSame(Formatter::date($when, true), $onTask['when_label']);

        $onComment = collect($payload['comments'])->first()['attachments'][0];
        $this->assertSame('photo.png', $onComment['original_name']);
        $this->assertSame(SpaceFileLister::sizeLabel(900), $onComment['size_label']);
        $this->assertSame(Formatter::date($when, true), $onComment['when_label']);
    }

    /**
     * ⚠️ A SUB-TASK'S DEADLINE ARRIVES SAID, for the same reason the
     * attachment's `size_label`/`when_label` above do — and for one more that
     * is about WHEN rather than about who. The React panel's own words come
     * from `web/dueLabel.ts`, which rides the drawer bundle behind fourteen
     * sequentially-awaited dynamic imports, so a row due yesterday painted as
     * "2026-09-07" in ordinary ink and only a few hundred milliseconds later
     * became "Yesterday" in `--brick`. `DateCell.tsx` states the rule the rest
     * of the product already follows -- *"`said` arrives finished --
     * `DueLabel::forDate()` on the first paint"* -- which is how
     * `HomeScreen::taskRows()` and `SearchScreen` have always sent one.
     *
     * ⚠️ MEASURED AGAINST `HostClock`, never `Carbon::today()`. "Is this late"
     * and "does this say Yesterday" are both questions about a person's
     * midnight; `APP_TIMEZONE` is the STORAGE zone.
     */
    public function test_a_subtask_carries_a_finished_due_label_and_its_own_lateness(): void
    {
        $now = \Illuminate\Support\Carbon::instance(app(HostClock::class)->nowFor((int) $this->owner->id));

        $late = $this->subtask('Chase the printer');
        $late->update(['due_date' => $now->copy()->subDay()->format('Y-m-d')]);

        $soon = $this->subtask('Book the room');
        $soon->update(['due_date' => $now->copy()->format('Y-m-d')]);

        $undated = $this->subtask('Someday');

        // ⚠️ FINISHED LAST WEEK IS FINISHED, NOT OWED — the row's OWN
        // completion, exactly as the browser's `overdue()` reads it
        // (`date-field.js:52-67`).
        $done = $this->subtask('Already handled');
        $done->update(['due_date' => $now->copy()->subDays(3)->format('Y-m-d'), 'completed_at' => $now]);

        $rows = collect($this->payload($this->owner)['task']['subtasks'])->keyBy('title');

        $this->assertSame(__('app.when_yesterday'), $rows['Chase the printer']['due_said']);
        $this->assertTrue($rows['Chase the printer']['due_overdue']);

        $this->assertSame(__('app.when_today'), $rows['Book the room']['due_said']);
        $this->assertFalse($rows['Book the room']['due_overdue']);

        // ⚠️ EMPTY, NOT A DASH — `DueLabel::for()`'s own contract: "a caller
        // with nothing to say says nothing".
        $this->assertSame('', $rows['Someday']['due_said']);
        $this->assertFalse($rows['Someday']['due_overdue']);

        $this->assertSame(
            DueLabel::for($now->copy()->subDays(3)->format('Y-m-d'), $now),
            $rows['Already handled']['due_said']
        );
        $this->assertFalse($rows['Already handled']['due_overdue']);
    }

    /**
     * ⚠️ THE THREAD'S OWN DAY, FINISHED HERE. A browser deriving it from the
     * raw `created_at` would be a second opinion about the reader's zone --
     * the same rule the attachment's `when_label` two tests up is drawn by.
     */
    public function test_a_comment_carries_a_finished_when_label(): void
    {
        $task = Task::find($this->taskId);
        $this->comments->create($task, 'Looks good', (int) $this->owner->id);

        $comment = collect($this->payload($this->owner)['task']['comments'])->first();

        $this->assertArrayHasKey('when_label', $comment);
        $this->assertNotSame('', $comment['when_label']);
        $this->assertSame(
            Formatter::date($comment['created_at'], true),
            $comment['when_label']
        );
    }

    /**
     * ⚠️ THE EDITOR'S CHROME IS PROPS NOW, NOT RENDERED BLADE. The nodes are
     * built in the browser by `resources/js/web/rich/chrome.ts`, so what
     * travels is this box's own arguments — and they can be asserted whole
     * rather than by substring, which is what the `markup` string forced.
     *
     * ⚠️ `uploads` IS A REAL BOOLEAN NOW, NEVER OMITTED — unlike `richHtml`
     * below, which genuinely is absent. `TaskController::detailPayload()`
     * sets it from `$viewerCanComment` on every request, so `$this->owner`
     * (who can both edit and comment) sees `true` here; see
     * {@see self::test_uploads_is_false_for_a_reader_who_may_not_comment()}
     * for the other side, and this key's own PHP-side comment for why the
     * value is the SAME `canCommentTask()` call `TaskAttachmentService::
     * store()` authorises an upload with, not a second, independent one.
     *
     * ⚠️ AND A `false` VALUE IS READ AS OFF ON THE WIRE, NOT AS A CRASH.
     * `chrome.ts` reads `spec.uploads === true`; the browser then emits
     * `data-rich-uploads` as a BARE attribute or not at all, because
     * `editor.ts` asks `hasAttribute()` and would read the string `"false"`
     * as a yes if the flag were ever serialised that way — it never is,
     * `uploads` here is a genuine boolean, not a string.
     */
    public function test_the_payload_carries_the_description_editors_chrome(): void
    {
        $editor = $this->payload($this->owner)['task']['description_editor'];

        $this->assertSame(['boxId', 'valueId', 'chrome'], array_keys($editor));
        $this->assertSame('task-' . $this->taskId . '-description-box', $editor['boxId']);
        $this->assertSame('task-' . $this->taskId . '-description-body', $editor['valueId']);

        $this->assertSame([
            'box' => $editor['boxId'],
            'value' => $editor['valueId'],
            'placeholder' => __('app.description_placeholder'),
            'label' => __('app.description'),
            // Mentions and task links, matching `task-detail.blade.php:745-779`.
            'mentions' => true,
            'taskLinks' => true,
            // ⚠️ FIX BATCH V6 — `subtasks` was turned on once
            // `taskRichEditor.ts` had something to answer `tasks:rich-subtask`
            // with (`TaskSurface.tsx`'s own `onSubtaskFromDescription`).
            'subtasks' => true,
            // ⚠️ FILE UPLOADS BACK — `taskRichEditor.ts` now answers
            // `tasks:rich-upload` for this box. `true` for the owner, who
            // can comment (and therefore attach).
            'uploads' => true,
            'rows' => 5,
        ], $editor['chrome']);
    }

    /**
     * ⚠️ THE FORTY WORDS RIDE ONCE, BESIDE THE TASK, AND THAT IS THE WHOLE
     * REASON THIS EXISTS. All three boxes on a task say the same forty; three
     * copies on the wire are three copies that can only ever agree.
     *
     * ⚠️ AND THEY CANNOT BE LOOKED UP IN THE BROWSER AT ALL. Every one of them
     * is a ROOT-group key in `lang/{locale}/app.php`, while `lang:js` only
     * emits the `js` group — so asking the browser's translator for one of
     * them would render the KEY, in a tooltip, in production. A regression here
     * looks like a menu labelled with its own keys, and (worse) a `/` menu
     * that filters on them.
     */
    public function test_the_payload_carries_the_editors_words_once_for_every_box(): void
    {
        $payload = $this->payload($this->owner);

        $this->assertSame(['labels'], array_keys($payload['rich_editor']));
        $this->assertSame(RichEditorChrome::labels(), $payload['rich_editor']['labels']);

        $labels = $payload['rich_editor']['labels'];

        $this->assertCount(57, $labels);
        $this->assertSame(__('app.md_bold'), $labels['bold']);
        $this->assertSame(__('app.md_table'), $labels['table']);
        $this->assertSame(__('app.note_postit'), $labels['notePostIt']);

        foreach ($labels as $name => $word) {
            $this->assertIsString($word, $name . ' is not a resolved string');
            $this->assertNotSame('', $word, $name . ' is empty');
            // A key that resolved to itself is a key that is not in `lang/`.
            $this->assertStringNotContainsString('app.', $word, $name . ' rendered as its own key');
        }

        // The words are NOT repeated on any of the three boxes.
        foreach (['description_editor', 'comment_composer', 'comment_editor'] as $box) {
            $this->assertArrayNotHasKey('labels', $payload['task'][$box]['chrome']);
        }
    }

    /**
     * ⚠️ `richHtml` IS NEVER PASSED — `NotesScreen::pane()`'s own rule,
     * restated for this screen: the chrome is seeded EMPTY, and the task's own
     * body rides separately as `description`, already on the wire.
     *
     * ⚠️ FIXER ROUND — THIS USED TO ALSO ASSERT `glitterball` (the seeded
     * word) WAS ABSENT FROM `json_encode($chrome)`, AND THAT ASSERTION IS
     * GONE, ON PURPOSE. It proved something real once, when `chrome` was the
     * partial's RENDERED MARKUP — a string the description's own HTML could
     * have been interpolated into by mistake. Since `e67ddb8c` `chrome` is
     * `RichEditorSpec`, a plain `array<string, string|bool|int>` of
     * `box`/`value`/`placeholder`/`label`/`mentions`/`taskLinks`/`subtasks`/
     * `rows` — none of which is ever built from the task's own text — so no
     * value the fixture below could set would ever make that assertion fail;
     * it was passing for free. The split it used to prove is now proved two
     * other ways: `assertArrayNotHasKey('richHtml', …)` right below names the
     * one field that COULD carry prose and confirms it is absent, and
     * {@see self::test_the_payload_carries_the_description_editors_chrome()}
     * pins `chrome`'s entire key set with `assertSame`, so a future field
     * added to carry a body would fail THAT test's exact-array comparison
     * before it ever reached here.
     */
    public function test_the_description_editors_chrome_carries_no_seeded_body(): void
    {
        $this->tasks->update(
            Task::find($this->taskId),
            ['description' => 'Rent a **glitterball** for the party.'],
            (int) $this->owner->id
        );

        $task = $this->payload($this->owner)['task'];

        $this->assertArrayNotHasKey('richHtml', $task['description_editor']['chrome']);
        $this->assertStringContainsString('glitterball', $task['description']);
    }

    /**
     * ⚠️ THE FLAG IS WHAT KEEPS AN OLD TAB SAFE. Its JS seeds the editor from
     * `description_html`; a payload without it seeds an empty box and the next
     * blur saves that over the description. So HTML stays on a plain fetch and
     * goes only when the caller says `?prose=1` — and the Inertia page never
     * carries it.
     */
    public function test_html_rides_only_a_fetch_without_the_prose_flag(): void
    {
        $this->tasks->update(Task::find($this->taskId), ['description' => 'Rent a **glitterball**.'], (int) $this->owner->id);
        $this->comments->create(Task::find($this->taskId), 'A *remark*', (int) $this->owner->id);

        $plain = $this->actingAs($this->owner)->getJson('/items/' . $this->taskId)->json('task');

        $this->assertStringContainsString('<strong>glitterball</strong>', $plain['description_html']);
        $this->assertStringContainsString('<em>remark</em>', $plain['comments'][0]['body_html']);

        $flagged = $this->actingAs($this->owner)->getJson('/items/' . $this->taskId . '?prose=1')->json('task');

        $this->assertArrayNotHasKey('description_html', $flagged);
        $this->assertArrayNotHasKey('body_html', $flagged['comments'][0]);
        $this->assertSame('A *remark*', $flagged['comments'][0]['body']);
        $this->assertArrayHasKey('prose', $plain);

        $this->actingAs($this->owner)->get('/t/' . $this->taskId)->assertStatus(200)
            ->assertInertia(function ($page) {
                $task = $page->toArray()['props']['task'];
                $this->assertArrayNotHasKey('description_html', $task);
                $this->assertArrayNotHasKey('body_html', $task['comments'][0]);
                $this->assertArrayHasKey('prose', $task);
            });
    }

    /**
     * ⚠️ ONE `prose` FOR THE DESCRIPTION AND THE COMMENTS, and a comment is
     * where a stranger can be named: `<@id>` of somebody this reader shares no
     * workspace with must not come back with a name.
     */
    public function test_a_strangers_mention_in_a_comment_is_absent_from_prose_people(): void
    {
        $stranger = (int) DB::table('users')->insertGetId([
            'username' => 'rival',
            'email' => 'rival@example.test',
            'full_name' => 'Rival Stranger',
        ]);
        $this->access->flush();
        $this->comments->create(
            Task::find($this->taskId),
            "Hi <@{$this->mate->id}> and <@{$stranger}>",
            (int) $this->owner->id
        );
        app()->forgetInstance(\App\Services\MentionNames::class);

        $people = $this->actingAs($this->owner)
            ->getJson('/items/' . $this->taskId . '?prose=1')
            ->json('task.prose.people');

        $this->assertArrayNotHasKey((string) $stranger, $people);
        $this->assertStringNotContainsString('Rival', json_encode($people));
    }

    public function test_the_payload_carries_the_comment_composers_chrome(): void
    {
        $composer = $this->payload($this->owner)['task']['comment_composer'];

        $this->assertSame(['boxId', 'valueId', 'chrome'], array_keys($composer));
        $this->assertSame('task-' . $this->taskId . '-comment-box', $composer['boxId']);
        $this->assertSame('task-' . $this->taskId . '-comment-body', $composer['valueId']);

        $this->assertSame([
            'box' => $composer['boxId'],
            'value' => $composer['valueId'],
            'placeholder' => __('app.write_comment'),
            'label' => __('app.comments'),
            'mentions' => true,
            'taskLinks' => true,
            // The compact bar — a comment box is one line at rest.
            'compact' => true,
            // ⚠️ FILE UPLOADS BACK — see the description editor's own note.
            // This box is unmounted outright for a reader it would be
            // `false` for (`CommentComposer`'s own `if (props.disabled)
            // return null`), so in practice this is always `true` — but the
            // payload still answers the question honestly rather than
            // relying on that.
            'uploads' => true,
            'rows' => 5,
        ], $composer['chrome']);
    }

    /**
     * ⚠️ FIX BATCH V5c — THE THIRD ISLAND, BESIDE `description_editor` AND
     * `comment_composer`.
     */
    public function test_the_payload_carries_the_comment_editors_chrome(): void
    {
        $editor = $this->payload($this->owner)['task']['comment_editor'];

        $this->assertSame(['boxId', 'valueId', 'chrome'], array_keys($editor));
        $this->assertSame('task-' . $this->taskId . '-comment-edit-box', $editor['boxId']);
        $this->assertSame('task-' . $this->taskId . '-comment-edit-body', $editor['valueId']);

        $this->assertSame([
            'box' => $editor['boxId'],
            'value' => $editor['valueId'],
            'placeholder' => __('app.write_comment'),
            'label' => __('app.edit_comment'),
            'mentions' => true,
            'taskLinks' => true,
            'compact' => true,
            // ⚠️ THREE, NOT THE COMPOSER'S FIVE. An edit opens INSIDE a row
            // that is already on screen.
            'rows' => 3,
            // ⚠️ FILE UPLOADS BACK — matching `comment_composer` above, now
            // that `taskRichEditor.ts` answers `tasks:rich-upload` for this
            // box too.
            'uploads' => true,
        ], $editor['chrome']);
    }

    /**
     * ⚠️ THE PERMISSION GATE ITSELF, ACROSS ALL THREE BOXES AT ONCE.
     * `TaskAttachmentService::store()` authorises an upload with
     * `canCommentTask()` — commenter role, never editor — and
     * `TaskController::detailPayload()`'s own `$viewerCanComment` is that
     * SAME call, so a VIEWER (who can read the task but not comment on it,
     * matching {@see self::test_a_viewer_may_neither_pin_nor_react()}'s own
     * fixture) must see `uploads` come back `false` on every one of the
     * three boxes — never merely absent, and never `true` on the strength of
     * `viewer_can_edit`, which this reader also lacks but which is not the
     * fact this flag answers to.
     */
    public function test_uploads_is_false_for_a_reader_who_may_not_comment(): void
    {
        $watcher = $this->admin('watcher');
        $this->spaces->addMember(
            Space::find($this->spaceId),
            (int) $watcher->id,
            SpaceMember::ROLE_VIEWER,
            (int) $this->owner->id
        );
        $this->access->flush();

        $task = $this->payload($watcher)['task'];

        $this->assertFalse($task['viewer_can_comment']);
        $this->assertFalse($task['description_editor']['chrome']['uploads']);
        $this->assertFalse($task['comment_editor']['chrome']['uploads']);

        // ⚠️ `comment_composer` TOO, EVEN THOUGH THE REACT CONTAINER NEVER
        // MOUNTS ITS BOX FOR THIS READER (`CommentComposer`'s own
        // `disabled={!task.viewer_can_comment}` returns `null`). The payload
        // itself must still answer honestly — a second consumer of this
        // JSON that did not share the React container's own gate would
        // otherwise be lied to.
        $this->assertFalse($task['comment_composer']['chrome']['uploads']);
    }

    /**
     * ⚠️ SCOPED TO THE TASK, NOT THE VANILLA'S BARE `tasks-drawer-…` IDS — see
     * `TaskController::detailPayload()`'s own note on why: an Inertia host
     * can show two different tasks' description boxes on one page at once
     * (the task's own page plus a panel over it), which the Blade drawer's
     * "never two of these on one page" invariant never had to survive.
     */
    public function test_two_tasks_own_boxes_never_share_an_id(): void
    {
        $other = (int) $this->tasks->create($this->spaceId, ['title' => 'Chairs'], (int) $this->owner->id)->id;

        $first = $this->payload($this->owner)['task'];
        $second = $this->actingAs($this->owner)
            ->getJson('/items/' . $other)
            ->assertStatus(200)
            ->json()['task'];

        $this->assertNotSame($first['description_editor']['boxId'], $second['description_editor']['boxId']);
        $this->assertNotSame($first['comment_composer']['boxId'], $second['comment_composer']['boxId']);
        $this->assertNotSame($first['comment_editor']['boxId'], $second['comment_editor']['boxId']);
    }

    /**
     * @param User $as
     * @return array<string, mixed>
     */
    /**
     * A direct child of the task under test.
     *
     * @param string $title
     * @return Task
     */
    private function subtask(string $title): Task
    {
        return $this->tasks->create(
            $this->spaceId,
            ['title' => $title, 'parent_task_id' => $this->taskId],
            (int) $this->owner->id
        );
    }

    private function payload(User $as): array
    {
        return $this->actingAs($as)
            ->getJson('/items/' . $this->taskId)
            ->assertStatus(200)
            ->json();
    }

    private function buildSchema(): void
    {
        // Nothing to build: the baseline migration owns the schema, and
        // Tests\TestCase runs it once per suite. This method used to
        // assemble the tables by requiring migration files by name.
        \App\Support\Settings::clearCache();
    }

    /**
     * @param string $name
     * @return User
     */
    private function admin(string $name): User
    {
        $id = (int) DB::table('users')->insertGetId([
            'username' => $name,
            'email' => $name . '@example.test',
            'full_name' => ucfirst($name),
        ]);

        DB::table('tenant_users')->insertOrIgnore([
            'tenant_id' => self::TENANT,
            'user_id' => $id,
            'role' => 'member',
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        return User::findOrFail($id);
    }

    /**
     * A person with a login handle and nothing else — no `full_name` ever
     * set, which is the ordinary state for an account nobody has finished
     * setting up.
     *
     * @param string $username
     * @return User
     */
    private function adminWithNoFullName(string $username): User
    {
        $id = (int) DB::table('users')->insertGetId([
            'username' => $username,
            'email' => $username . '@example.test',
            'full_name' => null,
        ]);

        DB::table('tenant_users')->insertOrIgnore([
            'tenant_id' => self::TENANT,
            'user_id' => $id,
            'role' => 'member',
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        return User::findOrFail($id);
    }
}
