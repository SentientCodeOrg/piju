<?php

namespace Tests\Tasks;

use App\Models\Note;
use App\Support\Tenancy\TenantContext;
use Illuminate\Support\Facades\DB;

/**
 * The compare-and-set store (collaborative-editing plan §5.3), branch by branch, for notes
 * and task descriptions; and the table's tenancy and erasure facts (§5.1).
 */
final class CollabStoreTest extends CollabTestCase
{
    public function test_a_seed_is_state_only_and_compares_no_markdown(): void
    {
        $col = $this->column();
        $before = $this->facts();

        // B's spelling of the seeded doc may differ from the column (D3): a seed carries none, and one that did is not compared.
        $r = $this->store([$this->viewer->id], '# Rota\n\n*alpha*', sha1($col), ['seed' => true])->assertOk();

        $this->assertTrue($r->json('echo'));
        $this->assertSame([sha1($col), $col], [$r->json('sha'), $r->json('markdown')]);
        $this->assertSame($before, $this->facts(), 'no activity, no updated_by, no version');
        $this->assertSame($col, $this->column());
        $row = DB::selectOne("SELECT id, markdown_sha, schema, encode(state, 'base64') AS state, tenant_id FROM collab_docs WHERE note_id = ?", [$this->note->id]);
        $this->assertSame([sha1($col), 1, base64_encode("\x01\x02\x00\x03"), self::TENANT, $r->json('id')], [trim($row->markdown_sha), (int) $row->schema, $row->state, (int) $row->tenant_id, (int) $row->id]);
    }

    public function test_a_seed_on_a_moved_column_is_refused_and_writes_nothing(): void
    {
        $old = $this->column();
        $this->notes->update(Note::findOrFail($this->note->id), ['body' => 'moved'], (int) $this->owner->id);

        $this->store([$this->viewer->id], null, sha1($old), ['seed' => true])->assertStatus(409)
            ->assertExactJson(['markdown' => 'moved', 'sha' => sha1('moved')]);
        $this->assertSame(0, DB::table('collab_docs')->count());
    }

    public function test_a_seed_only_inserts_and_a_stored_state_answers_409(): void
    {
        $col = $this->column();
        $this->store([$this->owner->id], null, sha1($col), ['seed' => true])->assertOk();
        DB::table('collab_docs')->where('note_id', $this->note->id)->update(['state' => "\x07"]);

        $this->store([$this->owner->id], null, sha1($col), ['seed' => true])->assertStatus(409)->assertExactJson(['reason' => 'exists']);
        $this->assertSame(1, DB::table('collab_docs')->where('note_id', $this->note->id)->count());
        $this->assertSame('07', DB::selectOne("SELECT encode(state, 'hex') AS h FROM collab_docs WHERE note_id = ?", [$this->note->id])->h, 'the stored lineage is untouched');

        // A real store still updates the row.
        $this->store([$this->owner->id], $col . 'x', sha1($col))->assertOk();
        $this->assertNotSame('07', DB::selectOne("SELECT encode(state, 'hex') AS h FROM collab_docs WHERE note_id = ?", [$this->note->id])->h);
    }

    public function test_an_echo_store_writes_state_only_and_stays_one_row(): void
    {
        $col = $this->column();
        $before = $this->facts();

        $this->assertTrue($this->store([$this->editor->id], $col, sha1($col))->assertOk()->json('echo'));
        $this->store([$this->editor->id], $col, sha1($col))->assertOk();

        $this->assertSame($before, $this->facts());
        $this->assertSame(1, DB::table('collab_docs')->count());
    }

    public function test_a_real_edit_goes_through_the_note_service_and_the_first_keeps_a_version(): void
    {
        $col = $this->column();
        $before = $this->facts();

        $r = $this->store([$this->editor->id], $col . "typed\n", sha1($col), ['first' => true])->assertOk();

        $this->assertFalse($r->json('echo'));
        $this->assertSame([$col . "typed\n", sha1($col . "typed\n")], [$this->column(), $r->json('sha')]);
        $this->assertSame((int) $this->editor->id, (int) $this->facts()['updated_by']);
        $this->assertSame($before['activity'] + 1, $this->facts()['activity']);
        $this->assertSame($before['versions'] + 1, $this->facts()['versions'], 'the room\'s first write keeps the body it replaced');
        $this->assertSame(sha1($col . "typed\n"), trim(DB::table('collab_docs')->where('note_id', $this->note->id)->value('markdown_sha')));
        // The row's stamp as the database holds it (timestamptz(0)), for a desktop's local row (P5 review 9).
        $this->assertSame(\Illuminate\Support\Carbon::parse(DB::table('notes')->where('id', $this->note->id)->value('updated_at'))->toIso8601String(), $r->json('updated_at'));
    }

    public function test_a_description_store_writes_the_task_through_its_service(): void
    {
        $col = $this->column('task');
        $md = "- [x] one\n- [ ] two\n- [ ] three";

        $r = $this->store([$this->editor->id], $md, sha1($col), [], 'task')->assertOk();

        $this->assertSame([$md, sha1($md), false], [$this->column('task'), $r->json('sha'), $r->json('echo')]);
        $this->assertSame((int) $this->editor->id, (int) DB::table('tasks')->where('id', $this->task->id)->value('updated_by'));
        $this->assertSame(1, DB::table('collab_docs')->where('task_id', $this->task->id)->count());
        $this->assertSame(1, DB::table('activity')->where('task_id', $this->task->id)->where('event_type', 'described')->count());
    }

    public function test_a_stale_base_is_a_409_carrying_the_column_and_writes_nothing(): void
    {
        $old = $this->column();
        $this->notes->update(Note::findOrFail($this->note->id), ['body' => $old . "agent line\n"], (int) $this->owner->id);
        $facts = $this->facts();

        $this->store([$this->editor->id], $old . "typed\n", sha1($old))->assertStatus(409)
            ->assertExactJson(['markdown' => $old . "agent line\n", 'sha' => sha1($old . "agent line\n")]);

        $this->assertSame($facts, $this->facts());
        $this->assertSame(0, DB::table('collab_docs')->count());
    }

    public function test_the_writer_is_the_newest_typist_who_may_still_edit(): void
    {
        $col = $this->column();

        $this->store([$this->viewer->id], $col . 'x', sha1($col))->assertForbidden();
        $this->assertSame($col, $this->column());

        $this->store([$this->viewer->id, $this->editor->id], $col . 'y', sha1($col))->assertOk();
        $this->assertSame((int) $this->editor->id, (int) $this->facts()['updated_by']);

        $this->store([$this->outsider->id], 'x', sha1($col . 'y'))->assertNotFound();
        $this->store([$this->viewer->id], 'x', sha1($this->column('task')), [], 'task')->assertForbidden();
    }

    public function test_a_binned_doc_is_410_on_load_store_and_head(): void
    {
        $col = $this->column();
        $this->notes->delete(Note::findOrFail($this->note->id), (int) $this->owner->id);
        $this->home();

        $this->load($this->owner)->assertStatus(410);
        $this->poll($this->owner)->assertStatus(410);
        $this->store([$this->owner->id], $col . 'x', sha1($col))->assertStatus(410);
    }

    public function test_a_fold_that_could_not_place_a_hunk_keeps_the_column_as_a_copy(): void
    {
        $this->notes->update(Note::findOrFail($this->note->id), ['body' => 'the agent wrote this'], (int) $this->editor->id);
        $col = $this->column();

        $this->store([$this->owner->id], 'the room wrote this', sha1($col), ['fork_column' => true])->assertOk();
        $this->store([$this->owner->id], 'the room wrote this', sha1('the room wrote this'), ['fork_column' => true])->assertOk();

        $this->assertSame('the room wrote this', $this->column());
        $copies = Note::where('client_token', 'like', 'fork-column-%')->get();
        $this->assertCount(1, $copies, 'an echo forks nothing');
        $this->assertSame('the agent wrote this', $copies[0]->body);
        $this->assertStringContainsString('Editor', $copies[0]->title, 'named after whoever wrote the column');
    }

    public function test_the_state_is_tenant_protected_and_purged_with_its_note_and_names_no_person(): void
    {
        $col = $this->column();
        $this->store([$this->owner->id], null, sha1($col), ['seed' => true])->assertOk();

        TenantContext::apply([$this->otherTenant], $this->otherTenant);
        $this->assertSame(0, DB::table('collab_docs')->count());
        $this->home();
        $this->assertSame(1, DB::table('collab_docs')->count());

        Note::withTrashed()->whereKey($this->note->id)->forceDelete();
        $this->assertSame(0, DB::table('collab_docs')->count(), 'ON DELETE CASCADE');

        $this->assertSame([], array_values(array_filter(
            array_column(DB::select("SELECT column_name FROM information_schema.columns WHERE table_name = 'collab_docs'"), 'column_name'),
            static fn (string $c): bool => str_ends_with($c, '_by') || str_contains($c, 'user')
        )), 'no person column, so the purge maps need no entry (PurgeMapGuardTest)');
    }
}
