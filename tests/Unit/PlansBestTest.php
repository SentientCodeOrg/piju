<?php

namespace Tests\Unit;

use App\Support\Tenancy\Plans;
use PHPUnit\Framework\TestCase;

/**
 * The best of several plans — what an account in more than one workspace is
 * shown as reaching on System › Users.
 *
 * ⚠️ NO CONTAINER AND NO SCHEMA. `Plans` is a catalogue with no dependencies,
 * and AGENTS.md's rule is to reach for PHPUnit's own TestCase first.
 */
class PlansBestTest extends TestCase
{
    /** ⚠️ THE ORDER IS `keys()`', which is the order the plans are offered in. */
    public function test_the_highest_plan_wins_whatever_order_they_arrive_in(): void
    {
        $this->assertSame(Plans::MAX, Plans::best([Plans::INDIVIDUAL, Plans::MAX, Plans::PLUS]));
        $this->assertSame(Plans::MAX, Plans::best([Plans::MAX, Plans::INDIVIDUAL]));
        $this->assertSame(Plans::PLUS, Plans::best([Plans::INDIVIDUAL, Plans::PLUS]));
        $this->assertSame(Plans::INDIVIDUAL, Plans::best([Plans::INDIVIDUAL]));
    }

    /**
     * ⚠️ NOTHING TO RANK IS `null`, NOT THE CHEAPEST PLAN. An account in no
     * workspace is a state this product really holds — the last one they
     * were in was deleted — and answering "Individual" would print a plan
     * nobody is on beside a count of nought.
     */
    public function test_nothing_to_rank_is_null(): void
    {
        $this->assertNull(Plans::best([]));
    }

    /**
     * ⚠️ AN UNKNOWN PLAN IS IGNORED RATHER THAN RANKED. `tenants.plan` is a
     * plain varchar with no CHECK — {@see Plans::exists()} says so — so a row
     * left on a name the catalogue has forgotten must not become the answer.
     */
    public function test_an_unknown_plan_is_ignored(): void
    {
        $this->assertSame(Plans::PLUS, Plans::best(['workspace', Plans::PLUS]));
        $this->assertNull(Plans::best(['workspace', 'free']));
    }
}
