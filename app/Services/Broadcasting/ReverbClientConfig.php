<?php
/**
 * Reverb Client Configuration
 *
 * Builds the `window.reverbConfig` payload that the layout prints and
 * resources/js/pages/layouts-realtime.js hands to Laravel Echo, so a board
 * moves under the people reading it instead of waiting for a reload.
 *
 * ⚠️ THE BELL THIS ONCE FED DOES NOT EXIST HERE. The comments below still
 * describe "keep polling" as the fallback, and in this application the
 * fallback is simply no live updates — which is what every screen did before
 * the socket was wired, and is why a missing host is not an error.
 *
 * @package App\Services\Broadcasting
 */

namespace App\Services\Broadcasting;

use App\Support\Settings;

class ReverbClientConfig
{
    /**
     * Build the browser-side Reverb connection settings.
     *
     * Returns null — meaning "keep polling" — unless a WebSocket host has been
     * set explicitly, either in the maintenance Reverb page (database) or in
     * the environment. The host deliberately has no default: config/reverb.php
     * falls back to 127.0.0.1:8080, which is where the daemon listens *inside
     * the container* and is not an address any browser can reach. Emitting it
     * anyway would put a connection attempt on every admin page that can only
     * time out, and each timeout costs the bell its live updates until the
     * error fires and polling restarts.
     *
     * The database is read first because that is what the maintenance Reverb
     * page writes; the environment is the fallback for instances configured
     * before that page existed.
     *
     * @return array<string, mixed>|null
     */
    public function forBrowser(): ?array
    {
        $host = $this->setting('reverb_host', 'host');

        if ($host === '' || $host === null) {
            return null;
        }

        $port = (int) ($this->setting('reverb_port', 'port') ?: 8080);
        $scheme = $this->setting('reverb_scheme', 'scheme') ?: 'http';

        return [
            'key' => $this->setting('reverb_app_key', 'key') ?: config('reverb.apps.apps.0.key'),
            'wsHost' => $host,
            'wsPort' => $port,
            'wssPort' => $port,
            'forceTLS' => $scheme === 'https',
            'enabledTransports' => ['ws', 'wss'],
            // ⚠️ LARAVEL'S OWN ENDPOINT, NOT SENTIENT OS'S. This said
            // `/admin/api/broadcasting/auth` — the route
            // `DashboardController::broadcastingAuth()` served there, which
            // this application never had. `withBroadcasting()` in
            // bootstrap/app.php registers `/broadcasting/auth`, and
            // routes/channels.php is what answers on it. A wrong path here is
            // a 404 per channel and no live updates, reported by Echo as an
            // auth failure rather than as a missing route.
            'authEndpoint' => '/broadcasting/auth',
        ];
    }

    /**
     * Read a setting from the database, falling back to the environment.
     *
     * {@see Settings::get()} returns null when there is no settings table at all
     * (unit tests, a fresh install), which is the same answer as "unset" here.
     *
     * The environment half reads config('reverb.env.*'), never env()/getenv()
     * directly — that block is defined without defaults precisely so "unset"
     * still arrives here as null and forBrowser() can answer "keep polling".
     *
     * @param string $key Settings table key
     * @param string $envKey Key under config('reverb.env')
     * @return string|null Trimmed value, or null when neither source has one
     */
    private function setting(string $key, string $envKey): ?string
    {
        $value = Settings::get($key);

        if ($value === null || trim((string) $value) === '') {
            $value = config('reverb.env.' . $envKey);
        }

        if ($value === false || $value === null) {
            return null;
        }

        $value = trim((string) $value);

        return $value === '' ? null : $value;
    }
}
