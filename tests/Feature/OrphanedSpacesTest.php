<?php

namespace Tests\Feature;

use App\Models\User;
use App\Services\AccountDeletion;
use App\Services\OrphanedSpaces;
use App\Services\TenantProvisioner;
use App\Support\Tenancy\TenantContext;
use Illuminate\Support\Facades\DB;
use Illuminate\Testing\TestResponse;
use Inertia\Testing\AssertableInertia;
use Tests\TestCase;

/**
 * System › Orphaned spaces: boards nobody can open.
 *
 * ⚠️ THE STATE UNDER TEST IS INVISIBLE EVERYWHERE ELSE, which is what makes it
 * worth a page and worth this file. Deleting an account takes their
 * `space_members` rows with it, so a private board whose only member was that
 * person keeps its tasks and is reachable by nobody — the bin will not show it
 * either, because the bin is drawn from the boards a reader can reach. It was
 * found in production on 2026-09-04, one board with sixteen tasks on it, and
 * only because an erasure had thrown.
 *
 * ⚠️ AND THE HALF THAT MUST NOT BE PRUNED IS THE HALF WITH THE TESTS. A
 * suspension keeps every row, role and roster precisely so that lifting it puts
 * somebody back where they were; a board whose people are suspended is
 * unreachable today and theirs again tomorrow.
 */
class OrphanedSpacesTest extends TestCase
{
    use \Tests\Concerns\BuildsTaskSchema;

    private int $alpha;
    private int $beta;

    protected function setUp(): void
    {
        parent::setUp();

        DB::connection('pgsql_provisioning')->table('users')->insert([
            ['id' => 701, 'name' => 'Boss', 'email' => 'boss@orphans.test', 'password' => 'x', 'is_superadmin' => false, 'full_name' => 'Boss'],
            ['id' => 702, 'name' => 'Leaver', 'email' => 'leaver@orphans.test', 'password' => 'x', 'is_superadmin' => false, 'full_name' => 'Leaver'],
            ['id' => 703, 'name' => 'Root', 'email' => 'root@orphans.test', 'password' => 'x', 'is_superadmin' => true, 'full_name' => 'Root'],
        ]);

        $provisioner = new TenantProvisioner();
        $this->alpha = $provisioner->workspace('Alpha Ltd', ownerId: 701);
        $this->beta = $provisioner->workspace('Beta Ltd', ownerId: 701);
        $provisioner->addMember($this->alpha, 702, 'member');
        $provisioner->addMember($this->beta, 702, 'member');
    }

    /**
     * ⚠️ THE PRODUCTION CASE. Their board goes on existing, with everything on
     * it, and no screen in the product mentions it again.
     */
    public function test_a_board_whose_only_member_was_deleted_is_listed(): void
    {
        $space = $this->board($this->alpha, 702);

        app(AccountDeletion::class)->erase(702);

        $rows = app(OrphanedSpaces::class)->all()['rows'];

        $this->assertSame([$space], array_column($rows, 'id'));
        $this->assertSame(OrphanedSpaces::REASON_NOBODY, $rows[0]['reason']);
        $this->assertSame('Alpha Ltd', $rows[0]['workspace']);
    }

    /** A board somebody live is on is not orphaned, and must never be listed. */
    public function test_a_board_with_a_live_member_is_not_listed(): void
    {
        $this->board($this->alpha, 702);

        $this->assertSame([], app(OrphanedSpaces::class)->all()['rows']);
    }

    /**
     * ⚠️ A SUSPENSION IS NOT A DELETION, and this is the row the page must
     * never offer a button for. THE PRODUCT'S one: `users.is_active`, written
     * by /system/users, and the person cannot sign in anywhere at all.
     */
    public function test_a_board_whose_people_the_product_suspended_says_so(): void
    {
        $space = $this->board($this->alpha, 702);

        DB::connection('pgsql_provisioning')->table('users')
            ->where('id', 702)->update(['is_active' => false]);

        $rows = app(OrphanedSpaces::class)->all()['rows'];

        $this->assertSame([$space], array_column($rows, 'id'));
        $this->assertSame(OrphanedSpaces::REASON_SUSPENDED, $rows[0]['reason']);
    }

    /**
     * ⚠️ AND THE WORKSPACE'S, WHICH IS A DIFFERENT COLUMN WITH A DIFFERENT
     * OWNER: `tenant_users.suspended_at`, written by that company's own admin
     * on the People page, leaving the account working everywhere else. Four
     * words, four meanings — the two must never be merged, and a page that read
     * only one of them would offer the button on half these boards.
     */
    public function test_a_board_whose_people_the_workspace_suspended_says_so(): void
    {
        $space = $this->board($this->alpha, 702);

        DB::connection('pgsql_provisioning')->table('tenant_users')
            ->where('tenant_id', $this->alpha)->where('user_id', 702)
            ->update(['suspended_at' => now()]);

        $rows = app(OrphanedSpaces::class)->all()['rows'];

        $this->assertSame([$space], array_column($rows, 'id'));
        $this->assertSame(OrphanedSpaces::REASON_SUSPENDED, $rows[0]['reason']);
    }

    /**
     * ⚠️ A GRANT NAMING AN ACCOUNT THAT IS NOT THERE IS ITS OWN ANSWER, and it
     * is a bug report rather than a state the product means to reach:
     * `space_members.user_id` carries no foreign key, so an erasure that misses
     * a table leaves rows pointing at nothing. Telling it apart from "the
     * account was deleted properly" is the difference between pruning a board
     * and finishing an erasure.
     */
    public function test_a_grant_naming_a_deleted_account_is_its_own_reason(): void
    {
        $space = $this->board($this->alpha, 702);

        // The account goes and the grant does not — the shape production was
        // in before `piju:erase-account` existed. On the application
        // connection, because `users` is unprotected and `pgsql_provisioning`
        // is granted no DELETE at all: signup is its whole job.
        DB::table('users')->where('id', 702)->delete();

        $rows = app(OrphanedSpaces::class)->all()['rows'];

        $this->assertSame([$space], array_column($rows, 'id'));
        $this->assertSame(OrphanedSpaces::REASON_DANGLING, $rows[0]['reason']);
    }

    /**
     * ⚠️ A BOARD OPEN TO THE WHOLE WORKSPACE HAS NO ROSTER AND IS NOT ORPHANED.
     * Reading `space_members` alone would list every one of them and offer to
     * delete boards a company uses daily.
     */
    public function test_a_board_open_to_the_workspace_is_not_listed(): void
    {
        TenantContext::apply([$this->alpha], $this->alpha);

        DB::table('spaces')->insert([
            'name' => 'Everybody', 'visibility' => 'tenant',
            'created_at' => now(), 'updated_at' => now(),
        ]);

        TenantContext::clear();

        $this->assertSame([], app(OrphanedSpaces::class)->all()['rows']);
    }

    /**
     * ⚠️ AND NEITHER IS A PERSONAL BOARD, which is reached through
     * `personal_user_id` alone — {@see \App\Services\TaskSpaceService::personalSpaceIds()}
     * never looks at `space_members` at all.
     */
    public function test_a_personal_board_of_a_live_person_is_not_listed(): void
    {
        TenantContext::apply([$this->alpha], $this->alpha);

        DB::table('spaces')->insert([
            'name' => 'Theirs', 'visibility' => 'private', 'personal_user_id' => 702,
            'created_at' => now(), 'updated_at' => now(),
        ]);

        TenantContext::clear();

        $this->assertSame([], app(OrphanedSpaces::class)->all()['rows']);
    }

    /** A team grant reaches it just as a direct membership does. */
    public function test_a_board_reached_through_a_team_is_not_listed(): void
    {
        TenantContext::apply([$this->alpha], $this->alpha);

        $space = (int) DB::table('spaces')->insertGetId([
            'name' => 'Through a team', 'visibility' => 'team',
            'created_at' => now(), 'updated_at' => now(),
        ]);

        $team = (int) DB::table('teams')->insertGetId([
            'name' => 'Crew', 'created_at' => now(), 'updated_at' => now(),
        ]);

        DB::table('team_members')->insert([
            'team_id' => $team, 'user_id' => 702, 'role' => 'member',
            'created_at' => now(), 'updated_at' => now(),
        ]);

        DB::table('space_teams')->insert([
            'space_id' => $space, 'team_id' => $team, 'role' => 'editor',
            'created_by' => 701, 'created_at' => now(),
        ]);

        TenantContext::clear();

        $this->assertSame([], app(OrphanedSpaces::class)->all()['rows']);
    }

    /**
     * ⚠️ A WORKSPACE ON ITS WAY OUT TAKES ITS BOARDS WITH IT. Every tenant
     * table cascades from `tenants`, so listing one of its boards is offering
     * to delete something already being deleted.
     */
    public function test_a_board_in_a_workspace_being_wound_up_is_not_listed(): void
    {
        $this->board($this->alpha, 702);

        app(AccountDeletion::class)->erase(702);

        // Under the policies, in that workspace: `tenants` is protected and its
        // WITH CHECK wants the active tenant to be the row being written.
        TenantContext::apply([$this->alpha], $this->alpha);
        DB::table('tenants')->where('id', $this->alpha)->update(['delete_after' => now()->addDays(7)]);
        TenantContext::clear();

        $this->assertSame([], app(OrphanedSpaces::class)->all()['rows']);
    }

    /**
     * ⚠️ AND IT IS LISTED IN EVERY WORKSPACE IT IS IN. The erasure spans them
     * all, so the boards it strands are stranded in all of them — a page that
     * answered for one workspace would leave the rest for nobody to find, which
     * is the shape of the bug it exists to clean up after.
     */
    public function test_an_orphan_in_each_workspace_is_listed(): void
    {
        $here = $this->board($this->alpha, 702);
        $there = $this->board($this->beta, 702);

        app(AccountDeletion::class)->erase(702);

        $rows = app(OrphanedSpaces::class)->all()['rows'];

        $this->assertEqualsCanonicalizing([$here, $there], array_column($rows, 'id'));
        $this->assertEqualsCanonicalizing(
            ['Alpha Ltd', 'Beta Ltd'],
            array_column($rows, 'workspace')
        );
    }

    // ── The page and its verb ───────────────────────────────────────────────

    /**
     * The whole props array of an Inertia response, since every fact this
     * page shows now lives in a prop rather than in rendered HTML.
     *
     * ⚠️ THE PAGE IS REACT NOW, SO `getContent()`/`assertSee` PROVE NOTHING
     * HERE. See dev-docs/2026-09-05-pijuapp-react-frontend.md §7 and
     * tests/Tasks/TaskTrashTest.php's own `listed()`/`prop()` for the pattern
     * this copies.
     *
     * @param TestResponse $response
     * @return array<string, mixed>
     */
    private function props(TestResponse $response): array
    {
        $props = [];

        $response->assertInertia(function (AssertableInertia $page) use (&$props): void {
            $page->component('System/Spaces');
            $props = $page->toArray()['props'];
        });

        return $props;
    }

    /** The page draws the row, with the fact that decides the button: `canTrash`. */
    public function test_the_page_lists_an_orphan_and_offers_the_bin(): void
    {
        $space = $this->board($this->alpha, 702);

        app(AccountDeletion::class)->erase(702);

        $props = $this->props(
            $this->actingAs(User::findOrFail(703))->get('/system/spaces')->assertOk()
        );

        $this->assertCount(1, $props['boards']);
        $this->assertSame($space, $props['boards'][0]['id']);
        $this->assertSame('Board ' . $this->alpha, $props['boards'][0]['name']);
        $this->assertTrue($props['boards'][0]['canTrash']);
    }

    /** ⚠️ AND NO `canTrash` AT ALL ON THE RECOVERABLE ONE — the screen draws no button over it. */
    public function test_the_page_offers_no_bin_for_a_suspended_board(): void
    {
        $this->board($this->alpha, 702);

        DB::connection('pgsql_provisioning')->table('users')
            ->where('id', 702)->update(['is_active' => false]);

        $props = $this->props(
            $this->actingAs(User::findOrFail(703))->get('/system/spaces')->assertOk()
        );

        $this->assertSame('Board ' . $this->alpha, $props['boards'][0]['name']);
        $this->assertTrue($props['boards'][0]['suspended']);
        $this->assertFalse($props['boards'][0]['canTrash']);
    }

    /** The verb moves it to the bin, in a workspace the superadmin is not in. */
    public function test_the_bin_takes_it(): void
    {
        $space = $this->board($this->alpha, 702);

        app(AccountDeletion::class)->erase(702);

        $this->assertNotContains($this->alpha, TenantContext::membershipsFor(703));

        $this->actingAs(User::findOrFail(703))
            ->post('/system/spaces/' . $space . '/trash', ['name' => 'Board ' . $this->alpha])
            ->assertRedirect('/system/spaces');

        $this->assertNotNull(
            DB::connection('pgsql_reporting')->table('spaces')->where('id', $space)->value('deleted_at'),
            'the board is still in its workspace'
        );

        // And it drops off the page, which reads `deleted_at is null`.
        $this->assertSame([], app(OrphanedSpaces::class)->all()['rows']);
    }

    /** ⚠️ THE NAME IS TYPED, and a wrong one deletes nothing. */
    public function test_the_wrong_name_deletes_nothing(): void
    {
        $space = $this->board($this->alpha, 702);

        app(AccountDeletion::class)->erase(702);

        $this->actingAs(User::findOrFail(703))
            ->post('/system/spaces/' . $space . '/trash', ['name' => 'Something else'])
            ->assertRedirect();

        $this->assertNull(
            DB::connection('pgsql_reporting')->table('spaces')->where('id', $space)->value('deleted_at')
        );
    }

    /**
     * ⚠️ REFUSED IN THE CONTROLLER AND NOT ONLY IN THE MARKUP. A button that is
     * not drawn is not a rule: the form can be posted by hand, and the board it
     * would destroy is one somebody comes back to.
     */
    public function test_a_suspended_board_is_refused_even_when_posted_by_hand(): void
    {
        $space = $this->board($this->alpha, 702);

        DB::connection('pgsql_provisioning')->table('users')
            ->where('id', 702)->update(['is_active' => false]);

        $this->actingAs(User::findOrFail(703))
            ->post('/system/spaces/' . $space . '/trash', ['name' => 'Board ' . $this->alpha])
            ->assertRedirect();

        $this->assertNull(
            DB::connection('pgsql_reporting')->table('spaces')->where('id', $space)->value('deleted_at'),
            'a board whose people are suspended was pruned'
        );
    }

    /** ⚠️ AND A BOARD SOMEBODY CAN STILL OPEN IS REFUSED TOO. */
    public function test_a_reachable_board_is_refused(): void
    {
        $space = $this->board($this->alpha, 702);

        $this->actingAs(User::findOrFail(703))
            ->post('/system/spaces/' . $space . '/trash', ['name' => 'Board ' . $this->alpha])
            ->assertRedirect();

        $this->assertNull(
            DB::connection('pgsql_reporting')->table('spaces')->where('id', $space)->value('deleted_at')
        );
    }

    /** ⚠️ AND A CUSTOMER REACHES NONE OF IT — the section is superadmin-only. */
    public function test_the_page_and_its_verb_are_superadmin_only(): void
    {
        $space = $this->board($this->alpha, 702);

        $this->actingAs(User::findOrFail(702))->get('/system/spaces')->assertForbidden();
        $this->actingAs(User::findOrFail(702))
            ->post('/system/spaces/' . $space . '/trash', ['name' => 'Board ' . $this->alpha])
            ->assertForbidden();
    }

    /**
     * ⚠️ A BOARD THAT IS STILL SOMEBODY'S PERSONAL ONE IS REFUSED, NOT A 500.
     * `TaskSpaceService` will not delete a board whose `personal_user_id` is
     * set, and the `dangling` reason is exactly the state where that column
     * still names an account that has gone — so the one row type this page
     * exists to clean up was the one that threw.
     */
    public function test_a_dangling_personal_board_is_refused_rather_than_erroring(): void
    {
        TenantContext::apply([$this->alpha], $this->alpha);

        $space = (int) DB::table('spaces')->insertGetId([
            'name' => 'Half erased', 'visibility' => 'private', 'personal_user_id' => 702,
            'created_at' => now(), 'updated_at' => now(),
        ]);

        TenantContext::clear();

        // The account goes and the board's column does not: a half-finished
        // erasure, which is what REASON_DANGLING is for.
        DB::table('users')->where('id', 702)->delete();

        $this->assertSame(OrphanedSpaces::REASON_DANGLING, app(OrphanedSpaces::class)->reasonFor($space));

        $this->actingAs(User::findOrFail(703))
            ->post('/system/spaces/' . $space . '/trash', ['name' => 'Half erased'])
            ->assertRedirect('/system/spaces');

        $this->assertNull(
            DB::connection('pgsql_reporting')->table('spaces')->where('id', $space)->value('deleted_at')
        );
    }

    /** ⚠️ AND A BOARD ALREADY IN THE BIN SAYS SO, rather than "somebody can open it". */
    public function test_a_board_already_in_the_bin_is_refused(): void
    {
        $space = $this->board($this->alpha, 702);

        app(AccountDeletion::class)->erase(702);

        $root = User::findOrFail(703);
        $this->actingAs($root)
            ->post('/system/spaces/' . $space . '/trash', ['name' => 'Board ' . $this->alpha])
            ->assertRedirect();

        $this->actingAs($root)
            ->post('/system/spaces/' . $space . '/trash', ['name' => 'Board ' . $this->alpha])
            ->assertRedirect();

        $this->assertSame(__('app.system_space_already_binned'), session('flash.message'));
    }

    /**
     * A private board with one member, written through the tenant context so it
     * lands under the policies the pages run under.
     *
     * @param int $tenant
     * @param int $userId
     * @return int
     */
    private function board(int $tenant, int $userId): int
    {
        TenantContext::apply([$tenant], $tenant);

        $space = (int) DB::table('spaces')->insertGetId([
            'name' => 'Board ' . $tenant, 'visibility' => 'private',
            'owner_user_id' => $userId, 'created_by' => $userId,
            'created_at' => now(), 'updated_at' => now(),
        ]);

        DB::table('space_members')->insert([
            'space_id' => $space, 'user_id' => $userId, 'role' => 'owner',
            'created_by' => $userId, 'created_at' => now(),
        ]);

        TenantContext::clear();

        return $space;
    }
}
