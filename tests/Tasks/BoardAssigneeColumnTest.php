<?php

namespace Tests\Tasks;

use App\Models\Space;
use App\Models\SpaceMember;
use App\Models\User;
use App\Services\ColumnPreference;
use App\Services\TaskAccessService;
use App\Services\TenantProvisioner;
use App\Support\SpacePath;
use App\Support\Tenancy\TenantContext;
use Illuminate\Support\Facades\DB;
use Tests\TestCase;

/**
 * Whether a board's list opens with an assignee column, and who decides.
 *
 * ⚠️ WHO IS ON THE BOARD IS THE DEFAULT. A space with one person on it has an
 * assignee column answering "you" down every row — the same nothing a `space`
 * column says on a single board — so it opens put away there and opens drawn
 * the moment there are two people to tell apart. `$assignable` is everybody
 * who can READ the space, which is the same list the filter bar's assignee
 * picker offers, not the space's editors.
 *
 * ⚠️ AND IT IS A DEFAULT, NOT A RULE. The heading menu still hides the column,
 * and that choice — stored for THIS board — is respected on a board with
 * twenty people on it. What the default refuses is an INHERITED `-assignee`:
 * {@see \App\Services\ColumnPreference::remember()} writes the admin-wide row
 * from every list a reader arranges, My tasks included, and My tasks offers
 * the column hidden because every row on it is already the reader's own work.
 * Laid over a shared board, that row used to hide the column the board is read
 * through, on a board nobody had ever arranged.
 *
 * Run with:
 *   PIJU_TEST_SUFFIX=assignee php vendor/bin/phpunit tests/Tasks/BoardAssigneeColumnTest.php
 */
final class BoardAssigneeColumnTest extends TestCase
{
    private User $owner;

    private int $colleagueId = 0;

    private int $workspace = 0;

    private int $boardId = 0;

    protected function setUp(): void
    {
        parent::setUp();

        // An admin's first authenticated GET seeds a demo board of its own,
        // which would put a second space — and a second set of people — in
        // front of every assertion here. {@see BoardPageReactTest} disables it
        // for the same reason.
        $this->withoutMiddleware(\App\Http\Middleware\SeedTasksDemoSpace::class);

        $ownerId = (int) DB::connection('pgsql_provisioning')->table('users')->insertGetId([
            'username' => 'assignee_col_owner',
            'email' => 'assignee.col.owner@example.test',
            'full_name' => 'Assignee Column Owner',
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        $this->colleagueId = (int) DB::connection('pgsql_provisioning')->table('users')->insertGetId([
            'username' => 'assignee_col_colleague',
            'email' => 'assignee.col.colleague@example.test',
            'full_name' => 'Assignee Column Colleague',
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        $provisioner = new TenantProvisioner();
        $this->workspace = $provisioner->workspace('Assignee Column Org', ownerId: $ownerId);

        // ⚠️ IN THE WORKSPACE BUT NOT ON THE BOARD, which is the whole point of
        // the solo arm: the board below is PRIVATE, so a workspace seat alone
        // does not put somebody in `adminsWhoCanView()`. On a tenant-visible
        // board every member can read it and no board would ever be solo.
        $provisioner->addMember($this->workspace, $this->colleagueId);

        $this->owner = User::findOrFail($ownerId);

        TenantContext::apply([$this->workspace], $this->workspace);

        $this->boardId = (int) DB::table('spaces')->insertGetId([
            'name' => 'Marketing site',
            'visibility' => Space::VISIBILITY_PRIVATE,
            'owner_user_id' => $ownerId,
            'created_by' => $ownerId,
            'updated_by' => $ownerId,
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        DB::table('space_members')->insert([
            'space_id' => $this->boardId,
            'user_id' => $ownerId,
            'role' => SpaceMember::ROLE_OWNER,
            'created_by' => $ownerId,
            'created_at' => now(),
        ]);

        app(TaskAccessService::class)->flush();
    }

    // ------------------------------------------------------------ the default

    /**
     * ⛔ THE HEADLINE, first half. A board nobody else can read draws no
     * assignee column until its reader asks for one.
     */
    public function test_a_solo_board_puts_the_assignee_column_away(): void
    {
        $this->assertTrue($this->assigneeColumn()['hidden']);
    }

    /**
     * ⛔ THE HEADLINE, second half — the thing asked for. The moment a second
     * person can read the board, "who is this for" is a real question and the
     * column is drawn without anybody turning it on.
     */
    public function test_a_second_person_on_the_board_draws_it(): void
    {
        $this->addColleague();

        $this->assertFalse($this->assigneeColumn()['hidden']);
    }

    // ------------------------------------------ what a stored row may overrule

    /**
     * ⚠️ THE DEFECT THIS WAS WRITTEN FOR. `remember()` writes the admin-wide
     * row from every list — so arranging columns ONCE on My tasks, where the
     * assignee column is offered hidden, stored `-assignee` as this reader's
     * default for every board they had not yet arranged.
     */
    public function test_an_inherited_arrangement_does_not_hide_it_on_a_shared_board(): void
    {
        $this->addColleague();

        app(ColumnPreference::class)->remember(
            (int) $this->owner->id,
            ColumnPreference::ANY_SPACE,
            ['due', '-assignee', 'labels', 'priority']
        );

        $column = $this->assigneeColumn();

        $this->assertFalse($column['hidden'], 'an inherited `-assignee` must not hide a shared board\'s column.');
    }

    /**
     * ⚠️ AND THE READER IS STILL IN CHARGE OF THIS BOARD. Hiding the column
     * from its own heading menu stores a row for THIS space, and that answer
     * is about this space — nothing above may overrule it.
     */
    public function test_the_readers_own_choice_on_this_board_still_hides_it(): void
    {
        $this->addColleague();

        app(ColumnPreference::class)->remember(
            (int) $this->owner->id,
            $this->boardId,
            ['due', '-assignee', 'labels', 'priority']
        );

        $this->assertTrue($this->assigneeColumn()['hidden']);
    }

    // ----------------------------------------------------------------- helpers

    /**
     * The list view's own assignee heading, as the React screen is handed it.
     *
     * @return array<string, mixed>
     */
    private function assigneeColumn(): array
    {
        $props = $this->actingAs($this->owner)
            ->get(SpacePath::for($this->boardId, 'Marketing site') . '?view=list')
            ->inertiaProps();

        foreach (($props['columns'] ?? []) as $column) {
            if (($column['key'] ?? null) === 'assignee') {
                return $column;
            }
        }

        $this->fail('the list offered no assignee column at all.');
    }

    /**
     * Put the second person on the board itself, and forget what the access
     * service worked out while they were not on it.
     *
     * @return void
     */
    private function addColleague(): void
    {
        TenantContext::actIn($this->workspace);

        DB::table('space_members')->insert([
            'space_id' => $this->boardId,
            'user_id' => $this->colleagueId,
            'role' => SpaceMember::ROLE_EDITOR,
            'created_by' => (int) $this->owner->id,
            'created_at' => now(),
        ]);

        app(TaskAccessService::class)->flush();
    }
}
