<?php

/**
 * What second factors one person has set up.
 *
 * ⚠️ ONE ROW PER PERSON, KEYED BY THE PERSON. `user_id` is the primary key,
 * so there is no autoincrementing id and Eloquent has to be told both facts —
 * without `$incrementing = false` it would try to read a column that does not
 * exist after every insert.
 *
 * ⚠️ AND IT IS DELIBERATELY NOT A RELATION LOADED WITH THE USER. `Auth::user()`
 * is a `SELECT *`; the TOTP secret is a bearer credential, and a model that
 * carries it everywhere puts it in every `dd()`, exception report and log line
 * that dumps the user. The two services that need it read it themselves.
 *
 * @package App\Models
 */

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

class TwoFactorSetting extends Model
{
    protected $table = 'two_factor_settings';

    protected $primaryKey = 'user_id';

    public $incrementing = false;

    protected $keyType = 'int';

    protected $fillable = [
        'user_id',
        'totp_secret',
        'totp_confirmed_at',
        'totp_last_slice',
        'email_enabled',
        'recovery_codes',
        'recovery_codes_generated_at',
    ];

    /**
     * ⚠️ `encrypted` ON THE SECRET, so what is in the column is ciphertext
     * under APP_KEY. Anybody holding the plaintext can generate this person's
     * codes for ever, so a database dump must not be a list of them.
     *
     * ⚠️ AND IT IS HIDDEN AS WELL. `$hidden` does nothing for `dd()`, but it
     * does keep the secret out of anything that serialises the model to JSON,
     * which is how a value like this reaches a log.
     */
    protected $casts = [
        'totp_secret' => 'encrypted',
        'totp_confirmed_at' => 'datetime',
        'totp_last_slice' => 'integer',
        'email_enabled' => 'boolean',
        'recovery_codes' => 'array',
        'recovery_codes_generated_at' => 'datetime',
    ];

    protected $hidden = [
        'totp_secret',
        'recovery_codes',
    ];

    /**
     * Is the authenticator app finished and usable?
     *
     * ⚠️ CONFIRMED, NOT MERELY PRESENT. A secret is written when the QR code
     * is drawn; this is what says somebody typed a code it generated. Treating
     * the secret's presence as "on" would lock out anybody who opened the
     * screen, scanned nothing and closed it.
     *
     * @return bool
     */
    public function totpReady(): bool
    {
        return $this->totp_confirmed_at !== null && (string) $this->totp_secret !== '';
    }

    /**
     * @return bool
     */
    public function anyEnabled(): bool
    {
        return $this->totpReady() || $this->email_enabled;
    }
}
