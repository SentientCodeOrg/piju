<?php

namespace App\Services;

use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;
use Throwable;

/**
 * Where each reader had got to on the activity page.
 *
 * See dev-docs/proposals/2026-08-31-tasks-activity-feed-design.md §4.3.
 *
 * ⚠️ ONE TIMESTAMP PER PERSON, NOT A READ FLAG PER ROW. Per-row read state is
 * the bell's grammar and the bell already has it, addressed per recipient in
 * `task_notifications`; a second one over the same events would make the one
 * page in the product that reads the same for everybody read differently for
 * everybody. What this answers is narrower and is the only thing the page asks:
 * what is new since I last looked.
 *
 * ⚠️ NOTHING HERE IS AN ACCESS FACT. A mark is a scroll position. Every row the
 * page draws is scoped by `Task::visibleTo()` as though this table did not
 * exist.
 *
 * ⚠️ AND NOTHING HERE MAY TAKE THE PAGE DOWN, on `OverviewDigest`'s reasoning:
 * `task_activity_reads` is younger than every other table this product reads, so
 * an instance between a deploy and its migrate has no such table. A missing
 * divider is the failure mode; a 500 on the whole record is not.
 *
 * @package App\Services
 */
final class TaskActivityReads
{
    private const TABLE = 'activity_reads';

    /**
     * When this reader last opened the page.
     *
     * @param int $adminId
     * @return Carbon|null Null for somebody who has never opened it, which the
     *         page reads as "all of this is new" rather than as an error.
     */
    public function lastSeen(int $adminId): ?Carbon
    {
        try {
            $seen = DB::table(self::TABLE)->where('user_id', $adminId)->value('last_seen_at');
        } catch (Throwable $e) {
            return null;
        }

        if ($seen === null || $seen === '') {
            return null;
        }

        try {
            return Carbon::parse((string) $seen);
        } catch (Throwable $e) {
            return null;
        }
    }

    /**
     * Note that this reader has just looked.
     *
     * ⚠️ CALLED AFTER THE PAGE IS BUILT, NEVER BEFORE. The divider is drawn at
     * the PREVIOUS mark, so moving it first would draw a page on which nothing
     * is ever new.
     *
     * ⚠️ AND NOT FOR A PREFETCH. See `ActivityController::index()`: a browser
     * that renders this page on a hover the reader never followed would
     * otherwise mark a week of work as seen without anybody seeing it.
     *
     * `updateOrInsert`, not `updateOrCreate`: this runs on MySQL and on SQLite,
     * and the unique key on `user_id` is what makes a double-open one row
     * rather than two.
     *
     * @param int $adminId
     * @param Carbon|null $at
     * @return void
     */
    public function see(int $adminId, ?Carbon $at = null): void
    {
        $at ??= Carbon::now();

        try {
            DB::table(self::TABLE)->updateOrInsert(
                ['user_id' => $adminId],
                ['last_seen_at' => $at->format('Y-m-d H:i:s'), 'updated_at' => $at->format('Y-m-d H:i:s')]
            );
        } catch (Throwable $e) {
            // ⚠️ SWALLOWED BUT NOT SILENT. A missing table on an instance
            // between a deploy and its migrate, or a race between two tabs of
            // the same reader, is not worth a failed page — the mark is a
            // convenience. A mark that fails FOREVER is different: the divider
            // then sits at one moment for good and tells the reader a week of
            // rows is new on every visit, with nothing anywhere to say why.
            Log::warning('Tasks: could not record the activity read mark', [
                'user_id' => $adminId,
                'error' => $e->getMessage(),
            ]);
        }
    }

    /**
     * Move the mark to `$at` — never backwards, never past now. The queued
     * `activity.seen` (D5 of dev-docs/2026-09-24-desktop-focus-plan-habits-stats-activity.md):
     * a device replays it late and out of order, so the stored mark is
     * `greatest(existing, least(at, now))` in one statement.
     *
     * ⚠️ NOT {@see see()}, which writes what it is given: the web's own open
     * is always "now", and its tests rewind the mark through it on purpose.
     *
     * @param int $adminId
     * @param Carbon $at
     * @return Carbon|null The mark as it now stands.
     */
    public function advance(int $adminId, Carbon $at): ?Carbon
    {
        DB::statement(
            'insert into ' . self::TABLE . ' (user_id, last_seen_at, updated_at) values (?, least(?::timestamptz, now()), now())
             on conflict (user_id) do update set
               last_seen_at = greatest(' . self::TABLE . '.last_seen_at, excluded.last_seen_at),
               updated_at = excluded.updated_at',
            [$adminId, $at->copy()->utc()->format('Y-m-d H:i:sP')]
        );

        return $this->lastSeen($adminId);
    }
}
