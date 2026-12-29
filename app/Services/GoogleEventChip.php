<?php

namespace App\Services;

use App\Models\GoogleEvent;

/**
 * One Google Calendar event, in the one shape the chip partial reads.
 *
 * The counterpart to {@see CalendarChip::fromTask()} for something this product
 * did not create and cannot change. It returns the same keys, because the grid,
 * the bars and the agenda all read that one shape — a second shape would be a
 * second set of edge cases in {@see CalendarSpans} and {@see DayAgenda}.
 *
 * ⚠️ `id` IS NULL, AND THAT IS WHAT MAKES IT READ-ONLY. Every script in the
 * product — `task-drawer.js`, `calendar-dnd.js`, `calendar-span.js`,
 * `resort.js` — binds `[data-task-id]`, which this chip has not got. There is
 * no separate read-only mode to keep in step: the event is inert by
 * construction.
 *
 * ⚠️ AND `event_id` IS A SECOND IDENTITY, WHICH IS NOT A CONTRADICTION OF THAT.
 * The chip used to be an ANCHOR to calendar.google.com, so the only answer this
 * product had to "what is this meeting?" was somebody else's website and the
 * month the reader was looking at. It is a span now, carrying GOOGLE'S OWN
 * EVENT ID, and `event-detail.js` opens the details here; the way out to Google
 * is a row on the menu rather than the whole of the chip. The id is Google's
 * and never `google_events.id`, because that table is deleted and rebuilt by
 * every sync — the same rule {@see \App\Models\GoogleEventHide} keeps.
 *
 * ⚠️ AND IT IS STILL NOT `data-task-id`. Read-only is unchanged: nothing drags
 * an event, nothing re-sorts one, and no endpoint reached from this chip
 * writes to `tasks`.
 *
 * ⚠️ PURE. No container, no database, no `__()`: the words for an event with no
 * title are passed in, the same way {@see CalendarChip::fromTask()} is handed
 * the name of the board a task came off.
 *
 * @package App\Services
 */
final class GoogleEventChip
{
    /**
     * What the calendar calls a row that came from Google.
     *
     * Drives `tasks-kind--gcal` in tasks.css, which is what makes an event
     * visibly not a task — the point of drawing them together at all is that
     * the reader can tell which is which at a glance.
     */
    public const TYPE = 'gcal';

    /**
     * A cached event as a chip.
     *
     * @param GoogleEvent $event
     * @param string $calendarName Which calendar it came off — drawn as the
     *        chip's context, the slot a task uses for its board's name.
     * @param string $colour The calendar's colour, already checked against a
     *        six-digit hex. {@see \App\Models\GoogleCalendar::chipColour()}.
     * @param string $untitled What to call an event with no summary — a
     *        calendar shared as free/busy has none. Passed in, because this
     *        class is pure and the unit harness boots no container.
     * @param bool $hidden Whether this reader has told the calendar to draw
     *        this one faintly. Passed in rather than looked up, for the reason
     *        every other argument here is: the class is pure, and the answer is
     *        one query for a whole window rather than one per chip.
     *        {@see \App\Services\Google\GoogleEventHides}.
     * @return array<string, mixed>
     */
    public static function from(
        GoogleEvent $event,
        string $calendarName,
        string $colour,
        string $untitled,
        bool $hidden = false
    ): array {
        $title = trim((string) $event->title);

        return [
            // ⚠️ NULL. See the class docblock — this is the whole of read-only.
            'id' => null,
            // Nothing re-sorts an event, but the key is read unconditionally
            // by the partial and a missing one would be a notice on every chip.
            'title' => $title === '' ? $untitled : $title,
            'type' => self::TYPE,
            // An event is not work with a state; it happened or it will.
            'done' => false,
            'color' => $colour,
            // ⚠️ EXPLICITLY FALSE, not null. Null means "ask the page", and the
            // page this is drawn on says the reader may edit their own tasks.
            'can_edit' => false,
            // ⚠️ NO LONGER WHAT THE CHIP IS. The grid draws an event as a span
            // and opens the details HERE — see the class docblock — so this key
            // decides nothing on a calendar any more. It is still read by
            // {@see \App\Services\TodayPlanCard}, whose rows are links, and it
            // is what `data-event-url` on the chip is built from, which is the
            // menu's way out to Google.
            //
            // Validated to https on a Google host when it was stored, and null
            // when it was not. {@see \App\Services\Google\GoogleEventNormaliser}.
            'url' => $event->html_link,
            // ⚠️ GOOGLE'S ID, AND IT IS WHAT MAKES THE CHIP PRESSABLE. Present
            // on every Google event and on nothing else in this product, which
            // is how `task-menu.js` and `event-detail.js` route on it without
            // widening a selector that means "a task".
            'event_id' => (string) $event->google_event_id,
            // ⚠️ FAINT, NOT ABSENT. The chip stays exactly where it was at a
            // third of its opacity: the hour is still spoken for, and a
            // calendar that dropped the chip would answer "am I free on
            // Tuesday?" with a lie.
            'event_hidden' => $hidden,
            'start' => $event->start_date?->format('Y-m-d'),
            // ⚠️ THE GRID BUCKETS BY `due`, whatever the word means to a task.
            // For an event that is the day it ends, so a three-day conference
            // is a bar from its first cell to its last exactly as work that
            // lasts is. {@see CalendarSpans::isBar()}.
            'due' => $event->end_date?->format('Y-m-d'),
            // Null is the all-day band, and that is where an all-day event
            // belongs. {@see DayAgenda}.
            'time' => CalendarChip::clockTime($event->start_time),
            'minutes' => CalendarChip::minutes($event->duration_minutes),
            'assignee' => null,
            'labels' => [],
            // ⚠️ EMPTY, NOT A DEFAULT. `PRIORITY_COLOUR` would give a chip with
            // no priority the medium colour, and an event has no priority at
            // all — the colour it wears is its calendar's.
            'priority' => '',
            'fields' => [],
            // Nothing here is sortable: an event is never re-placed by
            // resort.js, which reads `[data-task-id]`.
            'facts' => [],
            // Which calendar, in the slot a task uses for its board.
            'context' => $calendarName,
            'repeats' => false,
        ];
    }
}
