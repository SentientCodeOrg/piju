<?php

namespace Tests\Tasks;

use App\Contracts\HostAi;
use App\Models\User;
use App\Services\Admin\AdminAuthService;
use App\Services\Ai\AiConsent;
use App\Services\Ai\AiSettings;
use App\Services\Ai\ClaudeClient;
use App\Services\Ai\ClaudeResult;
use App\Services\TaskAccessService;
use App\Services\TaskEventRecorder;
use App\Services\TaskNotifier;
use App\Services\TaskService;
use App\Services\TaskSpaceService;
use App\Services\TenantProvisioner;
use App\Support\Ai;
use App\Support\Settings;
use App\Support\Tenancy\TenantContext;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\RateLimiter;
use Tests\Concerns\BuildsTaskSchema;
use Tests\TestCase;

/**
 * Two bounds on what reaches Anthropic, through the real `Ai` meter with a
 * scripted client: nothing leaves the machine.
 *
 *  - no `ai_monthly_cap_usd` row is NOT "unlimited": the environment's default
 *    cap applies, and a stored value still wins;
 *  - plan-my-day sends no task whose OWN workspace has the tasks AI off, even
 *    when the active workspace has it on.
 *
 *   PIJU_TEST_SUFFIX=<you> php vendor/bin/phpunit tests/Tasks/AiSpendAndPlanPoolTest.php
 */
final class AiSpendAndPlanPoolTest extends TestCase
{
    use BuildsTaskSchema;

    private User $owner;

    /** @internal What the scripted client was last asked. */
    public string $asked = '';

    protected function setUp(): void
    {
        parent::setUp();
        $this->buildSchema();

        $this->owner = $this->admin('owner');
        AiConsent::give((int) $this->owner->id);
        config(['services.anthropic.key' => 'test-key']);
        RateLimiter::clear('tasks-ai:' . $this->owner->id);

        $test = $this;
        $this->app->instance(HostAi::class, new class ($test) extends Ai {
            public function __construct(private readonly AiSpendAndPlanPoolTest $test)
            {
            }

            protected function client(string $apiKey, string $model, int $timeoutSeconds = 30): ClaudeClient
            {
                return new class ($apiKey, $model, $this->test) extends ClaudeClient {
                    public function __construct(string $key, string $model, private readonly AiSpendAndPlanPoolTest $test)
                    {
                        parent::__construct($key, $model);
                    }

                    public function complete(string $system, string $userText, int $maxTokens): ClaudeResult
                    {
                        $this->test->asked = $userText;

                        return new ClaudeResult('{"blocks": []}', 1, 1);
                    }
                };
            }
        });
    }

    private function spent(float $usd): void
    {
        DB::table('ai_usage')->insert([
            'user_id' => (int) $this->owner->id,
            'module' => 'tasks',
            'surface' => 'steps',
            'model' => 'claude-sonnet-5',
            'input_tokens' => 1,
            'output_tokens' => 1,
            'cost_usd' => $usd,
            'created_at' => Carbon::now()->format('Y-m-d H:i:s'),
        ]);
    }

    public function test_no_cap_row_means_the_environment_default_not_unlimited(): void
    {
        Settings::set('ai_tasks_enabled', '1');
        Settings::clearCache();
        config(['services.anthropic.monthly_cap_usd' => 50]);
        $this->spent(99.0);

        $ai = app(HostAi::class);
        $this->assertSame('cap_reached', $ai->complete('s', 'u', 10, 'steps', (int) $this->owner->id)['error']);
        $this->assertSame('', $this->asked);

        // A stored value still wins over the default.
        Settings::set('ai_monthly_cap_usd', '200');
        Settings::clearCache();
        $this->assertNull($ai->complete('s', 'u', 10, 'steps', (int) $this->owner->id)['error']);
    }

    public function test_the_cap_counts_the_active_workspace_spend_only(): void
    {
        Settings::set('ai_tasks_enabled', '1');
        config(['services.anthropic.monthly_cap_usd' => 50]);

        // The owner's busy team workspace has spent past the cap...
        $team = (new TenantProvisioner())->workspace('Team', ownerId: (int) $this->owner->id);
        TenantContext::apply([self::TENANT, $team], $team);
        $this->spent(99.0);

        // ...and RLS still lets a sum from the fixture's workspace see it.
        TenantContext::apply([self::TENANT, $team], self::TENANT);
        Settings::clearCache();
        $this->assertSame(99.0, (float) DB::table('ai_usage')->sum('cost_usd'));

        $this->assertNull(app(HostAi::class)->complete('s', 'u', 10, 'steps', (int) $this->owner->id)['error']);
        TenantContext::apply([self::TENANT], self::TENANT);
    }

    public function test_an_empty_or_non_numeric_cap_row_falls_back_to_the_default(): void
    {
        config(['services.anthropic.monthly_cap_usd' => 50]);

        foreach (['', 'abc'] as $stored) {
            Settings::set('ai_monthly_cap_usd', $stored);
            Settings::clearCache();
            $this->assertSame(50.0, AiSettings::monthlyCapUsd(), "Stored '{$stored}' must not read as no cap.");
        }

        Settings::set('ai_monthly_cap_usd', '0');
        Settings::clearCache();
        $this->assertSame(0.0, AiSettings::monthlyCapUsd(), 'An explicit 0 still means no cap.');
    }

    public function test_plan_day_leaves_out_tasks_from_a_workspace_with_the_ai_off(): void
    {
        $access = app(TaskAccessService::class);
        $spaces = new TaskSpaceService($access, new TaskNotifier($access));
        $tasks = new TaskService($access, new TaskEventRecorder(), new TaskNotifier($access));
        $due = Carbon::now()->subDays(2)->format('Y-m-d');

        // Alpha (the fixture's workspace): AI off, one of the owner's tasks.
        Settings::set('ai_tasks_enabled', '0');
        $access->flush();
        $alpha = $spaces->create(['name' => 'Alpha ops'], (int) $this->owner->id);
        $tasks->create((int) $alpha->id, ['title' => 'Alpha-secret', 'due_date' => $due, 'assigned_to' => (int) $this->owner->id], (int) $this->owner->id);

        // Beta, the owner's own: AI on, one task.
        $beta = (new TenantProvisioner())->workspace('Beta', ownerId: (int) $this->owner->id);
        TenantContext::apply([self::TENANT, $beta], $beta);
        Settings::set('ai_tasks_enabled', '1');
        $access->flush();
        $betaSpace = $spaces->create(['name' => 'Beta ops'], (int) $this->owner->id);
        $tasks->create((int) $betaSpace->id, ['title' => 'Beta-fine', 'due_date' => $due, 'assigned_to' => (int) $this->owner->id], (int) $this->owner->id);
        TenantContext::apply([self::TENANT], self::TENANT);
        Settings::clearCache();

        AdminAuthService::clearCache();
        $this->actingAs($this->owner)
            ->withSession(['active_tenant_id' => $beta])
            ->postJson('/plan/suggest?day=' . Carbon::now()->addDay()->format('Y-m-d'));
        TenantContext::apply([self::TENANT], self::TENANT);

        $this->assertStringContainsString('Beta-fine', $this->asked);
        $this->assertStringNotContainsString('Alpha-secret', $this->asked);
    }
}
