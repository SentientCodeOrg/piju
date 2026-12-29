<?php

namespace SentientOS\Tests\Tasks;

use App\Services\DueLabel;
use Illuminate\Support\Carbon;
use Tests\TestCase;

/**
 * The words a due date comes out as.
 *
 * {@see \Tests\Unit\Tasks\DueLabelTest} pins the boundaries without a
 * container; this pins what each side of them actually SAYS, which needs one —
 * `__()` and Carbon's `translatedFormat()` both do.
 *
 * ⚠️ Forced to English. The suite runs with APP_LOCALE=it (see phpunit.xml), so
 * asserting "Saturday" without setting the locale would be asserting the
 * fallback chain rather than the translation.
 *
 * Run with:
 *   docker exec -e DB_CONNECTION=sqlite -e DB_DATABASE=:memory: sentient-os-app \
 *     php vendor/bin/phpunit tests/Tasks/DueLabelWordsTest.php
 */
final class DueLabelWordsTest extends TestCase
{
    /** 2026-08-18 is a Tuesday. */
    private const TODAY = '2026-08-18';

    protected function setUp(): void
    {
        parent::setUp();

        app()->setLocale('en');
    }

    private function today(): Carbon
    {
        return Carbon::createFromFormat('!Y-m-d', self::TODAY);
    }

    public function test_the_three_days_that_have_names_of_their_own(): void
    {
        $this->assertSame('Today', DueLabel::for('2026-08-18', $this->today()));
        $this->assertSame('Tomorrow', DueLabel::for('2026-08-19', $this->today()));
        $this->assertSame('Yesterday', DueLabel::for('2026-08-17', $this->today()));
    }

    public function test_the_next_six_days_are_named_by_their_weekday(): void
    {
        // Thursday and the following Monday — both inside the window.
        $this->assertSame('Thursday', DueLabel::for('2026-08-20', $this->today()));
        $this->assertSame('Monday', DueLabel::for('2026-08-24', $this->today()));
    }

    public function test_past_the_window_it_is_a_date(): void
    {
        // A week out is the same weekday as today, which is exactly why the
        // window stops one day short of it.
        $this->assertSame('25 Aug', DueLabel::for('2026-08-25', $this->today()));
    }

    public function test_another_year_carries_its_year(): void
    {
        $this->assertSame('5 Jan 2027', DueLabel::for('2027-01-05', $this->today()));
    }

    /**
     * A caller with nothing to say says nothing — not a dash, not "None".
     * Every view here wraps the label in a chip that is itself conditional.
     */
    public function test_no_date_is_an_empty_string(): void
    {
        $this->assertSame('', DueLabel::for(null, $this->today()));
        $this->assertSame('', DueLabel::for('', $this->today()));
        $this->assertSame('', DueLabel::forDate(null, $this->today()));
    }

    public function test_a_carbon_gets_the_same_answer_as_its_string(): void
    {
        $date = Carbon::createFromFormat('!Y-m-d', '2026-08-20');

        $this->assertSame(
            DueLabel::for('2026-08-20', $this->today()),
            DueLabel::forDate($date, $this->today())
        );
    }

    /**
     * The product runs in Italian on two of the three instances, and a
     * hard-coded English weekday would be wrong on both.
     */
    public function test_it_speaks_the_application_language(): void
    {
        app()->setLocale('it');

        $this->assertSame('Oggi', DueLabel::for('2026-08-18', $this->today()));
        $this->assertSame('giovedì', DueLabel::for('2026-08-20', $this->today()));
    }

    /**
     * ⚠️ THE SENTENCE Overview PUTS ON AN OVERDUE ROW, in both languages and in
     * both numbers. A missing `__()` key returns the key itself, which is
     * truthy and would render "app.days_late" into the chip — so the words
     * are asserted rather than the fact that something came back.
     *
     * Read out of {@see \App\Services\DueLabel::lateBy()}, whose own
     * boundaries are pinned without a container in the Unit test beside this
     * one; what is here is only what the number is SAID as.
     */
    public function test_how_late_is_a_sentence_in_both_numbers(): void
    {
        foreach ([
            'en' => ['1 day late', '41 days late'],
            'it' => ['1 giorno di ritardo', '41 giorni di ritardo'],
        ] as $locale => [$one, $many]) {
            app()->setLocale($locale);

            $this->assertSame($one, trans_choice('app.days_late', 1, ['count' => 1]));
            $this->assertSame($many, trans_choice('app.days_late', 41, ['count' => 41]));
        }
    }
}
