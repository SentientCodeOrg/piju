<?php

namespace App\Services;

use App\Support\Settings as Settings;

/**
 * The product's three instance-wide numbers, and where each of them comes from.
 *
 * Reminders were configurable only through the environment: an operator who
 * wanted all-day reminders at eight rather than nine had to edit a `.env` and
 * restart the container, and `tasks_due_soon_days` — which
 * {@see TaskDigestService::windowDays()} has always read — had no screen that
 * could write it at all. This class is the one place the three are resolved,
 * so the settings screen and the scan cannot disagree about what the instance
 * is set to.
 *
 * ⚠️ THE ORDER IS SETTING, THEN CONFIG, THEN THE LITERAL, and it is a
 * precedence rather than a fallback chain of equals. A row in `settings` was
 * typed by an administrator on this instance and beats a `.env` written when
 * the container was built; the literal exists because both of the others can
 * be absent, and this runs in a scheduler tick that must not die over it.
 *
 * ⚠️ NON-NUMERIC IS NEVER ZERO. Every read here goes through `is_numeric()`
 * rather than a cast, for the reason spelled out at length in
 * {@see TaskReminderService::catchUpMinutes()}: `TASKS_REMINDER_CATCH_UP_MINUTES=`
 * with nothing after the equals makes `config()` answer `''`, and `(int) ''`
 * is `0` — which is a real instruction here, and a destructive one. A blank is
 * "nobody said", never "burn everything already past".
 *
 * ⚠️ SAVING ONE MAKES THE ENVIRONMENT IRRELEVANT FOR IT. There is no "unset"
 * on the screen, so the first save pins the value in the database and the
 * matching `TASKS_*` variable stops being consulted for that key. That is the
 * honest reading of a form field showing a number: the number it shows is the
 * number that applies.
 *
 * @package App\Services
 */
final class TaskSettings
{
    /** The hour an all-day task's reminder is measured from, 0-23. */
    public const KEY_ALL_DAY_HOUR = 'tasks_reminder_all_day_hour';

    /** How far back `tasks:send-reminders` still delivers, in minutes. */
    public const KEY_CATCH_UP_MINUTES = 'tasks_reminder_catch_up_minutes';

    /** How far ahead the digest looks, in days. */
    public const KEY_DUE_SOON_DAYS = 'tasks_due_soon_days';

    /**
     * The largest catch-up window the screen accepts, in minutes.
     *
     * A week. Past that the window stops being "the scan was down over the
     * weekend" and becomes "deliver everything, however old", which is the
     * burst {@see TaskReminderService} exists to prevent.
     */
    public const MAX_CATCH_UP_MINUTES = 10080;

    /** The largest digest horizon the screen accepts, in days. */
    public const MAX_DUE_SOON_DAYS = 365;

    /** What `tasks.due_soon_days` defaults to, repeated for the blank-value hole. */
    public const DEFAULT_DUE_SOON_DAYS = 7;

    /**
     * The hour an all-day task's reminder is measured from.
     *
     * ⚠️ AN EXPLICIT 0 IS MIDNIGHT and is honoured; a blank is not. See the
     * class header. Anything outside 0-23 is a value no clock has, so it reads
     * as nobody having said — {@see TaskReminder::allDayTime()} would fall back
     * anyway, and falling back here means the settings screen shows the hour
     * that will actually be used.
     *
     * @return int
     */
    public static function allDayHour(): int
    {
        $stored = self::stored(self::KEY_ALL_DAY_HOUR);

        if ($stored !== null && $stored >= 0 && $stored <= 23) {
            return $stored;
        }

        $raw = config('tasks.reminder_all_day_hour', TaskReminder::DEFAULT_ALL_DAY_HOUR);

        if (!is_numeric($raw)) {
            return TaskReminder::DEFAULT_ALL_DAY_HOUR;
        }

        $hour = (int) $raw;

        return $hour >= 0 && $hour <= 23 ? $hour : TaskReminder::DEFAULT_ALL_DAY_HOUR;
    }

    /**
     * How far back a run still delivers, in minutes.
     *
     * ⚠️ ZERO IS A REAL ANSWER AND IT SUPPRESSES. It burns every reminder
     * already past instead of delivering it, which is why the screen states so
     * beside the field and why only a typed digit can produce it.
     *
     * @return int
     */
    public static function catchUpMinutes(): int
    {
        $stored = self::stored(self::KEY_CATCH_UP_MINUTES);

        if ($stored !== null && $stored >= 0) {
            return $stored;
        }

        $raw = config('tasks.reminder_catch_up_minutes', TaskReminderService::DEFAULT_CATCH_UP_MINUTES);

        if (!is_numeric($raw)) {
            return TaskReminderService::DEFAULT_CATCH_UP_MINUTES;
        }

        $minutes = (int) $raw;

        return $minutes >= 0 ? $minutes : TaskReminderService::DEFAULT_CATCH_UP_MINUTES;
    }

    /**
     * How far ahead the digest looks, in days.
     *
     * ⚠️ ZERO IS "NOBODY SAID" HERE, not "look no days ahead" — the reading
     * {@see TaskDigestService::windowDays()} has always had, kept because a
     * digest with a zero-day horizon is a mail with nothing in it that still
     * goes out every morning.
     *
     * @return int
     */
    public static function dueSoonDays(): int
    {
        $stored = self::stored(self::KEY_DUE_SOON_DAYS);

        if ($stored !== null && $stored > 0) {
            return $stored;
        }

        $raw = config('tasks.due_soon_days', self::DEFAULT_DUE_SOON_DAYS);

        if (!is_numeric($raw)) {
            return self::DEFAULT_DUE_SOON_DAYS;
        }

        $days = (int) $raw;

        return $days > 0 ? $days : self::DEFAULT_DUE_SOON_DAYS;
    }

    /**
     * Everything the settings screen shows, resolved.
     *
     * @return array{all_day_hour: int, catch_up_minutes: int, due_soon_days: int}
     */
    public static function all(): array
    {
        // One statement rather than three, and it seeds the cache the three
        // reads below then hit — see Settings::prime().
        Settings::prime([self::KEY_ALL_DAY_HOUR, self::KEY_CATCH_UP_MINUTES, self::KEY_DUE_SOON_DAYS]);

        return [
            'all_day_hour' => self::allDayHour(),
            'catch_up_minutes' => self::catchUpMinutes(),
            'due_soon_days' => self::dueSoonDays(),
        ];
    }

    /**
     * Write the three, having already been told they are numbers in range.
     *
     * ⚠️ VALIDATION IS THE REQUEST'S, NOT THIS METHOD'S — see
     * {@see \App\Http\Requests\ReminderSettingsRequest}. What this does
     * guarantee is that nothing is written as an empty string: a blank row
     * would read back through `is_numeric()` as "nobody said", which is a
     * setting that silently un-saves itself.
     *
     * ⚠️ THREE PARAMETERS, NOT AN ARRAY. An array shape is a docblock promise
     * the language does not keep: a caller passing a partial one — a console
     * command, an installer, a second screen saving only what it knows about —
     * got `(int) null` for every key it left out, which is `0`. Zero is
     * MIDNIGHT for the hour and NO CATCH-UP AT ALL for the scan, the one value
     * this whole class exists to make somebody type on purpose. Three required
     * `int`s cannot be arrived at by omission.
     *
     * ⚠️ AND IT REPORTS WHETHER IT WORKED. `Settings::set()` catches its own
     * exception and answers `false` — a missing settings table, a permission
     * problem, a row the instance's legacy schema rejects — so a caller that
     * ignored the return told the administrator "saved" over a write that
     * never happened, and then redrew the OLD numbers underneath the notice.
     *
     * @param int $allDayHour 0-23.
     * @param int $catchUpMinutes 0 or more.
     * @param int $dueSoonDays 1 or more.
     * @return bool False when any of the three did not reach the table.
     */
    public static function save(int $allDayHour, int $catchUpMinutes, int $dueSoonDays): bool
    {
        // ⚠️ NOT SHORT-CIRCUITED. `&&` would stop at the first failure and
        // leave the rest of the screen's numbers unwritten while the two the
        // reader can see agree with each other — a half-saved form is harder to
        // diagnose than one that failed outright.
        $written = [
            Settings::set(self::KEY_ALL_DAY_HOUR, (string) $allDayHour),
            Settings::set(self::KEY_CATCH_UP_MINUTES, (string) $catchUpMinutes),
            Settings::set(self::KEY_DUE_SOON_DAYS, (string) $dueSoonDays),
        ];

        return !in_array(false, $written, true);
    }

    /**
     * One stored setting as an integer, or null when there is not one to read.
     *
     * @param string $key
     * @return int|null
     */
    private static function stored(string $key): ?int
    {
        $raw = Settings::get($key);

        return is_numeric($raw) ? (int) $raw : null;
    }
}
