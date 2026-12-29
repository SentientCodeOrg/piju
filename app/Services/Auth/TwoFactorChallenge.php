<?php

/**
 * The half-signed-in state between a correct password and a second factor.
 *
 * ⚠️ IT IS NOT A LOGIN, AND NOTHING HERE MAY MAKE IT ONE. The password having
 * been right is recorded in the session as a user id and a timestamp; the guard
 * is untouched, so every `auth` route, every `Auth::check()` and every API token
 * path sees a guest. That is the difference between a second factor and a
 * second page.
 *
 * ⚠️ THE SESSION IS REGENERATED WHEN THE CHALLENGE BEGINS. Whoever fixed a
 * session id on this browser before the password was typed must not be holding
 * the one the challenge is answered on.
 *
 * ⚠️ AND IT EXPIRES. A challenge left open is a password already proved,
 * sitting in a session cookie on whatever machine that was — ten minutes is
 * long enough to fetch a phone and short enough that a shared desk is not a
 * standing invitation.
 *
 * @package App\Services\Auth
 */

namespace App\Services\Auth;

use App\Models\User;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\Session;

class TwoFactorChallenge
{
    /** Minutes a pending challenge stays answerable. */
    public const LIFETIME = 10;

    private const USER = '2fa.user_id';
    private const REMEMBER = '2fa.remember';
    private const STARTED = '2fa.started_at';

    /**
     * Record that the password was right, and nothing more.
     *
     * @param User $user
     * @param bool $remember
     * @return void
     */
    public function begin(User $user, bool $remember): void
    {
        Session::regenerate();

        Session::put(self::USER, (int) $user->id);
        Session::put(self::REMEMBER, $remember);
        Session::put(self::STARTED, now()->getTimestamp());
    }

    /**
     * The id of whoever is halfway in, or null.
     *
     * ⚠️ AN EXPIRED CHALLENGE IS FORGOTTEN HERE, not merely reported. Every
     * caller asks this first, so an old one cannot be answered by any route
     * that forgot to check the clock.
     *
     * @return int|null
     */
    public function pendingUserId(): ?int
    {
        $id = Session::get(self::USER);
        $started = Session::get(self::STARTED);

        if (!is_int($id) || !is_int($started)) {
            return null;
        }

        if ($started + (self::LIFETIME * 60) < now()->getTimestamp()) {
            $this->forget();

            return null;
        }

        return $id;
    }

    /**
     * @return User|null
     */
    public function pendingUser(): ?User
    {
        $id = $this->pendingUserId();

        if ($id === null) {
            return null;
        }

        // ⚠️ `is_active` AGAIN, HERE. It was checked when the password was
        // taken; between then and now somebody may have been suspended, and
        // this is the last moment before they are let in.
        return User::where('id', $id)->where('is_active', true)->first();
    }

    /**
     * @return bool
     */
    public function remember(): bool
    {
        return (bool) Session::get(self::REMEMBER, false);
    }

    /**
     * Sign the pending person in.
     *
     * ⚠️ THE PENDING STATE GOES FIRST. If anything below threw, a session that
     * still carried it would be a second chance at the challenge on a session
     * id that has already been through it.
     *
     * @param User $user
     * @return void
     */
    public function complete(User $user): void
    {
        $remember = $this->remember();

        $this->forget();

        // `Auth::login()` migrates the session itself (SessionGuard::
        // updateSession), so the id the challenge was answered on is not the
        // id the signed-in session uses.
        Auth::login($user, $remember);
    }

    /**
     * @return void
     */
    public function forget(): void
    {
        Session::forget([self::USER, self::REMEMBER, self::STARTED]);
    }
}
