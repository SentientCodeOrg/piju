<?php

namespace Tests\Unit\Tasks;

use App\Services\QuietHours;
use Carbon\CarbonImmutable;
use PHPUnit\Framework\TestCase;

/**
 * When a held notification is allowed to leave, with no clock and no database.
 *
 * ⚠️ EVERY CASE PASSES ITS OWN `$now`, which is why this boots nothing. The
 * three that are easy to get subtly wrong — a window that crosses midnight, the
 * exclusive end, and a window read at the exact minute it opens — are each a
 * test below.
 *
 * Run with:
 *   docker exec -e DB_CONNECTION=sqlite -e DB_DATABASE=:memory: sentient-os-app \
 *     php vendor/bin/phpunit tests/Unit/Tasks/QuietHoursTest.php
 */
final class QuietHoursTest extends TestCase
{
    /** 22:00 to 08:00 — the window practically everybody who sets one sets. */
    private const NIGHT = ['from' => '22:00', 'to' => '08:00'];

    /** And one that does not cross midnight, because the test is different. */
    private const AFTERNOON = ['from' => '12:00', 'to' => '14:00'];

    private function at(string $moment): CarbonImmutable
    {
        return CarbonImmutable::parse($moment);
    }

    // ------------------------------------------------------ nothing to hold

    public function testNoWindowHoldsNothing(): void
    {
        $this->assertNull(QuietHours::releaseAt(null, $this->at('2026-08-27 23:30')));
    }

    public function testAMomentOutsideTheWindowIsNotHeld(): void
    {
        $this->assertNull(QuietHours::releaseAt(self::NIGHT, $this->at('2026-08-27 12:00')));
        $this->assertNull(QuietHours::releaseAt(self::AFTERNOON, $this->at('2026-08-27 15:00')));
    }

    /**
     * ⚠️ THE END IS EXCLUSIVE. A thing arriving at the minute the window closes
     * was never caught by it — otherwise the first mail of the morning would be
     * held for a further day.
     */
    public function testTheClosingMinuteIsAlreadyOutside(): void
    {
        $this->assertNull(QuietHours::releaseAt(self::NIGHT, $this->at('2026-08-27 08:00')));
        $this->assertNull(QuietHours::releaseAt(self::AFTERNOON, $this->at('2026-08-27 14:00')));
    }

    // ---------------------------------------------------------- and holding

    /**
     * ⚠️ THE WRAPPING WINDOW, READ BEFORE MIDNIGHT. Today's 08:00 has already
     * gone, so the release is TOMORROW's — the case that is silently a day
     * early if the wrap is got wrong.
     */
    public function testAnEveningIsHeldUntilTheNextMorning(): void
    {
        $release = QuietHours::releaseAt(self::NIGHT, $this->at('2026-08-27 23:30'));

        $this->assertNotNull($release);
        $this->assertSame('2026-08-28 08:00:00', $release->format('Y-m-d H:i:s'));
    }

    /**
     * ⚠️ AND READ AFTER MIDNIGHT IT IS THE SAME MORNING. The other half of the
     * wrap, and the one a naive "add a day" gets wrong.
     */
    public function testTheSmallHoursAreHeldUntilThatSameMorning(): void
    {
        $release = QuietHours::releaseAt(self::NIGHT, $this->at('2026-08-28 03:15'));

        $this->assertSame('2026-08-28 08:00:00', $release->format('Y-m-d H:i:s'));
    }

    /**
     * ⚠️ THE OPENING MINUTE IS INSIDE, where the closing one is not. A window
     * has to include one of its ends or a notification can land in the gap.
     */
    public function testTheOpeningMinuteIsAlreadyInside(): void
    {
        $release = QuietHours::releaseAt(self::NIGHT, $this->at('2026-08-27 22:00'));

        $this->assertSame('2026-08-28 08:00:00', $release->format('Y-m-d H:i:s'));
    }

    public function testASameDayWindowReleasesLaterTheSameDay(): void
    {
        $release = QuietHours::releaseAt(self::AFTERNOON, $this->at('2026-08-27 13:00'));

        $this->assertSame('2026-08-27 14:00:00', $release->format('Y-m-d H:i:s'));
    }

    /**
     * ⚠️ A THING CAUGHT WITH SECONDS TO SPARE STILL LEAVES ON THE MINUTE. The
     * release is built from midnight rather than from `$now`, so the seconds of
     * whatever moment asked cannot leak into the queue delay.
     */
    public function testTheReleaseIsOnTheMinuteWhateverTheSecondsWere(): void
    {
        $release = QuietHours::releaseAt(self::NIGHT, $this->at('2026-08-28 07:59:47'));

        $this->assertSame('2026-08-28 08:00:00', $release->format('Y-m-d H:i:s'));
    }

    // ------------------------------------------------------------ the parse

    public function testAStoredWindowIsReadBack(): void
    {
        $this->assertSame(
            ['from' => '22:00', 'to' => '08:00'],
            QuietHours::parse('{"from":"22:00","to":"08:00"}')
        );
    }

    /**
     * ⚠️ EQUAL ENDS ARE NO WINDOW. Read as a wrapping one, 22:00–22:00 covers
     * every minute there is — so a stray row would silently stop every mail
     * this reader is owed, for ever, with nothing on any screen to explain it.
     */
    public function testEqualEndsAreNoWindowRatherThanASilentDay(): void
    {
        $this->assertNull(QuietHours::parse('{"from":"22:00","to":"22:00"}'));
    }

    public function testRubbishIsNoWindowRatherThanAnException(): void
    {
        foreach (['', 'null', '{}', '[]', '{"from":"10pm","to":"8am"}', '{"from":"25:00","to":"08:00"}', 'not json'] as $stored) {
            $this->assertNull(QuietHours::parse($stored), $stored);
        }
    }

    // ----------------------------------------------------------- the exempt

    /**
     * ⚠️ A REMINDER IS THE READER'S OWN ALARM CLOCK, set by them for a time
     * they chose — not somebody else's act arriving at them. It is the one
     * event the window does not touch.
     */
    public function testAReminderIsNeverHeld(): void
    {
        $this->assertTrue(QuietHours::isExempt('reminder'));

        foreach (['assigned', 'commented', 'mentioned', 'added_to_space'] as $event) {
            $this->assertFalse(QuietHours::isExempt($event), $event);
        }
    }
}
