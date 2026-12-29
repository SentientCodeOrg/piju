<?php

namespace Tests\Feature;

use App\Models\Space;
use App\Services\Invitations;
use App\Services\TaskAccessService;
use App\Services\TenantProvisioner;
use App\Support\Tenancy\TenantContext;
use Illuminate\Support\Facades\DB;
use Inertia\Testing\AssertableInertia;
use Tests\TestCase;

/**
 * Adding and inviting somebody put them on teams and spaces at the same time.
 *
 * ⚠️ A MEMBERSHIP GRANTS NOTHING TO WORK WITH, which is the gap all of this
 * closes. `tenant_users` decides settings and billing and no space access
 * whatever — AGENTS.md is explicit that this is what makes a tenant admin in no
 * team a free seat — so both ways into a workspace ended with a person
 * looking at an empty product, and the two acts that fix it live on the Teams
 * tab and inside each space's own settings panel. For an invitation they had to
 * be remembered days later, after an acceptance nothing announces.
 *
 * ⚠️ AND THE ONE THAT WOULD GO WRONG QUIETLY IS THE SPACE PICKER. An admin runs
 * the roster and reads no space; a console that granted space access on the
 * strength of the workspace admin role alone would be a way onto every board in
 * the company — add an account you hold, grant it the payroll space, sign in as
 * it. Only spaces the actor OWNS may be offered, and the server intersects with
 * that same list again rather than trusting the post.
 */
class WorkspacePreassignmentTest extends TestCase
{
    use \Tests\Concerns\BuildsTaskSchema;

    // ── Inviting somebody: the choice is applied when the link is taken ────

    public function test_adding_somebody_puts_them_on_the_teams_and_spaces_ticked(): void
    {
        $boss = $this->provenAdmin('boss');
        // ⚠️ NOT `admin()`, WHICH IS ALREADY A MEMBER: the link would be
        // refused for somebody who is in the workspace already.
        $colleague = $this->memberless('colleague');

        $team = $this->team('Engineering', (int) $boss->id);
        $space = $this->space('Roadmap', (int) $boss->id);

        $token = $this->mint($boss, [
            'teams' => [$team],
            'spaces' => [$space],
            'spaces_role' => [$space => 'commenter'],
        ]);
        $this->actingAs($colleague)->post('/join/' . $token)->assertRedirect('/');

        $this->assertTrue($this->onTeam($team, (int) $colleague->id), 'The roster row was not written.');
        $this->assertSame('commenter', $this->spaceRole($space, (int) $colleague->id));
    }

    /**
     * ⚠️ THE SEAT IS THE THING THAT WAS NEVER TAKEN BEFORE. Joining a workspace
     * costs nothing; a seat is a distinct person on at least one team, so this
     * screen could not spend one until it could put somebody on a roster.
     */
    public function test_the_seat_is_taken_by_the_team_and_not_by_the_membership(): void
    {
        $boss = $this->provenAdmin('boss');
        $colleague = $this->memberless('colleague');
        $team = $this->team('Engineering', (int) $boss->id);

        $token = $this->mint($boss, []);
        $this->actingAs($colleague)->post('/join/' . $token)->assertRedirect('/');

        $this->assertSame(0, $this->seats(), 'A membership on its own took a seat.');

        $other = $this->memberless('other');

        $token = $this->mint($boss, [
            'teams' => [$team],
        ]);
        $this->actingAs($other)->post('/join/' . $token)->assertRedirect('/');

        $this->assertSame(1, $this->seats());
        $this->assertTrue($this->onTeam($team, (int) $other->id));
    }

    /**
     * ⚠️ ONE ROLE PER SPACE, NOT ONE OVER THE BATCH. Somebody is an editor on
     * the board they were hired for and a viewer on the one they only need to
     * watch; a single select forced an admin to over-grant or to go back to
     * adding boards one at a time on their own settings panels.
     */
    public function test_each_space_carries_the_role_chosen_for_it(): void
    {
        $boss = $this->provenAdmin('boss');
        $colleague = $this->memberless('colleague');

        $roadmap = $this->space('Roadmap', (int) $boss->id);
        $payroll = $this->space('Payroll', (int) $boss->id);

        $token = $this->mint($boss, [
            'spaces' => [$roadmap, $payroll],
            'spaces_role' => [$roadmap => 'editor', $payroll => 'viewer'],
        ]);
        $this->actingAs($colleague)->post('/join/' . $token)->assertRedirect('/');

        $this->assertSame('editor', $this->spaceRole($roadmap, (int) $colleague->id));
        $this->assertSame('viewer', $this->spaceRole($payroll, (int) $colleague->id));
    }

    /**
     * ⚠️ A TICK WITH NO ROLE BESIDE IT IS `editor`, not a refused submission.
     * The map is keyed by space id out of a form: an older cached page or a
     * hand-made post should still place the person, and `editor` is what the
     * column itself defaults to.
     */
    public function test_a_space_with_no_role_posted_falls_back_to_editor(): void
    {
        $boss = $this->provenAdmin('boss');
        $colleague = $this->memberless('colleague');
        $space = $this->space('Roadmap', (int) $boss->id);

        $token = $this->mint($boss, [
            'spaces' => [$space],
        ]);
        $this->actingAs($colleague)->post('/join/' . $token)->assertRedirect('/');

        $this->assertSame('editor', $this->spaceRole($space, (int) $colleague->id));
    }

    /**
     * ⚠️ THE ADMIN ROLE IS NOT A SPACE ROLE, and this is the escalation the
     * picker would otherwise open. The boss runs the workspace and owns
     * nothing on this board; posting its id by hand must give away nothing.
     */
    public function test_a_space_the_admin_does_not_own_is_not_given_away(): void
    {
        $boss = $this->provenAdmin('boss');
        $owner = $this->admin('owner');
        $colleague = $this->memberless('colleague');

        $theirs = $this->space('Payroll', (int) $owner->id);

        $this->actingAs($boss)->get('/workspace/people')
            ->assertOk()
            ->assertInertia(fn (AssertableInertia $page) => $page
                ->component('App/Workspace/People')
                ->where('preassign.spaces', fn ($spaces): bool => !collect($spaces)
                    ->pluck('name')
                    ->contains('Payroll')));

        $token = $this->mint($boss, [
            'spaces' => [$theirs],
        ]);
        $this->actingAs($colleague)->post('/join/' . $token)->assertRedirect('/');

        $this->assertNull($this->spaceRole($theirs, (int) $colleague->id));
    }

    /**
     * ⚠️ `exists:teams,id` IS SATISFIED BY EVERY TEAM ON THE PRODUCT, which is
     * why nothing here validates that way: reads span every workspace the
     * admin is in, so an id lifted out of the other one's page passes.
     */
    public function test_a_team_from_another_workspace_is_dropped(): void
    {
        $boss = $this->provenAdmin('boss');
        $colleague = $this->memberless('colleague');

        $elsewhere = (new TenantProvisioner())->workspace('Other Co', ownerId: (int) $boss->id);

        TenantContext::apply([self::TENANT, $elsewhere], $elsewhere);
        $theirs = (int) DB::table('teams')->insertGetId([
            'name' => 'Their Team',
            'created_by' => (int) $boss->id,
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        $token = $this->mint($boss, [
            'teams' => [$theirs],
        ]);
        $this->actingAs($colleague)->post('/join/' . $token)->assertRedirect('/');

        TenantContext::apply([self::TENANT, $elsewhere], $elsewhere);
        $this->assertFalse(
            DB::table('team_members')
                ->where('team_id', $theirs)
                ->where('user_id', (int) $colleague->id)
                ->exists(),
            'A team in another workspace was written from this one.'
        );
    }

    // ── The link, and the fortnight between minting and taking it ───────────

    public function test_an_invitation_carries_the_choice_and_applies_it_on_acceptance(): void
    {
        $boss = $this->provenAdmin('boss');
        $newcomer = $this->memberless('newcomer');

        $team = $this->team('Engineering', (int) $boss->id);
        $space = $this->space('Roadmap', (int) $boss->id);

        $token = $this->mint($boss, [
            'teams' => [$team],
            'spaces' => [$space],
            'spaces_role' => [$space => 'viewer'],
        ]);

        $this->actingAs($newcomer)->post('/join/' . $token)->assertRedirect('/');

        $this->assertTrue($this->onTeam($team, (int) $newcomer->id), 'They joined with no team.');
        $this->assertSame('viewer', $this->spaceRole($space, (int) $newcomer->id));
    }

    /**
     * ⚠️ IT FAILS CLOSED AND THE JOIN STILL STANDS. A fortnight is long enough
     * for a team to be deleted, and the membership is written before any of
     * this runs — so the person is in the workspace either way, with less than
     * was promised rather than nothing at all.
     */
    public function test_a_team_deleted_before_the_link_is_taken_is_skipped(): void
    {
        $boss = $this->provenAdmin('boss');
        $newcomer = $this->memberless('newcomer');

        $team = $this->team('Engineering', (int) $boss->id);
        $space = $this->space('Roadmap', (int) $boss->id);

        $token = $this->mint($boss, ['teams' => [$team], 'spaces' => [$space]]);

        TenantContext::apply([self::TENANT], self::TENANT);
        DB::table('teams')->where('id', $team)->delete();

        $this->actingAs($newcomer)->post('/join/' . $token)->assertRedirect('/');

        $this->assertTrue(
            (new TenantProvisioner())->isMember(self::TENANT, (int) $newcomer->id),
            'A team that had gone stopped somebody joining at all.'
        );
        $this->assertSame('editor', $this->spaceRole($space, (int) $newcomer->id));
    }

    /**
     * ⚠️ A LINK THAT QUIETLY CARRIES SPACE ACCESS IS A LINK NOBODY CAN REVIEW.
     * Only its hash is stored, so the listing is the only place an admin ever
     * sees what one of these is for.
     */
    public function test_the_pending_listing_names_what_a_link_hands_over(): void
    {
        $boss = $this->provenAdmin('boss');
        $team = $this->team('Engineering', (int) $boss->id);

        $this->mint($boss, ['teams' => [$team], 'email' => 'wanted@example.test']);

        // ⚠️ THE WHOLE SENTENCE, NOT THE TEAM'S NAME. That name is also on the
        // ticks (`preassign.teams`) — this is a test about the LISTING, so it
        // asserts the finished line the pending row itself carries
        // (`invitationsPending.0.grantsLine`), which is what would go missing
        // if the listing itself disappeared while the ticks stayed.
        //
        // ⚠️ AND IT IS `grantsLine` ON THE ROW, NOT A TOP-LEVEL
        // `preassignNames` MAP. `WorkspacePreassignment::describeEach()` is
        // keyed by invitation id, and Inertia would serialise that int-keyed
        // PHP array as a JSON object rather than the array shape every other
        // prop on this screen uses — so the names are folded into each
        // pending row instead, already joined and already worded.
        $this->actingAs($boss)->get('/workspace/people')
            ->assertOk()
            ->assertInertia(fn (AssertableInertia $page) => $page
                ->component('App/Workspace/People')
                ->where('invitationsPending.0.grantsLine', 'Joins Engineering'));
    }

    /**
     * ⚠️ THE BANNER'S ACCEPT (by id, web and bearer) IS THE SAME JOIN AS THE
     * LINK: the plan the admin ticked is applied, not just the membership.
     */
    public function test_accepting_by_id_applies_the_plan_on_the_web_and_the_api(): void
    {
        $boss = $this->provenAdmin('boss');
        $team = $this->team('Engineering', (int) $boss->id);
        $space = $this->space('Roadmap', (int) $boss->id);
        $plan = ['teams' => [$team], 'spaces' => [$space], 'spaces_role' => [$space => 'viewer']];

        $web = $this->memberless('webby');
        $api = $this->memberless('apiy');

        foreach ([$web, $api] as $user) {
            $this->mint($boss, $plan + ['person' => $user->email]);
            DB::connection('pgsql_provisioning')->table('users')->where('id', $user->id)->update(['email_verified_at' => now()]);
        }

        $id = fn (string $email): int => (int) DB::connection('pgsql_reporting')->table('invitations')->where('email', $email)->value('id');

        $this->actingAs(\App\Models\User::findOrFail($web->id))->post('/invitations/' . $id($web->email) . '/accept');

        $this->app['auth']->forgetGuards();
        $token = \App\Models\User::findOrFail($api->id)
            ->createToken('t', [\App\Services\Api\DeviceTokens::READ, \App\Services\Api\DeviceTokens::WRITE])->plainTextToken;
        $this->postJson('/api/v1/invitations/' . $id($api->email) . '/accept', [], ['Authorization' => 'Bearer ' . $token])->assertOk();

        foreach ([$web, $api] as $user) {
            $this->assertTrue($this->onTeam($team, (int) $user->id), $user->email . ' was not put on the team.');
            $this->assertSame('viewer', $this->spaceRole($space, (int) $user->id));
        }
    }

    // ── Fixtures ────────────────────────────────────────────────────────────

    /**
     * Mint a link from the People page and hand back its token.
     *
     * @param \App\Models\User $boss
     * @param array<string, mixed> $body
     * @return string
     */
    private function mint($boss, array $body): string
    {
        $response = $this->actingAs($boss)
            ->withSession(['active_tenant_id' => self::TENANT])
            ->post('/workspace/' . self::TENANT . '/people/add', $body + ['role' => 'member']);

        $response->assertRedirect();
        $response->assertSessionHasNoErrors();

        return substr((string) session('invitation_url'), -40);
    }

    private function team(string $name, int $bossId): int
    {
        TenantContext::apply([self::TENANT], self::TENANT);

        return (int) DB::table('teams')->insertGetId([
            'name' => $name,
            'created_by' => $bossId,
            'created_at' => now(),
            'updated_at' => now(),
        ]);
    }

    /** A space, with its owner — the only person who may share it. */
    private function space(string $name, int $ownerId): int
    {
        TenantContext::apply([self::TENANT], self::TENANT);

        $id = (int) DB::table('spaces')->insertGetId([
            'name' => $name,
            'visibility' => Space::VISIBILITY_PRIVATE,
            'owner_user_id' => $ownerId,
            'created_by' => $ownerId,
            'created_at' => now(),
        ]);

        DB::table('space_members')->insert([
            'space_id' => $id,
            'user_id' => $ownerId,
            'role' => 'owner',
            'created_by' => $ownerId,
            'created_at' => now(),
        ]);

        app(TaskAccessService::class)->flush();

        return $id;
    }

    private function onTeam(int $teamId, int $userId): bool
    {
        TenantContext::apply([self::TENANT], self::TENANT);

        return DB::table('team_members')
            ->where('team_id', $teamId)
            ->where('user_id', $userId)
            ->exists();
    }

    private function spaceRole(int $spaceId, int $userId): ?string
    {
        TenantContext::apply([self::TENANT], self::TENANT);

        $role = DB::table('space_members')
            ->where('space_id', $spaceId)
            ->where('user_id', $userId)
            ->value('role');

        return $role === null ? null : (string) $role;
    }

    /** Seats in the default workspace: distinct people on at least one team. */
    private function seats(): int
    {
        TenantContext::apply([self::TENANT], self::TENANT);

        return (int) DB::table('team_members')
            ->where('tenant_id', self::TENANT)
            ->distinct()
            ->count('user_id');
    }

    /**
     * A workspace admin who has proven their address: the only kind who may invite.
     * The people they invite stay unproven.
     */
    private function provenAdmin(string $name): \App\Models\User
    {
        $user = $this->tenantAdmin($name);
        DB::table('users')->where('id', (int) $user->id)->update(['email_verified_at' => now()]);

        return $user;
    }
}
