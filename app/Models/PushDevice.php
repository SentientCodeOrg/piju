<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

/**
 * One physical device a person's push notifications should reach.
 *
 * The row {@see \App\Services\Api\PushDevices} writes. Registration is not
 * sending — nothing here talks to APNs or FCM; this table only answers
 * "which devices, for whom, on which channel".
 *
 * ⚠️ NOTHING SHOULD `PushDevice::find()` AND THEN SAVE IT. Ownership is the
 * service's job, in the shape {@see CalendarFeed} and {@see GoogleAccount}
 * establish: every mutation goes through one lookup that matches the owner.
 *
 * @property int $id
 * @property int $user_id
 * @property int $token_id The `personal_access_tokens.id` this device
 *           registered under. NOT NULL, and a cascading foreign key: a
 *           registration no credential stands behind cannot be revoked.
 * @property string $platform One of {@see \App\Services\Api\PushDevices::PLATFORMS}
 * @property string $device_token The APNs/FCM registration token
 * @property string|null $apns_env Which APNs gateway this token is valid on —
 *           `'sandbox'` or `'production'`, or `null` to fall back to
 *           `config('push.apns.sandbox')`. Meaningless for an `fcm` row.
 * @property \Illuminate\Support\Carbon|null $last_seen_at
 * @property \Illuminate\Support\Carbon|null $created_at
 * @property \Illuminate\Support\Carbon|null $updated_at
 *
 * Eloquent's magic static API, which plain PHPStan cannot resolve.
 * @method static PushDevice create(array $attributes)
 * @method static \Illuminate\Database\Eloquent\Builder where(mixed ...$args)
 * @method static \Illuminate\Database\Eloquent\Builder query()
 *
 * @package App\Models
 */
class PushDevice extends Model
{
    /** @var string */
    protected $table = 'push_devices';

    /** @var array<int, string> */
    protected $fillable = [
        'user_id',
        'token_id',
        'platform',
        'device_token',
        'apns_env',
        'last_seen_at',
        'local_reminders',
        'local_reminders_at',
    ];

    /** @var array<string, string> */
    protected $casts = [
        'user_id' => 'integer',
        'token_id' => 'integer',
        'last_seen_at' => 'datetime',
        'local_reminders' => 'array',
        'local_reminders_at' => 'datetime',
        'created_at' => 'datetime',
        'updated_at' => 'datetime',
    ];
}
