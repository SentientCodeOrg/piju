<?php

namespace Tests\Feature;

use App\Models\BugReport;
use App\Models\User;
use App\Notifications\BugReportSubmitted;
use App\Services\BugReports\BugReportService;
use App\Services\TenantProvisioner;
use App\Support\Tenancy\Rls;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Notification;
use Illuminate\Support\Facades\Storage;
use Inertia\Testing\AssertableInertia;
use Tests\TestCase;

/**
 * Bug reports: submit from any signed-in person, triage under /system/bugs.
 *
 * ⚠️ THE TABLE IS UNPROTECTED ON PURPOSE — SchemaGuard / PurgeMapGuard hold
 * the structural reasons; this file checks the consequence: a superadmin who
 * is in none of the reporter's workspaces still sees the queue.
 */
class BugReportTest extends TestCase
{
    private int $workspace;

    protected function setUp(): void
    {
        parent::setUp();

        Storage::fake('local');
        Notification::fake();

        DB::connection('pgsql_provisioning')->table('users')->insert([
            ['id' => 9101, 'name' => 'Root', 'email' => 'root@bugs.test', 'password' => 'x', 'is_superadmin' => true, 'full_name' => 'Root', 'is_active' => true],
            ['id' => 9102, 'name' => 'Person', 'email' => 'person@bugs.test', 'password' => 'x', 'is_superadmin' => false, 'full_name' => 'Person', 'is_active' => true],
            ['id' => 9103, 'name' => 'Other', 'email' => 'other@bugs.test', 'password' => 'x', 'is_superadmin' => false, 'full_name' => 'Other', 'is_active' => true],
        ]);

        $this->workspace = (new TenantProvisioner())->workspace('Bugs Co', ownerId: 9102);
    }

    public function test_an_authenticated_user_can_submit_a_report_with_an_attachment(): void
    {
        $file = UploadedFile::fake()->image('shot.png', 40, 40);

        $this->actingAs(User::find(9102))
            ->post('/bug-reports', [
                'title' => 'Broken button',
                'description' => 'The save button does nothing.',
                'severity' => BugReport::SEVERITY_HIGH,
                'page_url' => 'https://app.test/spaces',
                'page_title' => 'Spaces',
                'viewport' => '1280x720',
                'route_name' => 'app.spaces',
                'attachments' => [$file],
            ], ['Accept' => 'application/json'])
            ->assertOk()
            ->assertJson(['ok' => true, 'success' => true]);

        $row = DB::table('bug_reports')->first();

        $this->assertNotNull($row);
        $this->assertSame('Broken button', $row->title);
        $this->assertSame(BugReport::SEVERITY_HIGH, $row->severity);
        $this->assertSame(BugReport::STATUS_OPEN, $row->status);
        $this->assertSame(9102, (int) $row->reporter_user_id);
        $this->assertSame('person@bugs.test', $row->reporter_email);

        $attachments = json_decode((string) $row->attachments, true);
        $this->assertIsArray($attachments);
        $this->assertCount(1, $attachments);
        Storage::disk('local')->assertExists($attachments[0]['path']);

        Notification::assertSentTo(User::find(9101), BugReportSubmitted::class);
        Notification::assertNotSentTo(User::find(9102), BugReportSubmitted::class);
    }

    public function test_desktop_token_can_submit_a_report_with_an_attachment(): void
    {
        $token = User::find(9102)->createToken('desktop', ['tasks:write'])->plainTextToken;

        $this->post('/api/v1/bug-reports', [
            'title' => 'Desktop issue',
            'description' => 'The window did not open.',
            'severity' => BugReport::SEVERITY_NORMAL,
            'page_title' => 'PiJu Desktop',
            'attachments' => [UploadedFile::fake()->image('desktop.png', 40, 40)],
        ], [
            'Authorization' => 'Bearer '.$token,
            'Accept' => 'application/json',
            'Idempotency-Key' => 'desktop-bug-report-test',
        ])->assertOk()->assertJson(['success' => true]);

        $this->assertSame('Desktop issue', DB::table('bug_reports')->first()->title);
    }

    public function test_a_guest_cannot_submit(): void
    {
        $this->post('/bug-reports', [
            'title' => 'Nope',
            'description' => 'Should bounce.',
            'severity' => BugReport::SEVERITY_NORMAL,
        ], ['Accept' => 'application/json'])
            ->assertUnauthorized();
    }

    public function test_validation_rejects_an_empty_title(): void
    {
        $this->actingAs(User::find(9102))
            ->post('/bug-reports', [
                'title' => '',
                'description' => 'Something broke.',
                'severity' => BugReport::SEVERITY_NORMAL,
            ], ['Accept' => 'application/json'])
            ->assertStatus(422)
            ->assertJsonPath('success', false);
    }

    public function test_validation_rejects_too_many_files(): void
    {
        $files = [];
        for ($i = 0; $i < BugReportService::MAX_FILES + 1; $i++) {
            $files[] = UploadedFile::fake()->image("shot{$i}.png", 10, 10);
        }

        $this->actingAs(User::find(9102))
            ->post('/bug-reports', [
                'title' => 'Too many',
                'description' => 'Four screenshots.',
                'severity' => BugReport::SEVERITY_NORMAL,
                'attachments' => $files,
            ], ['Accept' => 'application/json'])
            ->assertStatus(422);
    }

    public function test_validation_rejects_an_oversized_file(): void
    {
        $over = (BugReportService::MAX_FILE_MB * 1024) + 1;
        $file = UploadedFile::fake()->create('huge.png', $over, 'image/png');

        $this->actingAs(User::find(9102))
            ->post('/bug-reports', [
                'title' => 'Huge',
                'description' => 'Too big.',
                'severity' => BugReport::SEVERITY_NORMAL,
                'attachments' => [$file],
            ], ['Accept' => 'application/json'])
            ->assertStatus(422);
    }

    public function test_a_non_superadmin_cannot_open_the_queue(): void
    {
        $this->actingAs(User::find(9102))
            ->get('/system/bugs')
            ->assertForbidden();
    }

    public function test_a_superadmin_sees_the_list_and_detail(): void
    {
        $id = DB::table('bug_reports')->insertGetId([
            'title' => 'Listed',
            'description' => 'On the queue.',
            'severity' => BugReport::SEVERITY_NORMAL,
            'status' => BugReport::STATUS_OPEN,
            'reporter_user_id' => 9102,
            'reporter_email' => 'person@bugs.test',
            'reporter_name' => 'Person',
            'attachments' => '[]',
            'created_at' => now(),
        ]);

        $this->actingAs(User::find(9101))
            ->get('/system/bugs')
            ->assertOk()
            ->assertInertia(fn (AssertableInertia $page) => $page
                ->component('System/BugReports')
                ->has('reports', 1)
                ->where('reports.0.title', 'Listed'));

        $this->actingAs(User::find(9101))
            ->get('/system/bugs/' . $id)
            ->assertOk()
            ->assertInertia(fn (AssertableInertia $page) => $page
                ->component('System/BugReport')
                ->where('report.title', 'Listed')
                ->where('report.open', true));
    }

    public function test_resolve_marks_the_report_resolved(): void
    {
        $id = DB::table('bug_reports')->insertGetId([
            'title' => 'Fix me',
            'description' => 'Please.',
            'severity' => BugReport::SEVERITY_LOW,
            'status' => BugReport::STATUS_OPEN,
            'reporter_user_id' => 9102,
            'reporter_email' => 'person@bugs.test',
            'attachments' => '[]',
            'created_at' => now(),
        ]);

        $this->actingAs(User::find(9101))
            ->post('/system/bugs/' . $id . '/resolve')
            ->assertRedirect('/system/bugs/' . $id);

        $row = DB::table('bug_reports')->where('id', $id)->first();

        $this->assertSame(BugReport::STATUS_RESOLVED, $row->status);
        $this->assertSame(9101, (int) $row->resolved_by_user_id);
        $this->assertNotNull($row->resolved_at);
    }

    public function test_attachment_download_is_superadmin_only(): void
    {
        Storage::disk('local')->put('bug-reports/1/shot.png', 'png-bytes');

        $id = DB::table('bug_reports')->insertGetId([
            'title' => 'With file',
            'description' => 'Has a shot.',
            'severity' => BugReport::SEVERITY_NORMAL,
            'status' => BugReport::STATUS_OPEN,
            'reporter_user_id' => 9102,
            'reporter_email' => 'person@bugs.test',
            'attachments' => json_encode([
                ['path' => 'bug-reports/1/shot.png', 'name' => 'shot.png', 'size' => 9, 'mime' => 'image/png'],
            ]),
            'created_at' => now(),
        ]);

        $this->actingAs(User::find(9102))
            ->get('/system/bugs/' . $id . '/attachments/0')
            ->assertForbidden();

        $this->actingAs(User::find(9101))
            ->get('/system/bugs/' . $id . '/attachments/0')
            ->assertOk();
    }

    public function test_a_feature_suggestion_needs_no_severity(): void
    {
        $this->actingAs(User::find(9102))
            ->post('/bug-reports', [
                'kind' => BugReport::KIND_FEATURE,
                'title' => 'Dark mode',
                'description' => 'Please.',
            ], ['Accept' => 'application/json'])
            ->assertOk();

        $row = DB::table('bug_reports')->first();
        $this->assertSame(BugReport::KIND_FEATURE, $row->kind);
        $this->assertNull($row->severity);
        Notification::assertSentTo(User::find(9101), BugReportSubmitted::class);
    }

    public function test_a_bug_without_a_kind_still_needs_a_severity(): void
    {
        $this->actingAs(User::find(9102))
            ->post('/bug-reports', [
                'title' => 'Broken',
                'description' => 'Broken.',
            ], ['Accept' => 'application/json'])
            ->assertStatus(422);

        $this->assertSame(0, DB::table('bug_reports')->count());
    }

    public function test_archive_hides_a_report_from_the_default_list(): void
    {
        $id = $this->insertReport('Old');

        $this->actingAs(User::find(9101))
            ->post('/system/bugs/' . $id . '/archive')
            ->assertRedirect('/system/bugs');

        $this->assertSame(BugReport::STATUS_ARCHIVED, DB::table('bug_reports')->where('id', $id)->value('status'));
        $this->assertSame(1, DB::table('system_audit')->where('action', 'bug.archive')->count());

        $this->actingAs(User::find(9101))
            ->get('/system/bugs')
            ->assertInertia(fn (AssertableInertia $page) => $page->has('reports', 0));

        $this->actingAs(User::find(9101))
            ->get('/system/bugs?status=archived')
            ->assertInertia(fn (AssertableInertia $page) => $page->has('reports', 1));
    }

    public function test_delete_removes_the_report_and_its_files(): void
    {
        $id = $this->insertReport('Gone');
        Storage::disk('local')->put('bug-reports/' . $id . '/shot.png', 'png-bytes');

        $this->actingAs(User::find(9102))
            ->delete('/system/bugs/' . $id)
            ->assertForbidden();

        $this->actingAs(User::find(9101))
            ->delete('/system/bugs/' . $id)
            ->assertRedirect('/system/bugs');

        $this->assertSame(0, DB::table('bug_reports')->where('id', $id)->count());
        Storage::disk('local')->assertMissing('bug-reports/' . $id . '/shot.png');
        $this->assertSame(1, DB::table('system_audit')->where('action', 'bug.delete')->count());
    }

    public function test_the_list_filters_by_kind(): void
    {
        $this->insertReport('A bug');
        DB::table('bug_reports')->insert([
            'kind' => BugReport::KIND_FEATURE,
            'title' => 'An idea',
            'description' => 'Idea.',
            'status' => BugReport::STATUS_OPEN,
            'reporter_user_id' => 9102,
            'reporter_email' => 'person@bugs.test',
            'attachments' => '[]',
            'created_at' => now(),
        ]);

        $this->actingAs(User::find(9101))
            ->get('/system/bugs?kind=feature')
            ->assertInertia(fn (AssertableInertia $page) => $page
                ->has('reports', 1)
                ->where('reports.0.title', 'An idea')
                ->where('reports.0.severityLabel', null));
    }

    private function insertReport(string $title): int
    {
        return DB::table('bug_reports')->insertGetId([
            'title' => $title,
            'description' => 'Body.',
            'severity' => BugReport::SEVERITY_NORMAL,
            'status' => BugReport::STATUS_OPEN,
            'reporter_user_id' => 9102,
            'reporter_email' => 'person@bugs.test',
            'attachments' => '[]',
            'created_at' => now(),
        ]);
    }

    public function test_bug_reports_is_listed_in_unprotected(): void
    {
        $this->assertArrayHasKey('bug_reports', Rls::UNPROTECTED);
    }
}
