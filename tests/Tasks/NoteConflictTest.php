<?php

namespace Tests\Tasks;

use App\Contracts\HostDirectory;
use App\Models\Note;
use App\Models\Space;
use App\Models\SpaceMember;
use App\Models\User;
use App\Services\TaskAccessService;
use App\Services\TaskNoteService;
use App\Services\TaskNotifier;
use App\Services\TaskSpaceService;
use App\Support\Tenancy\TenantContext;
use Illuminate\Database\QueryException;
use Illuminate\Support\Facades\DB;
use Illuminate\Testing\TestResponse;
use Tests\Concerns\BuildsTaskSchema;
use Tests\TestCase;

/**
 * N0 of `dev-docs/2026-09-30-notes-improvements.md` (D1): a save whose `base`
 * the stored body has moved past forks the writer's text into a copy, through
 * the web endpoint AND the `note.update` command — so a `rules()` that drops
 * `base` fails here, not only the service.
 *
 * Run with:
 *   PIJU_TEST_SUFFIX=<you> php vendor/bin/phpunit tests/Tasks/NoteConflictTest.php
 */
final class NoteConflictTest extends TestCase
{
    use BuildsTaskSchema;

    private TaskAccessService $access;
    private TaskSpaceService $spaces;
    private TaskNoteService $notes;

    private User $owner;
    private User $editor;
    private int $spaceId = 0;

    protected function setUp(): void
    {
        parent::setUp();

        $this->buildSchema();

        $this->access = app(TaskAccessService::class);
        $this->access->flush();
        $this->spaces = new TaskSpaceService($this->access, new TaskNotifier($this->access));
        $this->notes = app(TaskNoteService::class);

        $this->owner = $this->admin('owner');
        $this->editor = $this->admin('editor');
        $this->access->flush();

        $space = $this->spaces->create(['name' => 'Ops'], (int) $this->owner->id);
        $this->spaceId = (int) $space->id;
        $this->spaces->addMember($space, (int) $this->editor->id, SpaceMember::ROLE_EDITOR, (int) $this->owner->id);
        $this->access->flush();
    }

    // ------------------------------------------------------------- helpers

    private function note(string $body = 'Mondays.', array $extra = []): Note
    {
        return $this->notes->create($this->spaceId, ['title' => 'Rota', 'body' => $body] + $extra, (int) $this->owner->id);
    }

    /** @param array<string, mixed> $payload */
    private function web(User $as, Note $note, array $payload): TestResponse
    {
        $this->app['auth']->forgetGuards();

        $response = $this->actingAs($as)->postJson('/notes/' . $note->id . '/update', $payload);
        $this->restore();

        return $response;
    }

    /** @param array<string, mixed> $args */
    private function command(User $as, array $args): TestResponse
    {
        $this->app['auth']->forgetGuards();

        $response = $this->postJson(
            '/api/v1/tasks/commands',
            ['commands' => [['id' => 'c1', 'type' => 'note.update', 'args' => $args]]],
            ['Authorization' => 'Bearer ' . $as->createToken('probe')->plainTextToken]
        );
        $this->restore();

        return $response;
    }

    private function restore(): void
    {
        TenantContext::apply([self::TENANT], self::TENANT);
    }

    private function copies(): int
    {
        return Note::withTrashed()->where('client_token', 'like', 'fork-%')->count();
    }

    private function nameOf(User $user): string
    {
        return (string) app(HostDirectory::class)->user((int) $user->id)['name'];
    }

    // ------------------------------------------------------------- applies

    public function test_a_base_equal_to_the_stored_body_applies(): void
    {
        $note = $this->note();

        $this->web($this->editor, $note, ['body' => 'Tuesdays.', 'base' => ['body' => 'Mondays.']])
            ->assertOk()->assertJsonMissingPath('forked_from');

        $this->assertSame('Tuesdays.', $note->fresh()->body);
        $this->assertSame(0, $this->copies());
    }

    public function test_a_replay_whose_body_already_landed_applies_with_no_copy(): void
    {
        $note = $this->note('Tuesdays.');

        $this->command($this->editor, ['note_id' => $note->id, 'body' => 'Tuesdays.', 'base' => ['body' => 'Mondays.']])
            ->assertOk()->assertJsonPath('results.0.data.forked', null)->assertJsonPath('results.0.data.theirs', null);

        $this->assertSame(0, $this->copies());
    }

    public function test_line_endings_and_null_against_empty_do_not_fork(): void
    {
        $note = $this->note("one\r\ntwo");

        $this->web($this->editor, $note, ['body' => 'three', 'base' => ['body' => "one\ntwo"]])->assertOk();
        $this->assertSame('three', $note->fresh()->body);

        $empty = $this->note('');
        $this->command($this->editor, ['note_id' => $empty->id, 'body' => 'first words', 'base' => ['body' => null]])
            ->assertOk()->assertJsonPath('results.0.data.forked', null);
        $this->assertSame('first words', $empty->fresh()->body);

        $this->assertSame(0, $this->copies());
    }

    public function test_a_stored_body_with_edge_whitespace_does_not_fork_its_own_writer(): void
    {
        // TrimStrings trims the base the client echoes; the stored body keeps its indent.
        $stored = "    indented code\n\nMore.\n";
        $note = $this->note($stored);

        $this->web($this->owner, $note, ['body' => $stored . 'Added.', 'base' => ['body' => $stored]])
            ->assertOk()->assertJsonMissingPath('forked_from');
        $other = $this->note($stored);
        $this->command($this->owner, ['note_id' => $other->id, 'body' => $stored . 'Again.', 'base' => ['body' => $stored]])
            ->assertOk()->assertJsonPath('results.0.data.forked', null);

        $this->assertSame(0, $this->copies());
    }

    public function test_a_title_only_save_never_forks(): void
    {
        $note = $this->note();

        $this->web($this->editor, $note, ['title' => 'Rota 2', 'base' => ['body' => 'stale']])->assertOk();

        $this->assertSame('Rota 2', $note->fresh()->title);
        $this->assertSame(0, $this->copies());
    }

    public function test_no_base_is_last_write_wins_as_before(): void
    {
        $note = $this->note();

        $this->command($this->editor, ['note_id' => $note->id, 'body' => 'Mine'])->assertOk();

        $this->assertSame('Mine', $note->fresh()->body);
        $this->assertSame(0, $this->copies());
    }

    // --------------------------------------------------------------- forks

    public function test_a_stale_base_over_the_web_forks_and_answers_the_copy(): void
    {
        $folder = $this->notes->createFolder($this->spaceId, 'Shelf', (int) $this->owner->id);
        $note = $this->note('Theirs', ['folder_id' => (int) $folder->id]);

        $response = $this->web($this->editor, $note, ['body' => 'Mine', 'base' => ['body' => 'Before']])->assertOk();

        $title = "Rota ({$this->nameOf($this->editor)}'s version)";
        $copy = Note::where('title', $title)->firstOrFail();

        $this->assertSame('Theirs', $note->fresh()->body, 'the original must keep theirs');
        $this->assertSame('Mine', $copy->body);
        $this->assertSame((int) $folder->id, (int) $copy->folder_id);
        $this->assertSame((int) $this->editor->id, (int) $copy->created_by);
        $response->assertJsonPath('note_id', (int) $copy->id)
            ->assertJsonPath('forked_from', (int) $note->id)
            ->assertJsonPath('title', $title)
            ->assertJsonPath('notice', __('app.note_forked_notice', ['title' => $title]));
    }

    public function test_a_stale_base_over_the_command_forks_and_a_replay_makes_one_copy(): void
    {
        $note = $this->note('Theirs');
        $args = ['note_id' => $note->id, 'body' => 'Mine', 'title' => 'Renamed', 'base' => ['body' => 'Before']];

        $first = $this->command($this->editor, $args)->assertOk()->assertJsonPath('results.0.status', 'ok');
        $again = $this->command($this->editor, $args)->assertOk();

        $copyId = (int) $first->json('results.0.data.forked.note_id');
        $this->assertGreaterThan(0, $copyId);
        $this->assertSame($copyId, (int) $again->json('results.0.data.forked.note_id'));
        $this->assertSame(1, $this->copies());

        $first->assertJsonPath('results.0.data.note_id', (int) $note->id)
            ->assertJsonPath('results.0.data.forked.title', "Renamed ({$this->nameOf($this->editor)}'s version)")
            ->assertJsonPath('results.0.data.theirs', ['title' => 'Rota', 'body' => 'Theirs']);

        // Nothing is applied to the original — not even the title.
        $this->assertSame('Rota', $note->fresh()->title);
    }

    public function test_the_suffix_survives_a_200_character_title_in_every_locale(): void
    {
        foreach (['en', 'it', 'es'] as $i => $locale) {
            DB::table('users')->where('id', $this->editor->id)->update(['language_preference' => $locale]);
            $this->editor->refresh();
            $note = $this->notes->create($this->spaceId, ['title' => str_repeat('x', 200), 'body' => "Theirs {$i}"], (int) $this->owner->id);

            $this->web($this->editor, $note, ['body' => "Mine {$i}", 'base' => ['body' => 'Before']])->assertOk();

            $suffix = trim(__('app.note_conflicted_copy', ['title' => '', 'name' => $this->nameOf($this->editor)], $locale));
            $copy = Note::where('body', "Mine {$i}")->firstOrFail();

            $this->assertStringEndsWith($suffix, $copy->title, $locale);
            $this->assertLessThanOrEqual(200, mb_strlen($copy->title), $locale);
        }
    }

    public function test_the_copy_tells_only_the_people_it_newly_names(): void
    {
        $third = $this->admin('third');
        $this->spaces->addMember(Space::find($this->spaceId), (int) $third->id, SpaceMember::ROLE_EDITOR, (int) $this->owner->id);
        $this->access->flush();
        $note = $this->note("Ask <@{$this->owner->id}>");
        $bells = fn (User $u): int => DB::table('alerts')->where('user_id', $u->id)->where('event', 'note_mentioned')->count();
        $before = $bells($this->owner);

        $this->web($this->editor, $note, [
            'body' => "Ask <@{$this->owner->id}> and <@{$third->id}>",
            'base' => ['body' => 'Before'],
        ])->assertOk()->assertJsonPath('forked_from', (int) $note->id);

        $this->assertSame($before, $bells($this->owner), 'already named in the original');
        $this->assertSame(1, $bells($third));
    }

    // -------------------------------------------------------------- binned

    public function test_delete_records_who_binned_it(): void
    {
        $note = $this->note();

        $this->notes->delete($note, (int) $this->owner->id);

        $this->assertSame((int) $this->owner->id, (int) Note::withTrashed()->find($note->id)->deleted_by);
    }

    public function test_a_note_somebody_else_binned_forks_with_a_base(): void
    {
        $note = $this->note('Theirs');
        $this->notes->delete($note, (int) $this->owner->id);

        $this->command($this->editor, ['note_id' => $note->id, 'body' => 'Mine', 'base' => ['body' => 'Theirs']])
            ->assertOk()
            ->assertJsonPath('results.0.data.theirs', null)
            ->assertJsonPath('results.0.data.forked.title', "Rota ({$this->nameOf($this->editor)}'s version)");

        $this->assertSame(1, $this->copies());
        $this->assertTrue(Note::withTrashed()->find($note->id)->trashed());
    }

    public function test_a_binned_note_is_404_for_its_own_binner_no_base_or_colour_only(): void
    {
        $note = $this->note('Theirs');
        $this->notes->delete($note, (int) $this->editor->id);

        $this->web($this->editor, $note, ['body' => 'Mine', 'base' => ['body' => 'Theirs']])->assertNotFound();

        $other = $this->note('Theirs');
        $this->notes->delete($other, (int) $this->owner->id);

        $this->web($this->editor, $other, ['body' => 'Mine'])->assertNotFound();
        $this->command($this->editor, ['note_id' => $other->id, 'postit_colour' => null, 'base' => ['body' => 'Theirs']])
            ->assertOk()->assertJsonPath('results.0.error.http_status', 404);

        $legacy = $this->note('Theirs');
        $legacy->delete(); // binned before N0: no deleted_by
        $this->command($this->editor, ['note_id' => $legacy->id, 'body' => 'Mine', 'base' => ['body' => 'Theirs']])
            ->assertJsonPath('results.0.error.http_status', 404);

        $this->assertSame(0, $this->copies());
    }

    public function test_a_binned_note_on_a_binned_board_or_for_a_viewer_is_404(): void
    {
        $viewer = $this->admin('viewer');
        $this->spaces->addMember(Space::find($this->spaceId), (int) $viewer->id, SpaceMember::ROLE_VIEWER, (int) $this->owner->id);
        $this->access->flush();
        $note = $this->note('Theirs');
        $this->notes->delete($note, (int) $this->owner->id);

        $this->command($viewer, ['note_id' => $note->id, 'body' => 'Mine', 'base' => ['body' => 'Theirs']])
            ->assertJsonPath('results.0.error.http_status', 404);

        $this->spaces->delete(Space::find($this->spaceId), (int) $this->owner->id);
        $this->access->flush();
        $this->restore();

        $this->web($this->editor, $note, ['body' => 'Mine', 'base' => ['body' => 'Theirs']])->assertNotFound();

        $this->assertSame(0, $this->copies());
    }

    // --------------------------------------------------------- concurrency

    /**
     * Two saves holding one base: the first applies, the second — which read
     * the note before the first committed — must re-read under the lock and
     * fork. A second connection plays the first writer.
     */
    public function test_two_concurrent_saves_with_one_base_make_exactly_one_copy(): void
    {
        $note = $this->note('Before');
        $stale = Note::findOrFail($note->id); // read while the body is still "Before"

        config(['database.connections.pgsql_other' => config('database.connections.pgsql')]);
        $other = DB::connection('pgsql_other');
        $other->beginTransaction();
        $other->statement("select set_config('app.tenant_ids', ?, false), set_config('app.tenant_id', ?, false)", [(string) self::TENANT, (string) self::TENANT]);
        $other->select('select id from notes where id = ? for update', [$note->id]);
        $other->update('update notes set body = ? where id = ?', ['First', $note->id]);

        // While the other writer holds the row, save() must wait for it.
        DB::statement("set lock_timeout = '300ms'");
        try {
            DB::transaction(fn () => $this->notes->save($stale, ['body' => 'Second'], 'Before', (int) $this->editor->id));
            $this->fail('save() read the row without waiting for its lock');
        } catch (QueryException $e) {
            $this->assertSame('55P03', $e->getCode());
            // On the READ, not on the write that follows it: a plain read would
            // have seen "Before", applied, and only then waited.
            $this->assertStringContainsString('for update', strtolower($e->getSql()));
        } finally {
            DB::statement('reset lock_timeout');
        }

        $other->commit();
        DB::purge('pgsql_other');

        $saved = DB::transaction(fn () => $this->notes->save($stale, ['body' => 'Second'], 'Before', (int) $this->editor->id));

        $this->assertNotNull($saved['forked']);
        $this->assertSame('First', $note->fresh()->body);
        $this->assertSame('Second', $saved['forked']->body);
        $this->assertSame(1, $this->copies());
    }
}
