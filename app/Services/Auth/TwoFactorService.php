<?php

/**
 * Second factors that are codes: an authenticator app, an emailed code, and
 * the recovery codes that are the way back when neither is reachable.
 *
 * Passkeys are the third factor and are a different shape entirely — a
 * challenge-response ceremony with a browser API on the other end — so they
 * live in {@see \App\Services\Auth\PasskeyService}.
 *
 * ⚠️ EVERY VERIFY HERE IS SINGLE-USE, and that is the part worth reading. A
 * TOTP code is valid for thirty seconds and this application accepts a window
 * either side of the clock, so without `totp_last_slice` a code read over
 * somebody's shoulder — or captured by a page pretending to be this one —
 * works again for up to ninety seconds. Mailed codes are marked used inside
 * the same statement that finds them. A recovery code is deleted from the set
 * rather than flagged, so what is left is exactly what still works.
 *
 * @package App\Services\Auth
 */

namespace App\Services\Auth;

use App\Support\QrSvg;
use App\Models\TwoFactorSetting;
use App\Models\User;
use App\Notifications\TwoFactorCode as TwoFactorCodeNotification;
use Illuminate\Support\Facades\DB;
use PragmaRX\Google2FA\Google2FA;

class TwoFactorService
{
    /** How long an emailed code stays good for, in minutes. */
    public const CODE_LIFETIME = 10;

    /** How many recovery codes are issued at a time. */
    public const RECOVERY_CODES = 10;

    /**
     * ⚠️ ONE STEP EITHER SIDE, AND NO MORE. Each step is thirty seconds, so
     * this accepts a phone up to thirty seconds out in either direction — the
     * drift a device without network time actually shows. A wider window buys
     * nothing but a longer replay opportunity, and the replay is closed by
     * `totp_last_slice` regardless.
     */
    private const WINDOW = 1;

    private Google2FA $totp;

    public function __construct()
    {
        $this->totp = new Google2FA();
    }

    // ---------------------------------------------------------------- reading

    /**
     * This person's settings, creating the row if they have none.
     *
     * ⚠️ `firstOrNew`, NOT `firstOrCreate`. Merely LOOKING at somebody's
     * security page should not write a row; the row appears when they turn
     * something on.
     *
     * @param int $userId
     * @return TwoFactorSetting
     */
    public function settingsFor(int $userId): TwoFactorSetting
    {
        return TwoFactorSetting::firstOrNew(['user_id' => $userId]);
    }

    /**
     * Does signing in as this person need a second factor?
     *
     * ⚠️ PASSKEYS DO NOT MAKE IT TRUE. A passkey is a way of signing in rather
     * than a gate on the password path: somebody with a key and no authenticator
     * app has not asked for their password to stop being enough. Making a
     * registered key imply a challenge would turn "I added a passkey on my
     * laptop" into "I can no longer sign in on my phone".
     *
     * @param int $userId
     * @return bool
     */
    public function isRequiredFor(int $userId): bool
    {
        $settings = TwoFactorSetting::find($userId);

        return $settings !== null && $settings->anyEnabled();
    }

    /**
     * Which factors this person can answer a challenge with.
     *
     * @param int $userId
     * @return string[]
     */
    public function methodsFor(int $userId): array
    {
        $settings = TwoFactorSetting::find($userId);

        if ($settings === null) {
            return [];
        }

        $methods = [];

        if ($settings->totpReady()) {
            $methods[] = 'totp';
        }

        if ($settings->email_enabled) {
            $methods[] = 'email';
        }

        if (is_array($settings->recovery_codes) && $settings->recovery_codes !== []) {
            $methods[] = 'recovery';
        }

        return $methods;
    }

    // ------------------------------------------------------------------- TOTP

    /**
     * A fresh secret, not yet stored.
     *
     * @return string
     */
    public function newSecret(): string
    {
        return $this->totp->generateSecretKey();
    }

    /**
     * The `otpauth://` URI an authenticator app reads out of a QR code.
     *
     * ⚠️ THE LABEL IS THE PERSON'S ADDRESS AND THE ISSUER IS THE PRODUCT, which
     * is what makes the entry legible in an app holding thirty of them.
     *
     * @param User $user
     * @param string $secret
     * @return string
     */
    public function provisioningUri(User $user, string $secret): string
    {
        return $this->totp->getQRCodeUrl(
            (string) config('app.name'),
            (string) ($user->email ?: $user->username ?: ('user-' . $user->id)),
            $secret
        );
    }

    /** How wide the square is drawn on the security tab. */
    private const QR_PIXELS = 220;

    /**
     * The QR code, as an inline SVG.
     *
     * ⚠️ RENDERED HERE AND EMBEDDED, NOT FETCHED. The alternative every
     * tutorial reaches for is an `<img>` pointing at Google's chart API, which
     * sends the TOTP secret — a bearer credential, for ever — to a third party
     * in a URL, where it is also in that server's access log and in the
     * browser's history. There is no version of that which is acceptable.
     *
     * ⚠️ AN SVG RATHER THAN A PNG, so it needs neither imagick nor gd and
     * stays sharp at any size. It is embedded in the page rather than served
     * from a route because a route serving it would be a second place the
     * secret has to be authorised.
     *
     * @param User $user
     * @param string $secret
     * @return string
     */
    public function qrCodeSvg(User $user, string $secret): string
    {
        return QrSvg::of($this->provisioningUri($user, $secret), self::QR_PIXELS);
    }

    /**
     * Store a secret against somebody, unconfirmed.
     *
     * @param int $userId
     * @param string $secret
     * @return void
     */
    public function stageSecret(int $userId, string $secret): void
    {
        $settings = $this->settingsFor($userId);

        $settings->forceFill([
            'user_id' => $userId,
            'totp_secret' => $secret,
            'totp_confirmed_at' => null,
            'totp_last_slice' => null,
        ])->save();
    }

    /**
     * Check a code against a secret that is not stored yet.
     *
     * ⚠️ USED ONLY WHILE TURNING IT ON, where the secret is in the session and
     * there is nothing to replay against yet. Every other check goes through
     * {@see verifyTotp()}, which is single-use.
     *
     * @param string $secret
     * @param string $code
     * @return bool
     */
    public function checkAgainstSecret(string $secret, string $code): bool
    {
        return $this->totp->verifyKey($secret, $this->normalise($code), self::WINDOW) !== false;
    }

    /**
     * Turn the authenticator app on, having seen a code it generated.
     *
     * ⚠️ `verifyKeyNewer`, NOT `verifyKey`. With no `$oldTimestamp`,
     * `findValidOTP()` (vendor/pragmarx/google2fa/src/Google2FA.php:67-89)
     * answers the bool `true` on a match, not the slice it matched — so the
     * old code here stored `(int) true === 1` as `totp_last_slice`, and the
     * very first real sign-in read as a replay of slice 1 forever after.
     * Passing an `$oldTimestamp` (0, here — nothing has been accepted yet)
     * makes it answer the matched slice instead, which is what gets stored.
     * A starting timestamp of 0 does not narrow the search: `makeStartingTimestamp()`
     * (google2fa/src/Google2FA.php:239) takes `max($timestamp - $window, $oldTimestamp + 1)`,
     * and `$timestamp` is a real Unix time divided by 30, so `$timestamp - $window`
     * dwarfs `0 + 1` — the ordinary one-step window on either side still applies.
     *
     * @param int $userId
     * @param string $secret
     * @param string $code
     * @return bool  False when the code does not match, and nothing is stored.
     */
    public function confirmTotp(int $userId, string $secret, string $code): bool
    {
        $slice = $this->totp->verifyKeyNewer($secret, $this->normalise($code), 0, self::WINDOW);

        if ($slice === false) {
            return false;
        }

        $settings = $this->settingsFor($userId);

        $settings->forceFill([
            'user_id' => $userId,
            'totp_secret' => $secret,
            'totp_confirmed_at' => now(),
            // ⚠️ THE CONFIRMING CODE IS SPENT. Without this the code just typed
            // into the setup form would still open the next sign-in.
            'totp_last_slice' => (int) $slice,
        ])->save();

        return true;
    }

    /**
     * Check a code during sign-in, once.
     *
     * ⚠️ `verifyKeyNewer`, NOT `verifyKey` — same reason as {@see confirmTotp()}:
     * without an `$oldTimestamp`, a match answers `true`, not the slice it
     * matched, and `(int) true` is `1`. Here `$oldTimestamp` is the last slice
     * actually accepted, so `makeStartingTimestamp()` (google2fa/src/Google2FA.php:239)
     * starts the search at `$oldTimestamp + 1` — the library itself now refuses
     * to match a slice already spent, on top of the `<=` check below, which is
     * kept because it is the documented single-use intent and does not depend
     * on the library's internals.
     *
     * @param int $userId
     * @param string $code
     * @return bool
     */
    public function verifyTotp(int $userId, string $code): bool
    {
        $settings = TwoFactorSetting::find($userId);

        if ($settings === null || !$settings->totpReady()) {
            return false;
        }

        $slice = $this->totp->verifyKeyNewer(
            (string) $settings->totp_secret,
            $this->normalise($code),
            (int) ($settings->totp_last_slice ?? 0),
            self::WINDOW
        );

        if ($slice === false) {
            return false;
        }

        // ⚠️ NOT NEWER THAN THE LAST ONE ACCEPTED IS A REPLAY. `verifyKeyNewer`
        // answers the time slice it matched, and slices only ever increase —
        // so a code from a slice already spent is the same code again, or an
        // older one still inside the window.
        if ($settings->totp_last_slice !== null && (int) $slice <= (int) $settings->totp_last_slice) {
            return false;
        }

        $settings->forceFill(['totp_last_slice' => (int) $slice])->save();

        return true;
    }

    /**
     * @param int $userId
     * @return void
     */
    public function disableTotp(int $userId): void
    {
        $settings = TwoFactorSetting::find($userId);

        if ($settings === null) {
            return;
        }

        $settings->forceFill([
            'totp_secret' => null,
            'totp_confirmed_at' => null,
            'totp_last_slice' => null,
        ])->save();
    }

    // ------------------------------------------------------------ mailed code

    /**
     * @param int $userId
     * @param bool $enabled
     * @return void
     */
    public function setEmailEnabled(int $userId, bool $enabled): void
    {
        $settings = $this->settingsFor($userId);

        $settings->forceFill(['user_id' => $userId, 'email_enabled' => $enabled])->save();
    }

    /**
     * Mint a code, store its hash, and mail the code.
     *
     * ⚠️ THE CODE IS NEVER STORED. What goes in the row is a sha256 of it, so
     * a database dump is not a list of live codes — they are good for ten
     * minutes, which is long enough to matter.
     *
     * ⚠️ sha256 RATHER THAN bcrypt, AND THE REASON IS NOT SPEED. A password
     * hash is slow because people choose passwords out of a small space and an
     * attacker guesses them. This value came out of `random_int` at full
     * entropy for its length and is dead in ten minutes; the slow hash would
     * buy nothing and would be run on every attempt, which is the side an
     * attacker controls.
     *
     * @param User $user
     * @return string  The code, so a test can read it. Nothing else may.
     */
    public function sendEmailCode(User $user): string
    {
        $code = str_pad((string) random_int(0, 999999), 6, '0', STR_PAD_LEFT);

        DB::table('two_factor_codes')->insert([
            'user_id' => $user->id,
            'code_hash' => hash('sha256', $code),
            'expires_at' => now()->addMinutes(self::CODE_LIFETIME),
            'ip_address' => request()?->ip(),
            'user_agent' => substr((string) request()?->userAgent(), 0, 255) ?: null,
            'created_at' => now(),
        ]);

        $user->notify(new TwoFactorCodeNotification($code, self::CODE_LIFETIME));

        return $code;
    }

    /**
     * Check a mailed code, once.
     *
     * ⚠️ THE UPDATE IS THE CHECK. Marking the row used in the same statement
     * that finds it means two requests arriving together cannot both spend one
     * code: the second `UPDATE ... WHERE used_at IS NULL` affects no rows.
     * Reading, then deciding, then writing would let both through.
     *
     * @param int $userId
     * @param string $code
     * @return bool
     */
    public function verifyEmailCode(int $userId, string $code): bool
    {
        $spent = DB::table('two_factor_codes')
            ->where('user_id', $userId)
            ->where('code_hash', hash('sha256', $this->normalise($code)))
            ->whereNull('used_at')
            ->where('expires_at', '>', now())
            ->limit(1)
            ->update(['used_at' => now()]);

        return $spent === 1;
    }

    /**
     * Throw away every unused code for somebody.
     *
     * Called when a challenge is answered by any means, so that a code mailed
     * a minute ago cannot be used by whoever is reading that mailbox later.
     *
     * @param int $userId
     * @return void
     */
    public function forgetEmailCodes(int $userId): void
    {
        DB::table('two_factor_codes')
            ->where('user_id', $userId)
            ->whereNull('used_at')
            ->update(['used_at' => now()]);
    }

    // -------------------------------------------------------- recovery codes

    /**
     * Issue a fresh set, replacing any that exist.
     *
     * @param int $userId
     * @return string[]  The codes in the clear, shown once and never again.
     */
    public function regenerateRecoveryCodes(int $userId): array
    {
        $codes = [];

        for ($i = 0; $i < self::RECOVERY_CODES; $i++) {
            // ⚠️ 40 BITS PER CODE, from `random_bytes`. Eight lowercase
            // base32-ish characters, split by a dash so somebody can read one
            // off paper without losing their place.
            $raw = strtolower(bin2hex(random_bytes(5)));
            $codes[] = substr($raw, 0, 5) . '-' . substr($raw, 5, 5);
        }

        $settings = $this->settingsFor($userId);

        $settings->forceFill([
            'user_id' => $userId,
            'recovery_codes' => array_map(
                static fn (string $c): string => hash('sha256', $c),
                $codes
            ),
            'recovery_codes_generated_at' => now(),
        ])->save();

        return $codes;
    }

    /**
     * Spend a recovery code.
     *
     * ⚠️ REMOVED FROM THE SET, NOT FLAGGED. What is left in the column is
     * exactly what still works, which is also the number the screen shows —
     * so "3 remaining" cannot drift from what is true.
     *
     * @param int $userId
     * @param string $code
     * @return bool
     */
    public function verifyRecoveryCode(int $userId, string $code): bool
    {
        $settings = TwoFactorSetting::find($userId);

        if ($settings === null || !is_array($settings->recovery_codes)) {
            return false;
        }

        $wanted = hash('sha256', $this->normaliseRecovery($code));
        $remaining = [];
        $found = false;

        foreach ($settings->recovery_codes as $stored) {
            // ⚠️ `hash_equals`, not `===`. Both are hex digests of the same
            // length, so a timing difference is small — but this loop runs on
            // an unauthenticated request with attacker-supplied input, which
            // is the one place the habit is worth keeping.
            if (!$found && is_string($stored) && hash_equals($stored, $wanted)) {
                $found = true;

                continue;
            }

            $remaining[] = $stored;
        }

        if (!$found) {
            return false;
        }

        $settings->forceFill(['recovery_codes' => $remaining])->save();

        return true;
    }

    /**
     * How many recovery codes are left.
     *
     * @param int $userId
     * @return int
     */
    public function recoveryCodesLeft(int $userId): int
    {
        $settings = TwoFactorSetting::find($userId);

        return $settings !== null && is_array($settings->recovery_codes)
            ? count($settings->recovery_codes)
            : 0;
    }

    // ------------------------------------------------------------------ misc

    /**
     * Turn every factor off, and forget everything.
     *
     * @param int $userId
     * @return void
     */
    public function disableEverything(int $userId): void
    {
        TwoFactorSetting::where('user_id', $userId)->delete();
        DB::table('two_factor_codes')->where('user_id', $userId)->delete();
    }

    /**
     * ⚠️ SPACES AND DASHES OUT. Authenticator apps show `123 456` and people
     * copy what they see; a check that refused it would be a factor that
     * looked broken.
     *
     * @param string $code
     * @return string
     */
    private function normalise(string $code): string
    {
        return preg_replace('/[^0-9]/', '', $code) ?? '';
    }

    /**
     * @param string $code
     * @return string
     */
    private function normaliseRecovery(string $code): string
    {
        return strtolower(trim($code));
    }
}
