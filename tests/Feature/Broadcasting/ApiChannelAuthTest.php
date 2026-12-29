<?php

namespace Tests\Feature\Broadcasting;

use App\Models\User;
use App\Services\Api\DeviceTokens;
use App\Services\TaskAccessService;
use App\Services\TaskNotifier;
use App\Services\TaskSpaceService;
use App\Support\Tenancy\DefaultWorkspace;
use App\Support\Tenancy\TenantContext;
use Illuminate\Support\Facades\DB;
use Tests\Concerns\BuildsTaskSchema;
use Tests\TestCase;

/**
 * P1 of dev-docs/2026-10-02-live-presence-on-phone-and-desktop.md: the socket's
 * door for a bearer token, and the switch that says whether there is a socket.
 *
 * ⚠️ THE CHANNEL GATE IS routes/channels.php AND NOTHING HERE. These tests only
 * prove the bearer route reaches that callback with the token's person, and
 * that the signature is the one the web route signs.
 *
 * Run with:
 *   PIJU_TEST_SUFFIX=live php vendor/bin/phpunit tests/Feature/Broadcasting/ApiChannelAuthTest.php
 */
final class ApiChannelAuthTest extends TestCase
{
    use BuildsTaskSchema;

    private const SOCKET = '1234.5678';

    private int $b;

    /** Member of A (default), admin of B, owner of the board in B. */
    private User $owner;

    /** Member of B, a viewer on the board. */
    private User $viewer;

    /** Member of A only. */
    private User $stranger;

    private int $space;

    protected function setUp(): void
    {
        parent::setUp();
        $this->buildSchema();
        config(['broadcasting.default' => 'reverb']);
        // The channels were registered at boot on phpunit.xml's `null` driver;
        // register them again on reverb's, as production boots.
        require base_path('routes/channels.php');

        $this->owner = $this->admin('owner');
        $this->viewer = $this->admin('viewer');
        $this->stranger = $this->admin('stranger');

        $this->b = $this->secondWorkspace('Beta', $this->owner);
        DefaultWorkspace::set((int) $this->owner->id, TestCase::TENANT);
        DB::connection('pgsql_provisioning')->table('tenant_users')->insert([
            'tenant_id' => $this->b, 'user_id' => (int) $this->viewer->id, 'role' => 'member',
            'created_at' => now(), 'updated_at' => now(),
        ]);

        $access = app(TaskAccessService::class);
        $spaces = new TaskSpaceService($access, new TaskNotifier($access));
        TenantContext::apply(TenantContext::membershipsFor((int) $this->owner->id), $this->b);
        $access->flush();

        $board = $spaces->create(['name' => 'Gala'], (int) $this->owner->id);
        $this->space = (int) $board->id;
        $spaces->addMember($board, (int) $this->viewer->id, 'viewer', (int) $this->owner->id);
        $access->flush();
    }

    /** @param list<string> $abilities */
    private function as(User $user, array $abilities = [DeviceTokens::READ], array $extra = []): array
    {
        $this->app['auth']->forgetGuards();
        app(TaskAccessService::class)->flush();

        return ['Authorization' => 'Bearer ' . $user->createToken('t', $abilities)->plainTextToken] + $extra;
    }

    /** @return array<string, string> */
    private function body(): array
    {
        return ['socket_id' => self::SOCKET, 'channel_name' => 'private-task-space.' . $this->space];
    }

    public function test_a_viewer_gets_a_signature_for_the_boards_channel(): void
    {
        $auth = $this->postJson('/api/v1/broadcasting/auth', $this->body(), $this->as($this->viewer))
            ->assertOk()->json('auth');

        $this->assertStringContainsString(':', $auth);
        $this->assertSame(config('broadcasting.connections.reverb.key'), explode(':', $auth)[0]);
    }

    public function test_it_signs_exactly_what_the_web_endpoint_signs(): void
    {
        $api = $this->postJson('/api/v1/broadcasting/auth', $this->body(), $this->as($this->viewer))
            ->assertOk()->json('auth');

        $this->app['auth']->forgetGuards();
        $web = $this->actingAs($this->viewer, 'web')->postJson('/broadcasting/auth', $this->body())
            ->assertOk()->json('auth');

        $this->assertSame($web, $api);
    }

    public function test_a_member_of_another_workspace_is_refused(): void
    {
        $this->postJson('/api/v1/broadcasting/auth', $this->body(), $this->as($this->stranger))
            ->assertForbidden();
    }

    public function test_a_token_without_read_and_no_token_are_refused(): void
    {
        $this->postJson('/api/v1/broadcasting/auth', $this->body(), $this->as($this->viewer, [DeviceTokens::WRITE]))
            ->assertForbidden();

        $this->app['auth']->forgetGuards();
        $this->postJson('/api/v1/broadcasting/auth', $this->body())->assertUnauthorized();
    }

    public function test_the_tenant_header_does_not_decide_the_row_does(): void
    {
        $this->postJson(
            '/api/v1/broadcasting/auth',
            $this->body(),
            $this->as($this->owner, [DeviceTokens::READ], ['X-Tenant-Id' => (string) TestCase::TENANT])
        )->assertOk()->assertJsonStructure(['auth']);
    }

    public function test_live_is_null_without_a_host_and_the_config_with_one(): void
    {
        config(['reverb.env.host' => null]);
        $this->getJson('/api/v1/live', $this->as($this->viewer))->assertOk()->assertJsonPath('live', null);

        config(['reverb.env.host' => 'web.piju.app', 'reverb.env.port' => 443, 'reverb.env.scheme' => 'https']);
        $live = $this->getJson('/api/v1/live', $this->as($this->viewer))->assertOk()->json('live');

        $this->assertSame('web.piju.app', $live['wsHost']);
        $this->assertSame(443, $live['wssPort']);
        $this->assertTrue($live['forceTLS']);
    }

    public function test_live_needs_a_token_with_read(): void
    {
        $this->getJson('/api/v1/live')->assertUnauthorized();
        $this->getJson('/api/v1/live', $this->as($this->viewer, [DeviceTokens::WRITE]))->assertForbidden();
    }
}
