<?php

namespace SentientOS\Tests\Tasks;

use App\Models\User;
use App\Models\Space;
use App\Models\SpaceMember;
use App\Services\SpaceFileLister;
use App\Services\TaskAccessService;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Inertia\Testing\AssertableInertia;
use Tests\TestCase;

/**
 * The superadmin usage page as a REQUEST — GET /system/usage.
 *
 * ⚠️ THIS FILE EXISTS BECAUSE NOTHING RENDERED THE PAGE. `TaskUsageReportTest`
 * exercises the service and `TaskRouteGuardTest` inspects the Route object's
 * middleware, so between them the whole screen — every card, the sort links,
 * and the heaviest-files table — had no coverage at all. A controller that
 * forgot a prop, a mistyped lang key or a broken view would still answer 200
 * with nothing here to notice.
 *
 * ⚠️ AND THE DISCLOSURE CONTRACT IS WORTH ASSERTING AT THIS LAYER TOO. The
 * service test proves the payload `TaskUsageReport` builds carries no space
 * name or task title. This one proves the whole Inertia response does not —
 * `UsageController::show()` also builds `product`, `workspaces` and `labels`,
 * which have their own ideas about what to name.
 *
 * ⚠️ THE PAGE IS REACT NOW, SO `assertSee` PROVES NOTHING HERE — see
 * dev-docs/2026-09-05-pijuapp-react-frontend.md §7/§19. `assertInertia`
 * reading a prop is the assertion that means what the old `assertSee` calls
 * meant; a whole-payload disclosure check reads every prop through
 * `inertiaProps()` instead of the rendered HTML, because there is no rendered
 * HTML to read a leak out of any more.
 *
 * Run with:
 *   PIJU_TEST_SUFFIX=usage php vendor/bin/phpunit tests/Tasks/UsagePageTest.php
 */
final class UsagePageTest extends TestCase
{
    private const MIGRATIONS = [
        '2026_08_17_153236_create_task_teams_and_spaces',
        '2026_08_17_155804_create_task_sections_and_tasks',
        '2026_08_23_120000_create_task_space_links',
        '2026_08_23_150000_drop_section_and_position_from_tasks',
        '2026_08_18_210000_add_project_activity_to_tasks',
        '2026_08_18_165746_add_type_and_approval_to_tasks',
        '2026_08_18_165747_create_task_custom_field_tables',
        '2026_08_17_172540_create_task_collaboration_tables',
        '2026_08_31_120000_add_space_id_to_task_events',
        '2026_08_31_140000_allow_board_rows_in_task_events',
        '2026_08_24_082314_add_comment_id_to_task_attachments',
        '2026_08_18_203900_add_personal_admin_to_task_spaces',
        '2026_08_18_103730_create_task_notifications_table',
        '2026_08_18_143810_create_task_view_preferences_table',
        '2026_08_23_170000_create_task_notes',
        '2026_08_23_183000_add_folders_and_pins_to_task_notes',
        '2026_08_23_210000_add_order_to_task_notes',
        // Turns every `user_id` above into `user_id`. Its POSITION here does
        // not matter — buildSchema() runs it last whatever the order.
        '2026_09_01_092000_rename_task_admin_columns_to_user',
    ];

    /** The board's name and the task's title. Neither may reach the page. */
    private const SPACE_NAME = 'Board nobody may read';
    private const TASK_TITLE = 'Reorganise the whole department';

    /** The file name the page is allowed — and meant — to draw. */
    private const HEAVY_FILE = 'Contract with the supplier.pdf';

    private User $root;
    private User $staff;
    private int $spaceId = 0;
    private int $taskId = 0;

    protected function setUp(): void
    {
        parent::setUp();


        $this->buildSchema();

        $this->root = $this->admin('root', true, []);
        $this->staff = $this->admin('staff', false, ['module_tasks_view', 'module_tasks_edit']);

        // Private, and the superadmin is NOT on it — which is the arrangement
        // the whole page is about: it counts what its reader cannot open.
        $this->spaceId = (int) DB::table('spaces')->insertGetId([
            'name' => self::SPACE_NAME,
            'visibility' => Space::VISIBILITY_PRIVATE,
            'owner_user_id' => (int) $this->staff->id,
            'created_by' => (int) $this->staff->id,
        ]);

        DB::table('space_members')->insert([
            'space_id' => $this->spaceId,
            'user_id' => (int) $this->staff->id,
            'role' => SpaceMember::ROLE_OWNER,
        ]);

        $this->taskId = (int) DB::table('tasks')->insertGetId([
            'space_id' => $this->spaceId,
            'title' => self::TASK_TITLE,
            'created_by' => (int) $this->staff->id,
            'assigned_to' => (int) $this->staff->id,
        ]);

        DB::table('space_links')->insert([
            'task_id' => $this->taskId,
            'space_id' => $this->spaceId,
            'is_home' => true,
            'is_listed' => true,
        ]);

        $this->attachment(self::HEAVY_FILE, 1_468_006, (int) $this->staff->id);

        app(TaskAccessService::class)->flush();
    }

    public function test_the_page_renders_for_a_superadmin(): void
    {
        $this->assertFalse(
            app(TaskAccessService::class)->canView($this->spaceId, (int) $this->root->id),
            'The arrangement is wrong if the superadmin can already read the board.'
        );

        $this->actingAs($this->root)->get('/system/usage')
            ->assertStatus(200)
            ->assertInertia(fn (AssertableInertia $page) => $page
                ->component('System/Usage')
                ->where('labels.filesHeading', __('app.usage_files_heading'))
                ->where('labels.heaviestHeading', __('app.usage_heaviest_heading'))
                ->where('files.0.label', __('app.usage_total_files'))
                // The instance's own weight, worded the way the cards word it.
                ->where('files.1.value', SpaceFileLister::weightLabel(1_468_006)));
    }

    /**
     * ⚠️ THE ONE DELIBERATE DISCLOSURE, ASSERTED WHERE THE READER SEES IT.
     */
    public function test_the_page_names_the_heaviest_file_and_who_uploaded_it(): void
    {
        $this->actingAs($this->root)->get('/system/usage')
            ->assertStatus(200)
            ->assertInertia(fn (AssertableInertia $page) => $page
                ->component('System/Usage')
                ->where('heaviest.0.name', self::HEAVY_FILE)
                ->where('heaviest.0.who', 'Staff'));
    }

    /**
     * ⚠️ AND NOTHING AROUND IT. The file is on a board this reader is refused
     * and on a task they cannot open; naming either would turn the row from a
     * name to go and look for into a way in.
     *
     * ⚠️ EVERY PROP, NOT ONE. There is no rendered HTML any more to grep a
     * leak out of, so this reads the whole Inertia payload back through
     * `inertiaProps()` and checks the entire serialised thing.
     */
    public function test_the_page_never_names_the_board_or_the_task_the_file_is_on(): void
    {
        $props = $this->actingAs($this->root)
            ->get('/system/usage')
            ->assertStatus(200)
            ->inertiaProps();

        $serialized = (string) json_encode($props);

        $this->assertStringNotContainsString(self::SPACE_NAME, $serialized);
        $this->assertStringNotContainsString(self::TASK_TITLE, $serialized);
        // No link into the work either — the row is text, not an anchor.
        $this->assertStringNotContainsString('/spaces/' . $this->spaceId, $serialized);
        $this->assertStringNotContainsString('/items/' . $this->taskId, $serialized);
    }

    /**
     * ⚠️ THE CARD THAT MAKES THE PAGE ADD UP. Deleting an admin nulls
     * `uploaded_by` on their files, and the per-person columns group by that
     * column — so without this pair the FILES card is bigger than the Files
     * column beneath it and the page says nothing about why.
     */
    public function test_the_unattributed_cards_appear_only_once_a_file_has_lost_its_uploader(): void
    {
        $this->actingAs($this->root)->get('/system/usage')
            ->assertStatus(200)
            // Count and size only — nobody has lost an uploader yet.
            ->assertInertia(fn (AssertableInertia $page) => $page
                ->component('System/Usage')
                ->has('files', 2));

        DB::table('attachments')->update(['uploaded_by' => null]);

        $this->actingAs($this->root)->get('/system/usage')
            ->assertStatus(200)
            ->assertInertia(fn (AssertableInertia $page) => $page
                ->component('System/Usage')
                ->has('files', 4)
                ->where('files.2.label', __('app.usage_total_files_unattributed'))
                // Still named, still weighed — it is on the disk either way.
                ->where('heaviest.0.name', self::HEAVY_FILE)
                ->where('heaviest.0.who', __('app.files_uploader_unknown')));
    }

    /**
     * ⚠️ `usage_never` IS THE PEOPLE TABLE'S WORD. `task_attachments.created_at`
     * is nullable, and "Never" against a file that plainly exists reads as
     * "never uploaded".
     */
    public function test_a_file_with_no_upload_date_does_not_say_never(): void
    {
        DB::table('attachments')->update(['created_at' => null]);

        $this->actingAs($this->root)->get('/system/usage')
            ->assertStatus(200)
            ->assertInertia(fn (AssertableInertia $page) => $page
                ->component('System/Usage')
                ->where('heaviest.0.when', __('app.usage_heaviest_no_date')));
    }

    /**
     * ⚠️ THE PAGE IS SUPERADMIN-ONLY, and holding the module is not that.
     * `TaskRouteGuardTest` asserts the middleware is on the route; this asserts
     * the middleware does what the route expects of it.
     */
    public function test_somebody_who_merely_holds_the_module_is_refused(): void
    {
        $response = $this->actingAs($this->staff)->get('/system/usage');

        // 403 exactly, measured rather than assumed: a range of "not 200"
        // would keep passing if the page started redirecting to a login the
        // reader is already past, which is a different bug wearing a pass.
        $response->assertStatus(403);
        $this->assertStringNotContainsString(self::HEAVY_FILE, (string) $response->getContent());
    }

    /**
     * ⚠️ AND IT DRAWS WITH NOTHING IN IT. The empty state is the first thing a
     * fresh instance sees, and it is the one path no fixture normally covers.
     */
    public function test_the_page_renders_on_an_instance_with_no_files(): void
    {
        DB::table('attachments')->delete();

        $this->actingAs($this->root)->get('/system/usage')
            ->assertStatus(200)
            ->assertInertia(fn (AssertableInertia $page) => $page
                ->component('System/Usage')
                ->has('heaviest', 0)
                ->has('files', 2));
    }

    /**
     * @param string $name
     * @param int $bytes
     * @param int|null $uploadedBy
     * @return void
     */
    private function attachment(string $name, int $bytes, ?int $uploadedBy): void
    {
        DB::table('attachments')->insert([
            'task_id' => $this->taskId,
            'filename' => 'stored.pdf',
            'original_name' => $name,
            'mime_type' => 'application/pdf',
            'size_bytes' => $bytes,
            'storage_path' => 'tasks/' . $this->taskId . '/stored.pdf',
            'uploaded_by' => $uploadedBy,
            'created_at' => '2026-08-20 09:30:00',
        ]);
    }

    /**
     * @param string $name
     * @param bool $superadmin
     * @param string[] $permissions
     * @return User
     */
    private function admin(string $name, bool $superadmin, array $permissions): User
    {
        $id = (int) DB::table('users')->insertGetId([
            'username' => $name,
            'email' => $name . '@example.test',
            'full_name' => ucfirst($name),
            'is_superadmin' => $superadmin,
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

    private function buildSchema(): void
    {
        // Nothing to build: the baseline migration owns the schema, and
        // Tests\TestCase runs it once per suite. This method used to
        // assemble the tables by requiring migration files by name.
        \App\Support\Settings::clearCache();
    }
}
