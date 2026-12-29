<?php

namespace Tests\Feature\Mcp;

use App\Mcp\Tools\ImportNote;
use App\Models\Note;
use App\Models\User;
use App\Services\Api\DeviceTokens;
use App\Services\Links\LinkTarget;
use App\Services\NoteImport;
use App\Services\TaskAccessService;
use App\Services\TaskSpaceService;
use App\Services\TaskNotifier;
use Illuminate\Testing\TestResponse;
use Tests\Concerns\BuildsTaskSchema;
use Tests\TestCase;

/**
 * `import_note` over HTTP. The URL path runs over a REAL local socket
 * ({@see \Tests\Tasks\LinkTargetFetchTest}): the guard rightly refuses
 * 127.0.0.1, so those cases bind a subclass whose only change is `target()`.
 *
 * @package Tests\Feature\Mcp
 */
final class McpImportNoteTest extends TestCase
{
    use BuildsTaskSchema;

    private User $person;
    private int $space;
    private TaskAccessService $access;
    private TaskSpaceService $spaces;

    /** @var resource|null */
    private $server = null;
    private string $router = '';

    protected function setUp(): void
    {
        parent::setUp();
        $this->buildSchema();
        $this->access = app(TaskAccessService::class);
        $this->spaces = new TaskSpaceService($this->access, new TaskNotifier($this->access));
        $this->person = $this->admin('import-owner');
        $this->access->flush();
        $this->space = (int) $this->spaces->create(['name' => 'Gala'], (int) $this->person->id)->id;
        $this->access->flush();
    }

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

    private function invoke(User $user, array $arguments): TestResponse
    {
        $this->app['auth']->forgetGuards();
        $this->access->flush();

        return $this->postJson('/api/mcp', [
            'jsonrpc' => '2.0', 'id' => 1, 'method' => 'tools/call',
            'params' => ['name' => 'import_note', 'arguments' => (object) $arguments],
        ], ['Authorization' => 'Bearer ' . $user->createToken('agent', [DeviceTokens::MCP])->plainTextToken]);
    }

    /** @return array<string, mixed> */
    private function ok(array $arguments): array
    {
        $r = $this->invoke($this->person, $arguments + ['space_id' => $this->space])->assertOk();
        $this->assertFalse((bool) $r->json('result.isError'), (string) $r->json('result.content.0.text'));

        return $r->json('result.structuredContent');
    }

    private function refused(array $arguments, ?User $as = null): string
    {
        $r = $this->invoke($as ?? $this->person, $arguments + ['space_id' => $this->space])->assertOk();
        $this->assertTrue((bool) $r->json('result.isError'), (string) $r->json('result.content.0.text'));

        return (string) $r->json('result.content.0.text');
    }

    private function b64(string $s): string
    {
        return base64_encode($s);
    }

    public function test_base64_markdown_becomes_a_note_titled_by_its_heading(): void
    {
        $out = $this->ok(['filename' => 'plan.md', 'content_base64' => $this->b64("# Gala plan\n\nBring ribbon.")]);

        $this->assertSame('Gala plan', $out['title']);
        $note = Note::findOrFail($out['note_id']);
        $this->assertSame('Bring ribbon.', trim($note->body));
        $this->assertStringStartsWith('mcp-', (string) $note->client_token);
    }

    public function test_title_override_and_filename_fallback(): void
    {
        $this->assertSame('Rota 2026', $this->ok(['filename' => 'Rota_2026.txt', 'content_base64' => $this->b64('hello')])['title']);
        $this->assertSame('Mine', $this->ok(['filename' => 'a.md', 'title' => 'Mine', 'content_base64' => $this->b64('hi')])['title']);
    }

    public function test_base64_docx(): void
    {
        $out = $this->ok(['filename' => 'rota.docx', 'content_base64' => $this->b64((string) file_get_contents(base_path('tests/fixtures/rota.docx')))]);

        $this->assertNotSame('', trim(Note::findOrFail($out['note_id'])->body));
    }

    public function test_bad_inputs_are_refused_and_write_nothing(): void
    {
        $ok = $this->b64('hello');

        $this->assertSame(__('api.mcp_import_format'), $this->refused(['filename' => 'a.exe', 'content_base64' => $ok]));
        $this->assertSame(__('api.mcp_import_format'), $this->refused(['content_base64' => $ok]));
        $this->assertSame(__('api.mcp_import_base64'), $this->refused(['filename' => 'a.md', 'content_base64' => 'not base64!!']));
        $this->assertSame(__('api.mcp_import_too_big'), $this->refused(['filename' => 'a.md', 'content_base64' => $this->b64(str_repeat('a', NoteImport::MAX_BYTES + 1))]));
        // Just over the pre-decode limit and NOT valid base64: only the length check before decoding says too_big.
        $this->assertSame(__('api.mcp_import_too_big'), $this->refused(['filename' => 'a.md', 'content_base64' => str_repeat('A', intdiv(NoteImport::MAX_BYTES * 4, 3) + 9) . '!']));
        $this->assertSame(__('api.mcp_import_source'), $this->refused(['filename' => 'a.md', 'content_base64' => $ok, 'url' => 'https://example.com/a.md']));
        $this->assertSame(__('api.mcp_import_source'), $this->refused(['filename' => 'a.md']));
        $this->assertSame(0, Note::count());
    }

    public function test_arguments_that_are_not_strings_are_refused_not_thrown(): void
    {
        foreach (['filename', 'url', 'content_base64'] as $field) {
            $r = $this->invoke($this->person, ['space_id' => $this->space, $field => ['x']])->assertOk();
            $this->assertTrue((bool) $r->json('result.isError'), $field);
            $this->assertStringNotContainsString('Array to string', (string) $r->json('result.content.0.text'), $field);
        }
    }

    public function test_control_characters_never_reach_the_title(): void
    {
        $this->assertSame('ab', $this->ok(['filename' => "a\u{0}b.md", 'content_base64' => $this->b64('hi')])['title']);
        $this->assertSame('ab', $this->ok(['filename' => 'ignored.md', 'content_base64' => $this->b64("# a\u{0}\u{200B}b\n\nhi")])['title']);

        $this->serveAt('<?php echo "hi";');
        $this->assertSame('ab', $this->ok(['url' => 'https://pinned.invalid/a%00b.md'])['title']);
    }

    public function test_line_wrapped_base64_is_accepted(): void
    {
        $out = $this->ok(['filename' => 'a.md', 'content_base64' => chunk_split($this->b64("# Wrapped\n\nbody"), 4, "\r\n")]);

        $this->assertSame('Wrapped', $out['title']);

        // A file at the 2 MB cap, wrapped at 76 columns, is past the raw length limit but not too big:
        // it reaches the note-length check instead.
        $wrapped = chunk_split($this->b64(str_repeat('a', NoteImport::MAX_BYTES)), 76, "\r\n");
        $this->assertSame(__('api.mcp_import_too_long', ['max' => 100000]), $this->refused(['filename' => 'a.md', 'content_base64' => $wrapped]));
    }

    public function test_an_import_over_the_note_limit_says_so(): void
    {
        $text = $this->refused(['filename' => 'big.md', 'content_base64' => $this->b64(str_repeat('a', 100001))]);

        $this->assertSame(__('api.mcp_import_too_long', ['max' => 100000]), $text);
        $this->assertSame(0, Note::count());
    }

    public function test_another_workspaces_space_is_not_found(): void
    {
        $stranger = $this->admin('import-stranger');
        $this->access->flush();

        $text = $this->refused(['filename' => 'a.md', 'content_base64' => $this->b64('hi')], $stranger);

        $this->assertStringContainsString(__('api.command_target_missing'), $text);
        $this->assertSame(0, Note::count());
    }

    public function test_the_guard_refuses_private_and_non_https_urls(): void
    {
        foreach (['https://127.0.0.1/a.md', 'https://169.254.169.254/a.md', 'http://example.com/a.md', 'https://db/a.md', 'file:///etc/passwd.md'] as $url) {
            $this->assertSame(__('api.mcp_import_url_refused'), $this->refused(['url' => $url]), $url);
        }
    }

    public function test_url_fetches_are_rate_limited_per_person(): void
    {
        for ($i = 0; $i < 20; $i++) {
            $this->refused(['url' => 'https://127.0.0.1/a.md']);
        }

        $this->assertSame(__('api.mcp_import_rate'), $this->refused(['url' => 'https://127.0.0.1/a.md']));

        // The key is the person: someone else's first call is refused by the guard, not by the limit.
        $other = $this->admin('import-other');
        $this->assertSame(__('api.mcp_import_url_refused'), $this->refused(['url' => 'https://127.0.0.1/a.md'], $other));
    }

    public function test_a_url_imports_with_its_basename_as_the_filename(): void
    {
        $this->serveAt('<?php echo "# From a link\n\nBody.";');

        $out = $this->ok(['url' => 'https://pinned.invalid/docs/Plan%20B.md']);

        $this->assertSame('From a link', $out['title']);
        $this->assertSame('Plan B', $this->ok(['url' => 'https://pinned.invalid/docs/Plan%20B.md', 'filename' => 'Plan_B.txt'])['title']);
    }

    public function test_a_url_with_no_supported_extension_non_200_or_oversize_is_refused(): void
    {
        // No server and the real guard: a fetch would be refused as unreachable, so `format` proves none was made.
        $this->assertSame(__('api.mcp_import_format'), $this->refused(['url' => 'https://pinned.invalid/download']));

        $this->serveAt('<?php http_response_code(404); echo "gone";');
        $this->assertSame(__('api.mcp_import_fetch_failed'), $this->refused(['url' => 'https://pinned.invalid/a.md']));

        // The Location is the test server's OWN port, where /b.md answers 200: a followed redirect would make a note.
        $this->serveAt('<?php if ($_SERVER["REQUEST_URI"] === "/b.md") { echo "# B\n\nx"; } else { http_response_code(302); header("Location: http://pinned.invalid:" . $_SERVER["SERVER_PORT"] . "/b.md"); }');
        $this->assertSame(__('api.mcp_import_fetch_failed'), $this->refused(['url' => 'https://pinned.invalid/a.md']));
        $this->assertSame(0, Note::count());

        $this->serveAt('<?php for ($i = 0; $i < 3; $i++) { echo str_repeat("x", 1024 * 1024); }');
        $this->assertSame(__('api.mcp_import_too_big'), $this->refused(['url' => 'https://pinned.invalid/a.md']));
        $this->assertSame(0, Note::count());
    }

    /** Serve `$script` locally and make the tool's `target()` reach it for `pinned.invalid`. */
    private function serveAt(string $script): void
    {
        if (is_resource($this->server)) {
            proc_terminate($this->server);
            proc_close($this->server);
        }

        $this->router = (string) tempnam(sys_get_temp_dir(), 'piju-router');
        file_put_contents($this->router, $script);

        $probe = stream_socket_server('tcp://127.0.0.1:0');
        $port = (int) parse_url('tcp://' . stream_socket_get_name($probe, false), PHP_URL_PORT);
        fclose($probe);

        $this->server = proc_open([PHP_BINARY, '-S', "127.0.0.1:$port", $this->router], [1 => ['file', '/dev/null', 'w'], 2 => ['file', '/dev/null', 'w']], $pipes);

        for ($i = 0; $i < 50 && @fsockopen('127.0.0.1', $port) === false; $i++) {
            usleep(50000);
        }

        $this->app->bind(ImportNote::class, fn () => new class ($port) extends ImportNote {
            public function __construct(private int $port)
            {
            }

            protected function target(string $url): LinkTarget
            {
                // The path is kept; `http` and the local port are the test server's.
                return new LinkTarget('http://pinned.invalid:' . $this->port . (string) parse_url($url, PHP_URL_PATH), 'pinned.invalid', '127.0.0.1', $this->port);
            }
        });
    }
}
