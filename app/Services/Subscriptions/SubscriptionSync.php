<?php

namespace App\Services\Subscriptions;

use App\Contracts\HostClock;
use App\Models\CalendarSubscription;
use App\Models\SubscriptionEvent;
use App\Services\Links\LinkRefused;
use DateTimeZone;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Throwable;

/**
 * Refill the cache a subscribed calendar is drawn from.
 *
 * ⚠️ NOTHING ON A PAGE RENDER EVER CALLS THIS — the same rule the Google sync
 * follows, and it matters more here: this fetches an address on the open
 * internet, and one slow provider would hang My Tasks for everybody who has
 * subscribed to anything.
 *
 * ⚠️ A FAILURE LEAVES THE PREVIOUS EVENTS ON THE GRID. Stale beats empty: a
 * reader whose provider is down should see this morning's meetings drawn from
 * an hour ago, not an empty week that reads as a free day.
 *
 * @package App\Services\Subscriptions
 */
final class SubscriptionSync
{
    /**
     * @param IcsFeedFetcher $fetcher
     */
    /**
     * @param IcsFeedFetcher $fetcher
     * @param HostClock|null $clock Whose day the events are written down in.
     *        Optional because the fetcher's default makes this constructable
     *        with no container at all — resolved lazily in {@see zoneFor()}.
     */
    public function __construct(
        private readonly IcsFeedFetcher $fetcher = new IcsFeedFetcher(),
        private readonly ?HostClock $clock = null
    )
    {
    }

    /**
     * Sync every subscription that can be synced.
     *
     * ⚠️ ONE SUBSCRIPTION'S FAILURE IS NOT THE RUN'S. A dead address on one
     * reader's row must not stop the other forty from refreshing.
     *
     * @return array{subscriptions: int, events: int, unchanged: int, failed: int}
     */
    public function syncAll(): array
    {
        $summary = ['subscriptions' => 0, 'events' => 0, 'unchanged' => 0, 'failed' => 0];

        CalendarSubscription::query()
            ->where('is_shown', true)
            ->orderBy('id')
            ->each(function (CalendarSubscription $subscription) use (&$summary): void {
                $summary['subscriptions']++;

                try {
                    $result = $this->sync($subscription);

                    if ($result === null) {
                        $summary['unchanged']++;

                        return;
                    }

                    $summary['events'] += $result;
                } catch (Throwable $e) {
                    $summary['failed']++;
                    $this->recordError($subscription, $e->getMessage());
                }
            });

        return $summary;
    }

    /**
     * Refill one subscription.
     *
     * @param CalendarSubscription $subscription
     * @return int|null Events cached, or null when the provider said "not
     *         changed" and nothing needed doing.
     * @throws IcsUnreadable|LinkRefused
     */
    public function sync(CalendarSubscription $subscription): ?int
    {
        if (!$subscription->isUsable()) {
            // The URL will not decrypt — an APP_KEY rotation. There is nothing
            // to fetch and nothing a retry would fix.
            throw new IcsUnreadable('That address could not be read back. Paste it again.');
        }

        // ⚠️ THE FAILURE IS RECORDED HERE AND THEN RETHROWN, rather than only
        // by the sweep. A subscription refreshed by hand, or fetched the moment
        // it is added, goes through a caller that reports to a person — and a
        // row whose error was never written is a row the settings page swears
        // is fine while its calendar sits empty.
        try {
            $answer = $this->fetcher->fetch(
                (string) $subscription->url,
                $subscription->etag,
                $subscription->last_modified
            );
        } catch (Throwable $e) {
            $this->recordError($subscription, $e->getMessage());

            throw $e;
        }

        if ($answer['status'] === 304) {
            // ⚠️ THE COMMON ANSWER, AND IT IS A SUCCESS. The stamp moves so the
            // settings page can say the subscription is alive; the events are
            // left exactly as they are.
            $subscription->forceFill([
                'last_synced_at' => Carbon::now(),
                'last_error' => null,
                'last_error_at' => null,
            ])->save();

            return null;
        }

        [$from, $to] = self::window($this->zoneFor((int) $subscription->user_id));

        try {
            $rows = IcsEventNormaliser::rows(
                $answer['body'],
                $from,
                $to,
                // ⚠️ THE SUBSCRIBER'S ZONE, NOT THE INSTANCE'S — the same bug
                // the Google sync had, in the same shape. `calendar_events`
                // holds a date and a bare time, so whatever zone this expansion
                // lands in is silently what the grid then draws. It was
                // `config('app.timezone')`, which is UTC here.
                $this->zoneFor((int) $subscription->user_id)
            );
        } catch (Throwable $e) {
            // The commonest one by far: the address answered with a sign-in
            // page, because what was pasted was the calendar's WEB page rather
            // than its published .ics.
            $this->recordError($subscription, $e->getMessage());

            throw $e;
        }

        $now = Carbon::now()->format('Y-m-d H:i:s');
        $adminId = (int) $subscription->user_id;

        $prepared = array_map(
            static fn (array $row): array => $row + [
                'subscription_id' => $subscription->id,
                'user_id' => $adminId,
                'created_at' => $now,
                'updated_at' => $now,
            ],
            $rows
        );

        // ⚠️ REPLACE, NOT MERGE, AND IN ONE TRANSACTION. There is no natural
        // key to match on — one UID is a whole expanded series — and a deleted
        // event is simply absent from the document rather than tombstoned, so
        // anything surviving a fetch it was not in is a meeting drawn on a day
        // it is not happening. The transaction is what stops a reader loading
        // the page in the gap and seeing an empty week.
        DB::transaction(function () use ($subscription, $prepared): void {
            SubscriptionEvent::query()->where('subscription_id', $subscription->id)->delete();

            foreach (array_chunk($prepared, 200) as $chunk) {
                DB::table('subscription_events')->insert($chunk);
            }
        });

        $subscription->forceFill([
            // ⚠️ A MISSING HEADER DOES NOT CLEAR A GOOD ONE. Providers drop
            // these intermittently — a CDN miss, a failover node — and writing
            // the null through meant one such response permanently disabled the
            // conditional fetch for that feed: every poll a full download and a
            // full re-expansion, ninety-six times a day, with nothing on screen
            // to show the saving had been lost.
            'etag' => $answer['etag'] ?? $subscription->etag,
            'last_modified' => $answer['last_modified'] ?? $subscription->last_modified,
            'last_synced_at' => Carbon::now(),
            'last_error' => null,
            'last_error_at' => null,
        ])->save();

        return count($prepared);
    }

    /**
     * The window every fetch is expanded into.
     *
     * ⚠️ NOT SHARED WITH THE GOOGLE SYNC'S, deliberately. They answer the same
     * question and are allowed to diverge: an OAuth account is polled cheaply
     * over an API, and a subscription is a whole document re-expanded, so the
     * forward reach is the knob that would be turned first if this got
     * expensive.
     *
     * @param DateTimeZone|null $timezone Whose midnights the edges are. Null
     *        is the instance's, for a caller with no reader in hand.
     * @return array{0: Carbon, 1: Carbon}
     */
    public static function window(?DateTimeZone $timezone = null): array
    {
        $now = $timezone === null ? Carbon::now() : Carbon::now($timezone);

        return [
            $now->copy()->subMonths((int) config('tasks.subscriptions.window_back_months', 1))->startOfDay(),
            $now->copy()->addMonths((int) config('tasks.subscriptions.window_forward_months', 6))->endOfDay(),
        ];
    }

    /**
     * The zone one subscriber's events are written down in.
     *
     * ⚠️ RESOLVED LATELY, not in the constructor, because this class is
     * constructible with no container — `new SubscriptionSync(...)` in a test —
     * and a required binding there would make that constructor a container
     * call. A reader with nothing in `users.timezone` gets `piju.timezone`,
     * which is App\Support\Clock's own answer rather than a second one here.
     *
     * @param int $userId
     * @return DateTimeZone
     */
    private function zoneFor(int $userId): DateTimeZone
    {
        return ($this->clock ?? app(HostClock::class))->timezoneFor($userId);
    }

    /**
     * Record a failure where the reader will see it.
     *
     * @param CalendarSubscription $subscription
     * @param string $message
     * @return void
     */
    private function recordError(CalendarSubscription $subscription, string $message): void
    {
        $subscription->forceFill([
            'last_error' => mb_substr(preg_replace('/\s+/', ' ', $message) ?? $message, 0, 255),
            'last_error_at' => Carbon::now(),
        ])->save();
    }
}
