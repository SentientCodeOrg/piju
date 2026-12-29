/**
 * The one socket, built once, for the whole page.
 *
 * ⚠️ THIS IS THE FILE resources/js/web/live.ts WAITS FOR. Its comments name
 * `admin-header.js`, which was Sentient OS's and never came across — this
 * replaces it and keeps the same two seams, because that file reads them and
 * nothing else does: `window.echo`, and an `admin:realtime` event carrying
 * `{ connected: true }` for the case where it loaded first.
 *
 * ⚠️ ONE ECHO PER PAGE, NEVER ONE PER MODULE. Two instances are two WebSocket
 * connections and two POSTs to /broadcasting/auth per channel, for the same
 * messages. Every consumer subscribes through this one.
 *
 * ⚠️ AND `window.echo` IS SET SYNCHRONOUSLY, which is what makes the ordering
 * safe. Both this entry and the live partial's are `type="module"` and so both
 * defer, running in document order — the layout prints this one above
 * `@stack('scripts')`, so live.js finds the instance already there and never
 * has to depend on the event. The event is emitted anyway, for a consumer that
 * loads before this file does.
 *
 * ⚠️ NOTHING HERE DECIDES WHO MAY LISTEN. Every subscription is authorised by
 * routes/channels.php against TaskAccessService, over the reader's own session.
 * The config below is a host and a public app key; it grants nothing.
 */
import Echo from 'laravel-echo';
import Pusher from 'pusher-js';

// ⚠️ REQUIRED, AND ITS ABSENCE IS A RUNTIME ERROR RATHER THAN A BUILD ONE.
// Echo's reverb connector reads `Pusher` off the window — the Pusher protocol
// is what Reverb speaks — so a page that omits this throws on construction
// with a message about Pusher and nothing about Echo.
window.Pusher = Pusher;

/**
 * ⚠️ ABSENT IS THE NORMAL STATE, NOT A FAULT. The partial only prints
 * `window.reverbConfig` when a host a BROWSER can reach has been configured —
 * see App\Services\Broadcasting\ReverbClientConfig, which answers null in
 * development and on any instance that has never set Reverb up. Without it
 * there is no socket and every screen behaves exactly as it did before live
 * updates existed: it draws what the server sent and waits for a reload.
 */
var config = window.reverbConfig;

if (config && config.wsHost) {
    window.echo = new Echo({
        broadcaster: 'reverb',
        key: config.key,
        wsHost: config.wsHost,
        wsPort: config.wsPort,
        wssPort: config.wssPort,
        forceTLS: !!config.forceTLS,
        enabledTransports: config.enabledTransports || ['ws', 'wss'],
        authEndpoint: config.authEndpoint,
        // ⚠️ OFF BECAUSE THE STATS ENDPOINT IS PUSHER'S, not this instance's.
        // Left on, every page opens a connection to a third party to report on
        // a socket that never leaves the customer's own domain.
        disableStats: true,
        enableStats: false
    });

    /**
     * Say so once the socket is actually up.
     *
     * ⚠️ THE FLAG IS WHAT THE LISTENER CHECKS. live.js refuses an event whose
     * `detail.connected` is not true, so a disconnect must not be announced
     * with the same shape as a connect — a module that subscribed on a dead
     * socket would sit there hearing nothing with no way to tell.
     */
    window.echo.connector.pusher.connection.bind('connected', function () {
        document.dispatchEvent(new CustomEvent('admin:realtime', {
            detail: { connected: true }
        }));
    });
}
