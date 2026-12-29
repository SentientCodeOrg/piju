<?php

/**
 * One browser one person has signed in from.
 *
 * ⚠️ `token_hash` IS NOT THE COOKIE. What the browser holds is 32 random bytes;
 * what is here is a sha256 of them, so a database dump is not a set of cookies
 * that skip a second factor. Nothing on this model can turn one back into the
 * other, which is the point.
 *
 * ⚠️ TRUST IS A TIME, NOT A FLAG, AND IT IS NOT ROLLED FORWARD. `trusted_until`
 * is set when somebody ticks the box and never extended by using the device —
 * otherwise a browser that is opened every day is trusted for ever.
 *
 * @property int $id
 * @property int $user_id
 * @property string $token_hash
 * @property string|null $browser
 * @property string|null $platform
 * @property string|null $user_agent
 * @property string|null $ip_address
 * @property \Illuminate\Support\Carbon|null $trusted_until
 * @property \Illuminate\Support\Carbon $last_seen_at
 *
 * @package App\Models
 */

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class KnownDevice extends Model
{
    protected $table = 'known_devices';

    protected $fillable = [
        'user_id',
        'token_hash',
        'browser',
        'platform',
        'user_agent',
        'ip_address',
        'trusted_until',
        'last_seen_at',
    ];

    protected $casts = [
        'user_id' => 'integer',
        'trusted_until' => 'datetime',
        'last_seen_at' => 'datetime',
        'created_at' => 'datetime',
        'updated_at' => 'datetime',
    ];

    /**
     * ⚠️ HIDDEN, so nothing that serialises this model to JSON — an API answer,
     * a log line, an exception report — carries the value the whole table is
     * built to keep secret.
     */
    protected $hidden = [
        'token_hash',
    ];

    /**
     * Does this device currently skip the second factor?
     *
     * @return bool
     */
    public function isTrusted(): bool
    {
        return $this->trusted_until !== null && $this->trusted_until->isFuture();
    }

    /**
     * @return BelongsTo<User, KnownDevice>
     */
    public function user(): BelongsTo
    {
        return $this->belongsTo(User::class);
    }
}
