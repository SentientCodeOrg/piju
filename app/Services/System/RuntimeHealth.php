<?php

namespace App\Services\System;

use App\Support\Tenancy\Reporting;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Throwable;

/**
 * Versions, migrations, sizes and whether Redis answers.
 *
 * ⚠️ EACH PROBE IS ITS OWN `try`, AND A FAILURE IS NULL — never the message,
 * which on a connection error carries the host, the user and sometimes the
 * password.
 *
 * ⚠️ REDIS GETS ITS OWN SOCKET WITH A ONE-SECOND TIMEOUT. `config/database.php`
 * sets none, so the framework's client waits `default_socket_timeout` (60 s) on
 * a dead host, and a `try` catches the failure without shortening the wait.
 */
final class RuntimeHealth
{
    private const TIMEOUT = 1.0;

    /**
     * @return array<string, mixed>
     */
    public static function read(): array
    {
        $db = DB::connection(Reporting::CONNECTION);

        return [
            'php' => PHP_VERSION,
            'laravel' => app()->version(),
            'postgres' => self::probe(fn () => explode(' ', (string) $db->selectOne('SHOW server_version')->server_version)[0]),
            'env' => (string) config('app.env'),
            'debug' => (bool) config('app.debug'),
            'queue_driver' => (string) config('queue.default'),
            'cache_driver' => (string) config('cache.default'),
            'deployed_at' => self::probe(function () {
                $at = filemtime(public_path('build/manifest.json'));

                return $at === false ? null : Carbon::createFromTimestamp($at)->toIso8601String();
            }),
            'migrations' => self::probe(function () {
                $migrator = app('migrator');
                $files = array_keys($migrator->getMigrationFiles(array_merge([database_path('migrations')], $migrator->paths())));
                $pending = array_values(array_diff($files, $migrator->getRepository()->getRan()));

                return ['pending' => count($pending), 'names' => array_slice($pending, 0, 20)];
            }),
            'database' => self::probe(fn () => [
                'bytes' => (int) $db->selectOne('select pg_database_size(current_database()) as b')->b,
                'tables' => array_map(static fn (object $t): array => [
                    'name' => (string) $t->name,
                    'bytes' => (int) $t->bytes,
                    'rows_estimate' => (int) $t->rows_estimate,
                ], $db->select(
                    'select relname as name, pg_total_relation_size(relid) as bytes, n_live_tup as rows_estimate
                     from pg_stat_user_tables order by 2 desc limit 10'
                )),
            ]),
            'storage' => self::probe(fn () => [
                'free_bytes' => (int) disk_free_space(storage_path()),
                'total_bytes' => (int) disk_total_space(storage_path()),
            ]),
            'redis' => ['ok' => self::redisUp()],
        ];
    }

    /**
     * Does the QUEUE's Redis answer PING within a second, connect and read both.
     *
     * ⚠️ THE QUEUE'S CONNECTION, NOT `default`, AND `url` WINS OVER `host`/`port`
     * as it does in the framework. A TLS or unix-socket endpoint cannot be
     * probed with a raw socket, so it answers NULL ("unknown"), never a hang
     * and never a false "down".
     */
    public static function redisUp(): ?bool
    {
        $c = (array) config('database.redis.' . config('queue.connections.redis.connection', 'default'));

        if (is_string($c['url'] ?? null) && $c['url'] !== '') {
            $parts = parse_url($c['url']) ?: [];
            $c = array_filter([
                'scheme' => $parts['scheme'] ?? null,
                'host' => $parts['host'] ?? null,
                'port' => $parts['port'] ?? null,
                'username' => isset($parts['user']) ? urldecode($parts['user']) : null,
                'password' => isset($parts['pass']) ? urldecode($parts['pass']) : null,
            ], static fn ($v): bool => $v !== null) + $c;
        }

        if (in_array(strtolower((string) ($c['scheme'] ?? 'tcp')), ['tls', 'ssl', 'rediss', 'unix'], true)) {
            return null;
        }

        $socket = null;

        try {
            $socket = @stream_socket_client(
                'tcp://' . ($c['host'] ?? '127.0.0.1') . ':' . ($c['port'] ?? 6379),
                $code,
                $message,
                self::TIMEOUT
            );

            if ($socket === false) {
                return false;
            }

            stream_set_timeout($socket, 1);

            $password = (string) ($c['password'] ?? '');
            $auth = $password === '' ? '' : self::command(array_filter(['AUTH', $c['username'] ?? null, $password]));

            fwrite($socket, $auth . self::command(['PING']));

            // One reply per command sent; the last is PING's.
            $reply = '';
            foreach ($password === '' ? [1] : [1, 2] as $_) {
                $reply = (string) fgets($socket);
            }

            return str_starts_with($reply, '+PONG');
        } catch (Throwable) {
            return false;
        } finally {
            if (is_resource($socket)) {
                fclose($socket);
            }
        }
    }

    /**
     * @param array<int, string> $parts
     */
    private static function command(array $parts): string
    {
        $out = '*' . count($parts) . "\r\n";

        foreach ($parts as $part) {
            $out .= '$' . strlen((string) $part) . "\r\n" . $part . "\r\n";
        }

        return $out;
    }

    private static function probe(callable $read): mixed
    {
        try {
            return $read();
        } catch (Throwable) {
            return null;
        }
    }
}
