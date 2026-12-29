<?php

/**
 * The browsers a person signs in from, and the ones they told us not to ask a
 * code on.
 *
 * ⚠️ THE COOKIE NAMES THE BROWSER; THE ROW NAMES THE BROWSER AND THE ACCOUNT.
 * One value is minted per browser and reused for every account signed in on it,
 * so a shared laptop is one cookie and two rows — and trusting it for the
 * personal account does not trust it for the work one. That is why the unique
 * key is `(user_id, token_hash)` rather than the hash alone, which is the
 * opposite of what `passkeys.credential_id` does and for the opposite reason:
 * that one is looked up before there is a user, this one never is.
 *
 * ⚠️ WHAT IS STORED IS A sha256. The cookie is a bearer token that skips a
 * second factor, so the column must not be a list of live ones. Fast hash, for
 * the reason {@see TwoFactorService} gives about mailed codes: the value came
 * out of `random_bytes` at full entropy and there is nothing to guess.
 *
 * ⚠️ AND THE COOKIE ALONE IS WORTH NOTHING. It is checked only after a correct
 * password, and only against rows belonging to the account that password
 * opened — stolen on its own it opens nothing, which is what makes a
 * long-lived cookie acceptable here at all.
 *
 * @package App\Services\Auth
 */

namespace App\Services\Auth;

use App\Models\KnownDevice;
use App\Support\Demo;
use Illuminate\Database\Eloquent\Collection;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Cookie;
use Illuminate\Support\Facades\DB;

class KnownDevices
{
    /** What the browser holds. Encrypted on the way out by `EncryptCookies`. */
    public const COOKIE = 'piju_device';

    /**
     * How long the cookie lives.
     *
     * ⚠️ 400 DAYS BECAUSE THAT IS THE CEILING BROWSERS ENFORCE — Chrome and
     * Safari both clamp anything longer — and it is the DEVICE's life, not the
     * trust's. A device that stops being trusted stays in the list, which is
     * the whole point of the list.
     */
    public const COOKIE_DAYS = 400;

    /** How long "do not ask again on this device" lasts. */
    public const TRUST_DAYS = 30;

    /**
     * How many devices one person keeps.
     *
     * ⚠️ A CAP RATHER THAN A SWEEP. Every browser that ever signs in adds a
     * row and nothing removes it, so without this the list grows for ever and
     * becomes unreadable long before it becomes expensive. The oldest go, and
     * a currently trusted one is never among them.
     */
    private const KEEP = 20;

    /** The token minted during this request, before any cookie has been read back. */
    private ?string $minted = null;

    // ------------------------------------------------------------------ write

    /**
     * Record that this browser signed in.
     *
     * ⚠️ CALLED FROM A LISTENER ON `Illuminate\Auth\Events\Login`, not from the
     * controllers — the same argument {@see \App\Listeners\RecordLastSignIn}
     * makes. There are six doors into this application in five files and the
     * seventh will be written by somebody who has not read any of them.
     *
     * ⚠️ IT BAILS WITHOUT A SESSION. A device is a browser, and a browser
     * request has a session; a console `Auth::login()` or a queued job has
     * neither a session nor a cookie to write one to, and would otherwise mint
     * a new device on every run.
     *
     * @param int $userId
     * @param Request $request
     * @return void
     */
    public function seen(int $userId, Request $request): void
    {
        $this->record($userId, $request, null);
    }

    /**
     * Record it, and let it skip the second factor from now on.
     *
     * @param int $userId
     * @param Request $request
     * @return void
     */
    public function trust(int $userId, Request $request): void
    {
        $this->record($userId, $request, Carbon::now()->addDays(self::TRUST_DAYS));
    }

    /**
     * @param int $userId
     * @param Request $request
     * @param Carbon|null $trustedUntil  Null leaves whatever the row already says.
     * @return void
     */
    private function record(int $userId, Request $request, ?Carbon $trustedUntil): void
    {
        // ⚠️ NOTHING RECORDS A DEMO VISITOR: the Security page would list their IP to the next one.
        if (!$request->hasSession() || (Demo::enabled() && Demo::isAddress(DB::table('users')->where('id', $userId)->value('email')))) {
            return;
        }

        $token = $this->token($request);
        $now = Carbon::now();

        $row = [
            'user_id' => $userId,
            'token_hash' => hash('sha256', $token),
            'browser' => self::browser($request->userAgent()),
            'platform' => self::platform($request->userAgent()),
            'user_agent' => self::shorten($request->userAgent()),
            'ip_address' => $request->ip(),
            'trusted_until' => $trustedUntil,
            'last_seen_at' => $now,
            'created_at' => $now,
            'updated_at' => $now,
        ];

        // ⚠️ ONE STATEMENT, BECAUSE TWO SIGN-INS CAN ARRIVE TOGETHER. Read,
        // decide, write would race on the unique key and throw 23505 in the
        // middle of somebody signing in — which is a sign-in that fails for a
        // reason nobody can act on. `created_at` is deliberately not in the
        // update list: a device does not stop being first seen when it comes
        // back, and neither does its trust unless this call is granting some.
        DB::table('known_devices')->upsert(
            [$row],
            ['user_id', 'token_hash'],
            array_merge(
                ['browser', 'platform', 'user_agent', 'ip_address', 'last_seen_at', 'updated_at'],
                $trustedUntil !== null ? ['trusted_until'] : []
            )
        );

        $this->prune($userId);

        // ⚠️ RE-ISSUED ON EVERY SIGN-IN so the 400 days run from the last one
        // rather than from the first. A browser somebody uses weekly should not
        // fall out of their own list on an anniversary.
        $this->queue($token);
    }

    /**
     * Keep the newest {@see KEEP}, and never drop a live trust.
     *
     * @param int $userId
     * @return void
     */
    private function prune(int $userId): void
    {
        $keep = KnownDevice::where('user_id', $userId)
            ->orderByDesc('last_seen_at')
            ->limit(self::KEEP)
            ->pluck('id')
            ->all();

        KnownDevice::where('user_id', $userId)
            ->whereNotIn('id', $keep === [] ? [0] : $keep)
            ->where(static function ($q): void {
                $q->whereNull('trusted_until')->orWhere('trusted_until', '<=', Carbon::now());
            })
            ->delete();
    }

    // ------------------------------------------------------------------- read

    /**
     * May this browser skip the second factor for this person?
     *
     * ⚠️ ASKED AFTER THE PASSWORD AND BEFORE THE SESSION. Whoever is here has
     * typed a correct password, which is what makes reading their device rows
     * safe; the cookie on its own answers nothing, because the lookup is scoped
     * to the account the password opened.
     *
     * ⚠️ AND IT DOES NOT EXTEND THE TRUST. `last_seen_at` moves, `trusted_until`
     * does not — thirty days from the tick, not thirty days from the last visit.
     *
     * @param int $userId
     * @param Request $request
     * @return bool
     */
    public function trusts(int $userId, Request $request): bool
    {
        $hash = $this->currentHash($request);

        if ($hash === null) {
            return false;
        }

        $device = KnownDevice::where('user_id', $userId)
            ->where('token_hash', $hash)
            ->whereNotNull('trusted_until')
            ->where('trusted_until', '>', Carbon::now())
            ->first();

        if ($device === null) {
            return false;
        }

        $device->forceFill([
            'last_seen_at' => Carbon::now(),
            'ip_address' => $request->ip(),
        ])->save();

        return true;
    }

    /**
     * This person's devices, newest first.
     *
     * @param int $userId
     * @return Collection<int, KnownDevice>
     */
    public function forUser(int $userId): Collection
    {
        return KnownDevice::where('user_id', $userId)
            ->orderByDesc('last_seen_at')
            ->get();
    }

    /**
     * The hash of the cookie this request carries, if it carries one.
     *
     * ⚠️ THE QUEUED COOKIE FIRST. Within the request that mints one there is
     * nothing in `$request->cookies` yet — the value only reaches the browser
     * with the response — so the challenge page's "trust this device" would
     * otherwise write its row against a second, unrelated token.
     *
     * @param Request $request
     * @return string|null
     */
    public function currentHash(Request $request): ?string
    {
        $token = $this->existingToken($request);

        return $token === null ? null : hash('sha256', $token);
    }

    // ---------------------------------------------------------------- forget

    /**
     * Forget one device.
     *
     * ⚠️ SCOPED TO THE OWNER IN THE QUERY, so somebody else's id is a miss
     * rather than a refusal — the rule {@see \App\Http\Controllers\SecurityController}
     * follows for passkeys, and for the same reason: a 403 confirms the row.
     *
     * @param int $userId
     * @param int $deviceId
     * @return bool
     */
    public function forget(int $userId, int $deviceId): bool
    {
        return KnownDevice::where('user_id', $userId)->where('id', $deviceId)->delete() > 0;
    }

    /**
     * Stop every device skipping the second factor, keeping the list.
     *
     * ⚠️ CALLED WHENEVER A FACTOR IS TURNED ON OR OFF, and that is the hole it
     * closes. Trust is permission to skip a challenge; turn TOTP off and back
     * on and every device trusted under the OLD secret would still be skipping
     * the new one — a factor somebody just set up, asked for nowhere. Turning a
     * factor ON clears it for the same reason: the point of switching it on is
     * to be asked.
     *
     * ⚠️ THE ROWS SURVIVE. The reader still wants to see where they have signed
     * in from; only the permission goes.
     *
     * @param int $userId
     * @return int
     */
    public function untrustAll(int $userId): int
    {
        return KnownDevice::where('user_id', $userId)
            ->whereNotNull('trusted_until')
            ->update(['trusted_until' => null]);
    }

    /**
     * Forget every device but the one asking.
     *
     * ⚠️ EVERY OTHER ONE, NOT EVERY ONE. This button is pressed by somebody who
     * has just seen a device they do not recognise, and signing themselves out
     * of the browser they are reading the page in — or making it ask for a code
     * on the next visit — is not what they meant.
     *
     * @param int $userId
     * @param Request $request
     * @return int  How many were forgotten.
     */
    public function forgetOthers(int $userId, Request $request): int
    {
        $keep = $this->currentHash($request);

        // ⚠️ NO COOKIE MEANS NO ROW IS THIS BROWSER, so every row IS an other
        // one and the clause below is rightly skipped. That happens when a
        // browser kept the session cookie and dropped this one; the stale row
        // its earlier sign-in wrote is unidentifiable, so it goes with the
        // rest — and the next visit is asked for a code, which is the safe
        // direction to be wrong in.
        $query = KnownDevice::where('user_id', $userId);

        if ($keep !== null) {
            $query->where('token_hash', '!=', $keep);
        }

        return $query->delete();
    }

    // --------------------------------------------------------------- cookies

    /**
     * The token for this browser: the one it holds, or a new one.
     *
     * @param Request $request
     * @return string
     */
    private function token(Request $request): string
    {
        $existing = $this->existingToken($request);

        if ($existing !== null) {
            return $existing;
        }

        return $this->minted = bin2hex(random_bytes(32));
    }

    /**
     * @param Request $request
     * @return string|null
     */
    private function existingToken(Request $request): ?string
    {
        if ($this->minted !== null) {
            return $this->minted;
        }

        $queued = Cookie::queued(self::COOKIE);

        if ($queued !== null && is_string($queued->getValue()) && $queued->getValue() !== '') {
            return $queued->getValue();
        }

        $cookie = $request->cookie(self::COOKIE);

        return is_string($cookie) && $cookie !== '' ? $cookie : null;
    }

    /**
     * ⚠️ THE SESSION COOKIE'S OWN DOMAIN, SECURE FLAG AND SameSite. Signing in
     * happens on the sign-in host and everything afterwards on the application
     * host, so a host-only cookie would be minted on one name and invisible on
     * the other — `SESSION_DOMAIN=.piju.app` is exactly the setting that makes
     * one session span the two, and this has the same span for the same reason.
     * With the split off, both are the same name and `domain` is null anyway.
     *
     * ⚠️ httpOnly. Nothing in the browser has any business reading this.
     *
     * @param string $token
     * @return void
     */
    private function queue(string $token): void
    {
        Cookie::queue(Cookie::make(
            self::COOKIE,
            $token,
            self::COOKIE_DAYS * 24 * 60,
            // ⚠️ `?:` RATHER THAN config()'s OWN DEFAULT, which only applies
            // when the KEY IS ABSENT. An explicitly null `session.path` — one
            // `env('SESSION_PATH')` away — would give an empty path, and a
            // cookie with an empty path is scoped to the directory of the
            // request that set it: minted on /login, invisible on
            // /account/security.
            (string) (config('session.path') ?: '/'),
            config('session.domain'),
            (bool) config('session.secure', false),
            true,
            false,
            config('session.same_site', 'lax')
        ));
    }

    // ---------------------------------------------------------------- naming

    /**
     * ⚠️ THE ORDER IS THE WHOLE FUNCTION. Edge says `Chrome`, Chrome says
     * `Safari`, and Opera says both — so the specific tokens have to be asked
     * about before the general ones, and a rearrangement that reads tidier is
     * a bug.
     *
     * @param string|null $agent
     * @return string|null
     */
    public static function browser(?string $agent): ?string
    {
        $agent = (string) $agent;

        return match (true) {
            str_contains($agent, 'Edg/') => 'Edge',
            str_contains($agent, 'OPR/'), str_contains($agent, 'Opera') => 'Opera',
            str_contains($agent, 'Firefox/') => 'Firefox',
            str_contains($agent, 'CriOS/'), str_contains($agent, 'Chrome/') => 'Chrome',
            str_contains($agent, 'Safari/') => 'Safari',
            default => null,
        };
    }

    /**
     * @param string|null $agent
     * @return string|null
     */
    public static function platform(?string $agent): ?string
    {
        $agent = (string) $agent;

        return match (true) {
            str_contains($agent, 'iPhone') => 'iPhone',
            str_contains($agent, 'iPad') => 'iPad',
            str_contains($agent, 'Android') => 'Android',
            // ⚠️ BEFORE `Linux`, which Android's own agent string also carries.
            str_contains($agent, 'Macintosh'), str_contains($agent, 'Mac OS X') => 'macOS',
            str_contains($agent, 'Windows') => 'Windows',
            str_contains($agent, 'Linux') => 'Linux',
            default => null,
        };
    }

    /**
     * @param string|null $agent
     * @return string|null
     */
    private static function shorten(?string $agent): ?string
    {
        $agent = trim((string) $agent);

        return $agent === '' ? null : mb_substr($agent, 0, 255);
    }
}
