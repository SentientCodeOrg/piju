<?php

namespace Tests\Feature\Mcp;

use App\Models\Attachment;
use App\Models\User;
use App\Services\Api\DeviceTokens;
use App\Services\TaskAccessService;
use App\Services\TaskEventRecorder;
use App\Services\TaskNoteService;
use App\Services\TaskNotifier;
use App\Services\TaskService;
use App\Services\TaskSpaceService;
use Illuminate\Support\Facades\Storage;
use Illuminate\Testing\TestResponse;
use Tests\Concerns\BuildsTaskSchema;
use Tests\TestCase;

/**
 * `get_attachment`, and the `attachments` list `get_task` and `get_note` hand it ids from.
 *
 * @package Tests\Feature\Mcp
 */
final class McpGetAttachmentTest extends TestCase
{
    use BuildsTaskSchema;

    /** A 1x1 transparent PNG. */
    private const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=';

    private User $person;
    private int $taskId;
    private int $noteId;
    private TaskAccessService $access;

    protected function setUp(): void
    {
        parent::setUp();
        $this->buildSchema();
        Storage::fake('local');
        $this->access = app(TaskAccessService::class);
        $spaces = new TaskSpaceService($this->access, new TaskNotifier($this->access));
        $this->person = $this->admin('read-owner');
        $this->access->flush();
        $space = (int) $spaces->create(['name' => 'Gala'], (int) $this->person->id)->id;
        $this->access->flush();
        $this->taskId = (int) (new TaskService($this->access, new TaskEventRecorder(), new TaskNotifier($this->access)))
            ->create($space, ['title' => 'Receipt'], (int) $this->person->id)->id;
        $this->noteId = (int) app(TaskNoteService::class)->create($space, ['title' => 'N', 'body' => ''], (int) $this->person->id)->id;
        $this->access->flush();
    }

    private function invoke(User $user, string $tool, array $arguments): TestResponse
    {
        $this->app['auth']->forgetGuards();
        $this->access->flush();

        return $this->postJson('/api/mcp', [
            'jsonrpc' => '2.0', 'id' => 1, 'method' => 'tools/call',
            'params' => ['name' => $tool, 'arguments' => (object) $arguments],
        ], ['Authorization' => 'Bearer ' . $user->createToken('agent', [DeviceTokens::MCP])->plainTextToken])->assertOk();
    }

    /** @return array<string, mixed> The whole `result`. */
    private function ok(string $tool, array $arguments, ?User $as = null): array
    {
        $r = $this->invoke($as ?? $this->person, $tool, $arguments);
        $this->assertFalse((bool) $r->json('result.isError'), (string) $r->json('result.content.0.text'));

        return $r->json('result');
    }

    private function attach(array $target, string $filename, string $bytes): int
    {
        return (int) $this->ok('attach_file', $target + ['filename' => $filename, 'content_base64' => base64_encode($bytes)])['structuredContent']['attachment_id'];
    }

    public function test_get_task_and_get_note_list_their_files(): void
    {
        $onTask = $this->attach(['task_id' => $this->taskId], 'a.txt', 'hello');
        $onNote = $this->attach(['note_id' => $this->noteId], 'b.csv', 'x,y');

        $task = $this->ok('get_task', ['task_id' => $this->taskId])['structuredContent'];
        $this->assertSame([['id' => $onTask, 'filename' => 'a.txt', 'mime_type' => Attachment::find($onTask)->mime_type, 'size_bytes' => 5]], $task['attachments']);

        $note = $this->ok('get_note', ['note_id' => $this->noteId])['structuredContent'];
        $this->assertSame([$onNote], array_column($note['attachments'], 'id'));
        $this->assertArrayNotHasKey('storage_path', $note['attachments'][0]);
    }

    public function test_text_comes_back_as_text(): void
    {
        $id = $this->attach(['task_id' => $this->taskId], 'notes.md', "# Hi\nthere");
        $result = $this->ok('get_attachment', ['attachment_id' => $id]);

        // Sent once: no structuredContent copy of the bytes.
        $this->assertArrayNotHasKey('structuredContent', $result);
        $this->assertSame('notes.md', json_decode($result['content'][0]['text'], true)['filename']);
        $this->assertSame("# Hi\nthere", $result['content'][1]['text']);
    }

    public function test_binary_comes_back_as_base64(): void
    {
        $bytes = "%PDF-1.4\n\x00\xff\xfe binary";
        $id = $this->attach(['note_id' => $this->noteId], 'r.pdf', $bytes);
        $result = $this->ok('get_attachment', ['attachment_id' => $id]);
        $out = json_decode($result['content'][0]['text'], true);

        $this->assertCount(1, $result['content']);
        $this->assertArrayNotHasKey('structuredContent', $result);
        $this->assertSame($bytes, base64_decode($out['content_base64'], true));
        $this->assertSame(strlen($bytes), $out['size_bytes']);
    }

    public function test_an_svg_is_not_sent_as_image_content(): void
    {
        $svg = '<svg xmlns="http://www.w3.org/2000/svg"/>';
        $id = $this->attach(['task_id' => $this->taskId], 'a.svg', $svg);
        $content = $this->ok('get_attachment', ['attachment_id' => $id])['content'];

        // Clients render only raster images; an SVG is markup.
        $this->assertSame(['text', 'text'], array_column($content, 'type'));
        $this->assertSame($svg, $content[1]['text']);
    }

    public function test_an_image_comes_back_as_image_content(): void
    {
        $id = $this->attach(['task_id' => $this->taskId], 'dot.png', base64_decode(self::PNG));
        $content = $this->ok('get_attachment', ['attachment_id' => $id])['content'];

        $this->assertSame('image', $content[1]['type']);
        $this->assertSame('image/png', $content[1]['mimeType']);
        $this->assertSame(self::PNG, $content[1]['data']);
        $this->assertSame('dot.png', json_decode($content[0]['text'], true)['filename']);
    }

    public function test_a_file_the_person_cannot_see_or_that_is_gone_is_not_found(): void
    {
        $id = $this->attach(['task_id' => $this->taskId], 'a.txt', 'secret');
        $stranger = $this->admin('read-stranger');

        $r = $this->invoke($stranger, 'get_attachment', ['attachment_id' => $id]);
        $this->assertTrue((bool) $r->json('result.isError'));
        $this->assertSame(__('api.command_target_missing'), $r->json('result.content.0.text'));
        $this->assertStringNotContainsString('secret', $r->getContent());

        $onNote = $this->attach(['note_id' => $this->noteId], 'n.txt', 'note secret');
        $r = $this->invoke($stranger, 'get_attachment', ['attachment_id' => $onNote]);
        $this->assertSame(__('api.command_target_missing'), $r->json('result.content.0.text'));
        $this->assertStringNotContainsString('note secret', $r->getContent());

        Storage::disk('local')->delete(Attachment::find($id)->storage_path);
        $r = $this->invoke($this->person, 'get_attachment', ['attachment_id' => $id]);
        $this->assertSame(__('api.command_target_missing'), $r->json('result.content.0.text'));
        // And get_task no longer offers it.
        $this->assertSame([], $this->ok('get_task', ['task_id' => $this->taskId])['structuredContent']['attachments']);
    }

    public function test_a_file_over_the_cap_is_refused(): void
    {
        $id = $this->attach(['task_id' => $this->taskId], 'big.bin', 'x');
        Storage::disk('local')->put(Attachment::find($id)->storage_path, str_repeat('x', 1024 * 1024 + 1));

        $r = $this->invoke($this->person, 'get_attachment', ['attachment_id' => $id]);
        $this->assertTrue((bool) $r->json('result.isError'));
        $this->assertSame(__('api.mcp_attachment_too_big', ['max' => 1, 'app' => config('app.name')]), $r->json('result.content.0.text'));
    }
}
