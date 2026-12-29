<?php

namespace Tests\Feature;

use App\Models\Identity;
use App\Models\User;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Tests\TestCase;

/**
 * Reading one Sentient OS instance's Tasks data in.
 *
 * ⚠️ WHAT THIS IS GUARDING IS SILENT LOSS. An importer that drops a row, points
 * a task at the wrong space, or attaches one person's work to another produces
 * a database that looks entirely healthy — the only witness is somebody who
 * remembers what they had.
 *
 * @package Tests\Feature
 */
class ImportSentientOsTest extends TestCase
{
    private string $file;

    protected function setUp(): void
    {
        parent::setUp();

        $this->file = sys_get_temp_dir() . '/piju-import-test-' . getmypid() . '.json';
    }

    protected function tearDown(): void
    {
        @unlink($this->file);

        parent::tearDown();
    }

    /**
     * @param array<string, mixed> $overrides
     * @return string
     */
    private function export(array $overrides = []): string
    {
        // ⚠️ `tables` MERGES, EVERYTHING ELSE REPLACES. array_replace_recursive
        // merges lists BY INDEX, so an override of `table_order` or `admins`
        // silently kept whatever the base had at the later positions — a test
        // that thought it was importing one table imported four.
        $base = [
            'format' => 1,
            'provider' => '4l1',
            'exported_at' => '2026-09-01T12:00:00+00:00',
            'admins' => [
                ['id' => 8, 'email' => 'alex@example.test', 'username' => 'ale', 'full_name' => 'Ale', 'language' => 'it', 'is_active' => true],
                ['id' => 9, 'email' => 'giulia@example.test', 'username' => 'giulia', 'full_name' => 'Giulia', 'language' => 'it', 'is_active' => true],
            ],
            'table_order' => ['task_spaces', 'task_sections', 'tasks', 'task_space_links'],
            'tables' => [
                'task_spaces' => [
                    ['id' => 3, 'name' => 'Comunicazione', 'visibility' => 'module', 'owner_admin_id' => 8, 'created_by' => 8, 'created_at' => '2026-08-01 10:00:00'],
                ],
                'task_sections' => [
                    ['id' => 5, 'space_id' => 3, 'name' => 'Doing', 'rank' => 'm', 'position' => 1, 'created_by' => 8, 'created_at' => '2026-08-01 10:00:00'],
                ],
                'tasks' => [
                    ['id' => 40, 'space_id' => 3, 'title' => 'Parent', 'parent_task_id' => null, 'assigned_to' => 9, 'created_by' => 8, 'created_at' => '2026-08-01 10:00:00'],
                    ['id' => 41, 'space_id' => 3, 'title' => 'Child', 'parent_task_id' => 40, 'assigned_to' => null, 'created_by' => 8, 'created_at' => '2026-08-01 10:00:00'],
                ],
                'task_space_links' => [
                    ['id' => 70, 'task_id' => 40, 'space_id' => 3, 'section_id' => 5, 'rank' => 'm', 'position' => 1, 'is_home' => 1, 'is_listed' => 1, 'linked_at' => '2026-08-01 10:00:00', 'linked_by' => 8],
                    ['id' => 71, 'task_id' => 41, 'space_id' => 3, 'section_id' => 5, 'rank' => 'n', 'position' => 2, 'is_home' => 1, 'is_listed' => 1, 'linked_at' => '2026-08-01 10:00:00', 'linked_by' => 8],
                ],
            ],
            'attachments' => [],
            'skipped_attachments' => [],
            'missing_tables' => [],
        ];

        $export = $overrides;
        $export += $base;
        $export['tables'] = array_replace_recursive($base['tables'], $overrides['tables'] ?? []);

        file_put_contents($this->file, json_encode($export));

        return $this->file;
    }

    /**
     * @param array<string, mixed> $overrides
     * @param array<int, string> $extra
     * @return \Illuminate\Testing\PendingCommand|int
     */
    private function import(array $overrides = [], array $extra = [])
    {
        return $this->artisan('piju:import', array_merge([
            'file' => $this->export($overrides),
            '--tenant-name' => '4L1',
        ], $extra));
    }

    // ------------------------------------------------------------ the happy path

    public function test_it_creates_the_people_the_workspace_and_the_work(): void
    {
        $this->import()->assertSuccessful();

        $this->assertSame(2, Identity::where('provider', '4l1')->count());
        $this->assertSame(2, User::whereIn('email', ['alex@example.test', 'giulia@example.test'])->count());

        $tenantId = DB::connection('pgsql_provisioning')->table('tenants')
            ->where('sso_provider', '4l1')->value('id');
        $this->assertNotNull($tenantId);

        $this->assertSame(1, DB::table('spaces')->where('tenant_id', $tenantId)->count());
        $this->assertSame(2, DB::table('tasks')->where('tenant_id', $tenantId)->count());
        $this->assertSame(2, DB::table('space_links')->where('tenant_id', $tenantId)->count());
    }

    /**
     * ⚠️ `time_entries.updated_at` IS NOT NULL NOW (the sync feed walks it),
     * and a source row may carry a null there.
     */
    public function test_a_time_entry_with_no_updated_at_is_imported_with_one(): void
    {
        $this->import([
            'table_order' => ['task_spaces', 'task_sections', 'tasks', 'task_space_links', 'task_time_entries'],
            'tables' => ['task_time_entries' => [
                ['id' => 90, 'task_id' => 40, 'admin_id' => 8, 'minutes' => 25, 'entry_date' => '2026-08-02',
                    'created_at' => '2026-08-02 09:00:00', 'updated_at' => null],
            ]],
        ])->assertSuccessful();

        $tenantId = (int) DB::connection('pgsql_provisioning')->table('tenants')->where('sso_provider', '4l1')->value('id');
        \App\Support\Tenancy\TenantContext::apply([$tenantId], $tenantId);

        $this->assertStringStartsWith('2026-08-02 09:00:00', (string) DB::table('time_entries')->value('updated_at'));
    }

    public function test_module_visibility_becomes_tenant(): void
    {
        // There is no module gate in this product; a CHECK constraint refuses
        // the old word, so importing it untranslated fails loudly rather than
        // creating a space nobody can open.
        $this->import()->assertSuccessful();

        $this->assertSame('tenant', DB::table('spaces')->value('visibility'));
    }

    public function test_ids_are_remapped_and_references_follow_them(): void
    {
        // ⚠️ THE ONE THAT MATTERS MOST. Three instances merge into one database
        // that already holds rows, so every source id collides by construction.
        // A bulk insert keeping them would look right for the first instance
        // and attach the second's tasks to the first's spaces.
        $this->import()->assertSuccessful();

        $space = DB::table('spaces')->first();
        $this->assertNotSame(3, (int) $space->id, 'The source id was preserved.');

        $parent = DB::table('tasks')->where('title', 'Parent')->first();
        $child = DB::table('tasks')->where('title', 'Child')->first();

        $this->assertSame((int) $space->id, (int) $parent->space_id);
        $this->assertSame((int) $parent->id, (int) $child->parent_task_id, 'The self-reference did not follow the map.');

        $section = DB::table('sections')->first();
        foreach (DB::table('space_links')->get() as $link) {
            $this->assertSame((int) $space->id, (int) $link->space_id);
            $this->assertSame((int) $section->id, (int) $link->section_id);
        }
    }

    public function test_the_assignee_follows_the_person_map(): void
    {
        $this->import()->assertSuccessful();

        $giulia = User::where('email', 'giulia@example.test')->firstOrFail();
        $parent = DB::table('tasks')->where('title', 'Parent')->first();

        $this->assertSame($giulia->id, (int) $parent->assigned_to);
    }

    public function test_running_it_twice_does_not_duplicate_the_people(): void
    {
        $this->import()->assertSuccessful();
        $before = User::count();

        $this->import()->assertSuccessful();

        $this->assertSame($before, User::count());
        $this->assertSame(2, Identity::where('provider', '4l1')->count());
    }

    // ---------------------------------------------------------------- refusals

    public function test_an_address_that_already_has_an_account_stops_the_import(): void
    {
        $existing = DB::connection('pgsql_provisioning')->table('users')->insertGetId([
            'name' => 'Someone', 'email' => 'alex@example.test',
            'password_hash' => Hash::make('unrelated'), 'is_active' => true,
            'created_at' => now(), 'updated_at' => now(),
        ]);

        // ⚠️ THE MESSAGE IS PART OF THE ASSERTION, and without it this test
        // passes for the wrong reason: with the check removed the insert still
        // fails, on the unique index, and `assertFailed()` cannot tell a
        // considered refusal from a 23505 nobody can act on. What the operator
        // needs is the flag to pass, not the constraint that was violated.
        $this->import()
            ->expectsOutputToContain('--link=8:' . $existing)
            ->assertFailed();

        // Nothing was written — not the other admin, not the work.
        $this->assertSame(0, Identity::count());
        $this->assertSame(0, DB::table('tasks')->count());
        $this->assertSame(1, User::where('id', $existing)->count());
    }

    public function test_link_attaches_the_admin_to_an_account_that_already_exists(): void
    {
        $existing = (int) DB::connection('pgsql_provisioning')->table('users')->insertGetId([
            'name' => 'Alessandro', 'email' => 'alex@example.test',
            'password_hash' => Hash::make('unrelated'), 'is_active' => true,
            'created_at' => now(), 'updated_at' => now(),
        ]);

        $this->import([], ['--link' => ["8:{$existing}"]])->assertSuccessful();

        $identity = Identity::where('provider', '4l1')->where('subject', '8')->firstOrFail();
        $this->assertSame($existing, (int) $identity->user_id);

        $parent = DB::table('tasks')->where('title', 'Parent')->first();
        $this->assertSame($existing, (int) $parent->created_by);
    }

    public function test_a_row_whose_required_reference_is_missing_is_skipped_not_nulled(): void
    {
        // A space_link pointing at a task that is not in the export. Inserting
        // it would break the NOT NULL constraint; inserting it on a nullable
        // column would put a row in the database every later query has to
        // remember to ignore.
        $this->import([
            'tables' => ['task_space_links' => [
                2 => ['id' => 72, 'task_id' => 999, 'space_id' => 3, 'section_id' => 5, 'rank' => 'o', 'is_home' => 1, 'is_listed' => 1, 'linked_at' => '2026-08-01 10:00:00', 'linked_by' => 8],
            ]],
        ])->assertSuccessful();

        $this->assertSame(2, DB::table('space_links')->count(), 'The orphan link was imported.');
    }

    public function test_a_link_to_the_projects_module_stops_the_import(): void
    {
        // Measured zero across all three instances. If one ever carries a link,
        // dropping it silently would be indistinguishable from it never having
        // been there.
        $this->import([
            'tables' => ['task_spaces' => [
                0 => ['project_id' => 12],
            ]],
        ])->assertFailed();
    }

    // ------------------------------------------------------------ merged people

    public function test_two_admins_who_are_one_person_merge_without_losing_the_import(): void
    {
        // ⚠️ FOUR OF THE FOURTEEN ADMIN ROWS ACROSS THE THREE INSTANCES ARE THE
        // SAME HUMAN, two of them at the same instance. Linking both to one
        // account is the whole point of the tenancy design — and it makes every
        // per-user unique key collide. Found in rehearsal, where the second
        // `preferences` row stopped the import dead.
        $existing = (int) DB::connection('pgsql_provisioning')->table('users')->insertGetId([
            'name' => 'Alessandro', 'email' => 'personal@example.test',
            'password_hash' => Hash::make('unrelated'), 'is_active' => true,
            'created_at' => now(), 'updated_at' => now(),
        ]);

        $this->import([
            'table_order' => ['task_spaces', 'task_sections', 'tasks', 'task_space_links', 'task_preferences'],
            'tables' => [
                'task_preferences' => [
                    ['id' => 1, 'admin_id' => 8, 'key' => 'theme', 'value' => '"dark"', 'created_at' => '2026-08-01 10:00:00', 'updated_at' => '2026-08-01 10:00:00'],
                    ['id' => 2, 'admin_id' => 9, 'key' => 'theme', 'value' => '"light"', 'created_at' => '2026-08-01 10:00:00', 'updated_at' => '2026-08-01 10:00:00'],
                ],
            ],
        ], ['--link' => ["8:{$existing}", "9:{$existing}"]])->assertSuccessful();

        $this->assertSame(1, DB::table('preferences')->where('key', 'theme')->count());

        // ⚠️ AND THE REST OF THE IMPORT SURVIVED IT. The failure this replaces
        // was not "one preference lost" — it was the whole transaction rolling
        // back, with 158 tasks in it.
        $this->assertSame(2, DB::table('tasks')->count());
    }

    public function test_a_duplicate_on_a_table_other_rows_point_at_stops_the_import(): void
    {
        // Dropping a duplicate `preferences` row costs a setting; dropping a
        // duplicate `spaces` row costs every task, link and membership that
        // pointed at it, each then skipped for an unresolvable space. That is
        // how a wrong unique index emptied a whole workspace in rehearsal,
        // and it printed as a merge.
        $this->import([
            'table_order' => ['task_spaces'],
            'tables' => ['task_spaces' => [
                ['id' => 3, 'name' => 'Mine', 'visibility' => 'private', 'personal_admin_id' => 8, 'created_by' => 8, 'created_at' => '2026-08-01 10:00:00'],
                ['id' => 4, 'name' => 'Mine again', 'visibility' => 'private', 'personal_admin_id' => 8, 'created_by' => 8, 'created_at' => '2026-08-01 10:00:00'],
            ]],
        ])->expectsOutputToContain('other rows point at')->assertFailed();

        $this->assertSame(0, DB::table('spaces')->count(), 'A half-imported workspace was left behind.');
    }

    public function test_a_person_has_a_personal_space_in_each_workspace(): void
    {
        // The baseline carried `UNIQUE (personal_user_id)` over from an
        // application where one database was one workspace. Here it meant
        // one personal space per person ACROSS EVERY workspace, and the
        // second instance's import lost theirs — along with everything pointing
        // at it.
        $this->import([
            'table_order' => ['task_spaces'],
            'tables' => ['task_spaces' => [
                ['id' => 3, 'name' => 'Mine at 4L1', 'visibility' => 'private', 'personal_admin_id' => 8, 'created_by' => 8, 'created_at' => '2026-08-01 10:00:00'],
            ]],
        ])->assertSuccessful();

        $userId = (int) User::where('email', 'alex@example.test')->value('id');

        $this->import([
            'provider' => 'ripa-network',
            'admins' => [['id' => 1, 'email' => 'alex@example.test', 'username' => 'ale', 'full_name' => 'Ale', 'language' => 'it', 'is_active' => true]],
            'table_order' => ['task_spaces'],
            'tables' => ['task_spaces' => [
                ['id' => 4, 'name' => 'Mine at Ripa', 'visibility' => 'private', 'personal_admin_id' => 1, 'created_by' => 1, 'created_at' => '2026-08-01 10:00:00'],
            ]],
        ], ['--link' => ["1:{$userId}"], '--tenant-name' => 'Ripa Network'])->assertSuccessful();

        $this->assertSame(
            2,
            DB::connection('pgsql_reporting')->table('spaces')->where('personal_user_id', $userId)->count(),
            'The second workspace\'s personal space did not arrive.'
        );
    }

    public function test_it_refuses_a_file_that_is_not_an_export(): void
    {
        file_put_contents($this->file, json_encode(['hello' => 'world']));

        $this->artisan('piju:import', ['file' => $this->file])->assertFailed();
    }
}
