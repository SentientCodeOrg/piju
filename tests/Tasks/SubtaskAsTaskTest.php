<?php

namespace SentientOS\Tests\Tasks;

use App\Models\User;
use App\Models\Space;
use App\Services\TaskAccessService;
use App\Services\TaskEventRecorder;
use App\Services\TaskNotifier;
use App\Services\TaskService;
use App\Services\TaskSpaceService;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Tests\TestCase;

/**
 * A sub-task is a task.
 *
 * It always was in the database — same table, same columns, one nullable
 * `parent_task_id` — but every screen treated it as a checkbox with a label.
 * It could not be opened, so its description, its comments, its files and its
 * own assignee were all unreachable, and My Tasks listed it with no clue which
 * task it belonged to.
 *
 * What this pins is the consequence of that being wrong, not the wiring:
 *
 *  - the drawer's payload for a sub-task names its parent, so there is a way
 *    back up from a sub-task opened out of context;
 *  - sub-task rows carry an assignee and a date, so a row with them does not
 *    look identical to a row without;
 *  - the list view renders them as real rows, folded away, under the parent;
 *  - My Tasks lists them, with the parent's title.
 *
 * Run with:
 *   docker exec -e DB_CONNECTION=sqlite -e DB_DATABASE=:memory: sentient-os-app \
 *     php vendor/bin/phpunit tests/Tasks/SubtaskAsTaskTest.php
 */
final class SubtaskAsTaskTest extends TestCase
{
    private const MIGRATIONS = [
        '2026_08_17_153236_create_task_teams_and_spaces',
        '2026_08_17_155804_create_task_sections_and_tasks',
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
        '2026_08_17_172540_create_task_collaboration_tables',
        '2026_08_31_120000_add_space_id_to_task_events',
        '2026_08_31_140000_allow_board_rows_in_task_events',
        // A file can arrive with a comment, so `task_attachments` carries the
        // comment that brought it — the drawer payload eager-loads that
        // relation on every open.
        '2026_08_24_082314_add_comment_id_to_task_attachments',
        '2026_08_18_103730_create_task_notifications_table',
        // ⚠️ THE SAME FIXTURE REPAIR OverviewPageTest CARRIES, for the same
        // reason: /tasks now draws blocks, Google and subscribed feeds on
        // every load. `add_duration_minutes_to_tasks` is load-bearing —
        // `dueTodayTimed()` selects that column on `tasks`, an old table,
        // unguarded — but the two calendar-table migrations below are NOT:
        // `ReadsCalendarFeeds::googleChips()`/`subscribedChips()` now carry
        // the same young-table posture `TimeBlockReader::chips()` does
        // (those two tables are 2026-08-26/27, siblings of
        // `task_time_blocks`'s own rollout, not old tables). Kept so this
        // fixture exercises the real read against real, empty tables rather
        // than resting on the catch — see OverviewPageTest's own comment.
        '2026_08_22_165553_add_duration_minutes_to_tasks',
        '2026_08_26_225447_create_task_google_calendar_tables',
        '2026_08_27_113928_create_task_calendar_subscription_tables',
        // Turns every `user_id` above into `user_id`. Its POSITION here does
        // not matter — buildSchema() runs it last whatever the order.
        '2026_09_01_092000_rename_task_admin_columns_to_user',
    ];

    private TaskAccessService $access;
    private TaskService $tasks;

    private User $owner;
    private int $spaceId = 0;
    private int $parentId = 0;
    private int $childId = 0;

    protected function setUp(): void
    {
        parent::setUp();


        $this->buildSchema();

        $this->access = app(TaskAccessService::class);
        $this->access->flush();
        $spaces = new TaskSpaceService($this->access, new TaskNotifier($this->access));
        $this->tasks = new TaskService($this->access, new TaskEventRecorder(), new TaskNotifier($this->access));

        $this->owner = $this->admin('owner', ['module_tasks_view', 'module_tasks_edit']);
        $this->access->flush();

        $this->spaceId = (int) $spaces->create(['name' => 'Gala'], (int) $this->owner->id)->id;
        $this->access->flush();

        $this->parentId = (int) $this->tasks->create(
            $this->spaceId,
            ['title' => 'Run the gala'],
            (int) $this->owner->id
        )->id;

        $this->childId = (int) $this->tasks->create($this->spaceId, [
            'title' => 'Book the venue',
            'parent_task_id' => $this->parentId,
            'assigned_to' => (int) $this->owner->id,
            'due_date' => '2026-09-04',
        ], (int) $this->owner->id)->id;
    }

    /**
     * The drawer opens a sub-task the same way it opens anything else, and the
     * payload tells it where it is.
     */
    public function test_a_subtask_knows_which_task_it_belongs_to(): void
    {
        $task = $this->actingAs($this->owner)
            ->getJson('/items/' . $this->childId)
            ->assertStatus(200)
            ->json('task');

        $this->assertSame('Book the venue', $task['title']);
        $this->assertSame($this->parentId, $task['parent']['id']);
        $this->assertSame('Run the gala', $task['parent']['title']);
    }

    /**
     * ⚠️ `parent` is flattened to an id and a title on purpose. Left as the
     * loaded relation it would serialise the WHOLE parent row into every
     * sub-task payload — and Eloquent lets a relation win over an attribute of
     * the same name, so the flattening only holds if the relation is dropped.
     */
    public function test_the_parent_is_two_fields_and_not_a_whole_task(): void
    {
        $task = $this->actingAs($this->owner)
            ->getJson('/items/' . $this->childId)
            ->json('task');

        $this->assertSame(['id', 'title'], array_keys($task['parent']));
    }

    public function test_a_top_level_task_has_no_parent_rather_than_an_empty_one(): void
    {
        $task = $this->actingAs($this->owner)
            ->getJson('/items/' . $this->parentId)
            ->json('task');

        $this->assertNull($task['parent']);
    }

    /**
     * A row showing only a title cannot be told apart from one with an owner
     * and a deadline, and opening every sub-task to find out is the thing this
     * replaces.
     */
    public function test_a_subtask_row_carries_its_assignee_and_its_date(): void
    {
        $subtasks = $this->actingAs($this->owner)
            ->getJson('/items/' . $this->parentId)
            ->json('task.subtasks');

        $this->assertCount(1, $subtasks);
        $this->assertSame('Owner', $subtasks[0]['assignee_name']);
        $this->assertStringStartsWith('2026-09-04', (string) $subtasks[0]['due_date']);

        // A name, not a user record: twenty rows would otherwise carry twenty
        // User models to render twenty strings.
        $this->assertArrayNotHasKey('assignee', $subtasks[0]);
    }

    /**
     * The board still draws only top-level cards — a sub-task is not a card —
     * but the list view gives it a row, folded away under its parent.
     *
     * ⚠️ RE-PREMISED AT THE FLIP. `data-child-of`/`data-disclose` are
     * `subtasksByParent` (the parent's own group) and the parent row's
     * `subtasksCount`/`completedSubtasksCount` (the caret's "0/1", read
     * before anything is opened) — the same wire facts
     * `tests/Tasks/NestedSubtaskTest.php`'s own conversion reads.
     */
    public function test_the_list_view_nests_it_under_the_parent_and_starts_folded(): void
    {
        $props = $this->actingAs($this->owner)
            ->get('/spaces/' . $this->spaceId . '?view=list')
            ->assertOk()
            ->inertiaProps();

        $this->assertContains($this->childId, $props['subtasksByParent'][$this->parentId] ?? []);
        $this->assertArrayHasKey($this->childId, $props['subtasks']);
        $this->assertSame('Book the venue', $props['subtasks'][$this->childId]['title'] ?? null);

        // The caret says how many, and how many are done, before it is opened.
        $parent = null;
        foreach ($props['tasks'] as $row) {
            if ((int) $row['id'] === $this->parentId) {
                $parent = $row;
            }
        }
        $this->assertNotNull($parent);
        $this->assertSame(1, $parent['subtasksCount'] ?? null);
        $this->assertArrayNotHasKey('completedSubtasksCount', $parent, 'absent means 0 done, matching the "0/1" the caret drew.');

        // The board is unchanged: a sub-task there would be a card for work
        // that already has one.
        $boardProps = $this->actingAs($this->owner)
            ->get('/spaces/' . $this->spaceId)
            ->assertOk()
            ->inertiaProps();

        $this->assertNotContains('Book the venue', array_column($boardProps['tasks'], 'title'));
    }

    /**
     * Assigned work is assigned work. A sub-task on somebody's plate belongs in
     * Overview, and the parent's title is what makes it actionable.
     *
     * ⚠️ `/`, WHICH IS WHERE OVERVIEW LIVES NOW, AND IT IS INERTIA (work
     * surfaces page 8) — reading `getContent()` for a task title proves
     * nothing any more (the raw HTML carries only Blade chrome and the
     * escaped `data-page` JSON; SSR is not running in this suite), so this
     * reads the `needsYou` prop `App\Services\HomeScreen` builds instead,
     * and gets a MORE precise assertion for it: not just that the parent's
     * title appears somewhere on the page, but that it rides on the very
     * row it names. `/tasks/mine` is the reader's own board — a different
     * page that answers a different question.
     */
    public function test_overview_lists_it_with_the_parents_title(): void
    {
        // ⚠️ OVERDUE, AND THE FIXTURE'S OWN SUB-TASK IS NOT. Overview stopped
        // being a list of everything assigned to the reader and became a front
        // page whose one card of work is what is LATE OR DUE TODAY — so a
        // sub-task due next month is correctly absent from it, and pinning the
        // parent line needs a row the card actually draws.
        $late = (int) $this->tasks->create($this->spaceId, [
            'title' => 'Chase the caterer',
            'parent_task_id' => $this->parentId,
            'assigned_to' => (int) $this->owner->id,
            'due_date' => now()->subDays(2)->format('Y-m-d'),
        ], (int) $this->owner->id)->id;

        $needsYou = $this->actingAs($this->owner)
            ->get('/')
            ->assertStatus(200)
            ->inertiaProps('needsYou.rows');

        $titles = array_column($needsYou, 'title');
        $this->assertContains('Chase the caterer', $titles);

        $row = $needsYou[array_search('Chase the caterer', $titles, true)];
        // ⚠️ THE PARENT'S TITLE, which is the whole point: "Chase the caterer"
        // alone, under a board name, is not enough to act on.
        $this->assertSame('Run the gala', $row['parent']['title']);
        $this->assertSame($this->parentId, $row['parent']['id']);
        $this->assertGreaterThan(0, $late);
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
