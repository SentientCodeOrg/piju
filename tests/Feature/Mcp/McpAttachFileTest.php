<?php

namespace Tests\Feature\Mcp;

use App\Mcp\Tools\AttachFile;
use App\Models\Attachment;
use App\Models\Note;
use App\Models\Space;
use App\Models\SpaceMember;
use App\Models\Task;
use App\Models\User;
use App\Services\Api\DeviceTokens;
use App\Services\Links\LinkTarget;
use App\Services\TaskAccessDenied;
use App\Services\TaskAccessService;
use App\Services\TaskAttachmentService;
use App\Services\TaskEventRecorder;
use App\Services\TaskNoteService;
use App\Services\TaskNotifier;
use App\Services\TaskService;
use App\Services\TaskSpaceService;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\RateLimiter;
use Illuminate\Support\Facades\Storage;
use RuntimeException;
use Illuminate\Testing\TestResponse;
use Tests\Concerns\BuildsTaskSchema;
use Tests\TestCase;

/**
 * `attach_file` over HTTP. The URL path runs over a REAL local socket, as in
 * {@see McpImportNoteTest}: the guard rightly refuses 127.0.0.1, so those cases
 * bind a subclass whose only change is `target()`.
 *
 * @package Tests\Feature\Mcp
 */
final class McpAttachFileTest extends TestCase
{
    use BuildsTaskSchema;

    private User $person;
    private int $space;
    private int $taskId;
    private int $noteId;
    private TaskAccessService $access;
    private TaskSpaceService $spaces;

    /** @var resource|null */
    private $server = null;
    private string $router = '';

    protected function setUp(): void
    {
        parent::setUp();
        $this->buildSchema();
        Storage::fake('local');
        $this->access = app(TaskAccessService::class);
        $this->spaces = new TaskSpaceService($this->access, new TaskNotifier($this->access));
        $this->person = $this->admin('attach-owner');
        $this->access->flush();
        $this->space = (int) $this->spaces->create(['name' => 'Gala'], (int) $this->person->id)->id;
        $this->access->flush();
        $this->taskId = (int) (new TaskService($this->access, new TaskEventRecorder(), new TaskNotifier($this->access)))
            ->create($this->space, ['title' => 'Receipt'], (int) $this->person->id)->id;
        $this->noteId = (int) app(TaskNoteService::class)->create($this->space, ['title' => 'N', 'body' => ''], (int) $this->person->id)->id;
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

    private function invoke(User $user, array $arguments, string $tool = 'attach_file'): TestResponse
    {
        $this->app['auth']->forgetGuards();
        $this->access->flush();

        return $this->postJson('/api/mcp', [
            'jsonrpc' => '2.0', 'id' => 1, 'method' => 'tools/call',
            'params' => ['name' => $tool, 'arguments' => (object) $arguments],
        ], ['Authorization' => 'Bearer ' . $user->createToken('agent', [DeviceTokens::MCP])->plainTextToken]);
    }

    /** @return array<string, mixed> */
    private function ok(array $arguments): array
    {
        $r = $this->invoke($this->person, $arguments + ['task_id' => $this->taskId])->assertOk();
        $this->assertFalse((bool) $r->json('result.isError'), (string) $r->json('result.content.0.text'));

        return $r->json('result.structuredContent');
    }

    /** Refused, exactly as sent unless `$as` is given (then the target is defaulted to the task too). */
    private function refused(array $arguments, ?User $as = null, bool $defaultTarget = true): string
    {
        $r = $this->invoke($as ?? $this->person, $defaultTarget ? $arguments + ['task_id' => $this->taskId] : $arguments)->assertOk();
        $this->assertTrue((bool) $r->json('result.isError'), (string) $r->json('result.content.0.text'));

        return (string) $r->json('result.content.0.text');
    }

    private function b64(string $s): string
    {
        return base64_encode($s);
    }

    private function viewer(): User
    {
        $viewer = $this->admin('attach-viewer');
        $this->spaces->addMember(Space::find($this->space), (int) $viewer->id, SpaceMember::ROLE_VIEWER, (int) $this->person->id);
        $this->access->flush();

        return $viewer;
    }

    /** A second person who CAN see and edit the task. */
    private function teammate(): User
    {
        $mate = $this->admin('attach-mate');
        $this->spaces->addMember(Space::find($this->space), (int) $mate->id, SpaceMember::ROLE_EDITOR, (int) $this->person->id);
        $this->access->flush();

        return $mate;
    }

    /** @return list<string> */
    private function temps(): array
    {
        return glob(sys_get_temp_dir() . '/piju-attach*') ?: [];
    }

    private function cap(): int
    {
        return (int) config('tasks.attachment_max_mb') * 1024 * 1024;
    }

    public function test_base64_to_a_task_is_stored_and_visible(): void
    {
        $before = glob(sys_get_temp_dir() . '/piju-attach*');
        $out = $this->ok(['filename' => 'receipt.pdf', 'content_base64' => $this->b64('%PDF-1 hello')]);

        $this->assertSame(['attachment_id', 'task_id', 'filename', 'size_bytes'], array_keys($out));
        $this->assertSame($this->taskId, $out['task_id']);
        $this->assertSame('receipt.pdf', $out['filename']);
        $this->assertSame(12, $out['size_bytes']);

        $row = Attachment::findOrFail($out['attachment_id']);
        $this->assertSame($this->taskId, (int) $row->task_id);
        $this->assertSame('%PDF-1 hello', Storage::disk('local')->get($row->storage_path));
        $this->assertNotNull(Attachment::query()->visibleTo((int) $this->person->id)->find($row->id));
        // The temp file is always removed.
        $this->assertSame($before, glob(sys_get_temp_dir() . '/piju-attach*'));
    }

    public function test_no_temp_file_survives_a_failure(): void
    {
        $before = $this->temps();
        $viewer = $this->viewer();

        $this->refused(['filename' => 'a.txt', 'content_base64' => $this->b64('x')], $viewer);
        $this->refused(['filename' => 'a.txt', 'content_base64' => 'not base64!!']);
        $this->refused(['filename' => 'a.exe', 'content_base64' => $this->b64('x')]);
        $this->refused(['url' => 'https://127.0.0.1/a.txt']);

        $this->serveAt('<?php http_response_code(404); echo "gone";');
        $this->refused(['url' => 'https://pinned.invalid/a.txt']);

        config(['tasks.attachment_max_mb' => 1]);
        $this->serveAt('<?php for ($i = 0; $i < 3; $i++) { echo str_repeat("x", 1024 * 1024); }');
        $this->refused(['url' => 'https://pinned.invalid/a.txt']);

        // The service itself refuses, after the file exists on disk.
        $this->partialMock(TaskAttachmentService::class, fn ($m) => $m->shouldReceive('store')->andThrow(new RuntimeException('Attachments of type .x are not allowed.')));
        $this->assertSame(__('api.attachment_refused'), $this->refused(['filename' => 'a.txt', 'content_base64' => $this->b64('x')]));

        $this->assertSame($before, $this->temps());
    }

    public function test_a_trailing_unicode_space_does_not_hide_a_blocked_extension(): void
    {
        foreach (["evil.exe\u{A0}", "evil.php\u{3000}", "evil.exe "] as $name) {
            $this->assertSame(__('api.mcp_attach_blocked'), $this->refused(['filename' => $name, 'content_base64' => $this->b64('MZ')]), $name);
        }

        $this->assertSame(0, Attachment::count());
    }

    public function test_base64_is_strict_and_a_multi_chunk_file_round_trips(): void
    {
        foreach (['QUJD!!', 'QUJD=', 'QU=JD', 'QUJDR'] as $bad) {
            $this->assertSame(__('api.mcp_import_base64'), $this->refused(['filename' => 'a.txt', 'content_base64' => $bad]), $bad);
        }

        // Unpadded and wrapped, both fine; and 2.5 MB crosses the 1 MiB decode chunks.
        $this->assertSame(2, $this->ok(['filename' => 'a.txt', 'content_base64' => 'QUI'])['size_bytes']);
        $big = random_bytes(2_500_001);
        $out = $this->ok(['filename' => 'big.bin', 'content_base64' => chunk_split($this->b64($big), 76, "\n")]);
        $this->assertSame(2_500_001, $out['size_bytes']);
        $this->assertSame(md5($big), md5(Storage::disk('local')->get(Attachment::findOrFail($out['attachment_id'])->storage_path)));
    }

    public function test_base64_to_a_note_is_stored_and_visible(): void
    {
        $out = $this->ok(['filename' => "dir/pic\u{0}ture.png", 'content_base64' => chunk_split($this->b64('png-bytes'), 4, "\r\n"), 'note_id' => $this->noteId, 'task_id' => null]);

        $this->assertSame(['attachment_id', 'note_id', 'filename', 'size_bytes'], array_keys($out));
        $this->assertSame('picture.png', $out['filename']);

        $row = Attachment::findOrFail($out['attachment_id']);
        $this->assertSame($this->noteId, (int) $row->note_id);
        $this->assertStringStartsWith('notes/' . $this->noteId . '/', $row->storage_path);
        $this->assertSame('png-bytes', Storage::disk('local')->get($row->storage_path));
        $this->assertNotNull(Attachment::query()->visibleTo((int) $this->person->id)->find($row->id));
    }

    public function test_a_blocked_extension_on_any_segment_is_refused_and_stores_nothing(): void
    {
        $text = $this->refused(['filename' => 'x.pdf.exe', 'content_base64' => $this->b64('MZ')]);

        $this->assertSame(__('api.mcp_attach_blocked'), $text);
        $this->assertSame(__('api.mcp_attach_name'), $this->refused(['content_base64' => $this->b64('x')]));
        $this->assertSame(0, Attachment::count());
    }

    public function test_a_blocked_name_is_refused_before_any_fetch(): void
    {
        // No server and the real guard: a fetch would say "refused address", so `blocked` proves none was made.
        $this->assertSame(__('api.mcp_attach_blocked'), $this->refused(['url' => 'https://pinned.invalid/setup.exe']));
        $this->assertSame(__('api.mcp_attach_name'), $this->refused(['url' => 'https://pinned.invalid/']));
    }

    public function test_over_the_limit_is_refused_before_decoding(): void
    {
        config(['tasks.attachment_max_mb' => 1]);
        $tooBig = __('api.mcp_attach_too_big', ['max' => 1]);

        $this->assertSame($tooBig, $this->refused(['filename' => 'a.txt', 'content_base64' => $this->b64(str_repeat('a', 1024 * 1024 + 1))]));
        // Over the pre-decode limit and NOT valid base64: only the length check, before decoding, says too big.
        $this->assertSame($tooBig, $this->refused(['filename' => 'a.txt', 'content_base64' => str_repeat('A', intdiv(1024 * 1024 * 4, 3) + 9) . '!']));
        $this->assertSame(0, Attachment::count());

        // Exactly the limit goes through.
        $this->ok(['filename' => 'a.txt', 'content_base64' => $this->b64(str_repeat('a', 1024 * 1024))]);
        $this->assertSame(1, Attachment::count());
    }

    public function test_bad_base64_and_bad_argument_combinations(): void
    {
        $ok = $this->b64('hello');

        $this->assertSame(__('api.mcp_import_base64'), $this->refused(['filename' => 'a.txt', 'content_base64' => 'not base64!!']));
        $this->assertSame(__('api.mcp_attach_target'), $this->refused(['filename' => 'a.txt', 'content_base64' => $ok, 'note_id' => $this->noteId]));
        $this->assertSame(__('api.mcp_attach_target'), $this->refused(['filename' => 'a.txt', 'content_base64' => $ok], null, false));
        $this->assertSame(__('api.mcp_import_source'), $this->refused(['filename' => 'a.txt', 'content_base64' => $ok, 'url' => 'https://example.com/a.txt']));
        $this->assertSame(__('api.mcp_import_source'), $this->refused(['filename' => 'a.txt']));
        $this->assertSame(0, Attachment::count());

        foreach (['task_id', 'filename', 'url', 'content_base64'] as $field) {
            $r = $this->invoke($this->person, ['task_id' => $this->taskId, $field => ['x']])->assertOk();
            $this->assertTrue((bool) $r->json('result.isError'), $field);
            $this->assertStringNotContainsString('Array to string', (string) $r->json('result.content.0.text'), $field);
        }
    }

    public function test_a_viewer_is_refused_with_the_role_sentence_not_the_service_text(): void
    {
        $viewer = $this->viewer();
        $file = ['filename' => 'a.txt', 'content_base64' => $this->b64('x')];

        $task = $this->refused($file, $viewer);
        $this->assertSame(TaskAccessDenied::needsRole($this->space, (int) $viewer->id, SpaceMember::ROLE_COMMENTER)->getMessage(), $task);

        $note = $this->refused($file + ['note_id' => $this->noteId, 'task_id' => null], $viewer);
        $this->assertSame(TaskAccessDenied::needsRole($this->space, (int) $viewer->id, SpaceMember::ROLE_EDITOR)->getMessage(), $note);
        $this->assertSame(0, Attachment::count());
    }

    public function test_a_viewer_is_refused_before_any_decode_or_fetch(): void
    {
        $viewer = $this->viewer();
        $role = TaskAccessDenied::needsRole($this->space, (int) $viewer->id, SpaceMember::ROLE_COMMENTER)->getMessage();

        // Invalid base64 would say "base64" and an https URL with no server would say "fetch failed"; the role comes first.
        $this->assertSame($role, $this->refused(['filename' => 'a.txt', 'content_base64' => 'not base64!!'], $viewer));
        $this->serveAt('<?php http_response_code(404);');
        $this->assertSame($role, $this->refused(['url' => 'https://pinned.invalid/a.txt'], $viewer));

        // No fetch was made, so none was spent: the viewer still has the whole minute budget.
        $this->assertFalse(RateLimiter::tooManyAttempts('mcp-import-url:' . $viewer->id, 1));
    }

    public function test_another_workspaces_task_or_note_is_not_found(): void
    {
        $stranger = $this->admin('attach-stranger');
        $this->access->flush();
        $file = ['filename' => 'a.txt', 'content_base64' => $this->b64('x')];

        $this->assertSame(__('api.command_target_missing'), $this->refused($file, $stranger));
        $this->assertSame(__('api.command_target_missing'), $this->refused($file + ['note_id' => $this->noteId, 'task_id' => null], $stranger));
        $this->assertSame(__('api.command_target_missing'), $this->refused($file + ['task_id' => 999999]));
        $this->assertSame(0, Attachment::count());
    }

    public function test_the_guard_refuses_private_and_non_https_urls(): void
    {
        foreach (['https://127.0.0.1/a.txt', 'https://169.254.169.254/a.txt', 'http://example.com/a.txt', 'https://db/a.txt', 'file:///etc/passwd.txt'] as $url) {
            $this->assertSame(__('api.mcp_import_url_refused'), $this->refused(['url' => $url]), $url);
        }
    }

    public function test_url_fetches_are_rate_limited_per_person(): void
    {
        $mate = $this->teammate();

        for ($i = 0; $i < 20; $i++) {
            $this->refused(['url' => 'https://127.0.0.1/a.txt']);
        }

        $this->assertSame(__('api.mcp_import_rate'), $this->refused(['url' => 'https://127.0.0.1/a.txt']));

        // Someone else who can see the same task still has a budget of their own: the guard answers, not the limiter.
        $this->assertSame(__('api.mcp_import_url_refused'), $this->refused(['url' => 'https://127.0.0.1/a.txt'], $mate));
    }

    public function test_the_fetch_budget_is_shared_with_import_note(): void
    {
        for ($i = 0; $i < 20; $i++) {
            $r = $this->invoke($this->person, ['space_id' => $this->space, 'url' => 'https://127.0.0.1/a.md'], 'import_note')->assertOk();
            $this->assertSame(__('api.mcp_import_url_refused'), (string) $r->json('result.content.0.text'));
        }

        $this->assertSame(__('api.mcp_import_rate'), $this->refused(['url' => 'https://127.0.0.1/a.txt']));
    }

    public function test_at_most_two_fetches_are_in_flight_per_person(): void
    {
        $held = [Cache::lock('mcp-fetch:' . $this->person->id . ':0', 60), Cache::lock('mcp-fetch:' . $this->person->id . ':1', 60)];
        array_map(fn ($l) => $this->assertTrue($l->get()), $held);
        $this->serveAt('<?php echo "x";');

        $this->assertSame(__('api.mcp_import_rate'), $this->refused(['url' => 'https://pinned.invalid/a.txt']));

        $held[1]->release();
        $this->assertSame(1, $this->ok(['url' => 'https://pinned.invalid/a.txt'])['size_bytes']);
        // The fetch released its own slot.
        $this->assertTrue(Cache::lock('mcp-fetch:' . $this->person->id . ':1', 60)->get());
    }

    public function test_a_url_is_attached_with_its_basename_and_a_filename_overrides_it(): void
    {
        $this->serveAt('<?php echo "from a link";');

        $out = $this->ok(['url' => 'https://pinned.invalid/docs/Plan%20B.txt']);
        $this->assertSame('Plan B.txt', $out['filename']);
        $this->assertSame(11, $out['size_bytes']);
        $this->assertSame('Mine.txt', $this->ok(['url' => 'https://pinned.invalid/docs/Plan.txt', 'filename' => 'Mine.txt'])['filename']);
    }

    public function test_a_url_non_200_redirect_or_oversize_is_refused(): void
    {
        $this->serveAt('<?php http_response_code(404); echo "gone";');
        $this->assertSame(__('api.mcp_import_fetch_failed'), $this->refused(['url' => 'https://pinned.invalid/a.txt']));

        $this->serveAt('<?php if ($_SERVER["REQUEST_URI"] === "/b.txt") { echo "x"; } else { http_response_code(302); header("Location: http://pinned.invalid:" . $_SERVER["SERVER_PORT"] . "/b.txt"); }');
        $this->assertSame(__('api.mcp_import_fetch_failed'), $this->refused(['url' => 'https://pinned.invalid/a.txt']));

        config(['tasks.attachment_max_mb' => 1]);
        $this->serveAt('<?php for ($i = 0; $i < 3; $i++) { echo str_repeat("x", 1024 * 1024); }');
        $this->assertSame(__('api.mcp_attach_too_big', ['max' => 1]), $this->refused(['url' => 'https://pinned.invalid/a.txt']));
        $this->assertSame(0, Attachment::count());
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

        $this->app->bind(AttachFile::class, fn () => new class ($port) extends AttachFile {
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
