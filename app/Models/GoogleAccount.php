<?php

namespace App\Models;

use App\Casts\EncryptedCredential;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\HasMany;

/**
 * One reader's attached Google account.
 *
 * The row {@see \App\Services\Google\GoogleCalendarConnection} writes and
 * {@see \App\Services\Google\GoogleCalendarSync} reads. A reader may hold up
 * to {@see self::MAX_PER_USER} of these — a work inbox and a personal one are
 * two different answers to "which calendar is mine", not one reader picking
 * wrong.
 *
 * ⚠️ NOTHING SHOULD `GoogleAccount::find()` AND THEN SAVE IT — the same
 * rule {@see CalendarFeed} carries. Ownership is the service's job, and
 * every mutation goes through one lookup that matches the owner.
 *
 * ⚠️ `refresh_token` IS A CREDENTIAL AND MUST NEVER LEAVE THIS OBJECT. It is
 * `$hidden`, it is not in `$fillable`, and no presenter, view or JSON payload
 * in the product carries it. What the settings screen shows about an account is
 * its email, when it last synced and whether it is broken.
 *
 * @property int $id
 * @property int $user_id
 * @property string $account_email
 * @property string|null $refresh_token Decrypted on read; null means reconnect
 * @property string $scope
 * @property \Illuminate\Support\Carbon|null $sync_window_from
 * @property \Illuminate\Support\Carbon|null $sync_window_to
 * @property \Illuminate\Support\Carbon|null $last_synced_at
 * @property string|null $last_error
 * @property \Illuminate\Support\Carbon|null $last_error_at
 * @property \Illuminate\Support\Carbon|null $created_at
 * @property \Illuminate\Support\Carbon|null $updated_at
 * @property-read \Illuminate\Database\Eloquent\Collection<int, GoogleCalendar> $calendars
 *
 * Eloquent's magic static API, which plain PHPStan cannot resolve.
 * @method static GoogleAccount create(array $attributes)
 * @method static \Illuminate\Database\Eloquent\Builder where(mixed ...$args)
 * @method static \Illuminate\Database\Eloquent\Builder query()
 *
 * @package App\Models
 */
class GoogleAccount extends Model
{
    /**
     * The scope this product asks for, and the only one it can use.
     *
     * ⚠️ READ-ONLY, AND THAT IS ENFORCED BY GOOGLE, not by our restraint. A
     * token minted for this scope cannot write an event however wrong a later
     * change to this product might be.
     */
    public const SCOPE = 'https://www.googleapis.com/auth/calendar.readonly';

    /**
     * How many Google accounts one reader may attach.
     *
     * ⚠️ SYNC COST IS PER ACCOUNT PER CALENDAR, and every account attached on
     * this instance shares the same Google API quota with every other reader
     * who has connected one. Five is generous for the handful of inboxes any
     * one person actually keeps, and still a hard stop before a reader who
     * never disconnects an old email starts spending the instance's quota on
     * calendars nobody is reading any more.
     */
    public const MAX_PER_USER = 5;

    /** @var string */
    protected $table = 'google_accounts';

    /** @var array<int, string> */
    protected $fillable = [
        'user_id',
        'account_email',
        'scope',
        'sync_window_from',
        'sync_window_to',
        'last_synced_at',
        'last_error',
        'last_error_at',
    ];

    /**
     * ⚠️ `refresh_token` IS DELIBERATELY NOT FILLABLE. It is assigned by name,
     * in one place, so a mass-assign from a request payload can never reach it.
     *
     * @var array<int, string>
     */
    protected $hidden = ['refresh_token'];

    /** @var array<string, string> */
    protected $casts = [
        // ⚠️ EncryptedCredential, NOT Laravel's `encrypted`. The built-in cast
        // throws the moment it meets a value it cannot open; this one reports
        // null, which is what lets a rotated APP_KEY read as "reconnect
        // required" rather than as a 500 on the settings page.
        'refresh_token' => EncryptedCredential::class,
        'sync_window_from' => 'date',
        'sync_window_to' => 'date',
        'last_synced_at' => 'datetime',
        'last_error_at' => 'datetime',
    ];

    /**
     * The calendars inside this account.
     *
     * @return HasMany
     */
    public function calendars(): HasMany
    {
        return $this->hasMany(GoogleCalendar::class, 'account_id');
    }

    /**
     * Whether this account can still be synced.
     *
     * ⚠️ NOT THE SAME QUESTION AS "IS IT CONNECTED". A row with no readable
     * refresh token is still an account the reader attached and still worth
     * showing them by name — it just cannot be used until they reconnect.
     *
     * @return bool
     */
    public function isUsable(): bool
    {
        return is_string($this->refresh_token) && $this->refresh_token !== '';
    }
}
