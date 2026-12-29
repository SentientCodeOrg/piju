<?php

namespace Tests\Tasks;

use App\Models\Note;
use App\Models\NoteFolder;
use App\Models\User;
use App\Services\DataExport;
use App\Services\NotePublication;
use App\Services\TaskAccessService;
use App\Services\TaskEventRecorder;
use App\Services\TaskNoteFilters;
use App\Services\TaskNoteService;
use App\Services\TaskNoteSort;
use App\Services\TaskNotifier;
use App\Services\TaskRuleViolation;
use App\Services\TaskService;
use App\Services\TaskSpaceService;
use App\Support\Tenancy\TenantContext;
use Illuminate\Support\Facades\DB;
use Illuminate\Testing\TestResponse;
use Inertia\Testing\AssertableInertia;
use Tests\Concerns\BuildsTaskSchema;
use Tests\TestCase;
use ZipArchive;

/**
 * Phase F of dev-docs/2026-10-02-notes-bigger-items.md (D4): folders three
 * levels deep, sibling names, lift on delete, subtree filters and publishing.
 *
 * Run with:
 *   PIJU_TEST_SUFFIX=<you> php vendor/bin/phpunit tests/Tasks/NestedFoldersTest.php
 */
final class NestedFoldersTest extends TestCase
{
    use BuildsTaskSchema;

    private TaskAccessService $access;
    private TaskNoteService $notes;
    private User $owner;
    private int $spaceId = 0;
    private int $otherSpaceId = 0;

    protected function setUp(): void
    {
        parent::setUp();

        $this->buildSchema();

        $this->access = app(TaskAccessService::class);
        $this->access->flush();
        $notifier = new TaskNotifier($this->access);
        $spaces = new TaskSpaceService($this->access, $notifier);
        $tasks = new TaskService($this->access, new TaskEventRecorder(), $notifier);
        $this->notes = new TaskNoteService($this->access, $notifier, new TaskEventRecorder(), $tasks);

        $this->owner = $this->admin('owner');
        $this->access->flush();

        $this->spaceId = (int) $spaces->create(['name' => 'Ops'], (int) $this->owner->id)->id;
        $this->otherSpaceId = (int) $spaces->create(['name' => 'Other'], (int) $this->owner->id)->id;
        $this->access->flush();
    }

    private function folder(string $name, ?NoteFolder $parent = null, ?int $space = null): NoteFolder
    {
        return $this->notes->createFolder($space ?? $this->spaceId, $name, (int) $this->owner->id, $parent?->id);
    }

    private function note(string $title, ?NoteFolder $in): Note
    {
        return $this->notes->create($this->spaceId, ['title' => $title, 'body' => 'Body of ' . $title, 'folder_id' => $in?->id], (int) $this->owner->id);
    }

    private function refused(callable $act, string $message): void
    {
        try {
            $act();
            $this->fail('Expected a refusal: ' . $message);
        } catch (TaskRuleViolation $e) {
            $this->assertSame($message, $e->getMessage());
        }
    }

    private function send(string $uri, array $data): TestResponse
    {
        $this->app['auth']->forgetGuards();
        $this->access->flush();
        $response = $this->actingAs($this->owner)->json('POST', $uri, $data);
        TenantContext::apply([self::TENANT], self::TENANT);

        return $response;
    }

    private function parentOf(NoteFolder $folder): ?int
    {
        $parent = NoteFolder::query()->whereKey($folder->id)->value('parent_id');

        return $parent === null ? null : (int) $parent;
    }

    public function test_create_nests_three_levels_and_refuses_a_fourth(): void
    {
        $a = $this->folder('A');
        $b = $this->folder('B', $a);
        $c = $this->folder('C', $b);

        $this->assertSame([$a->id, $b->id], [$this->parentOf($b), $this->parentOf($c)]);
        $this->refused(fn () => $this->folder('D', $c), __('app.js.folder_depth_limit'));

        // Over HTTP too: `parent_id` on the create.
        $this->send('/spaces/' . $this->spaceId . '/notes/folders', ['name' => 'D', 'parent_id' => $c->id])->assertStatus(422);
        $made = (int) $this->send('/spaces/' . $this->spaceId . '/notes/folders', ['name' => 'B2', 'parent_id' => $a->id])->assertOk()->json('folder_id');
        $this->assertSame($a->id, $this->parentOf(NoteFolder::query()->findOrFail($made)));
    }

    public function test_sibling_names_are_unique_and_cousins_may_share(): void
    {
        $a = $this->folder('A');
        $b = $this->folder('B');
        $underA = $this->folder('Receipts', $a);
        $underB = $this->folder('Receipts', $b);

        $this->assertNotSame($underA->id, $underB->id);
        // Re-used among siblings, the create's rule one level down.
        $this->assertSame($underA->id, $this->folder('receipts', $a)->id);
        // A top-level "Receipts" is a third shelf (NULLS NOT DISTINCT keeps the top level unique too).
        $top = $this->folder('Receipts');
        $this->assertSame($top->id, $this->folder('Receipts')->id);
        $this->assertSame(4, NoteFolder::query()->whereIn('id', [$underA->id, $underB->id, $top->id, $a->id])->count());

        // Rename refuses a sibling clash only.
        $other = $this->folder('Other', $a);
        $this->folder('Sibling', $a);
        $this->refused(fn () => $this->notes->renameFolder($other, 'Sibling', (int) $this->owner->id), __('app.folder_name_taken', ['name' => 'Sibling']));
        $this->notes->renameFolder($this->folder('Lone', $b), 'Other', (int) $this->owner->id);
    }

    public function test_move_refuses_depth_counting_the_subtree_cycles_other_boards_and_a_sibling_name(): void
    {
        $a = $this->folder('A');
        $b = $this->folder('B', $a);
        $c = $this->folder('C', $b);
        $x = $this->folder('X');
        $this->folder('Y', $x);
        $elsewhere = $this->folder('Far', null, $this->otherSpaceId);
        $actor = (int) $this->owner->id;

        // X has a child: under B (level 2) it would reach level 4.
        $this->refused(fn () => $this->notes->moveFolder($x, $b->id, $actor), __('app.js.folder_depth_limit'));
        // Into itself or its own subtree.
        $this->refused(fn () => $this->notes->moveFolder($a, $c->id, $actor), __('app.folder_move_into_itself'));
        $this->refused(fn () => $this->notes->moveFolder($a, $a->id, $actor), __('app.folder_move_into_itself'));
        // Another board's shelf.
        $this->expectExceptionOnce(fn () => $this->notes->moveFolder($x, $elsewhere->id, $actor));
        // A sibling of the same name at the target.
        $this->folder('X', $a);
        $this->refused(fn () => $this->notes->moveFolder($x, $a->id, $actor), __('app.folder_name_taken', ['name' => 'X']));

        // Under A (level 1) X and its child fit: 1 + 2 = 3.
        $z = $this->folder('Z');
        $this->folder('Z1', $z);
        $this->notes->moveFolder($z, $a->id, $actor);
        $this->assertSame($a->id, $this->parentOf($z));
        // And back to the top over HTTP, `parent_id: null`.
        $this->send('/notes/folders/' . $z->id . '/update', ['parent_id' => null])->assertOk();
        $this->assertNull($this->parentOf($z));
        $this->send('/notes/folders/' . $z->id . '/update', ['parent_id' => $c->id])->assertStatus(422)
            ->assertJsonPath('error', __('app.js.folder_depth_limit'));
        // A rename alone still renames (every older client).
        $this->send('/notes/folders/' . $z->id . '/update', ['name' => 'Zed'])->assertOk();
        $this->assertSame(['Zed', null], [NoteFolder::query()->whereKey($z->id)->value('name'), $this->parentOf($z)]);
    }

    private function expectExceptionOnce(callable $act): void
    {
        try {
            $act();
            $this->fail('Expected another board to be refused.');
        } catch (TaskRuleViolation $e) {
            $this->assertNotSame('', $e->getMessage());
        }
    }

    public function test_move_locks_the_boards_shelves_first(): void
    {
        $a = $this->folder('A');
        $b = $this->folder('B');
        $seen = [];
        DB::listen(static function ($query) use (&$seen): void {
            $seen[] = strtolower($query->sql);
        });

        $this->notes->moveFolder($b, $a->id, (int) $this->owner->id);

        $locks = array_values(array_filter($seen, static fn (string $sql): bool => str_contains($sql, 'note_folders') && str_contains($sql, 'for update')));
        $this->assertNotEmpty($locks, 'moveFolder() must lock the board\'s folder rows before the cycle test.');
        $this->assertStringContainsString('"space_id" = ?', $locks[0]);
    }

    public function test_delete_lifts_notes_and_subfolders_one_level_and_suffixes_a_clash(): void
    {
        $a = $this->folder('A');
        $this->folder('Dup');
        $dup = $this->folder('Dup', $a);
        $keep = $this->folder('Keep', $a);
        $deep = $this->folder('Deep', $keep);
        $onA = $this->note('On A', $a);
        $onKeep = $this->note('On Keep', $keep);
        $onDeep = $this->note('On Deep', $deep);

        // A nested shelf goes to its parent: Keep's notes and Deep land on A.
        $this->notes->deleteFolder($keep, (int) $this->owner->id);
        $this->assertSame($a->id, $this->parentOf($deep));
        $this->assertSame($a->id, (int) Note::query()->whereKey($onKeep->id)->value('folder_id'));

        // A top-level shelf goes to the top: its notes unfiled, its children top level, a clash suffixed.
        $this->notes->deleteFolder($a, (int) $this->owner->id);
        $this->assertNull($this->parentOf($dup));
        $this->assertSame('Dup (2)', NoteFolder::query()->whereKey($dup->id)->value('name'));
        $this->assertSame('Deep', NoteFolder::query()->whereKey($deep->id)->value('name'));
        $this->assertNull(Note::query()->whereKey($onA->id)->value('folder_id'));
        $this->assertSame($deep->id, (int) Note::query()->whereKey($onDeep->id)->value('folder_id'));
    }

    public function test_a_child_named_like_its_deleted_parent_is_lifted_without_a_clash(): void
    {
        $a = $this->folder('Same');
        $child = $this->folder('Same', $a);

        $this->notes->deleteFolder($a, (int) $this->owner->id);

        $this->assertSame(['Same', null], [NoteFolder::query()->whereKey($child->id)->value('name'), $this->parentOf($child)]);
    }

    public function test_an_old_clients_flat_reorder_ranks_within_siblings_and_the_list_reads_depth_first(): void
    {
        $a = $this->folder('A');
        $a1 = $this->folder('A1', $a);
        $a2 = $this->folder('A2', $a);
        $b = $this->folder('B');
        $na1 = $this->note('In A1', $a1);
        $nb = $this->note('In B', $b);
        $na = $this->note('In A', $a);

        // A mixed-level flat list, the only shape an old client can send.
        $this->send('/spaces/' . $this->spaceId . '/notes/folders/reorder', ['folder_ids' => [$b->id, $a2->id, $a->id, $a1->id]])->assertOk();

        $order = $this->notes->folders($this->spaceId, (int) $this->owner->id);
        $this->assertSame([$b->id, $a->id, $a2->id, $a1->id], $order->pluck('id')->map(fn ($id) => (int) $id)->all());
        $this->assertSame([0, 0, 1, 1], $order->map(fn (NoteFolder $one): int => $one->depth)->all());


        // The note order agrees: B's, then A's own, then A2's (none), then A1's.
        $read = TaskNoteSort::from(null)->apply(Note::visibleTo((int) $this->owner->id)->inSpace($this->spaceId))->pluck('notes.id')->map(fn ($id) => (int) $id)->all();
        $this->assertSame([$nb->id, $na->id, $na1->id], $read);

        // A list naming one child alone ranks it among ITS siblings: first, ahead of A2.
        $this->send('/spaces/' . $this->spaceId . '/notes/folders/reorder', ['folder_ids' => [$a2->id, $a->id, $b->id, $a1->id]])->assertOk();
        $this->send('/spaces/' . $this->spaceId . '/notes/folders/reorder', ['folder_ids' => [$a1->id]])->assertOk();
        $this->assertSame([$a->id, $a1->id, $a2->id, $b->id], $this->notes->folders($this->spaceId, (int) $this->owner->id)->pluck('id')->map(fn ($id) => (int) $id)->all());
    }

    public function test_nfolder_covers_the_subtree(): void
    {
        $a = $this->folder('A');
        $b = $this->folder('B', $a);
        $c = $this->folder('C', $b);
        $in = [$this->note('Top', $a)->id, $this->note('Deep', $c)->id];
        $this->note('Loose', null);

        $found = TaskNoteFilters::from(['nfolder' => (string) $a->id])->scope($this->spaceId, (int) $this->owner->id)->pluck('notes.id')->map(fn ($id) => (int) $id)->sort()->values()->all();
        $this->assertSame($in, $found);
        $this->assertSame([$in[1]], TaskNoteFilters::from(['nfolder' => (string) $b->id])->scope($this->spaceId, (int) $this->owner->id)->pluck('notes.id')->map(fn ($id) => (int) $id)->all());
    }

    public function test_publishing_a_parent_publishes_its_subtree(): void
    {
        $p = $this->folder('Public');
        $child = $this->folder('Child', $p);
        $grand = $this->folder('Grand', $child);
        $outside = $this->folder('Private');
        $deepNote = $this->note('Deep note', $grand);
        $privateNote = $this->note('Private note', $outside);

        $path = app(NotePublication::class)->publish('folder', (int) $p->id, (int) $this->owner->id, [])->publicPath();
        $publications = app(NotePublication::class);

        $this->assertSame([$p->id, $child->id, $grand->id], array_keys($publications->sharedFolderIds($this->spaceId)));
        $this->assertSame([(int) $deepNote->id => true], $publications->publicNoteIds($this->spaceId, [(int) $deepNote->id, (int) $privateNote->id], [(int) $deepNote->id => (int) $grand->id, (int) $privateNote->id => (int) $outside->id]));

        $shared = TaskNoteFilters::from(['nshared' => '1'])->scope($this->spaceId, (int) $this->owner->id)->pluck('notes.id')->map(fn ($id) => (int) $id)->all();
        $this->assertSame([(int) $deepNote->id], $shared);

        // Moving a folder under the published one publishes it too.
        $moved = $this->note('Moved note', $outside);
        $this->notes->moveFolder($outside, $p->id, (int) $this->owner->id);
        $this->assertArrayHasKey((int) $outside->id, $publications->sharedFolderIds($this->spaceId));

        // Cousins sharing a name each get their own heading (compared by id).
        $this->note('Left', $this->folder('Same', $this->folder('C1', $p)));
        $this->note('Right', $this->folder('Same', $this->folder('C2', $p)));

        $page = (string) $this->get($path)->assertOk()->getContent();
        $this->assertStringContainsString('class="pn-shelf">C1 / Same<', $page);
        $this->assertStringContainsString('class="pn-shelf">C2 / Same<', $page);
        TenantContext::apply([self::TENANT], self::TENANT);
        $this->assertStringContainsString('Deep note', $page);
        $this->assertStringContainsString('Moved note', $page);
        // A heading per subfolder, drawn as its path under the published folder.
        $this->assertStringContainsString('class="pn-shelf">Child / Grand<', $page);
        $this->assertStringContainsString((string) $moved->title, $page);
    }

    public function test_the_folder_zip_writes_subfolders_as_directories(): void
    {
        $a = $this->folder('Runbooks');
        $b = $this->folder('Deploy', $a);
        $c = $this->folder('Rollback', $b);
        $this->folder('attachments', $a);
        $this->note('Index', $a);
        $this->note('Steps', $b);
        $this->note('Undo', $c);

        $made = app(DataExport::class)->folderZip($a, (int) $this->owner->id);
        $zip = new ZipArchive();
        $this->assertTrue($zip->open($made['path']) === true);
        $names = [];
        for ($i = 0; $i < $zip->numFiles; $i++) {
            $names[] = (string) $zip->getNameIndex($i);
        }
        $zip->close();
        unlink($made['path']);

        // A subfolder called `attachments` steps aside for the bundle's own directory.
        $this->assertContains('attachments (2)/', $names);
        foreach (['Index.md', 'Deploy/Steps.md', 'Deploy/Rollback/Undo.md'] as $want) {
            $this->assertContains($want, $names);
        }
    }

    public function test_the_screen_ships_the_tree_depth_first_with_depth_and_the_subfolder_endpoint(): void
    {
        $a = $this->folder('A');
        $b = $this->folder('B', $a);
        $c = $this->folder('C', $b);
        $p = $this->folder('P');
        app(NotePublication::class)->publish('folder', (int) $p->id, (int) $this->owner->id, []);
        $under = $this->folder('Under', $p);

        $this->app['auth']->forgetGuards();
        $this->access->flush();
        $props = [];
        $this->actingAs($this->owner)->get('/spaces/' . $this->spaceId . '?view=notes')->assertOk()
            ->assertInertia(function (AssertableInertia $page) use (&$props): void {
                $props = json_decode(json_encode($page->toArray()['props']), true);
            });
        TenantContext::apply([self::TENANT], self::TENANT);

        $tree = $props['list']['folderTree'];
        $this->assertSame([$a->id, $b->id, $c->id, $p->id, $under->id], array_column($tree, 'id'));
        $this->assertSame([0, 1, 2, 0, 1], array_column($tree, 'depth'));
        $this->assertSame([null, $a->id, $b->id, null, $p->id], array_column($tree, 'parentId'));
        // The subfolder of a published folder is public too.
        $this->assertSame([false, false, false, true, true], array_column($tree, 'shared'));

        $groups = collect($props['list']['groups'])->whereNotNull('folderId')->keyBy('folderId');
        $this->assertSame([0, 1, 2], [$groups[$a->id]['depth'], $groups[$b->id]['depth'], $groups[$c->id]['depth']]);
        $this->assertSame($a->id, $groups[$b->id]['parentId']);
        $this->assertSame('/spaces/' . $this->spaceId . '/notes/folders', $groups[$b->id]['subfolderAction']);
        $this->assertNull($groups[$c->id]['subfolderAction']);
        $this->assertTrue($groups[$under->id]['shared']);
        // Public through its parent: said as such, and it is not P's own.
        $this->assertSame([__('app.share_folder_via_parent'), null], [$groups[$under->id]['sharedVia'], $groups[$p->id]['sharedVia']]);
        $this->assertSame([0, 1, 2, 0, 1], array_column($props['globals']['folders'], 'depth'));
        $this->assertSame([false, false, false, true, true], array_column($props['globals']['folders'], 'shared'));
        $this->assertSame([__('app.folder_top_level'), __('app.share_folder_move_confirm')], [$props['labels']['folderTopLevel'], $props['labels']['folderMoveConfirm']]);
    }

    public function test_a_create_under_a_parent_locks_the_board_and_a_move_race_is_a_refusal_not_a_500(): void
    {
        $a = $this->folder('A');
        $seen = [];
        DB::listen(static function ($query) use (&$seen): void {
            $seen[] = strtolower($query->sql);
        });
        $this->folder('Child', $a);
        $this->assertNotEmpty(array_filter($seen, static fn (string $sql): bool => str_contains($sql, 'note_folders') && str_contains($sql, 'for update')));

        // A same-name sibling lands between the check and the write.
        $x = $this->folder('X');
        $armed = true;
        DB::connection()->beforeExecuting(function (string $sql) use (&$armed, $a): void {
            if ($armed && str_starts_with(strtolower($sql), 'update "note_folders" set "parent_id"')) {
                $armed = false;
                DB::table('note_folders')->insert(['tenant_id' => self::TENANT, 'space_id' => $this->spaceId, 'parent_id' => $a->id, 'name' => 'X', 'rank' => 'z']);
            }
        });
        $this->refused(fn () => $this->notes->moveFolder($x, $a->id, (int) $this->owner->id), __('app.folder_name_taken', ['name' => 'X']));
    }

    public function test_a_move_and_a_rename_land_together_or_not_at_all(): void
    {
        $a = $this->folder('A');
        $this->folder('Taken', $a);
        $x = $this->folder('X');

        $this->send('/notes/folders/' . $x->id . '/update', ['parent_id' => $a->id, 'name' => 'Taken'])->assertStatus(422);
        $this->assertSame([null, 'X'], [$this->parentOf($x), NoteFolder::query()->whereKey($x->id)->value('name')]);
    }

    public function test_parent_id_is_indexed_and_shelves_on_one_rank_never_interleave_their_notes(): void
    {
        $this->assertNotNull(DB::selectOne("select 1 as one from pg_indexes where tablename = 'note_folders' and indexname = 'idx_note_folders_parent'"));

        $f1 = $this->folder('F1');
        $f2 = $this->folder('F2');
        NoteFolder::query()->whereIn('id', [$f1->id, $f2->id])->update(['rank' => 'm']);
        $n1 = $this->note('One', $f1);
        $n2 = $this->note('Two', $f2);
        $n3 = $this->note('Three', $f1);
        foreach ([[$n1, 'a'], [$n2, 'b'], [$n3, 'c']] as [$note, $rank]) {
            Note::query()->whereKey($note->id)->toBase()->update(['rank' => $rank]);
        }

        $read = TaskNoteSort::from(null)->apply(Note::visibleTo((int) $this->owner->id)->inSpace($this->spaceId))->pluck('notes.id')->map(fn ($id) => (int) $id)->all();
        $this->assertSame([$n1->id, $n3->id, $n2->id], $read);
    }

    public function test_the_feed_carries_parent_id(): void
    {
        $a = $this->folder('A');
        $b = $this->folder('B', $a);

        $this->app['auth']->forgetGuards();
        $this->access->flush();
        $rows = $this->json('GET', '/api/v1/tasks/sync', [], ['Authorization' => 'Bearer ' . $this->owner->createToken('probe')->plainTextToken])
            ->assertOk()->json('note_folders');
        TenantContext::apply([self::TENANT], self::TENANT);

        $byId = collect($rows)->keyBy('id');
        $this->assertNull($byId[$a->id]['parent_id']);
        $this->assertSame($a->id, $byId[$b->id]['parent_id']);
    }
}
