<?php

namespace App\Services;

use Carbon\CarbonInterface;
use Illuminate\Support\Carbon;

/**
 * A window in one admin's day when nothing may arrive from outside the app.
 *
 * ⚠️ HELD, NEVER DROPPED, and that is the whole design. Quiet hours do not
 * decide WHETHER somebody is told — the matrix does that — only WHEN. What
 * would have been sent at 23:40 is queued to leave at 08:00, so a reader who
 * asks for an evening does not pay for it with a comment they never see. This
 * is why the answer is a MOMENT and not a boolean: a "should I send" question
 * has no honest answer that keeps the news.
 *
 * ⚠️ EMAIL ONLY. The bell is not held, and that is deliberate: a row
 * in a list somebody chooses to open is not an interruption, it is a place they
 * went to look. Holding those rows would mean the product hiding work from a
 * reader who deliberately went looking for it, at the exact hour they decided
 * to catch up.
 *
 * ⚠️ TWO PLACES APPLY IT, AND A CHANGE HERE HAS TO VISIT BOTH.
 * {@see TaskNotifier::alsoQueue()} holds the mail that goes out on its own, and
 * {@see \App\Console\Commands\SendBatchedTaskNotifications} holds the summary
 * that carries a reader's batched events. An item is only ever in one of the
 * two — alsoQueue() returns as soon as the pile has taken it — so the window is
 * applied once per notification, never stacked.
 *
 * ⚠️ AND A REMINDER IS NEVER HELD. Every other event is somebody else's act
 * arriving at the reader; a reminder is the reader's own past self, at a time
 * they chose. Silencing it is silencing their own alarm clock — and the product
 * already treats a reminder as a MOMENT rather than a message, which is why
 * `tasks.reminder_catch_up_minutes` exists to stop a late one being sent at
 * all. Holding one for nine hours would reintroduce exactly what that setting
 * prevents. Habit reminders ({@see HabitReminderService}) follow the same
 * rule and never consult this class — they fire at the chosen wall-clock
 * minute. {@see EXEMPT_EVENTS}.
 *
 * ⚠️ UNLESS the person opts in via `habit_preferences.reminders_respect_quiet_hours`
 * (default on). Then {@see HabitReminderService} calls {@see holdUntil()} and
 * holds the nudge until the window ends.
 *
 * ⚠️ PURE, and its own class for the reason {@see TaskStreak} is: the wrapping
 * window, the boundary minute and the DST edge are the parts that are easy to
 * get subtly wrong, and they are pinned by unit tests that boot nothing.
 *
 * ⚠️ THE INSTANCE'S CLOCK, NOT THE READER'S. There is no per-admin timezone
 * anywhere in this application, so "22:00" means 22:00 where the instance
 * lives. Stated because it is the first thing that will be wrong for somebody
 * working from another country, and because inventing a second timezone answer
 * here would put it out of step with every date the product already draws.
 *
 * @package App\Services
 */
final class QuietHours
{
    /** This window, in `task_preferences`, beside the notification matrix. */
    public const SETTING_KEY = 'quiet_hours';

    /**
     * Events that leave immediately whatever the window says.
     *
     * ⚠️ A LIST RATHER THAN A TEST ON THE EVENT NAME, so adding a second one is
     * a decision somebody has to write down here rather than a condition that
     * quietly grows.
     */
    public const EXEMPT_EVENTS = ['reminder'];

    /**
     * A stored window, or null where there is none.
     *
     * ⚠️ ANYTHING AT ALL GOES IN. The value is a JSON string in a shared
     * settings table that a console, an old shape or a half-written row could
     * put anything into, and a window this cannot read is no window rather than
     * an exception on the path of every comment.
     *
     * @param mixed $stored
     * @return array{from: string, to: string}|null
     */
    public static function parse($stored): ?array
    {
        if (is_string($stored)) {
            $stored = json_decode($stored, true);
        }

        if (!is_array($stored)) {
            return null;
        }

        $from = self::minutesOf($stored['from'] ?? null);
        $to = self::minutesOf($stored['to'] ?? null);

        // ⚠️ EQUAL ENDS ARE NO WINDOW, NOT A SILENT DAY. Read as a wrapping
        // window, 22:00–22:00 would cover every minute there is, so a stray row
        // would stop every mail on the instance for one reader with nothing on
        // any screen to explain it. The form refuses it too; this is the half
        // no form can reach.
        if ($from === null || $to === null || $from === $to) {
            return null;
        }

        return ['from' => self::clockOf($from), 'to' => self::clockOf($to)];
    }

    /**
     * When something caught by this window may leave, or null to send now.
     *
     * ⚠️ NULL MEANS "NOW", AND THAT IS THE COMMON ANSWER. Most of the day is
     * not quiet and most instances have no window at all, so the caller's fast
     * path is the one that does nothing.
     *
     * @param array{from: string, to: string}|null $window
     * @param CarbonInterface|null $now
     * @return CarbonInterface|null
     */
    public static function releaseAt(?array $window, ?CarbonInterface $now = null): ?CarbonInterface
    {
        if ($window === null) {
            return null;
        }

        $now = $now === null ? Carbon::now() : $now->copy();

        $from = self::minutesOf($window['from']);
        $to = self::minutesOf($window['to']);

        if ($from === null || $to === null || $from === $to) {
            return null;
        }

        $at = ($now->hour * 60) + $now->minute;

        // ⚠️ TWO SHAPES, AND THE WRAPPING ONE IS THE COMMON ONE. 22:00–08:00
        // crosses midnight, so its test is an OR where a same-day window's is
        // an AND. Getting this backwards is silent: the window would be quiet
        // for exactly the fourteen hours it was meant to leave alone.
        $inside = $from < $to
            ? ($at >= $from && $at < $to)
            : ($at >= $from || $at < $to);

        if (!$inside) {
            return null;
        }

        // ⚠️ THE END IS EXCLUSIVE, so a thing caught at 07:59 leaves at 08:00
        // and a thing arriving at 08:00 was never caught. Held work therefore
        // lands the moment the window closes rather than a minute later.
        $release = $now->copy()->startOfDay()->addMinutes($to);

        // The end has already gone past today, so it is tomorrow's — which is
        // every wrapping window read before midnight.
        //
        // ⚠️ REASSIGNED, NOT MUTATED. `$now` may be a CarbonImmutable — the
        // unit tests hand it one — and on an immutable instance a bare
        // `$release->addDay()` is a no-op whose result is thrown away. It reads
        // as working and is a day early for every evening on the instance.
        if ($release->lessThanOrEqualTo($now)) {
            $release = $release->addDay();
        }

        return $release;
    }

    /**
     * When quiet hours end if `$now` is inside the window, or null to proceed.
     *
     * Alias for {@see releaseAt()} — habit reminders use this name at the call
     * site; held mail uses `releaseAt`.
     *
     * @param array{from: string, to: string}|null $window
     * @param CarbonInterface|null $now
     * @return CarbonInterface|null
     */
    public static function holdUntil(?array $window, ?CarbonInterface $now = null): ?CarbonInterface
    {
        return self::releaseAt($window, $now);
    }

    /**
     * Whether this event ignores the window entirely.
     *
     * @param string $event
     * @return bool
     */
    public static function isExempt(string $event): bool
    {
        return in_array($event, self::EXEMPT_EVENTS, true);
    }

    /**
     * `HH:MM` as minutes past midnight, or null where it is not a time.
     *
     * ⚠️ `H:i` AND NOTHING ELSE. A time picker posts exactly that, and
     * accepting "10pm" or "22" here would mean two shapes in one column and a
     * second parser wherever it was read back.
     *
     * @param mixed $clock
     * @return int|null
     */
    public static function minutesOf($clock): ?int
    {
        if (!is_string($clock) || !preg_match('/^([01]\d|2[0-3]):([0-5]\d)$/', $clock, $parts)) {
            return null;
        }

        return ((int) $parts[1] * 60) + (int) $parts[2];
    }

    /**
     * Minutes past midnight as `HH:MM`.
     *
     * @param int $minutes
     * @return string
     */
    private static function clockOf(int $minutes): string
    {
        return sprintf('%02d:%02d', intdiv($minutes, 60), $minutes % 60);
    }
}
