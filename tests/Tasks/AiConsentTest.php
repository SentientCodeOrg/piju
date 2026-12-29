<?php

namespace Tests\Tasks;

use App\Contracts\HostAi;
use App\Models\User;
use App\Services\Ai\AiConsent;
use App\Services\Ai\ClaudeClient;
use App\Services\Ai\ClaudeResult;
use App\Services\TaskAccessService;
use App\Services\TaskNotifier;
use App\Services\TaskService;
use App\Services\TaskSpaceService;
use App\Support\Ai;
use App\Support\Settings;
use App\Support\Tenancy\TenantContext;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\RateLimiter;
use Illuminate\Testing\TestResponse;
use Tests\Concerns\BuildsTaskSchema;
use Tests\TestCase;

/**
 * App Store 5.1.2(i): nothing reaches Anthropic until THIS person has said yes.
 *
 * The real `Ai` meter with a scripted client, so "refused" means the client was
 * never called. The gate is `Ai::metered()`, the one door every send passes, so
 * the five endpoints below stand for all of them (`/plan/suggest` included).
 *
 *   PIJU_TEST_SUFFIX=<you> php vendor/bin/phpunit tests/Tasks/AiConsentTest.php
 */
final class AiConsentTest extends TestCase
{
    use BuildsTaskSchema;

    private User $owner;
    private int $spaceId = 0;
    private int $taskId = 0;

    /** What the scripted client answers next. */
    public string $reply = '';

    /** How many times the model was actually called. */
    public int $calls = 0;

    protected function setUp(): void
    {
        parent::setUp();
        $this->buildSchema();

        $access = app(TaskAccessService::class);
        $access->flush();
        $spaces = new TaskSpaceService($access, new TaskNotifier($access));
        $this->owner = $this->admin('owner');
        $access->flush();
        $this->spaceId = (int) $spaces->create(['name' => 'Ops'], (int) $this->owner->id)->id;
        $this->taskId = (int) app(TaskService::class)->create($this->spaceId, ['title' => 'Plan the gala'], (int) $this->owner->id)->id;

        Settings::set('ai_tasks_enabled', '1');
        Settings::set('ai_notes_enabled', '1');
        Settings::set('ai_monthly_cap_usd', '0');
        Settings::clearCache();
        config(['services.anthropic.key' => 'test-key']);
        RateLimiter::clear('tasks-ai:' . $this->owner->id);

        $test = $this;
        $this->app->instance(HostAi::class, new class ($test) extends Ai {
            public function __construct(private readonly AiConsentTest $test)
            {
            }

            protected function client(string $apiKey, string $model, int $timeoutSeconds = 30): ClaudeClient
            {
                return new class ($apiKey, $model, $this->test) extends ClaudeClient {
                    public function __construct(string $key, string $model, private readonly AiConsentTest $test)
                    {
                        parent::__construct($key, $model);
                    }

                    public function complete(string $system, string $userText, int $maxTokens): ClaudeResult
                    {
                        $this->test->calls++;

                        return new ClaudeResult($this->test->reply, 300, 100);
                    }
                };
            }
        });
    }

    private function as(User $user, string $uri, array $data = []): TestResponse
    {
        $this->app['auth']->forgetGuards();
        $response = $this->actingAs($user)->postJson($uri, $data);
        TenantContext::apply([self::TENANT], self::TENANT);

        return $response;
    }

    /** @return array<string, array{string, string, array<string, mixed>, string}> */
    public static function endpoints(): array
    {
        return [
            'note summary' => ['note', '/ai/summary', [], 'A short summary.'],
            'note rewrite' => ['note', '/ai/rewrite', ['mode' => 'shorten'], 'A short note.'],
            'task steps' => ['task', '', [], '{"steps": ["Call the venue", "Pick a date", "Send invitations"]}'],
            'plan with AI' => ['plan', '', [], '{"tasks": [{"title": "Book the hall"}]}'],
        ];
    }

    private function uriFor(string $kind, string $tail): string
    {
        return match ($kind) {
            'note' => '/notes/' . app(\App\Services\TaskNoteService::class)->create($this->spaceId, ['title' => 'Rota', 'body' => 'Line one'], (int) $this->owner->id)->id . $tail,
            'task' => "/items/{$this->taskId}/steps",
            'plan' => '/plan/extract',
        };
    }

    private function payload(string $kind, array $data): array
    {
        return $kind === 'plan' ? ['space_id' => $this->spaceId, 'text' => 'Book the hall'] : $data;
    }

    #[\PHPUnit\Framework\Attributes\DataProvider('endpoints')]
    public function test_every_ai_endpoint_refuses_without_consent_and_works_with_it(string $kind, string $tail, array $data, string $reply): void
    {
        $this->reply = $reply;
        $uri = $this->uriFor($kind, $tail);

        $this->as($this->owner, $uri, $this->payload($kind, $data))
            ->assertStatus(403)
            ->assertJsonPath('success', false)
            ->assertJsonPath('error', 'ai_consent_required')
            ->assertJsonPath('message', __('ai.error_ai_consent_required'))
            ->assertHeader('X-Idempotency-Release', '1');
        $this->assertSame(0, $this->calls, 'Nothing may be sent before the person allows it.');
        $this->assertSame(0, DB::table('ai_usage')->count());
        // ⚠️ A refusal the person lifts by allowing spends none of the budget: the 10-a-minute limit is for real calls.
        $this->assertSame(0, RateLimiter::attempts('tasks-ai:' . $this->owner->id));

        $this->as($this->owner, '/ai-consent')->assertOk()->assertJsonPath('success', true);

        $this->as($this->owner, $uri, $this->payload($kind, $data))->assertOk()->assertJsonPath('success', true);
        $this->assertSame(1, $this->calls);
    }

    public function test_consent_is_per_person(): void
    {
        $this->reply = 'A short summary.';
        $other = $this->admin('other');
        $this->assertFalse(AiConsent::given((int) $this->owner->id));

        $this->as($this->owner, '/ai-consent')->assertOk();

        $this->assertTrue(AiConsent::given((int) $this->owner->id));
        $this->assertFalse(AiConsent::given((int) $other->id));
    }

    public function test_the_grant_is_one_row_in_preferences_and_repeating_it_is_harmless(): void
    {
        $this->as($this->owner, '/ai-consent')->assertOk();
        $this->as($this->owner, '/ai-consent')->assertOk();

        $this->assertSame(1, DB::table('preferences')->where('user_id', $this->owner->id)->where('key', AiConsent::SETTING_KEY)->count());
    }

    public function test_the_phone_and_desktop_grant_with_a_bearer_token_and_are_then_served(): void
    {
        $this->reply = '{"tasks": [{"title": "Book the hall"}]}';
        $this->app['auth']->forgetGuards();
        $bearer = ['Authorization' => 'Bearer ' . $this->owner->createToken('probe', ['*'])->plainTextToken];
        $body = ['space_id' => $this->spaceId, 'text' => 'Book the hall'];

        $this->postJson('/api/v1/plan/extract', $body, $bearer)->assertStatus(403)->assertJsonPath('error', 'ai_consent_required');
        $this->assertSame(0, $this->calls);

        $this->postJson('/api/v1/ai-consent', [], $bearer)->assertOk()->assertJsonPath('success', true);

        $this->postJson('/api/v1/plan/extract', $body, $bearer)->assertOk()->assertJsonPath('tasks.0.title', 'Book the hall');
        $this->assertSame(1, $this->calls);
    }

    public function test_withdrawing_takes_the_yes_back_and_the_next_send_is_refused_again(): void
    {
        $this->reply = 'A short summary.';
        $uri = $this->uriFor('note', '/ai/summary');

        $this->as($this->owner, '/ai-consent')->assertOk();
        $this->as($this->owner, $uri)->assertOk();

        $this->app['auth']->forgetGuards();
        $this->actingAs($this->owner)->deleteJson('/ai-consent')->assertOk()->assertJsonPath('success', true);
        TenantContext::apply([self::TENANT], self::TENANT);

        $this->assertFalse(AiConsent::given((int) $this->owner->id));
        $this->as($this->owner, $uri)->assertStatus(403)->assertJsonPath('error', 'ai_consent_required');
        $this->assertSame(1, $this->calls, 'Only the send made while allowed reached the model.');
    }

    public function test_the_phone_and_desktop_withdraw_with_a_bearer_token_and_the_profile_says_so(): void
    {
        $this->app['auth']->forgetGuards();
        $bearer = ['Authorization' => 'Bearer ' . $this->owner->createToken('probe', ['*'])->plainTextToken];

        $this->postJson('/api/v1/ai-consent', [], $bearer)->assertOk();
        $this->getJson('/api/v1/profile', $bearer)->assertJsonPath('profile.ai_consent', true);

        $this->deleteJson('/api/v1/ai-consent', [], $bearer)->assertOk()->assertJsonPath('success', true);
        $this->getJson('/api/v1/profile', $bearer)->assertJsonPath('profile.ai_consent', false);
        $this->assertFalse(AiConsent::given((int) $this->owner->id));
    }

    public function test_a_guest_cannot_grant(): void
    {
        $this->postJson('/ai-consent')->assertUnauthorized();
    }

    public function test_the_meter_itself_refuses_so_a_path_that_forgets_the_controller_still_sends_nothing(): void
    {
        $ai = app(HostAi::class);
        $id = (int) $this->owner->id;

        $this->assertSame('ai_consent_required', $ai->complete('s', 'u', 10, 'task_day_plan', $id)['error']);
        $this->assertSame('ai_consent_required', $ai->completeWithFiles('s', 'u', [], 10, 'plan_extract', $id)['error']);
        $this->assertSame(0, $this->calls);

        AiConsent::give($id);
        $this->reply = 'ok';

        $this->assertNull($ai->complete('s', 'u', 10, 'task_day_plan', $id)['error']);
    }
}
