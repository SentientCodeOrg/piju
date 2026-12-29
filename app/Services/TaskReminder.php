<?php

namespace App\Services;

use DateTimeZone;
use Illuminate\Support\Carbon;

/**
 * When a task's reminder falls due.
 *
 * Pure — a date, a time, an offset and the recipient's zone in, an instant out.
 * No container, no database, no clock of its own: "half an hour before a nine
 * o'clock task in Tokyo" can be answered in a unit test rather than by waiting
 * until half past eight.
 *
 * ⚠️ NULL IS NOT ZERO. `0` is a reminder AT the moment the task is due; `null`
 * is nobody having asked for one. The column says the same thing — see the
 * migration — and every branch in here keeps the two apart, because an offset
 * read as "zero or nothing" would arm a reminder on every dated task in the
 * product.
 *
 * ⚠️ TWO STEPS, AND CONFLATING THEM IS THE BUG THIS CLASS WAS FIXED FOR.
 *
 * **Step one is calendar arithmetic in a frame with no daylight saving in it.**
 * `due_time` is a `time` column — a FLOATING wall clock, with no zone stored
 * beside it and none to be recovered — and what a reader means by "the day
 * before" is the same time of day, not the same number of elapsed seconds.
 * Subtracting 1440 minutes inside a zone that changes offset answers 08:00 for
 * a 09:00 task on the two Sundays a year the clocks move, which is a reminder
 * that reads wrong beside the task it belongs to. So the subtraction is done in
 * UTC and its answer is still a FLOATING wall clock: digits, in nobody's zone.
 *
 * **Step two reads those digits in the RECIPIENT'S zone.** `remind_at` is a
 * `timestamptz` — an instant — so the floating clock has to be told whose
 * o'clock it is before it can be stored, and the only honest answer is the
 * person the reminder is for. Until 2026-09-15 there was no step two: the
 * subtraction's UTC digits were stored as if they were an instant, so a task
 * due at 09:00 with half an hour's notice fired at 08:30 UTC — 10:30 in Rome,
 * ninety minutes AFTER the task was due, and 04:30 in New York, in the middle
 * of the night. Only a reader who happened to live in UTC was ever reminded at
 * the time they asked for.
 *
 * ⚠️ THE ZONE IS AN ARGUMENT, AND THAT IS WHAT KEEPS THIS CLASS PURE. No
 * container, no {@see \App\Contracts\HostClock}, no database: the caller that
 * knows who the recipient is resolves their zone and hands it in, so "half an
 * hour before a nine o'clock task in Tokyo" stays answerable in a unit test.
 * {@see \App\Services\TaskReminders} is that caller, and the zone is the
 * row's owner's — the person {@see \App\Services\TaskNotifier::remindOne()}
 * delivers to, because a write and a delivery that disagreed about whose
 * clock it is would be this bug again with two places to look for it.
 *
 * ⚠️ AND THE ANSWER COMES BACK AS A UTC `Y-m-d H:i:s` STRING, which is what
 * keeps {@see \App\Services\TaskReminders::rearm()} idempotent. The two
 * wall clocks a zone cannot hold are absorbed here rather than by the column:
 * 02:00-02:59 does not exist in Rome on the spring Sunday, so PHP resolves it
 * forward to a real instant, and 02:00-02:59 happens TWICE on the autumn one,
 * so PHP picks one — both deterministically, and both on the way IN. After
 * that the value is an instant, UTC has no missing or repeated hours to spell
 * it in, and the string this returns is exactly the string the column reads
 * back. Computed and stored can no longer drift, so the re-arm comparison
 * cannot fire on a save that changed nothing, and no reminder is delivered
 * twice because somebody renamed a task.
 *
 * ⚠️ THE UTC SPELLING DEPENDS ON `app.timezone` STAYING UTC, and it is meant
 * to. `config/app.php` says `UTC`, `config/database.php`'s `pgsql` connection
 * names no `timezone` of its own, so Postgres reads a naked `Y-m-d H:i:s` in
 * the server's `Etc/UTC` — the two agree, and
 * `dev-docs/2026-09-02-pijuapp-time-zones.md` is where the reasons that must
 * stay true are written down. A `DateTimeZone` handed in here is a READING
 * zone and never touches that.
 *
 * @package App\Services
 */
final class TaskReminder
{
    /** At the moment the task is due, not before it. */
    public const ON_TIME = 0;

    /**
     * The hour an all-day task is measured from when the instance has not said.
     *
     * ⚠️ NOT MIDNIGHT — see {@see allDayTime()}. Public because the caller that
     * reads `tasks.reminder_all_day_hour` has to fall back to the same number
     * this class does; two literals nine lines apart is how they stop agreeing.
     */
    public const DEFAULT_ALL_DAY_HOUR = 9;

    /**
     * What the picker offers, in minutes BEFORE the trigger.
     *
     * The list is the validation rule as well as the menu — see
     * {@see \App\Http\Requests\TaskRequest} — so a value outside it
     * cannot be armed by a hand-made request and then be undrawable by every
     * control that would have to show it back.
     *
     * ⚠️ ASCENDING, AND EVERY ENTRY NEEDS A BRANCH IN {@see describe()} AND IN
     * `web/schedule/picker.ts`'s `REMINDER_OFFSETS` and `reminderLabel()`. A sixth
     * value added here alone would validate, store and arm perfectly well while
     * every screen showed it as a bare number of minutes.
     *
     * ⚠️ THE TWO LONG ONES ARE LONGER THAN THE CATCH-UP WINDOW, which is not a
     * problem and is worth saying once: the offset moves `remind_at` backwards
     * when the task is written, and the window is measured from the trigger to
     * the scan that reads it. A week's notice fires a week early and is not
     * stale for having been asked for early.
     */
    public const OFFSETS = [self::ON_TIME, 5, 30, 60, 1440, 2880, 10080];

    /**
     * The rule `task.schedule` and `/schedule` give `reminder_offset_minutes`
     * since R3 of dev-docs/2026-09-25-multiple-task-reminders.md: a VALUE is
     * refused — the client is setting a reminder that would ring nowhere, and
     * the 422 says to update the app — while null is accepted and ignored, so
     * a pre-R2 web tab that re-sends every key can still save its dates.
     *
     * @return \Closure(string, mixed, \Closure): void
     */
    public static function legacyOffsetRefused(): \Closure
    {
        return static function (string $attribute, mixed $value, \Closure $fail): void {
            if ($value !== null) {
                $fail(__('app.reminder_offset_retired'));
            }
        };
    }

    /**
     * The instant a task with these dates and this offset fires at, for a
     * recipient whose days are measured in `$zone`.
     *
     * @param string|null $dueDate `Y-m-d`; a trailing time is tolerated and
     *        ignored. Null is a task with no day, which is nothing to be early
     *        to.
     * @param string|null $dueTime `HH:MM` or `HH:MM:SS` — the drawer sends the
     *        first, a `time` column reads back as the second. Null, empty or
     *        unreadable means all-day, and `$allDayHour` answers instead.
     * @param int|null $offsetMinutes Minutes before; 0 is on time; null is
     *        nobody asked.
     * @param int $allDayHour 0-23, the instance's `tasks.reminder_all_day_hour`.
     * @param DateTimeZone $zone The RECIPIENT'S zone — `assigned_to ?? created_by`,
     *        resolved by the caller through {@see \App\Contracts\HostClock}.
     *        Required rather than defaulted: a default here would be the
     *        instance's clock wearing a reader's name, which is the whole of
     *        the bug this argument exists to end.
     * @return string|null `Y-m-d H:i:s` IN UTC — the instant, spelled the way
     *         the `timestamptz` column reads it back. Null when there is no
     *         reminder to arm.
     */
    public static function triggerAt(
        ?string $dueDate,
        ?string $dueTime,
        ?int $offsetMinutes,
        int $allDayHour,
        DateTimeZone $zone
    ): ?string {
        // Nobody asked, or there is no moment to be early to. Both answers are
        // "no trigger" — the difference between them lives in the offset
        // column, which this method never touches.
        if ($dueDate === null || $offsetMinutes === null) {
            return null;
        }

        $day = self::day($dueDate);

        if ($day === null) {
            return null;
        }

        $clock = self::time($dueTime) ?? self::allDayTime($allDayHour);

        // STEP ONE. UTC, and only as a frame with no daylight saving in it:
        // see the class docblock. Nothing here is converted to or from a zone,
        // and what comes out is a floating wall clock rather than a moment.
        $due = new Carbon($day . ' ' . $clock . ':00', 'UTC');

        // ⚠️ Clamped at zero. A negative offset would mean "remind me after it
        // was due", which no control offers and which the scan could not tell
        // apart from a reminder that simply fired late.
        $wall = $due->subMinutes(max(0, $offsetMinutes))->format('Y-m-d H:i:s');

        // STEP TWO. Whose o'clock those digits are.
        return self::instant($wall, $zone);
    }

    /**
     * The tag a reminder is known by on the server AND on the phone that
     * schedules it locally: `piju.r.<t>.<epoch seconds>`, where `<t>` is the
     * phone's own 32-hex `client_token`, otherwise `i` + the task id. A web
     * token (UUID, `ai-…`, up to 64 characters) falls back to the id so the tag
     * stays under APNs' 64-byte `apns-collapse-id`. Twin of `identifier()` in
     * `packages/core/when/reminder.ts`; see
     * dev-docs/2026-09-25-phone-local-reminders.md.
     */
    public static function identifier(?string $clientToken, int $id, int $epochSeconds): string
    {
        $t = $clientToken !== null && preg_match('/^[0-9a-f]{32}$/', $clientToken) === 1
            ? $clientToken
            : 'i' . $id;

        return 'piju.r.' . $t . '.' . $epochSeconds;
    }

    /**
     * That floating wall clock, read in one person's zone and spelled in UTC.
     *
     * ⚠️ THIS IS WHERE THE TWO AWKWARD HOURS ARE ABSORBED, and absorbing them
     * on the way IN is what makes the round trip exact. On Rome's spring
     * Sunday 02:00-02:59 is a wall clock the day never shows, and PHP resolves
     * it forward — `02:30` becomes `03:30+02:00`, one real instant. On the
     * autumn Sunday the same hour happens twice and PHP picks one, the same one
     * every time. Either way what leaves this method is an INSTANT, and an
     * instant has exactly one UTC spelling: the string is what the column
     * holds, what the column hands back, and therefore what
     * {@see \App\Services\TaskReminders::rearm()} compares against on
     * the next save. There is no second normalisation left to disagree with the
     * first, which is why a re-arming loop is no longer reachable from here.
     *
     * ⚠️ NO CLOCK IS READ. The input is an absolute `Y-m-d H:i:s` and the zone
     * is an argument, so nothing here resolves against "now" — the class stays
     * as testable as it was, and container-free for real rather than by way of
     * `date_default_timezone`.
     *
     * @param string $wall `Y-m-d H:i:s`, floating.
     * @param DateTimeZone $zone
     * @return string `Y-m-d H:i:s` in UTC.
     */
    private static function instant(string $wall, DateTimeZone $zone): string
    {
        return (new Carbon($wall, $zone))
            ->setTimezone('UTC')
            ->format('Y-m-d H:i:s');
    }

    /**
     * How the offset reads, for a chip on the drawer.
     *
     * Returns a translation KEY and its parameters rather than a sentence, so
     * the caller can render it in the reader's language. The same shape, and
     * for the same reason, as {@see RecurrenceRule::describe()}: this class has
     * no container and `__()` needs one.
     *
     * @param int|null $offset
     * @return array{0: string, 1: array<string, mixed>}
     */
    public static function describe(?int $offset): array
    {
        return match ($offset) {
            null => ['app.reminder_none', []],
            self::ON_TIME => ['app.reminder_on_time', []],
            5 => ['app.reminder_5_min', []],
            30 => ['app.reminder_30_min', []],
            60 => ['app.reminder_1_hour', []],
            1440 => ['app.reminder_1_day', []],
            2880 => ['app.reminder_2_days', []],
            10080 => ['app.reminder_1_week', []],
            // Unreachable from any control today — the request rule pins the
            // value to OFFSETS — but a row written before that list next
            // changes would otherwise describe itself as nothing at all.
            default => ['app.reminder_minutes_before', ['count' => $offset]],
        };
    }

    /**
     * The calendar day out of a date, or null when that is not what it is.
     *
     * A trailing time is tolerated: `due_date` is a `date:Y-m-d` cast and
     * arrives as ten characters, but a caller reading the raw column gets
     * midnight along with it, and losing the reminder over that difference
     * would be a failure with nothing on screen to say so.
     *
     * @param string $raw
     * @return string|null
     */
    private static function day(string $raw): ?string
    {
        if (preg_match('/^(\d{4})-(\d{2})-(\d{2})(?:[ T].*)?$/', trim($raw), $found) !== 1) {
            return null;
        }

        // checkdate rather than the shape alone: 2026-02-31 matches the regex,
        // and a date parser handed it answers the 3rd of March instead of
        // refusing — a reminder on a day the task is not due.
        return checkdate((int) $found[2], (int) $found[3], (int) $found[1])
            ? $found[1] . '-' . $found[2] . '-' . $found[3]
            : null;
    }

    /**
     * `HH:MM` out of a stored time, or null when there is not one.
     *
     * `due_time` is a MySQL TIME read back as `HH:MM:SS` while the drawer sends
     * `HH:MM`; they are the same instruction, and seconds are noise to a scan
     * that runs once a minute. Anything else is read as all-day rather than
     * refused — the fallback still arms a reminder, where a null would drop it.
     *
     * @param string|null $raw
     * @return string|null
     */
    private static function time(?string $raw): ?string
    {
        if ($raw === null) {
            return null;
        }

        if (preg_match('/^([01]\d|2[0-3]):([0-5]\d)(?::[0-5]\d)?$/', trim($raw), $found) !== 1) {
            return null;
        }

        return $found[1] . ':' . $found[2];
    }

    /**
     * The hour an all-day task's reminder is measured from.
     *
     * ⚠️ NOT MIDNIGHT. A task with a due date and no due time has no moment to
     * be early to, and a trigger derived from 00:00 arrives while nobody is
     * reading — "an hour before" would mean eleven the previous night. The hour
     * is the instance's, passed in rather than read here because this class has
     * no container to read it with.
     *
     * @param int $hour Anything outside 0-23 is read as {@see DEFAULT_ALL_DAY_HOUR}.
     * @return string
     */
    private static function allDayTime(int $hour): string
    {
        $safe = $hour >= 0 && $hour <= 23 ? $hour : self::DEFAULT_ALL_DAY_HOUR;

        return str_pad((string) $safe, 2, '0', STR_PAD_LEFT) . ':00';
    }
}
