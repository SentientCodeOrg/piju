<?php

namespace Tests\Feature;

use App\Contracts\HostClock;
use App\Models\Space;
use App\Models\SpaceMember;
use App\Models\User;
use App\Services\Admin\AdminAuthService;
use App\Services\PlannerWeek;
use App\Services\TaskAccessService;
use App\Services\TaskNotifier;
use App\Services\TaskSpaceService;
use App\Services\TaskWeekCloseService;
use App\Services\TenantProvisioner;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Testing\TestResponse;
use Tests\Concerns\BuildsTaskSchema;
use Tests\Concerns\CallsTheApi;
use Tests\TestCase;

/**
 * `GET /api/v1/plan/facts` — S2 of
 * dev-docs/2026-09-24-desktop-focus-plan-habits-stats-activity.md, the
 * desktop's online read of the three nudges `PlannerController::show()`
 * already draws: `closeNudge`, `bookend` and `weekLine`.
 *
 * ⚠️ NOT TENANT-SCOPED, ON PURPOSE. `day_closes`/`week_closes` carry no
 * `tenant_id` (Category C: `WHERE user_id = ?` alone) — the same posture
 * `AGENTS.md` states for `activity_reads`/`compose_preferences` — so the
 * active workspace a bearer token carries settles nothing here.
 *
 * Run with:
 *   PIJU_TEST_SUFFIX=<you> php vendor/bin/phpunit tests/Feature/PlanFactsApiTest.php
 */
final class PlanFactsApiTest extends TestCase
{
    use BuildsTaskSchema, CallsTheApi;

    private TaskAccessService $access;
    private TaskSpaceService $spaces;

    protected function setUp(): void
    {
        parent::setUp();
        $this->buildSchema();

        $this->access = app(TaskAccessService::class);
        $this->access->flush();
        $this->spaces = new TaskSpaceService($this->access, new TaskNotifier($this->access));
    }

    // ------------------------------------------------------------- helpers

    /** @param array<string, string> $extra */
    private function bearer(User $user, array $extra = []): array
    {
        $this->app['auth']->forgetGuards();

        return array_merge(['Authorization' => 'Bearer ' . $user->createToken('probe')->plainTextToken], $extra);
    }

    private function facts(User $user, ?string $day = null, array $extra = []): TestResponse
    {
        $this->flushApiRoute('api.v1.plan.facts');
        $query = $day === null ? '' : '?' . http_build_query(['day' => $day]);

        return $this->getJson('/api/v1/plan/facts' . $query, $this->bearer($user, $extra));
    }

    /** The page's own props, for a parity check against the API's answer. */
    private function pageProps(User $user, ?string $day = null): array
    {
        AdminAuthService::clearCache();
        $query = $day === null ? '' : '?' . http_build_query(['day' => $day]);

        return (array) $this->actingAs($user)->get('/plan' . $query)->inertiaProps();
    }

    /**
     * This reader's own current Monday, off `HostClock` rather than `now()` —
     * `putIntentions()` itself refuses a week out of `assertWeekInReach()`'s
     * reach of the reader's own clock, so seeding against any other clock can
     * refuse for a reader whose day differs from the server's.
     */
    private function thisMonday(User $user): string
    {
        $today = Carbon::instance(app(HostClock::class)->nowFor((int) $user->id))->format('Y-m-d');

        return PlannerWeek::mondayOf($today, $today);
    }

    /**
     * Two titles, so the week has a real line to compare — "Ship it" plus
     * "and 1 more" — rather than the `null`/`0` a bare week answers with on
     * both the page and the API alike.
     */
    private function seedIntentions(User $user): void
    {
        app(TaskWeekCloseService::class)->putIntentions((int) $user->id, $this->thisMonday($user), ['Ship it', 'Write the docs']);
    }

    // --------------------------------------------------------------- tests

    public function test_a_guest_is_refused(): void
    {
        $this->getJson('/api/v1/plan/facts')->assertUnauthorized();
    }

    public function test_it_answers_exactly_what_the_page_itself_draws(): void
    {
        $reader = $this->admin('reader');
        // An unclosed last week — the default, unseeded state — is what makes
        // `bookend.lastOffered`/`lastNudge` true; asserted below rather than
        // only compared, so a `facts()` that always answered `false` here
        // would not pass by agreeing with a page that also never checked.
        $this->seedIntentions($reader);

        $page = $this->pageProps($reader);
        $api = $this->facts($reader)->assertOk();

        // `head()`'s own "said back" rule, {@see PlannerController::facts()}.
        $this->assertSame($page['shownDay'], $api->json('day'));

        // Real content, not the `null`/`false` a bare week answers with on
        // both sides for free — the seed is what makes the comparison below
        // mean something.
        $this->assertSame('Ship it', $page['bookend']['line']);
        $this->assertSame(1, $page['bookend']['more']);
        $this->assertTrue($page['bookend']['openOffered']);
        $this->assertFalse($page['bookend']['openNudge']);
        $this->assertTrue($page['bookend']['lastOffered']);
        $this->assertTrue($page['bookend']['lastNudge']);
        $this->assertNotNull($page['weekLine']);
        $this->assertStringContainsString('Ship it', (string) $page['weekLine']['said']);

        $this->assertSame($page['closeNudge'], $api->json('closeNudge'));
        $this->assertSame($page['bookend'], $api->json('bookend'));
        $this->assertSame($page['weekLine'], $api->json('weekLine'));
    }

    public function test_the_active_workspace_changes_nothing_the_ledgers_are_personal(): void
    {
        $reader = $this->admin('reader');
        $beta = (new TenantProvisioner())->workspace('Beta', ownerId: (int) $reader->id);
        $this->seedIntentions($reader);

        $home = $this->facts($reader, null, ['X-Tenant-Id' => (string) self::TENANT])->assertOk();
        $other = $this->facts($reader, null, ['X-Tenant-Id' => (string) $beta])->assertOk();

        // Real content on both answers, not two empty weeks agreeing for free.
        $this->assertNotNull($home->json('weekLine'));
        $this->assertSame('Ship it', $home->json('bookend')['line']);

        $this->assertSame($home->json('closeNudge'), $other->json('closeNudge'));
        $this->assertSame($home->json('bookend'), $other->json('bookend'));
        $this->assertSame($home->json('weekLine'), $other->json('weekLine'));
    }

    /**
     * ⚠️ PLANNING IS PERSONAL, NOT BOARD-GATED — the same argument `show()`'s
     * own docblock makes: a view-only admin closes their own day exactly as an
     * editor does, because nothing here reads or writes a board at all.
     */
    public function test_a_viewer_role_admin_gets_the_same_facts_as_an_editor(): void
    {
        // A weekday morning: after the working window ends, `closeNudge` is
        // rightly true for an unclosed today.
        $this->travelTo(Carbon::parse('2026-06-17 09:00:00', 'UTC'));

        $owner = $this->admin('owner');
        $viewer = $this->admin('viewer');
        $space = $this->spaces->create(['name' => 'Board'], (int) $owner->id);
        $this->spaces->addMember($space, (int) $viewer->id, SpaceMember::ROLE_VIEWER, (int) $owner->id);
        $this->access->flush();
        $this->seedIntentions($viewer);

        $page = $this->pageProps($viewer);
        $api = $this->facts($viewer)->assertOk();

        $this->assertFalse($page['closeNudge']);
        $this->assertSame('Ship it', $page['bookend']['line'], "the viewer's own intentions never reached the page");

        $this->assertSame($page['closeNudge'], $api->json('closeNudge'));
        $this->assertSame($page['bookend'], $api->json('bookend'));
        $this->assertSame($page['weekLine'], $api->json('weekLine'));
    }

    public function test_it_writes_nothing(): void
    {
        $reader = $this->admin('reader');

        $this->facts($reader)->assertOk();
        $this->facts($reader, '2026-01-05')->assertOk();

        $this->assertSame(0, (int) DB::table('day_closes')->count());
        $this->assertSame(0, (int) DB::table('week_closes')->count());
    }

    /** `CalendarWindow::from()`'s own round-trip rule: a day that is not one lands on today. */
    public function test_a_day_that_is_not_a_day_lands_on_today(): void
    {
        $reader = $this->admin('reader');
        // The reader's own clock — `show()`'s and `facts()`'s own `$today`,
        // never the server's `now()`, which can name a different calendar day.
        $todayYmd = Carbon::instance(app(HostClock::class)->nowFor((int) $reader->id))->format('Y-m-d');

        $bad = $this->facts($reader, '2026-02-30')->assertOk();
        $today = $this->facts($reader, $todayYmd)->assertOk();

        $this->assertSame($todayYmd, $bad->json('day'));
        $this->assertSame($today->json('bookend'), $bad->json('bookend'));
        $this->assertSame($today->json('closeNudge'), $bad->json('closeNudge'));
    }
}
