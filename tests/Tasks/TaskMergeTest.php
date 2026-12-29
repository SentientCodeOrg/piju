<?php

namespace SentientOS\Tests\Tasks;

use App\Models\User;
use App\Models\Task;
use App\Models\Activity;
use App\Models\Space;
use App\Models\SpaceMember;
use App\Services\TaskAccessService;
use App\Services\TaskDependencyService;
use App\Services\TaskEventRecorder;
use App\Services\TaskMergeService;
use App\Services\TaskNotifier;
use App\Services\TaskService;
use App\Services\TaskSpaceLinkService;
use App\Services\TaskSpaceService;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Tests\TestCase;

/**
 * Folding one task into another.
 *
 * ⚠️ WHAT THIS FILE IS REALLY GUARDING IS THE LOSS SIDE. A merge that drops a
 * comment, a file, an hour or a sub-task is worse than no merge at all, and it
 * fails silently — the reader confirmed a dialog, the panel refreshed, and the
 * thread is simply not there any more. So the moves are asserted by counting
 * what is on the survivor afterwards, never by trusting the tally the service
 * hands back.
 *
 * ⚠️ AND THE UNIQUE KEYS. Six of the thirteen tables carrying a task id have
 * one on it, so every union has a collision case — a follower who follows both,
 * a label on both, a space both are on — and each of them is a duplicate-key
 * error rather than a no-op if the merge repoints instead of inserting.
 *
 * Run with:
 *   docker exec -e DB_CONNECTION=sqlite -e DB_DATABASE=:memory: sentient-os-app \
 *     php vendor/bin/phpunit tests/Tasks/TaskMergeTest.php
 */
final class TaskMergeTest extends TestCase
{
    private const MIGRATIONS = [
        '2026_08_17_153236_create_task_teams_and_spaces',
        '2026_08_17_155804_create_task_sections_and_tasks',
        '2026_08_23_120000_create_task_space_links',
        '2026_08_23_150000_drop_section_and_position_from_tasks',
        '2026_08_18_210000_add_project_activity_to_tasks',
        '2026_08_18_214500_create_task_time_entries',
        '2026_08_18_165746_add_type_and_approval_to_tasks',
        '2026_08_18_165747_create_task_custom_field_tables',
        '2026_08_18_203900_add_personal_admin_to_task_spaces',
        '2026_08_17_172540_create_task_collaboration_tables',
        '2026_08_31_120000_add_space_id_to_task_events',
        '2026_08_31_140000_allow_board_rows_in_task_events',
        '2026_08_24_082314_add_comment_id_to_task_attachments',
        '2026_08_18_103730_create_task_notifications_table',
        // ⚠️ BOTH OF THESE, though neither is touched by most of the file. The
        // merge asks `task_dependencies` what it has to re-draw and
        // `task_recurrences` whether a rule is about to stop, so a fixture
        // without them makes every test here a 500 rather than a red assertion.
        '2026_08_23_065133_create_task_dependencies',
        '2026_08_18_144405_create_task_recurrences_table',
        // Turns every `user_id` above into `user_id`. Its POSITION here does
        // not matter — buildSchema() runs it last whatever the order.
        '2026_09_01_092000_rename_task_admin_columns_to_user',
    ];

    private TaskAccessService $access;
    private TaskSpaceService $spaces;
    private TaskService $tasks;
    private TaskMergeService $merges;

    private User $owner;
    private User $mate;
    private User $viewer;
    private User $outsider;
    private int $spaceId = 0;
    private int $keepId = 0;
    private int $dupeId = 0;

    protected function setUp(): void
    {
        parent::setUp();


        $this->buildSchema();

        $this->access = app(TaskAccessService::class);
        $this->access->flush();
        $this->spaces = new TaskSpaceService($this->access, new TaskNotifier($this->access));
        $this->tasks = new TaskService($this->access, new TaskEventRecorder(), new TaskNotifier($this->access));
        $this->merges = new TaskMergeService($this->access, new TaskEventRecorder());

        $this->owner = $this->admin('owner');
        $this->mate = $this->admin('mate');
        $this->viewer = $this->admin('viewer');
        $this->outsider = $this->admin('outsider');
        $this->access->flush();

        $this->spaceId = (int) $this->spaces->create(['name' => 'Ops'], (int) $this->owner->id)->id;

        $this->spaces->addMember(
            Space::find($this->spaceId),
            (int) $this->mate->id,
            SpaceMember::ROLE_EDITOR,
            (int) $this->owner->id
        );
        $this->spaces->addMember(
            Space::find($this->spaceId),
            (int) $this->viewer->id,
            SpaceMember::ROLE_VIEWER,
            (int) $this->owner->id
        );
        $this->access->flush();

        $this->keepId = (int) $this->tasks->create($this->spaceId, ['title' => 'Audit'], (int) $this->owner->id)->id;
        $this->dupeId = (int) $this->tasks->create($this->spaceId, ['title' => 'Do the audit'], (int) $this->owner->id)->id;
    }

    // ── what moves ───────────────────────────────────────────────────────────

    /**
     * The thread is the reason the feature exists. Counted on the survivor,
     * not read off the tally the service returned.
     */
    public function test_the_conversation_moves(): void
    {
        DB::table('comments')->insert([
            ['task_id' => $this->dupeId, 'user_id' => (int) $this->mate->id, 'body' => 'Started this', 'created_at' => now()],
            ['task_id' => $this->dupeId, 'user_id' => (int) $this->owner->id, 'body' => 'Nearly done', 'created_at' => now()],
        ]);

        $this->mergeThem();

        $this->assertSame(2, DB::table('comments')->where('task_id', $this->keepId)->count());
        $this->assertSame(0, DB::table('comments')->where('task_id', $this->dupeId)->count());
    }

    public function test_the_hours_move(): void
    {
        DB::table('time_entries')->insert([
            'task_id' => $this->dupeId,
            'user_id' => (int) $this->mate->id,
            'minutes' => 240,
            'entry_date' => '2026-08-20',
            'created_at' => now(),
        ]);

        $moved = $this->mergeThem();

        $this->assertSame(240, $moved['minutes']);
        $this->assertSame(
            240,
            (int) DB::table('time_entries')->where('task_id', $this->keepId)->sum('minutes')
        );
    }

    /**
     * ⚠️ THE CHILDREN MOVE BEFORE THE DELETE, which is the whole reason the
     * order in merge() is fixed: delete() takes the remaining subtree to the
     * bin, so a child still under the absorbed task at that moment is a child
     * nobody sees again.
     */
    public function test_the_sub_tasks_move_and_are_not_binned(): void
    {
        $child = (int) $this->tasks->create(
            $this->spaceId,
            ['title' => 'Collect receipts', 'parent_task_id' => $this->dupeId],
            (int) $this->owner->id
        )->id;

        $this->mergeThem();

        $moved = Task::withTrashed()->find($child);

        $this->assertSame($this->keepId, (int) $moved->parent_task_id);
        $this->assertNull($moved->deleted_at, 'the sub-task went to the bin with its old parent');
    }

    /**
     * ⚠️ A UNIQUE KEY ON (task_id, user_id), so somebody following both is the
     * case that breaks an implementation that repoints rows.
     */
    public function test_followers_are_unioned_not_repointed(): void
    {
        $this->tasks->follow(Task::find($this->keepId), (int) $this->mate->id);
        $this->tasks->follow(Task::find($this->dupeId), (int) $this->mate->id);
        $this->tasks->follow(Task::find($this->dupeId), (int) $this->viewer->id);

        $this->mergeThem();

        $on = DB::table('followers')->where('task_id', $this->keepId)->pluck('user_id')->all();

        $this->assertContains((int) $this->mate->id, $on);
        $this->assertContains((int) $this->viewer->id, $on);
        $this->assertSame(count(array_unique($on)), count($on), 'a follower was written twice');
    }

    /**
     * ⚠️ THE SURVIVOR WINS EVERY CONFLICT, silently and on purpose: the reader
     * chose which task to keep, and overwriting an answer they can see with one
     * from a task that is about to vanish is the merge deciding for them.
     */
    public function test_the_survivors_own_field_answer_is_not_overwritten(): void
    {
        $fieldId = (int) DB::table('field_definitions')->insertGetId([
            'space_id' => $this->spaceId,
            'name' => 'Budget line',
            'type' => 'text',
            'created_at' => now(),
        ]);

        DB::table('field_values')->insert([
            ['task_id' => $this->keepId, 'field_id' => $fieldId, 'value' => 'kept', 'updated_at' => now()],
            ['task_id' => $this->dupeId, 'field_id' => $fieldId, 'value' => 'absorbed', 'updated_at' => now()],
        ]);

        $this->mergeThem();

        $this->assertSame(
            'kept',
            DB::table('field_values')
                ->where('task_id', $this->keepId)
                ->where('field_id', $fieldId)
                ->value('value')
        );
    }

    public function test_a_field_the_survivor_never_answered_comes_across(): void
    {
        $fieldId = (int) DB::table('field_definitions')->insertGetId([
            'space_id' => $this->spaceId,
            'name' => 'Budget line',
            'type' => 'text',
            'created_at' => now(),
        ]);

        DB::table('field_values')->insert([
            'task_id' => $this->dupeId, 'field_id' => $fieldId, 'value' => 'absorbed', 'updated_at' => now(),
        ]);

        $this->mergeThem();

        $this->assertSame(
            'absorbed',
            DB::table('field_values')
                ->where('task_id', $this->keepId)
                ->where('field_id', $fieldId)
                ->value('value')
        );
    }

    /**
     * ⚠️ UNIONED FIRST, and that ordering is what lets the dependency step
     * below succeed at all — a link is refused between tasks sharing no space.
     */
    public function test_the_survivor_lands_on_the_absorbed_tasks_spaces(): void
    {
        $other = (int) $this->spaces->create(['name' => 'Comms'], (int) $this->owner->id)->id;
        $this->access->flush();

        app(TaskSpaceLinkService::class)
            ->link(Task::find($this->dupeId), $other, null, (int) $this->owner->id);

        $this->mergeThem();

        $this->assertContains(
            $other,
            app(TaskSpaceLinkService::class)->linkedSpaceIds($this->keepId)
        );
    }

    /**
     * The survivor stays where the reader was looking at it. A merge that moved
     * it to the absorbed task's space would take it out of the list they had
     * open.
     */
    public function test_the_survivors_home_space_does_not_move(): void
    {
        $other = (int) $this->spaces->create(['name' => 'Comms'], (int) $this->owner->id)->id;
        $this->access->flush();

        app(TaskSpaceLinkService::class)
            ->link(Task::find($this->dupeId), $other, null, (int) $this->owner->id);

        $this->mergeThem();

        $this->assertSame($this->spaceId, (int) Task::find($this->keepId)->space_id);
    }

    // ── dependencies ─────────────────────────────────────────────────────────

    public function test_a_blocker_of_the_absorbed_task_becomes_a_blocker_of_the_survivor(): void
    {
        $blocker = (int) $this->tasks->create($this->spaceId, ['title' => 'Bank export'], (int) $this->owner->id)->id;

        app(TaskDependencyService::class)
            ->link(Task::find($this->dupeId), Task::find($blocker), (int) $this->owner->id);

        $this->mergeThem();

        $this->assertSame(
            [$blocker],
            array_column(
                app(TaskDependencyService::class)->linksFor(Task::find($this->keepId))['blocked_by'],
                'id'
            )
        );
    }

    /**
     * ⚠️ TWO LINKS THAT DESCRIBED ONE FACT NOW DESCRIBE ONE. A task waiting for
     * the absorbed one becomes a task waiting for itself, which cannot be
     * written — and that is not an error in the merge. It is counted and
     * reported rather than swallowed or raised.
     */
    public function test_a_link_between_the_two_is_dropped_and_counted(): void
    {
        app(TaskDependencyService::class)
            ->link(Task::find($this->dupeId), Task::find($this->keepId), (int) $this->owner->id);

        $moved = $this->mergeThem();

        $this->assertSame(1, $moved['dependencies_dropped']);
        $this->assertSame(
            ['blocked_by' => [], 'blocking' => []],
            app(TaskDependencyService::class)->linksFor(Task::find($this->keepId))
        );
    }

    // ── what stays behind ────────────────────────────────────────────────────

    /**
     * ⚠️ THE ABSORBED TASK KEEPS ITS OWN HISTORY and goes to the bin holding
     * it. An event is a statement about a task at a time; moving "created this"
     * onto a task somebody else created is a claim the timeline cannot qualify.
     */
    public function test_the_absorbed_tasks_activity_stays_with_it(): void
    {
        $before = Activity::where('task_id', $this->dupeId)->count();

        $this->assertGreaterThan(0, $before, 'fixture: creating a task records an event');

        $this->mergeThem();

        $this->assertSame($before, Activity::where('task_id', $this->dupeId)->count());
    }

    /**
     * And the survivor gets the one row that is a true statement about it,
     * carrying the title — the task it names is in the bin from the moment this
     * is written — and the counts.
     */
    public function test_the_survivor_records_the_merge_with_its_counts(): void
    {
        DB::table('comments')->insert([
            'task_id' => $this->dupeId, 'user_id' => (int) $this->mate->id, 'body' => 'Hello', 'created_at' => now(),
        ]);

        $this->mergeThem();

        $event = Activity::where('task_id', $this->keepId)
            ->where('event_type', Activity::TYPE_MERGED)
            ->firstOrFail();

        $this->assertSame('Do the audit', $event->payload['title']);
        $this->assertSame($this->dupeId, $event->payload['task_id']);
        $this->assertSame(1, $event->payload['moved']['comments']);
    }

    public function test_the_absorbed_task_goes_to_the_bin_not_the_void(): void
    {
        $this->mergeThem();

        $this->assertNull(Task::find($this->dupeId));
        $this->assertNotNull(Task::withTrashed()->find($this->dupeId)->deleted_at);
    }

    // ── refusals ─────────────────────────────────────────────────────────────

    public function test_it_refuses_to_merge_a_task_with_itself(): void
    {
        $this->actingAs($this->owner)
            ->postJson($this->url($this->keepId), ['from_task_id' => $this->keepId])
            ->assertStatus(422);
    }

    public function test_it_refuses_a_task_that_is_already_in_the_bin(): void
    {
        $this->tasks->delete(Task::find($this->dupeId), (int) $this->owner->id);

        // Gone from the visibility scope entirely, so the route answers 404
        // before the rule is ever asked — which is the same refusal from the
        // reader's side and a stricter one from the server's.
        $this->actingAs($this->owner)
            ->postJson($this->url($this->keepId), ['from_task_id' => $this->dupeId])
            ->assertStatus(404);
    }

    /**
     * ⚠️ EITHER DIRECTION. Absorbing an ancestor re-parents the survivor onto
     * itself; absorbing a descendant bins a task whose children are being moved
     * onto the survivor in the same breath.
     */
    public function test_it_refuses_a_parent_and_its_own_sub_task(): void
    {
        $child = (int) $this->tasks->create(
            $this->spaceId,
            ['title' => 'Collect receipts', 'parent_task_id' => $this->keepId],
            (int) $this->owner->id
        )->id;

        $this->actingAs($this->owner)
            ->postJson($this->url($this->keepId), ['from_task_id' => $child])
            ->assertStatus(422);

        $this->actingAs($this->owner)
            ->postJson($this->url($child), ['from_task_id' => $this->keepId])
            ->assertStatus(422);
    }

    /**
     * ⚠️ EDIT ON BOTH. One of them is about to be emptied and the other is
     * about to inherit a stranger's thread; being able to edit the one you have
     * open is not consent to either.
     */
    public function test_a_viewer_may_not_merge(): void
    {
        $this->actingAs($this->viewer)
            ->postJson($this->url($this->keepId), ['from_task_id' => $this->dupeId])
            ->assertStatus(403);

        $this->assertNotNull(Task::find($this->dupeId));
    }

    public function test_a_task_the_reader_cannot_see_is_a_404(): void
    {
        $this->actingAs($this->outsider)
            ->postJson($this->url($this->keepId), ['from_task_id' => $this->dupeId])
            ->assertStatus(404);
    }

    /**
     * ⚠️ CONDITIONAL, and the condition is the point: a sub-task cannot cross a
     * space, so children cannot follow their parent onto a survivor that lives
     * elsewhere. Two CHILDLESS tasks merge across spaces perfectly well, which
     * the test below proves — so the refusal costs nothing it did not have to.
     */
    public function test_it_refuses_a_cross_space_merge_only_when_there_are_sub_tasks(): void
    {
        $other = (int) $this->spaces->create(['name' => 'Comms'], (int) $this->owner->id)->id;
        $this->access->flush();

        $far = (int) $this->tasks->create($other, ['title' => 'Audit again'], (int) $this->owner->id)->id;

        $this->tasks->create(
            $other,
            ['title' => 'Collect receipts', 'parent_task_id' => $far],
            (int) $this->owner->id
        );

        $this->actingAs($this->owner)
            ->postJson($this->url($this->keepId), ['from_task_id' => $far])
            ->assertStatus(422);
    }

    public function test_two_childless_tasks_merge_across_spaces(): void
    {
        $other = (int) $this->spaces->create(['name' => 'Comms'], (int) $this->owner->id)->id;
        $this->access->flush();

        $far = (int) $this->tasks->create($other, ['title' => 'Audit again'], (int) $this->owner->id)->id;

        $this->actingAs($this->owner)
            ->postJson($this->url($this->keepId), ['from_task_id' => $far])
            ->assertStatus(200);

        $this->assertNull(Task::find($far));
    }

    // ── the preview ──────────────────────────────────────────────────────────

    /**
     * The dialog's numbers, and it must not have written any of them.
     */
    public function test_the_preview_counts_without_merging(): void
    {
        DB::table('comments')->insert([
            'task_id' => $this->dupeId, 'user_id' => (int) $this->mate->id, 'body' => 'Hello', 'created_at' => now(),
        ]);

        $body = $this->actingAs($this->owner)
            ->getJson('/items/' . $this->keepId . '/merge-preview?from=' . $this->dupeId)
            ->assertStatus(200)
            ->json();

        $this->assertSame(1, $body['moved']['comments']);
        $this->assertSame('Audit', $body['survivor']);
        $this->assertSame('Do the audit', $body['absorbed']);

        $this->assertNotNull(Task::find($this->dupeId), 'the preview merged something');
        $this->assertSame(0, DB::table('comments')->where('task_id', $this->keepId)->count());
    }

    /**
     * ⚠️ THE SAME RULES AS THE WRITE. A merge the server would refuse has to be
     * refused before the reader confirms it, in the same words — otherwise the
     * dialog offers a button that always fails.
     */
    public function test_the_preview_refuses_what_the_write_would_refuse(): void
    {
        $this->actingAs($this->viewer)
            ->getJson('/items/' . $this->keepId . '/merge-preview?from=' . $this->dupeId)
            ->assertStatus(403);
    }

    /**
     * ⚠️ EDIT ON THE TASK IS NOT EDIT ON EVERY BOARD IT IS FILED ON.
     * `roleInTask()` takes the STRONGEST role across a task's boards, so a task
     * reachable through a shared board passes `canEditTask()` while a private
     * board it is also on refuses the write — and the write is
     * `mergeSpaces()`, whose very first step is `link()` asserting editor there.
     *
     * ⚠️ AND THE OLD FAILURE WAS A 404, not a 403. `TaskAccessDenied` carrying
     * no role at all is turned into "no such task" by `denied()`, so a reader
     * who had just confirmed a merge was told the task did not exist — after
     * the picker had offered it and the dialog had priced it.
     */
    public function test_a_task_filed_on_a_board_the_reader_cannot_edit_is_refused_up_front(): void
    {
        $hidden = $this->hiddenBoardHoldingTheDuplicate();

        // The premise: mate may edit the task, through Ops, and cannot see the
        // other board at all. Without both, the test proves nothing.
        $this->assertTrue($this->access->canEditTask(Task::find($this->dupeId), (int) $this->mate->id));
        $this->assertFalse($this->access->canView($hidden, (int) $this->mate->id));

        $this->actingAs($this->mate)
            ->getJson('/items/' . $this->keepId . '/merge-preview?from=' . $this->dupeId)
            ->assertStatus(422)
            ->assertJsonPath('success', false);

        $this->actingAs($this->mate)
            ->postJson('/items/' . $this->keepId . '/merge', ['from_task_id' => $this->dupeId])
            ->assertStatus(422);

        $this->assertNotNull(Task::find($this->dupeId), 'the duplicate was binned by a merge that was refused');
    }

    /**
     * ⚠️ AND THE PICKER DOES NOT OFFER IT, which is the standard this product
     * holds a picker to: every option it offers will be accepted. Otherwise the
     * reader picks a task, reads a confirmation with real counts on it, presses
     * Merge and is refused — having been invited to all three steps.
     */
    public function test_the_picker_does_not_offer_a_task_it_could_not_merge(): void
    {
        $this->hiddenBoardHoldingTheDuplicate();

        $body = $this->actingAs($this->mate)
            ->getJson('/items/' . $this->keepId . '/merge-options?q=audit')
            ->assertStatus(200)
            ->json();

        $this->assertSame([], array_column($body['options'], 'id'));

        // The owner reaches both boards, so for them it is still a duplicate.
        $forOwner = $this->actingAs($this->owner)
            ->getJson('/items/' . $this->keepId . '/merge-options?q=audit')
            ->json();

        $this->assertContains($this->dupeId, array_column($forOwner['options'], 'id'));
    }

    /**
     * ⚠️ THE BOARD'S NAME IS NOT THE READER'S TO KNOW. `visibleTo()` on a TASK
     * is a union across the boards it is on, so a task whose HOME is private
     * still reaches the picker once somebody links it onto a shared board.
     * Naming that home out of an unscoped map handed over the name of a board
     * the reader may not open, two characters of typing at a time.
     */
    public function test_the_picker_never_names_a_board_the_reader_cannot_open(): void
    {
        $hidden = (int) $this->spaces->create(['name' => 'Board of trustees'], (int) $this->owner->id)->id;

        $secret = (int) $this->tasks->create(
            $hidden,
            ['title' => 'Audit the accounts'],
            (int) $this->owner->id
        )->id;

        $links = app(TaskSpaceLinkService::class);

        // Linked onto Ops, where mate is an editor: reachable, and editable.
        $links->link(Task::find($secret), $this->spaceId, null, (int) $this->owner->id, false);

        // ⚠️ AND THE SURVIVOR IS ON THE HIDDEN BOARD TOO, which is what leaves
        // this candidate offerable. Otherwise the merge would have to put it
        // there, mate may not write there, and the refusal added above filters
        // the row out before its name is ever read — closing the disclosure by
        // accident rather than on purpose. The name still has to be scoped for
        // the case where the merge asks nothing of that board.
        $links->link(Task::find($this->keepId), $hidden, null, (int) $this->owner->id, false);

        $this->access->flush();

        $body = $this->actingAs($this->mate)
            ->getJson('/items/' . $this->keepId . '/merge-options?q=audit')
            ->json();

        $rows = array_values(array_filter(
            $body['options'],
            static fn (array $row): bool => (int) $row['id'] === $secret
        ));

        $this->assertCount(1, $rows, 'a task reachable through a shared board was not offered');
        $this->assertSame('', $rows[0]['space'], 'the private board was named to somebody with no role on it');
    }

    /**
     * A second board holding the duplicate, which `mate` has no role on. The
     * owner does the linking, because `link()` would refuse mate for the same
     * reason the merge does.
     *
     * @return int The hidden board's id.
     */
    private function hiddenBoardHoldingTheDuplicate(): int
    {
        $hidden = (int) $this->spaces->create(['name' => 'Board of trustees'], (int) $this->owner->id)->id;

        app(TaskSpaceLinkService::class)
            ->link(Task::find($this->dupeId), $hidden, null, (int) $this->owner->id, false);

        $this->access->flush();

        return $hidden;
    }

    /**
     * ⚠️ A WARNING, NOT A COUNT. The repeat rule does not move — a cadence is a
     * statement about the task that had it — so this is the one line in the
     * dialog that names a loss.
     */
    public function test_the_preview_warns_that_a_repeat_rule_will_stop(): void
    {
        DB::table('recurrences')->insert([
            'task_id' => $this->dupeId,
            'frequency' => 'weekly',
            'interval' => 1,
            'mode' => 'after_completion',
            'created_at' => now(),
        ]);

        $body = $this->actingAs($this->owner)
            ->getJson('/items/' . $this->keepId . '/merge-preview?from=' . $this->dupeId)
            ->json();

        $this->assertTrue($body['moved']['recurrence_stops']);
    }

    // ── helpers ──────────────────────────────────────────────────────────────

    /**
     * @return array<string, int|bool>
     */
    private function mergeThem(): array
    {
        return $this->merges->merge(
            Task::find($this->keepId),
            Task::find($this->dupeId),
            (int) $this->owner->id
        );
    }

    private function url(int $survivorId): string
    {
        return '/items/' . $survivorId . '/merge';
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
}
