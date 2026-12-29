<?php

return [

    /*
    |--------------------------------------------------------------------------
    | Third Party Services
    |--------------------------------------------------------------------------
    |
    | This file is for storing the credentials for third party services such
    | as Resend, Postmark, AWS, and more. This file provides the de facto
    | location for this type of information, allowing packages to have
    | a conventional file to locate the various service credentials.
    |
    */

    // ⚠️ THE ONE AI KEY FOR THE WHOLE PRODUCT. Read by AiSettings::apiKey();
    // it is not a setting because `settings` is tenant-scoped, and one key per
    // workspace is not what one bill looks like.
    'openai' => [
        // The token OpenAI's app review asks /.well-known/openai-apps-challenge to serve.
        'apps_challenge' => env('OPENAI_APPS_CHALLENGE'),
    ],

    // The Play app signing key's SHA-256 fingerprint(s), comma-separated, for /.well-known/assetlinks.json.
    'android' => [
        'cert_sha256' => env('ANDROID_CERT_SHA256'),
    ],

    'anthropic' => [
        'key' => env('ANTHROPIC_API_KEY'),
        // Per-workspace monthly spend cap when no `ai_monthly_cap_usd` row says otherwise.
        'monthly_cap_usd' => (float) env('ANTHROPIC_MONTHLY_CAP_USD', 20),
    ],

    // ⚠️ THE ONE GOOGLE CLIENT FOR THE WHOLE PRODUCT. Read by
    // GoogleCalendarSettings; the tokens it mints are per person and live on
    // their account rows. Not a setting, for the reason the AI key is not.
    'google' => [
        'client_id' => env('GOOGLE_CLIENT_ID'),
        'client_secret' => env('GOOGLE_CLIENT_SECRET'),
    ],

    'postmark' => [
        'key' => env('POSTMARK_API_KEY'),
    ],

    'resend' => [
        'key' => env('RESEND_API_KEY'),
    ],

    'ses' => [
        'key' => env('AWS_ACCESS_KEY_ID'),
        'secret' => env('AWS_SECRET_ACCESS_KEY'),
        'region' => env('AWS_DEFAULT_REGION', 'us-east-1'),
    ],

    'slack' => [
        'notifications' => [
            'bot_user_oauth_token' => env('SLACK_BOT_USER_OAUTH_TOKEN'),
            'channel' => env('SLACK_BOT_USER_DEFAULT_CHANNEL'),
        ],
    ],

];
