<?php

namespace Tests\Unit\Tasks;

use App\Services\DurationLabel;
use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\TestCase;

/**
 * What a length is made of, before anybody says it.
 *
 * ⚠️ Only {@see DurationLabel::split()} is exercised here. The other half calls
 * `__()`, which needs a container this harness does not boot — and the words
 * themselves are pinned in tests/Tasks/DurationLabelWordsTest.php, which has
 * one. What is left is the arithmetic, which is where the off-by-ones are.
 *
 * The browser's copy of the same rules is pinned in
 * tests/js/tasks-agenda.test.mjs. Two implementations of one sentence is
 * deliberate — a resize re-labels its block on every frame and cannot ask the
 * server — and the pair only stays honest while both are held to these cases.
 */
final class DurationLabelTest extends TestCase
{
    #[DataProvider('lengthProvider')]
    public function testWhatALengthIsMadeOf(mixed $minutes, ?array $expected): void
    {
        $this->assertSame($expected, DurationLabel::split($minutes));
    }

    public static function lengthProvider(): array
    {
        return [
            // ⚠️ NOTHING TO SAY IS NOT "0m". A caller with no length says
            // nothing, the same contract DueLabel::for() keeps for a task with
            // no date — a chip is not the place to print a zero.
            'no length at all' => [null, null],
            'not a number' => ['soon', null],
            'zero' => [0, null],
            // Nothing writes one, but a negative arriving here must not come
            // back out as "-1h 0m" on a chip.
            'negative' => [-30, null],

            'under an hour' => [45, ['hours' => 0, 'minutes' => 45]],
            'the shortest block there is' => [5, ['hours' => 0, 'minutes' => 5]],
            'one minute' => [1, ['hours' => 0, 'minutes' => 1]],
            'exactly an hour' => [60, ['hours' => 1, 'minutes' => 0]],
            'a minute past the hour' => [61, ['hours' => 1, 'minutes' => 1]],
            'an hour and a half' => [90, ['hours' => 1, 'minutes' => 30]],
            'whole hours' => [180, ['hours' => 3, 'minutes' => 0]],
            'the whole day' => [1440, ['hours' => 24, 'minutes' => 0]],

            // ⚠️ ROUNDED, NOT TRUNCATED. A drag hands over a float mid-frame,
            // and 89.6 minutes truncated reads as "1h 29m" beside a block drawn
            // at ninety.
            'a float rounds up' => [89.6, ['hours' => 1, 'minutes' => 30]],
            'a float rounds down' => [89.4, ['hours' => 1, 'minutes' => 29]],
            // A numeric string is what an attribute hands over.
            'a numeric string' => ['90', ['hours' => 1, 'minutes' => 30]],
        ];
    }
}
