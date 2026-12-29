<?php

namespace SentientOS\Tests\Tasks;

use App\Models\Task;
use App\Models\Comment;
use App\Models\Space;
use App\Models\SpaceMember;
use App\Services\ActivityNotificationRecipients;
use App\Services\TaskAccessService;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Tests\TestCase;

/**
 * Who can reach a task space, and who must not.
 *
 * The product's whole privacy claim rests on one service. Access is a
 * property of the SPACE, reached two ways — module-wide visibility, or
 * membership held directly or through a team — and every list in the
 * product resolves it here. So this test is the product's security
 * boundary written down: if it passes, a private space is private.
 *
 * What it deliberately asserts, beyond the happy path:
 *
 *  - a non-member gets NOTHING from a private space, through the space list,
 *    the task scope and the comment scope alike — not an empty page behind a
 *    403, which would confirm the space exists;
 *  - losing the team loses the access that came with it;
 *  - a direct role beats a weaker one inherited from a team;
 *  - workspace membership is a PRECONDITION: a stale space_members row
 *    grants nothing once the tenant_users row is gone, or the digest would
 *    keep mailing them — `admin_permissions` held this in Sentient OS, where
 *    Tasks was one module of twenty; here the whole application is the
 *    module, so membership itself is the grant;
 *  - ⚠️ RETIRED, AND WORTH THE RECORD: "an admin without module_tasks_edit is
 *    viewer everywhere, including on a space they own" was true in Sentient OS,
 *    where view and edit were separate grants crossing every space role. There
 *    is one axis here — membership lets you in, the space role decides what you
 *    do — so `Directory::editorIds()` returns `viewerIds()` verbatim and
 *    nothing can produce the cap. The test that asserted it is gone; what it
 *    protected is asserted in PlannerPageTest, against a space VIEWER;
 *  - a deactivated account is nobody, superadmin included;
 *  - a superadmin is NOT a way in: a member-only space is closed to them, and
 *    on one they were invited to they hold the role they were given. Their
 *    elevation to owner is scoped to `module`-visible spaces.
 *
 * The module-grant query here mirrors ActivityNotificationRecipients, which
 * mirrors ModuleConfigService::canViewApp(). One test below pins ours to
 * theirs so the two cannot drift apart unnoticed.
 *
 * Run with:
 *   docker exec -e DB_CONNECTION=sqlite -e DB_DATABASE=:memory: sentient-os-app \
 *     php vendor/bin/phpunit tests/Tasks
 */
final class TaskAccessMatrixTest extends TestCase
{
    private const MIGRATIONS = [
        '2026_08_17_153236_create_task_teams_and_spaces',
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
        // Every create goes through TaskService::insert(), which writes the
        // task's kind — so this is needed wherever `tasks` is.
        '2026_08_18_165746_add_type_and_approval_to_tasks',
        // The drawer payload asks a board for its own fields on every open,
        // so the tables have to exist wherever a task is read.
        '2026_08_18_165747_create_task_custom_field_tables',
        '2026_08_17_172540_create_task_collaboration_tables',
        '2026_08_31_120000_add_space_id_to_task_events',
        '2026_08_31_140000_allow_board_rows_in_task_events',
        // A file can arrive with a comment, so `task_attachments` carries the
        // comment that brought it — the drawer payload eager-loads that
        // relation on every open.
        '2026_08_24_082314_add_comment_id_to_task_attachments',
        '2026_08_18_103730_create_task_notifications_table',
        // Turns every `user_id` above into `user_id`. Its POSITION here does
        // not matter — buildSchema() runs it last whatever the order.
        '2026_09_01_092000_rename_task_admin_columns_to_user',
    ];

    private TaskAccessService $access;

    /** @var array<string, int> */
    private array $admin = [];

    /** @var array<string, int> */
    private array $space = [];

    protected function setUp(): void
    {
        parent::setUp();


        $this->buildAdminTables();
        $this->buildSettingsTable();
        $this->buildModuleTables();
        $this->seedFixtures();

        $this->access = app(TaskAccessService::class);
        $this->access->flush();
    }

    // ------------------------------------------------------------ the matrix

    public function test_a_non_member_reaches_nothing_in_a_private_space(): void
    {
        $outsider = $this->admin['outsider'];

        $this->assertNotContains($this->space['private'], $this->access->visibleSpaceIds($outsider));
        $this->assertNull($this->access->roleIn($this->space['private'], $outsider));
        $this->assertFalse($this->access->canView($this->space['private'], $outsider));

        // And not merely hidden from the listing — no row of any kind.
        $this->assertSame(0, Space::visibleTo($outsider)->where('id', $this->space['private'])->count());
        $this->assertSame(0, Task::visibleTo($outsider)->where('space_id', $this->space['private'])->count());
        $this->assertSame(0, Comment::visibleTo($outsider)->count());
    }

    /**
     * ⚠️ THE UNION HAS TO SURVIVE A FILTER COMPOSED ON TOP OF IT.
     *
     * `visibleTo()` is a union since a task can be on several boards, and every
     * filter in the product composes ONTO that builder. Ungrouped, SQL reads the
     * whole predicate as `A OR (B AND filter)` — the filter is defeated by the
     * first clause and a filtered board silently becomes "everything I can see
     * anywhere", with no error and nothing else to notice it.
     *
     * ⚠️ THIS TEST ALONE DOES NOT PROVE THE GROUP IS THERE. Eloquent wraps the
     * wheres a local scope adds, so removing the explicit group by hand leaves
     * this green — checked, by doing exactly that. What it pins is the
     * BEHAVIOUR: that scoping and filtering compose, whoever is doing the
     * wrapping. The day the union is lifted out of a scope — into a `->when()`
     * chain, a relation constraint, a plain builder — that protection goes with
     * it and this is the test that starts failing.
     *
     * So: a task the reader CAN see, and a filter that excludes it.
     */
    public function test_a_filter_composed_onto_the_scope_is_not_escaped_by_the_union(): void
    {
        $outsider = $this->admin['outsider'];

        $public = DB::table('tasks')->insertGetId([
            'space_id' => $this->space['module'],
            'title' => 'Announced',
        ]);
        $this->link($public, $this->space['module']);

        // The reader can see this task. The filter says they do not want it.
        $this->assertSame(1, Task::visibleTo($outsider)->where('title', 'Announced')->count());
        $this->assertSame(0, Task::visibleTo($outsider)->where('title', 'Nothing at all')->count());
    }

    /**
     * ⚠️ MULTI-HOMING GRANTS ACCESS, and that is the feature rather than a
     * hole: the task's title, description, comments and whole timeline become
     * readable by everyone who can see the board it was added to.
     */
    public function test_putting_a_private_task_on_a_shared_board_makes_it_readable_there(): void
    {
        $outsider = $this->admin['outsider'];
        $secret = (int) DB::table('tasks')->where('title', 'Secret')->value('id');

        $this->assertSame(0, Task::visibleTo($outsider)->count());

        $this->link($secret, $this->space['module']);

        $this->assertSame(1, Task::visibleTo($outsider)->count());
        // And its comment with it — every scope in the product goes through
        // Task::visibleTo(), so widening that widens them together.
        $this->assertSame(1, Comment::visibleTo($outsider)->count());
    }

    /**
     * ⚠️ AND A TASK ON TWO PRIVATE BOARDS IS ON NEITHER OF THEIRS. The union is
     * over the boards the READER can see, not over the boards the task is on.
     */
    public function test_a_task_on_two_private_boards_stays_invisible_to_an_outsider(): void
    {
        $outsider = $this->admin['outsider'];
        $secret = (int) DB::table('tasks')->where('title', 'Secret')->value('id');

        $second = $this->space('Also private', Space::VISIBILITY_PRIVATE);
        $this->link($secret, $this->space['private']);
        $this->link($secret, $second);
        $this->access->flush();

        $this->assertSame(0, Task::visibleTo($outsider)->count());
        $this->assertSame(0, Comment::visibleTo($outsider)->count());
    }

    /**
     * ⚠️ `visibleTo()` MUST NOT MENTION `is_listed`. A sub-task kept off a board
     * its parent joined is still READABLE through that board — the parent's card
     * counts the whole subtree, so hiding it would leave a card claiming two
     * sub-tasks over a disclosure that opens on one.
     */
    public function test_a_sub_task_that_draws_nowhere_is_still_readable_through_its_board(): void
    {
        $outsider = $this->admin['outsider'];
        $parent = (int) DB::table('tasks')->where('title', 'Secret')->value('id');

        $child = DB::table('tasks')->insertGetId([
            'space_id' => $this->space['private'],
            'parent_task_id' => $parent,
            'title' => 'Quietly carried',
        ]);

        $this->link($parent, $this->space['module']);
        $this->link($child, $this->space['module'], false);

        $this->assertSame(2, Task::visibleTo($outsider)->count());
        // ...and draws on nothing there, which is inSpace()'s question.
        $this->assertSame(1, Task::visibleTo($outsider)->inSpace($this->space['module'])->count());
    }

    public function test_a_direct_member_reaches_the_private_space(): void
    {
        $member = $this->admin['member'];

        $this->assertContains($this->space['private'], $this->access->visibleSpaceIds($member));
        $this->assertSame(SpaceMember::ROLE_EDITOR, $this->access->roleIn($this->space['private'], $member));
        $this->assertSame(1, Task::visibleTo($member)->where('space_id', $this->space['private'])->count());
        $this->assertSame(1, Comment::visibleTo($member)->count());
    }

    public function test_a_team_grant_reaches_the_team_space(): void
    {
        $teamMember = $this->admin['team_member'];

        $this->assertContains($this->space['team'], $this->access->visibleSpaceIds($teamMember));
        $this->assertSame(SpaceMember::ROLE_COMMENTER, $this->access->roleIn($this->space['team'], $teamMember));
        $this->assertTrue($this->access->canComment($this->space['team'], $teamMember));
        $this->assertFalse($this->access->canEdit($this->space['team'], $teamMember));
    }

    public function test_leaving_the_team_loses_the_access_it_carried(): void
    {
        $teamMember = $this->admin['team_member'];
        $this->assertContains($this->space['team'], $this->access->visibleSpaceIds($teamMember));

        DB::table('team_members')->where('user_id', $teamMember)->delete();
        $this->access->flush();

        $this->assertNotContains($this->space['team'], $this->access->visibleSpaceIds($teamMember));
        $this->assertNull($this->access->roleIn($this->space['team'], $teamMember));
    }

    public function test_a_direct_role_beats_a_weaker_one_inherited_from_a_team(): void
    {
        // Owner directly, commenter through the team, on the same space.
        $admin = $this->admin['team_member'];

        DB::table('space_members')->insert([
            'space_id' => $this->space['team'],
            'user_id' => $admin,
            'role' => SpaceMember::ROLE_OWNER,
        ]);
        $this->access->flush();

        $this->assertSame(SpaceMember::ROLE_OWNER, $this->access->roleIn($this->space['team'], $admin));
        $this->assertTrue($this->access->canManageSpace($this->space['team'], $admin));
    }

    public function test_a_module_wide_space_is_reachable_by_anyone_holding_the_module(): void
    {
        $outsider = $this->admin['outsider'];

        $this->assertContains($this->space['module'], $this->access->visibleSpaceIds($outsider));
        $this->assertSame(SpaceMember::ROLE_EDITOR, $this->access->roleIn($this->space['module'], $outsider));
    }

    public function test_org_membership_is_a_precondition_even_with_a_space_membership_row(): void
    {
        $member = $this->admin['member'];
        $this->assertContains($this->space['private'], $this->access->visibleSpaceIds($member));

        // ⚠️ MEMBERSHIP, WHERE THIS USED TO DELETE A MODULE PERMISSION. Sentient
        // OS could take `module_tasks` away while a `space_members` row stayed
        // behind, because the module grant and the space grant were two
        // separate tables. PiJu has no module grant to remove — the whole
        // application is the module, so the tenant_users row IS the grant — but
        // the space_members row seeded in seedFixtures() is left untouched
        // below, exactly as the membership row used to be, so this still proves
        // the same precondition: a stale space grant reaches nobody once the
        // workspace itself is gone.
        DB::table('tenant_users')->where('user_id', $member)->delete();
        $this->access->flush();

        $this->assertSame([], $this->access->visibleSpaceIds($member));
        $this->assertNull($this->access->roleIn($this->space['private'], $member));
        $this->assertSame(0, Task::visibleTo($member)->count());
    }

    // ⚠️ `test_without_module_edit_an_owner_is_only_a_viewer` IS GONE, and its
    // subject with it. It asserted that an admin lacking `module_tasks_edit`
    // was capped at ROLE_VIEWER even where they had been granted owner --
    // Sentient OS's SECOND AXIS, a module grant crossing every space role. This
    // application has one axis: membership of the workspace lets you in, and
    // the space role decides what you do there. There is no grant left to
    // withhold, so nothing can produce the cap, and the test asserted a rule
    // rather than a behaviour.
    //
    // What it protected -- that a reader who may not write is not offered
    // controls whose only answer is a 403 -- is alive, and is asserted where it
    // now lives: PlannerPageTest's two view-only tests, against a space VIEWER.

    /**
     * ⚠️ THE PRODUCT'S PRIVACY CLAIM IS ONLY WORTH THE SUPERADMIN CASE. Everyone
     * has a personal space holding work they never shared; if administering the
     * instance let somebody read it, "private" would mean "private from your
     * colleagues".
     */
    public function test_a_superadmin_does_not_reach_a_member_only_space(): void
    {
        $root = $this->admin['root'];

        foreach (['private', 'team'] as $key) {
            $this->assertNotContains($this->space[$key], $this->access->visibleSpaceIds($root));
            $this->assertNull($this->access->roleIn($this->space[$key], $root));
            $this->assertFalse($this->access->canView($this->space[$key], $root));

            // Not merely absent from the listing — no row of any kind, the same
            // answer an outsider gets.
            $this->assertSame(0, Space::visibleTo($root)->where('id', $this->space[$key])->count());
            $this->assertSame(0, Task::visibleTo($root)->where('space_id', $this->space[$key])->count());
        }

        $this->assertSame(0, Comment::visibleTo($root)->count());
    }

    /**
     * ⚠️ IT USED TO OWN THEM, AND THIS PRODUCT DECIDED IT MUST NOT. In Sentient
     * OS a superadmin took `owner` on every module-visible space; here a tenant
     * admin is a FREE SEAT — billed only once they join a team — so a role that
     * conferred space access would make free admin accounts worth farming. See
     * `App\Support\Directory::isSuperuser()`, which answers false always and
     * says why.
     *
     * The elevation is still IN TaskAccessService — `roleIn()` reads
     * `isSuperadmin() && isModuleVisible()` — and this is what pins that the
     * directory keeps it switched off: `root` is a superadmin who belongs to no
     * workspace, and belongs to nothing here either.
     */
    public function test_a_superadmin_is_given_no_space_by_the_role_alone(): void
    {
        $root = $this->admin['root'];

        $this->assertNotContains($this->space['module'], $this->access->visibleSpaceIds($root));
        $this->assertNull($this->access->roleIn($this->space['module'], $root));
        $this->assertFalse($this->access->canManageSpace($this->space['module'], $root));
    }

    /**
     * ⚠️ `test_switching_the_module_off_org_wide_leaves_only_superadmins` IS
     * GONE, AND SO IS THE SWITCH. Sentient OS could turn a module off for an
     * workspace — `settings.module_enabled_tasks` — and
     * `ModuleConfigService::canViewApp()` short-circuited superadmins past
     * it. This product IS the module: there is no host to switch it off from,
     * no such service, and `TaskAccessService` reads no such setting. The one
     * reader left of that key is
     * `ActivityNotificationRecipients`, which is about who gets told, not about
     * who may look.
     *
     * The half of it that still means something — that a superadmin is given
     * nothing by the role — is asserted above, where it belongs.
     */

    public function test_an_unknown_space_resolves_to_no_role_rather_than_a_weak_one(): void
    {
        $this->assertNull($this->access->roleIn(999_999, $this->admin['root']));
        $this->assertFalse($this->access->canView(999_999, $this->admin['root']));
    }

    public function test_only_people_who_can_read_a_space_are_assignable_in_it(): void
    {
        // The assignee picker is built from this. Offering somebody who cannot
        // see the space means offering a choice the server refuses, which the
        // user reads as a bug rather than as a permission.
        $assignable = $this->access->adminsWhoCanView($this->space['private']);

        $this->assertContains($this->admin['member'], $assignable);
        // Not the superadmin: they cannot open the space, so offering them
        // would be offering a choice the server refuses.
        $this->assertNotContains($this->admin['root'], $assignable);
        $this->assertNotContains($this->admin['outsider'], $assignable);
        $this->assertNotContains($this->admin['team_member'], $assignable);
    }

    public function test_everybody_with_the_module_is_assignable_in_a_module_wide_space(): void
    {
        $assignable = $this->access->adminsWhoCanView($this->space['module']);

        // ⚠️ EVERYBODY IN THE WORKSPACE, WHICH `root` IS NOT. A board open to
        // the whole workspace is open to its members; the superadmin role
        // adds nobody, by the decision `Directory::isSuperuser()` records.
        foreach (['member', 'team_member', 'outsider', 'view_only'] as $who) {
            $this->assertContains($this->admin[$who], $assignable);
        }

        $this->assertNotContains($this->admin['root'], $assignable);
    }

    public function test_nobody_is_assignable_in_a_space_that_does_not_exist(): void
    {
        $this->assertSame([], $this->access->adminsWhoCanView(999_999));
    }

    // ------------------------------------------------- the mirror, pinned

    public function test_our_module_viewers_agree_with_the_notification_audience(): void
    {
        // Both re-express ModuleConfigService::canViewApp() as a query. If
        // they ever disagree, one of the two surfaces is showing task titles to
        // somebody the other refuses.
        $this->assertSame(
            (new ActivityNotificationRecipients())->forModule(TaskAccessService::MODULE),
            $this->access->appViewerIds()
        );
    }

    // ----------------------------------------------------------- arrangement

    /**
     * The org-wide settings store, plus a reset of the static cache in front of
     * it.
     *
     * Without the table `Settings::get()` throws, logs to stderr on every call
     * and never caches — so the suite fills with noise and the module-enabled
     * flag can never be exercised. `Settings::$cache` is process-level state that
     * outlives the application, so it has to be cleared by reflection or the
     * second test in a process reads the first one's answer.
     */
    private function buildSettingsTable(): void
    {

        $this->forgetConfigCache();
    }

    /**
     * Drop `App\Support\Settings`'s static cache.
     */
    private function forgetConfigCache(): void
    {
        \App\Support\Settings::clearCache();
    }

    /**
     * The two installer-provisioned tables the module grant is read from.
     */
    private function buildAdminTables(): void
    {


    }

    /**
     * The product's own tables, built by running its real migrations rather than
     * by hand — a security test asserting against a hand-copied schema proves
     * nothing about the one that ships.
     */
    private function buildModuleTables(): void
    {

        // ⚠️ THE RENAME RUNS LAST BY CONSTRUCTION, not by where it sits in the
        // array. Every migration above creates its person column as `user_id`
        // and this is what turns it into `user_id`; a new migration appended to
        // the list — which is where every previous one went — would otherwise
        // land after it and build a column the fixture never renames.
        foreach (self::MIGRATIONS as $migration) {
            if ($migration === '2026_09_01_092000_rename_task_admin_columns_to_user') {
                continue;
            }

        }

    }

    /**
     * Five admins and three spaces, one per way in.
     */
    private function seedFixtures(): void
    {
        $this->admin = [
            'root' => $this->admin('root', true, []),
            'member' => $this->admin('member', false, ['module_tasks_view', 'module_tasks_edit']),
            'team_member' => $this->admin('teamer', false, ['module_tasks_view', 'module_tasks_edit']),
            'outsider' => $this->admin('outsider', false, ['module_tasks_view', 'module_tasks_edit']),
            'view_only' => $this->admin('viewonly', false, ['module_tasks_view']),
        ];

        $this->space = [
            'private' => $this->space('Private', Space::VISIBILITY_PRIVATE),
            'team' => $this->space('Team', Space::VISIBILITY_TEAM),
            'module' => $this->space('Everyone', Space::VISIBILITY_MODULE),
        ];

        DB::table('space_members')->insert([
            'space_id' => $this->space['private'],
            'user_id' => $this->admin['member'],
            'role' => SpaceMember::ROLE_EDITOR,
        ]);

        $teamId = DB::table('teams')->insertGetId(['name' => 'Comms']);
        DB::table('team_members')->insert([
            'team_id' => $teamId,
            'user_id' => $this->admin['team_member'],
        ]);
        DB::table('space_teams')->insert([
            'space_id' => $this->space['team'],
            'team_id' => $teamId,
            'role' => SpaceMember::ROLE_COMMENTER,
        ]);

        // One task and one comment in the private space, so the scopes have
        // something to either return or withhold.
        $taskId = DB::table('tasks')->insertGetId([
            'space_id' => $this->space['private'],
            'title' => 'Secret',
        ]);
        DB::table('comments')->insert([
            'task_id' => $taskId,
            'body' => 'Also secret',
        ]);
    }

    /**
     * Put a task on a board.
     *
     * ⚠️ WRITTEN BY HAND rather than through TaskSpaceLinkService. This suite
     * seeds `tasks` with raw inserts precisely so it exercises the SCOPE and
     * not the service's own rules — a fixture that went through the service
     * would be asserting the service twice and the scope once.
     *
     * @param int $taskId
     * @param int $spaceId
     * @param bool $listed
     * @return void
     */
    private function link(int $taskId, int $spaceId, bool $listed = true): void
    {
        DB::table('space_links')->updateOrInsert(
            ['task_id' => $taskId, 'space_id' => $spaceId],
            ['is_home' => false, 'is_listed' => $listed]
        );
    }

    /**
     * @param string $name
     * @param bool $superadmin
     * @param string[] $permissions
     * @return int
     */
    private function admin(string $name, bool $superadmin, array $permissions): int
    {
        $id = DB::table('users')->insertGetId([
            'username' => $name,
            'email' => $name . '@example.test',
            'full_name' => ucfirst($name),
            'is_superadmin' => $superadmin,
            'is_active' => true,
        ]);

        // ⚠️ MEMBERSHIP, WHERE THIS USED TO INSERT ONE ROW PER MODULE
        // PERMISSION. Sentient OS could hold `module_tasks_view` without
        // `module_tasks_edit` — exactly what `view_only` below asks for by
        // passing only the first — because the two were separate grants in
        // `admin_permissions`. PiJu's `App\Support\Directory::editorIds()`
        // returns `viewerIds()` verbatim ("reaching the product at all means
        // you may edit what you have been granted"), so that half-state no
        // longer exists: the only distinction `$permissions` can still make is
        // holding the module or not, which is what `root` passing `[]` tests.
        // A non-empty array now means exactly one tenant_users row, whatever
        // permission keys the caller listed and however many.
        //
        // ⚠️ CONSEQUENCE FOR `view_only`: it is no longer a view-only admin,
        // and there is no way to make one. The test that asked for a viewer
        // capped below an owned space's role has been removed with the split it
        // depended on. The name is kept because the fixture's OTHER readers use
        // it as an ordinary second member, which is what it now is.
        if ($permissions !== []) {
            DB::table('tenant_users')->insert([
                'tenant_id' => self::TENANT,
                'user_id' => $id,
                'role' => 'member',
                'created_at' => now(),
                'updated_at' => now(),
            ]);
        }

        return (int) $id;
    }

    /**
     * @param string $name
     * @param string $visibility
     * @return int
     */
    private function space(string $name, string $visibility): int
    {
        return (int) DB::table('spaces')->insertGetId([
            'name' => $name,
            'visibility' => $visibility,
        ]);
    }
}
