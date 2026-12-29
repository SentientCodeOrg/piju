<?php

namespace App\Services\Auth\Social;

/**
 * One consumer identity provider: where to send somebody, and what comes back.
 *
 * ⚠️ TWO IMPLEMENTATIONS THAT DIFFER MORE THAN THEY LOOK. Google takes a fixed
 * client secret and answers on a query string; Apple wants a secret minted per
 * request as an ES256 JWT and answers with a form POST from its own host. Both
 * facts reach the outside world — the routes, the middleware and the session
 * cookie all care — which is why {@see usesFormPost()} is part of this contract
 * rather than something the controller infers from the slug.
 *
 * @package App\Services\Auth\Social
 */
interface SocialProvider
{
    /**
     * The slug this provider is known by in `identities.provider` and in URLs.
     *
     * @return string
     */
    public function slug(): string;

    /**
     * What to call it on a button.
     *
     * @return string
     */
    public function label(): string;

    /**
     * Whether this deployment holds the credentials to use it at all.
     *
     * @return bool
     */
    public function isConfigured(): bool;

    /**
     * Whether the provider answers by POSTing a form back to us.
     *
     * ⚠️ APPLE DOES, AND IT IS NOT A DETAIL. A cross-site POST carries no
     * `SameSite=Lax` cookie, so that callback arrives with NO SESSION — which
     * is why {@see \App\Http\Controllers\Auth\SocialController::form()} exists
     * at all.
     *
     * @return bool
     */
    public function usesFormPost(): bool;

    /**
     * Where to send somebody to consent.
     *
     * @param string $redirectUri Registered with the provider, matched literally.
     * @param string $state       The nonce that proves they came back to the flow they left.
     * @param string $nonce       The nonce the id_token must carry.
     * @return string
     */
    public function authUrl(string $redirectUri, string $state, string $nonce): string;

    /**
     * Trade the code for a verified id_token, and answer with its claims.
     *
     * @param string $code
     * @param string $redirectUri The same one authUrl() was given.
     * @param string $nonce       The nonce the id_token must carry.
     * @return array<string, mixed>
     * @throws SocialRefused On anything the provider refuses, and on any claim
     *         that does not hold up.
     */
    public function claims(string $code, string $redirectUri, string $nonce): array;
}
