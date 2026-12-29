<?php

/**
 * Login Request
 *
 * Validates a sign-in attempt and rate-limits it.
 *
 * ⚠️ THE THROTTLE IS KEYED ON WHAT WAS TYPED AND THE IP TOGETHER. On the
 * identifier alone anyone could lock a colleague out by failing five times
 * against their address; on the IP alone one office behind one NAT would lock
 * itself out, and a password sprayer with a /24 would not be slowed at all.
 * Both together frustrates the attack without handing anybody a way to deny
 * somebody else their account.
 *
 * ⚠️ THE FIELD IS STILL CALLED `email` AND IT NOW TAKES A USERNAME TOO. The
 * wire name is a contract with things that outlive a deploy — the phone's
 * `POST /api/v1/auth/token` through {@see \App\Http\Requests\Api\TokenRequest},
 * every `withErrors(['email' => ...])` the sign-in host throws (three of them
 * are in `AppSignInController` alone), `old('email')`, and the error bag the
 * React card reads. Renaming the key would have been a rename of all of that
 * to say the same thing; what the box accepts changed, what it is called did
 * not. Same reasoning as `MemberRequest`'s `admin_id`.
 *
 * @package App\Http\Requests
 */

namespace App\Http\Requests;

use App\Models\KnownDevice;
use App\Models\User;
use App\Services\Auth\KnownDevices;
use Illuminate\Auth\Events\Lockout;
use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\Event;
use Illuminate\Support\Facades\RateLimiter;
use Illuminate\Support\Str;
use Illuminate\Validation\ValidationException;

class LoginRequest extends FormRequest
{
    /** How many failures before the address is made to wait. */
    private const TRIES = 5;

    /**
     * ⚠️ AND A CEILING ON THE ACCOUNT ALONE, from every IP together. Per IP
     * only, each new address — or each forged X-Forwarded-For — was a fresh
     * five, for ever. Ten times as deep and an hour long, so nobody mistyping
     * reaches it; somebody scripting a lockout can — so the owner keeps two
     * ways past it: a browser this account has already signed in from
     * (its `piju_device` cookie, {@see KnownDevices}) is not held to it, and
     * a password reset empties it ({@see accountKeyFor()}).
     */
    private const ACCOUNT_TRIES = 50;

    /** One hour. */
    private const ACCOUNT_DECAY = 3600;

    /** @var array{0: string, 1: int|null}|null The account bucket and whose it is, resolved once. */
    private ?array $account = null;

    /** @return bool */
    public function authorize(): bool
    {
        return true;
    }

    /**
     * @return array<string, mixed>
     */
    public function rules(): array
    {
        return [
            // ⚠️ NO `email` RULE ANY MORE, AND ITS ABSENCE IS THE FEATURE. The
            // box takes an address or a username, so a format check here would
            // refuse every username before the lookup ever ran — and it would
            // do it with a DIFFERENT sentence from `auth.failed`, which is the
            // one thing this form must never say twice over: "that is not an
            // address" and "those details do not match" told apart is a way to
            // ask what shape of identifier an account here has.
            'email' => ['required', 'string', 'max:255'],
            'password' => ['required', 'string'],
        ];
    }

    /**
     * Check the password, and say who it belongs to. Does NOT sign anybody in.
     *
     * ⚠️ IT USED TO CALL `Auth::attempt()`, WHICH SIGNS THEM IN. That is
     * exactly what a second factor cannot allow: between a correct password and
     * a correct code there must be no session, or the challenge page is a
     * formality anybody can navigate around. So this validates through the
     * provider and hands the user back; SessionController decides whether the
     * next thing is a session or a challenge.
     *
     * ⚠️ ONE MESSAGE FOR BOTH FAILURES. "No such account" and "wrong password"
     * are the same sentence here, because telling them apart turns the form into
     * a way to ask which addresses have accounts.
     *
     * ⚠️ AND A DEACTIVATED ACCOUNT FAILS THE SAME WAY. `is_active` is among the
     * credentials, so `retrieveByCredentials()` never finds a suspended person
     * and the answer is the same sentence as a wrong password.
     *
     * @return User
     * @throws ValidationException
     */
    public function authenticate(): User
    {
        $this->ensureIsNotRateLimited();

        $named = $this->identify(trim((string) $this->string('email')));

        // Nothing to look anybody up by. It fails the way a wrong password
        // does, limiter hit and all, rather than as a validation error: a form
        // that answers "that is not a username" has started describing what is
        // here.
        if ($named === []) {
            $this->hitBoth();

            $this->failedLogin();
        }

        $credentials = $named + [
            'password' => (string) $this->string('password'),
            'is_active' => true,
        ];

        $provider = Auth::guard('web')->getProvider();

        $user = $provider->retrieveByCredentials($credentials);

        // ⚠️ BOTH HALVES, AND THE SECOND ALWAYS RUNS. `retrieveByCredentials()`
        // matches on everything EXCEPT the password; `validateCredentials()` is
        // what checks it. Stopping at the first would be a login with no
        // password at all.
        if ($user === null || !$provider->validateCredentials($user, $credentials)) {
            $this->hitBoth();

            $this->failedLogin();
        }

        // Only the per-IP bucket: the owner signing in mid-attack must not
        // hand the attacker a fresh fifty.
        RateLimiter::clear($this->throttleKey());

        // ⚠️ NARROWED, NOT ASSUMED. The provider's contract answers
        // `Authenticatable`; everything downstream wants the id and the
        // notification channel, both of which are this application's own model.
        if (!$user instanceof User) {
            $this->failedLogin();
        }

        return $user;
    }

    /**
     * Which column the box was filled with.
     *
     * ⚠️ THE `@` DECIDES IT, AND THE TWO NAMESPACES CANNOT OVERLAP. A username
     * is validated against `/^[A-Za-z0-9._-]+$/` wherever one is written — the
     * profile form and the phone's `PATCH /api/v1/profile` are the only two
     * doors — so no username can hold an `@`, and no address can be mistaken
     * for one. That is what lets this be a single equality lookup through the
     * guard's own provider rather than an `OR` this file would have to hand-
     * write around `is_active`.
     *
     * ⚠️ AND THE ADDRESS IS MATCHED EXACTLY, AS IT ALWAYS HAS BEEN. `users.email`
     * is stored as it was typed and its unique index is case-sensitive, so
     * folding here would let one row be reached by a string another row could
     * also hold. Fixing that is a migration, not a lookup.
     *
     * @param string $typed What was in the box, trimmed.
     * @return array<string, string> The one credential to match on, or `[]`.
     */
    private function identify(string $typed): array
    {
        if ($typed === '') {
            return [];
        }

        return str_contains($typed, '@')
            ? ['email' => $typed]
            : ['username' => $typed];
    }

    /**
     * @return void
     * @throws ValidationException
     */
    private function ensureIsNotRateLimited(): void
    {
        $key = match (true) {
            RateLimiter::tooManyAttempts($this->throttleKey(), self::TRIES) => $this->throttleKey(),
            !$this->fromKnownDevice()
                && RateLimiter::tooManyAttempts($this->accountKey(), self::ACCOUNT_TRIES) => $this->accountKey(),
            default => null,
        };

        if ($key === null) {
            return;
        }

        Event::dispatch(new Lockout($this));

        $this->lockedOut(RateLimiter::availableIn($key));
    }

    /**
     * @return void
     */
    private function hitBoth(): void
    {
        RateLimiter::hit($this->throttleKey());
        RateLimiter::hit($this->accountKey(), self::ACCOUNT_DECAY);
    }

    /**
     * The password was wrong, or the account cannot be signed in to.
     *
     * ⚠️ A SEAM, BECAUSE THE TWO DOORS ANSWER IN DIFFERENT SHAPES. A form post
     * wants a `ValidationException`, which Laravel turns into a field error
     * beside the box; a phone wants the API's own `{success, error: {code}}`,
     * because a client branching on `error.code` had no code at all for the two
     * answers it sees most often. {@see \App\Http\Requests\Api\TokenRequest}
     * overrides both of these and nothing else.
     *
     * ⚠️ AND IT IS ONE SENTENCE FOR TWO CAUSES, deliberately: a wrong password
     * and an address that is not here must not be distinguishable, or this
     * endpoint answers "does this person have an account".
     *
     * @return never
     * @throws ValidationException
     */
    protected function failedLogin(): never
    {
        throw ValidationException::withMessages(['email' => __('auth.failed')]);
    }

    /**
     * Too many attempts from this address and this IP.
     *
     * @param int $seconds How long until the next attempt is allowed.
     * @return never
     * @throws ValidationException
     */
    protected function lockedOut(int $seconds): never
    {
        throw ValidationException::withMessages([
            'email' => __('auth.throttle', [
                'seconds' => $seconds,
                'minutes' => (int) ceil($seconds / 60),
            ]),
        ]);
    }

    /**
     * ⚠️ TRIMMED, AND THAT IS NOT TIDINESS. `identify()` trims before it looks
     * anybody up, so ` someone`, `someone ` and `someone` all reach the same
     * account — and untrimmed they would reach it through three separate
     * counters, which is five attempts each and a throttle anybody can walk
     * around with a space bar. The lowercasing was already here and buckets a
     * little wider than the lookup does, which is the safe direction.
     *
     * @return string
     */
    private function throttleKey(): string
    {
        return Str::transliterate(Str::lower(trim((string) $this->string('email'))) . '|' . $this->ip());
    }

    /**
     * The account-wide bucket: the person's id when the box names somebody,
     * else the identifier trimmed and folded as {@see throttleKey()} does.
     *
     * ⚠️ THE ID, SO AN ADDRESS AND A USERNAME ARE ONE BUCKET. Keyed on what was
     * typed, the same person was fifty guesses by address and fifty more by
     * username. A string that names nobody cannot be the right password for
     * anybody, so its own bucket hides no bypass.
     *
     * @return string
     */
    private function accountKey(): string
    {
        return $this->account()[0];
    }

    /**
     * @return array{0: string, 1: int|null}
     */
    private function account(): array
    {
        if ($this->account !== null) {
            return $this->account;
        }

        $named = $this->identify(trim((string) $this->string('email')));
        $id = $named === [] ? null : User::where($named)->value('id');

        return $this->account = $id !== null
            ? [self::accountKeyFor((int) $id), (int) $id]
            : ['login|' . Str::transliterate(Str::lower(trim((string) $this->string('email')))), null];
    }

    /**
     * The account-wide bucket of one person, for whoever must empty it.
     *
     * ⚠️ A PREFIX OF ITS OWN: `login|` is followed by whatever was typed, and
     * `login-user|` by an id nothing typed can produce.
     *
     * @param int $userId
     * @return string
     */
    public static function accountKeyFor(int $userId): string
    {
        return 'login-user|' . $userId;
    }

    /**
     * Does this browser hold a device cookie the named account has signed in
     * with before?
     *
     * ⚠️ ANY KNOWN DEVICE, NOT ONLY A TRUSTED ONE. Trust exists only where a
     * second factor does; a person without one would have had no way past an
     * attacker's ceiling at all. The cookie is 32 random bytes this account's
     * own earlier sign-in handed out, so holding it is the owner's browser —
     * and it still only skips this bucket, never the per-IP one or the password.
     *
     * @return bool
     */
    private function fromKnownDevice(): bool
    {
        [, $userId] = $this->account();

        if ($userId === null) {
            return false;
        }

        $hash = app(KnownDevices::class)->currentHash($this);

        return $hash !== null
            && KnownDevice::where('user_id', $userId)->where('token_hash', $hash)->exists();
    }
}
