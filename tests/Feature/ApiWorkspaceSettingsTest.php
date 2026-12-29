<?php

namespace Tests\Feature;

use App\Models\User;
use App\Services\Api\DeviceTokens;
use App\Services\WorkspaceImage;
use App\Support\Locales;
use App\Support\Tenancy\DefaultWorkspace;
use App\Support\Tenancy\TenantContext;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;
use Tests\Concerns\BuildsTaskSchema;
use Tests\TestCase;

/**
 * A4 of dev-docs/2026-09-24-desktop-settings-and-language.md: the Workspace
 * section at `/api/v1/workspace/{tenant}/…`, gated by
 * `App\Http\Middleware\ActInPathWorkspace` rather than `tenant.admin`.
 *
 * Run with:
 *   PIJU_TEST_SUFFIX=a4 php vendor/bin/phpunit tests/Feature/ApiWorkspaceSettingsTest.php
 */
final class ApiWorkspaceSettingsTest extends TestCase
{
    use BuildsTaskSchema;

    private const A = TestCase::TENANT;

    private int $b;

    /** Admin of A only. */
    private User $bossA;

    /** Member of A, admin of B, default workspace A. */
    private User $bossB;

    /** Admin of A, plain member of B — what `tenant.admin` could not see. */
    private User $memberB;

    /** Admin of A and of B. */
    private User $dual;

    /** In no workspace. */
    private User $outsider;

    protected function setUp(): void
    {
        parent::setUp();
        $this->buildSchema();

        $this->bossA = $this->tenantAdmin('bossa');
        $this->bossB = $this->admin('bossb');
        $this->memberB = $this->tenantAdmin('memberb');
        $this->dual = $this->tenantAdmin('dual');
        $this->outsider = $this->memberless('outsider');

        // The accounts that mint invitations have proven their address.
        DB::connection('pgsql_provisioning')->table('users')
            ->whereIn('id', [(int) $this->bossA->id, (int) $this->bossB->id, (int) $this->dual->id])
            ->update(['email_verified_at' => now()]);

        $this->b = $this->secondWorkspace('Beta', $this->bossB);
        DefaultWorkspace::set((int) $this->bossB->id, self::A);

        $this->join($this->memberB, $this->b, 'member');
        $this->join($this->dual, $this->b, 'admin');
    }

    protected function tearDown(): void
    {
        Storage::disk('local')->deleteDirectory(WorkspaceImage::DIRECTORY);

        parent::tearDown();
    }

    private function join(User $user, int $tenant, string $role): void
    {
        DB::connection('pgsql_provisioning')->table('tenant_users')->insert([
            'tenant_id' => $tenant, 'user_id' => (int) $user->id, 'role' => $role,
            'created_at' => now(), 'updated_at' => now(),
        ]);
    }

    /** @param list<string> $abilities */
    private function as(User $user, array $abilities = [DeviceTokens::READ, DeviceTokens::WRITE], array $extra = []): array
    {
        $this->app['auth']->forgetGuards();

        return ['Authorization' => 'Bearer ' . $user->createToken('t', $abilities)->plainTextToken] + $extra;
    }

    private function nameOf(int $tenant): string
    {
        return (string) DB::connection('pgsql_reporting')->table('tenants')->where('id', $tenant)->value('name');
    }

    private function role(User $user, int $tenant): ?string
    {
        return DB::connection('pgsql_reporting')->table('tenant_users')
            ->where('tenant_id', $tenant)->where('user_id', (int) $user->id)->value('role');
    }

    private function useDatabaseSessions(): void
    {
        config(['session.driver' => 'database']);
        $this->app['session']->forgetDrivers();
    }

    // ------------------------------------------------------------- tenancy

    public function test_an_admin_of_a_cannot_write_to_b(): void
    {
        $this->postJson("/api/v1/workspace/{$this->b}/general", ['name' => 'Hijacked'], $this->as($this->bossA))
            ->assertForbidden();
        $this->postJson("/api/v1/workspace/{$this->b}/reminders", ['due_soon_days' => 9], $this->as($this->bossA))
            ->assertForbidden();

        // ⚠️ AND A BODY NAMING B IS OVERWRITTEN BY THE PATH, never honoured.
        $this->postJson('/api/v1/workspace/' . self::A . '/general', [
            'tenant_id' => $this->b,
            'name' => 'Alpha renamed',
        ], $this->as($this->dual))->assertOk()->assertJson(['ok' => true]);

        $this->assertSame('Alpha renamed', $this->nameOf(self::A));
        $this->assertSame('Beta', $this->nameOf($this->b));
    }

    public function test_an_admin_of_b_whose_default_is_a_can_write_to_b(): void
    {
        $headers = $this->as($this->bossB);

        $this->postJson("/api/v1/workspace/{$this->b}/general", ['name' => 'Beta renamed'], $headers)
            ->assertOk()
            ->assertJson(['ok' => true, 'status' => 'success'])
            // What was acted in: the path's workspace, not the default.
            ->assertHeader('X-Tenant-Id', (string) $this->b);

        $this->assertSame('Beta renamed', $this->nameOf($this->b));
        $this->assertNotSame('Beta renamed', $this->nameOf(self::A));

        $this->postJson("/api/v1/workspace/{$this->b}/language", ['locale' => 'it'], $this->as($this->bossB))
            ->assertOk()->assertJson(['ok' => true]);

        $settings = DB::connection('pgsql_reporting')->table('settings')->where('setting_key', Locales::SETTING);
        $this->assertSame('it', trim((string) (clone $settings)->where('tenant_id', $this->b)->value('setting_value'), '"'));
        $this->assertNull((clone $settings)->where('tenant_id', self::A)->value('setting_value'));

        // Its reads act in B too.
        $this->getJson("/api/v1/workspace/{$this->b}/general", $this->as($this->bossB))
            ->assertOk()
            ->assertJsonPath('workspaceId', $this->b)
            ->assertJsonPath('canEdit', true)
            ->assertJsonPath('workspace.name', 'Beta renamed');
    }

    public function test_a_non_admin_member_of_b_is_refused_reads_and_writes(): void
    {
        foreach (['general', 'people', 'teams', 'reminders', 'ai'] as $tab) {
            $this->getJson("/api/v1/workspace/{$this->b}/{$tab}", $this->as($this->memberB))->assertForbidden();
        }

        $this->postJson("/api/v1/workspace/{$this->b}/general", ['name' => 'Nope'], $this->as($this->memberB))
            ->assertForbidden();
        $this->postJson("/api/v1/workspace/{$this->b}/people/role", [
            'user_id' => $this->memberB->id, 'role' => 'admin',
        ], $this->as($this->memberB))->assertForbidden();

        $this->assertSame('member', $this->role($this->memberB, $this->b));
        $this->assertSame('Beta', $this->nameOf($this->b));
    }

    public function test_a_non_member_and_a_suspended_admin_get_the_same_403_as_a_missing_workspace(): void
    {
        $missing = $this->getJson('/api/v1/workspace/999999/people', $this->as($this->bossB))->assertForbidden();
        $stranger = $this->getJson("/api/v1/workspace/{$this->b}/people", $this->as($this->outsider))->assertForbidden();
        $this->assertSame($missing->json(), $stranger->json());

        $this->postJson("/api/v1/workspace/{$this->b}/general", ['name' => 'x'], $this->as($this->bossA))
            ->assertForbidden()->assertExactJson($missing->json());

        DB::connection('pgsql_provisioning')->table('tenant_users')
            ->where('tenant_id', $this->b)->where('user_id', (int) $this->dual->id)
            ->update(['suspended_at' => now()]);

        $this->getJson("/api/v1/workspace/{$this->b}/people", $this->as($this->dual))->assertForbidden();
        $this->getJson("/api/v1/workspace/{$this->b}/templates", $this->as($this->dual))->assertForbidden();
    }

    public function test_no_row_of_b_leaks_into_a_read_of_a(): void
    {
        TenantContext::apply([self::A, $this->b], $this->b);
        DB::table('teams')->insert([
            'tenant_id' => $this->b, 'name' => 'Beta team', 'created_at' => now(), 'updated_at' => now(),
        ]);
        DB::table('space_templates')->insert([
            'tenant_id' => $this->b, 'name' => 'Beta template', 'payload' => '{}', 'parts' => '[]',
            'created_by' => (int) $this->dual->id, 'created_at' => now(), 'updated_at' => now(),
        ]);

        $this->postJson("/api/v1/workspace/{$this->b}/people/add", ['person' => 'someone@example.test', 'role' => 'member'], $this->as($this->bossB))
            ->assertOk();

        $a = self::A;
        $people = $this->getJson("/api/v1/workspace/{$a}/people", $this->as($this->dual))->assertOk();
        $this->assertSame($a, $people->json('workspaceId'));
        $this->assertSame([], $people->json('invitationsPending'));
        // bossB runs B and is a plain member of A: A's roster says member.
        $this->assertSame('member', array_column($people->json('members'), 'role', 'id')[(int) $this->bossB->id]);

        $teams = $this->getJson("/api/v1/workspace/{$a}/teams", $this->as($this->dual))->assertOk();
        $this->assertNotContains('Beta team', array_column($teams->json('teams'), 'name'));
        $templates = $this->getJson("/api/v1/workspace/{$a}/templates", $this->as($this->dual))->assertOk();
        $this->assertSame($a, $templates->json('tenant_id'));
        $this->assertNotContains('Beta template', array_column($templates->json('templates'), 'name'));

        // And B's own reads do carry them.
        $this->assertContains('Beta team', array_column(
            $this->getJson("/api/v1/workspace/{$this->b}/teams", $this->as($this->dual))->json('teams'),
            'name'
        ));
        $this->assertCount(1, $this->getJson("/api/v1/workspace/{$this->b}/people", $this->as($this->dual))->json('invitationsPending'));
        $this->assertContains('Beta template', array_column(
            $this->getJson("/api/v1/workspace/{$this->b}/templates", $this->as($this->memberB))->json('templates'),
            'name'
        ));
    }

    // ------------------------------------------------------ abilities, JSON

    public function test_read_can_get_and_cannot_write(): void
    {
        $read = [DeviceTokens::READ];

        foreach (['general', 'people', 'teams', 'reminders', 'ai', 'templates'] as $tab) {
            $this->getJson("/api/v1/workspace/{$this->b}/{$tab}", $this->as($this->bossB, $read))->assertOk();
        }

        $this->postJson("/api/v1/workspace/{$this->b}/general", ['name' => 'Nope'], $this->as($this->bossB, $read))
            ->assertForbidden();
        $this->postJson("/api/v1/workspace/{$this->b}/ai", ['ai_enabled' => '1'], $this->as($this->bossB, $read))
            ->assertForbidden();
        $this->assertSame('Beta', $this->nameOf($this->b));
    }

    public function test_writes_answer_json_and_write_no_session(): void
    {
        $this->useDatabaseSessions();
        $before = DB::table('sessions')->count();
        $b = $this->b;

        $this->postJson("/api/v1/workspace/{$b}/general", ['name' => 'Beta 2'], $this->as($this->bossB))
            ->assertOk()->assertJson(['ok' => true]);
        $this->postJson("/api/v1/workspace/{$b}/reminders", [
            'all_day_hour' => 8, 'catch_up_minutes' => 30, 'due_soon_days' => 5,
        ], $this->as($this->bossB))->assertOk()->assertJson(['ok' => true]);
        $this->postJson("/api/v1/workspace/{$b}/ai", ['ai_enabled' => '1', 'ai_instructions' => 'Be brief'], $this->as($this->bossB))
            ->assertOk()->assertJson(['ok' => true]);
        $this->postJson("/api/v1/workspace/{$b}/people/role", [
            'user_id' => $this->memberB->id, 'role' => 'admin',
        ], $this->as($this->bossB))->assertOk()->assertJson(['ok' => true]);
        $this->postJson("/api/v1/workspace/{$b}/people/suspend", [
            'user_id' => $this->memberB->id, 'suspended' => true,
        ], $this->as($this->bossB))->assertOk()->assertJson(['ok' => true]);
        $this->postJson("/api/v1/workspace/{$b}/people/remove", [
            'user_id' => $this->memberB->id,
        ], $this->as($this->bossB))->assertOk()->assertJson(['ok' => true]);

        $this->assertSame($before, DB::table('sessions')->count());
        $this->assertSame('Beta 2', $this->nameOf($b));
        $this->assertNull($this->role($this->memberB, $b));
        // The same person's role in A is untouched.
        $this->assertSame('admin', $this->role($this->memberB, self::A));

        $reminders = $this->getJson("/api/v1/workspace/{$b}/reminders", $this->as($this->bossB))->assertOk();
        $this->assertSame(5, (int) $reminders->json('dueSoonDays'));
        $this->assertNotSame(5, (int) $this->getJson('/api/v1/workspace/' . self::A . '/reminders', $this->as($this->dual))->json('dueSoonDays'));

        $ai = $this->getJson("/api/v1/workspace/{$b}/ai", $this->as($this->bossB))->assertOk();
        $this->assertTrue($ai->json('aiEnabled'));
        $this->assertSame('Be brief', $ai->json('aiInstructions'));
        $this->assertNotSame('Be brief', $this->getJson('/api/v1/workspace/' . self::A . '/ai', $this->as($this->dual))->json('aiInstructions'));
    }

    public function test_invite_returns_the_url_and_revoke_puts_it_out(): void
    {
        $this->useDatabaseSessions();
        $before = DB::table('sessions')->count();
        $b = $this->b;

        $minted = $this->postJson("/api/v1/workspace/{$b}/people/add", ['person' => '', 'role' => 'member'], $this->as($this->bossB))
            ->assertOk()
            ->assertJson(['ok' => true]);
        $this->assertMatchesRegularExpression('#/join/\S+$#', (string) $minted->json('invitation_url'));
        $this->assertSame($before, DB::table('sessions')->count());

        $id = (int) $this->getJson("/api/v1/workspace/{$b}/people", $this->as($this->bossB))
            ->assertOk()
            ->assertJsonPath('invitationUrl', '')
            ->json('invitationsPending.0.id');
        $this->assertGreaterThan(0, $id);

        // Through A's path the link is not A's: nothing is revoked.
        $this->postJson('/api/v1/workspace/' . self::A . "/invitations/{$id}/revoke", [], $this->as($this->dual))
            ->assertOk()->assertJson(['ok' => false]);
        $this->assertTrue(DB::connection('pgsql_reporting')->table('invitations')->where('id', $id)->exists());

        $this->postJson("/api/v1/workspace/{$b}/invitations/{$id}/revoke", [], $this->as($this->bossB))
            ->assertOk()->assertJson(['ok' => true]);
        $this->assertFalse(DB::connection('pgsql_reporting')->table('invitations')->where('id', $id)->exists());
    }

    public function test_the_image_upload_keeps_the_webs_limits(): void
    {
        $b = $this->b;

        $this->post("/api/v1/workspace/{$b}/image", [
            'image' => UploadedFile::fake()->create('big.png', (int) (WorkspaceImage::MAX_BYTES / 1024) + 1, 'image/png'),
        ], $this->as($this->bossB, extra: ['Accept' => 'application/json']))
            ->assertUnprocessable()
            ->assertJsonValidationErrors('image');

        $this->post("/api/v1/workspace/{$b}/image", [
            'image' => UploadedFile::fake()->image('logo.png', 64, 64),
        ], $this->as($this->bossB, extra: ['Accept' => 'application/json']))
            ->assertOk()->assertJson(['ok' => true]);

        $images = DB::connection('pgsql_reporting')->table('tenants');
        $this->assertNotNull((clone $images)->where('id', $b)->value('image_path'));
        $this->assertNull((clone $images)->where('id', self::A)->value('image_path'));

        $this->postJson("/api/v1/workspace/{$b}/image/remove", [], $this->as($this->bossB))
            ->assertOk()->assertJson(['ok' => true]);
        $this->assertNull(DB::connection('pgsql_reporting')->table('tenants')->where('id', $b)->value('image_path'));
    }

    public function test_templates_rename_and_delete_only_through_their_own_workspace(): void
    {
        TenantContext::apply([self::A, $this->b], $this->b);
        $id = (int) DB::table('space_templates')->insertGetId([
            'tenant_id' => $this->b, 'name' => 'Beta template', 'payload' => '{}', 'parts' => '[]',
            'created_by' => (int) $this->bossB->id, 'created_at' => now(), 'updated_at' => now(),
        ]);

        $this->postJson('/api/v1/workspace/' . self::A . "/templates/{$id}/update", ['name' => 'Via A'], $this->as($this->dual))
            ->assertNotFound();

        $this->postJson("/api/v1/workspace/{$this->b}/templates/{$id}/update", ['name' => 'Renamed'], $this->as($this->bossB))
            ->assertOk()->assertJsonPath('name', 'Renamed');

        $this->postJson('/api/v1/workspace/' . self::A . "/templates/{$id}/delete", [], $this->as($this->dual))
            ->assertNotFound();
        $this->postJson("/api/v1/workspace/{$this->b}/templates/{$id}/delete", [], $this->as($this->bossB))
            ->assertOk();

        $this->assertFalse(DB::connection('pgsql_reporting')->table('space_templates')->where('id', $id)->exists());
    }

    public function test_a_minted_link_is_not_kept_by_the_idempotency_store(): void
    {
        $headers = $this->as($this->bossB, extra: ['X-Idempotency-Key' => 'a4-invite-key-0001']);
        $path = "/api/v1/workspace/{$this->b}/people/add";

        $minted = $this->postJson($path, ['person' => '', 'role' => 'member'], $headers)->assertOk();
        $this->assertStringContainsString('/join/', (string) $minted->json('invitation_url'));

        $stored = (string) DB::table('request_idempotency')->where('key', 'a4-invite-key-0001')->value('response');
        $this->assertStringNotContainsString('/join/', $stored);

        $this->app['auth']->forgetGuards();
        $replay = $this->postJson($path, ['person' => '', 'role' => 'member'], $headers)
            ->assertOk()
            ->assertHeader(\App\Http\Middleware\IdempotentWrite::REPLAY_HEADER, '1')
            ->assertJson([\App\Http\Middleware\IdempotentWrite::UNRETAINED => true]);
        $this->assertNull($replay->json('invitation_url'));
        $this->assertSame(1, DB::connection('pgsql_reporting')->table('invitations')->where('tenant_id', $this->b)->count());
    }

    public function test_a_json_get_cannot_name_another_workspace_in_its_query(): void
    {
        $a = self::A;
        $this->json('GET', "/api/v1/workspace/{$a}/templates?tenant_id={$this->b}", [], $this->as($this->dual))
            ->assertOk()
            ->assertJsonPath('tenant_id', $a);
    }

    public function test_general_says_which_workspace_is_the_accounts_default_and_where_its_picture_is(): void
    {
        DefaultWorkspace::set((int) $this->dual->id, $this->b);

        // Arriving through A by header must not make B any less the default.
        $this->getJson("/api/v1/workspace/{$this->b}/general", $this->as($this->dual, extra: ['X-Tenant-Id' => (string) self::A]))
            ->assertOk()
            ->assertHeader('X-Tenant-Id', (string) $this->b)
            ->assertJsonPath('isDefault', true);
        $this->getJson('/api/v1/workspace/' . self::A . '/general', $this->as($this->dual, extra: ['X-Tenant-Id' => (string) self::A]))
            ->assertOk()
            ->assertJsonPath('isDefault', false);

        $this->post("/api/v1/workspace/{$this->b}/image", [
            'image' => UploadedFile::fake()->image('logo.png', 64, 64),
        ], $this->as($this->dual, extra: ['Accept' => 'application/json']))->assertOk();

        // The row is memoised on the controller, which a test's routes reuse.
        \Illuminate\Support\Facades\Route::getRoutes()->getByName('api.v1.workspace.general')?->flushController();
        $url = (string) $this->getJson("/api/v1/workspace/{$this->b}/general", $this->as($this->dual))->json('workspace.imageUrl');
        $this->assertStringContainsString("/api/v1/workspaces/{$this->b}/image", $url);
    }

    public function test_the_roster_refuses_a_foreign_person_and_the_last_admin(): void
    {
        $b = $this->b;

        $this->postJson("/api/v1/workspace/{$b}/people/role", ['user_id' => $this->bossA->id, 'role' => 'member'], $this->as($this->bossB))
            ->assertOk()->assertJson(['ok' => false]);
        $this->postJson("/api/v1/workspace/{$b}/people/remove", ['user_id' => $this->bossA->id], $this->as($this->bossB))
            ->assertOk()->assertJson(['ok' => false]);
        $this->assertSame('admin', $this->role($this->bossA, self::A));

        $this->postJson("/api/v1/workspace/{$b}/people/remove", ['user_id' => $this->dual->id], $this->as($this->bossB))
            ->assertOk()->assertJson(['ok' => true]);

        $this->postJson("/api/v1/workspace/{$b}/people/role", ['user_id' => $this->bossB->id, 'role' => 'member'], $this->as($this->bossB))
            ->assertOk()->assertJson(['ok' => false]);
        $this->postJson("/api/v1/workspace/{$b}/people/remove", ['user_id' => $this->bossB->id], $this->as($this->bossB))
            ->assertOk()->assertJson(['ok' => false]);
        $this->assertSame('admin', $this->role($this->bossB, $b));
    }

    public function test_a_plain_member_cannot_rename_or_delete_anothers_template(): void
    {
        TenantContext::apply([self::A, $this->b], $this->b);
        $id = (int) DB::table('space_templates')->insertGetId([
            'tenant_id' => $this->b, 'name' => 'Boss template', 'payload' => '{}', 'parts' => '[]',
            'created_by' => (int) $this->bossB->id, 'created_at' => now(), 'updated_at' => now(),
        ]);

        $this->postJson("/api/v1/workspace/{$this->b}/templates/{$id}/update", ['name' => 'Mine now'], $this->as($this->memberB))
            ->assertUnprocessable();
        $this->postJson("/api/v1/workspace/{$this->b}/templates/{$id}/delete", [], $this->as($this->memberB))
            ->assertUnprocessable();

        $this->assertSame('Boss template', DB::connection('pgsql_reporting')->table('space_templates')->where('id', $id)->value('name'));
    }

    public function test_browser_only_acts_are_not_mounted(): void
    {
        $b = $this->b;
        $headers = $this->as($this->bossB);

        foreach ([
            "/api/v1/workspace/{$b}/plan",
            "/api/v1/workspace/{$b}/nonprofit",
            "/api/v1/workspace/{$b}/danger",
            "/api/v1/workspace/{$b}/delete",
            "/api/v1/workspace/{$b}/payments",
            '/api/v1/workspace/new',
            '/api/v1/workspace',
            "/api/v1/export/workspace/{$b}",
            "/api/v1/workspace/{$b}/export",
        ] as $path) {
            $this->postJson($path, [], $headers)->assertNotFound();
            $this->getJson($path, $headers)->assertNotFound();
        }
    }

    public function test_unauthenticated_is_refused(): void
    {
        $this->getJson("/api/v1/workspace/{$this->b}/general")->assertUnauthorized();
        $this->postJson("/api/v1/workspace/{$this->b}/general", ['name' => 'x'])->assertUnauthorized();
        $this->postJson("/api/v1/workspace/{$this->b}/people/add", ['role' => 'member'])->assertUnauthorized();
    }
}
