<?php

/**
 * Signing in with an account somebody already has: Google and Apple.
 *
 * A provider here is the person's own consumer account at Google or Apple: it
 * proves who they are and nothing about where they work, so it lands them in a
 * personal workspace exactly as registering with a password does.
 *
 * ⚠️ A PROVIDER WITH NO CREDENTIALS IS OFF, everywhere: no button on the
 * sign-in page, no button on the profile, and the routes answer as though it
 * did not exist. Not configured is a state a deployment may stay in for ever.
 */

return [

    /*
    |--------------------------------------------------------------------------
    | Providers
    |--------------------------------------------------------------------------
    |
    | `google` is the SAME OAuth client the calendar connection uses — one
    | client per product, `config('services.google')`, read here so that a
    | deployment that has already set it up gets sign-in for the cost of one
    | more redirect URI in the Google console.
    |
    | `apple` has no client secret to store: Apple wants a short-lived ES256 JWT
    | signed with a `.p8` key, minted per request. See AppleClientSecret.
    |
    | ⚠️ APPLE_PRIVATE_KEY IS A PEM WITH NEWLINES IN IT. `.env` cannot carry
    | them literally, so it is written with `\n` escapes in quotes and unescaped
    | on the way out — {@see \App\Services\Auth\Social\AppleClientSecret}.
    |
    */

    'providers' => [

        'google' => [
            'label' => 'Google',
            'client_id' => env('GOOGLE_CLIENT_ID'),
            'client_secret' => env('GOOGLE_CLIENT_SECRET'),
        ],

        'apple' => [
            'label' => 'Apple',
            // The SERVICES ID, not the app id. Apple calls this the client id
            // and it is the identifier of the web half of the app.
            'client_id' => env('APPLE_CLIENT_ID'),
            'team_id' => env('APPLE_TEAM_ID'),
            'key_id' => env('APPLE_KEY_ID'),
            'private_key' => env('APPLE_PRIVATE_KEY'),
        ],

    ],

    /*
    |--------------------------------------------------------------------------
    | How long a flow may take
    |--------------------------------------------------------------------------
    |
    | Seconds between pressing the button and coming back. Generous — a consent
    | screen may ask for a password and a second factor — but not open-ended:
    | the state nonce it protects lives in the session, and a session that keeps
    | one for an afternoon is one an attacker has an afternoon to use.
    |
    */

    'lifetime' => (int) env('SOCIAL_LIFETIME_SECONDS', 900),

];
