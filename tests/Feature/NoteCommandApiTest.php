<?php

namespace Tests\Feature;

use App\Models\Note;
use App\Models\Space;
use App\Models\SpaceMember;
use App\Models\User;
use App\Services\TaskAccessService;
use App\Services\TaskNoteService;
use App\Services\TaskNotifier;
use App\Services\TaskSpaceService;
use App\Support\Tenancy\TenantContext;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Illuminate\Testing\TestResponse;
use Tests\Concerns\BuildsTaskSchema;
use Tests\TestCase;

/**
 * `note.create` / `note.update` / `note.delete` over
 * `POST /api/v1/tasks/commands` — the verb the sync feed's oldest read-only
 * entity never had.
 *
 * Sibling to {@see TaskCommandApiTest}, which already proves the envelope, the
 * exception-to-status mapping and every `task.*` handler; this file is scoped
 * to what is NEW about a note rather than repeating that ground:
 *
 *   - idempotence through `client_token` ({@see \App\Services\Api\Commands\CreateNote},
 *     following `CreateTask` rather than `CreateComment`);
 *   - a `temp_id` REFUSED, because this create mints a note and not a task —
 *     the reason a client reconciles by `client_token` and by the id in the
 *     create's own answer;
 *   - `note.update` writing only the fields the command carried, which is the
 *     defect `NoteController::writtenFields()` exists to prevent on the web
 *     and the one a batch endpoint would reintroduce by building its
 *     attributes from `validated()`;
 *   - the 404-never-403 split through `Note::visibleTo()`, and 403 for
 *     somebody who holds a role but not an editor's.
 *
 * Run with:
 *   PIJU_TEST_SUFFIX=<you> php vendor/bin/phpunit tests/Feature/NoteCommandApiTest.php
 */
final class NoteCommandApiTest extends TestCase
{
    use BuildsTaskSchema;

    private const ENDPOINT = '/api/v1/tasks/commands';

    private TaskAccessService $access;
    private TaskSpaceService $spaces;
    private TaskNoteService $notes;

    private User $owner;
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
        $this->access->flush();

        $this->spaceId = (int) $this->spaces->create(['name' => 'Gala'], (int) $this->owner->id)->id;
        $this->access->flush();
    }

    // ------------------------------------------------------------- helpers

    /**
     * @param array<string, mixed> $extra
     * @return array<string, string>
     */
    private function headers(User $user, array $extra = []): array
    {
        return array_merge(
            ['Authorization' => 'Bearer ' . $user->createToken('probe')->plainTextToken],
            $extra
        );
    }

    /**
     * @param array<int, array<string, mixed>> $commands
     */
    private function postCommands(User $user, array $commands): TestResponse
    {
        return $this->postJson(self::ENDPOINT, ['commands' => $commands], $this->headers($user));
    }

    /** The owner's own membership, restored after a request made as somebody else. */
    private function asOwnerAgain(): void
    {
        TenantContext::apply(TenantContext::membershipsFor((int) $this->owner->id), self::TENANT);
    }

    // ------------------------------------------------------------ note.create

    public function test_a_note_create_returns_ok_and_the_note_really_exists(): void
    {
        $response = $this->postCommands($this->owner, [
            ['id' => 'c1', 'type' => 'note.create', 'args' => [
                'space_id' => $this->spaceId,
                'title' => 'Running order',
                'body' => 'Doors at seven.',
            ]],
        ]);

        $response->assertOk()->assertJsonPath('results.0.status', 'ok');

        $noteId = (int) $response->json('results.0.data.note_id');
        $note = Note::findOrFail($noteId);

        $this->assertSame('Running order', $note->title);
        $this->assertSame('Doors at seven.', $note->body);
        $this->assertSame($this->spaceId, (int) $note->space_id);
        $this->assertNull($note->folder_id);
        // The answer carries what a client writes straight back into its own
        // mirror, so the board and the shelf ride with the id.
        $response->assertJsonPath('results.0.data.space_id', $this->spaceId);
        $response->assertJsonPath('results.0.data.folder_id', null);
    }

    public function test_a_replayed_create_token_writes_one_note_not_two(): void
    {
        $token = (string) Str::uuid();

        $command = ['id' => 'c1', 'type' => 'note.create', 'args' => [
            'space_id' => $this->spaceId,
            'title' => 'Running order',
            'client_token' => $token,
        ]];

        $first = $this->postCommands($this->owner, [$command])->assertOk();
        $this->app['auth']->forgetGuards();
        $second = $this->postCommands($this->owner, [$command])->assertOk();

        // ⚠️ TWO DIFFERENT BEARER TOKENS AND NO IDEMPOTENCY KEY, so the batch
        // middleware's own replay record cannot be what answers here — this is
        // `uq_notes_client_token` and `TaskNoteService::create()`'s
        // token-before-insert lookup, which is the guarantee an offline outbox
        // actually leans on when a committed batch loses its reply.
        $this->assertSame(
            (int) $first->json('results.0.data.note_id'),
            (int) $second->json('results.0.data.note_id'),
        );
        $this->assertSame(1, Note::where('client_token', $token)->count());
    }

    /**
     * ⚠️ THE RULE THE WHOLE CLIENT-SIDE ADOPTION PATH RESTS ON. A note is not a
     * task, so `TaskCommand::mintsTask()` stays false and the envelope refuses
     * the name outright — which is why a client cannot queue `note.update`
     * behind `note.create` in one batch and must reconcile from the create's
     * own answer instead.
     */
    public function test_a_temp_id_on_a_note_create_is_refused_by_the_envelope(): void
    {
        $response = $this->postCommands($this->owner, [
            ['id' => 'c1', 'temp_id' => 't1', 'type' => 'note.create', 'args' => [
                'space_id' => $this->spaceId,
                'title' => 'Running order',
                'client_token' => (string) Str::uuid(),
            ]],
        ]);

        $response->assertStatus(422);
        $this->assertSame(
            __('api.batch_temp_id_not_minting', ['temp_id' => 't1', 'type' => 'note.create']),
            $response->json('error'),
        );
        $this->assertSame(0, Note::count());
    }

    public function test_a_create_on_an_invisible_board_is_a_generic_404_not_a_leak(): void
    {
        $stranger = $this->admin('stranger');
        $this->access->flush();

        $response = $this->postCommands($stranger, [
            ['id' => 'c1', 'type' => 'note.create', 'args' => [
                'space_id' => $this->spaceId,
                'title' => 'Prying',
            ]],
        ]);

        $response->assertOk();
        $this->assertSame('not_found', $response->json('results.0.error.code'));
        $this->assertSame(404, $response->json('results.0.error.http_status'));
        $this->assertSame(__('api.command_target_missing'), $response->json('results.0.error.message'));

        $this->asOwnerAgain();
        $this->assertSame(0, Note::count());
    }

    public function test_a_viewer_who_can_see_the_board_gets_403_not_404(): void
    {
        $viewer = $this->admin('viewer');
        $this->spaces->addMember(
            Space::find($this->spaceId),
            (int) $viewer->id,
            SpaceMember::ROLE_VIEWER,
            (int) $this->owner->id
        );
        $this->access->flush();

        $response = $this->postCommands($viewer, [
            ['id' => 'c1', 'type' => 'note.create', 'args' => [
                'space_id' => $this->spaceId,
                'title' => 'Not mine to write',
            ]],
        ]);

        $response->assertOk();
        $this->assertSame('forbidden', $response->json('results.0.error.code'));
        $this->assertSame(403, $response->json('results.0.error.http_status'));

        $this->asOwnerAgain();
        $this->assertSame(0, Note::count(), 'a refused command must not have applied');
    }

    public function test_a_folder_from_another_board_is_a_rule_violation_not_a_silent_unfiling(): void
    {
        $elsewhere = (int) $this->spaces->create(['name' => 'Payroll'], (int) $this->owner->id)->id;
        $this->access->flush();

        $folder = $this->notes->createFolder($elsewhere, 'Minutes', (int) $this->owner->id);

        $response = $this->postCommands($this->owner, [
            ['id' => 'c1', 'type' => 'note.create', 'args' => [
                'space_id' => $this->spaceId,
                'title' => 'Running order',
                'folder_id' => (int) $folder->id,
            ]],
        ]);

        $response->assertOk();
        $this->assertSame('rule_violation', $response->json('results.0.error.code'));
        $this->assertSame(422, $response->json('results.0.error.http_status'));
        $this->assertSame(0, Note::count(), 'refused, never quietly filed nowhere');
    }

    // -------------------------------------------------- note.create, a day note

    private function personalBoard(): int
    {
        $id = (int) $this->spaces->personalFor((int) $this->owner->id)->id;
        $this->access->flush();

        return $id;
    }

    public function test_a_create_with_a_journal_day_files_the_day_note_on_the_personal_board_and_a_replay_writes_once(): void
    {
        DB::table('note_templates')->insert([
            'tenant_id' => self::TENANT, 'name' => 'daily', 'title' => 'x', 'body' => 'From the template',
            'created_at' => now(), 'updated_at' => now(),
        ]);
        $command = ['id' => 'c1', 'type' => 'note.create', 'args' => [
            'space_id' => $this->personalBoard(),
            'journal_day' => '2026-10-29',
            'client_token' => (string) Str::uuid(),
        ]];

        $first = $this->postCommands($this->owner, [$command])->assertOk();
        $this->app['auth']->forgetGuards();
        $second = $this->postCommands($this->owner, [$command])->assertOk();

        $first->assertJsonPath('results.0.status', 'ok')->assertJsonPath('results.0.data.existing', false)->assertJsonPath('results.0.data.title', '2026-10-29');
        // A replay of the caller's OWN token: nothing else wrote the note, so it is not "existing".
        $second->assertJsonPath('results.0.data.existing', false);
        $this->assertSame($first->json('results.0.data.note_id'), $second->json('results.0.data.note_id'));

        $this->asOwnerAgain();
        $note = Note::findOrFail($first->json('results.0.data.note_id'));
        $this->assertSame('2026-10-29', $note->journal_day->format('Y-m-d'));
        $this->assertSame('From the template', $note->body);
        $this->assertSame(1, Note::whereNotNull('journal_day')->count());
    }

    public function test_a_new_token_for_a_day_that_has_its_note_answers_that_note_as_existing(): void
    {
        $args = ['space_id' => $this->personalBoard(), 'journal_day' => '2026-10-29'];

        $first = $this->postCommands($this->owner, [['id' => 'c1', 'type' => 'note.create', 'args' => $args + ['client_token' => 'one', 'body' => '']]])->assertOk();
        $this->app['auth']->forgetGuards();
        $second = $this->postCommands($this->owner, [['id' => 'c2', 'type' => 'note.create', 'args' => $args + ['client_token' => 'two']]])->assertOk();

        $second->assertJsonPath('results.0.data.existing', true)->assertJsonPath('results.0.data.note_id', $first->json('results.0.data.note_id'));
        $this->asOwnerAgain();
        $this->assertSame('', (string) Note::findOrFail($first->json('results.0.data.note_id'))->body, 'an empty body is kept empty, never the template');
    }

    public function test_a_journal_day_on_a_team_board_is_a_422_rule_violation_and_writes_nothing(): void
    {
        $response = $this->postCommands($this->owner, [
            ['id' => 'c1', 'type' => 'note.create', 'args' => ['space_id' => $this->spaceId, 'journal_day' => '2026-10-29']],
        ]);

        $response->assertOk();
        $this->assertSame('rule_violation', $response->json('results.0.error.code'));
        $this->assertSame(422, $response->json('results.0.error.http_status'));
        $this->asOwnerAgain();
        $this->assertSame(0, Note::count());
    }

    public function test_a_journal_day_that_is_not_a_date_is_refused_by_the_envelope(): void
    {
        $response = $this->postCommands($this->owner, [
            ['id' => 'c1', 'type' => 'note.create', 'args' => ['space_id' => $this->personalBoard(), 'journal_day' => '2026-02-30']],
        ]);

        $this->assertSame(422, $response->json('results.0.error.http_status'));
        $this->asOwnerAgain();
        $this->assertSame(0, Note::count());
    }

    // ------------------------------------------------------------ note.update

    /**
     * ⚠️ THE ONE THAT MATTERS MOST HERE. `TaskNoteService::update()` reads its
     * attributes with `array_key_exists`, so a handler that forwarded the full
     * shape would send `title: ''` and `folder_id: null` on every body-only
     * save — renaming the note to the product's word for an untitled one and
     * tipping it off its shelf, which is exactly the defect the web fixed with
     * `NoteController::writtenFields()`.
     */
    public function test_an_update_carrying_only_a_body_leaves_the_title_and_the_shelf_alone(): void
    {
        $folder = $this->notes->createFolder($this->spaceId, 'Minutes', (int) $this->owner->id);
        $note = $this->notes->create($this->spaceId, [
            'title' => 'Committee, 2 Sep',
            'body' => 'Agreed the budget.',
            'folder_id' => (int) $folder->id,
        ], (int) $this->owner->id);

        $this->postCommands($this->owner, [
            ['id' => 'c1', 'type' => 'note.update', 'args' => [
                'note_id' => (int) $note->id,
                'body' => 'Agreed the budget. Revisit the bar in October.',
            ]],
        ])->assertOk()->assertJsonPath('results.0.status', 'ok');

        $saved = Note::findOrFail((int) $note->id);

        $this->assertSame('Agreed the budget. Revisit the bar in October.', $saved->body);
        $this->assertSame('Committee, 2 Sep', $saved->title);
        $this->assertSame((int) $folder->id, (int) $saved->folder_id);
    }

    public function test_an_update_writes_every_field_it_does_carry(): void
    {
        $note = $this->notes->create($this->spaceId, [
            'title' => 'Draft', 'body' => 'x',
        ], (int) $this->owner->id);

        $this->postCommands($this->owner, [
            ['id' => 'c1', 'type' => 'note.update', 'args' => [
                'note_id' => (int) $note->id,
                'title' => 'Running order',
                'body' => 'Doors at seven.',
            ]],
        ])->assertOk()->assertJsonPath('results.0.data.title', 'Running order');

        $saved = Note::findOrFail((int) $note->id);

        $this->assertSame('Running order', $saved->title);
        $this->assertSame('Doors at seven.', $saved->body);
    }

    /**
     * ⚠️ THE OTHER HALF OF `array_key_exists`, AND THE ONLY ONE THAT MOVES A
     * NOTE. The absent case above proves a body-only save leaves the shelf
     * alone; this proves an explicit `null` is a claim and not an oversight —
     * the distinction the handler, `TaskNoteService::update()` and
     * `NoteEdits.folderId` all carry, and which nothing was checking.
     */
    public function test_an_explicit_null_folder_unfiles_the_note(): void
    {
        $folder = $this->notes->createFolder($this->spaceId, 'Minutes', (int) $this->owner->id);
        $note = $this->notes->create($this->spaceId, [
            'title' => 'Committee, 2 Sep', 'folder_id' => (int) $folder->id,
        ], (int) $this->owner->id);

        $this->postCommands($this->owner, [
            ['id' => 'c1', 'type' => 'note.update', 'args' => [
                'note_id' => (int) $note->id,
                'folder_id' => null,
            ]],
        ])->assertOk()->assertJsonPath('results.0.status', 'ok')
            ->assertJsonPath('results.0.data.folder_id', null);

        $saved = Note::findOrFail((int) $note->id);

        $this->assertNull($saved->folder_id);
        $this->assertSame('Committee, 2 Sep', $saved->title, 'the shelf moved and nothing else did');
    }

    /** `postit_colour` follows the same `array_key_exists` rule the fields above do. */
    public function test_an_update_carrying_only_a_body_leaves_the_colour_alone(): void
    {
        $note = $this->notes->create($this->spaceId, ['title' => 'Draft', 'body' => 'x'], (int) $this->owner->id);
        $note->forceFill(['postit_colour' => 'pink'])->save();

        $this->postCommands($this->owner, [
            ['id' => 'c1', 'type' => 'note.update', 'args' => [
                'note_id' => (int) $note->id,
                'body' => 'y',
            ]],
        ])->assertOk()->assertJsonPath('results.0.status', 'ok');

        $this->assertSame('pink', Note::findOrFail((int) $note->id)->postit_colour);
    }

    public function test_an_update_sets_the_colour(): void
    {
        $note = $this->notes->create($this->spaceId, ['title' => 'Draft', 'body' => 'x'], (int) $this->owner->id);

        $this->postCommands($this->owner, [
            ['id' => 'c1', 'type' => 'note.update', 'args' => [
                'note_id' => (int) $note->id,
                'postit_colour' => 'blue',
            ]],
        ])->assertOk()
            ->assertJsonPath('results.0.status', 'ok')
            ->assertJsonPath('results.0.data.postit_colour', 'blue');

        $this->assertSame('blue', Note::findOrFail((int) $note->id)->postit_colour);
    }

    /** An explicit `null` clears it back to the reader's own default. */
    public function test_an_explicit_null_colour_clears_it(): void
    {
        $note = $this->notes->create($this->spaceId, ['title' => 'Draft', 'body' => 'x'], (int) $this->owner->id);
        $note->forceFill(['postit_colour' => 'pink'])->save();

        $this->postCommands($this->owner, [
            ['id' => 'c1', 'type' => 'note.update', 'args' => [
                'note_id' => (int) $note->id,
                'postit_colour' => null,
            ]],
        ])->assertOk()->assertJsonPath('results.0.data.postit_colour', null);

        $this->assertNull(Note::findOrFail((int) $note->id)->postit_colour);
    }

    public function test_an_update_with_a_colour_off_the_list_is_a_validation_failure(): void
    {
        $note = $this->notes->create($this->spaceId, ['title' => 'Draft', 'body' => 'x'], (int) $this->owner->id);

        $this->postCommands($this->owner, [
            ['id' => 'c1', 'type' => 'note.update', 'args' => [
                'note_id' => (int) $note->id,
                'postit_colour' => 'chartreuse',
            ]],
        ])->assertOk()->assertJsonPath('results.0.status', 'error');

        $this->assertNull(Note::findOrFail((int) $note->id)->postit_colour);
    }

    /**
     * The update's twin of the create's own refusal: `folderFor()` refuses a
     * shelf on another board rather than quietly filing the note nowhere, and
     * a refused command must leave the row exactly as it was.
     */
    public function test_an_update_naming_a_folder_on_another_board_is_a_rule_violation(): void
    {
        $mine = $this->notes->createFolder($this->spaceId, 'Minutes', (int) $this->owner->id);
        $note = $this->notes->create($this->spaceId, [
            'title' => 'Committee, 2 Sep', 'folder_id' => (int) $mine->id,
        ], (int) $this->owner->id);

        $elsewhere = (int) $this->spaces->create(['name' => 'Payroll'], (int) $this->owner->id)->id;
        $this->access->flush();
        $theirs = $this->notes->createFolder($elsewhere, 'Payslips', (int) $this->owner->id);

        $response = $this->postCommands($this->owner, [
            ['id' => 'c1', 'type' => 'note.update', 'args' => [
                'note_id' => (int) $note->id,
                'title' => 'Renamed on the way',
                'folder_id' => (int) $theirs->id,
            ]],
        ]);

        $response->assertOk();
        $this->assertSame('rule_violation', $response->json('results.0.error.code'));
        $this->assertSame(422, $response->json('results.0.error.http_status'));

        $saved = Note::findOrFail((int) $note->id);

        $this->assertSame((int) $mine->id, (int) $saved->folder_id, 'refused, never quietly refiled');
        $this->assertSame('Committee, 2 Sep', $saved->title, 'and the title it carried alongside did not land either');
    }

    public function test_an_update_to_a_note_on_an_invisible_board_is_a_404(): void
    {
        $note = $this->notes->create($this->spaceId, ['title' => 'Secret'], (int) $this->owner->id);

        $stranger = $this->admin('stranger');
        $this->access->flush();

        $response = $this->postCommands($stranger, [
            ['id' => 'c1', 'type' => 'note.update', 'args' => [
                'note_id' => (int) $note->id, 'title' => 'Mine now',
            ]],
        ]);

        $response->assertOk();
        $this->assertSame('not_found', $response->json('results.0.error.code'));
        $this->assertSame(404, $response->json('results.0.error.http_status'));

        $this->asOwnerAgain();
        $this->assertSame('Secret', Note::findOrFail((int) $note->id)->title);
    }

    // ------------------------------------------------------------ note.delete

    public function test_a_delete_bins_the_note_and_a_replay_answers_404(): void
    {
        $note = $this->notes->create($this->spaceId, ['title' => 'Running order'], (int) $this->owner->id);

        $command = ['id' => 'c1', 'type' => 'note.delete', 'args' => ['note_id' => (int) $note->id]];

        $this->postCommands($this->owner, [$command])
            ->assertOk()
            ->assertJsonPath('results.0.status', 'ok')
            ->assertJsonPath('results.0.data.note_id', (int) $note->id);

        $this->assertNull(Note::find((int) $note->id));
        $this->assertNotNull(Note::withTrashed()->findOrFail((int) $note->id)->deleted_at, 'the bin is soft');

        $this->app['auth']->forgetGuards();

        // ⚠️ NOT THE FIRST ANSWER REPEATED. `Note::visibleTo()` does not
        // include trashed rows, so the second application cannot find it —
        // nothing is destroyed twice and nothing records a second `deleted`
        // event. Spelled out because an outbox replaying a whole batch meets
        // this, exactly as it does for `task.delete`.
        $replay = $this->postCommands($this->owner, [$command]);

        $replay->assertOk();
        $this->assertSame('not_found', $replay->json('results.0.error.code'));
        $this->assertSame(404, $replay->json('results.0.error.http_status'));
    }

    // -------------------------------------------------------------- pinning

    public function test_a_pin_sets_pinned_at_and_leaves_updated_at_alone(): void
    {
        $note = $this->notes->create($this->spaceId, ['title' => 'Running order'], (int) $this->owner->id);
        $updatedBefore = Note::find((int) $note->id)->updated_at;

        $this->postCommands($this->owner, [
            ['id' => 'c1', 'type' => 'note.pin', 'args' => ['note_id' => (int) $note->id, 'pinned' => true]],
        ])->assertOk()
            ->assertJsonPath('results.0.status', 'ok')
            ->assertJsonPath('results.0.data.note_id', (int) $note->id);

        $pinned = Note::find((int) $note->id);
        $this->assertNotNull($pinned->pinned_at);
        // ⚠️ `TaskNoteService::pin()`'s own rule — pinning is not an edit to
        // what a note says, so `updated_at` is untouched.
        $this->assertTrue($updatedBefore->equalTo($pinned->updated_at));

        $this->postCommands($this->owner, [
            ['id' => 'c2', 'type' => 'note.pin', 'args' => ['note_id' => (int) $note->id, 'pinned' => false]],
        ])->assertOk()->assertJsonPath('results.0.status', 'ok');

        $this->assertNull(Note::find((int) $note->id)->pinned_at);
    }

    /**
     * ⚠️ REPLAY, NOT A SECOND PRESS — the offline outbox resends a whole
     * batch that already landed, and `pinned: true` twice in a row must not
     * bump `pinned_at` a second time: that would move an already-pinned note
     * to the top of the strip as though it had just been pinned again.
     */
    public function test_a_replayed_pin_on_an_already_pinned_note_does_not_move_it(): void
    {
        $note = $this->notes->create($this->spaceId, ['title' => 'Running order'], (int) $this->owner->id);

        $this->postCommands($this->owner, [
            ['id' => 'c1', 'type' => 'note.pin', 'args' => ['note_id' => (int) $note->id, 'pinned' => true]],
        ])->assertOk()->assertJsonPath('results.0.status', 'ok');

        $firstPin = Note::find((int) $note->id)->pinned_at;
        $this->assertNotNull($firstPin);

        $this->travel(1)->hour();

        $this->postCommands($this->owner, [
            ['id' => 'c2', 'type' => 'note.pin', 'args' => ['note_id' => (int) $note->id, 'pinned' => true]],
        ])->assertOk()->assertJsonPath('results.0.status', 'ok');

        $this->assertTrue($firstPin->equalTo(Note::find((int) $note->id)->pinned_at));
    }

    public function test_a_viewer_may_not_pin_a_note(): void
    {
        $note = $this->notes->create($this->spaceId, ['title' => 'Running order'], (int) $this->owner->id);

        $viewer = $this->admin('viewer');
        $this->spaces->addMember(
            Space::find($this->spaceId),
            (int) $viewer->id,
            SpaceMember::ROLE_VIEWER,
            (int) $this->owner->id
        );
        $this->access->flush();

        $response = $this->postCommands($viewer, [
            ['id' => 'c1', 'type' => 'note.pin', 'args' => ['note_id' => (int) $note->id, 'pinned' => true]],
        ]);

        $response->assertOk();
        $this->assertSame('forbidden', $response->json('results.0.error.code'));

        $this->asOwnerAgain();
        $this->assertNull(Note::find((int) $note->id)->pinned_at);
    }

    public function test_a_viewer_may_not_bin_a_note(): void
    {
        $note = $this->notes->create($this->spaceId, ['title' => 'Running order'], (int) $this->owner->id);

        $viewer = $this->admin('viewer');
        $this->spaces->addMember(
            Space::find($this->spaceId),
            (int) $viewer->id,
            SpaceMember::ROLE_VIEWER,
            (int) $this->owner->id
        );
        $this->access->flush();

        $response = $this->postCommands($viewer, [
            ['id' => 'c1', 'type' => 'note.delete', 'args' => ['note_id' => (int) $note->id]],
        ]);

        $response->assertOk();
        $this->assertSame('forbidden', $response->json('results.0.error.code'));

        $this->asOwnerAgain();
        $this->assertNotNull(Note::find((int) $note->id));
    }

    // ------------------------------------------------------------ the feed

    /**
     * The other half of the round trip: what a command wrote reaches every
     * other device through the walk the feed already had for notes, and a
     * binned note reaches them through the `note` tombstone bucket rather than
     * by quietly ceasing to appear.
     */
    public function test_a_created_note_reaches_the_feed_and_a_binned_one_reaches_its_tombstone(): void
    {
        $made = $this->postCommands($this->owner, [
            ['id' => 'c1', 'type' => 'note.create', 'args' => [
                'space_id' => $this->spaceId, 'title' => 'Running order',
            ]],
        ])->assertOk();

        $noteId = (int) $made->json('results.0.data.note_id');

        $this->app['auth']->forgetGuards();
        $feed = $this->getJson('/api/v1/tasks/sync', $this->headers($this->owner))->assertOk();

        $this->assertSame(
            [$noteId],
            array_map(static fn (array $row): int => (int) $row['id'], (array) $feed->json('notes')),
        );

        $this->app['auth']->forgetGuards();
        $this->postCommands($this->owner, [
            ['id' => 'c1', 'type' => 'note.delete', 'args' => ['note_id' => $noteId]],
        ])->assertOk()->assertJsonPath('results.0.status', 'ok');

        $this->app['auth']->forgetGuards();
        $after = $this->getJson('/api/v1/tasks/sync', $this->headers($this->owner))->assertOk();

        $this->assertContains($noteId, (array) $after->json('tombstones.note'));
    }

    /**
     * ⚠️ A SECOND DEVICE'S PULL, NOT THE FIRST — `TaskNoteService::pin()`
     * deliberately leaves `updated_at` alone, so a walk that marked by it
     * would answer a pin (and an unpin) with nothing new on the very pull
     * that exists to carry them. `notes.touched_at`
     * (`2026_09_24_120000_a_note_says_when_it_changed.php`) is what the feed
     * marks by instead now — this proves the whole chain: the trigger bumps
     * it, `TaskSyncFeed::page()`/`nextMark()` walk it for notes, and a second
     * pull holding the FIRST pull's own cursor still finds the pin.
     */
    public function test_a_pin_and_then_an_unpin_both_reach_a_second_devices_pull(): void
    {
        $note = $this->notes->create($this->spaceId, ['title' => 'Running order'], (int) $this->owner->id);

        $this->app['auth']->forgetGuards();
        // The first device's baseline pull — establishes the cursor a second
        // pull will hold, with nothing about this note left to deliver.
        $baseline = $this->getJson('/api/v1/tasks/sync', $this->headers($this->owner))->assertOk();
        $cursor = (string) $baseline->json('cursor');

        $this->app['auth']->forgetGuards();
        $this->postCommands($this->owner, [
            ['id' => 'c1', 'type' => 'note.pin', 'args' => ['note_id' => (int) $note->id, 'pinned' => true]],
        ])->assertOk()->assertJsonPath('results.0.status', 'ok');

        $this->app['auth']->forgetGuards();
        $afterPin = $this->getJson('/api/v1/tasks/sync?cursor=' . urlencode($cursor), $this->headers($this->owner))->assertOk();

        $pinnedRows = array_values(array_filter(
            (array) $afterPin->json('notes'),
            static fn (array $row): bool => (int) $row['id'] === (int) $note->id
        ));
        $this->assertNotEmpty($pinnedRows, 'the pin never reached the second pull');
        $this->assertNotNull($pinnedRows[0]['pinned_at']);

        $cursorAfterPin = (string) $afterPin->json('cursor');

        $this->app['auth']->forgetGuards();
        $this->postCommands($this->owner, [
            ['id' => 'c2', 'type' => 'note.pin', 'args' => ['note_id' => (int) $note->id, 'pinned' => false]],
        ])->assertOk()->assertJsonPath('results.0.status', 'ok');

        $this->app['auth']->forgetGuards();
        $afterUnpin = $this->getJson('/api/v1/tasks/sync?cursor=' . urlencode($cursorAfterPin), $this->headers($this->owner))->assertOk();

        $unpinnedRows = array_values(array_filter(
            (array) $afterUnpin->json('notes'),
            static fn (array $row): bool => (int) $row['id'] === (int) $note->id
        ));
        $this->assertNotEmpty($unpinnedRows, 'the unpin never reached the second pull');
        $this->assertNull($unpinnedRows[0]['pinned_at']);
    }
}
