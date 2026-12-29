<?php

namespace App\Support;

use App\Models\User;
use Carbon\CarbonInterface;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;

/**
 * The shared demo account: one public login whose data resets every 30 minutes.
 *
 * ⚠️ THE ONE PREDICATE EVERY GUARD ASKS. Middleware, the token issuer, the
 * invitation service and the mail listener all ask `is()` or `isAddress()`;
 * nothing else reads `piju.demo`. The account is known by its address, not a
 * column, because the mail guard only ever sees addresses.
 *
 * ⚠️ THE FAMILY: the demo address and its fake colleagues, `demo+<key>@<domain>`.
 * Any `demo+…@` at the domain counts, so nobody can register one.
 *
 * dev-docs/2026-10-08-onboarding-guide-and-demo-account.md §D1
 *
 * @package App\Support
 */
final class Demo
{
    /** The fake colleagues seeded beside the demo, key => name. */
    public const MEMBERS = ['giulia' => 'Giulia Bianchi', 'sam' => 'Sam Carter'];

    /** The zone the seeded dates are laid out in. */
    public const TIMEZONE = 'Europe/Rome';

    /** Whether the demo is configured on this instance. */
    public static function enabled(): bool
    {
        return filled(config('piju.demo.email')) && filled(config('piju.demo.password'));
    }

    /** The demo's own address, or null when off. */
    public static function email(): ?string
    {
        return self::enabled() ? strtolower((string) config('piju.demo.email')) : null;
    }

    /** A fake colleague's address. */
    public static function memberEmail(string $key): ?string
    {
        $email = self::email();
        if ($email === null) {
            return null;
        }
        [$local, $domain] = explode('@', $email, 2);

        return $local . '+' . $key . '@' . $domain;
    }

    /** Whether this address belongs to the demo family. */
    public static function isAddress(?string $address): bool
    {
        $email = self::email();
        if ($email === null || $address === null || !str_contains($email, '@')) {
            return false;
        }
        [$local, $domain] = explode('@', $email, 2);
        $address = strtolower(trim($address));

        return $address === $email
            || (str_starts_with($address, $local . '+') && str_ends_with($address, '@' . $domain));
    }

    /** Whether this person is the demo account (or one of its fake colleagues). */
    public static function is(?User $user): bool
    {
        return $user !== null && self::isAddress($user->email);
    }

    /**
     * The demo works in the browser only: on a consent page sign it out and send it
     * to the sign-in page, with the held handoff still in the session.
     *
     * ⚠️ `regenerate()`, NOT `invalidate()`: invalidate would flush the handoff.
     */
    public static function signOutOfConsent(Request $request): ?RedirectResponse
    {
        if (!self::is(Auth::user())) {
            return null;
        }

        Auth::guard('web')->logout();
        $request->session()->regenerate();

        return redirect()->route('login')->withErrors(['email' => __('demo.app_refused')]);
    }

    /** Minutes until the next reset at :00 or :30, rounded up: 1 at :29, 30 at :00. */
    public static function minutesToReset(?CarbonInterface $now = null): int
    {
        $now ??= now();

        return 30 - $now->minute % 30;
    }

    /** The sentence every refusal shows. */
    public static function refusal(): string
    {
        return __('demo.refused');
    }
}
