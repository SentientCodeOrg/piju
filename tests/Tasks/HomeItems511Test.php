<?php

namespace SentientOS\Tests\Tasks;

use App\Models\User;
use App\Services\Admin\AdminAuthService;
use App\Services\Api\DeviceTokens;
use App\Services\Google\GoogleEventHides;
use App\Services\TaskAccessService;
use App\Services\TaskComposeDefaults;
use App\Services\TaskEventRecorder;
use App\Services\TaskNotifier;
use App\Services\TaskPreferences;
use App\Services\TaskService;
use App\Services\TaskSpaceService;
use App\Services\TaskTimeBlockService;
use App\Models\GoogleAccount;
use App\Models\GoogleCalendar;
use App\Models\GoogleEvent;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Testing\TestResponse;
use Tests\Concerns\BuildsTaskSchema;
use Tests\TestCase;

/**
 * Home items 5b, 6, 7, 8, 9, 10 and 11 — the SERVER half (dev-docs/2026-10-03-home-items-5-11.md):
 * the summary line, the getting-started checklist, the stale review, a row's
 * minutes, the Today card's window, the swipe switch and the card counters.
 *
 * Expected words are literals read in `en` (the reader's own preference), so a
 * missing key fails rather than comparing a key with itself.
 *
 *   PIJU_TEST_SUFFIX=<you> php vendor/bin/phpunit tests/Tasks/HomeItems511Test.php
 */
final class HomeItems511Test extends TestCase
{
    use BuildsTaskSchema;

    private TaskAccessService $access;
    private TaskService $tasks;
    private TaskSpaceService $spaces;
    private User $reader;
    private int $spaceId = 0;
    private string $today = '';

    protected function setUp(): void
    {
        parent::setUp();
        $this->buildSchema();
        $this->access = app(TaskAccessService::class);
        $this->spaces = new TaskSpaceService($this->access, new TaskNotifier($this->access));
        $this->tasks = new TaskService($this->access, new TaskEventRecorder(), new TaskNotifier($this->access));

        Carbon::setTestNow('2026-08-27 07:00:00');
        $this->today = '2026-08-27';

        $this->reader = $this->admin('reader');
        DB::table('users')->where('id', (int) $this->reader->id)->update([
            'language_preference' => 'en',
            'created_at' => now(),
        ]);
        $this->access->flush();
        $this->spaceId = (int) $this->spaces->create(['name' => 'Delivery'], (int) $this->reader->id)->id;
        $this->access->flush();

        $this->withoutMiddleware(\App\Http\Middleware\SeedTasksDemoSpace::class);
    }

    protected function tearDown(): void
    {
        Carbon::setTestNow();
        parent::tearDown();
    }

    // ------------------------------------------------------------ item 9

    public function test_the_summary_is_silent_when_there_is_nothing_to_say(): void
    {
        $this->assertNull($this->home()->inertiaProps('masthead.summary'));
    }

    public function test_the_summary_joins_due_meetings_and_late_in_that_order(): void
    {
        $this->task('A', $this->today);
        $this->task('B', $this->today);
        $this->task('Old', '2026-08-22');
        $this->task('Older', '2026-08-25');
        $this->googleEvent('Standup', '10:00:00', 'evt-1');

        $summary = (string) $this->home()->inertiaProps('masthead.summary');

        $this->assertMatchesRegularExpression(
            '/^2 due today · 1 meeting, first at 10:00(?: AM)? · 2 late, oldest 5 days$/',
            $summary
        );
    }

    public function test_a_muted_or_ended_meeting_is_not_counted(): void
    {
        $this->googleEvent('Muted', '10:00:00', 'evt-muted');
        $this->googleEvent('Over', '06:00:00', 'evt-over');
        app(GoogleEventHides::class)->hide((int) $this->reader->id, 'evt-muted');

        $this->assertNull($this->home()->inertiaProps('masthead.summary'));

        $this->googleEvent('Later', '15:30:00', 'evt-later');

        $this->assertMatchesRegularExpression('/^1 meeting, first at (3:30 PM|15:30)$/', (string) $this->home()->inertiaProps('masthead.summary'));
    }

    public function test_the_desktop_extras_carry_the_summary_and_the_checklist(): void
    {
        $this->task('A', $this->today);
        $extras = $this->api('/api/v1/home/extras')->assertOk()->json();

        $this->assertSame('1 due today', $extras['summary']);
        $this->assertCount(5, $extras['gettingStarted']['steps']);
        // No web session on a client: the guide is the public page, not /guide.
        $this->assertSame('https://piju.app/guide/', $extras['gettingStarted']['guide']['href']);
        $this->assertSame('Read the guide', $extras['gettingStarted']['guide']['label']);
        $this->assertSame(route('app.guide'), $this->home()->inertiaProps('gettingStarted.guide.href'));
    }

    // ----------------------------------------------------------- item 10

    public function test_a_new_account_gets_three_required_steps_and_optional_collaboration(): void
    {
        $card = (array) $this->home()->inertiaProps('gettingStarted');
        // The space made in setUp counts: it is a real, non-demo space.
        $this->assertSame('Getting started', $card['title']);
        $this->assertSame(['task', 'due', 'plan', 'space', 'invite'], array_column($card['steps'], 'key'));
        $this->assertSame([false, false, false, true, false], array_column($card['steps'], 'done'));
        $this->assertSame('0 of 3 done', $card['doneCount']);
        $this->assertSame('Dismiss', $card['dismiss']);
        $this->assertSame('Create a space (optional)', $card['steps'][3]['label']);
        $this->assertSame('Invite someone (optional)', $card['steps'][4]['label']);
    }

    /**
     * ⚠️ HOW FAR ALONG, AND NOTHING ELSE: the strip's own button names the next step, so a line that said it too read it twice.
     */
    public function test_the_checklist_strip_says_how_far_along_and_not_the_next_step(): void
    {
        $this->assertSame('Getting set up: 0 of 3 done.', $this->home()->inertiaProps('gettingStarted.line'));

        $this->task('First', $this->today);

        $this->assertSame('Getting set up: 2 of 3 done.', $this->home()->inertiaProps('gettingStarted.line'));
    }

    // ------------------------------------------------------- the day sheet

    /**
     * The workspace the page was narrowed to is the only one Coming up counts,
     * through the same lens as every other read on the page.
     */
    public function test_coming_up_narrows_to_the_workspace_asked_for(): void
    {
        $uid = (int) $this->reader->id;
        $this->task('Here', '2026-08-29');
        $b = $this->secondWorkspace('Beta', $this->reader);
        \App\Support\Tenancy\TenantContext::actIn($b);
        $this->access->flush();
        $theirs = (int) $this->spaces->create(['name' => 'Elsewhere'], $uid)->id;
        $this->access->flush();
        $this->tasks->create($theirs, ['title' => 'There', 'assigned_to' => $uid, 'due_date' => '2026-08-29'], $uid);
        $this->tasks->create($theirs, ['title' => 'There too', 'assigned_to' => $uid, 'due_date' => '2026-08-30'], $uid);
        \App\Support\Tenancy\TenantContext::actIn(self::TENANT);
        $this->access->flush();

        $cells = fn (string $url): array => array_map(
            static fn (array $day): array => [$day['first'], $day['more']],
            array_slice((array) $this->home($url)->inertiaProps('comingUp.days'), 1, 2)
        );

        $this->assertSame([['Here', '1 more'], ['There too', null]], $cells('/'));
        $this->assertSame([['There', null], ['There too', null]], $cells('/?workspace=' . $b));
        $this->assertSame([['Here', null], [null, null]], $cells('/?workspace=' . self::TENANT));
    }

    public function test_personal_tasks_count_but_demo_tasks_do_not(): void
    {
        $uid = (int) $this->reader->id;
        $demo = (int) $this->spaces->create(['name' => 'Demo'], $uid)->id;
        DB::table('spaces')->where('id', $demo)->update(['demo_user_id' => $uid]);
        $this->access->flush();
        $this->tasks->create($demo, ['title' => 'Example', 'due_date' => $this->today], $uid);
        $steps = array_column((array) $this->home()->inertiaProps('gettingStarted.steps'), 'done', 'key');
        $this->assertFalse($steps['task']);
        $this->assertFalse($steps['due']);

        $personal = (int) $this->spaces->personalFor($uid)->id;
        $this->tasks->create($personal, ['title' => 'Mine'], $uid);
        $steps = array_column((array) $this->home()->inertiaProps('gettingStarted.steps'), 'done', 'key');
        $this->assertTrue($steps['task']);
        $this->assertFalse($steps['due']);

        $this->tasks->create($personal, ['title' => 'Dated', 'due_date' => $this->today], $uid);
        $steps = array_column((array) $this->home()->inertiaProps('gettingStarted.steps'), 'done', 'key');
        $this->assertTrue($steps['due']);
        $this->assertFalse($steps['plan']);
        $this->assertFalse($steps['invite']);
        $this->assertSame('2 of 3 done', $this->home()->inertiaProps('gettingStarted.doneCount'));
    }

    public function test_personal_work_finishes_onboarding_without_a_shared_space_or_invitation(): void
    {
        $uid = (int) $this->reader->id;
        DB::table('spaces')->where('id', $this->spaceId)->update(['deleted_at' => now()]);
        $personal = (int) $this->spaces->personalFor($uid)->id;
        $this->tasks->create($personal, ['title' => 'Dated', 'due_date' => $this->today], $uid);
        (new TaskTimeBlockService())->create($uid, [
            'title' => 'Focus', 'block_date' => $this->today, 'start_time' => '09:00', 'duration_minutes' => 30,
        ]);

        $this->assertNull($this->home()->inertiaProps('gettingStarted'));
        // A read never writes: the 30-day window bounds the recompute.
        $this->assertNull(app(TaskPreferences::class)->get($uid, 'home_checklist'));
    }

    public function test_a_second_member_in_the_workspace_completes_the_invite_step(): void
    {
        $this->admin('colleague');
        $steps = array_column((array) $this->home()->inertiaProps('gettingStarted.steps'), 'done', 'key');

        $this->assertTrue($steps['invite']);
    }

    public function test_the_checklist_is_gone_after_thirty_days_or_a_dismissal(): void
    {
        $uid = (int) $this->reader->id;
        $this->actingAs($this->reader)->postJson('/preferences/home/checklist')->assertOk()->assertJson(['success' => true]);
        $this->assertSame('dismissed', app(TaskPreferences::class)->get($uid, 'home_checklist'));
        $this->assertNull($this->home()->inertiaProps('gettingStarted'));

        app(TaskPreferences::class)->forget($uid, 'home_checklist');
        $this->assertNotNull($this->home()->inertiaProps('gettingStarted'));

        DB::table('users')->where('id', $uid)->update(['created_at' => now()->subDays(31)]);
        $this->assertNull($this->home()->inertiaProps('gettingStarted'));
    }

    // ---------------------------------------------------------- item 5b

    public function test_review_counts_only_tasks_more_than_fourteen_days_late(): void
    {
        $this->task('Fresh', '2026-08-13');   // 14 days: not stale
        $this->assertNull($this->home()->inertiaProps('needsYou.review'));

        $this->task('Stale', '2026-08-12');   // 15 days
        $review = (array) $this->home()->inertiaProps('needsYou.review');
        $this->assertSame(1, $review['count']);
        $this->assertSame('Review 1 stale', $review['label']);
    }

    public function test_the_review_labels_ride_with_the_page(): void
    {
        $labels = (array) $this->home()->inertiaProps('labels.review');

        $this->assertSame('Still relevant?', $labels['title']);
        $this->assertSame(':n of :total', $labels['progress']);
        $this->assertSame('Nothing stale left', $labels['empty']);
        $this->assertSame(['title', 'progress', 'reschedule', 'tomorrow', 'nextWeek', 'someday', 'done', 'drop', 'skip', 'close', 'empty'], array_keys($labels));
    }

    public function test_stale_ranks_by_days_late_plus_seven_per_move_later(): void
    {
        $a = $this->task('Pushed', '2026-08-07');   // 20 days late
        $b = $this->task('Ancient', '2026-07-28');  // 30 days late
        $this->task('Recent', '2026-08-20');        // 7 days: excluded
        DB::table('activity')->where('event_type', 'due_date')->delete();
        // Three moves LATER on A; one earlier, one fresh set and one removal do not count.
        $this->moved($a, '2026-08-01', '2026-08-02');
        $this->moved($a, '2026-08-02', '2026-08-04');
        $this->moved($a, '2026-08-04', '2026-08-07');
        $this->moved($a, '2026-08-09', '2026-08-05');
        $this->moved($a, null, '2026-08-01');
        $this->moved($a, '2026-08-01', null);

        $items = $this->home('/home/stale')->assertOk()->json('items');

        $this->assertSame([$a, $b], array_column($items, 'id'));
        $this->assertSame('20 days late · moved 3 times', $items[0]['meta']);
        $this->assertSame('30 days late', $items[1]['meta']);
        $this->assertSame('2026-08-07', $items[0]['due']);
        $this->assertSame('Delivery', $items[0]['where']);
        $this->assertSame('Pushed', $items[0]['title']);
    }

    public function test_stale_is_capped_at_twenty_and_scoped_to_the_reader(): void
    {
        for ($i = 0; $i < 22; $i++) {
            $this->task('T' . $i, '2026-07-01');
        }

        // Somebody else's overdue task, on a board the reader is not on.
        $other = $this->admin('other');
        $this->access->flush();
        $theirs = (int) $this->spaces->create(['name' => 'Theirs'], (int) $other->id)->id;
        $this->access->flush();
        $this->tasks->create($theirs, ['title' => 'Not yours', 'assigned_to' => (int) $other->id, 'due_date' => '2026-06-01'], (int) $other->id);

        $items = $this->home('/home/stale')->json('items');

        $this->assertCount(20, $items);
        $this->assertNotContains('Not yours', array_column($items, 'title'));
    }

    public function test_the_today_card_sends_the_whole_day_as_spans_beside_its_eight_rows(): void
    {
        for ($i = 0; $i < 10; $i++) {
            $this->task('Timed ' . $i, $this->today, ['due_time' => sprintf('%02d:00', 8 + $i)]);
        }

        $card = (array) $this->home()->inertiaProps('cards.today_plan');

        $this->assertCount(8, $card['rows']);
        $this->assertCount(10, $card['spans']);
        $this->assertSame(['type', 'title', 'time', 'minutes', 'done'], array_keys($card['spans'][0]));
    }

    public function test_stale_follows_the_workspace_lens_and_carries_the_time(): void
    {
        $uid = (int) $this->reader->id;
        $this->task('Here', '2026-07-01', ['due_time' => '09:30']);
        $b = $this->secondWorkspace('Beta', $this->reader);
        \App\Support\Tenancy\TenantContext::actIn($b);
        $this->access->flush();
        $theirs = (int) $this->spaces->create(['name' => 'Elsewhere'], $uid)->id;
        $this->access->flush();
        $this->tasks->create($theirs, ['title' => 'There', 'assigned_to' => $uid, 'due_date' => '2026-07-02'], $uid);
        \App\Support\Tenancy\TenantContext::actIn(self::TENANT);
        $this->access->flush();

        $all = $this->home('/home/stale')->assertOk()->json('items');
        $lensed = $this->home('/home/stale?workspace=' . $b)->assertOk()->json('items');
        $first = $this->home('/home/stale?workspace=' . self::TENANT)->assertOk()->json('items');

        $this->assertEqualsCanonicalizing(['Here', 'There'], array_column($all, 'title'));
        $this->assertSame(['There'], array_column($lensed, 'title'));
        $this->assertSame(['Here'], array_column($first, 'title'));
        $this->assertSame('09:30', $first[0]['time']);
        $this->assertNull($lensed[0]['time']);
    }

    public function test_the_stale_read_is_also_on_the_device_api(): void
    {
        $this->task('Old', '2026-07-01');
        $this->access->flush();
        $token = $this->reader->createToken('t', [DeviceTokens::READ])->plainTextToken;
        $this->app['auth']->forgetGuards();

        $this->getJson('/api/v1/home/stale', ['Authorization' => 'Bearer ' . $token])
            ->assertOk()
            ->assertJsonPath('items.0.title', 'Old');
    }

    public function test_the_checklist_can_be_dismissed_from_a_device(): void
    {
        $token = $this->reader->createToken('t', [DeviceTokens::WRITE])->plainTextToken;
        $this->app['auth']->forgetGuards();

        $this->postJson('/api/v1/home/checklist', [], ['Authorization' => 'Bearer ' . $token, 'X-Idempotency-Key' => 'chk-1'])
            ->assertOk()
            ->assertJson(['success' => true]);
        $this->assertSame('dismissed', app(TaskPreferences::class)->get((int) $this->reader->id, 'home_checklist'));
    }

    public function test_the_today_card_carries_the_compose_length_for_booking(): void
    {
        $this->assertArrayHasKey('composeMinutes', (array) $this->home()->inertiaProps('cards.today_plan'));
    }

    // ------------------------------------------------------------ item 6

    public function test_a_row_carries_its_minutes_and_the_plan_at_words(): void
    {
        $this->task('Sized', $this->today, ['duration_minutes' => 45]);
        $this->task('Unsized', $this->today);
        $this->task('Timed', $this->today, ['due_time' => '09:30']);

        $rows = (array) $this->home()->inertiaProps('needsYou.rows');
        $minutes = array_column($rows, 'minutes', 'title');

        $this->assertSame(45, $minutes['Sized']);
        $this->assertNull($minutes['Unsized']);
        $this->assertSame('09:30', array_column($rows, 'time', 'title')['Timed']);
        $this->assertNull(array_column($rows, 'time', 'title')['Sized']);
        $this->assertSame('Set this time aside', $this->home()->inertiaProps('labels.planAt.go'));
        $this->assertSame('Cancel', $this->home()->inertiaProps('labels.planAt.cancel'));
    }

    // ------------------------------------------------------------ item 7

    public function test_the_today_card_carries_the_working_window(): void
    {
        $window = (array) $this->home()->inertiaProps('cards.today_plan.window');
        $this->assertMatchesRegularExpression('/^\d\d:\d\d$/', $window['start']);
        $this->assertMatchesRegularExpression('/^\d\d:\d\d$/', $window['end']);

        app(TaskComposeDefaults::class)->remember((int) $this->reader->id, null, null, null, 8 * 60 + 30, 17 * 60);

        $this->assertSame(['start' => '08:30', 'end' => '17:00'], (array) $this->home()->inertiaProps('cards.today_plan.window'));
    }

    // ------------------------------------------------------------ item 8

    public function test_swipes_default_on_and_the_switch_is_stored(): void
    {
        $this->assertTrue($this->home()->inertiaProps('swipes'));
        $this->actingAs($this->reader);
        $this->assertSame('Swipe rows on a phone', $this->home()->inertiaProps('labels.swipes'));

        $this->postJson('/preferences/home/swipes', ['on' => false])->assertOk();
        $this->assertFalse($this->home()->inertiaProps('swipes'));

        $this->postJson('/preferences/home/swipes', ['on' => true])->assertOk();
        $this->assertTrue($this->home()->inertiaProps('swipes'));

        $this->postJson('/preferences/home/swipes', [])->assertStatus(422);
    }

    // ----------------------------------------------------------- item 11

    public function test_a_gesture_is_counted_per_day_and_card(): void
    {
        $this->actingAs($this->reader);
        $this->postJson('/home/usage', ['card' => 'notes', 'action' => 'fold'])->assertOk();
        $this->postJson('/home/usage', ['card' => 'notes', 'action' => 'fold'])->assertOk();
        $this->postJson('/home/usage', ['card' => 'notes', 'action' => 'open'])->assertOk();

        $this->assertSame(2, $this->tally('notes', 'fold'));
        $this->assertSame(1, $this->tally('notes', 'open'));
    }

    public function test_a_space_card_is_counted_as_space_whatever_its_id(): void
    {
        $this->actingAs($this->reader);
        $this->postJson('/home/usage', ['card' => 'space:13', 'action' => 'unfold'])->assertOk();
        $this->postJson('/home/usage', ['card' => 'space2', 'action' => 'unfold'])->assertOk();

        $this->assertSame(2, $this->tally('space', 'unfold'));
        $this->assertSame(0, DB::table('home_card_usage')->where('card', 'like', 'space_%')->count());
    }

    public function test_an_unknown_card_or_action_is_refused_and_nothing_is_written(): void
    {
        $this->actingAs($this->reader);
        $this->postJson('/home/usage', ['card' => 'nonsense', 'action' => 'fold'])->assertStatus(422);
        $this->postJson('/home/usage', ['card' => 'notes', 'action' => 'hide'])->assertStatus(422);
        $this->postJson('/home/usage', ['card' => 'notes'])->assertStatus(422);

        $this->assertSame(0, DB::table('home_card_usage')->count());
    }

    public function test_the_counter_endpoint_is_throttled(): void
    {
        $this->actingAs($this->reader);
        $last = 0;

        for ($i = 0; $i < 62; $i++) {
            $last = $this->postJson('/home/usage', ['card' => 'files', 'action' => 'fold'])->getStatusCode();
        }

        $this->assertSame(429, $last);
    }

    public function test_hiding_and_restoring_a_card_is_counted_from_the_arrangement(): void
    {
        $layout = [['today_plan', 'badges'], ['approvals', 'assigned', 'mentions', 'blocked'], ['notes', 'files'], []];
        $hidden = $layout;
        $hidden[0][1] = '-badges';
        // ⚠️ A SAVED ROW FIRST: with none, the streak is off by default and "hiding" it is nothing the reader did.
        app(\App\Services\HomeCardPreference::class)->remember((int) $this->reader->id, $layout);
        $this->actingAs($this->reader);

        $this->postJson('/preferences/home', ['stacks' => $hidden])->assertOk();
        $this->assertSame(1, $this->tally('badges', 'hide'));
        $this->assertSame(0, $this->tally('badges', 'restore'));

        // The same arrangement again hides nothing new.
        $this->postJson('/preferences/home', ['stacks' => $hidden])->assertOk();
        $this->assertSame(1, $this->tally('badges', 'hide'));

        $this->postJson('/preferences/home', ['stacks' => $layout])->assertOk();
        $this->assertSame(1, $this->tally('badges', 'restore'));
    }

    public function test_the_table_carries_no_tenant_and_no_person(): void
    {
        $columns = DB::table('information_schema.columns')->where('table_name', 'home_card_usage')->pluck('column_name')->all();

        $this->assertEqualsCanonicalizing(['id', 'day', 'card', 'action', 'count'], $columns);
        $this->assertArrayHasKey('home_card_usage', \App\Support\Tenancy\Rls::UNPROTECTED);
    }

    public function test_the_system_usage_page_shows_the_table_to_a_superadmin_only(): void
    {
        DB::table('home_card_usage')->insert([
            ['day' => now()->toDateString(), 'card' => 'notes', 'action' => 'fold', 'count' => 3],
            ['day' => now()->toDateString(), 'card' => 'notes', 'action' => 'open', 'count' => 1],
            ['day' => now()->toDateString(), 'card' => 'files', 'action' => 'hide', 'count' => 5],
            ['day' => now()->subDays(40)->toDateString(), 'card' => 'files', 'action' => 'hide', 'count' => 100],
        ]);

        $this->actingAs($this->reader)->get('/system/usage')->assertForbidden();

        $root = $this->admin('root');
        DB::table('users')->where('id', (int) $root->id)->update(['is_superadmin' => true]);
        AdminAuthService::clearCache();
        $props = $this->actingAs(User::findOrFail((int) $root->id))->get('/system/usage')->assertOk()->inertiaProps('homeCards');

        $this->assertSame('Home cards — last 30 days', $props['heading']);
        $this->assertSame(['Card', 'Hidden', 'Restored', 'Folded', 'Unfolded', 'Opened'], $props['columns']);
        // Busiest first; the 40-day-old row is outside the window.
        $this->assertSame(['5', '0', '0', '0', '0'], $props['rows'][0]['cells']);
        $this->assertSame(['0', '0', '3', '0', '1'], $props['rows'][1]['cells']);
        $this->assertCount(2, $props['rows']);
    }

    // ----------------------------------------------------------- helpers

    private function tally(string $card, string $action): int
    {
        return (int) DB::table('home_card_usage')->where(['card' => $card, 'action' => $action])->value('count');
    }

    /** @param array<string, mixed> $extra */
    private function task(string $title, string $due, array $extra = []): int
    {
        return (int) $this->tasks->create($this->spaceId, $extra + [
            'title' => $title,
            'assigned_to' => (int) $this->reader->id,
            'due_date' => $due,
        ], (int) $this->reader->id)->id;
    }

    private function moved(int $taskId, ?string $from, ?string $to): void
    {
        DB::table('activity')->insert([
            'tenant_id' => self::TENANT,
            'task_id' => $taskId,
            'user_id' => (int) $this->reader->id,
            'event_type' => 'due_date',
            'payload' => json_encode(['from' => $from, 'to' => $to]),
            'created_at' => now(),
        ]);
    }

    private function googleEvent(string $title, string $time, string $id): void
    {
        $account = GoogleAccount::query()->where('user_id', (int) $this->reader->id)->first() ?? tap(new GoogleAccount(), function (GoogleAccount $a): void {
            $a->forceFill([
                'user_id' => (int) $this->reader->id,
                'account_email' => 'reader@example.test',
                'refresh_token' => 'refresh',
                'scope' => GoogleAccount::SCOPE,
            ])->save();
        });
        $calendar = GoogleCalendar::query()->where('account_id', (int) $account->id)->first() ?? GoogleCalendar::create([
            'account_id' => (int) $account->id,
            'google_calendar_id' => 'primary@example.test',
            'summary' => 'Mine',
            'is_primary' => true,
            'is_shown' => true,
        ]);

        GoogleEvent::create([
            'account_id' => (int) $account->id,
            'calendar_id' => (int) $calendar->id,
            'google_event_id' => $id,
            'title' => $title,
            'start_date' => $this->today,
            'end_date' => $this->today,
            'start_time' => $time,
            'end_time' => $time,
            'all_day' => false,
            'duration_minutes' => 30,
        ]);
    }

    private function home(string $url = '/'): TestResponse
    {
        AdminAuthService::clearCache();
        $this->access->flush();

        return $this->actingAs($this->reader)->get($url);
    }

    private function api(string $url): TestResponse
    {
        $token = $this->reader->createToken('t', [DeviceTokens::READ])->plainTextToken;
        $this->app['auth']->forgetGuards();

        return $this->getJson($url, ['Authorization' => 'Bearer ' . $token]);
    }
}
