<?php

namespace App\Models;

use App\Models\Concerns\ScopesExternalEventWindow;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/**
 * One event from an attached Google calendar, as this product cached it.
 *
 * ⚠️ THIS TABLE IS A CACHE. {@see \App\Services\Google\GoogleCalendarSync}
 * rebuilds it from Google on every run; nothing else writes to it and nothing
 * outside the calendar reads it. It carries no access decision of its own —
 * every row belongs to the account that fetched it, and the account belongs to
 * one admin.
 *
 * ⚠️ EVERY DATE AND TIME HERE IS ALREADY IN THE APPLICATION'S TIMEZONE. See the
 * migration: the grid buckets by a local `Y-m-d` and the agenda places a block
 * against a local clock, exactly as `tasks.due_date` / `due_time` do.
 *
 * @property int $id
 * @property int $account_id
 * @property int $calendar_id
 * @property string $google_event_id
 * @property string $title
 * @property \Illuminate\Support\Carbon $start_date
 * @property \Illuminate\Support\Carbon $end_date
 * @property string|null $start_time
 * @property string|null $end_time
 * @property bool $all_day
 * @property int|null $duration_minutes
 * @property string|null $html_link
 * @property string|null $description
 * @property string|null $location
 * @property string|null $organizer
 * @property string|null $conference_url
 * @property array<int, array<string, mixed>>|null $attendees
 * @property array<int, array<string, mixed>>|null $attachments
 * @property \Illuminate\Support\Carbon|null $google_updated_at
 * @property \Illuminate\Support\Carbon|null $created_at
 * @property \Illuminate\Support\Carbon|null $updated_at
 * @property-read GoogleCalendar|null $calendar
 *
 * Eloquent's magic static API, which plain PHPStan cannot resolve.
 * @method static GoogleEvent create(array $attributes)
 * @method static \Illuminate\Database\Eloquent\Builder where(mixed ...$args)
 * @method static \Illuminate\Database\Eloquent\Builder query()
 *
 * @package App\Models
 */
class GoogleEvent extends Model
{
    use ScopesExternalEventWindow;

    /** @var string */
    protected $table = 'google_events';

    /** @var array<int, string> */
    protected $fillable = [
        'account_id',
        'calendar_id',
        'google_event_id',
        'title',
        'start_date',
        'end_date',
        'start_time',
        'end_time',
        'all_day',
        'duration_minutes',
        'html_link',
        'description',
        'location',
        'organizer',
        'conference_url',
        'attendees',
        'attachments',
        'google_updated_at',
    ];

    /** @var array<string, string> */
    protected $casts = [
        'start_date' => 'date',
        'end_date' => 'date',
        'all_day' => 'boolean',
        // ⚠️ CAST, SO THE PANEL IS HANDED A LIST AND NOT A STRING. The sync
        // writes these through the query builder rather than through Eloquent
        // — see GoogleCalendarSync::syncCalendar(), which inserts arrays in
        // chunks — so the ENCODE is the normaliser's job and only the DECODE
        // is here. A cast on a column one side of the pair does not use is not
        // a contradiction: it is the reader's side of it.
        'attendees' => 'array',
        'attachments' => 'array',
        'google_updated_at' => 'datetime',
    ];

    /**
     * @return BelongsTo
     */
    public function calendar(): BelongsTo
    {
        return $this->belongsTo(GoogleCalendar::class, 'calendar_id');
    }

    /**
     * The events one admin should see in a window, newest calendar colour and
     * all.
     *
     * ⚠️ THE OVERLAP TEST IS BOTH ENDS, not `start_date BETWEEN`. A three-day
     * conference that began before the window still crosses it, and a grid that
     * only asked about start dates would draw an empty Tuesday in the middle of
     * one.
     *
     * ⚠️ SHOWN CALENDARS ONLY, and it is a join rather than a stored flag on
     * the event: un-ticking a calendar has to take its events off the grid at
     * once, without a sync in between.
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
            ->whereIn('account_id', function ($sub) use ($adminId): void {
                $sub->select('id')
                    ->from('google_accounts')
                    ->where('user_id', $adminId);
            })
            ->whereIn('calendar_id', function ($sub): void {
                $sub->select('id')
                    ->from('google_calendars')
                    ->where('is_shown', true);
            })
            ->overlappingDays($from, $to);
    }
}
