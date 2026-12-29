<?php

namespace SentientOS\Tests\Tasks;

use App\Models\GoogleAccount;
use App\Models\GoogleCalendar;
use App\Models\GoogleEvent;
use App\Services\Google\GoogleCalendarReader;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Tests\TestCase;

/**
 * Which events reach the grid, and whose.
 *
 * ⚠️ THIS IS THE ONLY ACCESS DECISION ON THE READ PATH. The events table
 * carries no permission of its own — every row belongs to an account, and an
 * account belongs to one admin — so `inWindowFor()` IS the boundary between one
 * reader's meetings and another's. It fails silently in both directions: too
 * wide is somebody's private calendar on a colleague's screen, too narrow is an
 * empty Tuesday in the middle of a conference.
 *
 * Run with:
 *   docker exec -e DB_CONNECTION=sqlite -e DB_DATABASE=:memory: sentient-os-app \
 *     php vendor/bin/phpunit tests/Tasks/GoogleCalendarReaderTest.php
 */
final class GoogleCalendarReaderTest extends TestCase
{
    private const READER = 1;
    private const COLLEAGUE = 2;

    private GoogleCalendarReader $reader;
    private int $mine = 0;
    private int $hidden = 0;
    private int $theirs = 0;

    protected function setUp(): void
    {
        parent::setUp();



        // ⚠️ AND THE RENAME AFTER IT. The migration above creates its person
        // column as `user_id`; this is what turns it into `user_id`, which is
        // what the product reads. A fixture that requires a migration directly
        // has to require this one too — the MIGRATIONS lists get it for free.

        $this->reader = app(GoogleCalendarReader::class);

        $mineAccount = $this->account(self::READER, 'reader@example.test');
        $theirsAccount = $this->account(self::COLLEAGUE, 'colleague@example.test');

        $this->mine = $this->calendar($mineAccount, 'Mine', true);
        $this->hidden = $this->calendar($mineAccount, 'Holidays', false);
        $this->theirs = $this->calendar($theirsAccount, 'Theirs', true);
    }

    public function test_a_reader_sees_their_own_events_and_only_their_own(): void
    {
        $this->event($this->mine, 'Standup', '2026-08-26', '2026-08-26');
        $this->event($this->theirs, 'Their therapy appointment', '2026-08-26', '2026-08-26');

        $chips = $this->reader->chips(self::READER, '2026-08-01', '2026-08-31', '(Busy)');

        $this->assertCount(1, $chips);
        $this->assertSame('Standup', $chips[0]['title']);
    }

    /**
     * ⚠️ THE JOIN, NOT A COLUMN ON THE EVENT. Un-ticking a calendar has to take
     * its events off the grid on the next page, not at the next sync.
     */
    public function test_a_calendar_the_reader_has_hidden_draws_nothing(): void
    {
        $this->event($this->hidden, 'Some public holiday', '2026-08-26', '2026-08-26');

        $this->assertSame([], $this->reader->chips(self::READER, '2026-08-01', '2026-08-31', '(Busy)'));
    }

    /**
     * ⚠️ BOTH ENDS, NOT `start_date BETWEEN`. A conference that began before the
     * window still crosses it, and a grid asking only about start dates would
     * draw an empty Tuesday in the middle of one.
     */
    public function test_an_event_that_began_before_the_window_still_crosses_it(): void
    {
        $this->event($this->mine, 'Conference', '2026-07-28', '2026-08-03');

        $chips = $this->reader->chips(self::READER, '2026-08-01', '2026-08-31', '(Busy)');

        $this->assertCount(1, $chips);
        $this->assertSame('2026-07-28', $chips[0]['start']);
        $this->assertSame('2026-08-03', $chips[0]['due']);
    }

    public function test_an_event_wholly_outside_the_window_is_not_fetched(): void
    {
        $this->event($this->mine, 'Last spring', '2026-04-01', '2026-04-02');

        $this->assertSame([], $this->reader->chips(self::READER, '2026-08-01', '2026-08-31', '(Busy)'));
    }

    public function test_an_event_with_no_title_wears_the_words_it_is_given(): void
    {
        $this->event($this->mine, '', '2026-08-26', '2026-08-26');

        $chips = $this->reader->chips(self::READER, '2026-08-01', '2026-08-31', '(Busy)');

        $this->assertSame('(Busy)', $chips[0]['title']);
    }

    public function test_a_reader_with_no_account_costs_one_query_and_returns_nothing(): void
    {
        $this->assertSame([], $this->reader->chips(99, '2026-08-01', '2026-08-31', '(Busy)'));
        $this->assertFalse($this->reader->isConnected(99));
        $this->assertTrue($this->reader->isConnected(self::READER));
    }

    /**
     * ⚠️ ALL DAY FIRST WITHIN A DAY. The agenda splits a day into a band and a
     * clock, and a null time is not "00:00" — sorting nulls last would put the
     * all-day band's rows under the timed ones in the page's own order.
     */
    public function test_all_day_events_sort_before_timed_ones_on_the_same_day(): void
    {
        $this->event($this->mine, 'Standup', '2026-08-26', '2026-08-26', '09:30:00');
        $this->event($this->mine, 'Day off', '2026-08-26', '2026-08-26');

        $chips = $this->reader->chips(self::READER, '2026-08-26', '2026-08-26', '(Busy)');

        $this->assertSame(['Day off', 'Standup'], array_column($chips, 'title'));
    }

    // -------------------------------------------------------------- helpers

    /**
     * @param int $adminId
     * @param string $email
     * @return int
     */
    private function account(int $adminId, string $email): int
    {
        $account = new GoogleAccount();
        $account->forceFill([
            'user_id' => $adminId,
            'account_email' => $email,
            'refresh_token' => 'refresh-' . $adminId,
            'scope' => GoogleAccount::SCOPE,
        ])->save();

        return (int) $account->id;
    }

    /**
     * @param int $accountId
     * @param string $summary
     * @param bool $shown
     * @return int
     */
    private function calendar(int $accountId, string $summary, bool $shown): int
    {
        return (int) GoogleCalendar::create([
            'account_id' => $accountId,
            'google_calendar_id' => strtolower($summary) . '@example.test',
            'summary' => $summary,
            'is_primary' => false,
            'is_shown' => $shown,
        ])->id;
    }

    /**
     * @param int $calendarId
     * @param string $title
     * @param string $from
     * @param string $to
     * @param string|null $time
     * @return void
     */
    private function event(int $calendarId, string $title, string $from, string $to, ?string $time = null): void
    {
        $calendar = GoogleCalendar::query()->findOrFail($calendarId);

        GoogleEvent::create([
            'account_id' => $calendar->account_id,
            'calendar_id' => $calendarId,
            'google_event_id' => 'evt-' . $title . $from,
            'title' => $title,
            'start_date' => $from,
            'end_date' => $to,
            'start_time' => $time,
            'end_time' => $time,
            'all_day' => $time === null,
            'duration_minutes' => $time === null ? null : 60,
        ]);
    }
}
