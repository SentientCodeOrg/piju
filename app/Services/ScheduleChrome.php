<?php

namespace App\Services;

use App\Support\ZoneLabel;
use DateTimeInterface;

/**
 * The schedule popover's chrome — the 27 `__()` calls
 * `schedule-picker.blade.php` and `schedule-calendar.blade.php` make between
 * them, the hour an all-day reminder fires at, and the reader's own day.
 *
 * ⚠️ ONE BUNDLE FOR THE PAGE, NOT ONE PER ROW. Twelve date cells share one
 * picker; the strings are page facts.
 *
 * ⚠️ AND NOW ONE BUNDLE FOR EVERY PAGE THAT HAS ONE. This was
 * {@see HomeScreen}'s own private `schedule()` and is a class because `/mine`
 * needs the identical bundle: `resources/js/web/app/schedule/SchedulePickerHost.tsx`
 * is ONE panel shared by every screen that shows a date, so a second hand-typed
 * copy of the same 27 keys is a copy that drifts — and there is already
 * evidence of exactly that, see the last paragraph.
 *
 * ⚠️ THE PICKER'S OTHER STRINGS ARE NOT HERE AND MUST NOT BE. The repeat
 * labels, the seven reminder names, the four refusals and "No date" are
 * COMPOSED after a press, between two server answers, from the reader's own
 * draft — they are the `js` group's proper business and they already live
 * there.
 *
 * ⚠️ `allDayHour` IS THE SERVER'S — the same call `schedule-picker.blade.php`
 * prints into `window.TASKS_REMINDER_ALL_DAY_HOUR`. A React picker reading
 * that global would be reading a value a Blade partial happens to print; one
 * assuming 9 would grey the wrong reminder rows on every instance that has
 * moved the hour.
 *
 * ⚠️ `today` IS THE SERVER'S TOO, AND IT CLOSES A REPORTED GAP.
 * `SchedulePickerHost` wants *"the server's day, never the browser's"* and had
 * nothing on the wire to read, so `Home.tsx` and `TaskSurface.tsx` both
 * invented one from `new Date()` and both wrote the gap down where they did it.
 * The reader's day is `HostClock::nowFor($adminId)`'s — the same answer that
 * decided which of their tasks are late — so a reader whose profile timezone
 * differs from their device's saw the panel name a different "Today" from the
 * one the rows were coloured against.
 *
 * ⚠️ THE THIRD COPY IS FOLDED IN, AND `zoneNote` IS WHY IT HAD TO BE.
 * `TaskController::detailPayload()` used to type the same labels out a second
 * time for the task drawer and carried no `today` at all. It now calls this
 * class with the `$readerNow` it already holds — the one-line change the note
 * that stood here asked for. It stopped being optional the moment one of the
 * labels was built from the reader instead of only from `lang/`: a hand-typed
 * copy can keep 26 constants in step by being careful, and cannot compute a
 * zone it has no reader for.
 *
 * ⚠️ `zoneNote` IS THE ONE LABEL THAT IS NOT A CONSTANT. Every task time in
 * this product is a FLOATING wall clock — `tasks.due_time` is a `time` column,
 * never converted — so a task due at nine is due at nine wherever its reader
 * is, and since 2026-09-15 `tasks.remind_at` is derived from that floating
 * clock in the recipient's own zone. Nothing on any screen said so, which left
 * a reader who travels unable to tell which of their times would move with
 * them. The sentence names the zone the product is actually answering them in,
 * which for almost everybody is still `piju.timezone` rather than a zone they
 * chose. It is a quiet note, never a warning.
 *
 * ⚠️ AND IT IS BUILT FROM `$readerNow`, NOT FROM A ZONE LOOKED UP HERE —
 * {@see \App\Support\ZoneLabel} states why the two halves of an offset cannot
 * be fetched separately. With `PIJU_TIMEZONE=UTC` pinned in `phpunit.xml` and
 * no fixture setting `users.timezone`, an implementation that read the
 * PROCESS's zone here would pass every test in the suite that did not bind a
 * fake `HostClock` — see `tests/Tasks/ReaderZoneOnScreenTest.php`.
 *
 * @package App\Services
 */
final class ScheduleChrome
{
    /**
     * @param DateTimeInterface $readerNow The reader's OWN moment —
     *        `App\Contracts\HostClock::nowFor()`'s answer, never `now()` and
     *        never a browser's. AGENTS.md: *"anything needing a person's day
     *        asks `App\Contracts\HostClock`"*.
     * @return array{allDayHour: int, today: string, labels: array<string, string>}
     */
    public static function for(DateTimeInterface $readerNow): array
    {
        return [
            'allDayHour' => (int) TaskSettings::allDayHour(),
            'today' => $readerNow->format('Y-m-d'),
            'labels' => [
                'due' => __('app.due'),
                'start' => __('app.start'),
                'end' => __('app.schedule_end'),
                'dueTime' => __('app.due_time'),
                // ⚠️ THE ONE LABEL HERE BUILT FROM THE READER RATHER THAN ONLY
                // FROM `lang/` — see this class's own ⚠️ on it below.
                'zoneNote' => __('app.schedule_zone_note', ['zone' => ZoneLabel::of($readerNow)]),
                'allDay' => __('app.all_day'),
                'tabDate' => __('app.schedule_tab_date'),
                'tabDuration' => __('app.schedule_tab_duration'),
                'quickToday' => __('app.quick_today'),
                'quickTomorrow' => __('app.quick_tomorrow'),
                'quickNextWeek' => __('app.quick_next_week'),
                'quickTonight' => __('app.quick_tonight'),
                'previousMonth' => __('app.previous_month'),
                'thisMonth' => __('app.this_month'),
                'nextMonth' => __('app.next_month'),
                'reminder' => __('app.schedule_reminder'),
                'clear' => __('app.schedule_clear'),
                'ok' => __('app.schedule_ok'),
                'repeat' => __('app.repeat'),
                'repeatEvery' => __('app.repeat_every'),
                'repeatOnDays' => __('app.repeat_on_days'),
                'repeatMode' => __('app.repeat_mode'),
                'repeatOnSchedule' => __('app.repeat_on_schedule'),
                'repeatAfterCompletion' => __('app.repeat_after_completion'),
                'repeatEndsNever' => __('app.repeat_ends_never'),
                'repeatEndsOn' => __('app.repeat_ends_on'),
                'repeatMaxOccurrences' => __('app.repeat_max_occurrences'),
            ],
        ];
    }
}
