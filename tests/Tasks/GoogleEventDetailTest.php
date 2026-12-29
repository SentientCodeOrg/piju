<?php

namespace SentientOS\Tests\Tasks;

use App\Models\GoogleAccount;
use App\Models\GoogleCalendar;
use App\Models\GoogleEvent;
use App\Models\User;
use App\Services\Google\GoogleCalendarReader;
use Illuminate\Support\Facades\DB;
use Tests\TestCase;

/**
 * Opening a meeting HERE, and telling one to be quiet.
 *
 * ⚠️ THE WHOLE FEATURE EXISTS BECAUSE THE CHIP WAS A LINK. A Google event on
 * the grid was an `<a href>` to calendar.google.com, so every question a reader
 * has about a meeting — who is coming, what it is about, where the call is —
 * cost them the month they were reading and a trip to somebody else's website.
 * Every answer already sat in the cache the grid is drawn from.
 *
 * ⚠️ AND THE SCOPE CHECK IS THE ONE THING THAT MUST NOT SLIP. A meeting is
 * reachable only through an account whose `user_id` is the session's admin, and
 * only while its calendar is still ticked — so somebody else's event, an event
 * from a calendar the reader has hidden, and an event that was never cached are
 * ONE answer: 404. Anything that told them apart would be this product
 * confirming that a meeting exists somewhere.
 *
 * ⚠️ HIDING IS NOT REMOVING, and the second half of this file is about that
 * being true rather than merely intended: the chip stays on the grid, the row
 * lands in a table of the reader's OWN answers, and `google_events` is
 * untouched — which it has to be, because the sync deletes and rebuilds that
 * table every run.
 */
final class GoogleEventDetailTest extends TestCase
{
    private User $reader;
    private User $colleague;

    protected function setUp(): void
    {
        parent::setUp();

        $this->reader = $this->admin('reader');
        $this->colleague = $this->admin('colleague');
    }

    // ------------------------------------------------------------ the panel

    public function test_the_panel_answers_with_everything_the_meeting_says(): void
    {
        $this->meetingFor($this->reader, [
            'google_event_id' => 'evt-detail',
            'title' => 'Quarterly review',
            'description' => "Numbers first.\nSlides after.",
            'location' => 'Meeting room 3',
            'organizer' => 'Ada Lovelace',
            'conference_url' => 'https://meet.google.com/abc-defg-hij',
            // ⚠️ ARRAYS HERE, ENCODED STRINGS IN THE SYNC, and both are right.
            // The model casts these two columns, so Eloquent encodes on the way
            // in — while GoogleCalendarSync inserts through the QUERY BUILDER in
            // chunks, which casts nothing, so the normaliser hands it JSON. A
            // pre-encoded string given to `create()` would be encoded twice and
            // read back as a string, which is exactly the shape that makes the
            // guest list silently empty.
            'attendees' => [
                'count' => 2,
                'people' => [
                    ['name' => 'Ada', 'email' => 'ada@example.com', 'status' => 'accepted', 'self' => false, 'optional' => false],
                    ['name' => 'Grace', 'email' => 'grace@example.com', 'status' => 'needsAction', 'self' => true, 'optional' => true],
                ],
            ],
            'attachments' => [
                ['url' => 'https://drive.google.com/file/d/abc/view', 'title' => 'Q3.xlsx', 'mime' => 'application/pdf'],
            ],
        ]);

        $response = $this->actingAs($this->reader)
            ->getJson('/account/google-calendar/event?id=evt-detail');

        $response->assertOk();
        $response->assertJsonPath('success', true);
        $response->assertJsonPath('event.title', 'Quarterly review');
        $response->assertJsonPath('event.location', 'Meeting room 3');
        $response->assertJsonPath('event.organizer', 'Ada Lovelace');
        $response->assertJsonPath('event.conference_url', 'https://meet.google.com/abc-defg-hij');
        $response->assertJsonPath('event.attendee_count', 2);
        $response->assertJsonPath('event.attendees.1.self', true);
        // ⚠️ THE WAY OUT TO GOOGLE IS STILL THERE. This replaces the chip being
        // a link; it does not replace Google, where the meeting is edited.
        $response->assertJsonPath('event.url', 'https://www.google.com/calendar/event?eid=abc');
        $response->assertJsonPath('event.attachments.0.url', 'https://drive.google.com/file/d/abc/view');
        $response->assertJsonPath('event.hidden', false);
        // The calendar it came off, and one line saying when — both drawn in
        // the head of the panel.
        $response->assertJsonPath('event.calendar', 'Work');
        $this->assertNotSame('', (string) $response->json('event.when'));
    }

    /**
     * ⚠️ ONE ANSWER FOR TWO QUESTIONS. Somebody else's meeting and a meeting
     * that was never cached are the same 404 — see the class docblock.
     */
    public function test_a_colleagues_meeting_is_not_readable(): void
    {
        $this->meetingFor($this->colleague, ['google_event_id' => 'evt-hers']);

        $this->actingAs($this->reader)
            ->getJson('/account/google-calendar/event?id=evt-hers')
            ->assertStatus(404);

        $this->actingAs($this->reader)
            ->getJson('/account/google-calendar/event?id=evt-never-existed')
            ->assertStatus(404);
    }

    /**
     * ⚠️ UN-TICKING A CALENDAR TAKES ITS EVENTS OFF THE GRID AT ONCE, before
     * any sync — GoogleEvent::scopeInWindowFor() joins on `is_shown` for
     * exactly that reason. A panel that still answered for one of them would be
     * the one place in the product where a hidden calendar is readable.
     */
    public function test_a_meeting_on_an_unticked_calendar_is_not_readable(): void
    {
        $this->meetingFor($this->reader, ['google_event_id' => 'evt-hidden-cal'], false);

        $this->actingAs($this->reader)
            ->getJson('/account/google-calendar/event?id=evt-hidden-cal')
            ->assertStatus(404);
    }

    public function test_a_signed_out_reader_gets_no_meeting(): void
    {
        $this->meetingFor($this->reader, ['google_event_id' => 'evt-detail']);

        // 401 rather than a redirect: this is asked with `Accept:
        // application/json`, and the panel that asks it is a modal over a page
        // that would have to reload to sign in anyway.
        $this->getJson('/account/google-calendar/event?id=evt-detail')->assertStatus(401);
    }

    // ------------------------------------------------------------- the hides

    /**
     * ⚠️ THE CHIP STAYS. Nothing about `google_events` changes: the reader's
     * answer goes in a table of its own, keyed by GOOGLE's event id, and the
     * grid draws the meeting faintly.
     */
    public function test_hiding_a_meeting_writes_the_readers_answer_and_leaves_the_event_alone(): void
    {
        $this->meetingFor($this->reader, ['google_event_id' => 'evt-loud']);

        $this->actingAs($this->reader)
            ->postJson('/account/google-calendar/event/hide', ['id' => 'evt-loud', 'hidden' => true])
            ->assertOk()
            ->assertJsonPath('hidden', true);

        $this->assertDatabaseHas('google_event_hides', [
            'user_id' => $this->reader->id,
            'google_event_id' => 'evt-loud',
        ]);

        // The meeting itself is untouched — hiding is not removing.
        $this->assertDatabaseHas('google_events', ['google_event_id' => 'evt-loud']);

        $chips = app(GoogleCalendarReader::class)
            ->chips((int) $this->reader->id, '2026-08-01', '2026-09-30', '(Busy)');

        $this->assertCount(1, $chips);
        $this->assertTrue($chips[0]['event_hidden'], 'The chip is still drawn, and drawn faintly.');
    }

    /**
     * ⚠️ THE STATE ASKED FOR, NOT A TOGGLE. Two panels open on one meeting, or
     * a double press on a slow connection, both end where the reader last said
     * — and the unique key is what makes the second post a no-op rather than a
     * 500.
     */
    public function test_hiding_twice_is_one_row_and_showing_takes_it_back(): void
    {
        $this->meetingFor($this->reader, ['google_event_id' => 'evt-loud']);

        foreach ([true, true] as $ignored) {
            $this->actingAs($this->reader)
                ->postJson('/account/google-calendar/event/hide', ['id' => 'evt-loud', 'hidden' => true])
                ->assertOk();
        }

        $this->assertSame(1, DB::table('google_event_hides')
            ->where('user_id', $this->reader->id)
            ->where('google_event_id', 'evt-loud')
            ->count());

        $this->actingAs($this->reader)
            ->postJson('/account/google-calendar/event/hide', ['id' => 'evt-loud', 'hidden' => false])
            ->assertOk()
            ->assertJsonPath('hidden', false);

        $this->assertDatabaseMissing('google_event_hides', [
            'user_id' => $this->reader->id,
            'google_event_id' => 'evt-loud',
        ]);
    }

    /**
     * ⚠️ ONE PERSON'S ANSWER ABOUT THEIR OWN WEEK. Two readers can be in the
     * same meeting and disagree about whether they want to see it, and the
     * table is keyed `(user_id, google_event_id)` so that they can.
     */
    public function test_one_readers_hide_is_not_another_readers(): void
    {
        $this->meetingFor($this->reader, ['google_event_id' => 'evt-shared']);
        $this->meetingFor($this->colleague, ['google_event_id' => 'evt-shared']);

        $this->actingAs($this->reader)
            ->postJson('/account/google-calendar/event/hide', ['id' => 'evt-shared', 'hidden' => true])
            ->assertOk();

        $hers = app(GoogleCalendarReader::class)
            ->chips((int) $this->colleague->id, '2026-08-01', '2026-09-30', '(Busy)');

        $this->assertCount(1, $hers);
        $this->assertFalse($hers[0]['event_hidden']);
    }

    /**
     * ⚠️ NOT CHECKED AGAINST THE EVENT EXISTING, deliberately — and this pins
     * that as a decision rather than an oversight. The id is a string this
     * reader saw only because the event was on their own grid; the row grants
     * nothing and is read by nothing but their own calendar. An id naming no
     * cached event is the ordinary case of a meeting that has scrolled out of
     * the six-month window, and a foreign key would throw the answer away
     * exactly when the reader scrolled back to it.
     */
    public function test_hiding_a_meeting_outside_the_cached_window_is_still_remembered(): void
    {
        $this->actingAs($this->reader)
            ->postJson('/account/google-calendar/event/hide', ['id' => 'evt-far-future', 'hidden' => true])
            ->assertOk()
            ->assertJsonPath('hidden', true);

        $this->assertDatabaseHas('google_event_hides', [
            'user_id' => $this->reader->id,
            'google_event_id' => 'evt-far-future',
        ]);
    }

    public function test_a_hide_with_no_id_is_refused(): void
    {
        $this->actingAs($this->reader)
            ->postJson('/account/google-calendar/event/hide', ['hidden' => true])
            ->assertStatus(422);

        $this->assertSame(0, DB::table('google_event_hides')->count());
    }

    // ------------------------------------------------------------- fixtures

    /**
     * One cached meeting on one ticked calendar of one reader's account.
     *
     * @param User $owner
     * @param array<string, mixed> $attributes
     * @param bool $shown Whether the calendar it hangs off is still ticked.
     * @return GoogleEvent
     */
    private function meetingFor(User $owner, array $attributes = [], bool $shown = true): GoogleEvent
    {
        $account = GoogleAccount::create([
            'user_id' => $owner->id,
            'account_email' => $owner->email,
        ]);

        $calendar = GoogleCalendar::create([
            'account_id' => $account->id,
            'google_calendar_id' => 'cal-' . $owner->id,
            'summary' => 'Work',
            'color' => '#4285f4',
            'is_primary' => true,
            'is_shown' => $shown,
        ]);

        return GoogleEvent::create($attributes + [
            'account_id' => $account->id,
            'calendar_id' => $calendar->id,
            'google_event_id' => 'evt-1',
            'title' => 'Quarterly review',
            'start_date' => '2026-08-26',
            'end_date' => '2026-08-26',
            'start_time' => '14:30:00',
            'end_time' => '15:30:00',
            'all_day' => false,
            'duration_minutes' => 60,
            'html_link' => 'https://www.google.com/calendar/event?eid=abc',
        ]);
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
}
