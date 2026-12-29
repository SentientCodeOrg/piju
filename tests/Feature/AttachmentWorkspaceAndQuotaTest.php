<?php

namespace Tests\Feature;

use App\Contracts\HostFileStore;
use App\Models\User;
use App\Services\TenantProvisioner;
use App\Support\Tenancy\TenantContext;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;
use Illuminate\Testing\TestResponse;
use Tests\TestCase;

/**
 * Three attachment defects from the 2026-11 audit, pinned together:
 * the API upload follows the task's workspace, the path reservation is
 * exclusive, and `tenants.upload_quota_bytes` is enforced.
 */
class AttachmentWorkspaceAndQuotaTest extends TestCase
{
    private User $person;
    private int $alpha;
    private int $beta;
    private int $task;

    protected function setUp(): void
    {
        parent::setUp();

        Storage::fake(config('filesystems.default'));

        DB::connection('pgsql_provisioning')->table('users')->insert([
            ['id' => 171, 'name' => 'In Two Orgs', 'email' => 'two-files@example.test', 'password' => 'x', 'full_name' => 'In Two Orgs'],
        ]);
        $provisioner = new TenantProvisioner();
        $this->alpha = $provisioner->workspace('Alpha Org', ownerId: 171);
        $this->beta = $provisioner->workspace('Beta Org', ownerId: 171);
        $this->person = User::find(171);

        TenantContext::apply([$this->beta], $this->beta);
        $space = (int) DB::table('spaces')->insertGetId([
            'name' => 'Beta board', 'visibility' => 'private', 'owner_user_id' => 171,
            'created_by' => 171, 'created_at' => now(), 'updated_at' => now(),
        ]);
        DB::table('space_members')->insert([
            'space_id' => $space, 'user_id' => 171, 'role' => 'owner', 'created_by' => 171, 'created_at' => now(),
        ]);
        $this->task = (int) DB::table('tasks')->insertGetId([
            'space_id' => $space, 'title' => 'Beta chore', 'created_by' => 171,
            'created_at' => now(), 'updated_at' => now(),
        ]);
        DB::table('space_links')->insert([
            'task_id' => $this->task, 'space_id' => $space, 'rank' => 'a0001',
            'is_home' => true, 'is_listed' => true, 'linked_at' => now(), 'linked_by' => 171,
        ]);
    }

    private function uploadFromAlpha(int $kilobytes = 4): TestResponse
    {
        return $this->post('/api/v1/tasks/' . $this->task . '/attachments', [
            'file' => UploadedFile::fake()->create('receipt.pdf', $kilobytes, 'application/pdf'),
        ], [
            'Authorization' => 'Bearer ' . $this->person->createToken('phone')->plainTextToken,
            'X-Tenant-Id' => (string) $this->alpha,
            'Accept' => 'application/json',
        ]);
    }

    private function quota(int $bytes): void
    {
        DB::connection('pgsql_provisioning')->table('tenants')->where('id', $this->beta)->update(['upload_quota_bytes' => $bytes]);
    }

    public function test_an_api_upload_lands_in_the_tasks_workspace_not_the_devices(): void
    {
        $this->uploadFromAlpha()->assertOk();

        TenantContext::apply([$this->alpha, $this->beta], $this->alpha);
        $this->assertSame([$this->beta], DB::table('attachments')->where('task_id', $this->task)
            ->pluck('tenant_id')->map('intval')->all());
        $this->assertSame([$this->beta], DB::table('activity')->where('task_id', $this->task)
            ->where('event_type', 'attached')->pluck('tenant_id')->map('intval')->unique()->values()->all());
    }

    public function test_two_reservations_of_one_name_never_share_a_path(): void
    {
        $files = app(HostFileStore::class);

        $first = $files->reservePath('tasks/1', 'receipt.pdf');
        $second = $files->reservePath('tasks/1', 'receipt.pdf');

        $this->assertSame('tasks/1/receipt.pdf', $first);
        $this->assertSame('tasks/1/receipt-1.pdf', $second);
        $this->assertTrue($files->exists($first), 'the reservation must create the file');
    }

    public function test_an_upload_past_the_workspace_quota_is_refused(): void
    {
        $this->quota(6 * 1024);

        $this->uploadFromAlpha(4)->assertOk();
        $this->uploadFromAlpha(4)->assertStatus(422);

        TenantContext::apply([$this->alpha, $this->beta], $this->alpha);
        $this->assertSame(1, DB::table('attachments')->where('task_id', $this->task)->count());
    }

    public function test_an_unset_quota_falls_back_to_the_configured_default(): void
    {
        config(['tasks.attachment_quota_mb_default' => 1]);

        $this->uploadFromAlpha(600)->assertOk();
        $this->uploadFromAlpha(600)->assertStatus(422);
    }

    public function test_no_quota_anywhere_means_no_limit(): void
    {
        config(['tasks.attachment_quota_mb_default' => 0]);

        $this->uploadFromAlpha(600)->assertOk();
        $this->uploadFromAlpha(600)->assertOk();
    }
}
