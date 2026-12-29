<?php

namespace Tests\Feature;

use App\Models\SavedView;
use App\Models\Space;
use App\Models\SpaceMember;
use App\Models\User;
use App\Services\TaskSavedViewService;
use App\Services\TaskSpaceService;
use Illuminate\Support\Facades\DB;
use Illuminate\Testing\TestResponse;
use Tests\Concerns\BuildsTaskSchema;
use Tests\Concerns\CallsTheApi;
use Tests\TestCase;

/**
 * `view.create` / `view.update` / `view.delete` — the queued twin of
 * `SavedViewController`'s three routes, dev-docs/2026-09-24-mine-views-menu.md
 * Phase 1.
 *
 * Run with:
 *   PIJU_TEST_SUFFIX=vw php vendor/bin/phpunit tests/Feature/SavedViewCommandsTest.php
 */
final class SavedViewCommandsTest extends TestCase
{
    use BuildsTaskSchema, CallsTheApi;

    private User $owner;

    protected function setUp(): void
    {
        parent::setUp();
        $this->buildSchema();
        $this->owner = $this->admin('owner');
    }

    /** @param array<string, mixed> $args */
    private function send(string $type, array $args, ?User $as = null): TestResponse
    {
        $this->owner = $as ?? $this->owner;
        $this->app['auth']->forgetGuards();
        $this->flushApiRoute('api.v1.tasks.commands');

        return $this->postJson('/api/v1/tasks/commands', ['commands' => [
            ['id' => 'c1', 'type' => $type, 'args' => $args],
        ]], $this->headers())->assertOk();
    }

    private function boardModel(string $name, User $owner): Space
    {
        return app(TaskSpaceService::class)->create(['name' => $name], (int) $owner->id);
    }

    private function board(string $name, User $owner): int
    {
        return (int) $this->boardModel($name, $owner)->id;
    }

    private function row(int $id): SavedView
    {
        return SavedView::query()->findOrFail($id);
    }

    public function test_create_lands_on_the_personal_board_in_the_personal_tenant(): void
    {
        $personal = app(TaskSpaceService::class)->personalFor((int) $this->owner->id);

        $id = (int) $this->send('view.create', [
            'client_token' => 'view-tok-1', 'name' => 'My week', 'view' => 'list',
            'scope' => 'all', 'state' => 'due=week',
        ])->assertJsonPath('results.0.status', 'ok')->json('results.0.data.view_id');

        $row = $this->row($id);
        $this->assertSame((int) $personal->id, (int) $row->space_id);
        $this->assertSame((int) $this->owner->id, (int) $row->user_id);
        $this->assertSame('all', $row->scope);
    }

    public function test_a_replayed_client_token_gives_the_same_id(): void
    {
        $args = ['client_token' => 'replay-1', 'name' => 'Mine', 'view' => 'list', 'scope' => 'all', 'state' => ''];

        $first = (int) $this->send('view.create', $args)->json('results.0.data.view_id');
        $again = (int) $this->send('view.create', $args)->json('results.0.data.view_id');

        $this->assertSame($first, $again);
        $this->assertSame(1, SavedView::query()->where('user_id', $this->owner->id)->count());
    }

    public function test_a_colleagues_client_token_in_a_shared_workspace_does_not_return_their_row(): void
    {
        $space = $this->boardModel('Ops', $this->owner);
        $board = (int) $space->id;
        $colleague = $this->admin('colleague');
        app(TaskSpaceService::class)->addMember($space, (int) $colleague->id, SpaceMember::ROLE_EDITOR, (int) $this->owner->id);

        $theirs = app(TaskSavedViewService::class)->create(
            $board, (int) $colleague->id, 'Theirs', 'list', [], false, null, null, 'shared-token'
        );

        $answer = $this->send('view.create', [
            'client_token' => 'shared-token', 'name' => 'Mine', 'view' => 'list',
            'space_id' => $board, 'state' => '',
        ]);

        // ⚠️ REFUSED, NOT ANSWERED WITH THEIR ROW: the token is globally
        // unique, so the insert meets theirs and the batch says so — their id
        // never reaches this reader.
        $answer->assertJsonPath('results.0.error.code', 'duplicate_token')
            ->assertJsonMissingPath('results.0.data.view_id');
        $this->assertSame((int) $colleague->id, (int) $this->row((int) $theirs->id)->user_id);
    }

    public function test_a_duplicate_name_is_refused(): void
    {
        $board = $this->board('Ops', $this->owner);
        $this->send('view.create', ['client_token' => 't1', 'name' => 'Mine', 'view' => 'list', 'space_id' => $board, 'state' => '']);

        $this->send('view.create', ['client_token' => 't2', 'name' => 'Mine', 'view' => 'list', 'space_id' => $board, 'state' => ''])
            ->assertJsonPath('results.0.error.code', 'rule_violation');
    }

    public function test_the_ceiling(): void
    {
        $board = $this->board('Ops', $this->owner);

        for ($at = 0; $at < TaskSavedViewService::MAX_PER_SPACE; $at++) {
            $this->send('view.create', ['client_token' => 'tok-' . $at, 'name' => 'View ' . $at, 'view' => 'list', 'space_id' => $board, 'state' => '']);
        }

        $this->send('view.create', ['client_token' => 'tok-last', 'name' => 'One too many', 'view' => 'list', 'space_id' => $board, 'state' => ''])
            ->assertJsonPath('results.0.error.code', 'rule_violation');
    }

    public function test_create_and_default_clears_siblings_of_the_same_kind_only(): void
    {
        $board = $this->board('Ops', $this->owner);
        $firstBoardId = (int) $this->send('view.create', [
            'client_token' => 't1', 'name' => 'First', 'view' => 'list', 'space_id' => $board, 'state' => '', 'is_default' => true,
        ])->json('results.0.data.view_id');
        $mineId = (int) $this->send('view.create', [
            'client_token' => 't2', 'name' => 'Mine default', 'view' => 'list', 'scope' => 'all', 'state' => '', 'is_default' => true,
        ])->json('results.0.data.view_id');

        $this->send('view.create', [
            'client_token' => 't3', 'name' => 'Second', 'view' => 'list', 'space_id' => $board, 'state' => '', 'is_default' => true,
        ]);

        $this->assertFalse((bool) $this->row($firstBoardId)->fresh()->is_default);
        // A board default never touches the My Tasks default.
        $this->assertTrue((bool) $this->row($mineId)->fresh()->is_default);
    }

    public function test_a_board_view_through_space_id(): void
    {
        $board = $this->board('Ops', $this->owner);

        $id = (int) $this->send('view.create', [
            'client_token' => 't1', 'name' => 'Board view', 'view' => 'board', 'space_id' => $board, 'state' => '',
        ])->assertJsonPath('results.0.status', 'ok')->json('results.0.data.view_id');

        $this->assertSame($board, (int) $this->row($id)->space_id);
        $this->assertNull($this->row($id)->scope);

        // A scope alongside space_id is a board view claiming a workload — refused.
        $this->send('view.create', [
            'client_token' => 't2', 'name' => 'Bad', 'view' => 'board', 'space_id' => $board, 'scope' => 'all', 'state' => '',
        ])->assertJsonPath('results.0.error.code', 'invalid_args');
    }

    public function test_mode_is_kept_only_with_calendar(): void
    {
        $id = (int) $this->send('view.create', [
            'client_token' => 't1', 'name' => 'Agenda', 'view' => 'calendar', 'mode' => 'day', 'scope' => 'all', 'state' => '',
        ])->json('results.0.data.view_id');
        $this->assertSame('day', $this->row($id)->mode);

        $listId = (int) $this->send('view.create', [
            'client_token' => 't2', 'name' => 'A list', 'view' => 'list', 'mode' => 'day', 'scope' => 'all', 'state' => '',
        ])->json('results.0.data.view_id');
        $this->assertNull($this->row($listId)->mode);
    }

    public function test_update_an_update_that_leaves_out_mode_keeps_it(): void
    {
        $id = (int) $this->send('view.create', [
            'client_token' => 't1', 'name' => 'Agenda', 'view' => 'calendar', 'mode' => 'day', 'scope' => 'all', 'state' => '',
        ])->json('results.0.data.view_id');

        $this->send('view.update', ['view_id' => $id, 'view' => 'calendar', 'state' => 'due=week'])
            ->assertJsonPath('results.0.status', 'ok');

        $this->assertSame('day', $this->row($id)->fresh()->mode);
        $this->assertSame('due=week', $this->row($id)->fresh()->state);
    }

    public function test_updates_three_acts_are_atomic(): void
    {
        $board = $this->board('Ops', $this->owner);
        $id = (int) $this->send('view.create', [
            'client_token' => 't1', 'name' => 'Original', 'view' => 'list', 'space_id' => $board, 'state' => '',
        ])->json('results.0.data.view_id');

        $this->send('view.update', [
            'view_id' => $id, 'name' => 'Renamed', 'view' => 'board', 'state' => 'priority=urgent', 'is_default' => true,
        ])->assertJsonPath('results.0.status', 'ok');

        $row = $this->row($id)->fresh();
        $this->assertSame('Renamed', $row->name);
        $this->assertSame('board', $row->view);
        $this->assertSame('priority=urgent', $row->state);
        $this->assertTrue((bool) $row->is_default);

        // A later act refused takes the earlier one with it: the rename runs
        // first, the calendar mode outside `MODES` refuses, and nothing lands.
        $this->send('view.update', [
            'view_id' => $id, 'name' => 'Never', 'view' => 'calendar', 'mode' => 'fortnight', 'state' => '',
        ])->assertJsonPath('results.0.status', 'error');

        $this->assertSame('Renamed', $this->row($id)->fresh()->name);
        $this->assertSame('board', $this->row($id)->fresh()->view);
    }

    public function test_a_replay_racing_the_first_reads_the_winner_back(): void
    {
        // The winner lands between the replay's lookup and its insert: the
        // lookup misses, the index refuses, and the loser answers the winner.
        $personal = (int) app(TaskSpaceService::class)->personalFor((int) $this->owner->id)->id;
        $winner = null;
        DB::listen(function ($query) use (&$winner, $personal): void {
            if ($winner === null && str_contains($query->sql, 'client_token') && str_starts_with(strtolower($query->sql), 'select')) {
                $winner = 0;
                $winner = (int) app(TaskSavedViewService::class)->create(
                    $personal, (int) $this->owner->id, 'First', 'list', [], false, 'all', null, 'race'
                )->id;
            }
        });

        $id = $this->send('view.create', [
            'client_token' => 'race', 'name' => 'Second', 'view' => 'list', 'scope' => 'all', 'state' => '',
        ]);
        $id = (int) $id->assertJsonPath('results.0.status', 'ok')->json('results.0.data.view_id');

        $this->assertSame($winner, $id);
        $this->assertSame(1, SavedView::query()->where('client_token', 'race')->count());
    }

    public function test_delete_and_a_delete_replays_not_found(): void
    {
        $board = $this->board('Ops', $this->owner);
        $id = (int) $this->send('view.create', [
            'client_token' => 't1', 'name' => 'Gone soon', 'view' => 'list', 'space_id' => $board, 'state' => '',
        ])->json('results.0.data.view_id');

        $this->send('view.delete', ['view_id' => $id])->assertJsonPath('results.0.status', 'ok');
        $this->assertNull(SavedView::query()->find($id));

        // A replay of the delete finds nothing left to delete.
        $this->send('view.delete', ['view_id' => $id])->assertJsonPath('results.0.error.code', 'not_found');
    }

    public function test_another_readers_view_id_is_not_found(): void
    {
        $board = $this->board('Ops', $this->owner);
        $theirs = app(TaskSavedViewService::class)->create($board, (int) $this->owner->id, 'Theirs', 'list', []);

        $stranger = $this->admin('stranger');

        $this->send('view.update', ['view_id' => (int) $theirs->id, 'name' => 'Mine now'], $stranger)
            ->assertJsonPath('results.0.error.code', 'not_found');
        $this->send('view.delete', ['view_id' => (int) $theirs->id], $stranger)
            ->assertJsonPath('results.0.error.code', 'not_found');

        $this->assertSame('Theirs', $theirs->fresh()->name);
    }
}
