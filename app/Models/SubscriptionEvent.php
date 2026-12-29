<?php

namespace App\Models;

use App\Models\Concerns\ScopesExternalEventWindow;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/**
 * One event from a subscribed calendar, as this product cached it.
 *
 * ⚠️ A CACHE, AND NOTHING ELSE READS IT. The sync rebuilds a subscription's
 * whole window on every run; dropping this table costs one fetch. It carries no
 * access decision of its own — every row belongs to a subscription, and a
 * subscription belongs to one admin.
 *
 * ⚠️ EVERY DATE AND TIME IS ALREADY IN THE APPLICATION'S TIMEZONE, exactly as
 * {@see GoogleEvent} is: the grid buckets by a local `Y-m-d` and the agenda
 * places a block against a local clock.
 *
 * @property int $id
 * @property int $subscription_id
 * @property int $user_id
 * @property string $uid
 * @property string $title
 * @property \Illuminate\Support\Carbon $start_date
 * @property \Illuminate\Support\Carbon $end_date
 * @property string|null $start_time
 * @property string|null $end_time
 * @property bool $all_day
 * @property int|null $duration_minutes
 * @property \Illuminate\Support\Carbon|null $created_at
 * @property \Illuminate\Support\Carbon|null $updated_at
 * @property-read CalendarSubscription|null $subscription
 *
 * Eloquent's magic static API, which plain PHPStan cannot resolve.
 * @method static SubscriptionEvent create(array $attributes)
 * @method static \Illuminate\Database\Eloquent\Builder where(mixed ...$args)
 * @method static \Illuminate\Database\Eloquent\Builder query()
 *
 * @package App\Models
 */
class SubscriptionEvent extends Model
{
    use ScopesExternalEventWindow;

    /** @var string */
    protected $table = 'subscription_events';

    /** @var array<int, string> */
    protected $fillable = [
        'subscription_id',
        'user_id',
        'uid',
        'title',
        'start_date',
        'end_date',
        'start_time',
        'end_time',
        'all_day',
        'duration_minutes',
    ];

    /** @var array<string, string> */
    protected $casts = [
        'start_date' => 'date',
        'end_date' => 'date',
        'all_day' => 'boolean',
    ];

    /**
     * @return BelongsTo
     */
    public function subscription(): BelongsTo
    {
        return $this->belongsTo(CalendarSubscription::class, 'subscription_id');
    }

    /**
     * The events one admin should see in a window.
     *
     * ⚠️ THE OVERLAP TEST IS BOTH ENDS, not `start_date BETWEEN`. A three-day
     * conference that began before the window still crosses it.
     *
     * ⚠️ AND THE BOUNDS ARE THE SHARED ONES. Both this table and
     * `task_google_events` need the same whole-day comparison, for a reason
     * that is easy to get wrong and was got wrong once —
     * {@see \App\Models\Concerns\ScopesExternalEventWindow} carries it and
     * the reasoning, so there is one copy rather than two to keep in step.
     *
     * ⚠️ SHOWN SUBSCRIPTIONS ONLY, as a join rather than a flag on the event:
     * un-ticking one has to take its events off the grid at once, without a
     * fetch in between.
     *
     * @param Builder $query
     * @param int $adminId
     * @param string $from `Y-m-d`, inclusive.
     * @param string $to `Y-m-d`, inclusive.
     * @return Builder
     */
    public function scopeInWindowFor(Builder $query, int $adminId, string $from, string $to): Builder
    {
        return $query
            ->where('user_id', $adminId)
            ->whereIn('subscription_id', function ($sub) use ($adminId): void {
                $sub->select('id')
                    ->from('calendar_subscriptions')
                    ->where('user_id', $adminId)
                    ->where('is_shown', true);
            })
            ->overlappingDays($from, $to);
    }
}
