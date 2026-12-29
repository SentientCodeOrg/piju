<?php

namespace SentientOS\Tests\Tasks;

use App\Models\User;
use App\Models\Task;
use App\Models\Activity;
use App\Models\Label;
use App\Models\Space;
use App\Models\SpaceMember;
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
 * Putting a label on a task — the write `task_label_task` waited for.
 *
 * The interesting rules are the two that are not obvious from the endpoint:
 *
 *  - ⚠️ **A label from another space is DROPPED, not refused.** A 422 naming the
 *    id would confirm that a label in a space the actor cannot see exists.
 *    Silence says nothing, and the result is the same set either way.
 *  - The endpoint replaces the **whole set**, so an empty array clears — which
 *    is why the form request says `present` and not `required`.
 *
 * Run with:
 *   docker exec -e DB_CONNECTION=sqlite -e DB_DATABASE=:memory: sentient-os-app \
 *     php vendor/bin/phpunit tests/Tasks/TaskLabelWriteTest.php
 */
final class TaskLabelWriteTest extends TestCase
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
        // Turns every `user_id` above into `user_id`. Its POSITION here does
        // not matter — buildSchema() runs it last whatever the order.
        '2026_09_01_092000_rename_task_admin_columns_to_user',
    ];

    private TaskAccessService $access;
    private TaskService $tasks;
    private TaskSpaceService $spaces;

    private User $owner;
    private int $spaceId = 0;
    private int $otherSpaceId = 0;
    private int $taskId = 0;
    private int $urgentLabel = 0;
    private int $orgLabel = 0;
    private int $foreignLabel = 0;

    protected function setUp(): void
    {
        parent::setUp();


        $this->buildSchema();

        $this->access = app(TaskAccessService::class);
        $this->access->flush();
        $this->spaces = new TaskSpaceService($this->access, new TaskNotifier($this->access));
        $this->tasks = new TaskService($this->access, new TaskEventRecorder(), new TaskNotifier($this->access));

        $this->owner = $this->admin('owner', ['module_tasks_view', 'module_tasks_edit']);
        $this->access->flush();

        $this->spaceId = (int) $this->spaces->create(['name' => 'Ops'], (int) $this->owner->id)->id;
        $this->otherSpaceId = (int) $this->spaces->create(['name' => 'Elsewhere'], (int) $this->owner->id)->id;
        $this->access->flush();

        $this->taskId = (int) $this->tasks->create($this->spaceId, ['title' => 'Books'], (int) $this->owner->id)->id;

        $this->urgentLabel = (int) $this->spaces->createLabel(
            Space::find($this->spaceId),
            'Finance',
            '#c1554a',
            (int) $this->owner->id
        )->id;

        $this->orgLabel = (int) $this->spaces->createLabel(null, 'Board', '#667eea', (int) $this->owner->id)->id;

        $this->foreignLabel = (int) $this->spaces->createLabel(
            Space::find($this->otherSpaceId),
            'Somebody elses',
            null,
            (int) $this->owner->id
        )->id;
    }

    public function test_a_label_from_this_space_sticks(): void
    {
        $this->setLabels([$this->urgentLabel])->assertStatus(200);

        $this->assertSame([$this->urgentLabel], $this->labelsOnTask());
    }

    /**
     * `space_id IS NULL` means every space, so these are usable here too.
     */
    public function test_an_org_wide_label_is_usable_in_any_space(): void
    {
        $this->setLabels([$this->orgLabel])->assertStatus(200);

        $this->assertSame([$this->orgLabel], $this->labelsOnTask());
    }

    /**
     * ⚠️ Dropped in silence, and the rest of the request still applies.
     */
    public function test_a_label_belonging_to_another_space_is_dropped_without_saying_so(): void
    {
        $this->setLabels([$this->urgentLabel, $this->foreignLabel])
            ->assertStatus(200)
            ->assertJson(['success' => true]);

        $this->assertSame([$this->urgentLabel], $this->labelsOnTask());
    }

    public function test_an_id_that_does_not_exist_is_dropped_too(): void
    {
        $this->setLabels([$this->urgentLabel, 999999])->assertStatus(200);

        $this->assertSame([$this->urgentLabel], $this->labelsOnTask());
    }

    /**
     * The set is replaced, so this is how "remove the last one" is expressed —
     * and why the request rule is `present` rather than `required`.
     */
    public function test_an_empty_set_clears_every_label(): void
    {
        $this->setLabels([$this->urgentLabel, $this->orgLabel])->assertStatus(200);
        $this->assertCount(2, $this->labelsOnTask());

        $this->setLabels([])->assertStatus(200);
        $this->assertSame([], $this->labelsOnTask());
    }

    public function test_the_same_label_twice_lands_once(): void
    {
        $this->setLabels([$this->urgentLabel, $this->urgentLabel])->assertStatus(200);

        $this->assertSame([$this->urgentLabel], $this->labelsOnTask());
    }

    /**
     * Names, not only ids: the label can be deleted afterwards, and a timeline
     * entry reading "added label 14" is a row nobody can interpret.
     */
    public function test_the_timeline_records_what_changed_by_name(): void
    {
        $this->setLabels([$this->urgentLabel])->assertStatus(200);

        $event = Activity::where('task_id', $this->taskId)
            ->where('event_type', Activity::TYPE_LABELLED)
            ->first();

        $this->assertNotNull($event);

        $payload = is_array($event->payload) ? $event->payload : json_decode((string) $event->payload, true);

        $this->assertSame('Finance', $payload['added'][0]['name']);
        $this->assertSame([], $payload['removed']);
    }

    /**
     * Syncing the same set is not a thing that happened, and a timeline full of
     * those hides the changes.
     */
    public function test_setting_the_same_labels_again_records_nothing(): void
    {
        $this->setLabels([$this->urgentLabel])->assertStatus(200);
        $this->setLabels([$this->urgentLabel])->assertStatus(200);

        $this->assertSame(
            1,
            Activity::where('task_id', $this->taskId)
                ->where('event_type', Activity::TYPE_LABELLED)
                ->count()
        );
    }

    /**
     * Labelling is shaping the work, which is an editor's job.
     */
    public function test_a_commenter_cannot_label(): void
    {
        $commenter = $this->admin('commenter', ['module_tasks_view', 'module_tasks_edit']);
        $this->spaces->addMember(
            Space::find($this->spaceId),
            (int) $commenter->id,
            SpaceMember::ROLE_COMMENTER,
            (int) $this->owner->id
        );
        $this->access->flush();

        $this->actingAs($commenter)
            ->postJson('/items/' . $this->taskId . '/labels', ['label_ids' => [$this->urgentLabel]])
            ->assertStatus(403);

        $this->assertSame([], $this->labelsOnTask());
    }

    /**
     * A task in a space the reader cannot see is a 404, as everywhere else.
     */
    public function test_an_outsider_gets_a_404_rather_than_a_403(): void
    {
        $outsider = $this->admin('outsider', ['module_tasks_view', 'module_tasks_edit']);
        $this->spaces->changeVisibility(Space::find($this->spaceId), 'private', (int) $this->owner->id);
        $this->access->flush();

        $this->actingAs($outsider)
            ->postJson('/items/' . $this->taskId . '/labels', ['label_ids' => []])
            ->assertStatus(404);
    }

    /**
     * The drawer builds its picker from this, and it opens from My Tasks where
     * the page has no idea which space it is looking at.
     */
    public function test_the_drawer_payload_carries_the_spaces_whole_vocabulary(): void
    {
        $names = collect(
            $this->actingAs($this->owner)
                ->getJson('/items/' . $this->taskId)
                ->assertStatus(200)
                ->json('available_labels')
        )->pluck('name')->sort()->values()->all();

        // This space's label and the org-wide one; never the other space's.
        $this->assertSame(['Board', 'Finance'], $names);
    }

    /**
     * @param array<int, int> $ids
     * @return \Illuminate\Testing\TestResponse
     */
    /**
     * ⚠️ A COLUMN, and it used to be a second line under the task's name. The
     * argument for putting it there was that "a label is a property of the task
     * rather than a field to compare down a column" — but comparing them down a
     * column is what a label is FOR: they are how a board says which of these
     * are blocked, which are external, which belong to one campaign. Under the
     * name they made every labelled row two lines tall and lined none of them
     * up.
     *
     * ⚠️ RE-PREMISED AT THE FLIP. The heading plan is `columns` now —
     * `MineScreen::columns()`, the same prop `tests/Tasks/BoardSortTest.php`'s
     * own conversion reads — one entry per heading, `key`/`class` restating
     * `data-col`/`tasks-col-labels`. The cell's own chip is the row's
     * `labelIds` resolved against the page-wide `labels` catalogue, which is
     * where "Finance" actually lives (a row never repeats the name).
     *
     * ⚠️ "ONCE, NOT TWICE" HAS NO WIRE EQUIVALENT TO INVERT. `MineTaskRow`
     * carries exactly one `labelIds` key — there is no second field a
     * duplicate could have leaked into — so the risk the old regex counted
     * away (the chip ALSO drawn in the name cell) is a Blade-partial-reuse
     * failure mode this wire shape cannot reproduce.
     */
    public function test_the_list_draws_labels_in_a_column_of_their_own(): void
    {
        $this->setLabels([$this->urgentLabel])->assertStatus(200);

        $props = $this->actingAs($this->owner)
            ->get('/spaces/' . $this->spaceId . '?view=list')
            ->assertOk()
            ->inertiaProps();

        // The heading.
        $labelColumn = $this->columnFor($props['columns'], 'label');
        $this->assertSame('tasks-col-labels', $labelColumn['class']);

        // The cell: the row's own labelIds resolve against the labels
        // catalogue, and the chip drawn is that catalogue entry's name.
        $row = $this->rowFor($props['tasks'], $this->taskId);
        $this->assertContains($this->urgentLabel, $row['labelIds'] ?? [], 'the label was set but the row carries no labelIds.');

        $labelNamesById = array_column($props['labels'], 'name', 'id');
        $this->assertSame('Finance', $labelNamesById[$this->urgentLabel] ?? null);
    }

    /**
     * ⚠️ `is-empty` ONLY WHERE THE CELL IS A STATEMENT. Stacked on a phone every
     * cell prints its own column name above itself, so an unmarked empty one is
     * the word "Labels" over white space — and `is-empty` is what HIDES it.
     *
     * ⚠️ WHICH IS EXACTLY WHY AN EDITABLE CELL MUST NOT CARRY IT. It holds the
     * `+` that puts a label on the task, and hiding that on a phone would leave
     * the one row nobody could label — the reader with no labels yet.
     *
     * ⚠️ RE-PREMISED. `is-empty`/`tasks-label-open` are drawn client-side off
     * one wire fact: the row's own `canEdit` (omitted, never `false` — the one
     * field on `MineTaskRow` that "gates a WRITE", per that interface's own
     * docblock). This converts onto the row carrying `canEdit` at all, for the
     * owner, and not carrying it, for a viewer — the identical mechanism
     * `MineListRow.tsx`'s `hasCheck`/every other inline control on the row
     * already reads.
     */
    public function test_an_unlabelled_cell_is_marked_empty_only_where_it_cannot_be_changed(): void
    {
        $props = $this->actingAs($this->owner)
            ->get('/spaces/' . $this->spaceId . '?view=list')
            ->assertOk()
            ->inertiaProps();

        // The owner can label, so the row carries canEdit and no labelIds —
        // the wire fact that turns the cell into a "+" control rather than a
        // marked-empty statement.
        $row = $this->rowFor($props['tasks'], $this->taskId);
        $this->assertTrue($row['canEdit'] ?? false);
        $this->assertArrayNotHasKey('labelIds', $row);

        // A viewer's cell is a chip or a statement and nothing else: no
        // canEdit on the row at all.
        $viewer = $this->admin('labelviewer', ['module_tasks_view']);
        $this->spaces->addMember(
            Space::find($this->spaceId),
            (int) $viewer->id,
            SpaceMember::ROLE_VIEWER,
            (int) $this->owner->id
        );
        $this->access->flush();

        $readOnlyProps = $this->actingAs($viewer)
            ->get('/spaces/' . $this->spaceId . '?view=list')
            ->assertOk()
            ->inertiaProps();

        $readOnlyRow = $this->rowFor($readOnlyProps['tasks'], $this->taskId);
        $this->assertArrayNotHasKey('canEdit', $readOnlyRow, 'a viewer must not be handed the write-gating flag at all.');
        $this->assertArrayNotHasKey('labelIds', $readOnlyRow);
    }

    // ------------------------------------------- what a menu on a row may offer

    /**
     * ⚠️ EXACTLY WHAT THE WRITE ACCEPTS, which is the only reason this endpoint
     * exists: the space's own labels plus the org-wide ones, which is the
     * allowlist TaskService::setLabels() builds before it attaches anything. A
     * picker offering one label more than that is a control whose choice the
     * server silently drops — and "silently" is the part that matters, because
     * sync() takes the intersection rather than refusing.
     */
    public function test_the_labels_endpoint_offers_this_space_and_the_org_wide_ones(): void
    {
        $body = $this->actingAs($this->owner)
            ->getJson('/spaces/' . $this->spaceId . '/labels')
            ->assertStatus(200)
            ->json('labels');

        $ids = array_column($body, 'id');

        $this->assertContains($this->urgentLabel, $ids, "the space's own label was not offered");
        $this->assertContains($this->orgLabel, $ids, 'the org-wide label was not offered');

        // ⚠️ AND NOT ANOTHER BOARD'S. This is the whole point on My tasks: the
        // page's own vocabulary spans every board the reader can see, so a menu
        // built from it would offer board A's label for a task on board B.
        $this->assertNotContains($this->foreignLabel, $ids);
    }

    /**
     * The order is the one the picker draws, decided once on the server rather
     * than in each of the three places that list labels.
     */
    public function test_the_labels_come_back_in_name_order(): void
    {
        $names = array_column(
            $this->actingAs($this->owner)
                ->getJson('/spaces/' . $this->spaceId . '/labels')
                ->assertStatus(200)
                ->json('labels'),
            'name'
        );

        $sorted = $names;
        sort($sorted, SORT_NATURAL | SORT_FLAG_CASE);

        $this->assertSame($sorted, $names);
    }

    /**
     * ⚠️ THE COLOUR IS RE-CHECKED BEFORE IT LEAVES. It reaches a `style`
     * attribute in the browser, and rows predating the six-digit rule
     * LabelRequest now enforces still exist — a semicolon inside one opens a
     * second declaration that escaping does not stop. A colour that fails the
     * check comes back as null and the chip draws in the neutral style, which
     * is exactly what the server-rendered chip does.
     */
    public function test_a_colour_that_is_not_a_six_digit_hex_comes_back_as_nothing(): void
    {
        DB::table('labels')->where('id', $this->urgentLabel)->update([
            // ⚠️ SHORT ENOUGH FOR THE COLUMN, WHICH IS `varchar(20)`. The
            // original — `#fff; background: url(x)` — is 25 characters, so the
            // fixture died on a 22001 instead of storing the legacy row it is
            // about. It stays a colour that fails the six-digit rule AND
            // carries the semicolon that would open a second declaration.
            'color' => '#fff; url(x)',
        ]);

        $body = $this->actingAs($this->owner)
            ->getJson('/spaces/' . $this->spaceId . '/labels')
            ->assertStatus(200)
            ->json('labels');

        foreach ($body as $label) {
            if ((int) $label['id'] === $this->urgentLabel) {
                $this->assertNull($label['color']);

                return;
            }
        }

        $this->fail('the label under test was not offered at all');
    }

    /**
     * ⚠️ A READ IS SCOPED LIKE THE PAGE IT MIRRORS. A space nobody can see is a
     * 404 here as everywhere else, or this becomes a way to learn which spaces
     * exist and what anybody calls their labels.
     */
    public function test_a_space_the_reader_cannot_see_has_no_labels_to_offer(): void
    {
        $stranger = $this->admin('labelstranger', ['module_tasks_view']);

        $this->spaces->changeVisibility(
            Space::find($this->spaceId),
            'private',
            (int) $this->owner->id
        );
        $this->access->flush();

        $this->actingAs($stranger)
            ->getJson('/spaces/' . $this->spaceId . '/labels')
            ->assertStatus(404);
    }

    private function setLabels(array $ids)
    {
        return $this->actingAs($this->owner)
            ->postJson('/items/' . $this->taskId . '/labels', ['label_ids' => $ids]);
    }

    /**
     * @param array<int, array<string, mixed>> $tasks
     * @param int $taskId
     * @return array<string, mixed>
     */
    private function rowFor(array $tasks, int $taskId): array
    {
        foreach ($tasks as $row) {
            if ((int) $row['id'] === $taskId) {
                return $row;
            }
        }

        $this->fail("no row for task {$taskId} in this response.");
    }

    /**
     * @param array<int, array<string, mixed>> $columns
     * @param string $key
     * @return array<string, mixed>
     */
    private function columnFor(array $columns, string $key): array
    {
        foreach ($columns as $column) {
            if ($column['key'] === $key) {
                return $column;
            }
        }

        $this->fail("no {$key} column in the plan.");
    }

    /**
     * @return int[]
     */
    private function labelsOnTask(): array
    {
        return Task::find($this->taskId)
            ->labels()
            ->orderBy('labels.id')
            ->pluck('labels.id')
            ->map(fn ($id): int => (int) $id)
            ->all();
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
