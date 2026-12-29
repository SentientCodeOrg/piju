<?php

namespace Tests\Feature\Mcp;

use App\Models\PublishedNote;
use App\Models\SpaceMember;
use App\Models\User;
use App\Services\Api\DeviceTokens;
use App\Services\TaskAccessService;
use App\Services\TaskNotifier;
use App\Services\TaskSpaceService;
use Illuminate\Testing\TestResponse;
use Tests\Concerns\BuildsTaskSchema;
use Tests\TestCase;

/**
 * `publish_note` over HTTP, as an agent (MeetRec's `recap share`) calls it.
 *
 * @package Tests\Feature\Mcp
 */
final class McpPublishNoteTest extends TestCase
{
    use BuildsTaskSchema;

    private TaskAccessService $access;
    private User $owner;
    private User $editor;
    private int $space;
    private int $note;

    protected function setUp(): void
    {
        parent::setUp();
        $this->buildSchema();
        $this->access = app(TaskAccessService::class);
        $spaces = new TaskSpaceService($this->access, new TaskNotifier($this->access));
        $this->owner = $this->tenantAdmin('pn-owner');
        $this->editor = $this->admin('pn-editor');
        $this->access->flush();
        $this->space = (int) $spaces->create(['name' => 'Riunioni'], (int) $this->owner->id)->id;
        $this->access->flush();
        $spaces->addMember(\App\Models\Space::findOrFail($this->space), (int) $this->editor->id, SpaceMember::ROLE_EDITOR, (int) $this->owner->id);
        $this->note = (int) $this->call_($this->owner, 'create_note', ['space_id' => $this->space, 'title' => 'Recap', 'body' => 'Decisioni'])
            ->json('result.structuredContent.note_id');
    }

    private function call_(User $user, string $tool, array $arguments): TestResponse
    {
        $this->app['auth']->forgetGuards();
        $this->access->flush();

        return $this->postJson('/api/mcp', [
            'jsonrpc' => '2.0', 'id' => 1, 'method' => 'tools/call',
            'params' => ['name' => $tool, 'arguments' => (object) $arguments],
        ], ['Authorization' => 'Bearer ' . $user->createToken('agent', [DeviceTokens::MCP])->plainTextToken])->assertOk();
    }

    private function ok(array $arguments, ?User $as = null): array
    {
        $r = $this->call_($as ?? $this->owner, 'publish_note', $arguments + ['note_id' => $this->note]);
        $this->assertFalse((bool) $r->json('result.isError'), (string) $r->json('result.content.0.text'));

        return $r->json('result.structuredContent');
    }

    private function refused(array $arguments, ?User $as = null): string
    {
        $r = $this->call_($as ?? $this->owner, 'publish_note', $arguments + ['note_id' => $this->note]);
        $this->assertTrue((bool) $r->json('result.isError'), (string) $r->json('result.content.0.text'));

        return (string) $r->json('result.content.0.text');
    }

    public function test_publish_returns_a_stable_address_and_unpublish_takes_it_down(): void
    {
        $first = $this->ok([]);
        $this->assertMatchesRegularExpression('#/n/[a-f0-9]{64}$#', $first['url']);
        $this->assertFalse($first['locked']);
        $this->assertSame($first['url'], $this->ok([])['url']);

        $this->get(parse_url($first['url'], PHP_URL_PATH))->assertOk()->assertSee('Decisioni');

        $this->assertNull($this->ok(['unpublish' => true])['url']);
        $this->assertSame(0, PublishedNote::query()->where('note_id', $this->note)->count());
        $this->get(parse_url($first['url'], PHP_URL_PATH))->assertNotFound();
    }

    public function test_a_passphrase_locks_it_and_republishing_without_one_keeps_it(): void
    {
        $this->assertSame('6', preg_replace('/\D/', '', $this->refused(['passphrase' => 'abc'])));
        $this->assertTrue($this->ok(['passphrase' => 'segreto-1'])['locked']);
        $this->assertTrue($this->ok([])['locked']);
    }

    public function test_republishing_keeps_the_share_panels_settings(): void
    {
        $this->ok([]);
        PublishedNote::query()->where('note_id', $this->note)->update(['title' => 'Mio titolo', 'show_authors' => true]);
        $this->ok([]);
        $row = PublishedNote::query()->where('note_id', $this->note)->firstOrFail();
        $this->assertSame(['Mio titolo', true], [$row->title, (bool) $row->show_authors]);
    }

    public function test_only_an_owner_publishes_and_a_stranger_reads_not_found(): void
    {
        $this->refused([], $this->editor);
        $this->assertSame(__('api.command_target_missing'), $this->refused([], $this->admin('pn-stranger')));
        $this->assertSame(0, PublishedNote::query()->count());
    }
}
