<?php

namespace App\Support;

/**
 * The two names this product is served from, and how to build a URL on either.
 *
 * ⚠️ ONE PLACE, BECAUSE THE RULE IS ONE RULE. The split is OFF unless BOTH
 * hosts are configured — {@see \App\Http\Middleware\RouteByHost} is inert
 * otherwise — and a local checkout, CI and every preview deploy serve
 * everything from one name. That condition was written out three times in three
 * controllers before this class existed, and a fourth copy was about to be
 * added; the copy that gets missed sends somebody to a host that does not
 * resolve.
 *
 * ⚠️ NEITHER TAKES A PATH FROM THE REQUEST. Where anything here sends people is
 * configuration and a literal — never a `?next=`, an `intended` or a Referer.
 * An open redirect on the host that takes the password is the one that gets
 * used.
 *
 * @package App\Support
 */
final class Hosts
{
    /**
     * A URL on the application host — where somebody lands once they are in.
     *
     * @param string $path
     * @return string
     */
    public static function application(string $path = '/'): string
    {
        return self::on((string) config('piju.hosts.app', ''), $path);
    }

    /**
     * A URL on the sign-in host.
     *
     * ⚠️ A FORM ON THE APPLICATION HOST WHOSE ACTION IS A SIGN-IN PATH MUST
     * NAME THIS HOST IN FULL. `RouteByHost` answers a request for `/login/...`
     * on the wrong name with a 302 — and a 302 turns a POST into a GET and
     * drops its body, so a same-host action would arrive as an empty GET and
     * the flow would simply not start. The two names share a registrable
     * domain, so the session cookie and the CSRF token both still travel.
     *
     * @param string $path
     * @return string
     */
    public static function signIn(string $path = '/login'): string
    {
        return self::on(self::split() ? (string) config('piju.hosts.auth', '') : '', $path);
    }

    /**
     * ⚠️ THE TWO ASK DIFFERENT QUESTIONS, WHICH IS WHY ONLY ONE OF THEM NEEDS
     * BOTH HOSTS SET.
     *
     * `application()` answers "where does the product live", and APP_HOST
     * answers that on its own — `SignInTest::test_the_destination_after_signing_in_cannot_be_chosen_by_the_caller`
     * sets that one setting and pins the answer, which is the contract the
     * three controllers had before this class existed. Requiring both would
     * silently change where a deployment with one of them sends people.
     *
     * `signIn()` answers "is there ANOTHER host to aim a form at", and half a
     * split is not a split: with only AUTH_HOST set, `RouteByHost` is inert and
     * everything is served from wherever the request arrived, so naming that
     * host would be the one address in the application pointing elsewhere.
     *
     * @param string $host
     * @param string $path
     * @return string
     */
    private static function on(string $host, string $path): string
    {
        return $host === '' ? url($path) : 'https://' . $host . ($path === '/' ? '/' : '/' . ltrim($path, '/'));
    }

    /**
     * Whether the two-host split is actually in force.
     *
     * @return bool
     */
    private static function split(): bool
    {
        return (string) config('piju.hosts.app', '') !== ''
            && (string) config('piju.hosts.auth', '') !== '';
    }
}
