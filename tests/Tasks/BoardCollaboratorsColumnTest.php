<?php

namespace Tests\Tasks;

use App\Models\Space;
use App\Models\SpaceMember;
use App\Models\User;
use App\Services\TaskAccessService;
use App\Services\TenantProvisioner;
use App\Support\SpacePath;
use App\Support\Tenancy\TenantContext;
use Illuminate\Support\Facades\DB;
use Tests\TestCase;

/**
 * The collaborators column on a board, which `/mine` had and a board did not.
 *
 * ⚠️ THE COLUMN MEANS SOMETHING ELSE ON EACH SURFACE, and that is the whole
 * subject of this file. `TaskSort::COLLABORATORS` is documented as "other
 * people participating in the task", which is right on `/mine`, where every
 * row is already the reader's own work — so
 * {@see \App\Services\Mine\TaskWireRow::collaboratorIdsFor()} drops the
 * assignee AND the reader there. A board's column answers "who is on this
 * card": a reader following a colleague's card belongs in that answer, and
 * hiding their own disc hides the one row they most need to spot. The drawer
 * ({@see \App\Http\Controllers\TaskController::peopleFor()}) has always listed
 * them.
 *
 * ⚠️ ONE FACT DECIDES BOTH THE DISCS AND THE ADD MENU.
 * `collaboratorsIncludeReader` is set by {@see \App\Services\Board\BoardWireData::for()},
 * read into `$ctx` by {@see \App\Services\MineWire::rowContext()} for the
 * discs, and shipped on the list response for `ListHost.tsx`'s own
 * `collaboratorOptionsFor()` — a column showing one set and offering another
 * is exactly what two reads of the same question would produce.
 *
 * ⚠️ AND THE DEFAULT IS THE ASSIGNEE COLUMN'S, for the reason
 * {@see BoardAssigneeColumnTest} states: the two answer one question between
 * them, so a solo board offers neither.
 *
 * Run with:
 *   PIJU_TEST_SUFFIX=collab php vendor/bin/phpunit tests/Tasks/BoardCollaboratorsColumnTest.php
 */
final class BoardCollaboratorsColumnTest extends TestCase
{
    private User $reader;

    private int $assigneeId = 0;

    private int $otherId = 0;

    private int $workspace = 0;

    private int $boardId = 0;

    private int $taskId = 0;

    protected function setUp(): void
    {
        parent::setUp();

        // {@see BoardAssigneeColumnTest} disables it for the same reason: a
        // demo board would put a second space, and a second set of people, in
        // front of every assertion here.
        $this->withoutMiddleware(\App\Http\Middleware\SeedTasksDemoSpace::class);

        $readerId = $this->person('collab_reader', 'Collaborators Reader');
        $this->assigneeId = $this->person('collab_assignee', 'Collaborators Assignee');
        $this->otherId = $this->person('collab_other', 'Collaborators Other');

        $provisioner = new TenantProvisioner();
        $this->workspace = $provisioner->workspace('Collaborators Org', ownerId: $readerId);
        $provisioner->addMember($this->workspace, $this->assigneeId);
        $provisioner->addMember($this->workspace, $this->otherId);

        $this->reader = User::findOrFail($readerId);

        TenantContext::apply([$this->workspace], $this->workspace);

        $this->boardId = (int) DB::table('spaces')->insertGetId([
            'name' => 'Marketing site',
            'visibility' => Space::VISIBILITY_PRIVATE,
            'owner_user_id' => $readerId,
            'created_by' => $readerId,
            'updated_by' => $readerId,
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        // Only the reader, so the board starts SOLO — the other two are put on
        // it by the tests that want a shared one.
        DB::table('space_members')->insert([
            'space_id' => $this->boardId,
            'user_id' => $readerId,
            'role' => SpaceMember::ROLE_OWNER,
            'created_by' => $readerId,
            'created_at' => now(),
        ]);

        $this->seedCard();

        app(TaskAccessService::class)->flush();
    }

    // ------------------------------------------------------------ the default

    public function test_a_solo_board_puts_the_collaborators_column_away(): void
    {
        $this->assertTrue($this->column()['hidden']);
    }

    public function test_a_shared_board_draws_it(): void
    {
        $this->share();

        $this->assertFalse($this->column()['hidden']);
    }

    /**
     * ⚠️ BESIDE THE ASSIGNEE, in the order somebody who has arranged nothing
     * gets. The two answer one question between them, so a reader meets them
     * together rather than with Due and Priority in between.
     */
    public function test_it_is_offered_next_to_the_assignee(): void
    {
        $this->share();

        $keys = array_column($this->props()['columns'], 'key');
        $assignee = array_search('assignee', $keys, true);

        $this->assertNotFalse($assignee);
        $this->assertSame('collaborators', $keys[$assignee + 1] ?? null);
    }

    // -------------------------------------------------------------- the discs

    /**
     * ⛔ THE HEADLINE. A board's card names everybody following it except its
     * assignee, WHO HAS A COLUMN OF THEIR OWN — and the reader is one of them.
     *
     * **Regression:** `collaboratorIdsFor()` reverting to the `/mine` rule, or
     * `SpaceController` dropping `followers` from its eager load, which is the
     * quieter failure of the two: the relation is tested with
     * `relationLoaded()` rather than touched, so an unloaded one reads as
     * "nobody" on every card instead of erroring.
     */
    public function test_the_row_names_every_follower_but_the_assignee_and_includes_the_reader(): void
    {
        $this->share();

        $row = $this->row();

        $this->assertEqualsCanonicalizing(
            [(int) $this->reader->id, $this->otherId],
            $row['collaboratorIds'] ?? [],
            'a board names the reader among the collaborators; only the assignee is left out.'
        );
    }

    /**
     * The discs are drawn from `people`, so a collaborator absent from that
     * dictionary is a row that ships an id and draws nothing.
     */
    public function test_every_collaborator_is_in_the_people_dictionary(): void
    {
        $this->share();

        $props = $this->props();

        foreach ($this->row()['collaboratorIds'] ?? [] as $id) {
            $this->assertArrayHasKey((string) $id, $props['people'], "person {$id} draws no disc.");
        }
    }

    // ------------------------------------------------------ the surface split

    /**
     * ⚠️ THE ONE FACT, ON THE WIRE. `ListHost.tsx` reads it to decide whether
     * the add menu offers the reader; the discs above were built from the same
     * value in `rowContext()`.
     */
    public function test_the_board_tells_the_browser_the_reader_counts(): void
    {
        $this->share();

        $this->assertTrue($this->props()['collaboratorsIncludeReader']);
    }

    /**
     * ⚠️ AND `/mine` IS UNCHANGED. Nothing sets the key there, so
     * `rowContext()` falls back to false and the column keeps meaning "other
     * people" — the surface split is one board saying so, never `/mine`
     * saying it does not.
     *
     * ⚠️ NOTHING IS TURNED ON FOR THIS ONE ANY MORE. It used to set
     * `tasks.react_mine` true, because `/mine` answered Blade with the flag off
     * and a Blade page carries no props to read. Work surfaces stage 7 deleted
     * the flag and the Blade page, so `/mine` answers Inertia to every reader
     * and the props are simply there.
     */
    public function test_my_tasks_still_leaves_the_reader_out(): void
    {
        $props = $this->actingAs($this->reader)->get('/mine?view=list')->inertiaProps();

        $this->assertFalse($props['collaboratorsIncludeReader']);
    }

    // ----------------------------------------------------------------- helpers

    /**
     * The board's list response, as the React screen is handed it.
     *
     * @return array<string, mixed>
     */
    private function props(): array
    {
        return $this->actingAs($this->reader)
            ->get(SpacePath::for($this->boardId, 'Marketing site') . '?view=list')
            ->inertiaProps();
    }

    /**
     * The collaborators heading.
     *
     * @return array<string, mixed>
     */
    private function column(): array
    {
        foreach ($this->props()['columns'] ?? [] as $column) {
            if (($column['key'] ?? null) === 'collaborators') {
                return $column;
            }
        }

        $this->fail('the list offered no collaborators column at all.');
    }

    /**
     * The one card on the board, as a wire row.
     *
     * @return array<string, mixed>
     */
    private function row(): array
    {
        foreach ($this->props()['tasks'] ?? [] as $task) {
            if ((int) ($task['id'] ?? 0) === $this->taskId) {
                return $task;
            }
        }

        $this->fail('the board drew no row for the seeded card.');
    }

    /**
     * Put the other two on the board, and forget what the access service
     * worked out while they were not on it.
     *
     * @return void
     */
    private function share(): void
    {
        TenantContext::actIn($this->workspace);

        DB::table('space_members')->insert([
            [
                'space_id' => $this->boardId,
                'user_id' => $this->assigneeId,
                'role' => SpaceMember::ROLE_EDITOR,
                'created_by' => (int) $this->reader->id,
                'created_at' => now(),
            ],
            [
                'space_id' => $this->boardId,
                'user_id' => $this->otherId,
                'role' => SpaceMember::ROLE_EDITOR,
                'created_by' => (int) $this->reader->id,
                'created_at' => now(),
            ],
        ]);

        app(TaskAccessService::class)->flush();
    }

    /**
     * One card, assigned to one person and followed by two others — the
     * reader among them, which is the shape the headline turns on.
     *
     * @return void
     */
    private function seedCard(): void
    {
        TenantContext::actIn($this->workspace);

        $readerId = (int) $this->reader->id;

        $this->taskId = (int) DB::table('tasks')->insertGetId([
            'space_id' => $this->boardId,
            'title' => 'Rewrite the pricing page',
            'client_token' => 'collab-card-' . uniqid('', true),
            'type' => 'task',
            'priority' => 'medium',
            'assigned_to' => $this->assigneeId,
            'created_by' => $readerId,
            'updated_by' => $readerId,
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        DB::table('space_links')->insert([
            'task_id' => $this->taskId,
            'space_id' => $this->boardId,
            'section_id' => null,
            'rank' => 'a00001',
            'is_home' => true,
            'is_listed' => true,
            'linked_at' => now(),
            'linked_by' => $readerId,
        ]);

        // ⚠️ THE ASSIGNEE FOLLOWS IT TOO, which is the ordinary state — a
        // person put on a card is subscribed to it. The column must drop them
        // anyway, because the assignee column beside it already names them.
        DB::table('followers')->insert([
            ['task_id' => $this->taskId, 'user_id' => $readerId, 'created_at' => now()],
            ['task_id' => $this->taskId, 'user_id' => $this->assigneeId, 'created_at' => now()],
            ['task_id' => $this->taskId, 'user_id' => $this->otherId, 'created_at' => now()],
        ]);
    }

    /**
     * @param string $username
     * @param string $fullName
     * @return int
     */
    private function person(string $username, string $fullName): int
    {
        return (int) DB::connection('pgsql_provisioning')->table('users')->insertGetId([
            'username' => $username,
            'email' => str_replace('_', '.', $username) . '@example.test',
            'full_name' => $fullName,
            'created_at' => now(),
            'updated_at' => now(),
        ]);
    }
}
