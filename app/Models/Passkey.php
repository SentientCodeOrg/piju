<?php

/**
 * One key, on one device, belonging to one person.
 *
 * ⚠️ `source` IS THE WHOLE CREDENTIAL, serialised by the WebAuthn library's own
 * serializer — the COSE public key, the transports, the AAGUID, the backup
 * flags and the signature counter together. It is rewritten after every
 * successful assertion because the counter moves, and splitting it into columns
 * of our own would mean keeping two copies of one record in step by hand.
 *
 * ⚠️ `credential_id` IS UNIQUE ACROSS EVERY USER, not per user. Discoverable
 * sign-in — where somebody presses "Use a passkey" and types no address —
 * looks a credential up by that alone, before there is any user to scope the
 * query to.
 *
 * @package App\Models
 */

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class Passkey extends Model
{
    protected $table = 'passkeys';

    protected $fillable = [
        'user_id',
        'credential_id',
        'source',
        'name',
        'aaguid',
        'last_used_at',
    ];

    protected $casts = [
        'source' => 'array',
        'last_used_at' => 'datetime',
        'created_at' => 'datetime',
        'updated_at' => 'datetime',
    ];

    /**
     * @return BelongsTo<User, Passkey>
     */
    public function user(): BelongsTo
    {
        return $this->belongsTo(User::class);
    }
}
