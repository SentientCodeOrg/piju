<?php

namespace App\Services;

use Illuminate\Support\Facades\DB;
use Throwable;

/**
 * Notifications waiting to go out together rather than one at a time.
 *
 * ⚠️ IT DECIDES NOTHING ABOUT WHETHER, ONLY ABOUT TOGETHER. The matrix has
 * already said this reader wants mail about this event; batching says the mail
 * may wait for the others. A row here is a message that WILL be sent.
 *
 * ⚠️ A FAILURE HERE SENDS THE MAIL NOW. {@see hold()} answers false when it
 * could not take the item — a table an instance has not migrated yet, a write
 * that lost a race — and its caller then dispatches immediately. Batching is a
 * courtesy; losing somebody's news to protect it would be the worst possible
 * trade, and "arrived on its own" is a failure nobody has to notice.
 *
 * ⚠️ AND THE SWEEP IS HOURLY, WHICH IS A PROMISE THE SCREEN MAKES. Batched
 * mail arrives on the hour, so the longest anything waits is an hour and the
 * reader can predict it without a second setting to tune. A per-admin interval
 * would be a number nobody has a basis for choosing.
 *
 * @package App\Services
 */
class TaskNotificationBatch
{
    /** Which events this admin wants batched, in `task_preferences`. */
    public const SETTING_KEY = 'notification_batching';

    /**
     * Events that are never batched.
     *
     * ⚠️ THE SAME LIST QUIET HOURS USES, AND ON PURPOSE. Both features hold a
     * message back, so both have to answer the same question — is this event a
     * MESSAGE or a MOMENT — and two lists would drift the first time somebody
     * added an event to one of them. {@see QuietHours::EXEMPT_EVENTS} states
     * the reason at length: a reminder is the reader's own alarm clock, and
     * `tasks.reminder_catch_up_minutes` exists precisely to stop a late one
     * being delivered at all.
     */
    public const EXEMPT_EVENTS = QuietHours::EXEMPT_EVENTS;

    /**
     * How many items one sweep will summarise for one reader.
     *
     * ⚠️ A CEILING, NOT A PAGE. A reader with four hundred held items has had
     * something unusual happen — an import, a bulk assignment — and a mail
     * listing all of them is unreadable and may not send at all. The oldest are
     * summarised and the rest are said to exist, which is the one shape that
     * cannot silently lose them.
     */
    public const MAX_ITEMS = 40;

    /**
     * Take one notification for later, or say it could not be taken.
     *
     * @param int $adminId
     * @param int $spaceId
     * @param string $event
     * @param int|null $taskId
     * @param string $subjectLine
     * @param string $actorName
     * @param string|null $linkPath
     * @return bool Whether it is now waiting. False means "send it yourself".
     */
    public function hold(
        int $adminId,
        int $spaceId,
        string $event,
        ?int $taskId,
        string $subjectLine,
        string $actorName,
        ?string $linkPath
    ): bool {
        try {
            DB::table('alert_batches')->insert([
                'user_id' => $adminId,
                'space_id' => $spaceId,
                'event' => $event,
                'task_id' => $taskId,
                // Trimmed to what the columns hold. A title longer than the
                // column is a title that would otherwise throw on insert and
                // cost the reader the news entirely.
                'subject_line' => mb_substr($subjectLine, 0, 255),
                'actor_name' => mb_substr($actorName, 0, 191),
                'link_path' => $linkPath === null ? null : mb_substr($linkPath, 0, 255),
                'created_at' => now(),
            ]);
        } catch (Throwable $e) {
            return false;
        }

        return true;
    }

    /**
     * Every admin with something waiting, oldest backlog first.
     *
     * ⚠️ IDS ONLY, AND THE SWEEP TAKES THEM ONE AT A TIME. One reader's mail
     * must not be lost because another reader's threw, and a single query
     * returning every item on the instance would be held in memory for the
     * length of the send.
     *
     * @return array<int, int>
     */
    public function waiting(): array
    {
        try {
            return DB::table('alert_batches')
                ->select('user_id')
                ->groupBy('user_id')
                ->orderByRaw('MIN(created_at) ASC')
                ->pluck('user_id')
                ->map(static fn ($id): int => (int) $id)
                ->all();
        } catch (Throwable $e) {
            return [];
        }
    }

    /**
     * What one reader is waiting for, oldest first.
     *
     * @param int $adminId
     * @return array<int, object>
     */
    public function itemsFor(int $adminId): array
    {
        try {
            return DB::table('alert_batches')
                ->where('user_id', $adminId)
                ->orderBy('created_at')
                ->orderBy('id')
                ->get()
                ->all();
        } catch (Throwable $e) {
            return [];
        }
    }

    /**
     * Forget items that have been dealt with.
     *
     * @param array<int, int> $ids
     * @return void
     */
    public function forget(array $ids): void
    {
        if ($ids === []) {
            return;
        }

        try {
            DB::table('alert_batches')->whereIn('id', $ids)->delete();
        } catch (Throwable $e) {
            // Nothing to do about it here. The next sweep tries again, and a
            // duplicate summary is a smaller harm than a lost one.
        }
    }

    /**
     * Coerce anything at all into a full event => batched map.
     *
     * ⚠️ ABSENT IS INSTANT, which is the whole opposite of the matrix beside
     * it. The matrix defaults to ON because a task nobody reads is a task
     * nobody does; this defaults to OFF because holding somebody's mail without
     * being asked is a change to when they hear about their work.
     *
     * @param mixed $stored
     * @return array<string, bool>
     */
    public static function normalize($stored): array
    {
        if (is_string($stored)) {
            $stored = json_decode($stored, true);
        }

        $stored = is_array($stored) ? $stored : [];
        $modes = [];

        foreach (TaskNotificationPreferences::EVENTS as $event) {
            // ⚠️ AN EXEMPT EVENT IS ALWAYS INSTANT, whatever a stored row says.
            // Enforced here rather than only at the call site, so a row written
            // before an event joined the list cannot quietly start holding it.
            $modes[$event] = !self::isExempt($event) && !empty($stored[$event]);
        }

        return $modes;
    }

    /**
     * Whether this event is sent on its own whatever the setting says.
     *
     * @param string $event
     * @return bool
     */
    public static function isExempt(string $event): bool
    {
        return in_array($event, self::EXEMPT_EVENTS, true);
    }
}
