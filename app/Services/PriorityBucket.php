<?php

namespace App\Services;

use App\Models\Task;

/**
 * Which priority a piece of work falls under, for Home.
 *
 * The counterpart of {@see DueBucket}, and it exists for the same reason that
 * one does: on Home THE GROUPING IS THE ORDERING. The page draws headed
 * groups, so "sort by priority" cannot be a different order under the same
 * Overdue/Today/Soon headings — that would be two questions on one screen, and
 * with two or three rows per deadline bucket the new order would be invisible
 * anyway. Choosing priority swaps the headings.
 *
 * ⚠️ A ROW WITH NO PRIORITY GETS ITS OWN GROUP RATHER THAN JOINING "MEDIUM".
 * Project activities carry no priority at all and old task rows carry null;
 * filing those under medium would claim somebody had decided.
 *
 * Pure: rows in, grouped rows out. No container, no database.
 *
 * @package App\Services
 */
final class PriorityBucket
{
    /** Nobody has said. Not a priority — the absence of one. */
    public const NONE = 'none';

    /**
     * Reading order. Urgent first, because that is what the page is opened
     * for; undecided last, like DueBucket's undated pile.
     */
    public const ORDER = [
        Task::PRIORITY_URGENT,
        Task::PRIORITY_HIGH,
        Task::PRIORITY_MEDIUM,
        Task::PRIORITY_LOW,
        self::NONE,
    ];

    /**
     * @param string|null $priority A raw `priority` value, or null.
     * @return string One of self::ORDER.
     */
    public static function for(?string $priority): string
    {
        $value = $priority === null ? '' : trim($priority);

        return in_array($value, self::ORDER, true) && $value !== self::NONE ? $value : self::NONE;
    }

    /**
     * Bucket a lane's rows, keeping reading order and dropping empty buckets.
     *
     * An empty bucket is not rendered, for the reason DueBucket gives: a
     * heading with nothing under it says only that the concept exists.
     *
     * @param array<int, array<string, mixed>> $items Each may carry 'priority'.
     * @return array<string, array<int, array<string, mixed>>>
     */
    public static function group(array $items): array
    {
        $buckets = [];

        foreach ($items as $item) {
            $priority = $item['priority'] ?? null;
            $buckets[self::for(is_string($priority) ? $priority : null)][] = $item;
        }

        $ordered = [];

        foreach (self::ORDER as $key) {
            if (!empty($buckets[$key])) {
                $ordered[$key] = $buckets[$key];
            }
        }

        return $ordered;
    }
}
