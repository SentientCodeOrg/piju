<?php

namespace Tests\Tasks;

use App\Services\Links\LinkTarget;
use Illuminate\Support\Facades\Http;
use Tests\TestCase;

/**
 * {@see LinkTarget::get()} over a REAL socket: `Http::fake()` never reaches
 * curl, so it cannot see whether the pin applied or the transfer stopped.
 *
 * ⚠️ THE HOST DOES NOT RESOLVE. Reaching the local server at all is the proof
 * that `CURLOPT_RESOLVE` was honoured — `'stream' => true` would ignore it.
 *
 * @package Tests\Tasks
 */
final class LinkTargetFetchTest extends TestCase
{
    /** @var resource|null */
    private $server = null;

    private string $router = '';

    protected function tearDown(): void
    {
        if (is_resource($this->server)) {
            proc_terminate($this->server);
            proc_close($this->server);
        }

        if ($this->router !== '') {
            @unlink($this->router);
        }

        parent::tearDown();
    }

    public function test_the_fetch_is_pinned_and_stops_at_the_cap(): void
    {
        $port = $this->serve('<?php header("Content-Type: text/html"); for ($i = 0; $i < 200; $i++) { echo str_repeat("x", 8192); flush(); usleep(20000); }');
        $started = microtime(true);

        [$response, $body] = (new LinkTarget("http://pinned.invalid:$port/", 'pinned.invalid', '127.0.0.1', $port))
            ->get(Http::connectTimeout(2)->timeout(10), 100);

        $this->assertSame(200, $response->status());
        $this->assertSame(101, strlen($body), 'cap + 1, so a caller can tell there was more');
        $this->assertLessThan(2.0, microtime(true) - $started, 'curl stopped at the cap, not after 1.6 MB');
    }

    private function serve(string $script): int
    {
        $this->router = (string) tempnam(sys_get_temp_dir(), 'piju-router');
        file_put_contents($this->router, $script);

        $probe = stream_socket_server('tcp://127.0.0.1:0');
        $port = (int) parse_url('tcp://' . stream_socket_get_name($probe, false), PHP_URL_PORT);
        fclose($probe);

        $this->server = proc_open([PHP_BINARY, '-S', "127.0.0.1:$port", $this->router], [1 => ['file', '/dev/null', 'w'], 2 => ['file', '/dev/null', 'w']], $pipes);

        for ($i = 0; $i < 50 && @fsockopen('127.0.0.1', $port) === false; $i++) {
            usleep(50000);
        }

        return $port;
    }
}
