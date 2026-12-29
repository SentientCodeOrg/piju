<?php

namespace Tests\Feature;

use App\Contracts\PushSender;
use App\Models\User;
use App\Services\AccountDeletion;
use App\Services\Api\PushDevices;
use App\Services\NonprofitWaivers;
use App\Services\System\QueueHealth;
use App\Services\System\ScheduleHealth;
use App\Services\TenantProvisioner;
use App\Support\LogPushSender;
use App\Support\Push\PlatformPushSender;
use App\Support\Tenancy\Reporting;
use App\Support\Tenancy\TenantContext;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Notification;
use Illuminate\Support\Facades\Storage;
use Illuminate\Testing\TestResponse;
use Inertia\Ssr\BundleDetector;
use Inertia\Testing\AssertableInertia;
use Tests\TestCase;

/**
 * System › Overview.
 *
 * ⚠️ THE ONE THING THIS SUITE MUST PROVE THAT NO OTHER SYSTEM TEST HAS TO: A
 * FRESH TEST DATABASE IS NOT A HEALTHY ONE. `schedule_runs` starts empty, and
 * {@see \App\Services\System\ScheduleHealth::rows()} reads every task with no
 * row as overdue the moment its cron would have fired — which for the
 * product's daily and weekly commands is always, on a fixture with no history
 * at all. So "healthy" is not this suite's starting point, it is a state
 * {@see markHealthy()} has to build, and the baseline test below is the one
 * that proves it did.
 *
 * ⚠️ AND `TestCase::seedDefaultTenant()` HANDS EVERY TEST A MEMBERLESS
 * WORKSPACE. "Test Org" (tenant 1) is reseeded before every test in the suite
 * with nobody in it — {@see OrphanedWorkspacesTest}'s own class header states
 * the same trap — so it reads as an orphaned workspace to
 * {@see \App\Services\OrphanedWorkspaces} unless something is done about it.
 * `setUp()` gives it a live member for exactly that reason, before any test
 * below asks the page whether anything is broken.
 */
class SystemOverviewTest extends TestCase
{
    private const ROOT = 8001;
    private const PERSON = 8002;

    protected function setUp(): void
    {
        parent::setUp();

        DB::connection('pgsql_provisioning')->table('users')->insert([
            ['id' => self::ROOT, 'name' => 'Root', 'email' => 'root@overview.test', 'password' => 'x', 'is_superadmin' => true, 'full_name' => 'Root'],
            ['id' => self::PERSON, 'name' => 'Person', 'email' => 'person@overview.test', 'password' => 'x', 'is_superadmin' => false, 'full_name' => 'Person'],
        ]);

        (new TenantProvisioner())->addMember(self::TENANT, self::ROOT);
    }

    /** The section's gate, which is the route group's. */
    public function test_the_page_is_superadmin_only(): void
    {
        $this->actingAs(User::find(self::PERSON))->get('/system')->assertStatus(403);
        $this->actingAs(User::find(self::ROOT))->get('/system')->assertOk();
    }

    /**
     * The page's one prop.
     *
     * ⚠️ THE PAGE IS REACT, SO `assertSee` PROVES NOTHING HERE — the pattern
     * every React system screen's own test file uses; see
     * `tests/Feature/SystemJobsTest.php::props()`.
     *
     * @param TestResponse $response
     * @return array<string, mixed>
     */
    private function props(TestResponse $response): array
    {
        $overview = [];

        $response->assertInertia(function (AssertableInertia $page) use (&$overview): void {
            $page->component('System/Overview');
            $overview = $page->toArray()['props']['overview'];
        });

        return $overview;
    }

    /** @return array<string, mixed> */
    private function visit(): array
    {
        return $this->props(
            $this->actingAs(User::find(self::ROOT))->get('/system')->assertOk()
        );
    }

    /**
     * Mark every task the app's OWN schedule registers as having just
     * finished cleanly.
     *
     * ⚠️ READ FROM `ScheduleHealth::rows()` RATHER THAN HAND-LISTING
     * `routes/console.php`'s NAMES. A list copied here would go stale the day
     * a sixteenth command is added — silently green today, silently wrong the
     * day the schedule changes underneath it.
     */
    private function markScheduleHealthy(): void
    {
        $now = now();

        foreach (app(ScheduleHealth::class)->rows() as $task) {
            DB::table(ScheduleHealth::TABLE)->insert([
                'name' => $task['name'],
                'command' => $task['command'],
                'last_finished_at' => $now,
                'last_ok_at' => $now,
                'last_outcome' => ScheduleHealth::OK,
                'runs' => 1,
                'consecutive_failures' => 0,
                'created_at' => $now,
                'updated_at' => $now,
            ]);
        }
    }

    /**
     * A real transport bound for one platform — "configured", in
     * `PlatformPushSender::configured()`'s own sense (it counts a driver
     * being present, not what the driver actually does). Copied from
     * `SystemJobsTest::test_a_configured_platform_is_drawn_as_sending`.
     */
    private function markPushConfigured(): void
    {
        $this->app->instance(PushSender::class, new PlatformPushSender(
            [PushDevices::APNS => new LogPushSender()],
            new LogPushSender()
        ));
    }

    /**
     * ⚠️ ONLY THE SCHEDULE AND PUSH NEED A HAND. Everything else is already
     * quiet at the suite's own baseline once `setUp()` has given "Test Org" a
     * member: `jobs` and `failed_jobs` are empty (truncated per test), SSR is
     * switched off (`phpunit.xml` pins `INERTIA_SSR_ENABLED=false`), and
     * nobody has applied for a waiver.
     */
    private function markHealthy(): void
    {
        $this->markScheduleHealthy();
        $this->markPushConfigured();
    }

    // -------------------------------------------------------------- the cards

    /**
     * ⚠️ ALL FIVE, IN THIS ORDER, EVERY TIME — the rule the brief states and
     * `SystemOverviewController::show()`'s own header repeats: a health page
     * that hides a row when it is fine is one nobody can trust when the panel
     * is empty.
     */
    public function test_all_five_cards_are_always_present_and_in_order(): void
    {
        $this->markHealthy();

        $overview = $this->visit();

        $this->assertSame([
            __('app.system_overview_scheduler'),
            __('app.system_overview_queue'),
            __('app.system_overview_push'),
            __('app.system_overview_ssr'),
            __('app.system_overview_waiting'),
        ], array_column($overview['cards'], 'label'));

        // ⚠️ THE QUEUE READS "QUIET", NOT "RUNNING" — an empty `jobs` table
        // is not evidence a worker is draining it, only that nothing is
        // waiting, exactly the distinction QueueHealth's own class header
        // states.
        $this->assertSame([
            __('app.system_overview_ok'),
            __('app.system_overview_quiet'),
            __('app.system_overview_ok'),
            __('app.system_overview_ssr_off'),
            __('app.system_overview_none'),
        ], array_column($overview['cards'], 'value'));
    }

    /** The state this page exists to draw, and the rarest one in this file. */
    public function test_a_healthy_installation_emits_zero_alerts(): void
    {
        $this->markHealthy();

        $overview = $this->visit();

        $this->assertSame([], $overview['alerts']);
        $this->assertSame(__('app.system_overview_all_clear'), $overview['allClear']);
    }

    // ------------------------------------------------------------ the alerts

    public function test_late_scheduled_runs_produce_an_alert(): void
    {
        // ⚠️ PINNED CLOCK. `tasks:digest` is due 09:20 and is not late until
        // GRACE_MINUTES after; run between 09:20 and 09:50 UTC, a month-old
        // finish was correctly read as "still within its grace".
        $this->travelTo(now()->setTime(12, 7));

        $this->markHealthy();

        DB::table(ScheduleHealth::TABLE)->where('name', 'tasks:digest')->update([
            'last_finished_at' => now()->subMonth(),
            'last_ok_at' => now()->subMonth(),
        ]);

        $overview = $this->visit();

        // A card must never disappear because something is wrong with it.
        $this->assertCount(5, $overview['cards']);
        $this->assertSame(
            trans_choice('app.system_overview_late', 1, ['count' => 1]),
            $overview['cards'][0]['value']
        );
        $this->assertContains([
            'text' => trans_choice('app.system_overview_alert_late', 1, ['count' => 1]),
            'href' => '/system/jobs',
            'tone' => 'warning',
        ], $overview['alerts']);
    }

    /**
     * ⚠️ THE OLDEST WAITING JOB IS THE WORKER'S HEARTBEAT — the same signal
     * `SystemJobsTest::test_work_sitting_in_the_queue_reads_as_no_worker`
     * exercises directly on `QueueHealth`.
     */
    public function test_a_stale_queue_produces_an_alert(): void
    {
        $this->markHealthy();

        DB::table('jobs')->insert([
            'queue' => 'default', 'payload' => '{}', 'attempts' => 0,
            'reserved_at' => null,
            'available_at' => now()->subHour()->getTimestamp(),
            'created_at' => now()->subHour()->getTimestamp(),
        ]);

        $overview = $this->visit();

        $this->assertSame(__('app.system_overview_stale'), $overview['cards'][1]['value']);
        $this->assertContains([
            'text' => __('app.system_overview_alert_stale', ['minutes' => QueueHealth::STALE_MINUTES]),
            'href' => '/system/jobs',
            'tone' => 'warning',
        ], $overview['alerts']);
    }

    /**
     * ⚠️ THE QUEUE CANNOT BE EMPTY FOR THIS ONE. Card 2's own priority order —
     * stale beats quiet beats a failed count, the same order
     * `SystemJobsController::show()` gives its queue hint — means an empty
     * `jobs` table reads as "Quiet" regardless of how many failed jobs are
     * sitting in `failed_jobs`, so a fresh (not stale) pending job is what
     * lets the failed count actually reach the card.
     */
    public function test_failed_jobs_produce_an_alert(): void
    {
        $this->markHealthy();

        DB::table('jobs')->insert([
            'queue' => 'default', 'payload' => '{}', 'attempts' => 0,
            'reserved_at' => null,
            'available_at' => now()->subSeconds(5)->getTimestamp(),
            'created_at' => now()->subSeconds(5)->getTimestamp(),
        ]);

        DB::table('failed_jobs')->insert([
            'uuid' => 'abc-123',
            'connection' => 'database',
            'queue' => 'default',
            'payload' => json_encode(['displayName' => 'App\\Jobs\\SendTaskReminder', 'job' => 'App\\Jobs\\SendTaskReminder']),
            'exception' => "RuntimeException: boom\n#0 /app/secret.php(12): hunter2\n#1 {main}",
            'failed_at' => now(),
        ]);

        $overview = $this->visit();

        $this->assertSame(
            trans_choice('app.system_overview_failed', 1, ['count' => 1]),
            $overview['cards'][1]['value']
        );
        $this->assertContains([
            'text' => trans_choice('app.system_overview_alert_failed', 1, ['count' => 1]),
            'href' => '/system/jobs',
            'tone' => 'warning',
        ], $overview['alerts']);
    }

    /**
     * ⚠️ THE FAILURE EVERY OTHER PANEL ON THIS PAGE WOULD REPORT AS HEALTH,
     * the same one `/system/jobs` exists for: with no credentials configured
     * every notification is reported SENT and delivered to nobody. This is
     * the suite's own default state, so nothing needs manufacturing beyond
     * leaving push alone.
     */
    public function test_missing_push_credentials_produce_an_alert(): void
    {
        $this->markScheduleHealthy();

        $overview = $this->visit();

        $this->assertSame(__('app.system_overview_off'), $overview['cards'][2]['value']);
        $this->assertContains([
            'text' => __('app.system_overview_alert_push'),
            'href' => '/system/jobs',
            'tone' => 'warning',
        ], $overview['alerts']);
    }

    public function test_ssr_on_and_not_answering_produces_an_alert(): void
    {
        $this->markHealthy();

        // ⚠️ `artisan` STANDS IN FOR A BUILT BUNDLE, the same stand-in
        // `SsrHealthTest` uses: `bootstrap/ssr/ssr.js` is gitignored and this
        // must not depend on whether somebody has run `npm run build:ssr`.
        config(['inertia.ssr.enabled' => true, 'inertia.ssr.bundle' => base_path('artisan')]);
        Http::fake(fn () => Http::response('', 500));

        $overview = $this->visit();

        $this->assertSame(__('app.system_overview_ssr_down'), $overview['cards'][3]['value']);
        $this->assertContains([
            'text' => __('app.system_overview_alert_ssr'),
            'href' => '/system/jobs',
            'tone' => 'warning',
        ], $overview['alerts']);
    }

    /**
     * ⚠️ "NOT ASKED" MUST NEVER READ AS DOWN. This is the state the
     * instance is in between a deploy that adds SSR and the two hand steps
     * that build and start it — {@see \App\Services\System\SsrHealth}'s own
     * class header — and it is worth its own test precisely because
     * `test_ssr_on_and_not_answering_produces_an_alert` above would not catch
     * a regression that folded this state into that one.
     */
    public function test_ssr_not_yet_asked_is_not_reported_as_down(): void
    {
        $this->markHealthy();

        config(['inertia.ssr.enabled' => true]);
        $this->app->bind(BundleDetector::class, fn () => new class extends BundleDetector {
            public function detect()
            {
                return null;
            }
        });
        Http::fake();
        Http::preventStrayRequests();

        $overview = $this->visit();

        $this->assertSame(__('app.system_overview_ssr_unasked'), $overview['cards'][3]['value']);
        $this->assertSame([], $overview['alerts']);
    }

    /** The waiver queue {@see \App\Http\Controllers\SystemNonprofitsController::show()} counts, asked the same way. */
    public function test_pending_waivers_are_counted_and_alerted(): void
    {
        $this->markHealthy();

        Storage::fake(NonprofitWaivers::DISK);
        Notification::fake();

        $tenant = (new TenantProvisioner())->workspace('Charity Co', ownerId: self::ROOT);

        // The application connection needs the new tenant in its membership
        // list before it may write to it — {@see TenantContext::actIn()}
        // refuses a tenant not already among `app.tenant_ids`.
        TenantContext::apply([$tenant], $tenant);

        app(NonprofitWaivers::class)->apply($tenant, self::ROOT, [
            'organisation_name' => 'Charity Co',
            'country' => 'it',
            'registry' => 'RUNTS',
            'registration_number' => 'ABC123',
        ], UploadedFile::fake()->create('proof.pdf', 10, 'application/pdf'));

        $overview = $this->visit();

        $this->assertSame('1', $overview['cards'][4]['value']);
        $this->assertContains([
            'text' => trans_choice('app.system_overview_alert_waivers', 1, ['count' => 1]),
            'href' => '/system/non-profits',
            'tone' => 'info',
        ], $overview['alerts']);
    }

    /**
     * ⚠️ THE PRODUCTION CASE `OrphanedSpacesTest` PINS: a board whose only
     * member was deleted goes on existing, reachable by nobody.
     */
    public function test_orphaned_boards_produce_an_alert(): void
    {
        $this->markHealthy();

        $provisioner = new TenantProvisioner();
        $tenant = $provisioner->workspace('Alpha Ltd', ownerId: self::ROOT);

        DB::connection('pgsql_provisioning')->table('users')->insert(
            ['id' => 8101, 'name' => 'Leaver', 'email' => 'leaver@overview.test', 'password' => 'x', 'is_superadmin' => false, 'full_name' => 'Leaver']
        );
        $provisioner->addMember($tenant, 8101, 'member');

        TenantContext::apply([$tenant], $tenant);

        $space = (int) DB::table('spaces')->insertGetId([
            'name' => 'Orphan Board', 'visibility' => 'private',
            'owner_user_id' => 8101, 'created_by' => 8101,
            'created_at' => now(), 'updated_at' => now(),
        ]);
        DB::table('space_members')->insert([
            'space_id' => $space, 'user_id' => 8101, 'role' => 'owner',
            'created_by' => 8101, 'created_at' => now(),
        ]);

        TenantContext::clear();

        // Leaves the board's only member gone while the workspace itself
        // (owned by ROOT) keeps a live admin — isolating this from the
        // orphaned-WORKSPACE alert below.
        app(AccountDeletion::class)->erase(8101);

        $overview = $this->visit();

        $this->assertContains([
            'text' => trans_choice('app.system_overview_alert_spaces', 1, ['count' => 1]),
            'href' => '/system/spaces',
            'tone' => 'info',
        ], $overview['alerts']);
    }

    /**
     * ⚠️ THE CASE `AccountDeletion` DOES NOT ALREADY COVER, one floor up: a
     * workspace with two people in it, emptied by a roster rather than by an
     * erasure. See `OrphanedWorkspacesTest`'s own class header.
     */
    public function test_orphaned_workspaces_produce_an_alert(): void
    {
        $this->markHealthy();

        $tenant = (new TenantProvisioner())->workspace('Empty Co', ownerId: self::ROOT);

        TenantContext::apply([$tenant], $tenant);
        DB::table('tenant_users')->where('tenant_id', $tenant)->delete();
        TenantContext::clear();

        $overview = $this->visit();

        $this->assertContains([
            'text' => trans_choice('app.system_overview_alert_workspaces', 1, ['count' => 1]),
            'href' => '/system/workspaces',
            'tone' => 'info',
        ], $overview['alerts']);
    }

    // ------------------------------------------------------------- the seed

    /**
     * ⚠️ THE TRAP THE ROUTE'S OWN COMMENT NAMES: a landing page that seeded a
     * demo board on a superadmin's first visit would create the very use it
     * would then be counting. ROOT is made an editing member of a real
     * workspace with the active session pointed at it, so the seed WOULD fire
     * here if `withoutMiddleware(SeedTasksDemoSpace::class)` were ever
     * removed from the group — a superadmin who is a member of nothing would
     * make this assertion pass by accident, whether the guard is there or not.
     */
    public function test_visiting_the_page_does_not_seed_a_demo_space(): void
    {
        $tenant = (new TenantProvisioner())->workspace('Root Co', ownerId: self::ROOT);

        $before = DB::connection(Reporting::CONNECTION)->table('spaces')->count();

        $this->actingAs(User::find(self::ROOT))
            ->withSession(['active_tenant_id' => $tenant])
            ->get('/system')
            ->assertOk();

        $after = DB::connection(Reporting::CONNECTION)->table('spaces')->count();

        $this->assertSame($before, $after, 'visiting /system must not seed a demo space');
    }
}
