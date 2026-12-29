<?php

namespace Tests\Feature;

use App\Models\User;
use App\Services\Api\DeviceTokens;
use App\Services\TaskAccessService;
use App\Services\TaskEventRecorder;
use App\Services\TaskNoteService;
use App\Services\NotePublication;
use App\Services\TaskNotifier;
use App\Services\TaskService;
use App\Services\TaskSpaceService;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;
use Illuminate\Testing\TestResponse;
use Tests\Concerns\BuildsTaskSchema;
use Tests\Concerns\CallsTheApi;
use Tests\TestCase;

/**
 * The two buckets the feed grew for the phone: notes, and what is attached.
 *
 * ⚠️ THEY ARE DELIVERED DIFFERENTLY AND THE DIFFERENCE IS THE TABLE'S, NOT A
 * PREFERENCE. `notes` carries `updated_at` AND `deleted_at`, so it walks
 * incrementally exactly as `tasks` does and gets a tombstone bucket of its own.
 * `attachments` carries neither — a file is uploaded and destroyed and the row
 * simply goes — so it is sent WHOLE on every pull and absence from the set is
 * the removal, which is `label_task`'s decision applied to the same shape of
 * table.
 *
 * ⚠️ AND THE SHARPEST TEST HERE IS THE ONE ABOUT A TASK THAT DID NOT CHANGE.
 * Attaching a file calls `TaskLiveBroadcaster::touchTask()`, which collects a
 * websocket message and does NOT write `tasks.updated_at` — so a per-page
 * attachment set would silently never arrive for a task nobody edited. That is
 * the bug the whole-set decision exists to prevent, and it is asserted rather
 * than assumed.
 */
final class ApiNotesAndAttachmentsTest extends TestCase
{
    use BuildsTaskSchema, CallsTheApi;

    private TaskAccessService $access;
    private TaskSpaceService $spaces;
    private TaskService $tasks;
    private TaskNoteService $notes;
    private User $owner;
    private int $spaceId = 0;
    private int $taskId = 0;

    protected function setUp(): void
    {
        parent::setUp();
        $this->buildSchema();

        $this->access = app(TaskAccessService::class);
        $this->access->flush();
        $this->spaces = new TaskSpaceService($this->access, new TaskNotifier($this->access));
        $this->tasks = new TaskService($this->access, new TaskEventRecorder(), new TaskNotifier($this->access));
        $this->notes = app(TaskNoteService::class);

        $this->owner = $this->admin('owner');
        $this->access->flush();

        $this->spaceId = (int) $this->spaces->create(['name' => 'Gala'], (int) $this->owner->id)->id;
        $this->access->flush();

        $this->taskId = (int) $this->tasks->create($this->spaceId, ['title' => 'Seed'], (int) $this->owner->id)->id;
        $this->access->flush();
    }



    private function attach(string $name = 'receipt.pdf'): void
    {
        $this->post(
            '/api/v1/tasks/' . $this->taskId . '/attachments',
            ['file' => UploadedFile::fake()->create($name, 12, 'application/pdf')],
            $this->headers()
        )->assertOk();
    }

    // -------------------------------------------------------------- notes

    public function test_a_device_can_create_rename_and_remove_a_note_folder(): void
    {
        $headers = $this->headers(['Accept' => 'application/json']);
        $folder = $this->postJson("/api/v1/spaces/{$this->spaceId}/notes/folders", ['name' => 'Planning'], $headers)
            ->assertOk()->assertJsonPath('success', true)->json('folder_id');
        $this->postJson("/api/v1/notes/folders/{$folder}/update", ['name' => 'Archive'], $headers)
            ->assertOk()->assertJsonPath('folder_name', 'Archive');
        $this->postJson("/api/v1/notes/folders/{$folder}/delete", [], $headers)
            ->assertOk()->assertJsonPath('success', true);
    }

    /** @return array<int, array{id:int, rank:string, folder_id:?int, pinned:bool}> notes by id, read back from the feed */
    private function noteState(): array
    {
        $this->access->flush();

        return collect($this->sync()->assertOk()->json('notes'))->keyBy('id')->all();
    }

    private function reorder(int $space, array $body, ?array $headers = null): TestResponse
    {
        $this->app['auth']->forgetGuards();

        return $this->postJson("/api/v1/spaces/{$space}/notes/reorder", $body, $headers ?? $this->headers());
    }

    public function test_a_device_reorders_a_folder_lane_and_refiles_into_it(): void
    {
        $me = (int) $this->owner->id;
        $f = (int) $this->notes->createFolder($this->spaceId, 'Minutes', $me)->id;
        $a = (int) $this->notes->create($this->spaceId, ['title' => 'a', 'folder_id' => $f], $me)->id;
        $b = (int) $this->notes->create($this->spaceId, ['title' => 'b', 'folder_id' => $f], $me)->id;
        $c = (int) $this->notes->create($this->spaceId, ['title' => 'c'], $me)->id;

        $this->reorder($this->spaceId, ['folder_id' => $f, 'note_ids' => [$c, $a, $b]])
            ->assertOk()->assertJsonPath('success', true);

        $rows = $this->noteState();
        $this->assertSame($f, $rows[$c]['folder_id']);
        $this->assertTrue($rows[$c]['rank'] < $rows[$a]['rank'] && $rows[$a]['rank'] < $rows[$b]['rank']);
    }

    public function test_reorder_needs_write_and_a_visible_numeric_space(): void
    {
        $read = ['Authorization' => 'Bearer ' . $this->owner->createToken('ro', [DeviceTokens::READ])->plainTextToken];
        $this->reorder($this->spaceId, ['note_ids' => []], $read)->assertForbidden();

        $stranger = $this->admin('stranger');
        $this->access->flush();
        $theirs = (int) $this->spaces->create(['name' => 'Theirs'], (int) $stranger->id)->id;
        $this->access->flush();

        $this->reorder($theirs, ['note_ids' => []])->assertNotFound();
        $this->reorder(0, ['note_ids' => []])->assertNotFound();
        $this->postJson("/api/v1/spaces/{$this->spaceId}abc/notes/reorder", ['note_ids' => []], $this->headers())->assertNotFound();
    }

    public function test_reorder_ignores_an_id_from_another_board(): void
    {
        $me = (int) $this->owner->id;
        $other = (int) $this->spaces->create(['name' => 'Elsewhere'], $me)->id;
        $this->access->flush();
        $f = (int) $this->notes->createFolder($this->spaceId, 'Minutes', $me)->id;
        $mine = (int) $this->notes->create($this->spaceId, ['title' => 'mine'], $me)->id;
        $foreign = (int) $this->notes->create($other, ['title' => 'foreign'], $me)->id;

        $this->reorder($this->spaceId, ['folder_id' => $f, 'note_ids' => [$foreign, $mine]])->assertOk();

        $rows = $this->noteState();
        $this->assertSame($f, $rows[$mine]['folder_id']);
        $this->assertNull($rows[$foreign]['folder_id']);
    }

    public function test_reorder_leaves_a_pinned_note_out_and_keeps_the_sent_order(): void
    {
        $me = (int) $this->owner->id;
        $f = (int) $this->notes->createFolder($this->spaceId, 'Minutes', $me)->id;
        $ids = [];
        foreach (['p', 'a', 'b', 'c'] as $title) {
            $ids[$title] = (int) $this->notes->create($this->spaceId, ['title' => $title, 'folder_id' => $f], $me)->id;
        }
        $this->notes->pin(\App\Models\Note::query()->findOrFail($ids['p']), true, $me);

        $this->reorder($this->spaceId, ['folder_id' => $f, 'note_ids' => [$ids['c'], $ids['a'], $ids['b']]])->assertOk();

        $rows = $this->noteState();
        $this->assertNotNull($rows[$ids['p']]['pinned_at']);
        $this->assertTrue(
            $rows[$ids['c']]['rank'] < $rows[$ids['a']]['rank'] && $rows[$ids['a']]['rank'] < $rows[$ids['b']]['rank']
        );
    }

    public function test_a_device_reorders_folders_and_publishes_one(): void
    {
        $me = (int) $this->owner->id;
        $a = (int) $this->notes->createFolder($this->spaceId, 'A', $me)->id;
        $b = (int) $this->notes->createFolder($this->spaceId, 'B', $me)->id;
        $headers = $this->headers(['Accept' => 'application/json']);

        $this->postJson("/api/v1/spaces/{$this->spaceId}/notes/folders/reorder", ['folder_ids' => [$b, $a]], $headers)
            ->assertOk()->assertJsonPath('success', true);
        $this->access->flush();
        $this->assertSame([$b, $a], collect($this->sync()->assertOk()->json('note_folders'))->pluck('id')->all());

        $this->app['auth']->forgetGuards();
        $this->postJson("/api/v1/notes/folders/{$a}/share", [], $headers)->assertOk();
        $this->app['auth']->forgetGuards();
        $shares = $this->getJson('/api/v1/notes/folders/shares', $headers)->assertOk();
        $byId = collect($shares->json('folders'))->keyBy('id');
        $this->assertNotNull($byId[$a]['share']);
        $this->assertNull($byId[$b]['share']);
        $this->assertIsString($shares->json('shareLabels.shareFolder'));
        $this->access->flush();
        $this->assertTrue(collect($this->sync()->assertOk()->json('note_folders'))->pluck('published', 'id')->all()[$a]);

        $this->app['auth']->forgetGuards();
        $this->postJson("/api/v1/notes/folders/{$a}/share/delete", [], $headers)->assertOk();
    }

    public function test_the_feed_flags_a_published_folder(): void
    {
        $me = (int) $this->owner->id;
        $open = (int) $this->notes->createFolder($this->spaceId, 'Open', $me)->id;
        $closed = (int) $this->notes->createFolder($this->spaceId, 'Closed', $me)->id;
        app(NotePublication::class)->publish('folder', $open, $me, []);
        $this->access->flush();

        $flags = collect($this->sync()->assertOk()->json('note_folders'))->pluck('published', 'id')->all();

        $this->assertTrue($flags[$open]);
        $this->assertFalse($flags[$closed]);
    }

    public function test_a_device_imports_files_as_notes(): void
    {
        $answer = $this->post("/api/v1/spaces/{$this->spaceId}/notes/import", [
            'files' => [UploadedFile::fake()->createWithContent('rota.md', "# The rota\n\nDoors at seven.")],
        ], $this->headers(['Accept' => 'application/json']))
            ->assertOk()->assertJsonPath('success', true)->assertJsonPath('made.0.title', 'The rota');

        $this->assertIsString($answer->json('said'));
    }

    public function test_a_device_reads_shared_note_state_for_its_list(): void
    {
        $private = $this->notes->create($this->spaceId, ['title' => 'Private'], (int) $this->owner->id);
        $shared = $this->notes->create($this->spaceId, ['title' => 'Shared'], (int) $this->owner->id);
        app(NotePublication::class)->publish('note', (int) $shared->id, (int) $this->owner->id, []);

        $this->getJson('/api/v1/notes/shared', $this->headers())
            ->assertOk()->assertExactJson(['ids' => [(int) $shared->id]]);
        $this->assertNotSame((int) $private->id, (int) $shared->id);
    }

    public function test_a_note_reaches_the_feed_with_its_body(): void
    {
        $note = $this->notes->create(
            $this->spaceId,
            ['title' => 'Running order', 'body' => 'Doors at seven.'],
            (int) $this->owner->id
        );
        $this->access->flush();

        $rows = $this->sync()->assertOk()->json('notes');

        $this->assertCount(1, $rows);
        $this->assertSame((int) $note->id, $rows[0]['id']);
        $this->assertSame('Running order', $rows[0]['title']);
        $this->assertSame('Doors at seven.', $rows[0]['body']);
        $this->assertSame($this->spaceId, $rows[0]['space_id']);
    }

    /**
     * ⚠️ INCREMENTAL, WHICH IS THE WHOLE REASON NOTES ARE NOT A WHOLE SET. A
     * note is prose and can be long; sending every one on every pull would put
     * a workspace's whole written record on the wire every few minutes.
     */
    public function test_an_unchanged_note_is_not_sent_again(): void
    {
        $note = $this->notes->create($this->spaceId, ['title' => 'Running order'], (int) $this->owner->id);
        $this->access->flush();
        // Aged into a closed second: a row in the open one is re-sent by
        // design (TaskSyncFeed::nextMark()). `touched_at`, not `updated_at` —
        // the feed's own cursor for notes since
        // `2026_09_24_120000_a_note_says_when_it_changed.php`; set explicitly
        // here so `notes_touched`'s trigger leaves it alone ("an explicit
        // value still wins", that migration's own rule) rather than bumping
        // it back to now.
        DB::table('notes')->where('id', $note->id)->update(['updated_at' => now()->subDay(), 'touched_at' => now()->subDay()]);

        $first = $this->sync()->assertOk();

        $this->assertCount(1, $first->json('notes'));
        $this->assertSame([], $this->sync($first->json('cursor'))->assertOk()->json('notes'));
    }

    /**
     * ⚠️ TWO FROZEN INSTANTS, DELIBERATELY, EXACTLY AS `TaskSyncFeedTest` DOES.
     * `notes.updated_at` is `timestampTz` with whole-second precision, so a
     * create and an edit inside one second share a timestamp — and the mark
     * carries the ids already delivered AT that timestamp, so the edit is
     * correctly excluded. That is the same-second residual §9 of the mobile
     * plan names, not a bug in this bucket, and a test that let real time
     * decide would pass or fail on how fast the machine is.
     */
    public function test_an_edited_note_comes_back_on_the_next_pull(): void
    {
        Carbon::setTestNow(Carbon::parse('2026-05-01T00:00:00Z'));

        $note = $this->notes->create($this->spaceId, ['title' => 'Running order'], (int) $this->owner->id);
        $this->access->flush();

        $cursor = $this->sync()->assertOk()->json('cursor');

        Carbon::setTestNow(Carbon::parse('2026-05-01T00:05:00Z'));

        $this->notes->update($note, ['title' => 'Running order v2'], (int) $this->owner->id);
        $this->access->flush();

        $rows = $this->sync($cursor)->assertOk()->json('notes');

        Carbon::setTestNow();

        $this->assertCount(1, $rows);
        $this->assertSame('Running order v2', $rows[0]['title']);
    }

    /**
     * ⚠️ A TOMBSTONE, NOT AN ABSENCE. `notes` walks incrementally, so a note
     * that simply stopped appearing would be indistinguishable from one nobody
     * has touched since the cursor — which is every note, most of the time.
     */
    public function test_a_deleted_note_arrives_as_a_tombstone(): void
    {
        Carbon::setTestNow(Carbon::parse('2026-06-01T00:00:00Z'));

        $note = $this->notes->create($this->spaceId, ['title' => 'Running order'], (int) $this->owner->id);
        $this->access->flush();

        $cursor = $this->sync()->assertOk()->json('cursor');

        Carbon::setTestNow(Carbon::parse('2026-06-01T00:05:00Z'));

        $this->notes->delete($note, (int) $this->owner->id);
        $this->access->flush();

        $answer = $this->sync($cursor)->assertOk();

        Carbon::setTestNow();

        $this->assertSame([], $answer->json('notes'));
        $this->assertSame([(int) $note->id], $answer->json('tombstones.note'));
    }

    public function test_a_note_on_a_board_the_reader_cannot_see_is_not_sent(): void
    {
        $stranger = $this->admin('stranger');
        $this->access->flush();

        $theirs = (int) $this->spaces->create(['name' => 'Theirs'], (int) $stranger->id)->id;
        $this->access->flush();

        $this->notes->create($theirs, ['title' => 'Private'], (int) $stranger->id);
        $this->access->flush();

        $this->assertSame([], $this->sync()->assertOk()->json('notes'));
    }

    public function test_a_note_folder_is_sent_whole_because_that_table_has_no_timestamps(): void
    {
        $folder = $this->notes->createFolder($this->spaceId, 'Minutes', (int) $this->owner->id);
        $this->access->flush();

        $first = $this->sync()->assertOk();
        $rows = $first->json('note_folders');

        $this->assertCount(1, $rows);
        $this->assertSame((int) $folder->id, $rows[0]['id']);
        $this->assertSame('Minutes', $rows[0]['name']);

        // ⚠️ AND AGAIN ON THE NEXT PULL, which is what "whole set" means and
        // what makes absence from it the tombstone.
        $this->assertCount(1, $this->sync($first->json('cursor'))->assertOk()->json('note_folders'));
    }

    public function test_a_note_row_names_who_last_edited_it(): void
    {
        $this->notes->create($this->spaceId, ['title' => 'Running order'], (int) $this->owner->id);
        $this->access->flush();

        $this->assertSame((int) $this->owner->id, $this->sync()->assertOk()->json('notes.0.updated_by'));
    }

    /**
     * ⚠️ LABELLING DOES NOT TOUCH THE NOTE, which is why `note_labels` is a
     * whole set: the second pull carries no note row, and still the new chip.
     */
    public function test_a_device_labels_a_note_and_the_feed_sends_the_set_whole(): void
    {
        $note = $this->notes->create($this->spaceId, ['title' => 'Running order'], (int) $this->owner->id);
        $this->access->flush();
        // Aged into a closed second, as `test_an_unchanged_note_is_not_sent_again` does.
        DB::table('notes')->where('id', $note->id)->update(['updated_at' => now()->subDay(), 'touched_at' => now()->subDay()]);
        $label = $this->label('Urgent');
        $cursor = $this->sync()->assertOk()->json('cursor');

        $this->postJson("/api/v1/notes/{$note->id}/labels", ['label_ids' => [$label]], $this->headers())
            ->assertOk()
            ->assertJsonPath('labels.0.name', 'Urgent');
        $this->access->flush();

        $answer = $this->sync($cursor)->assertOk();
        $this->assertSame([], $answer->json('notes'), 'labelling must not have moved the note');
        $this->assertSame([['note_id' => (int) $note->id, 'label_id' => $label]], $answer->json('note_labels'));

        // Absence is the removal.
        $this->app['auth']->forgetGuards();
        $this->postJson("/api/v1/notes/{$note->id}/labels", ['label_ids' => []], $this->headers())->assertOk();
        $this->access->flush();
        $this->assertSame([], $this->sync($answer->json('cursor'))->assertOk()->json('note_labels'));
    }

    public function test_labelling_a_note_needs_a_write_token(): void
    {
        $note = $this->notes->create($this->spaceId, ['title' => 'Running order'], (int) $this->owner->id);
        $this->access->flush();

        $this->postJson(
            "/api/v1/notes/{$note->id}/labels",
            ['label_ids' => []],
            ['Authorization' => 'Bearer ' . $this->owner->createToken('ro', [DeviceTokens::READ])->plainTextToken]
        )->assertForbidden();
    }

    public function test_a_label_on_a_note_the_reader_cannot_see_is_not_sent(): void
    {
        $stranger = $this->admin('stranger');
        $this->access->flush();
        $theirs = (int) $this->spaces->create(['name' => 'Theirs'], (int) $stranger->id)->id;
        $this->access->flush();
        $note = $this->notes->create($theirs, ['title' => 'Private'], (int) $stranger->id);
        $this->access->flush();
        DB::table('label_note')->insert([
            'tenant_id' => self::TENANT, 'note_id' => (int) $note->id, 'label_id' => $this->label('Secret', $theirs), 'created_at' => now(),
        ]);

        $this->assertSame([], $this->sync()->assertOk()->json('note_labels'));
    }

    private function label(string $name, ?int $spaceId = null): int
    {
        return (int) DB::table('labels')->insertGetId([
            'space_id' => $spaceId ?? $this->spaceId,
            'name' => $name,
            'created_by' => (int) $this->owner->id,
        ]);
    }

    // -------------------------------------------------------- attachments

    public function test_an_attachment_is_listed_with_its_task(): void
    {
        Storage::fake('local');
        $this->attach();

        $rows = $this->sync()->assertOk()->json('attachments');

        $this->assertCount(1, $rows);
        $this->assertSame($this->taskId, $rows[0]['task_id']);
        $this->assertSame('receipt.pdf', $rows[0]['original_name']);
        $this->assertSame('application/pdf', $rows[0]['mime_type']);
    }

    /**
     * ⚠️ THE TEST THIS FILE EXISTS FOR. Attaching a file calls
     * `TaskLiveBroadcaster::touchTask()`, which collects a WEBSOCKET message —
     * it does not write `tasks.updated_at`. So the task is not in the next
     * delta, and an attachment set scoped to the page of tasks would never have
     * arrived. Sending the set whole is what makes this pass.
     */
    public function test_it_arrives_even_though_attaching_does_not_change_the_task(): void
    {
        Storage::fake('local');
        // The seed task aged into a closed second, or it is re-sent by design
        // (TaskSyncFeed::nextMark()) and "the task did not come back" is noise.
        DB::table('tasks')->where('id', $this->taskId)->update(['updated_at' => now()->subDay()]);

        $first = $this->sync()->assertOk();
        $cursor = $first->json('cursor');

        $this->assertSame([], $first->json('attachments'));

        $this->attach();

        $next = $this->sync($cursor)->assertOk();

        // The task itself did NOT come back — nothing about it changed…
        $this->assertSame([], $next->json('tasks'));
        // …and the attachment did.
        $this->assertCount(1, $next->json('attachments'));
    }

    /**
     * ⚠️ ABSENCE IS THE REMOVAL, because that table has no `deleted_at` and the
     * row is destroyed outright along with the bytes.
     */
    public function test_a_destroyed_attachment_leaves_the_set(): void
    {
        Storage::fake('local');
        $this->attach();

        $this->assertCount(1, $this->sync()->assertOk()->json('attachments'));

        \App\Models\Attachment::query()->delete();

        $this->assertSame([], $this->sync()->assertOk()->json('attachments'));
    }

    /**
     * ⚠️ SCOPED BY THE TASK, THROUGH `space_links`, LIKE `label_task`. An
     * attachment names a task id, and sending one for a task on a board this
     * reader cannot see would tell them the task exists.
     */
    public function test_an_attachment_on_an_invisible_task_is_not_sent(): void
    {
        Storage::fake('local');

        $stranger = $this->admin('stranger');
        $this->access->flush();

        $theirs = (int) $this->spaces->create(['name' => 'Theirs'], (int) $stranger->id)->id;
        $this->access->flush();

        $theirTask = (int) $this->tasks->create($theirs, ['title' => 'Private'], (int) $stranger->id)->id;
        $this->access->flush();

        $this->post(
            '/api/v1/tasks/' . $theirTask . '/attachments',
            ['file' => UploadedFile::fake()->create('theirs.pdf', 12, 'application/pdf')],
            ['Authorization' => 'Bearer ' . $stranger->createToken('theirs')->plainTextToken]
        )->assertOk();

        $this->access->flush();

        // ⚠️ THE GUARD REMEMBERS THE LAST BEARER TOKEN IT RESOLVED, and this
        // is the only test in the suite that authenticates as two people in one
        // method. Sanctum caches the resolved user on the guard instance and
        // the container lives across requests inside a test, so without this
        // the sync below runs as the STRANGER — and answers, correctly, with
        // their board and their attachment. That reads exactly like a leak in
        // the feed, and is one in the test.
        $this->app['auth']->forgetGuards();

        $this->assertSame([], $this->sync()->assertOk()->json('attachments'));
    }

    public function test_a_read_only_token_still_gets_both(): void
    {
        Storage::fake('local');
        $this->attach();
        $this->notes->create($this->spaceId, ['title' => 'Running order'], (int) $this->owner->id);
        $this->access->flush();

        $token = $this->owner->createToken('read-only', [DeviceTokens::READ])->plainTextToken;
        $this->flushApiRoute('api.v1.tasks.sync');

        $answer = $this->getJson('/api/v1/tasks/sync', ['Authorization' => 'Bearer ' . $token])->assertOk();

        $this->assertCount(1, $answer->json('notes'));
        $this->assertCount(1, $answer->json('attachments'));
    }
}
