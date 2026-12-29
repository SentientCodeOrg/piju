<?php

/**
 * Passkeys.
 *
 * ⚠️ THE RELYING PARTY ID IS THE SIGN-IN HOST, NOT THE APPLICATION HOST, and
 * getting this wrong is the one mistake that cannot be fixed later: every
 * credential a browser creates is bound to the rpId it was created under, for
 * ever. A key registered under `web.piju.app` is unusable on `piju.app` — which
 * is exactly where signing in happens.
 *
 * A relying party may name any registrable suffix of its own origin, so
 * `piju.app` covers BOTH names and `web.piju.app` covers only one. Hence the
 * order below: the sign-in host first, the application host only as the
 * fallback for a deployment that has no split.
 *
 * ⚠️ AND THE ORIGINS ARE BOTH NAMES. rpId says which credentials a browser will
 * offer; the origin is what the browser reports it was talking to, and the
 * ceremony refuses anything not on this list. Registration happens on the
 * application host and assertion on the sign-in host, so both have to be here
 * or one half of the flow fails with a message about origins.
 */

return [

    /*
    |--------------------------------------------------------------------------
    | Relying party
    |--------------------------------------------------------------------------
    |
    | `id` must be the request's own host or a registrable suffix of it — it is
    | left null by default so that a local checkout, CI and a preview each use
    | whatever host they are actually served from. In production it is set to
    | the sign-in host; see above for why that and not the application host.
    |
    */

    'rp_id' => env('WEBAUTHN_RP_ID') ?: env('AUTH_HOST') ?: null,

    'rp_name' => env('WEBAUTHN_RP_NAME', env('APP_NAME', 'PiJu')),

    /*
    |--------------------------------------------------------------------------
    | Allowed origins
    |--------------------------------------------------------------------------
    |
    | Left empty, the service builds the list from the two configured hosts and
    | falls back to the request's own origin when neither is set. Set this only
    | to add a name that is neither — a staging alias, say.
    |
    | ⚠️ AN ENTRY HERE IS A HOST THAT MAY DRIVE A CEREMONY. It is not a
    | convenience list; anything on it can complete a sign-in.
    |
    */

    'origins' => array_values(array_filter(
        array_map('trim', explode(',', (string) env('WEBAUTHN_ORIGINS', '')))
    )),

    /*
    |--------------------------------------------------------------------------
    | How long a ceremony may take
    |--------------------------------------------------------------------------
    |
    | Milliseconds, passed to the browser. The server's own challenge lives in
    | the session and is spent on first use regardless.
    |
    */

    'timeout' => 60000,

];
