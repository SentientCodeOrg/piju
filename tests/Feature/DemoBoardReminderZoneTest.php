<?php

namespace Tests\Feature;

use App\Contracts\HostClock;
use App\Services\TaskAccessService;
use App\Services\TaskDemoSpaceService;
use App\Services\TenantProvisioner;
use App\Support\Tenancy\TenantContext;
use Carbon\CarbonImmutable;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Tests\TestCase;

/**
 * The demo board's schedule card is armed in the admin's zone, like everything
 * else.
 *
 * ⚠️ THE SEEDER WAS THE LAST WRITER OF A ZONELESS `remind_at`. It kept its own
 * copy of the arithmetic, and so its own copy of the zone defect. Since R3 it
 * gives the admin a `task_reminders` row through `TaskReminders::replace()`,
 * which times it in the owner's zone — this file proves that zone is Rome.
 *
 * ⚠️ AND NOTHING ELSE IN THE SUITE CAN SEE THIS. `DemoSpaceTest` asserts the
 * card carries a reminder at all — a `task_reminders` row — which
 * is true of a moment in any zone; and with `PIJU_TIMEZONE=UTC` pinned and no
 * fixture filling `users.timezone`, every zone is the same zone. So this file
 * exists to give the admin a real one.
 *
 * Run with:
 *   PIJU_TEST_SUFFIX=rem2 php vendor/bin/phpunit tests/Feature/DemoBoardReminderZoneTest.php
 */
class DemoBoardReminderZoneTest extends TestCase
{
    private const ROMAN = 41;

    /**
     * The card's reminder is half an hour before a 10:00 task a week out, and
     * ten o'clock means ten o'clock in Rome.
     *
     * @return void
     */
    public function test_the_schedule_card_is_armed_in_the_admins_zone(): void
    {
        // A fixed today, so the card's day is a digit rather than a second copy
        // of `Carbon::today()->addDays(7)` written out in the assertion.
        Carbon::setTestNow('2026-09-04 12:00:00');

        $space = app(TaskDemoSpaceService::class)->ensureFor($this->aRomanAdmin());

        $this->assertNotNull($space, 'the demo board was not seeded, so this proves nothing');

        // The owner's own `task_reminders` row since R3.
        $armed = DB::table('task_reminders')
            ->join('tasks', 'tasks.id', '=', 'task_reminders.task_id')
            ->where('tasks.space_id', (int) $space->id)
            ->whereNotNull('task_reminders.remind_at')
            ->first(['task_reminders.remind_at']);

        $this->assertNotNull($armed, 'no demo task is armed, so this proves nothing');

        // The card is due 2026-09-11 at 10:00 with a 30-minute reminder. Half
        // past nine in Rome, in September, is 07:30 UTC — not 09:30, which is
        // what a wall clock written with no zone behind it lands on.
        $this->assertSame(
            '2026-09-11 07:30:00',
            CarbonImmutable::parse((string) $armed->remind_at, 'UTC')->utc()->format('Y-m-d H:i:s'),
            'the demo card was armed in the process zone rather than the admin\'s'
        );
    }

    /**
     * An admin in Rome, in a workspace of their own, able to edit — which is
     * what the seeder asks before it writes anything.
     *
     * @return int
     */
    private function aRomanAdmin(): int
    {
        DB::connection('pgsql_provisioning')->table('users')->insert([[
            'id' => self::ROMAN, 'name' => 'Rosa', 'email' => 'rosa@example.test',
            'password' => 'x', 'timezone' => 'Europe/Rome', 'is_active' => true,
        ]]);

        $tenant = (new TenantProvisioner())->workspace('Roman Org', ownerId: self::ROMAN);

        TenantContext::apply([$tenant], $tenant, self::ROMAN);

        // ⚠️ BOTH MEMOS, AND THEY MEMOISE DIFFERENT THINGS. The access service
        // holds the roster it read before this workspace existed; the clock
        // holds a reader's zone, and answers UTC for ever if it was asked before
        // the column was filled.
        app(TaskAccessService::class)->flush();
        $this->app->forgetInstance(HostClock::class);

        return self::ROMAN;
    }

    /**
     * @return void
     */
    protected function tearDown(): void
    {
        Carbon::setTestNow();

        parent::tearDown();
    }
}
