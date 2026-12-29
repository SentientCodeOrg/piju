<?php

namespace App\Services\Subscriptions;

use App\Models\CalendarSubscription;
use App\Models\SubscriptionEvent;
use App\Services\Links\LinkRefused;
use App\Services\Links\OutboundUrlGuard;
use Illuminate\Support\Carbon;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;
use RuntimeException;

/**
 * Adding, renaming, hiding and forgetting a subscribed calendar.
 *
 * ⚠️ EVERY METHOD TAKES AN ADMIN ID AND EVERY LOOKUP MATCHES THE OWNER — the
 * shape {@see \App\Services\TaskCalendarFeedService} established. There is
 * no method here that finds a subscription by its id alone, so a row belonging
 * to somebody else and a row that never existed are the same refusal.
 *
 * @package App\Services\Subscriptions
 */
final class SubscriptionService
{
    /**
     * @param OutboundUrlGuard $guard
     */
    public function __construct(private readonly OutboundUrlGuard $guard = new OutboundUrlGuard())
    {
    }

    /**
     * This admin's subscriptions, oldest first.
     *
     * @param int $adminId
     * @return Collection<int, CalendarSubscription>
     */
    public function forAdmin(int $adminId): Collection
    {
        if ($adminId <= 0) {
            return new Collection();
        }

        return CalendarSubscription::query()
            ->where('user_id', $adminId)
            ->orderBy('id')
            ->get();
    }

    /**
     * Subscribe to a calendar.
     *
     * ⚠️ THE ADDRESS IS CHECKED BEFORE IT IS STORED, not merely before it is
     * fetched. A row holding an address pointing at 127.0.0.1 is a row the
     * scheduler will try every fifteen minutes, and the reader who pasted it is
     * long gone — so the shape rules run here, where somebody is watching and
     * can be told which rule they broke.
     *
     * ⚠️ ALL FIVE RULES, DNS INCLUDED — `allow()`, not `inspect()`. The
     * guard's own docblock is explicit that `inspect()` is not a weaker
     * `allow()`: it skips the address rule, which is the one that stops the
     * Docker network and the Tailscale range being reachable. Using it here
     * stored `http://127.0.0.1/x` happily — the FETCH still refused it, so
     * there was no SSRF, but the reader was told nothing and the scheduler
     * inherited a row it would retry every fifteen minutes for ever.
     *
     * ⚠️ AND THE FETCHER CHECKS AGAIN ANYWAY. This is the check that gives a
     * person standing at the form an answer; the one in
     * {@see IcsFeedFetcher} is the security boundary, because what a name
     * resolves to today is not what it resolved to when it was pasted.
     *
     * @param int $adminId
     * @param string $rawUrl
     * @param string $name
     * @param string|null $colour
     * @return CalendarSubscription
     * @throws LinkRefused When the address is one this instance will not fetch.
     * @throws RuntimeException When there is no room, or it is already here.
     */
    public function create(
        int $adminId,
        string $rawUrl,
        string $name,
        ?string $colour = null
    ): CalendarSubscription {
        if ($adminId <= 0) {
            throw new RuntimeException('No admin to subscribe for');
        }

        $existing = $this->forAdmin($adminId);

        if ($existing->count() >= CalendarSubscription::MAX_PER_ADMIN) {
            throw new RuntimeException('at_limit');
        }

        // `webcal://` is what Apple and Google hand out, and no server speaks
        // it — see IcsFeedFetcher::normalise().
        $url = IcsFeedFetcher::normalise($rawUrl);

        // Throws LinkRefused, whose reason the controller turns into words.
        $target = $this->guard->allow($url);

        // ⚠️ DE-DUPLICATED ON THE DECRYPTED VALUE, because the column is
        // encrypted and two encryptions of one string do not match in SQL. A
        // handful of rows per admin, so this is a loop over almost nothing.
        foreach ($existing as $row) {
            if ((string) $row->url === $target->url) {
                throw new RuntimeException('duplicate');
            }
        }

        $subscription = new CalendarSubscription();
        $subscription->forceFill([
            'user_id' => $adminId,
            'name' => self::cleanName($name, $target->host),
            // Assigned by name, never mass-assigned: the column is a credential.
            'url' => $target->url,
            'color' => self::colour($colour, $existing->count()),
            'is_shown' => true,
        ])->save();

        return $subscription;
    }

    /**
     * Rename one, recolour it, or take it off the grid.
     *
     * @param int $id
     * @param int $adminId
     * @param string $name
     * @param string|null $colour
     * @param bool $isShown
     * @return bool Whether there was one to change.
     */
    public function update(int $id, int $adminId, string $name, ?string $colour, bool $isShown): bool
    {
        $subscription = $this->find($id, $adminId);

        if ($subscription === null) {
            return false;
        }

        $wasShown = (bool) $subscription->is_shown;

        $columns = [
            'name' => self::cleanName($name, $subscription->maskedUrl()),
            // ⚠️ THE STORED COLOUR IS THE FALLBACK, NOT THE FIRST SWATCH. This
            // used to pass 0 as the sequence, so a payload with no `color` —
            // which is what a row whose colour is not in the palette posts,
            // because no radio is checked — silently repainted the subscription
            // blue on a plain rename.
            'color' => self::colour($colour, 0, (string) ($subscription->color ?? '')),
            'is_shown' => $isShown,
        ];

        // ⚠️ COMING BACK INTO VIEW MEANS "FETCH ME AGAIN" — the controller
        // fetches. The validators go: they describe a document whose events we
        // no longer hold, so quoting them back would earn a 304 and cache
        // nothing. `last_synced_at` STAYS: it is half of the attempt stamp
        // {@see mayRefresh()} reads, and clearing it here let a hide/show loop
        // fetch a stranger's server once per toggle.
        if ($isShown && !$wasShown) {
            $columns += [
                'etag' => null,
                'last_modified' => null,
            ];
        }

        $subscription->forceFill($columns)->save();

        // ⚠️ HIDING DROPS THE CACHE AT ONCE, not at the next sync. Un-ticking
        // is a request to stop seeing something, and a quarter of an hour of it
        // still being there reads as the control not working.
        if (!$isShown) {
            SubscriptionEvent::query()->where('subscription_id', $subscription->id)->delete();
        }

        return true;
    }

    /**
     * Forget one, and its cached events with it.
     *
     * ⚠️ THE EVENTS GO IN THE SAME TRANSACTION. There is no hard foreign key on
     * these tables — see the migration — so this IS the cascade, and a delete
     * that left them behind would leave somebody's meetings in the database
     * after they asked for them to be gone.
     *
     * @param int $id
     * @param int $adminId
     * @return bool
     */
    public function delete(int $id, int $adminId): bool
    {
        $subscription = $this->find($id, $adminId);

        if ($subscription === null) {
            return false;
        }

        DB::transaction(function () use ($subscription): void {
            SubscriptionEvent::query()->where('subscription_id', $subscription->id)->delete();
            $subscription->delete();
        });

        return true;
    }

    /**
     * One of this admin's own subscriptions.
     *
     * ⚠️ THE ID AND THE OWNER IN ONE QUERY. Fetching by id and checking the
     * owner afterwards is the same thing until somebody forgets the second
     * half, which is why it is not offered separately.
     *
     * @param int $id
     * @param int $adminId
     * @return CalendarSubscription|null
     */
    public function find(int $id, int $adminId): ?CalendarSubscription
    {
        if ($id <= 0 || $adminId <= 0) {
            return null;
        }

        /** @var CalendarSubscription|null $row */
        $row = CalendarSubscription::query()
            ->where('id', $id)
            ->where('user_id', $adminId)
            ->first();

        return $row;
    }

    /**
     * Whether this subscription may be fetched by hand again yet.
     *
     * ⚠️ THE THROTTLE IS FOR THE READER'S BUTTON, not the scheduler. A Refresh
     * that can be held down is a Refresh that can be pointed at somebody else's
     * server as often as a finger can manage.
     *
     * ⚠️ FROM THE LAST ATTEMPT, NOT THE LAST SUCCESS. A failed fetch writes
     * `last_error_at` and never `last_synced_at`, so reading only the latter
     * let an address that always fails be fetched on every press.
     *
     * @param CalendarSubscription $subscription
     * @param int $seconds
     * @return bool
     */
    public function mayRefresh(CalendarSubscription $subscription, int $seconds = 60): bool
    {
        $since = Carbon::now()->subSeconds($seconds);

        foreach ([$subscription->last_synced_at, $subscription->last_error_at] as $at) {
            if ($at instanceof Carbon && !$at->lessThan($since)) {
                return false;
            }
        }

        return true;
    }

    /**
     * A name worth showing, falling back to where it came from.
     *
     * @param string $name
     * @param string $fallback
     * @return string
     */
    private static function cleanName(string $name, string $fallback): string
    {
        $name = trim(preg_replace('/\s+/', ' ', $name) ?? $name);

        if ($name === '') {
            $name = $fallback;
        }

        return mb_substr($name === '' ? 'Calendar' : $name, 0, CalendarSubscription::NAME_MAX);
    }

    /**
     * A colour from the closed list.
     *
     * ⚠️ ANYTHING ELSE IS NOT AN ERROR, IT IS THE NEXT COLOUR ALONG. The value
     * ends up in a `style` attribute, so the set is closed; and a reader who
     * has not chosen should still get subscriptions that differ from each other
     * rather than six identical grey rows.
     *
     * @param string|null $wanted
     * @param int $seq How many this reader already has.
     * @param string $current What the row wears now, if anything. Kept in
     *        preference to the palette, so an update that names no colour
     *        changes no colour.
     * @return string
     */
    private static function colour(?string $wanted, int $seq, string $current = ''): string
    {
        if (is_string($wanted) && in_array($wanted, CalendarSubscription::COLOURS, true)) {
            return $wanted;
        }

        if (in_array($current, CalendarSubscription::COLOURS, true)) {
            return $current;
        }

        $palette = CalendarSubscription::COLOURS;

        return $palette[$seq % count($palette)];
    }
}
