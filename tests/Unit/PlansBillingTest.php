<?php

namespace Tests\Unit;

use App\Support\Tenancy\Plans;
use Carbon\CarbonImmutable;
use PHPUnit\Framework\TestCase;

/**
 * The month billing begins, and its agreement with whether anything charges.
 *
 * ⚠️ THE TWO CONSTANTS HAVE TO AGREE, AND THIS IS WHAT MAKES THEM. The landing
 * page's pricing section, the plan picker and the payments tab all print
 * `Plans::BILLING_FROM` while `Plans::CHARGING` is false. The day somebody
 * flips CHARGING with the date still in the future, three screens describe a
 * charge that has not started; the day the date passes with CHARGING still
 * false, they describe a free beta that has ended. Either way this goes red.
 *
 * ⚠️ NO CONTAINER AND NO SCHEMA — `Plans` is a catalogue with no dependencies,
 * and AGENTS.md's rule is to reach for PHPUnit's own TestCase first.
 */
class PlansBillingTest extends TestCase
{
    public function test_the_billing_date_is_a_real_date_and_the_first_of_a_month(): void
    {
        $from = Plans::billingFrom();

        $this->assertSame(Plans::BILLING_FROM, $from->toDateString());
        $this->assertSame(1, $from->day, 'Billing starts on the first of a month, which is what "starts in January" promises.');
    }

    public function test_charging_and_the_date_agree(): void
    {
        $from = Plans::billingFrom();
        $today = CarbonImmutable::now('UTC')->startOfDay();

        if (Plans::CHARGING) {
            $this->assertLessThanOrEqual($today, $from, 'CHARGING is true but BILLING_FROM is still in the future: the screens would describe a charge that has not started.');
        } else {
            $this->assertGreaterThan($today, $from, 'BILLING_FROM has passed but CHARGING is still false: the screens would describe a free beta that has ended.');
        }
    }

    /**
     * ⚠️ A NAME, NOT A NUMBER, and in the reader's language — asserted by
     * difference between locales, because asserting that "2027" appears would
     * pass on a page that printed the ISO date to everybody alike.
     */
    public function test_the_month_is_written_in_the_readers_language(): void
    {
        $en = Plans::billingMonth('en');
        $it = Plans::billingMonth('it');
        $es = Plans::billingMonth('es');

        foreach ([$en, $it, $es] as $month) {
            $this->assertStringContainsString((string) Plans::billingFrom()->year, $month);
            $this->assertDoesNotMatchRegularExpression('/^\d{4}-\d{2}/', $month, 'That is an ISO date, not a month name.');
        }

        $this->assertNotSame($en, $it);
        $this->assertNotSame($en, $es);
    }

    /**
     * The paid plans carry a price, the individual plan does not, and every
     * price is a whole number of euros — what the landing page prints as
     * "€:price per person, per month".
     */
    public function test_every_plan_has_a_whole_euro_price_and_only_individual_is_free(): void
    {
        foreach (Plans::keys() as $key) {
            $price = Plans::price($key);
            $this->assertIsInt($price);
            $this->assertGreaterThanOrEqual(0, $price);

            if ($key === Plans::INDIVIDUAL) {
                $this->assertSame(0, $price);
            } else {
                $this->assertGreaterThan(0, $price, "$key is a paid plan and prints a price.");
            }
        }
    }
}
