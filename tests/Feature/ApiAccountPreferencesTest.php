<?php

namespace Tests\Feature;

use App\Models\User;
use App\Services\Api\DeviceTokens;
use App\Services\HabitPreferences;
use App\Services\Mail\TaskMailTokenService;
use App\Services\Mail\TasksMailboxSettings;
use App\Services\TaskComposeDefaults;
use App\Services\TaskHistoryFilter;
use App\Services\TaskNotificationPreferences;
use App\Services\TaskPreferences;
use App\Support\SystemSettings;
use Illuminate\Support\Facades\DB;
use Illuminate\Testing\TestResponse;
use Tests\Concerns\BuildsTaskSchema;
use Tests\Concerns\CallsTheApi;
use Tests\TestCase;

/**
 * A2 of dev-docs/2026-09-24-desktop-settings-and-language.md: `/api/v1`
 * mirrors of the Notifications, New tasks, Habits and Mail-to-task account
 * tabs — each the EXISTING WEB CONTROLLER METHOD, registered again under
 * `auth:sanctum` + `SetApiActionLocale`, `ability:READ` on the GET and
 * `idempotent` + `ability:WRITE` on the POST.
 *
 * Run with:
 *   PIJU_TEST_SUFFIX=a2 php vendor/bin/phpunit tests/Feature/ApiAccountPreferencesTest.php
 */
final class ApiAccountPreferencesTest extends TestCase
{
    use BuildsTaskSchema, CallsTheApi;

    private User $owner;

    protected function setUp(): void
    {
        parent::setUp();
        $this->buildSchema();

        $this->owner = $this->admin('owner');
    }

    private function readOnlyHeaders(): array
    {
        return ['Authorization' => 'Bearer ' . $this->owner->createToken('read-only', [DeviceTokens::READ])->plainTextToken];
    }

    private function writeHeaders(): array
    {
        return ['Authorization' => 'Bearer ' . $this->owner->createToken('write', [DeviceTokens::READ, DeviceTokens::WRITE])->plainTextToken];
    }

    /**
     * ⚠️ THE `sessions` CHECK NEEDS THE DATABASE DRIVER — the array driver
     * would hide a write, the same note `MobileParityApiTest::
     * test_stats_and_goals_answer_json()` makes for Goals.
     */
    private function useDatabaseSessions(): void
    {
        config(['session.driver' => 'database']);
        $this->app['session']->forgetDrivers();
    }

    public function test_board_card_details_use_the_web_preference(): void
    {
        $headers = $this->writeHeaders();
        $this->getJson('/api/v1/preferences/board-details', $headers)
            ->assertOk()->assertJsonPath('details.0', 'due');
        $this->postJson('/api/v1/preferences/board-details', ['details' => ['due', 'priority']], $headers)
            ->assertOk();
        $this->assertSame('due,priority', DB::table('board_preferences')->where('user_id', $this->owner->id)->value('details'));
        $this->app['auth']->forgetGuards();
        $this->flushApiRoute('api.v1.preferences.board-details.show');
        $this->getJson('/api/v1/preferences/board-details', $headers)
            ->assertOk()->assertExactJson(['details' => ['due', 'priority'], 'everyone' => null]);
    }

    // --------------------------------------------------------- notifications

    public function test_notifications_read_on_read_write_on_write(): void
    {
        $this->getJson('/api/v1/account/notifications', $this->readOnlyHeaders())
            ->assertOk()
            ->assertJsonStructure(['matrix', 'events', 'channels']);

        $this->app['auth']->forgetGuards();
        $this->postJson('/api/v1/account/notifications', [], $this->readOnlyHeaders())
            ->assertForbidden();
    }

    public function test_notifications_write_answers_json_writes_no_session_and_persists(): void
    {
        $this->useDatabaseSessions();
        $before = DB::table('sessions')->count();

        $headers = $this->writeHeaders();

        $response = $this->postJson('/api/v1/account/notifications', [
            'notify' => ['assigned' => ['email' => '1']],
        ], $headers);

        $response->assertOk()->assertJson(['ok' => true, 'status' => 'success']);
        $this->assertSame($before, DB::table('sessions')->count());
        $this->assertFalse(session()->has('flash'));

        $this->app['auth']->forgetGuards();
        $matrix = app(TaskNotificationPreferences::class)->for((int) $this->owner->id);
        $this->assertTrue($matrix['assigned']['email']);

        // Matches what the web form posting the same body stores.
        $this->app['auth']->forgetGuards();
        $webAdmin = $this->admin('web');
        $this->actingAs($webAdmin)->post('/account/notifications', [
            'notify' => ['assigned' => ['email' => '1']],
        ]);
        $webMatrix = app(TaskNotificationPreferences::class)->for((int) $webAdmin->id);
        $this->assertSame($webMatrix['assigned']['email'], $matrix['assigned']['email']);
    }

    public function test_notifications_unauthenticated_is_refused(): void
    {
        $this->getJson('/api/v1/account/notifications')->assertUnauthorized();
        $this->postJson('/api/v1/account/notifications', [])->assertUnauthorized();
    }

    // -------------------------------------------------------------- habits

    public function test_habits_read_on_read_write_on_write(): void
    {
        $this->getJson('/api/v1/account/habits', $this->readOnlyHeaders())
            ->assertOk()
            ->assertJsonStructure(['values' => ['enabled', 'reward_currency', 'reminders_respect_quiet_hours']]);

        $this->app['auth']->forgetGuards();
        $this->postJson('/api/v1/account/habits', [
            'reward_currency' => 'USD',
        ], $this->readOnlyHeaders())->assertForbidden();
    }

    public function test_habits_write_answers_json_writes_no_session_and_persists(): void
    {
        $this->useDatabaseSessions();
        $before = DB::table('sessions')->count();

        $headers = $this->writeHeaders();

        $this->postJson('/api/v1/account/habits', [
            'enabled' => '1',
            'reward_currency' => 'USD',
            'reminders_respect_quiet_hours' => '0',
        ], $headers)->assertOk()->assertJson(['ok' => true, 'status' => 'success']);

        $this->assertSame($before, DB::table('sessions')->count());
        $this->assertFalse(session()->has('flash'));

        $this->app['auth']->forgetGuards();
        $stored = app(HabitPreferences::class)->forUser((int) $this->owner->id);
        $this->assertSame('USD', $stored['reward_currency']);
        $this->assertTrue($stored['enabled']);
        $this->assertFalse($stored['reminders_respect_quiet_hours']);

        $this->app['auth']->forgetGuards();
        $this->getJson('/api/v1/account/habits', $headers)
            ->assertOk()
            ->assertJsonPath('values.reward_currency', 'USD');
    }

    public function test_habits_unauthenticated_is_refused(): void
    {
        $this->getJson('/api/v1/account/habits')->assertUnauthorized();
        $this->postJson('/api/v1/account/habits', ['reward_currency' => 'USD'])->assertUnauthorized();
    }

    // ----------------------------------------------------------- new tasks

    public function test_new_tasks_read_on_read_write_on_write(): void
    {
        $this->getJson('/api/v1/account/new-tasks', $this->readOnlyHeaders())
            ->assertOk()
            ->assertJsonStructure(['values' => ['default_due', 'default_priority', 'default_duration']]);

        $this->app['auth']->forgetGuards();
        $this->postJson('/api/v1/account/new-tasks', [
            'default_due' => TaskComposeDefaults::DUE_TODAY,
        ], $this->readOnlyHeaders())->assertForbidden();
    }

    public function test_new_tasks_write_answers_json_writes_no_session_and_persists(): void
    {
        $this->useDatabaseSessions();
        $before = DB::table('sessions')->count();

        $headers = $this->writeHeaders();

        $this->postJson('/api/v1/account/new-tasks', [
            'default_due' => TaskComposeDefaults::DUE_TODAY,
            'default_priority' => TaskComposeDefaults::PRIORITIES[0],
        ], $headers)->assertOk()->assertJson(['ok' => true, 'status' => 'success']);

        $this->assertSame($before, DB::table('sessions')->count());
        $this->assertFalse(session()->has('flash'));

        $this->app['auth']->forgetGuards();
        $facts = app(TaskComposeDefaults::class)->forAdmin((int) $this->owner->id);
        $this->assertSame(TaskComposeDefaults::DUE_TODAY, $facts['due']);
        $this->assertSame(TaskComposeDefaults::PRIORITIES[0], $facts['priority']);

        // The reset route is mirrored too — same route as the web's.
        $this->app['auth']->forgetGuards();
        $this->postJson('/api/v1/account/new-tasks/reset', [], $headers)
            ->assertOk()->assertJson(['ok' => true, 'status' => 'success']);
        $this->app['auth']->forgetGuards();
        $forgotten = app(TaskComposeDefaults::class)->forAdmin((int) $this->owner->id);
        $this->assertFalse($forgotten['chosen']);
    }

    public function test_new_tasks_unauthenticated_is_refused(): void
    {
        $this->getJson('/api/v1/account/new-tasks')->assertUnauthorized();
        $this->postJson('/api/v1/account/new-tasks', [])->assertUnauthorized();
        $this->postJson('/api/v1/account/new-tasks/reset', [])->assertUnauthorized();
    }

    // --------------------------------------------------------- task history

    public function test_task_history_filter_is_written_on_write_and_defaults_to_all(): void
    {
        $filter = app(TaskHistoryFilter::class);
        $this->assertSame('all', $filter->for((int) $this->owner->id));

        $this->postJson('/api/v1/account/task-history', ['filter' => 'comments'], $this->readOnlyHeaders())
            ->assertForbidden();

        $this->app['auth']->forgetGuards();
        $write = $this->writeHeaders();
        $this->postJson('/api/v1/account/task-history', ['filter' => 'nonsense'], $write)->assertUnprocessable();
        $this->app['auth']->forgetGuards();
        $this->postJson('/api/v1/account/task-history', [], $write)->assertUnprocessable();

        $this->app['auth']->forgetGuards();
        $this->postJson('/api/v1/account/task-history', ['filter' => 'comments'], $write)
            ->assertOk()->assertJson(['success' => true]);
        $this->assertSame('comments', $filter->for((int) $this->owner->id));

        $this->app['auth']->forgetGuards();
        $this->postJson('/api/v1/account/task-history', ['filter' => 'all'], $write)->assertOk();
        $this->assertSame('all', $filter->for((int) $this->owner->id));
    }

    public function test_task_history_says_so_when_the_write_fails(): void
    {
        $this->partialMock(TaskPreferences::class, fn ($mock) => $mock->shouldReceive('put')->andReturn(false));

        $this->postJson('/api/v1/account/task-history', ['filter' => 'comments'], $this->writeHeaders())
            ->assertStatus(500)->assertJson(['success' => false]);
    }

    public function test_task_history_unauthenticated_is_refused(): void
    {
        $this->postJson('/api/v1/account/task-history', ['filter' => 'all'])->assertUnauthorized();
    }

    // ---------------------------------------------------------- mail to task

    private function configureMailbox(): void
    {
        SystemSettings::set(TasksMailboxSettings::KEY_ADDRESS, 'tasks@example.test');
        SystemSettings::set(TasksMailboxSettings::KEY_IMAP_HOST, 'imap.example.test');
        SystemSettings::set(TasksMailboxSettings::KEY_IMAP_USERNAME, 'tasks');
        (new TasksMailboxSettings())->save(['imap_password' => 'hunter2']);
        SystemSettings::clearCache();
    }

    public function test_mail_read_carries_no_address_token_or_key(): void
    {
        $this->configureMailbox();

        $response = $this->getJson('/api/v1/account/email', $this->readOnlyHeaders())->assertOk();

        $response->assertJsonMissingPath('mailAddress');
        $response->assertJsonStructure(['mailConfigured', 'mailEnabled']);

        $body = $response->getContent();
        $this->assertStringNotContainsString('tasks@example.test', $body);
        $this->assertStringNotContainsString('@example.test', $body);

        // And the web page, for the same reader, still shows the real one —
        // this mirror withholds the address, it does not stop minting it.
        $this->app['auth']->forgetGuards();
        $token = app(TaskMailTokenService::class)->issue((int) $this->owner->id);
        $address = (new TasksMailboxSettings())->addressFor($token['token']);
        $this->assertStringNotContainsString($address, $body);
    }

    public function test_mail_enabled_toggle_is_read_on_read_write_on_write(): void
    {
        $this->configureMailbox();

        $this->getJson('/api/v1/account/email', $this->readOnlyHeaders())->assertOk();

        $this->app['auth']->forgetGuards();
        $this->postJson('/api/v1/account/email/enabled', ['enabled' => '0'], $this->readOnlyHeaders())
            ->assertForbidden();
    }

    public function test_mail_enabled_toggle_answers_json_writes_no_session_and_persists(): void
    {
        $this->configureMailbox();
        $this->useDatabaseSessions();

        $headers = $this->writeHeaders();
        // Mint the reader's token first, the way opening the tab would.
        $this->getJson('/api/v1/account/email', $headers)->assertOk();

        $before = DB::table('sessions')->count();

        $this->postJson('/api/v1/account/email/enabled', ['enabled' => '0'], $headers)
            ->assertOk()->assertJson(['ok' => true, 'status' => 'success']);

        $this->assertSame($before, DB::table('sessions')->count());
        $this->assertFalse(session()->has('flash'));

        $this->app['auth']->forgetGuards();
        $this->getJson('/api/v1/account/email', $headers)
            ->assertOk()->assertJsonPath('mailEnabled', false);

        // Regenerate is deliberately not mirrored: the address stays browser-only.
        $this->app['auth']->forgetGuards();
        $this->postJson('/api/v1/account/email/regenerate', [], $headers)->assertNotFound();
    }

    public function test_mail_unauthenticated_is_refused(): void
    {
        $this->getJson('/api/v1/account/email')->assertUnauthorized();
        $this->postJson('/api/v1/account/email/enabled', ['enabled' => '0'])->assertUnauthorized();
    }
}
