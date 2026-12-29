<?php

namespace SentientOS\Tests\Tasks;

use App\Services\Links\OutboundUrlGuard;
use App\Services\Subscriptions\IcsEventNormaliser;
use App\Services\Subscriptions\IcsFeedFetcher;
use App\Services\Subscriptions\IcsTooLarge;
use DateTimeImmutable;
use DateTimeZone;
use Illuminate\Http\Client\Request;
use Illuminate\Support\Facades\Http;
use Tests\TestCase;

/**
 * A hostile subscription feed: the fetch it rides and the expansion it asks for.
 *
 * Run with:
 *   PIJU_TEST_SUFFIX=you php vendor/bin/phpunit tests/Tasks/IcsFeedHardeningTest.php
 */
final class IcsFeedHardeningTest extends TestCase
{
    /**
     * ⚠️ `'stream' => true` SENDS GUZZLE TO PHP'S fopen WRAPPER, which ignores
     * `CURLOPT_RESOLVE` (the pin) and makes `timeout` per-read. The fetch must
     * reach the handler pinned, capped by a sink, and never streamed.
     */
    public function test_the_feed_is_fetched_pinned_over_curl_and_never_streamed(): void
    {
        $seen = null;

        Http::fake(function (Request $request, array $options) use (&$seen) {
            $seen = $options;

            return Http::response("BEGIN:VCALENDAR\r\nEND:VCALENDAR\r\n", 200);
        });

        $fetcher = new IcsFeedFetcher(new OutboundUrlGuard(static fn (): array => ['93.184.216.34']));
        $answer = $fetcher->fetch('https://calendar.acmecorp.com/basic.ics');

        self::assertSame(200, $answer['status']);
        self::assertIsArray($seen);
        self::assertEmpty($seen['stream'] ?? null, 'stream => true drops the DNS pin');
        self::assertSame(['calendar.acmecorp.com:443:93.184.216.34'], $seen['curl'][CURLOPT_RESOLVE] ?? null);
        self::assertArrayHasKey('sink', $seen);
    }

    /**
     * ⚠️ THE CAP IS AGGREGATE, AND IT BITES BEFORE THE MEMORY DOES. sabre limits
     * recurrences per UID (3500), so ten UIDs of 3400 instances each used to be
     * 34,000 cloned VEVENTs held at once before the 2000-row cap was looked at.
     */
    public function test_many_recurring_uids_are_refused_without_materialising_them(): void
    {
        $start = (new DateTimeImmutable('-1 day', new DateTimeZone('UTC')))->format('Ymd\THis\Z');
        $events = '';

        for ($i = 1; $i <= 10; $i++) {
            $events .= "BEGIN:VEVENT\r\nUID:u{$i}\r\nDTSTART:{$start}\r\nDURATION:PT1M\r\n"
                . "RRULE:FREQ=MINUTELY;COUNT=3400\r\nSUMMARY:x\r\nEND:VEVENT\r\n";
        }

        $ics = "BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:-//t//EN\r\n{$events}END:VCALENDAR\r\n";
        $utc = new DateTimeZone('UTC');

        memory_reset_peak_usage();
        $before = memory_get_usage();

        try {
            IcsEventNormaliser::rows($ics, new DateTimeImmutable('-1 month', $utc), new DateTimeImmutable('+6 months', $utc), $utc);
            self::fail('A feed expanding past the cap must be refused.');
        } catch (IcsTooLarge $e) {
            self::assertStringContainsString((string) IcsEventNormaliser::MAX_EVENTS, $e->getMessage());
        }

        self::assertLessThan(32 * 1024 * 1024, memory_get_peak_usage() - $before);
    }

    /**
     * ⚠️ THE WALK IS BUDGETED TOO, NOT ONLY WHAT IT KEEPS. Series whose every
     * occurrence falls BEFORE the window produce no rows, so MAX_EVENTS never
     * bites; each occurrence is still a step. Enough of them to exceed
     * MAX_STEPS must be refused on the step budget.
     */
    public function test_series_entirely_before_the_window_are_refused_on_the_step_budget(): void
    {
        $perSeries = 3000; // under sabre's per-UID 3500
        $uids = intdiv(IcsEventNormaliser::MAX_STEPS, $perSeries) + 1;
        $start = (new DateTimeImmutable('-1 year', new DateTimeZone('UTC')))->format('Ymd\THis\Z');
        $events = '';

        for ($i = 1; $i <= $uids; $i++) {
            $events .= "BEGIN:VEVENT\r\nUID:old{$i}\r\nDTSTART:{$start}\r\nDURATION:PT1M\r\n"
                . "RRULE:FREQ=MINUTELY;COUNT={$perSeries}\r\nSUMMARY:x\r\nEND:VEVENT\r\n";
        }

        $ics = "BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:-//t//EN\r\n{$events}END:VCALENDAR\r\n";
        $utc = new DateTimeZone('UTC');

        try {
            IcsEventNormaliser::rows($ics, new DateTimeImmutable('-1 month', $utc), new DateTimeImmutable('+6 months', $utc), $utc);
            self::fail('A feed walking past the step budget must be refused.');
        } catch (IcsTooLarge $e) {
            self::assertStringContainsString((string) IcsEventNormaliser::MAX_STEPS, $e->getMessage());
        }
    }

    public function test_more_recurring_series_than_the_event_cap_are_refused(): void
    {
        $start = (new DateTimeImmutable('-1 year', new DateTimeZone('UTC')))->format('Ymd\THis\Z');
        $events = '';

        for ($i = 1; $i <= IcsEventNormaliser::MAX_EVENTS + 1; $i++) {
            $events .= "BEGIN:VEVENT\r\nUID:s{$i}\r\nDTSTART:{$start}\r\nDURATION:PT1M\r\n"
                . "RRULE:FREQ=DAILY;COUNT=1\r\nSUMMARY:x\r\nEND:VEVENT\r\n";
        }

        $ics = "BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:-//t//EN\r\n{$events}END:VCALENDAR\r\n";
        $utc = new DateTimeZone('UTC');

        $this->expectException(IcsTooLarge::class);
        $this->expectExceptionMessage('recurring series');
        IcsEventNormaliser::rows($ics, new DateTimeImmutable('-1 month', $utc), new DateTimeImmutable('+6 months', $utc), $utc);
    }
}
