<?php

namespace SentientOS\Tests\Tasks;

use App\Models\User;
use App\Models\Task;
use App\Services\TaskAccessService;
use App\Services\TaskNotifier;
use App\Services\TaskService;
use App\Services\TaskSpaceLinkService;
use App\Services\TaskSpaceService;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Tests\TestCase;

/**
 * What a delete does to the sub-tasks under it.
 *
 * A delete used to take the whole subtree, no question asked, and two sub-tasks
 * that look identical on the parent's board are not the same thing. One only
 * described HOW the parent got done and belongs in the bin with it; the other
 * is a piece of work somebody put on a board of their own, and taking it away
 * removes a card from a board that never had anything to do with the parent.
 *
 * So there are three behaviours here and they are deliberately separate:
 *
 *  - a sub-task listed on a board its parent is NOT on survives whatever the
 *    answer is, because that listing can only have come from somebody linking
 *    it in its own right. It is re-homed onto that board and its branch goes
 *    with it — a grandchild left in the space its parent has left is a row the
 *    next write against it will refuse for a rule nobody broke;
 *  - everything else is the reader's call, and BOTH answers are honoured;
 *  - the default is still to take them, because every caller written before the
 *    choice existed sends no answer and must keep getting what it has always
 *    got.
 *
 * ⚠️ THE PROMOTED ONES STAY ON THE BOARD, in the section the deleted parent's
 * card was in. Asana's answer is to orphan them — alive in the data, drawn
 * nowhere, findable only by searching — and that is the failure this is written
 * against, not the model for it.
 *
 * Run with:
 *   docker exec -e DB_CONNECTION=sqlite -e DB_DATABASE=:memory: sentient-os-app \
 *     php vendor/bin/phpunit tests/Tasks/DeleteSubtaskChoiceTest.php
 */
final class DeleteSubtaskChoiceTest extends TestCase
{
    private const MIGRATIONS = [
        '2026_08_17_153236_create_task_teams_and_spaces',
        '2026_08_17_155804_create_task_sections_and_tasks',
        '2026_08_18_210000_add_project_activity_to_tasks',
        '2026_08_18_214500_create_task_time_entries',
        '2026_08_18_165746_add_type_and_approval_to_tasks',
        '2026_08_18_165747_create_task_custom_field_tables',
        '2026_08_17_172540_create_task_collaboration_tables',
        '2026_08_31_120000_add_space_id_to_task_events',
        '2026_08_31_140000_allow_board_rows_in_task_events',
        '2026_08_24_082314_add_comment_id_to_task_attachments',
        '2026_08_18_103730_create_task_notifications_table',
        '2026_08_21_214440_add_client_token_to_tasks',
        '2026_08_22_180510_add_reminder_to_tasks',
        '2026_08_23_120000_create_task_space_links',
        '2026_08_23_150000_drop_section_and_position_from_tasks',
        // Turns every `user_id` above into `user_id`. Its POSITION here does
        // not matter — buildSchema() runs it last whatever the order.
        '2026_09_01_092000_rename_task_admin_columns_to_user',
    ];

    private TaskAccessService $access;
    private TaskSpaceService $spaces;
    private TaskService $tasks;
    private TaskSpaceLinkService $links;

    private User $owner;

    private int $home = 0;
    private int $far = 0;
    private int $further = 0;

    protected function setUp(): void
    {
        parent::setUp();


        $this->buildSchema();

        $this->access = app(TaskAccessService::class);
        $this->access->flush();
        $this->spaces = new TaskSpaceService($this->access, new TaskNotifier($this->access));
        $this->tasks = app(TaskService::class);
        $this->links = app(TaskSpaceLinkService::class);

        $this->owner = $this->admin('owner', ['module_tasks_view', 'module_tasks_edit']);
        $this->access->flush();

        $this->home = (int) $this->spaces->create(['name' => 'Gala'], (int) $this->owner->id)->id;
        $this->far = (int) $this->spaces->create(['name' => 'Comms'], (int) $this->owner->id)->id;
        $this->further = (int) $this->spaces->create(['name' => 'Board'], (int) $this->owner->id)->id;
        $this->access->flush();
    }

    // ------------------------------------------------- the unchanged default

    public function test_a_delete_that_names_no_answer_still_takes_the_subtree(): void
    {
        [$parent, $child, $grandchild] = $this->branch();

        $this->tasks->delete(Task::findOrFail($parent), $this->me());

        $this->assertDeleted($parent);
        $this->assertDeleted($child);
        $this->assertDeleted($grandchild);
    }

    public function test_taking_them_is_the_same_delete_it_always_was(): void
    {
        [$parent, $child, $grandchild] = $this->branch();

        $this->tasks->delete(Task::findOrFail($parent), $this->me(), false);

        $this->assertDeleted($child);
        $this->assertDeleted($grandchild);
    }

    // ------------------------------------------------------- keeping them

    public function test_keeping_them_promotes_the_children_and_bins_only_the_parent(): void
    {
        [$parent, $child, $grandchild] = $this->branch();

        $this->tasks->delete(Task::findOrFail($parent), $this->me(), true);

        $this->assertDeleted($parent);
        $this->assertAlive($child);
        $this->assertAlive($grandchild);
        $this->assertNull(Task::findOrFail($child)->parent_task_id);
    }

    /**
     * ⚠️ ONE LEVEL. A grandchild belongs to the sub-task it is under, and that
     * sub-task is surviving — flattening the branch onto the board would answer
     * a question nobody asked.
     */
    public function test_keeping_them_does_not_flatten_the_branch(): void
    {
        [, $child, $grandchild] = $this->branch();

        $this->tasks->delete(Task::findOrFail($this->parentOf($child)), $this->me(), true);

        $this->assertSame($child, (int) Task::findOrFail($grandchild)->parent_task_id);
    }

    /**
     * The whole point of promoting rather than orphaning: the reader can still
     * see them, where the card they deleted was.
     */
    public function test_a_promoted_sub_task_is_still_drawn_on_the_board(): void
    {
        [$parent, $child] = $this->branch();

        $this->tasks->delete(Task::findOrFail($parent), $this->me(), true);

        $this->assertTrue(
            DB::table('space_links')
                ->where('task_id', $child)
                ->where('space_id', $this->home)
                ->where('is_listed', true)
                ->exists(),
            'a promoted sub-task that is drawn nowhere is Asana`s orphan, which is the fault this replaces'
        );
    }

    /**
     * ⚠️ THE SECTION IS THE WHOLE POINT OF PROMOTING RATHER THAN ORPHANING. A
     * promoted sub-task that landed in the unsectioned bucket at the top of the
     * board would be somewhere the reader was not looking, which is most of the
     * way back to Asana's orphan.
     */
    public function test_a_promoted_sub_task_lands_in_the_section_the_deleted_card_was_in(): void
    {
        $section = (int) DB::table('sections')->insertGetId([
            'space_id' => $this->home,
            'name' => 'In progress',
            'is_done_section' => 0,
        ]);

        [$parent, $child] = $this->branch();
        $this->tasks->move(Task::findOrFail($parent), $section, $this->me(), anchor: TaskService::AT_START);

        $this->tasks->delete(Task::findOrFail($parent), $this->me(), true);

        $this->assertSame(
            $section,
            (int) DB::table('space_links')
                ->where('task_id', $child)
                ->where('space_id', $this->home)
                ->value('section_id'),
            'a promoted sub-task should land where the card it was under was'
        );
    }

    /**
     * ⚠️ A DELETE IS NOT A DROP. The done-section rule is "a reader who drags a
     * card into Done meant to finish it"; nobody dragged anything here, and
     * ticking off unfinished work while deleting its parent is a change to the
     * record that no dialog offered.
     */
    public function test_promoting_out_of_a_done_section_does_not_complete_anything(): void
    {
        $done = (int) DB::table('sections')->insertGetId([
            'space_id' => $this->home,
            'name' => 'Done',
            'is_done_section' => 1,
        ]);

        [$parent, $child] = $this->branch();
        $this->tasks->move(Task::findOrFail($parent), $done, $this->me(), anchor: TaskService::AT_START);

        // ⚠️ THE FIXTURE HAS TO BITE. If moving into a done section ever stops
        // completing the card, this test would pass while proving nothing —
        // the child would inherit a section that no longer completes anything.
        $this->assertNotNull(
            Task::withTrashed()->findOrFail($parent)->completed_at,
            'the fixture did not put the parent in a section that completes'
        );

        $this->tasks->delete(Task::findOrFail($parent), $this->me(), true);

        $this->assertNull(
            Task::findOrFail($child)->completed_at,
            'deleting a card that was sitting in Done ticked off the work under it'
        );
    }

    public function test_a_kept_sub_task_is_not_completed_by_the_section_it_leaves_either(): void
    {
        $done = (int) DB::table('sections')->insertGetId([
            'space_id' => $this->home,
            'name' => 'Done',
            'is_done_section' => 1,
        ]);

        [$parent, $child] = $this->branch();
        $this->tasks->move(Task::findOrFail($parent), $done, $this->me(), anchor: TaskService::AT_START);
        $this->links->link(Task::findOrFail($child), $this->far, null, $this->me(), true);

        $this->tasks->delete(Task::findOrFail($parent), $this->me(), false);

        $this->assertNull(Task::findOrFail($child)->completed_at);
    }

    // ------------------------------------------ the ones nobody is asked about

    public function test_a_sub_task_on_a_board_of_its_own_survives_a_delete_that_takes_everything(): void
    {
        [$parent, $child] = $this->branch();

        $this->links->link(Task::findOrFail($child), $this->far, null, $this->me(), true);

        $this->tasks->delete(Task::findOrFail($parent), $this->me(), false);

        $this->assertDeleted($parent);
        $this->assertAlive($child);
        $this->assertNull(Task::findOrFail($child)->parent_task_id);
    }

    public function test_it_moves_home_to_the_board_it_was_put_on(): void
    {
        [$parent, $child] = $this->branch();

        $this->links->link(Task::findOrFail($child), $this->far, null, $this->me(), true);
        $this->tasks->delete(Task::findOrFail($parent), $this->me(), false);

        $this->assertSame($this->far, (int) Task::findOrFail($child)->space_id);
        $this->assertTrue(
            DB::table('space_links')
                ->where('task_id', $child)
                ->where('space_id', $this->far)
                ->where('is_home', true)
                ->exists()
        );
    }

    /**
     * ⚠️ A sub-task lives in its parent's space and every parent check on write
     * depends on that, so a re-home that left the branch behind would put a
     * grandchild in a space its own parent has left.
     */
    public function test_the_branch_under_it_travels_with_it(): void
    {
        [$parent, $child, $grandchild] = $this->branch();

        $this->links->link(Task::findOrFail($child), $this->far, null, $this->me(), true);
        $this->tasks->delete(Task::findOrFail($parent), $this->me(), false);

        $this->assertAlive($grandchild);
        $this->assertSame($this->far, (int) Task::findOrFail($grandchild)->space_id);
        $this->assertSame($child, (int) Task::findOrFail($grandchild)->parent_task_id);
    }

    /**
     * ⚠️ THE TEST IS "A BOARD THE PARENT IS NOT ON", and this is the case that
     * makes it necessary. `link()` with include-sub-tasks writes `is_listed = 1`
     * for the descendants too, so a sub-task carried onto a second board looks
     * exactly like one linked there on its own — and a rule that read the flag
     * alone would keep every sub-task of every multi-homed parent.
     */
    public function test_a_sub_task_merely_carried_along_with_its_parent_is_not_independent(): void
    {
        [$parent, $child] = $this->branch();

        $this->links->link(Task::findOrFail($parent), $this->far, null, $this->me(), true);

        $this->tasks->delete(Task::findOrFail($parent), $this->me(), false);

        $this->assertDeleted($child);
    }

    /**
     * ⚠️ A SUB-TASK CAN BE ON TWO BOARDS OF ITS OWN, and then "the board it was
     * put on" is a choice. Without an ORDER BY it is whatever the storage
     * engine returns, so the same delete could re-home the same task to a
     * different board on a different instance — and nothing on screen would
     * ever say which one it was going to be.
     */
    public function test_it_goes_to_the_first_board_it_was_put_on_when_there_are_two(): void
    {
        [$parent, $child] = $this->branch();

        $this->links->link(Task::findOrFail($child), $this->far, null, $this->me(), true);
        $this->links->link(Task::findOrFail($child), $this->further, null, $this->me(), true);

        $this->tasks->delete(Task::findOrFail($parent), $this->me(), false);

        $this->assertSame($this->far, (int) Task::findOrFail($child)->space_id);
    }

    /**
     * ⚠️ A GRANDCHILD CAN BE ON A BOARD OF ITS OWN TOO, and it used to be
     * deleted anyway — the rescue walked one level, so a card came off a board
     * that never had anything to do with the dying task, exactly the fault the
     * rule exists to prevent, one level lower than anybody was looking.
     */
    public function test_a_grandchild_on_a_board_of_its_own_survives_as_well(): void
    {
        [$parent, $child, $grandchild] = $this->branch();

        $this->links->link(Task::findOrFail($grandchild), $this->far, null, $this->me(), true);

        $this->tasks->delete(Task::findOrFail($parent), $this->me(), false);

        $this->assertDeleted($parent);
        $this->assertDeleted($child);
        $this->assertAlive($grandchild);
        $this->assertNull(Task::findOrFail($grandchild)->parent_task_id);
        $this->assertSame($this->far, (int) Task::findOrFail($grandchild)->space_id);
    }

    /**
     * ⚠️ AND IT IS NOT LIFTED OUT FROM UNDER A PARENT THAT IS ITSELF SURVIVING.
     * A kept sub-task takes its branch with it, so what is under it is not the
     * delete's to examine — flattening the branch would be a rearrangement
     * nobody asked for.
     */
    public function test_a_grandchild_under_a_kept_sub_task_stays_under_it(): void
    {
        [$parent, $child, $grandchild] = $this->branch();

        $this->links->link(Task::findOrFail($child), $this->far, null, $this->me(), true);
        $this->links->link(Task::findOrFail($grandchild), $this->further, null, $this->me(), true);

        $this->tasks->delete(Task::findOrFail($parent), $this->me(), false);

        $this->assertSame(
            $child,
            (int) Task::findOrFail($grandchild)->parent_task_id,
            'the branch was flattened onto a board instead of travelling whole'
        );
    }

    /**
     * ⚠️ `tasks.space_id` AND `is_home` ARE TWO RECORDS OF ONE FACT. A
     * descendant carried to a new board with only the column moved answers one
     * way to every query that joins it and the other way to linkedSpaceIds(),
     * which reads the flag — and nothing anywhere reconciles them.
     */
    public function test_a_carried_branch_has_its_home_membership_moved_too(): void
    {
        [$parent, $child, $grandchild] = $this->branch();

        $this->links->link(Task::findOrFail($child), $this->far, null, $this->me(), true);
        $this->tasks->delete(Task::findOrFail($parent), $this->me(), false);

        $home = DB::table('space_links')
            ->where('task_id', $grandchild)
            ->where('is_home', true)
            ->value('space_id');

        $this->assertSame($this->far, (int) $home);
        $this->assertSame(
            (int) Task::findOrFail($grandchild)->space_id,
            (int) $home,
            'space_id and the home membership disagree about where this lives'
        );
    }

    // ------------------------------------------------------------- preview

    public function test_the_preview_separates_what_is_asked_from_what_is_kept(): void
    {
        [$parent, $child, $grandchild] = $this->branch();
        $second = $this->child($parent, 'Second');

        $this->links->link(Task::findOrFail($second), $this->far, null, $this->me(), true);

        $facts = $this->tasks->deletionPreview(Task::findOrFail($parent), $this->me());

        $this->assertSame(2, $facts['subtasks']);
        $this->assertSame(1, $facts['kept']);
        $this->assertSame(1, $facts['asked']);
        // The kept child is not in it, and neither is anything under it.
        $this->assertSame(2, $facts['subtree'], 'the branches that stay are not part of what a delete would take');
        $this->assertAlive($grandchild);
        $this->assertAlive($child);
    }

    public function test_the_preview_writes_nothing(): void
    {
        [$parent, $child] = $this->branch();

        $this->links->link(Task::findOrFail($child), $this->far, null, $this->me(), true);
        $this->tasks->deletionPreview(Task::findOrFail($parent), $this->me());

        $this->assertSame($parent, (int) Task::findOrFail($child)->parent_task_id);
        $this->assertSame($this->home, (int) Task::findOrFail($child)->space_id);
    }

    public function test_a_leaf_has_nothing_to_ask_about(): void
    {
        $lonely = (int) $this->tasks->create($this->home, ['title' => 'Alone'], $this->me())->id;

        $this->assertSame(
            ['subtasks' => 0, 'kept' => 0, 'asked' => 0, 'subtree' => 0],
            $this->tasks->deletionPreview(Task::findOrFail($lonely), $this->me())
        );
    }

    // ------------------------------------------------------------- the route

    public function test_the_endpoint_takes_the_answer(): void
    {
        [$parent, $child] = $this->branch();

        $this->actingAs($this->owner)
            ->postJson('/items/' . $parent . '/delete', ['subtasks' => 'promote'])
            ->assertOk();

        $this->assertDeleted($parent);
        $this->assertAlive($child);
    }

    public function test_the_endpoint_without_an_answer_takes_the_subtree(): void
    {
        [$parent, $child] = $this->branch();

        $this->actingAs($this->owner)
            ->postJson('/items/' . $parent . '/delete', [])
            ->assertOk();

        $this->assertDeleted($child);
    }

    public function test_an_answer_the_service_does_not_know_is_refused(): void
    {
        [$parent] = $this->branch();

        $this->actingAs($this->owner)
            ->postJson('/items/' . $parent . '/delete', ['subtasks' => 'orphan'])
            ->assertStatus(422);
    }

    public function test_the_preview_endpoint_answers_the_same_numbers(): void
    {
        [$parent] = $this->branch();

        $this->actingAs($this->owner)
            ->getJson('/items/' . $parent . '/delete-preview')
            ->assertOk()
            ->assertJson(['success' => true, 'subtasks' => 1, 'kept' => 0, 'asked' => 1, 'subtree' => 2]);
    }

    // ------------------------------------------------------------- fixtures

    /**
     * A parent, a sub-task, and a sub-task under that.
     *
     * @return array<int, int>
     */
    private function branch(): array
    {
        $parent = (int) $this->tasks->create($this->home, ['title' => 'Parent'], $this->me())->id;
        $child = $this->child($parent, 'Child');
        $grandchild = $this->child($child, 'Grandchild');

        return [$parent, $child, $grandchild];
    }

    /**
     * @param int $parentId
     * @param string $title
     * @return int
     */
    private function child(int $parentId, string $title): int
    {
        return (int) $this->tasks->create(
            $this->home,
            ['title' => $title, 'parent_task_id' => $parentId],
            $this->me()
        )->id;
    }

    /**
     * @param int $taskId
     * @return int
     */
    private function parentOf(int $taskId): int
    {
        return (int) Task::findOrFail($taskId)->parent_task_id;
    }

    /**
     * @return int
     */
    private function me(): int
    {
        return (int) $this->owner->id;
    }

    /**
     * @param int $taskId
     * @return void
     */
    private function assertDeleted(int $taskId): void
    {
        $this->assertNotNull(
            DB::table('tasks')->where('id', $taskId)->value('deleted_at'),
            'task ' . $taskId . ' should be in the bin'
        );
    }

    /**
     * @param int $taskId
     * @return void
     */
    private function assertAlive(int $taskId): void
    {
        $this->assertNull(
            DB::table('tasks')->where('id', $taskId)->value('deleted_at'),
            'task ' . $taskId . ' should have survived the delete'
        );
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
     * @param string[] $permissions
     * @return User
     */
    private function admin(string $name, array $permissions): User
    {
        $id = (int) DB::table('users')->insertGetId([
            'username' => $name,
            'email' => $name . '@example.test',
            'full_name' => ucfirst($name),
        ]);

        // ⚠️ THE MEMBERSHIP IS UNCONDITIONAL, AND THIS LOOPED OVER THE OLD
        // MODULE PERMISSIONS TO WRITE IT. Every entry wrote the same row —
        // `insertOrIgnore`, so two grants meant one membership — and an EMPTY
        // list wrote none at all, which made "an admin with no permissions" a
        // person in no workspace by accident. There is no module gate here
        // (see Tests\Concerns\BuildsTaskSchema::admin(), which says so at
        // length); a fixture that wants somebody outside builds them
        // deliberately.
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
