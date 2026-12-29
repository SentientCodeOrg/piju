<?php

namespace Tests\Feature\Mcp;

use App\Models\Space;
use App\Models\SpaceMember;
use App\Services\Api\DeviceTokens;
use App\Services\TaskAccessService;
use App\Services\TaskEventRecorder;
use App\Services\TaskNoteService;
use App\Services\TaskNotifier;
use App\Services\TaskSpaceService;
use Illuminate\Support\Facades\DB;
use Tests\Concerns\BuildsTaskSchema;
use Tests\TestCase;

/**
 * A viewer's refused `update_note` must not touch the note's version history.
 *
 * Run with:
 *   PIJU_TEST_SUFFIX=<you> php vendor/bin/phpunit tests/Feature/Mcp/McpUpdateNoteViewerVersionsTest.php
 *
 * @package Tests\Feature\Mcp
 */
final class McpUpdateNoteViewerVersionsTest extends TestCase
{
    use BuildsTaskSchema;

    public function test_a_viewer_refused_update_note_keeps_and_prunes_no_version(): void
    {
        $this->buildSchema();
        $access = app(TaskAccessService::class);
        $spaces = new TaskSpaceService($access, new TaskNotifier($access));
        $owner = $this->admin('ver-owner');
        $space = (int) $spaces->create(['name' => 'Gala'], (int) $owner->id)->id;
        $access->flush();
        $noteId = (int) app(TaskNoteService::class)->create($space, ['title' => 'N', 'body' => 'Body'], (int) $owner->id)->id;
        $viewer = $this->admin('ver-viewer');
        $spaces->addMember(Space::find($space), (int) $viewer->id, SpaceMember::ROLE_VIEWER, (int) $owner->id);
        $access->flush();

        foreach (range(1, 52) as $i) {
            DB::table('note_versions')->insert(['note_id' => $noteId, 'tenant_id' => TestCase::TENANT, 'body' => "old $i", 'title' => 'N', 'written_at' => now(), 'created_at' => now()]);
        }

        $before = DB::table('note_versions')->where('note_id', $noteId)->count();

        $this->app['auth']->forgetGuards();
        $access->flush();
        $r = $this->postJson('/api/mcp', [
            'jsonrpc' => '2.0', 'id' => 1, 'method' => 'tools/call',
            'params' => ['name' => 'update_note', 'arguments' => (object) ['note_id' => $noteId, 'body' => 'hijack', 'base' => sha1('Body')]],
        ], ['Authorization' => 'Bearer ' . $viewer->createToken('agent', [DeviceTokens::MCP])->plainTextToken])->assertOk();

        $this->assertTrue((bool) $r->json('result.isError'));
        $this->assertSame($before, DB::table('note_versions')->where('note_id', $noteId)->count());
        $this->assertSame('Body', DB::table('notes')->where('id', $noteId)->value('body'));
    }
}
