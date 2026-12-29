<?php

namespace SentientOS\Tests\Tasks;

use App\Models\User;
use App\Models\CalendarSubscription;
use App\Models\SubscriptionEvent;
use App\Services\Links\OutboundUrlGuard;
use App\Services\Subscriptions\IcsFeedFetcher;
use App\Services\Subscriptions\SubscriptionService;
use App\Services\Subscriptions\SubscriptionSync;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Schema;
use Inertia\Testing\AssertableInertia;
use Tests\TestCase;

/**
 * Subscribing to a calendar by address, over HTTP.
 *
 * ⚠️ THE RISK HERE IS NOT THE CALENDAR, IT IS THE FETCH. This is the one place
 * in the product where a member of staff names an address and the SERVER goes
 * and gets it, unattended, every fifteen minutes, from inside a Docker network
 * that also holds the database, the other two instances and Traefik. So the
 * tests that matter most are the ones asserting an address is refused and NO
 * ROW IS WRITTEN — a stored row is a scheduled request, whether or not the
 * first fetch was blocked.
 *
 * ⚠️ THE RESOLVER IS STUBBED, deliberately. Nothing here should depend on what
 * a hostname resolves to this morning; what is under test is the product's use
 * of {@see OutboundUrlGuard}, not the guard's own rules, which have their own
 * test.
 *
 * Run with:
 *   docker exec -e DB_CONNECTION=sqlite -e DB_DATABASE=:memory: sentient-os-app \
 *     php vendor/bin/phpunit tests/Tasks/CalendarSubscriptionTest.php
 */
final class CalendarSubscriptionTest extends TestCase
{
    private const FEED = 'https://calendar.acmecorp.com/staff/basic.ics';

    private User $reader;
    private User $colleague;

    protected function setUp(): void
    {
        parent::setUp();

        // The fixed August events must stay inside SubscriptionSync's
        // one-month lookback as wall time advances.
        $this->travelTo(\Illuminate\Support\Carbon::parse('2026-09-01 12:00:00 UTC'));

        $this->buildSchema();

        $this->reader = $this->admin('reader');
        $this->colleague = $this->admin('colleague');

        // ⚠️ A PUBLIC ADDRESS FOR EVERY NAME, so the guard's address rule passes
        // and the tests below are about THIS product. The refusal tests use
        // literal private IPs, which need no resolver at all.
        $resolve = static fn (string $host): array => ['93.184.216.34'];

        $this->app->instance(
            SubscriptionService::class,
            new SubscriptionService(new OutboundUrlGuard($resolve))
        );
        $this->app->instance(
            SubscriptionSync::class,
            new SubscriptionSync(new IcsFeedFetcher(new OutboundUrlGuard($resolve)))
        );
    }

    // ------------------------------------------------------------- refusing

    /**
     * ⚠️ THE TEST THIS FILE EXISTS FOR. `inspect()` — the guard's shape-only
     * half — waves a literal private IP through, and using it here stored the
     * row: the fetch still refused it, so there was no SSRF, but the scheduler
     * inherited an address it would dial every fifteen minutes for ever and the
     * reader was told nothing.
     */
    public function test_an_address_inside_the_network_is_refused_and_stores_nothing(): void
    {
        Http::fake();

        foreach ([
            'http://127.0.0.1/secret.ics',
            'https://10.0.0.5/cal.ics',
            'http://169.254.169.254/latest/meta-data/',
            'https://100.64.0.1/cal.ics',
        ] as $address) {
            $this->actingAs($this->reader)
                ->post('/account/calendar-subscriptions', ['url' => $address, 'name' => 'probe']);
        }

        $this->assertSame(0, CalendarSubscription::query()->count());
        Http::assertNothingSent();
    }

    public function test_a_scheme_that_is_not_the_web_is_refused(): void
    {
        Http::fake();

        foreach (['file:///etc/passwd', 'gopher://x/1', 'ftp://host.acmecorp.com/a.ics'] as $address) {
            $this->actingAs($this->reader)
                ->post('/account/calendar-subscriptions', ['url' => $address, 'name' => 'probe']);
        }

        $this->assertSame(0, CalendarSubscription::query()->count());
        Http::assertNothingSent();
    }

    /**
     * A host with no dot is a container name — `db`, `redis`, `app`.
     */
    public function test_a_bare_container_name_is_refused(): void
    {
        Http::fake();

        $this->actingAs($this->reader)
            ->post('/account/calendar-subscriptions', ['url' => 'http://db/cal.ics', 'name' => 'probe']);

        $this->assertSame(0, CalendarSubscription::query()->count());
    }

    // ------------------------------------------------------------ accepting

    public function test_a_public_calendar_is_subscribed_and_its_events_cached(): void
    {
        $this->fakeFeed($this->icsBody());

        $this->actingAs($this->reader)->post('/account/calendar-subscriptions', [
            'url' => self::FEED,
            'name' => 'Team',
        ]);

        $subscription = CalendarSubscription::query()->firstOrFail();

        $this->assertSame((int) $this->reader->id, (int) $subscription->user_id);
        $this->assertSame('Team', $subscription->name);
        $this->assertSame(self::FEED, $subscription->url);

        // ⚠️ AND THE ADDRESS IS NOT IN THE ROW IN CLEAR. It is a credential for
        // somebody else's calendar; the cast is what stands between a database
        // dump and a stranger reading their week.
        $stored = (string) DB::table('calendar_subscriptions')->value('url');
        $this->assertNotSame(self::FEED, $stored);

        // The one-day all-day event, and the timed one.
        $this->assertSame(2, SubscriptionEvent::query()->count());
    }

    /**
     * ⚠️ `webcal://` IS WHAT APPLE AND GOOGLE HAND OUT. No server speaks it, so
     * refusing it would refuse the address most readers will actually paste.
     */
    public function test_a_webcal_address_is_rewritten_and_accepted(): void
    {
        $this->fakeFeed($this->icsBody());

        $this->actingAs($this->reader)->post('/account/calendar-subscriptions', [
            'url' => 'webcal://calendar.acmecorp.com/staff/basic.ics',
            'name' => 'Team',
        ]);

        $this->assertSame(self::FEED, CalendarSubscription::query()->firstOrFail()->url);
    }

    /**
     * The commonest reader mistake: the calendar's web page, not its `.ics`.
     * The row is KEPT with the reason on it — a provider that was briefly slow
     * is not a wrong address — but nothing is cached from it.
     */
    public function test_a_sign_in_page_is_recorded_as_an_error_rather_than_cached(): void
    {
        $this->fakeFeed('<!doctype html><html><body>Sign in</body></html>');

        $this->actingAs($this->reader)->post('/account/calendar-subscriptions', [
            'url' => self::FEED,
            'name' => 'Team',
        ]);

        $subscription = CalendarSubscription::query()->firstOrFail();

        $this->assertNotNull($subscription->last_error);
        $this->assertSame(0, SubscriptionEvent::query()->count());
    }

    public function test_the_same_address_cannot_be_subscribed_twice(): void
    {
        $this->fakeFeed($this->icsBody());

        for ($i = 0; $i < 2; $i++) {
            $this->actingAs($this->reader)
                ->post('/account/calendar-subscriptions', ['url' => self::FEED, 'name' => 'Team']);
        }

        $this->assertSame(1, CalendarSubscription::query()->count());
    }

    // ------------------------------------------------------------ the cache

    /**
     * ⚠️ 304 IS A SUCCESS AND MUST NOT EMPTY THE GRID. It is the answer to
     * nearly every one of ninety-six polls a day, and treating it as "no
     * events" would blank the calendar between changes.
     */
    public function test_a_not_modified_answer_keeps_the_events_and_records_no_error(): void
    {
        // ⚠️ A SEQUENCE, NOT TWO `Http::fake()` CALLS. The second call MERGES
        // its stubs with the first rather than replacing them, so the original
        // `*` still matches and the 304 never arrives — which is a property of
        // the fake, and cost this test a wrong diagnosis once already.
        Http::fakeSequence()
            ->push($this->icsBody(), 200, ['ETag' => '"v1"'])
            ->push('', 304);

        $this->actingAs($this->reader)
            ->post('/account/calendar-subscriptions', ['url' => self::FEED, 'name' => 'Team']);

        $subscription = CalendarSubscription::query()->firstOrFail();
        $this->assertSame('"v1"', $subscription->etag);
        $this->assertSame(2, SubscriptionEvent::query()->count());

        $count = app(SubscriptionSync::class)->sync($subscription->fresh());

        $this->assertNull($count, 'A 304 should report "nothing to do" rather than zero events.');
        $this->assertSame(2, SubscriptionEvent::query()->count());
        $this->assertNull($subscription->fresh()->last_error);
    }

    /**
     * ⚠️ REPLACE, NOT MERGE. An event removed at the far end is simply absent
     * from the next document — there is no tombstone — so anything surviving a
     * fetch it was not in is a meeting drawn on a day it is not happening.
     */
    public function test_a_second_fetch_replaces_the_window_rather_than_adding_to_it(): void
    {
        // The calendar as it is, then the same calendar with one event gone.
        // A sequence, for the reason given in the 304 test above.
        Http::fakeSequence()
            ->push($this->icsBody(), 200)
            ->push($this->icsBody(false), 200);

        $this->actingAs($this->reader)
            ->post('/account/calendar-subscriptions', ['url' => self::FEED, 'name' => 'Team']);

        $this->assertSame(2, SubscriptionEvent::query()->count());

        app(SubscriptionSync::class)->sync(CalendarSubscription::query()->firstOrFail());

        $this->assertSame(1, SubscriptionEvent::query()->count());
    }

    /**
     * ⚠️ HIDING DROPS THE CACHE AT ONCE, not at the next sync. A quarter of an
     * hour of the events still being there reads as the control not working.
     */
    public function test_hiding_a_subscription_removes_its_events_immediately(): void
    {
        $this->fakeFeed($this->icsBody());

        $this->actingAs($this->reader)
            ->post('/account/calendar-subscriptions', ['url' => self::FEED, 'name' => 'Team']);

        $subscription = CalendarSubscription::query()->firstOrFail();

        // The unticked checkbox is simply absent from a real browser's payload.
        $this->actingAs($this->reader)
            ->post('/account/calendar-subscriptions/' . $subscription->id, ['name' => 'Team']);

        $this->assertFalse((bool) $subscription->fresh()->is_shown);
        $this->assertSame(0, SubscriptionEvent::query()->count());
    }

    // -------------------------------------------------- what a review found

    /**
     * ⚠️ A RENAME THAT NAMES NO COLOUR CHANGES NO COLOUR. The update used to
     * pass 0 as the palette sequence, so a payload without `color` — which is
     * what a row whose colour is not in the palette posts, because no radio is
     * checked — silently repainted the subscription blue.
     */
    public function test_a_rename_that_posts_no_colour_keeps_the_colour(): void
    {
        $this->fakeFeed($this->icsBody());

        $this->actingAs($this->reader)
            ->post('/account/calendar-subscriptions', ['url' => self::FEED, 'name' => 'Team']);

        $subscription = CalendarSubscription::query()->firstOrFail();
        $subscription->forceFill(['color' => '#8e24aa'])->save();

        $this->actingAs($this->reader)->post(
            '/account/calendar-subscriptions/' . $subscription->id,
            ['name' => 'Renamed', 'is_shown' => '1']
        );

        $subscription = $subscription->fresh();

        $this->assertSame('Renamed', $subscription->name);
        $this->assertSame('#8e24aa', $subscription->color, 'A plain rename repainted the calendar.');
    }

    /**
     * ⚠️ COMING BACK INTO VIEW FETCHES NOW. Hiding deletes the cached events
     * and the sweep only walks shown rows, so without this the reader ticks a
     * calendar back on and gets an empty one until the next quarter hour —
     * above a `last_synced_at` still claiming it was up to date.
     */
    public function test_re_showing_a_subscription_refetches_it_at_once(): void
    {
        Http::fakeSequence()
            ->push($this->icsBody(), 200)
            ->push($this->icsBody(), 200);

        $this->actingAs($this->reader)
            ->post('/account/calendar-subscriptions', ['url' => self::FEED, 'name' => 'Team']);

        $subscription = CalendarSubscription::query()->firstOrFail();

        // Hide: the events go.
        $this->actingAs($this->reader)
            ->post('/account/calendar-subscriptions/' . $subscription->id, ['name' => 'Team']);
        $this->assertSame(0, SubscriptionEvent::query()->count());

        // A minute on, past the refresh throttle the re-show shares.
        $this->travel(61)->seconds();

        // Show again: they come straight back.
        $this->actingAs($this->reader)->post(
            '/account/calendar-subscriptions/' . $subscription->id,
            ['name' => 'Team', 'is_shown' => '1']
        );

        $this->assertSame(2, SubscriptionEvent::query()->count());
        $this->assertNotNull($subscription->fresh()->last_synced_at);
    }

    /**
     * ⚠️ A PROVIDER THAT DROPS ETag ONCE MUST NOT LOSE IT FOR EVER. Writing the
     * null through disabled the conditional fetch permanently: every poll a
     * full download and a full re-expansion, with nothing on screen to show it.
     */
    public function test_a_response_without_an_etag_keeps_the_stored_one(): void
    {
        Http::fakeSequence()
            ->push($this->icsBody(), 200, ['ETag' => '"v1"'])
            ->push($this->icsBody(), 200);

        $this->actingAs($this->reader)
            ->post('/account/calendar-subscriptions', ['url' => self::FEED, 'name' => 'Team']);

        $subscription = CalendarSubscription::query()->firstOrFail();
        $this->assertSame('"v1"', $subscription->etag);

        app(SubscriptionSync::class)->sync($subscription->fresh());

        $this->assertSame('"v1"', $subscription->fresh()->etag);
    }

    /**
     * ⚠️ A NON-200 2xx STILL CARRIES A CALENDAR. Guarding the streaming read on
     * `=== 200` meant a 203 came back as an empty body, which the parser then
     * reported as "that address answered with nothing" against a working feed.
     */
    public function test_a_203_answer_is_still_read_as_a_calendar(): void
    {
        Http::fake(['*' => fn () => Http::response($this->icsBody(), 203)]);

        $this->actingAs($this->reader)
            ->post('/account/calendar-subscriptions', ['url' => self::FEED, 'name' => 'Team']);

        $this->assertNull(CalendarSubscription::query()->firstOrFail()->last_error);
        $this->assertSame(2, SubscriptionEvent::query()->count());
    }

    /**
     * ⚠️ A CUT DOCUMENT IS AN ERROR, NOT A SHORTER CALENDAR. Silently, the
     * forgiving parser either blames the provider or stores whichever events
     * happened to fit — a partial year that looks whole.
     */
    public function test_a_document_over_the_cap_is_refused_rather_than_truncated(): void
    {
        config(['tasks.subscriptions.max_bytes' => 4096]);

        // Comfortably past the 4 KB floor the fetcher enforces.
        $padding = str_repeat("X-FILLER:" . str_repeat('a', 200) . "\r\n", 60);
        $this->fakeFeed(str_replace('END:VCALENDAR', $padding . 'END:VCALENDAR', $this->icsBody()));

        $this->actingAs($this->reader)
            ->post('/account/calendar-subscriptions', ['url' => self::FEED, 'name' => 'Team']);

        $subscription = CalendarSubscription::query()->firstOrFail();

        $this->assertNotNull($subscription->last_error);
        $this->assertStringContainsString('larger', (string) $subscription->last_error);
        $this->assertSame(0, SubscriptionEvent::query()->count());
    }

    /**
     * After an APP_KEY rotation the address will not decrypt. The row has to
     * say so rather than drawing a blank host and a nameless calendar.
     */
    public function test_an_unreadable_address_is_named_as_one(): void
    {
        $this->fakeFeed($this->icsBody());

        $this->actingAs($this->reader)
            ->post('/account/calendar-subscriptions', ['url' => self::FEED, 'name' => 'Team']);

        $subscription = CalendarSubscription::query()->firstOrFail();

        // ⚠️ THE SHAPE OF A LARAVEL PAYLOAD, WITH CONTENTS THAT WILL NOT OPEN.
        // EncryptedCredential checks the SHAPE before it reaches for a key —
        // deliberately, so a plaintext value written before the column was
        // encrypted still reads — and a blob that is merely base64 nonsense
        // takes that passthrough instead of the branch under test here.
        DB::table('calendar_subscriptions')
            ->where('id', $subscription->id)
            ->update(['url' => base64_encode((string) json_encode([
                'iv' => base64_encode(random_bytes(16)),
                'value' => base64_encode(random_bytes(32)),
                'mac' => str_repeat('a', 64),
                'tag' => '',
            ]))]);

        $this->assertSame(
            CalendarSubscription::UNREADABLE,
            CalendarSubscription::query()->findOrFail($subscription->id)->maskedUrl()
        );
    }

    // ------------------------------------------------------------ ownership

    public function test_one_reader_cannot_touch_another_readers_subscription(): void
    {
        $this->fakeFeed($this->icsBody());

        $this->actingAs($this->colleague)
            ->post('/account/calendar-subscriptions', ['url' => self::FEED, 'name' => 'Theirs']);

        $theirs = CalendarSubscription::query()->firstOrFail();

        $this->actingAs($this->reader)
            ->post('/account/calendar-subscriptions/' . $theirs->id, ['name' => 'Mine now', 'is_shown' => '1']);
        $this->actingAs($this->reader)
            ->post('/account/calendar-subscriptions/' . $theirs->id . '/delete');

        $theirs = $theirs->fresh();

        $this->assertNotNull($theirs, 'One reader deleted another reader\'s subscription.');
        $this->assertSame('Theirs', $theirs->name);
    }

    /**
     * ⚠️ THE CASCADE IS IN THE SERVICE — there is no hard foreign key on these
     * tables, so nothing else would remove the events.
     */
    public function test_removing_a_subscription_takes_its_events_with_it(): void
    {
        $this->fakeFeed($this->icsBody());

        $this->actingAs($this->reader)
            ->post('/account/calendar-subscriptions', ['url' => self::FEED, 'name' => 'Team']);

        $subscription = CalendarSubscription::query()->firstOrFail();

        $this->actingAs($this->reader)
            ->post('/account/calendar-subscriptions/' . $subscription->id . '/delete');

        $this->assertSame(0, CalendarSubscription::query()->count());
        $this->assertSame(0, SubscriptionEvent::query()->count());
    }

    // ------------------------------------------------- the two React shapes

    /**
     * ⚠️ THE ADDRESS IS A BEARER CREDENTIAL AND IS NOT ON EITHER PAYLOAD, IN
     * ANY SHAPE. The Blade drew `maskedUrl()` and refused `old('url')`; a prop
     * would be worse than either, because an Inertia page's props live in the
     * document's own script block AND in history.state, where a reader would
     * never think to look for one. This searches the RAW body of both answers
     * for the secret part of the address.
     */
    public function test_the_subscribe_section_answers_both_react_shapes_and_never_the_address(): void
    {
        $secret = 'https://calendar.acmecorp.com/s3cret-path-9f3a/basic.ics';

        $this->fakeFeed($this->icsBody());

        $this->actingAs($this->reader)
            ->post('/account/calendar-subscriptions', ['url' => $secret, 'name' => 'Staff'])
            ->assertStatus(302);

        $this->assertSame(1, CalendarSubscription::query()->count());

        // The page first: `withHeaders()` persists for the rest of the test.
        $this->actingAs($this->reader)
            ->get('/account/calendar-feeds?section=subscribe')
            ->assertStatus(200)
            ->assertInertia(fn (AssertableInertia $page) => $page
                ->component('Account/CalendarFeeds')
                ->where('section', 'subscribe')
                ->where('feeds', null)
                ->where('google', null)
                ->where('subscribe.rows.0.name', 'Staff')
                ->where('subscribe.rows.0.host', 'calendar.acmecorp.com/…')
                ->where('subscribe.rows.0.hostNote', null))
            ->assertDontSee('s3cret-path-9f3a', false);

        $this->actingAs($this->reader)
            ->withHeaders(['X-Tasks-Panel' => '1'])
            ->getJson('/account/calendar-feeds?section=subscribe')
            ->assertStatus(200)
            ->assertJsonPath('subscribe.rows.0.host', 'calendar.acmecorp.com/…')
            ->assertDontSee('s3cret-path-9f3a', false)
            // The create form carries no refill of any kind — the Blade's
            // deliberate refusal of `old('url')`, restated as a shape.
            ->assertJsonMissingPath('subscribe.create.url');

        $this->flushHeaders();
    }

    /**
     * ⚠️ EVERY ACT ANSWERS THE DIALOG NAMING `subscribe`, so a save made from
     * this section redraws THIS section rather than the tab's default.
     */
    public function test_the_writes_answer_the_dialog_naming_the_subscribe_section(): void
    {
        $this->fakeFeed($this->icsBody());

        $this->actingAs($this->reader)
            ->withHeaders(['X-Tasks-Panel' => '1', 'X-Requested-With' => 'XMLHttpRequest'])
            ->post('/account/calendar-subscriptions', ['url' => self::FEED, 'name' => 'Staff'])
            ->assertStatus(200)
            ->assertJsonPath('section', 'subscribe')
            ->assertJsonStructure(['ok', 'message', 'status', 'section']);

        $row = CalendarSubscription::query()->firstOrFail();

        // ⚠️ THE RENAME CARRIES NO ADDRESS AND MUST NOT NEED ONE. Sharing the
        // store request made every rename bounce on a `url` rule for a field
        // this form does not have — and must not have.
        $this->actingAs($this->reader)
            ->withHeaders(['X-Tasks-Panel' => '1', 'X-Requested-With' => 'XMLHttpRequest'])
            ->post('/account/calendar-subscriptions/' . (int) $row->id, [
                'name' => 'Renamed from the dialog',
                'color' => '#0b8043',
                'is_shown' => '1',
            ])
            ->assertStatus(200)
            ->assertJsonPath('section', 'subscribe')
            ->assertJsonPath('ok', true);

        $this->flushHeaders();

        $this->assertSame('Renamed from the dialog', (string) $row->fresh()->name);
    }

    /**
     * ⚠️ A REFUSAL IS THE ENVELOPE THE DIALOG READS, WHICH IS WHAT REPARENTING
     * THESE TWO REQUEST CLASSES BOUGHT. They extended Laravel's own
     * `FormRequest` until this batch, so a `fetch` caller got the stock
     * `{message, errors}` and none of this product's ~770 other fetch callers'
     * shape. `$respondsWithJson = false` keeps a classic browser post bouncing
     * back to the screen exactly as before.
     */
    public function test_a_refused_subscription_answers_422_with_the_field_named(): void
    {
        $this->actingAs($this->reader)
            ->withHeaders(['X-Tasks-Panel' => '1', 'X-Requested-With' => 'XMLHttpRequest'])
            ->post('/account/calendar-subscriptions', ['name' => 'No address at all'])
            ->assertStatus(422)
            ->assertJsonPath('success', false)
            ->assertJsonStructure(['success', 'error', 'message', 'errors' => ['url']]);

        $this->flushHeaders();

        $this->assertSame(0, CalendarSubscription::query()->count());
    }

    /** And a colour outside the closed list is refused the same way. */
    public function test_a_colour_outside_the_list_is_refused_with_the_field_named(): void
    {
        $this->fakeFeed($this->icsBody());

        $this->actingAs($this->reader)
            ->post('/account/calendar-subscriptions', ['url' => self::FEED, 'name' => 'Staff'])
            ->assertStatus(302);

        $row = CalendarSubscription::query()->firstOrFail();

        $this->actingAs($this->reader)
            ->withHeaders(['X-Tasks-Panel' => '1', 'X-Requested-With' => 'XMLHttpRequest'])
            ->post('/account/calendar-subscriptions/' . (int) $row->id, ['color' => 'javascript:alert(1)'])
            ->assertStatus(422)
            ->assertJsonStructure(['success', 'error', 'message', 'errors' => ['color']]);

        $this->flushHeaders();
    }

    /** A classic browser post still bounces back to the screen, as it always did. */
    public function test_a_browser_form_still_bounces_back_rather_than_answering_json(): void
    {
        $this->actingAs($this->reader)
            ->post('/account/calendar-subscriptions', ['name' => 'No address at all'])
            ->assertStatus(302)
            ->assertSessionHasErrors('url');
    }

    // -------------------------------------------------------------- helpers

    /**
     * @param string $body
     * @return void
     */
    private function fakeFeed(string $body): void
    {
        // ⚠️ A CLOSURE, NOT A SHARED RESPONSE. `Http::response(...)` builds ONE
        // instance and the fake hands it back for every matching request — and
        // this fetcher streams the body, so a second fetch reads a stream
        // already at EOF and sees an empty calendar. Production never does
        // that: Guzzle builds a fresh stream per request.
        Http::fake(['*' => fn () => Http::response($body, 200, ['Content-Type' => 'text/calendar'])]);
    }

    /**
     * A calendar with one all-day event and one timed event.
     *
     * @param bool $both Whether the timed one is in it.
     * @return string
     */
    private function icsBody(bool $both = true): string
    {
        $timed = $both
            ? "BEGIN:VEVENT\r\nUID:timed\r\nDTSTART:20260828T120000Z\r\nDTEND:20260828T130000Z\r\n"
                . "SUMMARY:Call\r\nEND:VEVENT\r\n"
            : '';

        return "BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:-//test//EN\r\n"
            . "BEGIN:VEVENT\r\nUID:allday\r\nDTSTART;VALUE=DATE:20260826\r\nDTEND;VALUE=DATE:20260827\r\n"
            . "SUMMARY:Day off\r\nEND:VEVENT\r\n"
            . $timed
            . "END:VCALENDAR\r\n";
    }

    /**
     * @param string $name
     * @return User
     */
    private function admin(string $name): User
    {
        $id = (int) DB::table('users')->insertGetId([
            'username' => $name,
            'email' => $name . '@example.test',
            'full_name' => ucfirst($name),
            'is_superadmin' => false,
        ]);

        DB::table('tenant_users')->insertOrIgnore([
            'tenant_id' => self::TENANT,
            'user_id' => $id,
            'role' => 'member',
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        return User::findOrFail($id);
    }

    /**
     * @return void
     */
    private function buildSchema(): void
    {
        // Nothing to build: the baseline migration owns the schema, and
        // Tests\TestCase runs it once per suite. This method used to
        // assemble the tables by requiring migration files by name.
        \App\Support\Settings::clearCache();
    }
}
