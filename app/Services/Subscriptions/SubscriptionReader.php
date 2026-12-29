<?php

namespace App\Services\Subscriptions;

use App\Models\CalendarSubscription;
use App\Models\SubscriptionEvent;
use App\Services\SubscribedEventChip;

/**
 * What the calendar screen asks for: this reader's subscribed events, as chips.
 *
 * ⚠️ ONE QUERY, AND IT NEVER LEAVES THE DATABASE. This runs while a page is
 * drawn; the events come from `task_subscription_events`, which
 * {@see SubscriptionSync} refills from the scheduler.
 *
 * ⚠️ THE SUBSCRIPTIONS ARE FETCHED ONCE, not per chip. A month draws a hundred
 * chips and each needs its subscription's name and colour — asked per row that
 * is a hundred queries, the trap {@see \App\Services\CalendarChip} is
 * written against.
 *
 * @package App\Services\Subscriptions
 */
final class SubscriptionReader
{
    /**
     * A ceiling on one window's events.
     *
     * ⚠️ A CEILING ON A MISTAKE, not a use. A reader subscribed to four busy
     * public calendars can genuinely reach four figures in six months, and a
     * month cell with two hundred chips in it is not a calendar anybody can
     * read — but it IS a page that takes seconds to render for everybody
     * sharing the container.
     */
    public const MAX_EVENTS = 1500;

    /**
     * This admin's subscribed events in a window, as chips.
     *
     * @param int $adminId
     * @param string $from `Y-m-d`, inclusive.
     * @param string $to `Y-m-d`, inclusive.
     * @param string $untitled What to call an event with no summary.
     * @return array<int, array<string, mixed>>
     */
    public function chips(int $adminId, string $from, string $to, string $untitled): array
    {
        if ($adminId <= 0) {
            return [];
        }

        // access-checked: scopeInWindowFor() bounds the read to subscriptions
        // owned by THIS admin, and to the ones they have left switched on.
        $events = SubscriptionEvent::query()
            ->inWindowFor($adminId, $from, $to)
            ->orderBy('start_date')
            // All-day first within a day: the agenda's band sits above its
            // clock, so a null time is not "00:00" and must not sort last.
            ->orderByRaw('start_time IS NULL DESC')
            ->orderBy('start_time')
            ->orderBy('id')
            ->limit(self::MAX_EVENTS)
            ->get();

        if ($events->isEmpty()) {
            return [];
        }

        // ⚠️ A CAP THAT IS REACHED SAYS SO. Dropping the tail of an ordered
        // window silently draws the last days of the month as FREE, which is
        // the one thing a calendar must never do quietly. There is nowhere on
        // the grid to put a notice, so it goes where an operator will find it
        // when somebody reports missing events.
        if ($events->count() >= self::MAX_EVENTS) {
            error_log(sprintf(
                'tasks %s calendar: admin %d hit the %d-event window cap between %s and %s; '
                . 'later events are not drawn',
                'subscribed',
                $adminId,
                self::MAX_EVENTS,
                $from,
                $to
            ));
        }

        $subscriptions = CalendarSubscription::query()
            ->whereIn('id', $events->pluck('subscription_id')->unique()->all())
            ->get()
            ->keyBy('id');

        $chips = [];

        foreach ($events as $event) {
            /** @var CalendarSubscription|null $subscription */
            $subscription = $subscriptions->get($event->subscription_id);

            $chips[] = SubscribedEventChip::from(
                $event,
                (string) ($subscription?->name ?? ''),
                $subscription?->chipColour() ?? CalendarSubscription::FALLBACK_COLOUR,
                $untitled
            );
        }

        return $chips;
    }
}
