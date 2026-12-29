<?php

namespace Tests\Feature\Demo;

use App\Models\User;
use App\Services\Demo\DemoContent;
use App\Services\TaskPurgeService;
use App\Services\TenantProvisioner;
use App\Support\Locales;
use App\Support\SystemSettings;
use App\Support\Tenancy\TenantContext;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Storage;
use PHPUnit\Framework\Attributes\DataProvider;
use RuntimeException;
use Tests\TestCase;

/**
 * `piju:demo-reset`: the shared demo is wiped and reseeded, and nothing else is ever touched.
 *
 * ⚠️ EVERY COUNT IS READ OVER `pgsql_reporting`. The application connection
 * answers for whatever context the command left behind — none — so a count
 * through it reads zero both when the seed worked and when it wrote nothing.
 *
 * dev-docs/2026-10-08-onboarding-guide-and-demo-account.md §D5, §D7, P2
 *
 * @package Tests\Feature\Demo
 */
final class DemoResetTest extends TestCase
{
    private const EMAIL = 'demo@piju.test';

    protected function setUp(): void
    {
        parent::setUp();

        config(['piju.demo' => ['email' => self::EMAIL, 'password' => 'piju-demo']]);
        Storage::fake('local');
        SystemSettings::clearCache();
    }

    private function reporting(): \Illuminate\Database\ConnectionInterface
    {
        return DB::connection('pgsql_reporting');
    }

    private function demoId(): int
    {
        return (int) $this->reporting()->table('users')->where('email', self::EMAIL)->value('id');
    }

    /** @return array<int, int> */
    private function demoTenants(): array
    {
        return $this->reporting()->table('tenant_users')->where('user_id', $this->demoId())
            ->orderBy('tenant_id')->pluck('tenant_id')->map('intval')->all();
    }

    /** What a visitor finds, by kind — tenant ids left out so two runs compare equal. */
    private function snapshot(): array
    {
        $db = $this->reporting();
        $demo = $this->demoId();
        $tenants = $this->demoTenants();
        $spaces = fn (string $name): array => $db->table('spaces')->whereIn('tenant_id', $tenants)->where('name', $name)->pluck('id')->all();
        $tasksIn = fn (string $name): int => $db->table('tasks')->whereIn('space_id', $spaces($name))->count();

        return [
            'workspaces' => $db->table('tenants')->whereIn('id', $tenants)->orderBy('name')->pluck('name')->all(),
            'members' => $db->table('tenant_users')->whereIn('tenant_id', $tenants)->count(),
            'board' => $tasksIn('Website relaunch'),
            'subtasks' => $db->table('tasks')->whereIn('space_id', $spaces('Website relaunch'))->whereNotNull('parent_task_id')->count(),
            'calendar' => $tasksIn('Marketing calendar'),
            'milestones' => $db->table('tasks')->whereIn('space_id', $spaces('Marketing calendar'))->where('type', 'milestone')->count(),
            'personal' => $db->table('tasks')->whereIn('space_id', $db->table('spaces')->where('personal_user_id', $demo)->pluck('id'))->count(),
            'tutorial' => $db->table('spaces')->where('demo_user_id', $demo)->count(),
            'dependencies' => $db->table('dependencies')->whereIn('tenant_id', $tenants)->count(),
            'comments' => $db->table('comments')->whereIn('tenant_id', $tenants)->count(),
            'mentions' => $db->table('comments')->whereIn('tenant_id', $tenants)->where('body', 'like', "%<@{$demo}>%")->count(),
            'notes' => $db->table('notes')->whereIn('tenant_id', $tenants)->count(),
            'labels' => $db->table('label_task')->whereIn('tenant_id', $tenants)->count(),
            'habits' => $db->table('habits')->where('user_id', $demo)->count(),
            'checkins' => $db->table('habit_checkins')->where('user_id', $demo)->count(),
            'blocks' => $db->table('time_blocks')->where('user_id', $demo)->count(),
            'linked_blocks' => $db->table('time_blocks')->where('user_id', $demo)->whereNotNull('task_id')->count(),
            'alerts' => $db->table('alerts')->where('user_id', $demo)->count(),
        ];
    }

    public function test_off_returns_zero_and_touches_nothing(): void
    {
        config(['piju.demo' => ['email' => null, 'password' => null]]);

        $this->artisan('piju:demo-reset')->expectsOutput('Demo account is off.')->assertExitCode(0);

        $this->assertSame(0, $this->reporting()->table('users')->where('email', 'like', 'demo%')->count());
    }

    /** @return array<string, array{0: array{email: string|null, password: string|null}}> */
    public static function offConfigs(): array
    {
        return [
            'both unset' => [['email' => null, 'password' => null]],
            'email set, password empty' => [['email' => self::EMAIL, 'password' => '']],
        ];
    }

    #[DataProvider('offConfigs')]
    public function test_off_locks_the_demo_a_previous_run_seeded_and_signs_everybody_out(array $off): void
    {
        $this->artisan('piju:demo-reset')->assertExitCode(0);
        $demo = User::query()->findOrFail($this->demoId());
        $oldToken = $demo->remember_token;
        DB::table('sessions')->insert(['id' => 'visitor', 'user_id' => $demo->id, 'payload' => '', 'last_activity' => time()]);
        $demo->createToken('planted');

        config(['piju.demo' => $off]);
        SystemSettings::clearCache();

        $this->artisan('piju:demo-reset')->expectsOutput("Demo account is off; #{$demo->id} is locked.")->assertExitCode(0);

        $after = $this->reporting()->table('users')->where('id', $demo->id)->first();
        $this->assertFalse((bool) $after->is_active);
        $this->assertNotSame($oldToken, $after->remember_token);
        $this->assertSame(0, $this->reporting()->table('sessions')->where('user_id', $demo->id)->count());
        $this->assertSame(0, $this->reporting()->table('personal_access_tokens')->where('tokenable_id', $demo->id)->count());
    }

    public function test_a_session_written_after_the_lock_does_not_fail_the_proof(): void
    {
        // A sign-in in flight at step 2 writes its row once the lock has run.
        $deps = array_map(app(...), [\App\Services\ViewPreference::class, \App\Services\ColumnPreference::class, \App\Services\ViewState::class, \App\Services\TaskSavedViewService::class]);
        $this->app->instance(TaskPurgeService::class, new class (...$deps) extends TaskPurgeService {
            public function purgeUser(int $userId): array
            {
                $done = parent::purgeUser($userId);
                DB::table('sessions')->insert(['id' => "late-{$userId}", 'user_id' => $userId, 'payload' => '', 'last_activity' => time()]);

                return $done;
            }
        });

        $this->artisan('piju:demo-reset')->assertExitCode(0);

        $this->assertTrue((bool) $this->reporting()->table('users')->where('id', $this->demoId())->value('is_active'));
    }

    public function test_a_run_while_another_holds_the_lock_does_nothing(): void
    {
        $lock = Cache::lock('framework' . DIRECTORY_SEPARATOR . 'command-piju:demo-reset', 60);
        $this->assertTrue($lock->get());

        $this->artisan('piju:demo-reset')->expectsOutputToContain('already running')->assertExitCode(0);

        $this->assertSame(0, $this->reporting()->table('users')->where('email', 'like', 'demo%')->count());
        $lock->release();
    }

    public function test_the_first_run_creates_the_family_two_workspaces_and_the_content(): void
    {
        $this->artisan('piju:demo-reset')->assertExitCode(0);

        $users = $this->reporting()->table('users')->where('email', 'like', 'demo%')->orderBy('id')->get();
        $this->assertSame([self::EMAIL, 'demo+giulia@piju.test', 'demo+sam@piju.test'], $users->pluck('email')->all());
        $this->assertSame(['Demo', 'Giulia Bianchi', 'Sam Carter'], $users->pluck('name')->all());

        $demo = User::query()->findOrFail($this->demoId());
        $this->assertTrue((bool) $demo->is_active);
        $this->assertNotNull($demo->email_verified_at);
        $this->assertSame('Europe/Rome', $demo->timezone);
        $this->assertTrue(Hash::check('piju-demo', $demo->password_hash));

        $this->assertSame([
            'workspaces' => ['Demo', 'Northwind Studio'],
            'members' => 4,
            'board' => 22,
            'subtasks' => 6,
            'calendar' => 8,
            'milestones' => 1,
            'personal' => 5,
            'tutorial' => 1,
            'dependencies' => 4 + 2, // and the tutorial board's own pair
            'comments' => 5,
            'mentions' => 1,
            'notes' => 4,
            'labels' => 8 + 8, // and the tutorial board's
            'habits' => 3,
            'checkins' => 3 * 14 - 7,
            'blocks' => 5,
            'linked_blocks' => 2,
            'alerts' => 3,
        ], $this->snapshot());

        // Two personal tasks due on the demo's own today.
        $today = now('Europe/Rome')->toDateString();
        $personal = $this->reporting()->table('spaces')->where('personal_user_id', $demo->id)->value('id');
        $this->assertSame(2, $this->reporting()->table('tasks')->where('space_id', $personal)->where('due_date', $today)->count());
    }

    public function test_a_second_run_rebuilds_the_same_demo_and_leaves_nothing_of_the_first(): void
    {
        $this->artisan('piju:demo-reset')->assertExitCode(0);
        $first = $this->snapshot();
        $oldTenants = $this->demoTenants();
        $demo = User::query()->findOrFail($this->demoId());
        $oldToken = $demo->remember_token;

        $task = (int) $this->reporting()->table('tasks')->whereIn('tenant_id', $oldTenants)->value('id');
        Storage::disk('local')->put("tasks/{$task}/brief.pdf", 'bytes');

        DB::table('sessions')->insert(['id' => 'demo-session', 'user_id' => $demo->id, 'payload' => '', 'last_activity' => time()]);
        DB::table('passkeys')->insert(['user_id' => $demo->id, 'credential_id' => 'c', 'source' => '{}', 'name' => 'Key', 'created_at' => now()]);
        $demo->createToken('planted');

        $this->artisan('piju:demo-reset')->assertExitCode(0);

        $this->assertSame($first, $this->snapshot());
        $this->assertSame([], array_intersect($oldTenants, $this->demoTenants()));
        $this->assertSame(0, $this->reporting()->table('tenants')->whereIn('id', $oldTenants)->count());
        $this->assertSame(0, $this->reporting()->table('tasks')->whereIn('tenant_id', $oldTenants)->count());
        $this->assertFalse(Storage::disk('local')->exists("tasks/{$task}/brief.pdf"));

        $this->assertSame(0, $this->reporting()->table('sessions')->where('user_id', $demo->id)->count());
        $this->assertSame(0, $this->reporting()->table('passkeys')->where('user_id', $demo->id)->count());
        $this->assertSame(0, $this->reporting()->table('personal_access_tokens')->where('tokenable_id', $demo->id)->count());

        $after = User::query()->findOrFail($demo->id);
        $this->assertNotSame($oldToken, $after->remember_token);
        $this->assertNotNull($after->email_verified_at);
        $this->assertTrue((bool) $after->is_active);
    }

    public function test_no_workspace_language_is_left_so_each_visitor_reads_their_own(): void
    {
        $this->artisan('piju:demo-reset')->assertExitCode(0);

        $this->assertSame(0, $this->reporting()->table('settings')
            ->whereIn('tenant_id', $this->demoTenants())->where('setting_key', Locales::SETTING)->count());

        $demo = User::query()->findOrFail($this->demoId());

        foreach (['it' => 'it', 'es' => 'es'] as $header => $locale) {
            $this->actingAs($demo)->get('/', ['Accept-Language' => $header])->assertOk();
            $this->assertSame($locale, app()->getLocale());
        }
    }

    public function test_a_failing_seed_exits_one_with_the_demo_locked_and_the_next_run_completes(): void
    {
        $this->app->instance(DemoContent::class, new class () extends DemoContent {
            public function seed(int $demoId, array $people, int $team, int $personal): array
            {
                throw new RuntimeException('seed blew up');
            }
        });

        $this->artisan('piju:demo-reset')->assertExitCode(1);
        $this->assertFalse((bool) $this->reporting()->table('users')->where('id', $this->demoId())->value('is_active'));

        $this->app->forgetInstance(DemoContent::class);
        $this->app->forgetInstance(\App\Services\Demo\DemoAccount::class);

        $this->artisan('piju:demo-reset')->assertExitCode(0);
        $this->assertTrue((bool) $this->reporting()->table('users')->where('id', $this->demoId())->value('is_active'));
        $this->assertSame(22, $this->snapshot()['board']);
    }

    public function test_a_real_workspace_holding_a_demo_authored_row_is_untouched(): void
    {
        $this->artisan('piju:demo-reset')->assertExitCode(0);
        $demo = $this->demoId();

        $real = $this->person('ann@example.com', 'Ann');
        $acme = app(TenantProvisioner::class)->workspace('Acme', $real);
        TenantContext::apply([$acme], $acme);
        $space = DB::table('spaces')->insertGetId(['name' => 'Acme work', 'visibility' => 'tenant', 'created_by' => $real, 'created_at' => now()]);
        $task = DB::table('tasks')->insertGetId(['space_id' => $space, 'title' => 'Written by the demo', 'created_by' => $demo, 'created_at' => now()]);
        TenantContext::clear();

        $this->artisan('piju:demo-reset')->assertExitCode(0);

        $this->assertSame($demo, (int) $this->reporting()->table('tasks')->where('id', $task)->value('created_by'));
        $this->assertSame(1, $this->reporting()->table('tenants')->where('id', $acme)->count());
        $this->assertSame(1, $this->reporting()->table('tenant_users')->where('tenant_id', $acme)->count());
    }

    public function test_a_stranger_in_a_demo_workspace_refuses_the_whole_run(): void
    {
        $this->artisan('piju:demo-reset')->assertExitCode(0);
        $before = $this->snapshot();
        $tenants = $this->demoTenants();

        app(TenantProvisioner::class)->addMember(max($tenants), $this->person('ann@example.com', 'Ann'));

        $this->artisan('piju:demo-reset')->expectsOutputToContain('refusing')->assertExitCode(1);

        $this->assertSame($tenants, $this->demoTenants());
        $this->assertSame(array_replace($before, ['members' => $before['members'] + 1]), $this->snapshot());
        $this->assertTrue((bool) $this->reporting()->table('users')->where('id', $this->demoId())->value('is_active'));
    }

    public function test_a_demo_address_registered_by_somebody_else_is_never_adopted(): void
    {
        $ann = $this->person(self::EMAIL, 'Ann');
        $hers = app(TenantProvisioner::class)->personalTenantFor($ann, 'Ann');

        $this->artisan('piju:demo-reset')->expectsOutputToContain('refusing')->assertExitCode(1);

        $row = $this->reporting()->table('users')->where('id', $ann)->first();
        $this->assertSame('Ann', $row->name);
        $this->assertTrue((bool) $row->is_active);
        $this->assertSame(1, $this->reporting()->table('tenants')->where('id', $hers)->count());
        $this->assertSame(1, $this->reporting()->table('users')->where('email', 'like', 'demo%')->count());
    }

    public function test_it_is_scheduled_every_thirty_minutes(): void
    {
        Artisan::call('schedule:list');

        $line = collect(explode("\n", Artisan::output()))->first(fn (string $l): bool => str_contains($l, 'piju:demo-reset'));
        $this->assertNotNull($line);
        $this->assertStringContainsString('*/30 * * * *', preg_replace('/\s+/', ' ', $line));
    }

    private function person(string $email, string $name): int
    {
        return (int) DB::connection('pgsql_provisioning')->table('users')->insertGetId([
            'name' => $name, 'full_name' => $name, 'email' => $email, 'password_hash' => Hash::make('secret'),
            'is_active' => true, 'created_at' => now(), 'updated_at' => now(),
        ]);
    }
}
