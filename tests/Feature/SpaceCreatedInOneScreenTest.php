<?php

namespace Tests\Feature;

use App\Models\User;
use App\Services\TenantProvisioner;
use App\Support\Tenancy\TenantContext;
use Illuminate\Support\Facades\DB;
use Tests\TestCase;

/**
 * Making a board says everything about it at once.
 *
 * `POST /spaces` took a name and, latterly, a workspace. Everything else a
 * board has — its colour, its icon, what it is for, who can see it, which team
 * it belongs to, who is on it — was a separate endpoint behind a separate
 * panel, so the commonest act in the product left the reader on an empty
 * private board with four more places to visit. The dialog asks before the
 * board exists; this is the half of that which the server has to hold up.
 *
 * ⚠️ WHAT IS PINNED HERE IS THE RULE, NOT THE FORM. Every grant still goes
 * through TaskSpaceService, so the interesting cases are the ones where the
 * create and the grant disagree: a refused team must not take the board down
 * with it, and the creator naming themselves must not become a second row.
 *
 * @package Tests\Feature
 */
class SpaceCreatedInOneScreenTest extends TestCase
{
    private User $owner;

    private int $tenant = 0;

    private int $teamId = 0;

    private int $colleagueId = 62;

    protected function setUp(): void
    {
        parent::setUp();

        DB::connection('pgsql_provisioning')->table('users')->insert([
            ['id' => 61, 'name' => 'Board Maker', 'email' => 'maker@example.test', 'password' => 'x'],
            ['id' => 62, 'name' => 'Ada Colleague', 'email' => 'ada@example.test', 'password' => 'x'],
        ]);

        $provisioner = new TenantProvisioner();
        $this->tenant = $provisioner->workspace('One Screen Org', ownerId: 61);
        $provisioner->addMember($this->tenant, 62);

        $this->owner = User::find(61);

        TenantContext::apply([$this->tenant], $this->tenant);

        $this->teamId = (int) DB::table('teams')->insertGetId([
            'name' => 'Engineering', 'created_at' => now(), 'updated_at' => now(),
        ]);
    }

    /**
     * @param array<string, mixed> $body
     * @return \Illuminate\Testing\TestResponse
     */
    private function create(array $body)
    {
        return $this->actingAs($this->owner)
            ->withSession(['active_tenant_id' => $this->tenant])
            ->postJson('/spaces', $body);
    }

    /**
     * The whole dialog, in one request: the board wears what was chosen and the
     * two grants are written by the same services the Access panel calls.
     */
    public function test_one_request_writes_the_face_the_audience_and_both_grants(): void
    {
        $response = $this->create([
            'name' => 'Launch',
            'description' => 'Everything for the launch.',
            'color' => '#112233',
            'icon' => 'fas fa-rocket',
            'visibility' => 'team',
            'teams' => [['id' => $this->teamId, 'role' => 'editor']],
            'members' => [['id' => $this->colleagueId, 'role' => 'commenter']],
        ])->assertOk();

        $spaceId = (int) $response->json('space_id');

        TenantContext::apply([$this->tenant], $this->tenant);

        $row = DB::table('spaces')->where('id', $spaceId)->first();

        $this->assertSame('Launch', $row->name);
        $this->assertSame('Everything for the launch.', $row->description);
        $this->assertSame('#112233', $row->color);
        $this->assertSame('fas fa-rocket', $row->icon);
        $this->assertSame('team', $row->visibility);

        $this->assertSame('editor', DB::table('space_teams')
            ->where('space_id', $spaceId)->where('team_id', $this->teamId)->value('role'));

        $this->assertSame('commenter', DB::table('space_members')
            ->where('space_id', $spaceId)->where('user_id', 62)->value('role'));

        // Nothing was refused, so the dialog has nothing to say about it.
        $this->assertSame(['teams' => [], 'members' => []], $response->json('skipped'));
    }

    /**
     * ⚠️ THE FACE IS A CHOICE OF ONE, AND A CREATE HAS THE SAME RULE AS AN
     * EDIT. SpaceGlyph draws the emoji over the glyph, so both columns being
     * set is not a contradiction — it is what the reader sees, and it has to
     * survive the create rather than being dropped as `create()` used to drop
     * `icon_emoji` entirely.
     */
    public function test_an_emoji_chosen_in_the_dialog_reaches_the_row(): void
    {
        $spaceId = (int) $this->create([
            'name' => 'Garden',
            'icon' => 'fas fa-seedling',
            'icon_emoji' => '🌱',
        ])->assertOk()->json('space_id');

        TenantContext::apply([$this->tenant], $this->tenant);

        $this->assertSame('🌱', DB::table('spaces')->where('id', $spaceId)->value('icon_emoji'));
    }

    /**
     * The rule is the service's, not the form's — see TaskSpaceService::create(),
     * which re-checks the grapheme for callers that are not this form.
     */
    public function test_two_emoji_are_refused(): void
    {
        $this->create(['name' => 'Two', 'icon_emoji' => '🌱🌵'])
            ->assertStatus(422);
    }

    /**
     * ⚠️ THE BOARD OUTLIVES A REFUSED GRANT. A team from another workspace is
     * the case the dialog cannot produce and a stale page can: the service
     * refuses it, and throwing away a board that was made correctly because
     * the third row on a list did not take is the wrong answer.
     */
    public function test_a_refused_team_is_reported_and_the_board_survives(): void
    {
        DB::connection('pgsql_provisioning')->table('users')->insert([
            ['id' => 63, 'name' => 'Elsewhere', 'email' => 'elsewhere@example.test', 'password' => 'x'],
        ]);

        $other = (new TenantProvisioner())->workspace('Other Org', ownerId: 63);

        TenantContext::apply([$other], $other);

        $foreignTeam = (int) DB::table('teams')->insertGetId([
            'name' => 'Theirs', 'created_at' => now(), 'updated_at' => now(),
        ]);

        TenantContext::apply([$this->tenant], $this->tenant);

        $response = $this->create([
            'name' => 'Stubborn',
            'teams' => [['id' => $foreignTeam, 'role' => 'editor']],
        ])->assertOk();

        $spaceId = (int) $response->json('space_id');

        $this->assertSame([$foreignTeam], $response->json('skipped.teams'));

        TenantContext::apply([$this->tenant], $this->tenant);

        $this->assertSame('Stubborn', DB::table('spaces')->where('id', $spaceId)->value('name'));
        $this->assertSame(0, DB::table('space_teams')->where('space_id', $spaceId)->count());
    }

    /**
     * ⚠️ THE CREATOR IS ALREADY THE OWNER, written by create() itself. Naming
     * themselves in the invite list is what a picker that offered them would
     * produce, and the answer is one row rather than a duplicate or a role
     * change that demotes them out of their own board.
     */
    public function test_naming_yourself_among_the_people_does_not_add_a_second_row(): void
    {
        $spaceId = (int) $this->create([
            'name' => 'Mine',
            'members' => [['id' => 61, 'role' => 'viewer']],
        ])->assertOk()->json('space_id');

        TenantContext::apply([$this->tenant], $this->tenant);

        $rows = DB::table('space_members')->where('space_id', $spaceId)->get();

        $this->assertCount(1, $rows);
        $this->assertSame('owner', $rows->first()->role);
    }

    /**
     * A role a space grant has no meaning for is a 422, not a row.
     */
    public function test_a_team_cannot_be_made_owner(): void
    {
        $this->create([
            'name' => 'Nope',
            'teams' => [['id' => $this->teamId, 'role' => 'owner']],
        ])->assertStatus(422);
    }

    /**
     * What the dialog fills its two pickers from.
     */
    public function test_the_dialog_is_offered_this_workspaces_teams_and_roster(): void
    {
        $payload = $this->actingAs($this->owner)
            ->withSession(['active_tenant_id' => $this->tenant])
            ->getJson('/spaces/new?tenant_id=' . $this->tenant)
            ->assertOk()
            ->json();

        $this->assertSame(
            [['id' => $this->teamId, 'name' => 'Engineering']],
            $payload['teams']
        );

        // ⚠️ THE CREATOR IS NOT IN IT, because create() has already made them
        // the owner — offering them is offering a row that exists.
        $this->assertSame([62], array_column($payload['people'], 'id'));
        $this->assertSame('Ada Colleague', $payload['people'][0]['name']);
        $this->assertArrayHasKey('templates', $payload);
        $this->assertIsArray($payload['templates']);
    }

    /**
     * ⚠️ THE WORKSPACE IS CHECKED AGAINST THE MEMBERSHIP LIST, never taken
     * from the query — the rule the create itself follows. Asking for one the
     * reader is not in falls back to the session's workspace rather than
     * reading another tenant's directory.
     */
    public function test_asking_for_a_workspace_you_are_not_in_answers_about_your_own(): void
    {
        DB::connection('pgsql_provisioning')->table('users')->insert([
            ['id' => 64, 'name' => 'Stranger', 'email' => 'stranger-create@example.test', 'password' => 'x'],
        ]);

        $strangers = (new TenantProvisioner())->workspace('Strangers', ownerId: 64);

        TenantContext::apply([$strangers], $strangers);

        DB::table('teams')->insert([
            'name' => 'Secret Team', 'created_at' => now(), 'updated_at' => now(),
        ]);

        TenantContext::apply([$this->tenant], $this->tenant);

        $payload = $this->actingAs($this->owner)
            ->withSession(['active_tenant_id' => $this->tenant])
            ->getJson('/spaces/new?tenant_id=' . $strangers)
            ->assertOk()
            ->json();

        $this->assertSame($this->tenant, $payload['tenant_id']);
        $this->assertSame(['Engineering'], array_column($payload['teams'], 'name'));
    }
}
