<?php

namespace App\Services\Auth;

use Illuminate\Auth\EloquentUserProvider;

/**
 * The guard's user provider, with `users.is_active` on the two lookups that
 * bring an ALREADY-authenticated person back.
 *
 * ⚠️ FOUR GATES READ `is_active` AND NOT ONE OF THEM WAS ON THIS PATH.
 * {@see \App\Http\Requests\LoginRequest::authenticate()},
 * {@see \App\Http\Controllers\Auth\PasskeyLoginController},
 * {@see \App\Http\Controllers\Api\TokenController} and
 * {@see TwoFactorChallenge::pendingUser()} each refuse a suspended account at
 * the moment a CREDENTIAL is presented — and somebody already signed in never
 * presents one again. `Illuminate\Auth\EloquentUserProvider` matches
 * `retrieveById()` on the id and `retrieveByToken()` on the id and the recaller
 * token, nothing else; no middleware in app/Http/Middleware asks a second
 * question. So suspending an account did not stop it:
 *
 *   • ITS LIVE SESSION KEPT WORKING until the idle window ran out, and that
 *     window is `SESSION_LIFETIME=43200` — THIRTY DAYS, in production since
 *     2026-09-15. A suspension is the one control /system/users offers for
 *     stopping somebody NOW, and it took up to a month to bite.
 *
 *   • ITS RECALLER COOKIE SIGNED IT STRAIGHT BACK IN. `CookieJar::forever()`
 *     is 576,000 minutes — 400 days — so the cookie outlives the suspension by
 *     more than a year. Reproduced: suspend, throw the session away, send one
 *     GET carrying only the recaller, and `Auth::check()` is true with
 *     `viaRemember()` true.
 *
 * ⚠️ `retrieveByCredentials()` IS DELIBERATELY NOT OVERRIDDEN, and that is not
 * an omission. `LoginRequest` puts `is_active => true` among the credentials,
 * so the password door already refuses a suspended account — with the same
 * sentence it gives a wrong password and an address nobody holds, which is the
 * point of that door. And the password-reset broker resolves people through
 * that SAME method, so narrowing it here would quietly change what a reset
 * answers, on a path this defect is not about.
 *
 * ⚠️ AND IT READS A COLUMN THAT CANNOT BE NULL.
 * `2026_09_01_150100_extend_users_for_tasks` declares `is_active` as
 * `boolean NOT NULL DEFAULT true`, so `false` means suspended and means
 * nothing else — there is no third state to reason about here. Were the column
 * ever made nullable, every row whose value had not been backfilled would read
 * as suspended at this line: not one locked-out account, but EVERY ACCOUNT ON
 * THE INSTANCE SIGNED OUT AT ONCE, from a migration that looked additive.
 *
 * @package App\Services\Auth
 */
class ActiveUserProvider extends EloquentUserProvider
{
    /**
     * Retrieve a user by their unique identifier.
     *
     * ⚠️ THIS IS THE ONE THE SESSION ASKS ON EVERY SINGLE REQUEST.
     * `SessionGuard::user()` hands it the id it read out of the session, so
     * with the check here a suspension takes effect on the suspended person's
     * very next page rather than whenever their session happens to go idle.
     *
     * @param mixed $identifier
     * @return \Illuminate\Contracts\Auth\Authenticatable|null
     */
    public function retrieveById($identifier)
    {
        return $this->stillActive(parent::retrieveById($identifier));
    }

    /**
     * Retrieve a user by their unique identifier and "remember me" token.
     *
     * ⚠️ AND THIS ONE IS REACHED WITH NO SESSION AT ALL.
     * `SessionGuard::userFromRecaller()` calls it for a request carrying
     * nothing but the cookie, so without the check a suspended account signs
     * ITSELF back in from a recaller minted before anybody decided to stop it —
     * and goes on doing so for the 400 days that cookie lasts.
     *
     * @param mixed $identifier
     * @param string $token
     * @return \Illuminate\Contracts\Auth\Authenticatable|null
     */
    public function retrieveByToken($identifier, #[\SensitiveParameter] $token)
    {
        return $this->stillActive(parent::retrieveByToken($identifier, $token));
    }

    /**
     * The row the parent found, or nothing at all if the account is suspended.
     *
     * ⚠️ `null`, NEVER AN EXCEPTION. A provider that throws turns a suspension
     * into a 500 on every request that person makes, including the sign-in page
     * they would be sent to. `null` is what the guard already understands as
     * "there is nobody here", so a suspended session simply becomes a guest and
     * every route answers it exactly as it answers anyone not signed in.
     *
     * @param mixed $user
     * @return mixed
     */
    private function stillActive(mixed $user): mixed
    {
        if ($user === null) {
            return null;
        }

        return $user->is_active ? $user : null;
    }
}
