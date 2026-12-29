<?php

namespace App\Services\Broadcasting;

use RuntimeException;

/**
 * The Reverb app id / key / secret, with the public development literals
 * allowed ONLY under `local` and `testing`.
 *
 * ⚠️ THE SECRET IS THE WHOLE OF PRIVATE-CHANNEL AUTH. Reverb accepts a private
 * subscription when HMAC(secret, socket_id:channel) matches; it never calls
 * back into routes/channels.php. With `sentient-os-secret` (committed to this
 * repository) anyone can sign a subscription to any space. So outside local and
 * testing, a missing or default value refuses loudly — the app and the daemon
 * both read this through config/, so neither boots on the public literals.
 * Read by config/reverb.php and config/broadcasting.php, which run at every
 * boot: an unset secret is a refusal to start, not a quiet fallback.
 */
final class ReverbCredentials
{
    private const DEV = [
        'key' => 'sentient-os-key',
        'secret' => 'sentient-os-secret',
        'app_id' => 'sentient-os',
    ];

    /**
     * @return array{key: string, secret: string, app_id: string}
     */
    public static function resolve(): array
    {
        $dev = in_array(env('APP_ENV', 'production'), ['local', 'testing'], true);
        // Only a Reverb deployment needs them; `log`/`null` run no socket.
        $needed = ! $dev && env('BROADCAST_CONNECTION', 'reverb') === 'reverb';

        $out = [];

        foreach ([
            'key' => 'REVERB_APP_KEY',
            'secret' => 'REVERB_APP_SECRET',
            'app_id' => 'REVERB_APP_ID',
        ] as $field => $var) {
            $value = env($var);

            if ($value === null || $value === '') {
                $value = self::DEV[$field];
            }

            if ($needed && $field !== 'app_id' && $value === self::DEV[$field]) {
                throw new RuntimeException(
                    "{$var} is unset or still the public development default; "
                    . 'set a generated value (see .env.example) before running Reverb outside local/testing.'
                );
            }

            $out[$field] = (string) $value;
        }

        return $out;
    }
}
