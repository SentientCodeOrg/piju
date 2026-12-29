<?php
/**
 * Laravel Broadcasting Configuration
 *
 * This file configures the broadcasting drivers for real-time event broadcasting.
 * Uses Laravel Reverb as the default WebSocket server.
 * Uses env() helper to read from .env file (Laravel standard).
 *
 * @see https://laravel.com/docs/broadcasting
 */

$reverbApp = \App\Services\Broadcasting\ReverbCredentials::resolve();

return [

    /*
    |--------------------------------------------------------------------------
    | Default Broadcaster
    |--------------------------------------------------------------------------
    |
    | This option controls the default broadcaster that will be used by the
    | framework when an event needs to be broadcast. You may set this to
    | any of the connections defined in the "connections" array below.
    |
    | Supported: "reverb", "pusher", "ably", "redis", "log", "null"
    |
    */

    /*
     * ⚠️ `BROADCAST_CONNECTION`, NOT `BROADCAST_DRIVER`. This read the latter
     * until 2026-09-01, inherited from Sentient OS — while `.env.example` set
     * the former, which is the name Laravel has used since 11. So the line in
     * every .env copied from it was inert, `log` never took effect, and every
     * environment broadcast to Reverb believing it did not. Nothing failed:
     * the driver that was actually in use is the one you would have chosen.
     */
    'default' => env('BROADCAST_CONNECTION', 'reverb'),

    /*
    |--------------------------------------------------------------------------
    | Broadcast Connections
    |--------------------------------------------------------------------------
    |
    | Here you may define all of the broadcast connections that will be used
    | to broadcast events to other systems or over WebSockets. Samples of
    | each available type of connection are provided inside this array.
    |
    */

    'connections' => [

        'reverb' => [
            'driver' => 'reverb',
            'key' => $reverbApp['key'],
            'secret' => $reverbApp['secret'],
            'app_id' => $reverbApp['app_id'],
            /*
             * ⚠️ WHERE **PHP** PUBLISHES, NOT WHERE A BROWSER CONNECTS — and
             * reading REVERB_HOST here made one pair of variables answer two
             * questions that have different answers in production.
             *
             * The daemon listens on REVERB_SERVER_HOST:REVERB_SERVER_PORT
             * (0.0.0.0:8080) inside the application container. A browser cannot
             * reach that, so REVERB_HOST/PORT/SCHEME are the PUBLIC name —
             * `web.piju.app:443` over https — which is what .env.example
             * documents and what ReverbClientConfig::forBrowser() hands to Echo.
             * Correct for the browser, and the address this block used to send
             * every server-side publish to: out through the proxy, back to
             * Apache, into Laravel, which serves no `/apps/{id}/events` route.
             *
             * Measured on production 2026-09-03: nine broadcasts in two hours,
             * each logged by TaskLiveBroadcaster as
             *
             *     Task live broadcast failed {"error":"Pusher error: <!doctype
             *     html> … <title>There is nothing here · PiJu.App</title>
             *
             * — the application's own 404 page, quoted back as a Pusher error.
             * It fails as a WARNING and the write it belongs to succeeds, so
             * nothing alerts and no reader reports it: boards simply stop
             * moving until somebody reloads. Live updates were dead for every
             * workspace on the instance and the site looked healthy.
             *
             * The defaults below are the answer for every deployment this
             * product has, because supervisor runs Reverb beside PHP in the
             * same container. REVERB_PUBLISH_* exists for the day it does not —
             * a daemon on another host — and until then wants no .env line at
             * all. Never point these at REVERB_HOST.
             */
            'options' => [
                'host' => env('REVERB_PUBLISH_HOST', '127.0.0.1'),
                'port' => (int) env('REVERB_PUBLISH_PORT', env('REVERB_SERVER_PORT', 8080)),
                'scheme' => env('REVERB_PUBLISH_SCHEME', 'http'),
                'useTLS' => env('REVERB_PUBLISH_SCHEME', 'http') === 'https',
            ],
            'client_options' => [
                // Guzzle client options: https://docs.guzzlephp.org/en/stable/request-options.html
                //
                // ⚠️ TIMEOUTS, BECAUSE ONE BROADCAST IS SENT INLINE. Tasks
                // publishes App\Events\Tasks\TaskSpaceChanged as
                // ShouldBroadcastNow so a colleague's board moves in under a
                // second rather than whenever `queue:work --sleep=3` gets to
                // it. Guzzle's default is no timeout at all, so a Reverb daemon
                // that has died while its settings stay put would hold the PHP
                // worker on every task write until the OS gave up on the
                // socket. The reader never waits — the send is on
                // `terminating` — but the worker pool does, and under load it
                // exhausts.
                //
                // Short, because the daemon is on 127.0.0.1 inside this
                // container: a second is already a hundred times longer than a
                // healthy publish, and a missed notification is a far smaller
                // failure than a stalled request.
                'connect_timeout' => 1,
                'timeout' => 2,
            ],
        ],

        'pusher' => [
            'driver' => 'pusher',
            'key' => env('PUSHER_APP_KEY'),
            'secret' => env('PUSHER_APP_SECRET'),
            'app_id' => env('PUSHER_APP_ID'),
            'options' => [
                'cluster' => env('PUSHER_APP_CLUSTER', 'mt1'),
                'host' => env('PUSHER_HOST') ?: 'api-' . env('PUSHER_APP_CLUSTER', 'mt1') . '.pusher.com',
                'port' => (int) env('PUSHER_PORT', 443),
                'scheme' => env('PUSHER_SCHEME', 'https'),
                'encrypted' => true,
                'useTLS' => env('PUSHER_SCHEME', 'https') === 'https',
            ],
            'client_options' => [
                // Guzzle client options: https://docs.guzzlephp.org/en/stable/request-options.html
                //
                // ⚠️ LONGER THAN REVERB'S ABOVE, and for the obvious reason:
                // this one crosses the internet. Still finite, because the same
                // inline broadcast reaches it. See the note there.
                'connect_timeout' => 3,
                'timeout' => 5,
            ],
        ],

        'log' => [
            'driver' => 'log',
        ],

        'null' => [
            'driver' => 'null',
        ],

    ],

];
