<?php

namespace Tests\Tasks;

use App\Contracts\HostClock;
use App\Models\Habit;
use App\Models\User;
use App\Services\HabitPreferences;
use App\Services\HabitService;
use App\Services\QuietHours;
use App\Services\TaskPreferences;
use Carbon\CarbonImmutable;
use DateTimeZone;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\DB;
use Tests\TestCase;

/**
 * habits:send-reminders — claim once, never twice.
 *
 * Run with:
 *   PIJU_TEST_SUFFIX=<you> php vendor/bin/phpunit tests/Tasks/HabitReminderDispatchTest.php
 */
final class HabitReminderDispatchTest extends TestCase
{
    private User $reader;

    private HabitService $habits;

    private CarbonImmutable $now;

    protected function setUp(): void
    {
        parent::setUp();

        $this->now = CarbonImmutable::create(2026, 9, 14, 9, 30, 0, 'Europe/Rome');

        $id = (int) DB::connection('pgsql_provisioning')->table('users')->insertGetId([
            'name' => 'Habit Reminder Reader',
            'full_name' => 'Habit Reminder Reader',
            'email' => 'habit-reminders@piju.test',
            'password' => bcrypt('password'),
            'timezone' => 'Europe/Rome',
            'created_at' => now(),
            'updated_at' => now(),
        ]);
        $this->reader = User::query()->findOrFail($id);

        $at = $this->now;
        $this->app->bind(HostClock::class, fn (): HostClock => new class ($at) implements HostClock {
            public function __construct(private CarbonImmutable $at) {}

            public function timezoneFor(int $userId): DateTimeZone
            {
                unset($userId);

                return new DateTimeZone('Europe/Rome');
            }

            public function nowFor(int $userId): CarbonImmutable
            {
                unset($userId);

                return $this->at;
            }
        });

        $this->habits = $this->app->make(HabitService::class);
    }

    public function test_sends_once_and_second_run_is_idempotent(): void
    {
        $habit = $this->habits->create((int) $this->reader->id, [
            'title' => 'Stretch',
            'reminders' => ['09:30'],
        ]);

        $this->assertSame(0, Artisan::call('habits:send-reminders'));

        $rows = DB::table('habit_reminder_sends')
            ->where('habit_id', $habit->id)
            ->get();

        $this->assertCount(1, $rows);
        $this->assertSame((int) $this->reader->id, (int) $rows[0]->user_id);
        $this->assertSame('2026-09-14', (string) $rows[0]->day);
        $this->assertSame('09:30', (string) $rows[0]->time);

        $this->assertSame(0, Artisan::call('habits:send-reminders'));

        $this->assertSame(
            1,
            DB::table('habit_reminder_sends')->where('habit_id', $habit->id)->count(),
        );
    }

    public function test_skips_when_habits_tracker_is_disabled(): void
    {
        $this->habits->create((int) $this->reader->id, [
            'title' => 'Stretch',
            'reminders' => ['09:30'],
        ]);

        $this->app->make(HabitPreferences::class)->remember((int) $this->reader->id, [
            'enabled' => false,
        ]);

        $this->assertSame(0, Artisan::call('habits:send-reminders'));

        $this->assertSame(0, DB::table('habit_reminder_sends')->count());
    }

    public function test_skips_archived_habits(): void
    {
        $habit = $this->habits->create((int) $this->reader->id, [
            'title' => 'Stretch',
            'reminders' => ['09:30'],
        ]);
        Habit::query()->where('id', $habit->id)->update(['archived_at' => now()]);

        $this->assertSame(0, Artisan::call('habits:send-reminders'));

        $this->assertSame(0, DB::table('habit_reminder_sends')->count());
    }

    public function test_skips_paused_habits(): void
    {
        $habit = $this->habits->create((int) $this->reader->id, [
            'title' => 'Stretch',
            'reminders' => ['09:30'],
        ]);

        $this->habits->setPause($habit, '2026-09-20');

        $this->assertSame(0, Artisan::call('habits:send-reminders'));

        $this->assertSame(0, DB::table('habit_reminder_sends')->count());
    }

    public function test_holds_during_quiet_hours_when_preference_on(): void
    {
        $habit = $this->habits->create((int) $this->reader->id, [
            'title' => 'Stretch',
            'reminders' => ['09:30'],
        ]);

        $this->app->make(HabitPreferences::class)->remember((int) $this->reader->id, [
            'reminders_respect_quiet_hours' => true,
        ]);

        app(TaskPreferences::class)->put(
            (int) $this->reader->id,
            QuietHours::SETTING_KEY,
            ['from' => '09:00', 'to' => '10:00'],
        );

        $this->assertSame(0, Artisan::call('habits:send-reminders'));

        $this->assertSame(0, DB::table('habit_reminder_sends')->where('habit_id', $habit->id)->count());
    }

    public function test_sends_during_quiet_hours_when_preference_off(): void
    {
        $habit = $this->habits->create((int) $this->reader->id, [
            'title' => 'Stretch',
            'reminders' => ['09:30'],
        ]);

        $this->app->make(HabitPreferences::class)->remember((int) $this->reader->id, [
            'reminders_respect_quiet_hours' => false,
        ]);

        app(TaskPreferences::class)->put(
            (int) $this->reader->id,
            QuietHours::SETTING_KEY,
            ['from' => '09:00', 'to' => '10:00'],
        );

        $this->assertSame(0, Artisan::call('habits:send-reminders'));

        $this->assertSame(
            1,
            DB::table('habit_reminder_sends')->where('habit_id', $habit->id)->count(),
        );
    }

    public function test_delivers_overnight_slot_after_wrapping_quiet_hours(): void
    {
        // Quiet 22:00–08:00; reminder was 23:00 yesterday; now is 08:00 today.
        $morning = CarbonImmutable::create(2026, 9, 15, 8, 0, 0, 'Europe/Rome');
        $this->app->bind(HostClock::class, fn (): HostClock => new class ($morning) implements HostClock {
            public function __construct(private CarbonImmutable $at)
            {
            }

            public function timezoneFor(int $userId): DateTimeZone
            {
                unset($userId);

                return new DateTimeZone('Europe/Rome');
            }

            public function nowFor(int $userId): CarbonImmutable
            {
                unset($userId);

                return $this->at;
            }
        });

        $habit = $this->habits->create((int) $this->reader->id, [
            'title' => 'Wind down',
            'reminders' => ['23:00'],
        ]);

        $this->app->make(HabitPreferences::class)->remember((int) $this->reader->id, [
            'reminders_respect_quiet_hours' => true,
        ]);

        app(TaskPreferences::class)->put(
            (int) $this->reader->id,
            QuietHours::SETTING_KEY,
            ['from' => '22:00', 'to' => '08:00'],
        );

        $this->assertSame(0, Artisan::call('habits:send-reminders'));

        $this->assertSame(1, DB::table('habit_reminder_sends')->where('habit_id', $habit->id)->count());
        $this->assertSame(
            '2026-09-14',
            (string) DB::table('habit_reminder_sends')->where('habit_id', $habit->id)->value('day'),
        );
    }
}
