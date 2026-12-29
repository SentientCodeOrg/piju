<?php

namespace Tests\Feature;

use App\Models\Task;
use App\Services\Api\DeviceTokens;
use App\Support\Tenancy\Plans;
use App\Services\TaskAccessService;
use App\Services\TaskAttachmentService;
use App\Services\TaskEventRecorder;
use App\Services\TaskNotifier;
use App\Services\TaskService;
use App\Services\TaskSpaceService;
use App\Models\User;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;
use Illuminate\Testing\TestResponse;
use Tests\Concerns\BuildsTaskSchema;
use Tests\TestCase;

/**
 * `POST /api/v1/tasks/{task}/attachments` — the mobile client's own upload
 * endpoint. Phase 6 of `dev-docs/2026-08-31-tasks-full-offline-plan.md`:
 * "Attachments, promoted. A photo is the first thing anybody attaches from a
 * phone."
 *
 * Same reason {@see TaskCommandApiTest} uses a real Sanctum bearer token
 * rather than `actingAs()`: `actingAs()` never goes near the `auth:sanctum`
 * guard the route's middleware actually depends on, nor the `ability:` gate
 * that constrains a bearer TOKEN specifically — see routes/api.php's own
 * comment on the command route, which this one shares the trio with.
 *
 * Run with:
 *   DB_DATABASE=piju_test_7e php artisan test tests/Feature/TaskAttachmentApiTest.php
 */
final class TaskAttachmentApiTest extends TestCase
{
    use BuildsTaskSchema;

    private TaskAccessService $access;
    private TaskSpaceService $spaces;
    private TaskService $tasks;

    private User $owner;
    private int $spaceId = 0;
    private int $taskId = 0;

    protected function setUp(): void
    {
        parent::setUp();

        $this->buildSchema();

        $this->access = app(TaskAccessService::class);
        $this->access->flush();
        $this->spaces = new TaskSpaceService($this->access, new TaskNotifier($this->access));
        $this->tasks = new TaskService($this->access, new TaskEventRecorder(), new TaskNotifier($this->access));

        $this->owner = $this->admin('owner');
        $this->access->flush();

        $this->spaceId = (int) $this->spaces->create(['name' => 'Gala'], (int) $this->owner->id)->id;
        $this->access->flush();

        $this->taskId = (int) $this->tasks->create(
            $this->spaceId,
            ['title' => 'Receipt'],
            (int) $this->owner->id
        )->id;
        $this->access->flush();

        Storage::fake('local');
    }

    // ------------------------------------------------------------- helpers

    private function endpoint(int $task): string
    {
        return '/api/v1/tasks/' . $task . '/attachments';
    }

    /**
     * @param array<int, string> $abilities
     * @param array<string, mixed> $extra
     * @return array<string, string>
     */
    private function headers(User $user, array $abilities = [DeviceTokens::READ, DeviceTokens::WRITE], array $extra = []): array
    {
        return array_merge(
            ['Authorization' => 'Bearer ' . $user->createToken('probe', $abilities)->plainTextToken],
            $extra
        );
    }

    /**
     * @param array<string, mixed> $headers
     */
    private function upload(int $task, UploadedFile $file, array $headers): TestResponse
    {
        return $this->post($this->endpoint($task), ['file' => $file], $headers);
    }

    private function attachmentCount(int $task): int
    {
        return (int) DB::table('attachments')->where('task_id', $task)->count();
    }

    private function downloadEndpoint(int $attachment): string
    {
        return '/api/v1/attachments/' . $attachment;
    }

    /**
     * @param array<string, mixed> $headers
     */
    private function download(int $attachment, array $headers): TestResponse
    {
        return $this->get($this->downloadEndpoint($attachment), $headers);
    }

    /**
     * Stores real, comparable bytes (not `UploadedFile::fake()->create()`'s
     * filler content) and returns the new attachment's id.
     *
     * ⚠️ THROUGH `TaskAttachmentService::store()` DIRECTLY, NEVER THROUGH
     * `upload()`. A download test's own point is a SECOND bearer-authenticated
     * request with a DIFFERENT identity or ability than the one that created
     * the fixture — and `Illuminate\Auth\RequestGuard::user()` caches the
     * resolved user on the guard instance for the lifetime of the test's
     * container, which the test client does not rebuild between calls within
     * one method (see `TaskCommandApiTest::test_a_bearer_token_without_the_ability_is_refused_by_the_same_gate()`'s
     * own docblock for the `actingAs()` half of the same gotcha). A prior
     * `upload()` call as the owner would leave the SECOND request — the
     * download this test is actually about — silently re-authenticated as
     * the owner regardless of the token it carries, masking exactly the
     * refusals these tests exist to prove.
     */
    private function attachmentIdFor(string $name, string $content, User $as): int
    {
        $file = UploadedFile::fake()->createWithContent($name, $content);
        $task = Task::find($this->taskId);
        $attachment = app(TaskAttachmentService::class)->store($task, $file, (int) $as->id);

        return (int) $attachment->id;
    }

    // ------------------------------------------------------------ happy path

    public function test_a_valid_upload_creates_the_attachment_and_returns_its_shape(): void
    {
        $file = UploadedFile::fake()->create('receipt.pdf', 12, 'application/pdf');

        $response = $this->upload($this->taskId, $file, $this->headers($this->owner));

        $response->assertStatus(200);
        $response->assertJson(['success' => true]);

        $attachment = $response->json('attachment');

        $this->assertIsArray($attachment);
        $this->assertArrayHasKey('id', $attachment);
        $this->assertSame('receipt.pdf', $attachment['filename']);
        $this->assertSame('receipt.pdf', $attachment['original_name']);
        $this->assertSame('application/pdf', $attachment['mime_type']);
        $this->assertArrayHasKey('size_bytes', $attachment);
        $this->assertArrayHasKey('created_at', $attachment);

        $row = DB::table('attachments')->where('id', $attachment['id'])->first();
        $this->assertNotNull($row);
        $this->assertSame($this->taskId, (int) $row->task_id);
    }

    /**
     * ⚠️ TWO CHECKS, NOT ONE. `assertArrayNotHasKey` alone would pass if the
     * key were renamed to something that still carried the value; the raw
     * body scan is what actually proves the internal disk path never left
     * the server.
     */
    public function test_the_response_does_not_leak_storage_path(): void
    {
        $file = UploadedFile::fake()->create('receipt.pdf', 12, 'application/pdf');

        $response = $this->upload($this->taskId, $file, $this->headers($this->owner));

        $response->assertStatus(200);

        $attachment = $response->json('attachment');
        $this->assertIsArray($attachment);
        $this->assertArrayNotHasKey('storage_path', $attachment);

        $this->assertStringNotContainsString('storage_path', (string) $response->getContent());
        $this->assertStringNotContainsString('tasks/' . $this->taskId . '/', (string) $response->getContent());
    }

    // --------------------------------------------------------------- 404s

    public function test_a_task_in_a_space_the_caller_cannot_see_is_a_404_not_a_403(): void
    {
        $stranger = $this->admin('stranger');
        $this->access->flush();

        $file = UploadedFile::fake()->create('receipt.pdf', 12, 'application/pdf');

        $response = $this->upload($this->taskId, $file, $this->headers($stranger));

        $response->assertStatus(404);
        $this->assertSame(0, $this->attachmentCount($this->taskId));
    }

    public function test_a_task_id_that_does_not_exist_at_all_is_also_a_404(): void
    {
        $file = UploadedFile::fake()->create('receipt.pdf', 12, 'application/pdf');

        $response = $this->upload(999999, $file, $this->headers($this->owner));

        $response->assertStatus(404);
    }

    // ------------------------------------------------------------ refusals

    public function test_a_file_over_the_configured_size_limit_is_refused_with_422(): void
    {
        $maxMb = (int) config('tasks.attachment_max_mb', 25);
        $file = UploadedFile::fake()->create('huge.pdf', ($maxMb + 1) * 1024);

        $response = $this->upload($this->taskId, $file, $this->headers($this->owner));

        $response->assertStatus(422);
        $response->assertJson(['success' => false]);
        $this->assertSame(0, $this->attachmentCount($this->taskId));
    }

    public function test_a_blocked_extension_is_refused_with_422(): void
    {
        $blocked = (array) config('tasks.attachment_blocked_extensions', []);
        $this->assertNotEmpty($blocked, 'fixture depends on at least one blocked extension being configured');

        $extension = (string) $blocked[0];
        $file = UploadedFile::fake()->create('payload.' . $extension, 4);

        $response = $this->upload($this->taskId, $file, $this->headers($this->owner));

        $response->assertStatus(422);
        $response->assertJson(['success' => false]);
        $this->assertSame(0, $this->attachmentCount($this->taskId));
    }

    public function test_no_file_at_all_is_a_422(): void
    {
        $response = $this->post($this->endpoint($this->taskId), [], $this->headers($this->owner));

        $response->assertStatus(422);
        $this->assertSame(0, $this->attachmentCount($this->taskId));
    }

    /**
     * ⚠️ WHAT ACTUALLY PINS `Task::visibleTo()` RATHER THAN `Task::find()`.
     * Every other 404 test here sends a valid file, so the controller reaches
     * `TaskAttachmentService::store()` regardless of which one resolved the
     * task — and `store()` runs its own `canViewTask()` check, which answers
     * an invisible task with the SAME 404 by way of the `TaskAccessDenied`
     * catch below. Sending no file removes that overlap: file validation runs
     * BEFORE `store()` is ever called, so a controller using `Task::find()`
     * would leak "this task exists" as a 422 for a missing file, before the
     * service ever got a chance to refuse it. Only resolving through
     * `visibleTo()` up front answers 404 here.
     */
    public function test_no_file_to_an_invisible_task_is_still_404_not_422(): void
    {
        $stranger = $this->admin('stranger');
        $this->access->flush();

        $response = $this->post($this->endpoint($this->taskId), [], $this->headers($stranger));

        $response->assertStatus(404);
    }

    // ---------------------------------------------------------------- auth

    public function test_a_read_only_token_is_refused_by_the_ability_gate(): void
    {
        $file = UploadedFile::fake()->create('receipt.pdf', 12, 'application/pdf');

        $response = $this->upload($this->taskId, $file, $this->headers($this->owner, [DeviceTokens::READ]));

        $response->assertStatus(403);
        $this->assertSame(0, $this->attachmentCount($this->taskId));
    }

    public function test_no_bearer_token_at_all_is_a_401(): void
    {
        $file = UploadedFile::fake()->create('receipt.pdf', 12, 'application/pdf');

        $response = $this->post($this->endpoint($this->taskId), ['file' => $file]);

        $response->assertStatus(401);
        $this->assertSame(0, $this->attachmentCount($this->taskId));
    }

    // ------------------------------------------------------- GET .../attachments/{id}

    /**
     * The bytes-fetch path Phase-6 follow-on priority 1 asks for: a paired
     * phone can already LIST (the sync feed) and UPLOAD (the endpoint above)
     * but had no way to fetch the bytes of what it uploaded.
     */
    public function test_the_owners_read_abled_token_downloads_the_uploaded_bytes(): void
    {
        $content = "the quick brown fox jumps over the lazy dog\n";
        $id = $this->attachmentIdFor('receipt.pdf', $content, $this->owner);

        $response = $this->download($id, $this->headers($this->owner, [DeviceTokens::READ]));

        $response->assertStatus(200);
        $response->assertDownload();
        $this->assertSame($content, $response->streamedContent());

        $disposition = (string) $response->headers->get('Content-Disposition');
        $this->assertStringContainsString('receipt.pdf', $disposition);
    }

    /**
     * Leak surface #5: an account that IS in this workspace, and has no role on
     * the space the task lives in, gets the same 404 an invisible task id gets
     * — never a 403, which would confirm the row exists.
     *
     * ⚠️ THIS ONE IS NOT THE CROSS-WORKSPACE PROOF, WHICH IS THE TEST BELOW.
     * `admin()` puts every account it makes into {@see \Tests\TestCase::TENANT},
     * so the stranger here is a colleague rather than an outsider — which is
     * the commoner case and a different rule (space membership, not tenancy).
     */
    public function test_a_workspace_member_with_no_role_on_the_space_gets_404_not_403(): void
    {
        $id = $this->attachmentIdFor('receipt.pdf', 'bytes', $this->owner);

        $stranger = $this->admin('stranger');
        $this->access->flush();

        $response = $this->download($id, $this->headers($stranger, [DeviceTokens::READ]));

        $response->assertStatus(404);
    }

    /**
     * The cross-workspace proof the follow-on plan asks for.
     *
     * ⚠️ THE MEMBERSHIP IS INSERTED BY HAND, BECAUSE `admin()` CANNOT MAKE AN
     * OUTSIDER. It joins every account it creates to `TestCase::TENANT`; an
     * account in another workspace and not in this one is the only shape that
     * exercises both halves at once — `Attachment::visibleTo()` finding
     * nothing, and row-level security answering with no row at all, because
     * `SetApiTenantContext` writes `app.tenant_ids` from this reader's own
     * memberships and theirs do not include the file's.
     *
     * ⚠️ AND IT IS WRITTEN OVER `pgsql_provisioning`. `tenants` is the one
     * table the request connection may not write; signup uses that role and so
     * does this.
     *
     * ⚠️ IT TAKES BOTH LAYERS FAILING TO TURN THIS GREEN-TO-RED, WHICH IS THE
     * POINT AND ALSO THE LIMIT: replacing `visibleTo()` with `find()` leaves it
     * passing, because RLS already answers this connection with no row. The
     * test above is the one that catches that mutation. What this one states is
     * the end-to-end claim — an outsider's token reaches the controller (a bad
     * token would be 401, a missing ability 403) and still gets nothing.
     */
    public function test_a_token_from_another_workspace_cannot_reach_these_bytes(): void
    {
        $id = $this->attachmentIdFor('receipt.pdf', 'bytes', $this->owner);

        $outsiderId = (int) DB::table('users')->insertGetId([
            'username' => 'outsider',
            'email' => 'outsider@example.test',
            'full_name' => 'Outsider',
        ]);

        $elsewhere = (int) DB::connection('pgsql_provisioning')->table('tenants')->insertGetId([
            'name' => 'Another Org', 'plan' => Plans::MAX, 'max_teams' => null, 'max_admins' => null,
            'personal_for_user_id' => null, 'created_at' => now(), 'updated_at' => now(),
        ]);

        DB::connection('pgsql_provisioning')->table('tenant_users')->insert([
            'tenant_id' => $elsewhere, 'user_id' => $outsiderId, 'role' => 'member',
            'created_at' => now(), 'updated_at' => now(),
        ]);

        $this->access->flush();

        $response = $this->download($id, $this->headers(User::findOrFail($outsiderId), [DeviceTokens::READ]));

        $response->assertStatus(404);
    }

    public function test_a_write_only_token_is_refused_by_the_ability_gate(): void
    {
        $id = $this->attachmentIdFor('receipt.pdf', 'bytes', $this->owner);

        $response = $this->download($id, $this->headers($this->owner, [DeviceTokens::WRITE]));

        $response->assertStatus(403);
    }

    public function test_no_bearer_token_at_all_is_refused_with_401(): void
    {
        $id = $this->attachmentIdFor('receipt.pdf', 'bytes', $this->owner);

        $response = $this->get($this->downloadEndpoint($id));

        $response->assertStatus(401);
    }

    /**
     * A row whose stored file is gone (disk cleaned up under it, converter
     * ran and moved it, whatever the cause) is a 404 like every other branch
     * here — never a 500 from a `response()->download()` call handed a path
     * that is no longer there.
     */
    public function test_an_attachment_whose_file_is_missing_from_disk_is_404(): void
    {
        $id = $this->attachmentIdFor('receipt.pdf', 'bytes', $this->owner);

        $storagePath = (string) DB::table('attachments')->where('id', $id)->value('storage_path');
        Storage::disk('local')->delete($storagePath);

        $response = $this->download($id, $this->headers($this->owner, [DeviceTokens::READ]));

        $response->assertStatus(404);
    }

    public function test_an_attachment_id_that_does_not_exist_is_404(): void
    {
        $response = $this->download(999999, $this->headers($this->owner, [DeviceTokens::READ]));

        $response->assertStatus(404);
    }

    // ------------------------------------------------------------ lang keys

    /**
     * ⚠️ `require`d AND ARRAY-KEY-CHECKED, NEVER `__()`/`trans()`. A missing
     * key returns the key itself, which is truthy, so a `__()`-based check
     * would pass vacuously the moment a locale file lost the key.
     */
    public function test_every_lang_key_this_endpoint_added_exists_in_every_locale(): void
    {
        foreach (['en', 'it', 'es'] as $locale) {
            /** @var array<string, mixed> $lang */
            $lang = require base_path("lang/{$locale}/api.php");

            $this->assertArrayHasKey('attachment_missing', $lang, $locale);
            $this->assertArrayHasKey('attachment_refused', $lang, $locale);
        }
    }
}
