<?php

namespace Tests\Unit\Tasks;

use App\Services\CalendarChip;
use PHPUnit\Framework\TestCase;

/**
 * One item on a calendar, in the one shape the chip partial reads.
 *
 * ⚠️ MOST OF THIS FILE WENT WITH THE CROSS-SPACE CALENDAR. `fromLaneItem()`
 * built a chip out of a row from any of three modules, and the rule it existed
 * to enforce — only a row from THIS module gets an `id`, because `data-task-id`
 * is what makes a chip draggable and openable, and nothing reschedules a CRM
 * follow-up — has no rows left to apply to: `/tasks/calendar` is gone and with
 * it the only screen that mixed them.
 *
 * What is left is the pure helper the space calendars still call.
 *
 * Pure — no container, so it runs under the plain PHPUnit harness. The Task
 * half of the factory needs an Eloquent model and is covered where the
 * calendars are rendered.
 *
 * Run with:
 *   docker exec -e DB_CONNECTION=sqlite -e DB_DATABASE=:memory: sentient-os-app \
 *     php vendor/bin/phpunit tests/Unit/Tasks/CalendarChipTest.php
 */
final class CalendarChipTest extends TestCase
{
    public function testInitialsAreTheFirstLetterOfTheFirstTwoWords(): void
    {
        $this->assertSame('CD', CalendarChip::initials('Claude Dev'));
        $this->assertSame('MD', CalendarChip::initials('Maria  D\'Angelo di Roma'));
        $this->assertSame('A', CalendarChip::initials('  alessandro  '));
        $this->assertSame('', CalendarChip::initials(''));
        // Multibyte, because mb_substr on a byte string would cut a character
        // in half and put half of one on screen.
        $this->assertSame('ÈÜ', CalendarChip::initials('ètta über'));
    }
}
