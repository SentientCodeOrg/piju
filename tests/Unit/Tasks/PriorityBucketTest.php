<?php

namespace Tests\Unit\Tasks;

use App\Models\Task;
use App\Services\PriorityBucket;
use PHPUnit\Framework\TestCase;

/**
 * Overview's other grouping.
 *
 * ⚠️ The one that matters: **no priority is not "medium".** Project activities
 * carry none at all, and filing them under medium would claim somebody had
 * decided — the same mistake DueBucket refuses to make by putting undated work
 * in a pile of its own rather than on today.
 */
final class PriorityBucketTest extends TestCase
{
    public function testAnUnsetOrUnknownPriorityIsItsOwnBucket(): void
    {
        $this->assertSame(PriorityBucket::NONE, PriorityBucket::for(null));
        $this->assertSame(PriorityBucket::NONE, PriorityBucket::for(''));
        $this->assertSame(PriorityBucket::NONE, PriorityBucket::for('  '));
        $this->assertSame(PriorityBucket::NONE, PriorityBucket::for('catastrophic'));
        // 'none' is the bucket's own name, never a value a row can carry.
        $this->assertSame(PriorityBucket::NONE, PriorityBucket::for('none'));
    }

    public function testTheFourRealPrioritiesPassThrough(): void
    {
        foreach ([Task::PRIORITY_URGENT, Task::PRIORITY_HIGH, Task::PRIORITY_MEDIUM, Task::PRIORITY_LOW] as $value) {
            $this->assertSame($value, PriorityBucket::for($value));
        }
    }

    public function testGroupingKeepsReadingOrderAndDropsEmptyBuckets(): void
    {
        $grouped = PriorityBucket::group([
            ['id' => 1, 'priority' => Task::PRIORITY_LOW],
            ['id' => 2, 'priority' => null],
            ['id' => 3, 'priority' => Task::PRIORITY_URGENT],
            ['id' => 4, 'priority' => Task::PRIORITY_URGENT],
        ]);

        $this->assertSame(
            [Task::PRIORITY_URGENT, Task::PRIORITY_LOW, PriorityBucket::NONE],
            array_keys($grouped)
        );
        // Within a bucket the lane's own order survives — Overview hands these
        // over already sorted by deadline.
        $this->assertSame([3, 4], array_column($grouped[Task::PRIORITY_URGENT], 'id'));
    }

    public function testNoRowsMeansNoHeadings(): void
    {
        $this->assertSame([], PriorityBucket::group([]));
    }
}
