<?php

namespace Tests\Feature\System;

use App\Services\System\AccountRecord;
use App\Services\System\RuntimeHealth;
use App\Support\Tenancy\Reporting;
use Illuminate\Support\Facades\DB;
use Tests\TestCase;

/**
 * The seams the MCP system tools read: RuntimeHealth, and the user filter
 * moved out of SystemUsersController.
 */
class RuntimeHealthTest extends TestCase
{
    public function test_a_closed_redis_port_is_down_and_fast(): void
    {
        // Port 1 on loopback refuses at once; the bound is what matters.
        config(['database.redis.default.host' => '127.0.0.1', 'database.redis.default.port' => 1]);

        $start = microtime(true);

        $this->assertFalse(RuntimeHealth::redisUp());
        $this->assertLessThan(2.0, microtime(true) - $start);
    }

    public function test_an_unroutable_redis_host_gives_up_inside_two_seconds(): void
    {
        // 10.255.255.1 swallows SYNs: this is the dead-host case the 1 s timeout exists for.
        config(['database.redis.default.host' => '10.255.255.1', 'database.redis.default.port' => 6379]);

        $start = microtime(true);

        $this->assertFalse(RuntimeHealth::redisUp());
        $this->assertLessThan(2.0, microtime(true) - $start);
    }

    public function test_it_probes_the_queues_connection_and_a_tls_endpoint_is_unknown_not_a_hang(): void
    {
        // `default` is not the queue's connection here: only `queuer` (a closed port) decides.
        config([
            'queue.connections.redis.connection' => 'queuer',
            'database.redis.default' => ['host' => '10.255.255.1', 'port' => 6379],
            'database.redis.queuer' => ['host' => '127.0.0.1', 'port' => 1],
        ]);
        $this->assertFalse(RuntimeHealth::redisUp());

        $start = microtime(true);
        config(['database.redis.queuer' => ['url' => 'rediss://10.255.255.1:6380']]);
        $this->assertNull(RuntimeHealth::redisUp());
        config(['database.redis.queuer' => ['host' => '10.255.255.1', 'scheme' => 'tls']]);
        $this->assertNull(RuntimeHealth::redisUp());
        $this->assertLessThan(1.0, microtime(true) - $start);

        // A plain url overrides host and port.
        config(['database.redis.queuer' => ['url' => 'redis://127.0.0.1:1', 'host' => '10.255.255.1']]);
        $this->assertFalse(RuntimeHealth::redisUp());
    }

    public function test_read_has_the_documented_shape_and_no_secrets(): void
    {
        config(['database.redis.default.port' => 1]);

        $data = RuntimeHealth::read();

        $this->assertSame(
            ['php', 'laravel', 'postgres', 'env', 'debug', 'queue_driver', 'cache_driver', 'deployed_at', 'migrations', 'database', 'storage', 'redis'],
            array_keys($data)
        );
        $this->assertSame(PHP_VERSION, $data['php']);
        $this->assertMatchesRegularExpression('/^\d+(\.\d+)?/', $data['postgres']);
        $this->assertIsInt($data['migrations']['pending']);
        $this->assertLessThanOrEqual(20, count($data['migrations']['names']));
        $this->assertGreaterThan(0, $data['database']['bytes']);
        $this->assertLessThanOrEqual(10, count($data['database']['tables']));
        $this->assertSame(['name', 'bytes', 'rows_estimate'], array_keys($data['database']['tables'][0]));
        $this->assertGreaterThan(0, $data['storage']['total_bytes']);
        $this->assertSame(['ok' => false], $data['redis']);

        $json = json_encode($data);
        $this->assertStringNotContainsString((string) config('app.key'), $json);
        $this->assertStringNotContainsString((string) config('database.connections.pgsql.password'), $json);
    }

    public function test_a_failing_probe_is_null_not_a_message(): void
    {
        // The migrations repository reads the default connection; point it nowhere.
        config(['database.default' => 'nowhere']);

        $this->assertNull(RuntimeHealth::read()['migrations']);
    }

    /** The user filter, moved from SystemUsersController::show(). */
    public function test_where_matches_escapes_wildcards_and_matches_an_id(): void
    {
        DB::connection('pgsql_provisioning')->table('users')->insert([
            ['id' => 7101, 'name' => 'Ada', 'full_name' => 'Ada L', 'email' => 'ada@match.test', 'password' => 'x'],
            ['id' => 7102, 'name' => 'Bob', 'full_name' => 'Bob', 'email' => 'bob@match.test', 'password' => 'x'],
        ]);

        $ids = fn (string $q): array => AccountRecord::whereMatches(
            DB::connection(Reporting::CONNECTION)->table('users as u')->whereIn('u.id', [7101, 7102]),
            $q
        )->orderBy('u.id')->pluck('u.id')->map(fn ($i) => (int) $i)->all();

        $this->assertSame([7101, 7102], $ids(''));
        $this->assertSame([7101], $ids('ADA@'));
        $this->assertSame([7102], $ids('7102'));
        $this->assertSame([], $ids('%'), 'a wildcard is a literal');
        $this->assertSame([], $ids('_'));
    }
}
