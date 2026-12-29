<?php

namespace SentientOS\Tests\Tasks;

use App\Models\User;
use App\Models\Task;
use App\Models\Space;
use App\Services\TaskAccessDenied;
use App\Services\TaskAccessService;
use App\Services\TaskNotifier;
use App\Services\TaskRuleViolation;
use App\Services\TaskSpaceService;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Inertia\Testing\AssertableInertia;
use Tests\TestCase;

/**
 * The space an admin has of their own.
 *
 * ⚠️ IT IS AN ORDINARY SPACE, and that is the whole design. Letting a task have
 * no space would mean `tasks.space_id` becoming nullable and "access is a
 * property of the space" — the sentence every query scope and every write check
 * in this product rests on — acquiring an exception. A private space owned by one
 * admin says the same thing with the rules that already exist.
 *
 * What is worth pinning is mostly what must NOT happen:
 *
 *  - a second one must never be made for the same admin;
 *  - nobody else may read it, or name it in a request;
 *  - a task added to it must be ASSIGNED to them, or it lands somewhere My
 *    Tasks does not list and the reader has no way back to it;
 *  - it must not be creatable by somebody who cannot write in the module.
 *
 * Run with:
 *   docker exec -e DB_CONNECTION=sqlite -e DB_DATABASE=:memory: sentient-os-app \
 *     php vendor/bin/phpunit tests/Tasks/PersonalSpaceTest.php
 */
final class PersonalSpaceTest extends TestCase
{
    // For memberless(), the boundary that replaced the module grants.
    use \Tests\Concerns\BuildsTaskSchema;

    private const MIGRATIONS = [
        '2026_08_17_153236_create_task_teams_and_spaces',
        '2026_08_18_203900_add_personal_admin_to_task_spaces',
        '2026_08_17_155804_create_task_sections_and_tasks',
        // ⚠️ A TASK'S BOARD MEMBERSHIP, written by TaskService::insert() on
        // every create — a task with no row here is invisible to every board
        // query in the product, so this is needed wherever `tasks` is.
        '2026_08_23_120000_create_task_space_links',
        // Where a card sits on a board is the membership's fact and no longer a
        // column on `tasks` — this drops the mirror, so a fixture without it
        // tests a schema that no instance has.
        '2026_08_23_150000_drop_section_and_position_from_tasks',
        // Every task carries the activity it is work on, and TaskService::insert()
        // writes the column on every create — so it is needed wherever `tasks` is.
        '2026_08_18_210000_add_project_activity_to_tasks',
        // The drawer payload reads the time logged on every open, so this is
        // needed wherever a task is read.
        '2026_08_18_214500_create_task_time_entries',
        '2026_08_18_165746_add_type_and_approval_to_tasks',
        '2026_08_18_165747_create_task_custom_field_tables',
        '2026_08_17_172540_create_task_collaboration_tables',
        '2026_08_31_120000_add_space_id_to_task_events',
        '2026_08_31_140000_allow_board_rows_in_task_events',
        // A file can arrive with a comment, so `task_attachments` carries the
        // comment that brought it — the drawer payload eager-loads that
        // relation on every open.
        '2026_08_24_082314_add_comment_id_to_task_attachments',
        '2026_08_18_103730_create_task_notifications_table',
        '2026_08_18_144405_create_task_recurrences_table',
        // Turns every `user_id` above into `user_id`. Its POSITION here does
        // not matter — buildSchema() runs it last whatever the order.
        '2026_09_01_092000_rename_task_admin_columns_to_user',
    ];

    private TaskAccessService $access;
    private TaskSpaceService $spaces;
    private User $owner;
    private User $other;

    protected function setUp(): void
    {
        parent::setUp();


        $this->buildSchema();

        $this->access = app(TaskAccessService::class);
        $this->access->flush();
        $this->spaces = new TaskSpaceService($this->access, new TaskNotifier($this->access));

        $this->owner = $this->admin('owner', ['module_tasks_view', 'module_tasks_edit']);
        $this->other = $this->admin('other', ['module_tasks_view', 'module_tasks_edit']);
        $this->access->flush();
    }

    public function test_it_is_made_on_first_use_and_never_twice(): void
    {
        $first = $this->spaces->personalFor((int) $this->owner->id);
        $second = $this->spaces->personalFor((int) $this->owner->id);

        $this->assertSame((int) $first->id, (int) $second->id, 'A second personal space was made.');
        $this->assertSame(
            1,
            Space::where('personal_user_id', $this->owner->id)->count()
        );
    }

    /**
     * ⚠️ Private, and owned. Those two facts are what make every existing
     * access check do the right thing about it without knowing it is personal.
     */
    public function test_it_is_private_and_owned_by_the_admin_it_belongs_to(): void
    {
        $space = $this->spaces->personalFor((int) $this->owner->id);

        $this->assertSame(Space::VISIBILITY_PRIVATE, $space->visibility);
        $this->assertSame((int) $this->owner->id, (int) $space->owner_user_id);
        $this->assertSame((int) $this->owner->id, (int) $space->personal_user_id);

        $this->assertDatabaseHas('space_members', [
            'space_id' => $space->id,
            'user_id' => $this->owner->id,
            'role' => 'owner',
        ]);
    }

    /**
     * ⚠️ WHAT A CARD, A CHIP, A ROW AND THE DRAWER ALL CALL IT. Four screens
     * name the board a task came off, and each working it out for itself is how
     * the same task says "My tasks" in one place and "Personal task" in the
     * next.
     *
     * ⚠️ Answered against THE READER. Another admin's personal board is
     * unreadable by construction, so this cannot be reached today — but if it
     * ever is, it must be named rather than described, because "Personal task"
     * said about somebody else's board is a lie.
     */
    public function test_the_personal_board_is_described_rather_than_named(): void
    {
        $space = $this->spaces->personalFor((int) $this->owner->id);

        $this->assertSame(__('app.personal_task'), $space->contextLabel((int) $this->owner->id, [(int) $space->id]));
        $this->assertSame($space->name, $space->contextLabel((int) $this->other->id, [(int) $space->id]));
        // Nobody signed in: no reader, so no claim about whose board it is.
        $this->assertSame($space->name, $space->contextLabel(null, [(int) $space->id]));
    }

    /** An ordinary board is called by its name, to everybody. */
    public function test_a_shared_board_is_called_by_its_name(): void
    {
        $space = $this->spaces->create(['name' => 'Ops'], (int) $this->owner->id);

        $this->assertSame('Ops', $space->contextLabel((int) $this->owner->id, [(int) $space->id]));
        $this->assertSame('Ops', $space->contextLabel((int) $this->other->id, [(int) $space->id]));
    }

    public function test_nobody_else_can_see_it(): void
    {
        $space = $this->spaces->personalFor((int) $this->owner->id);
        $this->access->flush();

        $this->assertTrue($this->access->canView((int) $space->id, (int) $this->owner->id));
        $this->assertFalse(
            $this->access->canView((int) $space->id, (int) $this->other->id),
            'Somebody else could read a personal space.'
        );

        $visible = Space::visibleTo((int) $this->other->id)->pluck('id')->all();
        $this->assertNotContains((int) $space->id, $visible);
    }

    /**
     * Two admins each get their own, and neither is the other's.
     */
    public function test_each_admin_gets_a_different_one(): void
    {
        $mine = $this->spaces->personalFor((int) $this->owner->id);
        $theirs = $this->spaces->personalFor((int) $this->other->id);

        $this->assertNotSame((int) $mine->id, (int) $theirs->id);
    }

    /**
     * ⚠️ It is the one space a reader cannot replace — every "add to my tasks"
     * resolves to it — so an archived one is brought back rather than leaving
     * nothing for a personal task to go into.
     */
    public function test_an_archived_personal_space_comes_back(): void
    {
        $space = $this->spaces->personalFor((int) $this->owner->id);

        DB::table('spaces')->where('id', $space->id)->update(['archived_at' => now()]);

        $again = $this->spaces->personalFor((int) $this->owner->id);

        $this->assertSame((int) $space->id, (int) $again->id);
        $this->assertNull($again->archived_at, 'It stayed archived, so nothing could be added to it.');
    }

    /**
     * ⚠️ SOMEBODY IN NO WORKSPACE, WHERE THIS ASKED FOR A VIEW-ONLY ADMIN.
     * `personalFor()` refuses whoever `canEditApp()` refuses, and that is
     * membership here — the module's two grants were the host's. The person it
     * still keeps out is an account that belongs to no workspace, which is
     * the real edge: a last membership removed while somebody was signed in.
     */
    public function test_it_is_refused_to_somebody_in_no_workspace(): void
    {
        $reader = $this->memberless('reader');
        $this->access->flush();

        $this->expectException(TaskAccessDenied::class);
        $this->spaces->personalFor((int) $reader->id);
    }

    // ------------------------------------------------------- and not shared

    /**
     * ⚠️ NOT A PERMISSION CHECK — the owner passes every permission there is on
     * their own space, which is exactly why hiding the control is not enough.
     * "My tasks" with a second member in it is a shared board still called "my
     * tasks", and everything already written inside it was written on the
     * understanding that nobody else would read it.
     */
    public function test_nobody_can_be_added_to_it(): void
    {
        $space = $this->spaces->personalFor((int) $this->owner->id);

        try {
            $this->spaces->addMember($space, (int) $this->other->id, 'editor', (int) $this->owner->id);
            $this->fail('A member was added to a personal space.');
        } catch (TaskRuleViolation $e) {
            // Expected.
        }

        $this->assertSame(
            0,
            DB::table('space_members')
                ->where('space_id', $space->id)
                ->where('user_id', $this->other->id)
                ->count()
        );
        $this->assertFalse(
            $this->access->canView((int) $space->id, (int) $this->other->id),
            'The refusal did not hold: somebody else can read the space.'
        );
    }

    public function test_no_team_can_be_granted_a_role_on_it(): void
    {
        $space = $this->spaces->personalFor((int) $this->owner->id);

        $teamId = (int) DB::table('teams')->insertGetId([
            'name' => 'Fundraising',
            'created_by' => (int) $this->owner->id,
            'created_at' => now(),
        ]);

        try {
            $this->spaces->grantTeam($space, $teamId, 'editor', (int) $this->owner->id);
            $this->fail('A team was granted a role on a personal space.');
        } catch (TaskRuleViolation $e) {
            // Expected.
        }

        $this->assertSame(0, DB::table('space_teams')->where('space_id', $space->id)->count());
    }

    /**
     * ⚠️ `module` is the one that matters — it would hand the space to every
     * admin who can open the Tasks module at all, in a single change nobody
     * would think of as sharing.
     */
    public function test_its_visibility_cannot_be_changed(): void
    {
        $space = $this->spaces->personalFor((int) $this->owner->id);

        try {
            $this->spaces->changeVisibility($space, Space::VISIBILITY_MODULE, (int) $this->owner->id);
            $this->fail('A personal space was made visible to the module.');
        } catch (TaskRuleViolation $e) {
            // Expected.
        }

        $this->assertSame(
            Space::VISIBILITY_PRIVATE,
            (string) Space::findOrFail($space->id)->visibility
        );
    }

    /**
     * ⚠️ THE UNIQUE KEY IS THE REASON, not sentiment. `deleted_at` is invisible
     * to Eloquent and visible to the key on `personal_user_id`, so a deleted
     * personal space is one that can never be replaced: every later
     * `personalFor()` would find nothing, insert, and hit the key.
     */
    public function test_it_cannot_be_deleted(): void
    {
        $space = $this->spaces->personalFor((int) $this->owner->id);

        try {
            $this->spaces->delete($space, (int) $this->owner->id);
            $this->fail('A personal space was deleted.');
        } catch (TaskRuleViolation $e) {
            // Expected.
        }

        $this->assertSame(
            (int) $space->id,
            (int) $this->spaces->personalFor((int) $this->owner->id)->id
        );
    }

    /**
     * And one deleted some other way — a script, a hand-written query — comes
     * back rather than stranding its admin behind that key.
     */
    public function test_one_deleted_some_other_way_comes_back(): void
    {
        $space = $this->spaces->personalFor((int) $this->owner->id);
        $space->delete();

        $again = $this->spaces->personalFor((int) $this->owner->id);

        $this->assertSame((int) $space->id, (int) $again->id);
        $this->assertNull($again->deleted_at);
        $this->assertSame(1, Space::withTrashed()->where('personal_user_id', $this->owner->id)->count());
    }

    /**
     * ⚠️ THE HTTP SURFACE, because the screen hiding the control is
     * presentation and a POST does not read the screen.
     */
    public function test_the_endpoints_refuse_it_too(): void
    {
        $space = $this->spaces->personalFor((int) $this->owner->id);

        $this->actingAs($this->owner)
            ->postJson('/spaces/' . $space->id . '/members', [
                'user_id' => (int) $this->other->id,
                'role' => 'editor',
            ])
            ->assertStatus(422);

        $this->actingAs($this->owner)
            ->postJson('/spaces/' . $space->id . '/visibility', ['visibility' => 'tenant'])
            ->assertStatus(422);

        $this->actingAs($this->owner)
            ->postJson('/spaces/' . $space->id . '/delete')
            ->assertStatus(422);

        $this->assertFalse(
            $this->access->canView((int) $space->id, (int) $this->other->id),
            'One of the endpoints let somebody else in.'
        );
    }

    /**
     * ⚠️ IT IS ALREADY IN THE RAIL, above the pinned boards, so pinning it
     * would draw the same space twice — once as itself and once as somebody's
     * shortcut to itself.
     *
     * The header does not draw the button, and the endpoint refuses anyway: a
     * control nobody rendered is still a URL anybody can post to.
     */
    public function test_it_cannot_be_pinned_because_it_is_already_in_the_rail(): void
    {
        $space = $this->spaces->personalFor((int) $this->owner->id);

        \App\Services\Admin\AdminAuthService::clearCache();

        $this->actingAs($this->owner)
            ->postJson('/spaces/' . $space->id . '/pin', ['pinned' => true])
            ->assertStatus(422);

        $this->assertSame(
            [],
            app(\App\Services\TaskSpacePins::class)->forRail((int) $this->owner->id)
        );

        // ⚠️ CONVERTED: `/mine` answers Inertia unconditionally now, so
        // `tasks-pin-toggle` (a Blade class with no prop of its own) is gone
        // from this response's markup regardless of what the masthead draws.
        // The fact it stood for is `mast.pin` — {@see \App\Services\Mine\MineScreen::mast()}'s
        // own bundle carries no `pin` key at all (unlike
        // {@see \App\Services\SpaceMast::for()}'s real-board bundle below),
        // so `inertiaProps('mast.pin')` (`Arr::get` on a missing key)
        // answers `null` exactly where the header draws no button.
        $this->assertNull(
            $this->actingAs($this->owner)->get('/mine')->assertStatus(200)->inertiaProps('mast.pin'),
            'The board offered a pin it would refuse.'
        );

        // And the same assertion on a shared board, or the one above would
        // pass just as well if the toggle had been deleted outright.
        //
        // ⚠️ CONVERTED: `/spaces/{id}` answers Inertia now
        // ({@see \App\Http\Controllers\SpaceController::show()}), so
        // `tasks-pin-toggle` (a Blade class with no prop of its own) is gone
        // from this response's markup. The fact it stood for is
        // `mast.pin` — {@see \App\Services\SpaceMast::for()}'s own
        // `'pin' => $personal ? null : self::pin(...)`: `null` is exactly
        // "the header does not draw the button", drawn only for a board that
        // is not the personal one.
        $shared = $this->spaces->create(['name' => 'Ops'], (int) $this->owner->id);
        $this->access->flush();

        $this->assertNotNull(
            $this->actingAs($this->owner)->get('/spaces/' . $shared->id)->assertStatus(200)->inertiaProps('mast.pin'),
            'a shared board must offer the pin toggle.'
        );
    }

    /**
     * ⚠️ IT RENDERS AT ITS OWN PATH rather than bouncing to an id. The one
     * board nobody should have to learn a URL for was the one whose URL kept
     * appearing in the address bar.
     *
     * ⚠️ RE-POINTED AT THE `tabs` PROP, NOT THE RENDERED `href="…"` MARKUP —
     * `/mine` answers Inertia unconditionally now, and the view switcher is
     * drawn client-side off {@see \App\Services\Mine\MineScreen::tabs()},
     * which builds every href off the literal `'/mine'` base it is called
     * with ({@see \App\Services\SpaceTabStrip::for()}'s own `$href` closure),
     * never off the space's own id — exactly the fact this test exists to
     * pin, read off the wire instead of scraped out of rendered HTML.
     */
    public function test_it_has_a_path_of_its_own_and_keeps_it(): void
    {
        \App\Services\Admin\AdminAuthService::clearCache();

        $tabs = $this->actingAs($this->owner)
            ->get('/mine')
            ->assertStatus(200)
            ->inertiaProps('tabs');

        $space = $this->spaces->personalFor((int) $this->owner->id);

        $list = null;

        foreach ($tabs['items'] as $item) {
            if ($item['key'] === 'list') {
                $list = $item;
                break;
            }
        }

        $this->assertNotNull($list, 'the tab strip must carry a list tab.');

        // Every self-link on the page says /mine: a view switcher built from
        // the id would move the reader onto the numbered URL the moment they
        // changed view.
        $this->assertSame('/mine?view=list', $list['href']);
        $this->assertNotSame('/' . $space->id . '?view=list', $list['href']);
    }

    /**
     * ⚠️ NOT RENAMED, NOT RECOLOURED, NOT LINKED TO A PROJECT. Its name is how
     * the reader recognises the one space every "add to my tasks" resolves to,
     * and a project link would roll their private work into somebody else's
     * budget. One call covers all four, because update() takes them together.
     */
    public function test_it_cannot_be_renamed_or_linked_to_a_project(): void
    {
        $space = $this->spaces->personalFor((int) $this->owner->id);
        $name = (string) $space->name;

        try {
            $this->spaces->update(
                $space,
                ['name' => 'Team stuff', 'color' => '#ff0000', 'project_id' => 4],
                (int) $this->owner->id
            );
            $this->fail('A personal space was renamed.');
        } catch (TaskRuleViolation $e) {
            // Expected.
        }

        $fresh = Space::findOrFail($space->id);

        $this->assertSame($name, (string) $fresh->name);
        $this->assertNull($fresh->project_id);
    }

    /**
     * Archiving it was an act that did not last: personalFor() un-archives, so
     * the next personal task undid it.
     */
    public function test_it_cannot_be_archived(): void
    {
        $space = $this->spaces->personalFor((int) $this->owner->id);

        $this->expectException(TaskRuleViolation::class);
        $this->spaces->archive($space, (int) $this->owner->id);
    }

    /**
     * ⚠️ ITS SETTINGS SCREEN IS THE HALF THAT SHAPES THE WORK — sections, labels
     * and fields — and none of the half that shapes the space. Everything else
     * on that page is an act this space refuses, and a control whose endpoint
     * answers 422 is worse than no control.
     */
    public function test_its_settings_screen_shapes_the_work_and_not_the_space(): void
    {
        $space = $this->spaces->personalFor((int) $this->owner->id);

        \App\Services\Admin\AdminAuthService::clearCache();
        $this->access->flush();

        // ⚠️ THE PAGE IS REACT NOW (work surfaces page 9). `sections`,
        // `labels` and `fields` are always present as props, so the thing
        // worth pinning is that the `space`/`tabs`/`share` half is not
        // offered at all — `has('tabs', 3)` proves it holds none of the
        // three manager-only panes, and `publication` is null because a
        // personal board can never be published.
        $this->actingAs($this->owner)
            ->get('/spaces/' . $space->id . '/settings')
            ->assertRedirect('/mine/settings');

        $this->actingAs($this->owner)
            ->get('/mine/settings')
            ->assertStatus(200)
            ->assertInertia(fn (AssertableInertia $page) => $page
                ->where('space.isPersonal', true)
                ->has('tabs', 3)
                ->where('publication', null)
                ->etc());
    }

    /**
     * ⚠️ IT IS STORED AS `private`, WHICH READS WRONG. "Private — chosen people
     * only" describes a space somebody could be added to; this is the one that
     * refuses. Three screens print this string, so the label is the model's
     * answer rather than each of theirs.
     */
    public function test_it_is_not_described_as_a_space_people_can_be_added_to(): void
    {
        $personal = $this->spaces->personalFor((int) $this->owner->id);
        $ordinary = $this->spaces->create(['name' => 'Ops'], (int) $this->owner->id);

        $this->assertSame(__('app.visibility_personal'), $personal->visibilityLabel());
        $this->assertSame(__('app.visibility_private'), $ordinary->visibilityLabel());
        $this->assertNotSame($ordinary->visibilityLabel(), $personal->visibilityLabel());
    }

    // ----------------------------------------------------------- the endpoint

    /**
     * ⚠️ ASSIGNED TO THEM, which is the entire point. My Tasks lists what is
     * assigned to the reader, so a personal task that is not would land in a
     * space nothing on that page shows — which is exactly the "tasks I add
     * disappear" this replaced.
     */
    public function test_adding_a_personal_task_assigns_it_and_files_it_in_that_space(): void
    {
        $response = $this->actingAs($this->owner)
            ->postJson('/personal/items', ['title' => 'Renew the rail card', 'due_date' => '2026-09-01'])
            ->assertStatus(200);

        $task = Task::findOrFail($response->json('task_id'));
        $space = $this->spaces->personalFor((int) $this->owner->id);

        $this->assertSame((int) $space->id, (int) $task->space_id);
        $this->assertSame((int) $this->owner->id, (int) $task->assigned_to);
        $this->assertSame((int) $space->id, (int) $response->json('space_id'));
    }

    /**
     * ⚠️ THE CALLER CANNOT NAME THE SPACE. That is why this endpoint takes no
     * id: one in the payload would let anybody post work into anybody else's
     * personal space by guessing a number.
     */
    public function test_a_space_id_in_the_payload_is_ignored(): void
    {
        $theirs = $this->spaces->personalFor((int) $this->other->id);

        $response = $this->actingAs($this->owner)
            ->postJson('/personal/items', [
                'title' => 'Not yours',
                'space_id' => $theirs->id,
                'assigned_to' => $this->other->id,
            ])
            ->assertStatus(200);

        $task = Task::findOrFail($response->json('task_id'));

        $this->assertNotSame((int) $theirs->id, (int) $task->space_id, 'It landed in somebody else\'s space.');
        $this->assertSame(
            (int) $this->spaces->personalFor((int) $this->owner->id)->id,
            (int) $task->space_id
        );
        $this->assertSame((int) $this->owner->id, (int) $task->assigned_to);
    }

    /**
     * @return void
     */
    private function buildSchema(): void
    {
        // Nothing to build: the baseline migration owns the schema, and
        // Tests\TestCase runs it once per suite. This method used to
        // assemble the tables by requiring migration files by name.
        \App\Support\Settings::clearCache();
    }

    /**
     * @param string $name
     * @param string[] $permissions
     * @return User
     */
    private function admin(string $name, array $permissions): User
    {
        $id = (int) DB::table('users')->insertGetId([
            'username' => $name,
            'email' => $name . '@example.test',
            'full_name' => ucfirst($name),
        ]);

        // ⚠️ THE MEMBERSHIP IS UNCONDITIONAL, AND THIS LOOPED OVER THE OLD
        // MODULE PERMISSIONS TO WRITE IT. Every entry wrote the same row —
        // `insertOrIgnore`, so two grants meant one membership — and an EMPTY
        // list wrote none at all, which made "an admin with no permissions" a
        // person in no workspace by accident. There is no module gate here
        // (see Tests\Concerns\BuildsTaskSchema::admin(), which says so at
        // length); a fixture that wants somebody outside builds them
        // deliberately.
        DB::table('tenant_users')->insertOrIgnore([
            'tenant_id' => self::TENANT,
            'user_id' => $id,
            'role' => 'member',
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        return User::findOrFail($id);
    }
}
