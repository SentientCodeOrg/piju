<?php

namespace Tests\Tasks;

use App\Models\Activity;
use App\Models\Note;
use App\Models\SpaceMember;
use App\Models\User;
use App\Services\DataExport;
use App\Services\NoteVersions;
use App\Services\TaskAccessService;
use App\Services\TaskNoteService;
use App\Services\TaskNotifier;
use App\Services\TaskPurgeService;
use App\Services\TaskSpaceService;
use App\Support\Tenancy\TenantContext;
use Illuminate\Support\Facades\DB;
use Illuminate\Testing\TestResponse;
use Tests\Concerns\BuildsTaskSchema;
use Tests\TestCase;

/**
 * Phase H of dev-docs/2026-10-02-notes-bigger-items.md (D2): one version per
 * editing turn, restore under save()'s lock.
 *
 * Run with:
 *   PIJU_TEST_SUFFIX=<you> php vendor/bin/phpunit tests/Tasks/NoteVersionsTest.php
 */
final class NoteVersionsTest extends TestCase
{
    use BuildsTaskSchema;

    private TaskAccessService $access;
    private TaskNoteService $notes;

    private User $owner;
    private User $editor;
    private User $viewer;
    private int $spaceId = 0;

    protected function setUp(): void
    {
        parent::setUp();

        $this->buildSchema();

        $this->access = app(TaskAccessService::class);
        $this->access->flush();
        $spaces = new TaskSpaceService($this->access, new TaskNotifier($this->access));
        $this->notes = app(TaskNoteService::class);

        $this->owner = $this->admin('owner');
        $this->editor = $this->admin('editor');
        $this->viewer = $this->admin('viewer');
        $this->access->flush();

        $space = $spaces->create(['name' => 'Ops'], (int) $this->owner->id);
        $this->spaceId = (int) $space->id;
        $spaces->addMember($space, (int) $this->editor->id, SpaceMember::ROLE_EDITOR, (int) $this->owner->id);
        $spaces->addMember($space, (int) $this->viewer->id, SpaceMember::ROLE_VIEWER, (int) $this->owner->id);
        $this->access->flush();
    }

    private function note(string $body = 'v0'): Note
    {
        return $this->notes->create($this->spaceId, ['title' => 'Rota', 'body' => $body], (int) $this->owner->id);
    }

    private function edit(Note $note, string $body, User $as): void
    {
        DB::transaction(fn () => $this->notes->save($note, ['body' => $body], null, (int) $as->id));
    }

    private function versions(Note $note): array
    {
        return DB::table('note_versions')->where('note_id', $note->id)->orderBy('id')->pluck('body')->all();
    }

    private function as(User $user, string $method, string $uri, array $data = [], bool $api = false): TestResponse
    {
        $this->app['auth']->forgetGuards();

        if ($api) {
            $response = $this->json($method, '/api' . $uri, $data, [
                'Authorization' => 'Bearer ' . $user->createToken('probe')->plainTextToken,
            ]);
        } else {
            $response = $this->actingAs($user)->json($method, $uri, $data);
        }

        TenantContext::apply([self::TENANT], self::TENANT);

        return $response;
    }

    public function test_thirty_saves_in_a_minute_make_one_version(): void
    {
        $note = $this->note();

        for ($i = 1; $i <= 30; $i++) {
            $this->edit($note, 'v' . $i, $this->owner);
        }

        $this->assertSame(['v0'], $this->versions($note));
    }

    public function test_a_new_turn_after_ten_minutes_keeps_another(): void
    {
        $note = $this->note();
        $this->edit($note, 'v1', $this->owner);
        $this->travel(11)->minutes();
        $this->edit($note, 'v2', $this->owner);

        $this->assertSame(['v0', 'v1'], $this->versions($note));
    }

    public function test_a_save_by_another_person_always_keeps_one(): void
    {
        $note = $this->note();
        $this->edit($note, 'v1', $this->owner);
        $this->edit($note, 'v2', $this->editor);
        $this->edit($note, 'v3', $this->owner);

        $this->assertSame(['v0', 'v1', 'v2'], $this->versions($note));
        $this->assertSame((int) $this->editor->id, (int) DB::table('note_versions')->where('body', 'v2')->value('written_by'));
    }

    public function test_the_fifty_first_drops_the_oldest(): void
    {
        $note = $this->note();

        for ($i = 1; $i <= 51; $i++) {
            $this->edit($note, 'v' . $i, $i % 2 ? $this->editor : $this->owner);
        }

        $kept = $this->versions($note);
        $this->assertCount(NoteVersions::CAP, $kept);
        $this->assertSame('v1', $kept[0]);
        $this->assertSame('v50', $kept[49]);
    }

    public function test_list_and_show_need_view_rights_only_and_strangers_get_404(): void
    {
        $note = $this->note('# Old words');
        $this->edit($note, 'new', $this->editor);
        $id = (int) DB::table('note_versions')->where('note_id', $note->id)->value('id');

        foreach ([false, true] as $api) {
            $this->as($this->viewer, 'GET', ($api ? '/v1' : '') . '/notes/' . $note->id . '/versions', [], $api)
                ->assertOk()->assertJsonPath('versions.0.id', $id)->assertJsonPath('versions.0.preview', 'Old words');
            $this->as($this->viewer, 'GET', ($api ? '/v1' : '') . '/notes/' . $note->id . '/versions/' . $id, [], $api)
                ->assertOk()->assertJsonPath('body', '# Old words')->assertJsonPath('title', 'Rota');
        }

        $stranger = $this->admin('stranger');
        $this->as($stranger, 'GET', '/notes/' . $note->id . '/versions')->assertNotFound();
        $this->as($stranger, 'GET', '/notes/' . $note->id . '/versions/' . $id)->assertNotFound();
    }

    public function test_a_version_with_the_flag_carries_prose_and_no_html_and_names_only_notes_the_reader_may_open(): void
    {
        $stranger = $this->admin('stranger');
        $this->access->flush();
        $spaces = new TaskSpaceService($this->access, new TaskNotifier($this->access));
        $elsewhere = $spaces->create(['name' => 'Private'], (int) $stranger->id);
        $this->notes->create((int) $elsewhere->id, ['title' => 'Secret', 'body' => 'x'], (int) $stranger->id);
        $this->access->flush();

        $note = $this->note('See [[Secret]] and <@' . (int) $stranger->id . '> and <@' . (int) $this->editor->id . '>.');
        $this->edit($note, 'new', $this->editor);
        $id = (int) DB::table('note_versions')->where('note_id', $note->id)->value('id');

        $flagged = $this->as($this->viewer, 'GET', '/notes/' . $note->id . '/versions/' . $id . '?prose=1')->assertOk();

        $this->assertNull($flagged->json('html'));
        $this->assertSame(['people', 'wiki', 'unknown'], array_keys($flagged->json('prose')));
        // A co-worker is named; a note on a board the reader cannot open stays absent.
        // (The stranger-by-workspace case lives in `ProseContextTest`: these users share a tenant.)
        $this->assertArrayHasKey((string) $this->editor->id, $flagged->json('prose.people'));
        $this->assertSame([], $flagged->json('prose.wiki'));

        // A tab that predates the flag still reads `html` — and nothing else.
        $this->as($this->viewer, 'GET', '/notes/' . $note->id . '/versions/' . $id)->assertOk()
            ->assertJsonStructure(['html', 'prose']);
    }

    public function test_restore_needs_edit_snapshots_once_and_says_so_on_the_timeline(): void
    {
        foreach ([false, true] as $api) {
            $note = $this->note('first');
            $this->edit($note, 'second', $this->editor);
            $id = (int) DB::table('note_versions')->where('note_id', $note->id)->value('id');
            $uri = ($api ? '/v1' : '') . '/notes/' . $note->id . '/versions/' . $id . '/restore';

            $this->as($this->viewer, 'POST', $uri, [], $api)->assertForbidden();
            $this->assertSame('second', $note->fresh()->body);

            // The owner restores over the editor's body: the other-writer rule
            // would snapshot "second" again inside update() — it must not.
            $this->as($this->owner, 'POST', $uri, [], $api)->assertOk()->assertJsonPath('body', 'first');

            $this->assertSame('first', $note->fresh()->body);
            $this->assertSame(['first', 'second'], $this->versions($note));
            $this->assertSame(1, Activity::query()->where('event_type', Activity::TYPE_NOTE)
                ->where('payload->note_id', $note->id)->where('payload->action', 'restored_version')->count());
        }
    }

    public function test_restoring_the_oldest_at_the_cap_keeps_it_and_the_next_edit_keeps_what_came_back(): void
    {
        $note = $this->note();

        for ($i = 1; $i <= 50; $i++) {
            $this->edit($note, 'v' . $i, $i % 2 ? $this->editor : $this->owner);
        }

        $oldest = (int) DB::table('note_versions')->where('note_id', $note->id)->min('id');
        $this->assertSame('v0', DB::table('note_versions')->where('id', $oldest)->value('body'));

        DB::transaction(fn () => $this->notes->restoreVersion($note, $oldest, (int) $this->owner->id));
        $this->assertTrue(DB::table('note_versions')->where('id', $oldest)->exists());

        // Same writer, seconds later: still a new turn after a restore.
        $this->edit($note, 'after', $this->owner);
        $this->assertSame('v0', DB::table('note_versions')->where('note_id', $note->id)->orderByDesc('id')->value('body'));
    }

    public function test_restoring_a_version_equal_to_the_current_body_writes_nothing(): void
    {
        $note = $this->note('same');
        $this->edit($note, 'other', $this->editor);
        $this->edit($note, 'same', $this->owner);
        $id = (int) DB::table('note_versions')->where('note_id', $note->id)->where('body', 'same')->value('id');
        $versions = $this->versions($note);
        $events = Activity::query()->where('event_type', Activity::TYPE_NOTE)->count();

        DB::transaction(fn () => $this->notes->restoreVersion($note, $id, (int) $this->editor->id));

        $this->assertSame($versions, $this->versions($note));
        $this->assertSame((int) $this->owner->id, (int) $note->fresh()->updated_by);
        $this->assertSame($events, Activity::query()->where('event_type', Activity::TYPE_NOTE)->count());
    }

    public function test_the_list_previews_a_long_body_from_its_head(): void
    {
        $note = $this->note(str_repeat('word ', 5000));
        $this->edit($note, 'short', $this->editor);

        $row = app(NoteVersions::class)->listFor($note)[0];
        $this->assertLessThanOrEqual(201, mb_strlen($row['preview']));
        $this->assertStringStartsWith('word word', $row['preview']);
    }

    public function test_the_retention_sweep_is_bounded(): void
    {
        $note = $this->note('r0');
        $this->edit($note, 'r1', $this->editor);
        $this->edit($note, 'r2', $this->owner);
        DB::table('note_versions')->update(['created_at' => now()->subDays(400)]);

        $this->assertSame(1, app(NoteVersions::class)->purgeOlderThan(365, false, 1));
        $this->assertCount(1, $this->versions($note));
    }

    public function test_a_writer_holding_the_pre_restore_base_forks_instead_of_overwriting(): void
    {
        $note = $this->note('first');
        $this->edit($note, 'second', $this->editor);
        $id = (int) DB::table('note_versions')->where('note_id', $note->id)->value('id');

        DB::transaction(fn () => $this->notes->restoreVersion($note, $id, (int) $this->owner->id));

        $result = DB::transaction(fn () => $this->notes->save($note, ['body' => 'second, typed on'], 'second', (int) $this->editor->id));

        $this->assertNotNull($result['forked']);
        $this->assertSame('first', $note->fresh()->body);
    }

    public function test_a_version_of_another_note_is_a_404(): void
    {
        $a = $this->note('a0');
        $this->edit($a, 'a1', $this->editor);
        $b = $this->note('b0');
        $id = (int) DB::table('note_versions')->where('note_id', $a->id)->value('id');

        $this->as($this->owner, 'POST', '/notes/' . $b->id . '/versions/' . $id . '/restore')->assertNotFound();
        $this->as($this->owner, 'GET', '/notes/' . $b->id . '/versions/' . $id)->assertNotFound();
    }

    public function test_versions_go_with_the_note_and_past_retention(): void
    {
        $gone = $this->note('g0');
        $this->edit($gone, 'g1', $this->editor);
        $old = $this->note('o0');
        $this->edit($old, 'o1', $this->editor);
        DB::table('note_versions')->where('note_id', $old->id)->update(['created_at' => now()->subDays(400)]);

        $this->notes->delete($gone, (int) $this->owner->id);
        app(TaskPurgeService::class)->purgeNoteIds([(int) $gone->id]);
        $this->assertSame([], $this->versions($gone));

        $this->artisan('tasks:purge-events')->assertSuccessful();
        TenantContext::apply([self::TENANT], self::TENANT);
        $this->assertSame([], $this->versions($old));
    }

    public function test_erasure_nulls_the_writer_and_the_export_carries_versions(): void
    {
        $note = $this->note('n0');
        $this->edit($note, 'n1', $this->editor);
        $this->edit($note, 'n2', $this->owner);

        $export = app(DataExport::class)->workspace(self::TENANT);
        $this->assertCount(2, $export['tables']['note_versions']);

        TenantContext::apply([self::TENANT], self::TENANT);
        app(TaskPurgeService::class)->purgeUser((int) $this->editor->id);
        TenantContext::apply([self::TENANT], self::TENANT);

        $this->assertNull(DB::table('note_versions')->where('body', 'n1')->value('written_by'));
    }
}
