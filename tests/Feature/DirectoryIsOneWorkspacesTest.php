<?php

namespace Tests\Feature;

use App\Contracts\HostDirectory;
use App\Services\TenantProvisioner;
use App\Support\Tenancy\TenantContext;
use Illuminate\Support\Facades\DB;
use Tests\TestCase;

/**
 * "Who are my colleagues" is a question about ONE workspace.
 *
 * ⚠️ Directory is the only resolver for it, so this is not one screen's bug. It
 * feeds the assignee picker, the team-grant pool, the note mention list and the
 * usage report — everywhere the product offers a person to choose. Unscoped, a
 * reader in two workspaces was offered the other workspace's colleagues
 * on this workspace's board.
 *
 * ⚠️ AND ROW-LEVEL SECURITY IS NOT THE ANSWER, which is the belief this whole
 * file exists to refute. The SELECT policy is `tenant_id = ANY (app.tenant_ids)`
 * — the reader's WHOLE membership list — because the product is built to show
 * somebody both workspaces' boards in one place. Reads span. Only writes land
 * in the active tenant.
 */
class DirectoryIsOneWorkspacesTest extends TestCase
{
    private int $orgA;
    private int $orgB;
    private int $inBoth = 31;
    private int $onlyA = 32;
    private int $onlyB = 33;

    private function seedTwoWorkspaces(): void
    {
        DB::connection('pgsql_provisioning')->table('users')->insert([
            ['id' => $this->inBoth, 'name' => 'In Both', 'email' => 'both@example.test', 'password' => 'x', 'is_active' => true],
            ['id' => $this->onlyA, 'name' => 'Only A', 'email' => 'a@example.test', 'password' => 'x', 'is_active' => true],
            ['id' => $this->onlyB, 'name' => 'Only B', 'email' => 'b@example.test', 'password' => 'x', 'is_active' => true],
        ]);

        $provisioner = new TenantProvisioner();
        $this->orgA = $provisioner->workspace('Org A', ownerId: $this->inBoth);
        $this->orgB = $provisioner->workspace('Org B', ownerId: $this->inBoth);

        $rows = [[$this->orgA, $this->onlyA], [$this->orgB, $this->onlyB]];

        foreach ($rows as [$tenant, $user]) {
            DB::connection('pgsql_provisioning')->table('tenant_users')->insert([
                'tenant_id' => $tenant,
                'user_id' => $user,
                'role' => 'member',
                'created_at' => now(),
                'updated_at' => now(),
            ]);
        }

        // ⚠️ ONE AT A TIME, UNDER EACH WORKSPACE'S OWN CONTEXT. A team is
        // ordinary application data, so it is written on the ordinary
        // connection — and the INSERT policy is
        // `tenant_id = current_setting('app.tenant_id')`, which refuses a row
        // for any workspace but the active one. The provisioning role is for
        // signup, and holds no write grant on application tables at all.
        foreach ([$this->orgA => 'A Team', $this->orgB => 'B Team'] as $tenant => $name) {
            TenantContext::apply([$tenant], $tenant);

            DB::table('teams')->insert([
                'tenant_id' => $tenant,
                'name' => $name,
                'created_at' => now(),
                'updated_at' => now(),
            ]);
        }
    }

    private function directory(): HostDirectory
    {
        $directory = app(HostDirectory::class);
        $directory->flush();

        return $directory;
    }

    /**
     * ⚠️ THE PREMISE, ASSERTED SEPARATELY. Without this, every test below would
     * pass just as well if the two workspaces were invisible to each other
     * for some unrelated reason — which is a green suite proving nothing.
     */
    public function test_an_unscoped_read_really_does_see_both_workspaces(): void
    {
        $this->seedTwoWorkspaces();

        TenantContext::apply([$this->orgA, $this->orgB], $this->orgA);

        $this->assertSame(
            3,
            DB::table('tenant_users')->distinct()->count('user_id'),
            'the span is real: both workspaces answer an unfiltered read'
        );
    }

    public function test_the_roster_is_the_active_workspaces(): void
    {
        $this->seedTwoWorkspaces();

        TenantContext::apply([$this->orgA, $this->orgB], $this->orgA);
        $viewers = $this->directory()->viewerIds();

        $this->assertContains($this->onlyA, $viewers);
        $this->assertContains($this->inBoth, $viewers);
        $this->assertNotContains(
            $this->onlyB,
            $viewers,
            'the other workspace must not be offered as an assignee here'
        );
    }

    /**
     * ⚠️ THE MEMO IS KEYED PER TENANT. This is a container singleton, so asking
     * twice in one process — which is what a per-tenant sweep does — would
     * otherwise answer with the first workspace both times.
     */
    public function test_asking_again_under_another_workspace_answers_again(): void
    {
        $this->seedTwoWorkspaces();

        $directory = $this->directory();

        TenantContext::apply([$this->orgA, $this->orgB], $this->orgA);
        $this->assertContains($this->onlyA, $directory->viewerIds());

        // NOT flushed: the point is that the memo itself distinguishes them.
        TenantContext::apply([$this->orgA, $this->orgB], $this->orgB);
        $second = $directory->viewerIds();

        $this->assertContains($this->onlyB, $second);
        $this->assertNotContains($this->onlyA, $second);
    }

    /**
     * ⚠️ IT ASKED `joinable()`, WHICH IS NOT THE PICKER AND NOT A LIST OF
     * PEOPLE. That method names a TABLE the product may join against —
     * `{table, id, name, fallback}` — for the one query that has to ORDER by a
     * person's name across a paginated list; see HostDirectory, which says so
     * and says why it has exactly one caller. `Directory` was answering it with
     * a roster, which is what made `TaskNoteSort`'s author order read
     * `Undefined array key "table"`, and what let this test pass while asserting
     * something no picker reads.
     *
     * The picker is `users()` over ids the product already narrowed —
     * `SpaceSettingsController::assignableAdmins()` — and the narrowing is
     * `viewerIds()`, which the test above already pins per workspace. What
     * is left to assert here is that the people themselves are the active
     * workspace's.
     */
    public function test_the_people_picker_is_the_active_workspaces(): void
    {
        $this->seedTwoWorkspaces();

        TenantContext::apply([$this->orgA, $this->orgB], $this->orgB);

        $ids = $this->directory()->viewerIds();

        $this->assertContains($this->onlyB, $ids);
        $this->assertNotContains($this->onlyA, $ids);

        // ⚠️ AND `users()` IS NOT WHERE THE NARROWING HAPPENS, deliberately: it
        // answers "who is this id", including for somebody who has left, so
        // that the names stored on activity rows outlive the account. The
        // picker narrows first — see `assignableAdmins()` — and what it narrows
        // by is the roster asserted above.
    }

    /**
     * ⚠️ THE SHAPE THE PRODUCT JOINS AGAINST, which is what `joinable()` is for.
     * Asserted because its one caller builds SQL out of these strings, and a
     * host that answered anything else — a roster, say — would be a 500 in
     * TaskNoteSort rather than a type error anywhere near here.
     */
    public function test_the_joinable_projection_names_a_table_and_its_columns(): void
    {
        $joinable = $this->directory()->joinable();

        $this->assertSame(
            ['table', 'id', 'name', 'fallback'],
            array_keys($joinable)
        );

        foreach ($joinable as $key => $value) {
            $this->assertIsString($value, $key);
            $this->assertNotSame('', $value, $key);
        }
    }

    public function test_the_team_list_is_the_active_workspaces(): void
    {
        $this->seedTwoWorkspaces();

        TenantContext::apply([$this->orgA, $this->orgB], $this->orgA);

        $names = array_column($this->directory()->groups(), 'name');

        $this->assertSame(['A Team'], $names);
    }
}
