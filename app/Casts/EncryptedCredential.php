<?php

namespace App\Casts;

use Illuminate\Contracts\Database\Eloquent\CastsAttributes;
use Illuminate\Contracts\Encryption\DecryptException;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Encryption\MissingAppKeyException;
use Illuminate\Support\Facades\Crypt;
use Illuminate\Support\Facades\Log;
use Throwable;

/**
 * Encrypts a credential column at rest, tolerating rows written before the
 * column was encrypted.
 *
 * Laravel's built-in `encrypted` cast throws {@see DecryptException} the
 * moment it meets a value it cannot open. That is the wrong failure mode for
 * a column being converted in place on live data: application code is
 * deployed before migrations run, so between the two there is a window in
 * which every read of the row — a poller, a list screen, an edit form —
 * would 500 on plaintext that is still perfectly usable. This cast passes
 * such a value straight through, which lets the encrypting sweep land after
 * the deploy instead of in lockstep with it.
 *
 * A value that *is* a Laravel payload but still fails to decrypt is a
 * different animal: the APP_KEY no longer matches the one that wrote it.
 * There is no plaintext to recover, so the cast reports null — the row reads
 * as "no credential configured" and the caller declines to use it — rather
 * than handing a ciphertext blob to a remote server as if it were a password.
 * See dev-docs/modules/ticketing.md for the APP_KEY rotation consequences.
 *
 * Writes are unconditional: whatever is assigned is encrypted. Nothing in the
 * codebase assigns an already-encrypted value (the one path that used to,
 * the blank-submit-keeps-the-stored-password branch of
 * {@see \App\Http\Controllers\Ticketing\TicketingMailboxController}, now
 * leaves the column out of the update entirely), so `set()` deliberately does
 * not try to recognise ciphertext — a guess there would be a silent way to
 * store a real password in the clear.
 */
class EncryptedCredential implements CastsAttributes
{
    /**
     * Decrypt on read, passing through values written before the sweep.
     *
     * @param  array<string, mixed>  $attributes
     */
    public function get(Model $model, string $key, mixed $value, array $attributes): ?string
    {
        if ($value === null) {
            return null;
        }

        $value = (string) $value;
        if ($value === '') {
            return '';
        }

        // Shape before key. Deciding "this was never encrypted" needs no
        // encryption key at all, and asking for one would turn a readable
        // legacy row into a fatal on an instance that has none configured —
        // exactly the rows this passthrough exists to keep working.
        if (!self::isEncryptedPayload($value)) {
            return $value;
        }

        try {
            return Crypt::decryptString($value);
        } catch (DecryptException | MissingAppKeyException) {
            // Written under a key this instance does not have (or has none at
            // all). No plaintext to recover, so report the credential absent
            // rather than pass ciphertext off as a password.
            self::warnUndecryptable($model, $key);
            return null;
        }
    }

    /**
     * Encrypt on write. Null and empty stay verbatim: there is no secret to
     * protect, and keeping them recognisable keeps `empty()` checks and
     * `WHERE col = ''` filters meaning exactly what they meant before.
     *
     * @param  array<string, mixed>  $attributes
     * @return array<string, mixed>
     */
    public function set(Model $model, string $key, mixed $value, array $attributes): array
    {
        if ($value === null) {
            return [$key => null];
        }

        $value = (string) $value;
        if ($value === '') {
            return [$key => ''];
        }

        return [$key => Crypt::encryptString($value)];
    }

    /**
     * Whether a stored value has the shape of a Laravel ciphertext, without
     * needing the key that wrote it.
     *
     * Mirrors the structural half of `Encrypter::validPayload()`: base64 of a
     * JSON object carrying string `iv`, `value` and `mac`. The cipher-specific
     * IV-length check is deliberately left out — the question here is "was
     * this written by Crypt at all", not "can this key open it".
     *
     * Used by the encrypting sweep to tell a password that needs encrypting
     * from one that is already encrypted under a key this instance no longer
     * has.
     */
    public static function isEncryptedPayload(mixed $value): bool
    {
        if (!is_string($value) || $value === '') {
            return false;
        }

        $decoded = base64_decode($value, true);
        if ($decoded === false) {
            return false;
        }

        $payload = json_decode($decoded, true);
        if (!is_array($payload)) {
            return false;
        }

        foreach (['iv', 'value', 'mac'] as $item) {
            if (!isset($payload[$item]) || !is_string($payload[$item])) {
                return false;
            }
        }

        return true;
    }

    /**
     * Attributes already reported unreadable this process, so a poll loop
     * cannot turn one broken mailbox into a log flood.
     *
     * @var array<string, true>
     */
    private static array $warned = [];

    /**
     * Say once, loudly, that a credential is unreadable — this is the only
     * signal an operator gets that an APP_KEY change orphaned it, since the
     * caller just sees an unconfigured row.
     *
     * Eloquent only caches cast values that are objects, so a string cast is
     * re-computed on every attribute read; without the guard below, a single
     * orphaned mailbox would log on each of them.
     */
    private static function warnUndecryptable(Model $model, string $key): void
    {
        // spl_object_id for an unsaved model: getKey() is null there, so
        // every unsaved instance would otherwise share one entry and only the
        // first would ever be reported.
        $identity = $model->getKey() ?? ('obj' . spl_object_id($model));
        $once = $model->getTable() . '#' . ((string) $identity) . '.' . $key;
        if (isset(self::$warned[$once])) {
            return;
        }
        self::$warned[$once] = true;

        try {
            Log::warning('Encrypted credential could not be decrypted; APP_KEY may have changed since it was written. The value is unrecoverable and must be re-entered.', [
                'table' => $model->getTable(),
                'id' => $model->getKey(),
                'attribute' => $key,
            ]);
        } catch (Throwable) {
            // Pure unit tests instantiate models against a bare container
            // with no log binding. A missing logger must not turn reading an
            // attribute into a fatal.
        }
    }
}
