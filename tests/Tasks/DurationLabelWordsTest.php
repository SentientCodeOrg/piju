<?php

namespace SentientOS\Tests\Tasks;

use App\Services\DurationLabel;
use Tests\TestCase;

/**
 * The words a length comes out as.
 *
 * {@see \Tests\Unit\Tasks\DurationLabelTest} pins the arithmetic without a
 * container; this pins what it SAYS, which needs one — `__()` does.
 *
 * ⚠️ AND IT PINS BOTH LANGUAGES, which the due-date twin does not have to. The
 * unit is a different WORD per language — English abbreviates a minute as "m"
 * and Italian as "min" — so a test in English alone would leave the two
 * instances that run in Italian unguarded. The suite runs with APP_LOCALE=it
 * (see phpunit.xml), so the locale is set explicitly either way rather than
 * asserted through the fallback chain.
 *
 * ⚠️ THE `js` COPIES ARE HELD TO THE SAME VALUES HERE. agenda.js re-labels a
 * block on every frame of a resize and reads its two units out of the `app.js`
 * group; the moment those drift from the ones DurationLabel reads, a block says
 * one thing while it is being dragged and another after the reload.
 *
 * Run with:
 *   docker exec -e DB_CONNECTION=sqlite -e DB_DATABASE=:memory: sentient-os-app \
 *     php vendor/bin/phpunit tests/Tasks/DurationLabelWordsTest.php
 */
final class DurationLabelWordsTest extends TestCase
{
    public function test_english_says_hours_and_minutes(): void
    {
        app()->setLocale('en');

        $this->assertSame('45m', DurationLabel::short(45));
        $this->assertSame('1h', DurationLabel::short(60));
        $this->assertSame('1h 30m', DurationLabel::short(90));
        $this->assertSame('3h', DurationLabel::short(180));
    }

    public function test_italian_abbreviates_a_minute_differently(): void
    {
        app()->setLocale('it');

        $this->assertSame('45min', DurationLabel::short(45));
        $this->assertSame('1h', DurationLabel::short(60));
        $this->assertSame('1h 30min', DurationLabel::short(90));
    }

    public function test_nothing_to_say_says_nothing(): void
    {
        app()->setLocale('en');

        $this->assertSame('', DurationLabel::short(null));
        $this->assertSame('', DurationLabel::short(0));
    }

    /**
     * ⚠️ REQUIRED, NOT TRANSLATED. `__()` on a missing key returns the key
     * itself, which is truthy — so asserting through trans() would pass on a
     * language file that had never been given these at all.
     */
    public function test_the_browser_reads_the_same_two_units(): void
    {
        foreach (['en', 'it', 'es'] as $locale) {
            $words = require base_path("lang/{$locale}/app.php");

            $this->assertSame(
                $words['duration_unit_hour'],
                $words['js']['duration_unit_hour'],
                "the hour unit drifted in {$locale}"
            );
            $this->assertSame(
                $words['duration_unit_minute'],
                $words['js']['duration_unit_minute'],
                "the minute unit drifted in {$locale}"
            );
        }
    }
}
