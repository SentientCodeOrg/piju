<?php

namespace Tests\Feature;

use App\Models\User;
use App\Services\TenantProvisioner;
use App\Support\PublicFacts;
use App\Support\Tenancy\TenantContext;
use Illuminate\Support\Facades\DB;
use Inertia\Testing\AssertableInertia;
use Tests\TestCase;

/**
 * Taking your data with you.
 *
 * ⚠️ WHAT THIS FILE PROVES: the personal export reaches EVERY workspace the
 * person is in and nobody else's rows; no secret column ever leaves; the
 * workspace export is the admin's and names one workspace; the CSV zip has a
 * file per board with the tasks on it; and the public page's export bullet
 * now appears because the route exists.
 */
class DataExportTest extends TestCase
{
    use \Tests\Concerns\BuildsTaskSchema;

    private User $boss;
    private User $other;
    private int $second;
    private int $seeded = 0;

    protected function setUp(): void
    {
        parent::setUp();

        $this->boss = $this->tenantAdmin('boss');
        $this->other = $this->admin('other');

        // A second workspace the boss administers, with a task of theirs in it.
        $this->second = (new TenantProvisioner())->workspace('Second Org', ownerId: (int) $this->boss->id);

        $this->seedBoard(self::TENANT, 'Events', 'Book the hall', (int) $this->boss->id, 'boss comment');
        $this->seedBoard(self::TENANT, 'Admin', 'Other person task', (int) $this->other->id, 'other comment');
        $this->seedBoard($this->second, 'Second board', 'Second org task', (int) $this->boss->id, null);

        TenantContext::clear();
    }

    private function seedBoard(int $tenantId, string $board, string $title, int $userId, ?string $comment): void
    {
        TenantContext::apply([$tenantId], $tenantId);

        $spaceId = (int) DB::table('spaces')->insertGetId([
            'tenant_id' => $tenantId, 'name' => $board, 'visibility' => 'private', 'created_by' => $userId, 'created_at' => now(),
        ]);
        $sectionId = (int) DB::table('sections')->insertGetId([
            'tenant_id' => $tenantId, 'space_id' => $spaceId, 'name' => 'To do', 'rank' => 'a', 'created_at' => now(),
        ]);
        $taskId = (int) DB::table('tasks')->insertGetId([
            'tenant_id' => $tenantId, 'space_id' => $spaceId, 'title' => $title, 'created_by' => $userId,
            'assigned_to' => $userId, 'priority' => 'high', 'created_at' => now(),
        ]);
        DB::table('space_links')->insert([
            'tenant_id' => $tenantId, 'task_id' => $taskId, 'space_id' => $spaceId, 'section_id' => $sectionId, 'rank' => 'a', 'is_home' => true,
        ]);
        if ($comment !== null) {
            DB::table('comments')->insert([
                'tenant_id' => $tenantId, 'task_id' => $taskId, 'user_id' => $userId, 'body' => $comment, 'created_at' => now(),
            ]);
        }
        // Something with a secret in it, owned by the person.
        // ⚠️ NO tenant_id: a feed is the person's, across every workspace,
        // so the export lists it once under `account`, not once per workspace.
        DB::table('calendar_feeds')->insert([
            'user_id' => $userId, 'kind' => 'mine', 'name' => 'My feed', 'token' => str_repeat(chr(ord('a') + $this->seeded++), 64), 'created_at' => now(),
        ]);
    }

    public function test_the_personal_export_spans_every_workspace_and_only_the_persons_rows(): void
    {
        $response = $this->actingAs($this->boss)->get('/export/personal');

        $response->assertOk();
        $response->assertHeader('Content-Type', 'application/json; charset=UTF-8');
        $this->assertStringContainsString('piju-my-data-', (string) $response->headers->get('Content-Disposition'));

        $data = json_decode($response->streamedContent(), true);

        $this->assertSame('piju-personal-export', $data['format']);
        $this->assertSame($this->boss->email, $data['person']['email']);
        $this->assertArrayNotHasKey('password_hash', $data['person']);

        $names = array_column($data['workspaces'], 'name');
        $this->assertContains('Second Org', $names, 'The second workspace was not visited.');
        $this->assertCount(2, $data['workspaces']);

        $json = json_encode($data);
        $this->assertStringContainsString('Book the hall', $json);
        $this->assertStringContainsString('Second org task', $json);
        $this->assertStringContainsString('boss comment', $json);
        $this->assertStringNotContainsString('Other person task', $json, 'Somebody else\'s task is in the export.');
        $this->assertStringNotContainsString('other comment', $json);
        $this->assertDoesNotMatchRegularExpression('/(a{64}|b{64}|c{64})/', $json, 'A calendar feed token — a credential — is in the export.');

        // The request's own context is put back afterwards: the page still
        // renders — and it still offers the download.
        //
        // ⚠️ THE PAGE IS REACT NOW, SO THE `id` IS NOT IN THE SERVER'S HTML.
        // `assertSee('id="profile-export-link"')` passed on a Blade page and
        // would fail on an Inertia one whatever the screen draws; the link is
        // built in the browser from this prop, and the prop is what the
        // server can promise. The `<a download>` itself, with that same id, is
        // asserted in `resources/js/web/settings/tabs/__tests__/Profile.test
        // .tsx` — plan §6's own rewrite of this line.
        $this->actingAs($this->boss)->get('/account/profile')->assertOk()->assertInertia(
            fn (AssertableInertia $page) => $page
                ->component('Account/Profile')
                ->where('exportUrl', url('/export/personal'))
        );
    }

    public function test_the_personal_export_carries_the_persons_top_priority_and_nobody_elses(): void
    {
        foreach ([[$this->boss, 'Boss priority'], [$this->other, 'Other priority']] as [$person, $title]) {
            DB::table('day_priorities')->insert([
                'user_id' => (int) $person->id, 'day' => '2026-10-19', 'title' => $title, 'task_id' => null,
                'created_at' => now(), 'updated_at' => now(),
            ]);
        }

        $data = json_decode($this->actingAs($this->boss)->get('/export/personal')->streamedContent(), true);

        $this->assertSame(['Boss priority'], array_column($data['account']['day_priorities'], 'title'));
    }

    public function test_the_personal_export_is_one_an_hour(): void
    {
        $this->actingAs($this->boss)->get('/export/personal')->assertOk();
        $this->actingAs($this->boss)->get('/export/personal')->assertStatus(429);
    }

    public function test_a_guest_cannot_export(): void
    {
        $this->get('/export/personal')->assertRedirect(route('login'));
        $this->get('/export/workspace/' . self::TENANT)->assertRedirect(route('login'));
    }

    public function test_the_workspace_export_is_the_admins_and_names_one_workspace(): void
    {
        $this->actingAs($this->other)->get('/export/workspace/' . self::TENANT)->assertForbidden();

        $response = $this->actingAs($this->boss)->get('/export/workspace/' . self::TENANT)->assertOk();
        $data = json_decode($response->streamedContent(), true);

        $this->assertSame('piju-workspace-export', $data['format']);
        $this->assertSame(self::TENANT, (int) $data['workspace']['id']);

        $titles = array_column($data['tables']['tasks'], 'title');
        $this->assertContains('Book the hall', $titles);
        $this->assertContains('Other person task', $titles, 'A workspace export holds everybody\'s tasks.');
        $this->assertNotContains('Second org task', $titles, 'Another workspace\'s task is in this one\'s export.');

        $this->assertNotEmpty($data['people']);
        $this->assertDoesNotMatchRegularExpression('/(a{64}|b{64}|c{64})/', json_encode($data));

        // A workspace the boss is not in is not found, not forbidden.
        DB::connection('pgsql_provisioning')->table('users')->insert([
            ['id' => 95, 'name' => 'Stranger', 'email' => 'stranger@example.test', 'password' => 'x', 'is_superadmin' => false],
        ]);
        $foreign = (new TenantProvisioner())->workspace('Foreign Org', ownerId: 95);
        $this->actingAs($this->boss)->get('/export/workspace/' . $foreign)->assertNotFound();
    }

    /**
     * ⚠️ A PERSONAL SPACE IS ITS OWNER'S, NOT THE WORKSPACE'S: "Only you can
     * see this space." Neither format carries somebody's personal board, nor
     * anything hanging off it — except a task also linked onto a shared board,
     * which the workspace can see there.
     */
    public function test_the_workspace_export_leaves_out_personal_spaces(): void
    {
        TenantContext::apply([self::TENANT], self::TENANT);
        $other = (int) $this->other->id;
        $spaceId = (int) DB::table('spaces')->insertGetId([
            'tenant_id' => self::TENANT, 'name' => 'Hidden personal board', 'visibility' => 'private',
            'created_by' => $other, 'personal_user_id' => $other, 'created_at' => now(),
        ]);
        $sharedId = (int) DB::table('spaces')->where('name', 'Admin')->value('id');
        $task = fn (string $title): int => (int) DB::table('tasks')->insertGetId([
            'tenant_id' => self::TENANT, 'space_id' => $spaceId, 'title' => $title, 'created_by' => $other, 'created_at' => now(),
        ]);
        $hidden = $task('PERSONAL-SENTINEL-TASK');
        $shared = $task('Personal task on a shared board');
        DB::table('space_links')->insert([
            ['tenant_id' => self::TENANT, 'task_id' => $hidden, 'space_id' => $spaceId, 'section_id' => null, 'rank' => 'a', 'is_home' => true],
            ['tenant_id' => self::TENANT, 'task_id' => $shared, 'space_id' => $spaceId, 'section_id' => null, 'rank' => 'b', 'is_home' => true],
            ['tenant_id' => self::TENANT, 'task_id' => $shared, 'space_id' => $sharedId, 'section_id' => null, 'rank' => 'c', 'is_home' => false],
        ]);
        DB::table('comments')->insert([
            'tenant_id' => self::TENANT, 'task_id' => $hidden, 'user_id' => $other, 'body' => 'PERSONAL-SENTINEL-COMMENT', 'created_at' => now(),
        ]);
        $noteId = (int) DB::table('notes')->insertGetId([
            'tenant_id' => self::TENANT, 'space_id' => $spaceId, 'title' => 'PERSONAL-SENTINEL-NOTE', 'body' => 'secret', 'created_by' => $other, 'created_at' => now(),
        ]);
        DB::table('note_versions')->insert([
            'tenant_id' => self::TENANT, 'note_id' => $noteId, 'title' => 'PERSONAL-SENTINEL-VERSION', 'body' => 'old', 'written_at' => now(), 'created_at' => now(),
        ]);
        TenantContext::clear();

        $json = $this->actingAs($this->boss)->get('/export/workspace/' . self::TENANT)->assertOk()->streamedContent();

        $this->assertStringNotContainsString('PERSONAL-SENTINEL', $json, 'Somebody\'s personal space is in the workspace export.');
        $this->assertStringNotContainsString('Hidden personal board', $json);
        $this->assertStringContainsString('Personal task on a shared board', $json);
        $this->assertStringContainsString('Other person task', $json, 'A member-only board is still the workspace\'s.');

        $zip = new \ZipArchive();
        $this->assertTrue($zip->open($this->actingAs($this->boss)->get('/export/workspace/' . self::TENANT . '?format=csv')->assertOk()->getFile()->getPathname()));
        $all = '';
        for ($i = 0; $i < $zip->numFiles; $i++) {
            $all .= $zip->getNameIndex($i) . "\n" . $zip->getFromIndex($i);
        }
        $zip->close();

        $this->assertStringNotContainsString('PERSONAL-SENTINEL', $all);
        $this->assertStringNotContainsString('Hidden-personal-board', $all);
        $this->assertStringContainsString('Personal task on a shared board', $all);
    }

    public function test_the_csv_zip_has_one_file_per_board_with_the_tasks_on_it(): void
    {
        $response = $this->actingAs($this->boss)->get('/export/workspace/' . self::TENANT . '?format=csv')->assertOk();
        $response->assertHeader('Content-Type', 'application/zip');

        $file = $response->getFile()->getPathname();
        $zip = new \ZipArchive();
        $this->assertTrue($zip->open($file));

        $names = [];
        for ($i = 0; $i < $zip->numFiles; $i++) {
            $names[] = $zip->getNameIndex($i);
        }

        $events = array_values(array_filter($names, static fn (string $n): bool => str_starts_with($n, 'boards/Events-')));
        $this->assertCount(1, $events, 'One CSV per board: ' . implode(', ', $names));

        $csv = (string) $zip->getFromName($events[0]);
        $this->assertStringContainsString('id,title,board,section,assignee', $csv);
        // fputcsv encloses every field that carries a space, so the title and the section arrive quoted.
        $this->assertStringContainsString('"Book the hall",Events,"To do",' . $this->boss->email, $csv);

        $zip->close();
    }

    public function test_the_public_page_now_promises_export(): void
    {
        $this->assertTrue(PublicFacts::all('en')['exportShipped']);
    }
}
