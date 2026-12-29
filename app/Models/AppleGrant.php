<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

/**
 * A Sign in with Apple refresh token, held for one purpose: revoking it when
 * the account is deleted (App Store guideline 5.1.1(v)). Nothing signs anybody
 * in with it.
 *
 * @property int $id
 * @property int $user_id
 * @property string $client_id The Apple client that issued the token — revocation must name the same one.
 * @property string $refresh_token
 */
class AppleGrant extends Model
{
    protected $table = 'apple_grants';
    protected $guarded = ['id'];
    protected $hidden = ['refresh_token'];

    protected $casts = [
        'refresh_token' => 'encrypted',
    ];
}
