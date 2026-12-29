<?php

namespace Tests\Feature\Mcp;

use App\Models\Space;
use App\Models\SpaceMember;
use App\Models\User;
use App\Services\Api\CommandFailed;
use App\Services\Api\DeviceTokens;
use App\Services\TaskAccessService;
use App\Services\TaskEventRecorder;
use App\Services\TaskNotifier;
use App\Services\TaskService;
use App\Services\TaskSpaceService;
use Illuminate\Support\Facades\DB;
use Illuminate\Testing\TestResponse;
use Tests\Concerns\BuildsTaskSchema;
use Tests\TestCase;

/**
 * `POST /api/mcp` as a door: who may knock, and what an agent token cannot
 * open elsewhere. Nothing here needs the server class — see
 * `dev-docs/2026-10-03-mcp-server.md` §6. Tool behaviour is `McpToolsTest`'s.
 *
 * @package Tests\Feature\Mcp
 */
final class McpEndpointTest extends TestCase
{
    use BuildsTaskSchema;

    private const MCP = '/api/mcp';

    private User $person;

    protected function setUp(): void
    {
        parent::setUp();

        $this->buildSchema();
        $this->person = $this->admin('agent-owner');
    }

    /**
     * @param array<int, string> $abilities
     * @return array<string, string>
     */
    private function bearer(User $user, array $abilities): array
    {
        $this->app['auth']->forgetGuards();

        return ['Authorization' => 'Bearer ' . $user->createToken('probe', $abilities)->plainTextToken];
    }

    private function rpc(array $headers): TestResponse
    {
        return $this->postJson(self::MCP, ['jsonrpc' => '2.0', 'id' => 1, 'method' => 'ping'], $headers);
    }

    public function test_no_token_is_401_with_the_challenge_header(): void
    {
        $this->rpc([])
            ->assertUnauthorized()
            ->assertHeader('WWW-Authenticate');

        $this->assertStringContainsString(
            'Bearer realm="mcp", resource_metadata="' . url('/.well-known/oauth-protected-resource/api/mcp') . '"',
            (string) $this->rpc([])->headers->get('WWW-Authenticate')
        );
    }

    public function test_a_device_token_is_refused(): void
    {
        $this->rpc($this->bearer($this->person, DeviceTokens::ABILITIES))->assertForbidden();
    }

    public function test_an_unconfirmed_accounts_agent_token_gets_the_walls_json_not_json_rpc(): void
    {
        DB::connection('pgsql_provisioning')->table('users')
            ->where('id', $this->person->id)
            ->update(['email_verified_at' => null, 'created_at' => now()->subDays(8)]);

        $this->rpc($this->bearer($this->person, [DeviceTokens::MCP]))
            ->assertForbidden()
            ->assertJsonPath('error.code', 'email_unconfirmed');
    }

    // ⚠️ A BODY ON EVERY ONE: production's Traefik turns an empty body into a 500.
    public function test_get_and_delete_answer_405(): void
    {
        $this->assertNotSame('', $this->get(self::MCP)->assertStatus(405)->getContent());
        $this->assertNotSame('', $this->delete(self::MCP)->assertStatus(405)->getContent());
    }

    public function test_a_notification_is_a_202_with_a_body(): void
    {
        $response = $this->postJson(
            self::MCP,
            ['jsonrpc' => '2.0', 'method' => 'notifications/initialized'],
            $this->bearer($this->person, [DeviceTokens::MCP]),
        );

        $this->assertNotSame('', $response->assertStatus(202)->getContent());
    }

    public function test_an_agent_token_opens_nothing_else(): void
    {
        $headers = $this->bearer($this->person, [DeviceTokens::MCP]);

        $this->getJson('/api/v1/tasks/sync', $headers)->assertForbidden();

        $this->app['auth']->forgetGuards();
        $this->postJson('/api/v1/tasks/commands', ['commands' => []], $headers)->assertForbidden();

        $this->app['auth']->forgetGuards();
        $this->deleteJson('/api/v1/devices/others', [], $headers)->assertForbidden();

        $this->app['auth']->forgetGuards();
        $this->postJson('/api/v1/links/title', ['url' => 'https://example.com'], $headers)->assertForbidden();
    }

    public function test_mint_accepts_an_agent_token_alone_and_refuses_it_mixed(): void
    {
        $tokens = app(DeviceTokens::class);

        $this->assertSame([DeviceTokens::MCP], $tokens->mint($this->person, 'Claude Code', [DeviceTokens::MCP])->accessToken->abilities);

        $this->expectException(CommandFailed::class);
        $tokens->mint($this->person, 'Claude Code', [DeviceTokens::MCP, DeviceTokens::WRITE]);
    }

    public function test_describe_names_the_agent(): void
    {
        $this->assertSame(__('security.paired_agent'), DeviceTokens::describe([DeviceTokens::MCP]));
        $this->assertSame(__('security.paired_can_write'), DeviceTokens::describe(DeviceTokens::ABILITIES));
        $this->assertSame(__('security.paired_read_only'), DeviceTokens::describe([DeviceTokens::READ]));
    }

    public function test_the_agent_has_its_own_throttle_counter(): void
    {
        $agent = $this->bearer($this->person, [DeviceTokens::MCP]);

        for ($i = 0; $i < 120; $i++) {
            $this->app['auth']->forgetGuards();
            $this->assertNotSame(429, $this->rpc($agent)->getStatusCode());
        }

        $this->app['auth']->forgetGuards();
        $this->rpc($agent)->assertStatus(429);

        // The person's own phone is not spending the agent's allowance.
        $this->app['auth']->forgetGuards();
        $this->assertNotSame(429, $this->postJson(
            '/api/v1/broadcasting/auth',
            [],
            $this->bearer($this->person, DeviceTokens::ABILITIES)
        )->getStatusCode());
    }

    public function test_a_role_refusal_speaks_the_readers_language(): void
    {
        $access = app(TaskAccessService::class);
        $spaces = new TaskSpaceService($access, new TaskNotifier($access));
        $tasks = new TaskService($access, new TaskEventRecorder(), new TaskNotifier($access));

        $space = $spaces->create(['name' => 'Gala'], (int) $this->person->id);
        $task = $tasks->create((int) $space->id, ['title' => 'Only an editor'], (int) $this->person->id);

        $viewer = $this->admin('agent-viewer');
        $spaces->addMember(Space::find($space->id), (int) $viewer->id, SpaceMember::ROLE_VIEWER, (int) $this->person->id);
        $access->flush();

        // The locale is the PERSON's `language_preference` (SetApiActionLocale),
        // not the request's Accept-Language header.
        DB::connection('pgsql_provisioning')->table('users')
            ->where('id', $viewer->id)
            ->update(['language_preference' => 'it']);

        $response = $this->postJson(
            '/api/v1/tasks/commands',
            ['commands' => [['id' => 'c1', 'type' => 'task.complete', 'args' => ['task_id' => $task->id]]]],
            $this->bearer($viewer, DeviceTokens::ABILITIES)
        );

        $response->assertOk()->assertJsonPath('results.0.error.code', 'forbidden');
        $this->assertSame(
            __('app.needs_role', ['role' => mb_strtolower(__('app.role_editor', [], 'it'))], 'it'),
            $response->json('results.0.error.message')
        );
    }

    public function test_the_openai_challenge_serves_its_token_as_plain_text(): void
    {
        config(['services.openai.apps_challenge' => 'tok-123']);

        $this->get('/.well-known/openai-apps-challenge')
            ->assertOk()
            ->assertHeader('Content-Type', 'text/plain; charset=UTF-8')
            ->assertSee('tok-123', false);

        config(['services.openai.apps_challenge' => null]);

        $this->assertNotSame('', $this->get('/.well-known/openai-apps-challenge')->assertNotFound()->getContent());
    }

    public function test_every_tool_has_an_explicit_title(): void
    {
        foreach (glob(app_path('Mcp/Tools/{,System/}*.php'), GLOB_BRACE) as $file) {
            $source = (string) file_get_contents($file);

            if (str_contains($source, 'protected string $name =')) {
                $this->assertStringContainsString('protected string $title =', $source, basename($file));
            }
        }
    }
}
