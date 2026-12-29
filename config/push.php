<?php

/**
 * The credentials the push transports need, and nothing else.
 *
 * ⚠️ THE ENVIRONMENT, NEVER `settings`. `settings` is tenant-scoped, so a key
 * stored there would be one per workspace and invisible to the queue worker
 * that actually sends — the same rule `ANTHROPIC_API_KEY` and the Google
 * Calendar client already follow. One credential for the product; each person
 * then registers their own handset.
 *
 * ⚠️ AND AN ABSENT CREDENTIAL IS A CONFIGURED STATE, not a broken one. Apple
 * issues its `.p8` to whoever owns the developer account and Google issues a
 * service account to whoever owns the Firebase project; an instance with
 * neither runs {@see \App\Support\LogPushSender}, says so on `/system/jobs`,
 * and sends nothing. See {@see \App\Support\Push\PlatformPushSender}.
 */
return [

    /*
    |--------------------------------------------------------------------------
    | Apple Push Notification service
    |--------------------------------------------------------------------------
    |
    | ⚠️ THE `.p8` IS THE KEY FILE'S CONTENTS, NOT A PATH. A deploy checks the
    | tree out fresh, so a path would have to point outside it — and a secret
    | living beside the code is one a `git add` can commit. A dotenv value
    | cannot span lines, so the newlines arrive escaped and are undone in
    | `App\Support\Jose::privateKey()`.
    |
    | ⚠️ `APNS_TOPIC` IS THE BUNDLE IDENTIFIER, and it must match the app's
    | exactly. A topic that names a different bundle is refused per device with
    | `DeviceTokenNotForTopic`, which this product reads as a dead token — so a
    | typo here deregisters every iPhone it touches.
    |
    | ⚠️ AND `APNS_SANDBOX` IS PER BUILD, NOT PER ENVIRONMENT. A development
    | build's token is only valid on the sandbox gateway and a TestFlight or
    | App Store build's only on production; sending to the wrong one answers
    | `BadDeviceToken`. A staging server serving development builds wants
    | `true` even though it is not a developer's laptop.
    |
    */
    'apns' => [
        'team_id' => env('APNS_TEAM_ID'),
        'key_id' => env('APNS_KEY_ID'),
        'private_key' => env('APNS_PRIVATE_KEY'),
        'topic' => env('APNS_TOPIC', 'app.piju.mobile'),
        'sandbox' => (bool) env('APNS_SANDBOX', false),
    ],

    /*
    |--------------------------------------------------------------------------
    | Firebase Cloud Messaging
    |--------------------------------------------------------------------------
    |
    | ⚠️ THREE FIELDS OUT OF THE SERVICE ACCOUNT JSON, NOT THE FILE. The file
    | Google hands you holds a private key; putting it in the tree is the same
    | mistake as a `.p8` path above, and the other seven fields in it are not
    | read by anything.
    |
    */
    'fcm' => [
        'project_id' => env('FCM_PROJECT_ID'),
        'client_email' => env('FCM_CLIENT_EMAIL'),
        'private_key' => env('FCM_PRIVATE_KEY'),
    ],

];
