<?php
/**
 * Laravel Reverb Configuration
 *
 * Configures the Reverb WebSocket server for real-time notifications.
 * Reverb is a self-hosted WebSocket server that works with Laravel Echo.
 *
 * @see https://laravel.com/docs/reverb
 */

// This file used to define its own $getEnvValue() helper over getenv(). That
// only ever worked because docker-compose declares `env_file: .env`, which
// exports every key as a real process variable — getenv() does NOT see values
// loaded by Dotenv, which writes to $_ENV/$_SERVER only. Any run without that
// export (host PHP, a container started with a bare `docker run`) silently got
// the defaults below instead of the configured values. env() reads through
// Laravel's repository and is correct in both cases.

$reverbApp = \App\Services\Broadcasting\ReverbCredentials::resolve();

return [

    /*
    |--------------------------------------------------------------------------
    | Default Reverb Server
    |--------------------------------------------------------------------------
    |
    | This option controls which Reverb server configuration will be used
    | as the default when running the reverb:start Artisan command.
    |
    */

    'default' => env('REVERB_SERVER', 'reverb'),

    /*
    |--------------------------------------------------------------------------
    | Reverb Servers
    |--------------------------------------------------------------------------
    |
    | Here you may define all of the Reverb servers for your application.
    | Each server configuration includes the host, port, and other options.
    |
    */

    'servers' => [

        'reverb' => [
            'host' => env('REVERB_SERVER_HOST', '0.0.0.0'),
            'port' => (int) env('REVERB_SERVER_PORT', 8080),
            'hostname' => env('REVERB_HOST', '127.0.0.1'),
            'options' => [
                'tls' => [],
            ],
            'max_request_size' => (int) env('REVERB_MAX_REQUEST_SIZE', 10000),
            'scaling' => [
                'enabled' => env('REVERB_SCALING_ENABLED', false),
                'channel' => env('REVERB_SCALING_CHANNEL', 'reverb'),
            ],
            'pulse_ingest_interval' => 15,
            'telescope_ingest_interval' => 15,
        ],

    ],

    /*
    |--------------------------------------------------------------------------
    | Reverb Applications
    |--------------------------------------------------------------------------
    |
    | Here you may define the applications that can connect to your Reverb
    | server. Each application has a unique key and secret for auth.
    |
    */

    'apps' => [

        'provider' => 'config',

        'apps' => [
            [
                // Public literals under local/testing only; refuses to boot elsewhere.
                'key' => $reverbApp['key'],
                'secret' => $reverbApp['secret'],
                'app_id' => $reverbApp['app_id'],
                'options' => [
                    'host' => env('REVERB_HOST', '127.0.0.1'),
                    'port' => (int) env('REVERB_PORT', 8080),
                    'scheme' => env('REVERB_SCHEME', 'http'),
                    'useTLS' => env('REVERB_SCHEME', 'http') === 'https',
                ],
                'allowed_origins' => explode(',', env('REVERB_ALLOWED_ORIGINS', '*')),
                /*
                 * ⚠️ THIS TURNS THE SOCKET TWO-WAY, AND THE KEY'S NAME IS THE
                 * WHOLE OF THE SETTING. Reverb reads `accept_client_events_from`
                 * and nothing else: ConfigApplicationProvider does
                 * `$app['accept_client_events_from'] ?? 'all'`. A name it does
                 * not know is not an error, it is SILENCE — the fallback
                 * applies, client events are accepted from every connection,
                 * and the env var that was supposed to switch the feature off
                 * reaches nothing. This key spent a while spelled
                 * `allow_client_messages`, which Reverb has never read, so the
                 * socket was wide open the whole time it was documented as
                 * closed. Check the spelling against
                 * vendor/laravel/reverb/src/ConfigApplicationProvider.php
                 * before touching this line.
                 *
                 * `members`, NOT `all`. Both accept client events; only
                 * `members` makes Reverb check that the sender is subscribed to
                 * the channel it is whispering into, and rebuild the payload
                 * from the expected fields alone
                 * (Protocols/Pusher/ClientEvent.php). Under `all` both checks
                 * are skipped, so a socket that never subscribed — and so never
                 * passed routes/channels.php's check — can whisper
                 * into any channel it can name. `members` is what makes the
                 * audience claim below true.
                 *
                 * It is on for ONE feature: "X is writing…" under a task's
                 * comment box, which is a fact about the next few seconds and
                 * has no business becoming a request, a row, or a broadcast the
                 * server has to make. See resources/js/app/live.js.
                 *
                 * WHAT THAT COSTS, stated so nobody has to work it out later:
                 *
                 *  - A whisper's payload is written by a browser, so it is
                 *    UNTRUSTED in a way nothing else on these channels is.
                 *    Every listener has to treat it as input — the typing one
                 *    carries an admin id and no text, and the drawer refuses an
                 *    id that is not already in the space's own people list.
                 *  - The audience is the channel's, which
                 *    routes/channels.php decides: a
                 *    `private-task-space.N` subscriber has been checked against
                 *    TaskAccessService. With `members` above, so is the sender.
                 *    So a whisper can reach exactly the people who can already
                 *    read that board, and comes from one of them.
                 *  - Sender identity is NOT carried. The Pusher protocol gives
                 *    a socket id, not an admin id; only a presence channel
                 *    would authenticate the sender. So a member of a board can
                 *    claim another member of the same board is typing.
                 *  - The channel gate is VIEW access, and the endpoint this
                 *    replaced refused anybody who could not COMMENT on the task
                 *    (`canCommentTask`). A whisper cannot re-establish that:
                 *    subscription is all Reverb knows about. So a view-only
                 *    admin — everyone holding `module_tasks` without
                 *    `module_tasks_edit` — can make the notice appear from the
                 *    console, though not from the panel, which draws no comment
                 *    box for them. That is the second half of the spoofing
                 *    surface, and with the first it is why nothing consequential
                 *    may ever be sent this way.
                 *
                 * ⚠️ CHANGING THIS NEEDS A REVERB RESTART. The deploy hook does
                 * not restart it — the command is in docker/supervisord.conf,
                 * beside the program definition.
                 */
                'accept_client_events_from' => env('REVERB_ACCEPT_CLIENT_EVENTS_FROM', 'members'),
                /*
                 * ⚠️ THE ONLY RATE LIMIT THE TYPING NOTICE HAS. It used to be a
                 * route carrying `throttle:40,1`; a whisper never reaches Laravel,
                 * so the middleware stack cannot see it and the 2.5s gap —
                 * `TYPING_EVERY` in `TaskSurface.tsx` now, `task-drawer.js`'s own
                 * before it (deleted 2026-09-18, round 5) — is advisory:
                 * `TasksLive.whisper()` is exported and does not go through it.
                 * Without this block
                 * `Application::usesRateLimiting()` reads
                 * `($this->rateLimiting['enabled'] ?? false) === true` and returns
                 * false, so Reverb's limiter never engages at all: one console
                 * loop becomes an unbounded fan-out to every subscriber of a
                 * space, each running a repaint and a timer.
                 *
                 * ⚠️ COUNTED PER CONNECTION, OVER EVERY MESSAGE, not per whisper:
                 * `Protocols\Pusher\Server::message()` calls the limiter before it
                 * has even parsed the frame, so subscribes and `pusher:ping`s
                 * spend from the same budget. Hence 120 and not the route's 40 —
                 * a page load subscribes once per space in `liveSpaceIds`, which
                 * on a busy reader is dozens of frames in a burst, and continuous
                 * typing (in the comment box or the description) adds 24/min on
                 * top. 120/min clears both with room and still cuts a loop off in
                 * well under a second.
                 *
                 * Refusing is enough; `terminate_on_limit` would drop the
                 * websocket, and with it the live updates the reader came for,
                 * over what is usually a burst rather than an attack.
                 */
                'rate_limiting' => [
                    'enabled' => (bool) env('REVERB_RATE_LIMITING_ENABLED', true),
                    'max_attempts' => (int) env('REVERB_RATE_LIMIT_MAX_ATTEMPTS', 120),
                    'decay_seconds' => (int) env('REVERB_RATE_LIMIT_DECAY_SECONDS', 60),
                    'terminate_on_limit' => (bool) env('REVERB_RATE_LIMIT_TERMINATE', false),
                ],
                'ping_interval' => (int) env('REVERB_PING_INTERVAL', 60),
                'activity_timeout' => (int) env('REVERB_ACTIVITY_TIMEOUT', 30),
                'max_message_size' => (int) env('REVERB_MAX_MESSAGE_SIZE', 10000),
            ],
        ],

    ],

    /*
    |--------------------------------------------------------------------------
    | Environment Mirror (application code only)
    |--------------------------------------------------------------------------
    |
    | Reverb itself reads only 'default', 'servers' and 'apps' above; it
    | ignores this block. It exists so application code never calls env() or
    | getenv() outside a config file — the maintenance pages and
    | ReverbClientConfig read these keys instead.
    |
    | DELIBERATELY WITHOUT DEFAULTS. The keys above fall back to
    | 127.0.0.1:8080, which is where the daemon listens *inside the container*
    | and is not an address any browser can reach. ReverbClientConfig treats
    | "no host" as "keep polling"; handing it a default would put a connection
    | attempt that can only time out on every admin page. Callers apply their
    | own fallbacks where a fallback is actually wanted.
    |
    */

    'env' => [
        'key'    => env('REVERB_APP_KEY'),
        'secret' => env('REVERB_APP_SECRET'),
        'host'   => env('REVERB_HOST'),
        'port'   => env('REVERB_PORT'),
        'scheme' => env('REVERB_SCHEME'),
    ],

];
