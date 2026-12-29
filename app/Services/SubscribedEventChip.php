<?php

namespace App\Services;

use App\Models\SubscriptionEvent;

/**
 * One event from a subscribed calendar, in the shape the chip partial reads.
 *
 * The sibling of {@see GoogleEventChip}, and it returns the same keys for the
 * same reason: the grid, the bars and the agenda read ONE shape, and a third
 * would be a third set of edge cases in {@see CalendarSpans} and
 * {@see DayAgenda}.
 *
 * ⚠️ `id` IS NULL, AND THAT IS WHAT MAKES IT READ-ONLY. The chip partial draws
 * a null id as a plain span, and every script in the product binds
 * `[data-task-id]`, which it has not got. There is no read-only mode to keep in
 * step: the event is inert by construction.
 *
 * ⚠️ AND THERE IS NEVER A LINK, NOR AN `event_id` — WHICH IS THE DIFFERENCE
 * FROM ITS SIBLING NOW. A Google event carries an `htmlLink` to the page it
 * lives on AND a stable id this product can ask its own cache about, so its
 * chip opens a details panel here and offers a ⋯ menu. A subscribed calendar
 * publishes neither, and the feed address itself is a credential that must
 * never reach an `href` — so these stay the inert branch, saying when the
 * reader is busy, which is the whole of what the feed told us.
 *
 * ⚠️ PURE. No container, no database, no `__()` — the words for an event with
 * no title are passed in, as {@see GoogleEventChip::from()} takes them.
 *
 * @package App\Services
 */
final class SubscribedEventChip
{
    /**
     * What the calendar calls a row that came from a subscribed address.
     *
     * ⚠️ ITS OWN TYPE, NOT `gcal`. The two look alike on the grid and are
     * styled together in tasks.css, but a reader hovering one is told which
     * calendar it came from — and a single type would make "which of my
     * calendars is this" unanswerable in the markup.
     */
    public const TYPE = 'ics';

    /**
     * A cached event as a chip.
     *
     * @param SubscriptionEvent $event
     * @param string $calendarName What the reader called the subscription —
     *        drawn in the chip's context slot, where a task names its board.
     * @param string $colour The subscription's colour, already checked against
     *        the closed list. {@see \App\Models\CalendarSubscription::chipColour()}.
     * @param string $untitled What to call an event with no summary — a
     *        busy-only calendar publishes plenty. Passed in, because this class
     *        is pure and the unit harness boots no container.
     * @return array<string, mixed>
     */
    public static function from(
        SubscriptionEvent $event,
        string $calendarName,
        string $colour,
        string $untitled
    ): array {
        $title = trim((string) $event->title);

        return [
            // ⚠️ NULL. See the class docblock — this is the whole of read-only.
            'id' => null,
            // Nothing re-sorts an event, but the partial reads the key
            // unconditionally and a missing one is a notice on every chip.
            'title' => $title === '' ? $untitled : $title,
            'type' => self::TYPE,
            'done' => false,
            'color' => $colour,
            // Explicitly false, not null: null means "ask the page", and this
            // page says the reader may edit their own tasks.
            'can_edit' => false,
            // ⚠️ NEVER A LINK — see the class docblock. The only address this
            // row has is the feed's, and that is a credential.
            'url' => null,
            'start' => $event->start_date?->format('Y-m-d'),
            // The grid buckets by `due`, whatever the word means to a task: for
            // an event that is the day it ends, so a three-day conference is a
            // bar from its first cell to its last. {@see CalendarSpans::isBar()}.
            'due' => $event->end_date?->format('Y-m-d'),
            // Null is the all-day band, which is where an all-day event belongs.
            'time' => CalendarChip::clockTime($event->start_time),
            'minutes' => CalendarChip::minutes($event->duration_minutes),
            'assignee' => null,
            'labels' => [],
            // Empty, not a default: PRIORITY_COLOUR would give a chip with no
            // priority the medium colour, and an event has no priority at all.
            'priority' => '',
            'fields' => [],
            'facts' => [],
            // Which calendar, in the slot a task uses for its board.
            'context' => $calendarName,
            'repeats' => false,
        ];
    }
}
