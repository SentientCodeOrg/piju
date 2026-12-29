<?php

namespace Tests\Unit\Tasks;

use App\Services\CalendarChip;
use App\Services\PersonInitials;
use PHPUnit\Framework\TestCase;

/**
 * The two letters on a person disc.
 *
 * @package Tests\Unit\Tasks
 */
class PersonInitialsTest extends TestCase
{
    /**
     * First and last, because a staff list is full of shared first names.
     *
     * @return void
     */
    public function test_it_takes_the_first_and_last_words(): void
    {
        $this->assertSame('CD', PersonInitials::of('Claude Dev'));
        $this->assertSame('MR', PersonInitials::of('Maria Grazia Rossi'));
        $this->assertSame('A', PersonInitials::of('Alessandro'));
    }

    /**
     * Whitespace is not a word, however much of it there is.
     *
     * @return void
     */
    public function test_it_survives_the_spacing_people_actually_type(): void
    {
        $this->assertSame('MR', PersonInitials::of("  Maria   Grazia\tRossi "));
        $this->assertSame('A', PersonInitials::of('  alessandro  '));
    }

    /**
     * Upper-cased through mb_*, so a name outside ASCII is not mangled.
     *
     * @return void
     */
    public function test_it_upper_cases_beyond_ascii(): void
    {
        $this->assertSame('ÈÜ', PersonInitials::of('ètta über'));
        $this->assertSame('ÖZ', PersonInitials::of('özlem zeynep'));
    }

    /**
     * ⚠️ EMPTY, NOT A PLACEHOLDER. What an unknown person looks like is the
     * caller's decision: a disc wants a glyph in it and a tooltip wants
     * nothing, so the rule itself stays out of that argument.
     *
     * @return void
     */
    public function test_a_name_with_no_words_has_no_initials(): void
    {
        $this->assertSame('', PersonInitials::of(''));
        $this->assertSame('', PersonInitials::of('   '));
    }

    /**
     * ⚠️ THE CALENDAR'S RULE IS DIFFERENT ON PURPOSE, and this is here so that
     * a later reader who finds two implementations does not "fix" it by
     * deleting one. A chip in a calendar cell is read beside a date and a title
     * in a grid where the same person appears many times, and the first two
     * words serve it; a person disc sits in a staff list where the surname is
     * the half that tells two Marias apart.
     *
     * @return void
     */
    public function test_it_is_not_the_calendar_chip_rule(): void
    {
        $this->assertSame('MR', PersonInitials::of('Maria Grazia Rossi'));
        $this->assertSame('MG', CalendarChip::initials('Maria Grazia Rossi'));
    }
}
