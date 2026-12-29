<?php

namespace SentientOS\Tests\Tasks;

use App\Models\User;
use App\Models\Task;
use App\Models\Space;
use App\Services\Admin\AdminAuthService;
use App\Services\TaskAccessService;
use App\Services\TaskComposeDefaults;
use App\Services\TaskNotifier;
use App\Services\TaskSpaceService;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Tests\TestCase;

/**
 * What the quick-add box is allowed to know before anybody types into it.
 *
 * Two reads, and between them they name every board a reader may file work
 * into and every person, label and column on one of them. That is a lot of
 * vocabulary to hand out, so the whole of this file is about what must NOT be
 * in the answer:
 *
 *  - a board they can only READ — offering it is offering a 403;
 *  - an ARCHIVED board — hidden from every other picker in the product;
 *  - a board they cannot see at all — a 404, never a 403, or the refusal
 *    confirms a private space is there;
 *  - somebody who cannot open the board — assignment does not grant access, so
 *    a name in that menu is a name the write would refuse.
 *
 * And one thing that must not HAPPEN: opening the picker must not create the
 * reader's personal space. `personalFor()` writes, which is why `/tasks/mine`
 * is the only GET in this product that may.
 *
 * Run with:
 *   docker exec -e DB_CONNECTION=sqlite -e DB_DATABASE=:memory: sentient-os-app \
 *     php vendor/bin/phpunit tests/Tasks/QuickAddOptionsTest.php
 */
final class QuickAddOptionsTest extends TestCase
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
        // The labels live here, with the rest of what hangs off a task.
        '2026_08_17_172540_create_task_collaboration_tables',
        '2026_08_31_120000_add_space_id_to_task_events',
        '2026_08_31_140000_allow_board_rows_in_task_events',
        // A file can arrive with a comment, so `task_attachments` carries the
        // comment that brought it — the drawer payload eager-loads that
        // relation on every open.
        '2026_08_24_082314_add_comment_id_to_task_attachments',
        // `personal_user_id` is the column both endpoints turn on.
        '2026_08_18_203900_add_personal_admin_to_task_spaces',
        // What this reader's box opens holding rides the boards read.
        '2026_08_26_192229_create_task_compose_preferences_table',
        '2026_08_27_094605_add_default_duration_to_task_compose_preferences',
        '2026_08_28_092000_add_working_window_to_task_compose_preferences',
        // Turns every `user_id` above into `user_id`. Its POSITION here does
        // not matter — buildSchema() runs it last whatever the order.
        '2026_09_01_092000_rename_task_admin_columns_to_user',
    ];

    private TaskAccessService $access;
    private TaskSpaceService $spaces;

    private User $owner;
    private User $viewer;
    private User $stranger;

    private int $spaceId = 0;

    protected function setUp(): void
    {
        parent::setUp();


        $this->buildSchema();

        $this->access = app(TaskAccessService::class);
        $this->access->flush();
        $this->spaces = new TaskSpaceService($this->access, new TaskNotifier($this->access));

        $this->owner = $this->admin('owner', ['module_tasks_view', 'module_tasks_edit']);
        $this->viewer = $this->admin('viewer', ['module_tasks_view']);
        $this->stranger = $this->admin('stranger', ['module_tasks_view', 'module_tasks_edit']);
        $this->access->flush();

        $this->spaceId = (int) $this->spaces->create(['name' => 'Ops'], (int) $this->owner->id)->id;
        $this->access->flush();
    }

    // ───────────────────────────────────────────────────────── the board list

    public function test_a_board_the_reader_may_write_in_is_offered(): void
    {
        $this->boards($this->owner)
            ->assertStatus(200)
            ->assertJson(['success' => true, 'boards' => [['id' => $this->spaceId, 'name' => 'Ops']]]);
    }

    /**
     * ⚠️ A board somebody may READ is not a board they may add to. Offering it
     * would be offering a destination whose create answers 403.
     */
    public function test_a_board_the_reader_may_only_read_is_not_offered(): void
    {
        $this->spaces->addMember(
            Space::find($this->spaceId),
            (int) $this->viewer->id,
            'viewer',
            (int) $this->owner->id
        );
        $this->access->flush();

        $this->boards($this->viewer)
            ->assertStatus(200)
            ->assertJson(['success' => true, 'boards' => []]);
    }

    public function test_a_board_the_reader_cannot_see_at_all_is_not_offered(): void
    {
        $this->boards($this->stranger)
            ->assertStatus(200)
            ->assertJson(['success' => true, 'boards' => []]);
    }

    /**
     * Hidden from every other picker in the product, and adding work to one is
     * adding work nobody will look at.
     */
    public function test_an_archived_board_is_not_offered(): void
    {
        $this->spaces->archive(Space::find($this->spaceId), (int) $this->owner->id);
        $this->access->flush();

        $this->boards($this->owner)
            ->assertStatus(200)
            ->assertJson(['success' => true, 'boards' => []]);
    }

    /**
     * ⚠️ It is the picker's own first option under its own name, reached by an
     * endpoint that takes no space id. Listed here as an ordinary board it
     * would be the same destination twice, by two routes, one of them wrong.
     */
    public function test_the_personal_space_is_never_an_ordinary_board(): void
    {
        $personal = $this->spaces->personalFor((int) $this->owner->id);
        $this->access->flush();

        $payload = $this->boards($this->owner)->assertStatus(200)->json();

        $this->assertSame(
            [$this->spaceId],
            array_column($payload['boards'], 'id'),
            'The personal space was listed among the shared boards.'
        );
        $this->assertSame((int) $personal->id, $payload['personal']['id']);
    }

    /**
     * ⚠️ THE POINT OF personalIfExists(). Opening a picker is not asking for a
     * board to be made — `/tasks/mine` is the only GET in this product allowed
     * to write, and this must not become the second.
     */
    public function test_asking_for_the_boards_does_not_create_a_personal_space(): void
    {
        $before = DB::table('spaces')->whereNotNull('personal_user_id')->count();

        $payload = $this->boards($this->owner)->assertStatus(200)->json();

        $this->assertNull($payload['personal']['id'], 'A personal space was invented for somebody who has none.');
        // ⚠️ Against the translator, not against an English literal: the suite
        // runs in Italian and two of the three instances do too. What matters
        // is that the name is the one personalFor() would give the board, not
        // a word this endpoint invented.
        $this->assertSame(
            (string) __('app.personal_space'),
            $payload['personal']['name'],
            'The unmade board is named by something other than the translator.'
        );
        $this->assertSame(
            $before,
            DB::table('spaces')->whereNotNull('personal_user_id')->count(),
            'Opening the quick-add picker created a personal space.'
        );
    }

    /**
     * A renamed personal board keeps its name here: two names for one
     * destination is one name too many.
     */
    public function test_a_renamed_personal_space_is_offered_under_its_own_name(): void
    {
        $personal = $this->spaces->personalFor((int) $this->owner->id);
        $personal->name = 'Inbox';
        $personal->save();
        $this->access->flush();

        $this->boards($this->owner)
            ->assertStatus(200)
            ->assertJson(['personal' => ['id' => (int) $personal->id, 'name' => 'Inbox']]);
    }

    /**
     * ⚠️ NOWHERE TO PUT IT IS AN ANSWER, not an error. A view-only admin may
     * write in no board and cannot have a personal space — making one needs
     * module edit — so the box can say so instead of failing with a 403.
     */
    public function test_a_view_only_admin_is_told_there_is_nowhere_to_file(): void
    {
        $this->boards($this->viewer)
            ->assertStatus(200)
            ->assertJson(['success' => true, 'boards' => [], 'personal' => ['id' => null]]);
    }

    // ─────────────────────────────────────────────── one board's vocabulary

    public function test_a_board_answers_with_its_sections_labels_and_people(): void
    {
        $space = Space::find($this->spaceId);

        $todo = $this->spaces->createSection($space, 'To do', (int) $this->owner->id);
        $done = $this->spaces->createSection($space, 'Done', (int) $this->owner->id, true);
        $mine = $this->spaces->createLabel($space, 'Finance', '#c1554a', (int) $this->owner->id);
        $org = $this->spaces->createLabel(null, 'Board', '#667eea', (int) $this->owner->id);
        $this->access->flush();

        $payload = $this->context($this->owner, $this->spaceId)->assertStatus(200)->json();

        $this->assertSame(
            [(int) $todo->id, (int) $done->id],
            array_column($payload['sections'], 'id'),
            'Sections come back in the order the board draws them.'
        );
        // ⚠️ Filing into this one COMPLETES the task on arrival, so the box has
        // to be able to say so before somebody drops work into it.
        $this->assertFalse($payload['sections'][0]['is_done']);
        $this->assertTrue($payload['sections'][1]['is_done']);

        $this->assertSame(
            ['Board', 'Finance'],
            array_column($payload['labels'], 'name'),
            'The org-wide labels belong to every board, alphabetically with the rest.'
        );
        $this->assertSame([(int) $org->id, (int) $mine->id], array_column($payload['labels'], 'id'));

        $this->assertSame(
            [(int) $this->owner->id],
            array_column($payload['users'], 'id'),
            'Only people who can already open the board.'
        );
    }

    /**
     * ⚠️ A label from ANOTHER board is not in this board's vocabulary — it is
     * not in the allowlist `setLabels()` builds either, so offering it would be
     * a menu whose choice the write silently drops.
     */
    public function test_another_boards_label_is_not_offered(): void
    {
        $elsewhere = $this->spaces->create(['name' => 'Elsewhere'], (int) $this->owner->id);
        $this->access->flush();
        $this->spaces->createLabel($elsewhere, 'Somebody elses', null, (int) $this->owner->id);

        $payload = $this->context($this->owner, $this->spaceId)->assertStatus(200)->json();

        $this->assertSame([], array_column($payload['labels'], 'name'));
    }

    /**
     * ⚠️ 404 AND NEVER 403. A 403 says "this exists and you may not have it",
     * which for a private board discloses the one fact it is meant to keep.
     */
    public function test_a_board_the_reader_cannot_see_is_a_404(): void
    {
        $this->context($this->stranger, $this->spaceId)->assertStatus(404);
    }

    /**
     * A board that does not exist and a board they cannot see must be
     * indistinguishable from outside.
     */
    public function test_a_board_that_does_not_exist_is_the_same_404(): void
    {
        $this->context($this->owner, $this->spaceId + 5000)->assertStatus(404);
    }

    /**
     * ⚠️ A READ, so a viewer gets it. They may not file into this board, but
     * they can already see every name on it — and the vocabulary endpoint is
     * also what the drawer's own menus would ask.
     */
    public function test_a_viewer_may_read_a_boards_vocabulary(): void
    {
        $this->spaces->addMember(
            Space::find($this->spaceId),
            (int) $this->viewer->id,
            'viewer',
            (int) $this->owner->id
        );
        $this->access->flush();

        $this->context($this->viewer, $this->spaceId)->assertStatus(200);
    }

    // ───────────────────────────────── what a new task starts out as

    /**
     * ⚠️ ON THIS READ RATHER THAN ON EVERY PAGE. The quick-add partial used to
     * resolve the reader's defaults in Blade, which is one query per page in
     * the product — Trash, Spaces, Settings and every board — for a box usually
     * never opened. This request is made exactly when it is.
     */
    public function test_the_boards_read_carries_what_a_new_task_starts_out_as(): void
    {
        app(TaskComposeDefaults::class)->remember(
            (int) $this->owner->id,
            Task::PRIORITY_HIGH,
            TaskComposeDefaults::DUE_TOMORROW,
            30,
            null,
            null
        );

        $this->boards($this->owner)
            ->assertStatus(200)
            ->assertJsonPath('defaults.due', 'tomorrow')
            ->assertJsonPath('defaults.priority', 'high')
            // ⚠️ THE LENGTH RIDES THE SAME READ, and it is the one answer the
            // box cannot seed the sentence with on its own: it is spent where a
            // time is given, so the box needs it in hand before Enter.
            ->assertJsonPath('defaults.duration', 30);
    }

    /**
     * ⚠️ THE THREE ANSWERS AND NOT THE FLAG BESIDE THEM. `chosen` tells "never
     * opened the tab" from "chose nothing", which only the settings screen has
     * to know; sending it here would be a fourth state for the box to carry.
     */
    public function test_a_reader_who_has_chosen_nothing_gets_three_nulls(): void
    {
        $answer = $this->boards($this->owner)->assertStatus(200);

        $answer->assertJsonPath('defaults.due', null);
        $answer->assertJsonPath('defaults.priority', null);
        $answer->assertJsonPath('defaults.duration', null);
        $keys = array_keys((array) $answer->json('defaults'));
        sort($keys);

        $this->assertSame(['due', 'duration', 'priority'], $keys);
    }

    // ────────────────────────────────────────────────────────────── the rig

    /**
     * @param User $as
     * @return \Illuminate\Testing\TestResponse
     */
    private function boards(User $as)
    {
        AdminAuthService::clearCache();

        return $this->actingAs($as)->getJson('/quick-add/boards');
    }

    /**
     * @param User $as
     * @param int $spaceId
     * @return \Illuminate\Testing\TestResponse
     */
    private function context(User $as, int $spaceId)
    {
        AdminAuthService::clearCache();

        return $this->actingAs($as)->getJson('/spaces/' . $spaceId . '/quick-add');
    }

    /**
     * @return void
     */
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
