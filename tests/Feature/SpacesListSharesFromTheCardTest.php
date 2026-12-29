<?php

namespace Tests\Feature;

use App\Http\Middleware\HandleInertiaRequests;
use App\Models\Space;
use App\Models\User;
use App\Services\TenantProvisioner;
use App\Support\Tenancy\TenantContext;
use Illuminate\Support\Facades\DB;
use Tests\TestCase;

/**
 * Sharing a board from the list, without opening it.
 *
 * The spaces page already let a card be renamed, recoloured and filed under a
 * team. The one question it could only STATE was who can see the board: the
 * audience chip was a label, and changing it meant opening the board, opening
 * its Access popover and coming back — the same two navigations the team chips
 * beside it had been given a panel to avoid. The chip is the control now, and
 * what it opens is the board's own Access fragment, fetched from the same
 * controller the board's header fetches it from.
 *
 * ⚠️ WHAT IS PINNED HERE IS WHO IS OFFERED THE CONTROL. The endpoints behind
 * the panel refuse regardless — this is presentation, and presentation that
 * offers a reader a 403 is read as a bug rather than as a permission.
 *
 * ⚠️ THE PAGE IS REACT NOW (work surfaces page 5), SO READING THE RESPONSE
 * BODY AS RAW HTML PROVES NOTHING HERE. `inertiaProps()` reads the props
 * instead — see `tests/Tasks/SpaceFilesPageTest.php`, whose idiom these
 * rewritten tests are copied from. `SpaceRow.canFile` is what decided whether
 * `index.blade.php` drew the audience chip as a `<button data-access-open>` or
 * a plain `<span>` (`index.blade.php:301-312`); that fact travels as the prop
 * now, not as which markup was printed.
 *
 * `test_the_chip_fetches_the_boards_access_data` reads what the chip's own
 * press fetches today: a partial visit naming `access`, keyed by
 * `?access_space=`, answered by `SpacesScreen::accessFor()` (which merges
 * `SpaceMast::access()`) — JSON, not the `?panel=access` Blade fragment this
 * test used to fetch. `space-access.blade.php` lost its last runtime
 * consumer and is gone; `AccessRoster.tsx` reads this partial instead.
 *
 * @package Tests\Feature
 */
class SpacesListSharesFromTheCardTest extends TestCase
{
    private User $person;

    private int $tenant = 0;

    private int $mine = 0;

    private int $theirs = 0;

    protected function setUp(): void
    {
        parent::setUp();

        DB::connection('pgsql_provisioning')->table('users')->insert([
            ['id' => 71, 'name' => 'Card Reader', 'email' => 'cards@example.test', 'password' => 'x'],
            ['id' => 72, 'name' => 'Somebody Else', 'email' => 'else-cards@example.test', 'password' => 'x'],
        ]);

        $provisioner = new TenantProvisioner();
        $this->tenant = $provisioner->workspace('Card Org', ownerId: 71);
        $provisioner->addMember($this->tenant, 72);

        $this->person = User::find(71);

        TenantContext::apply([$this->tenant], $this->tenant);

        $this->mine = $this->board('My Board', 71);

        // ⚠️ MODULE-WIDE, so the reader can SEE it without owning it — which is
        // the only shape in which "readable but not manageable" exists on this
        // page, and the whole point of the second assertion below.
        $this->theirs = $this->board('Their Board', 72, Space::VISIBILITY_MODULE);
    }

    private function board(string $name, int $ownerId, string $visibility = 'private'): int
    {
        $id = (int) DB::table('spaces')->insertGetId([
            'name' => $name,
            'visibility' => $visibility,
            'owner_user_id' => $ownerId,
            'created_by' => $ownerId,
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        DB::table('space_members')->insert([
            'space_id' => $id, 'user_id' => $ownerId, 'role' => 'owner',
            'created_by' => $ownerId, 'created_at' => now(),
        ]);

        return $id;
    }

    /**
     * @return array<string, mixed>
     */
    private function page(): array
    {
        return $this->actingAs($this->person)
            ->withSession(['active_tenant_id' => $this->tenant])
            ->get('/spaces')
            ->assertOk()
            ->inertiaProps();
    }

    /**
     * One card's own row, out of the flat `spaces` list.
     *
     * ⚠️ PER CARD AND NOT PER PAGE, because the page has more boards on it than
     * this fixture writes: SeedTasksDemoSpace gives a reader who can edit and
     * owns nothing a demo board on their first page load, and counting a flag
     * across the whole list would be counting that one too.
     *
     * @param array<string, mixed> $props
     * @param int $spaceId
     * @return array<string, mixed>
     */
    private function row(array $props, int $spaceId): array
    {
        foreach ($props['spaces'] as $row) {
            if ((int) $row['id'] === $spaceId) {
                return $row;
            }
        }

        $this->fail('No card on the page for space ' . $spaceId . '.');
    }

    public function test_the_audience_chip_is_a_control_on_a_board_you_own(): void
    {
        $props = $this->page();
        $row = $this->row($props, $this->mine);

        // ⚠️ `canFile` IS THE AUDIENCE CHIP'S OWN CONDITION NOW — `canManage
        // && !archived`, computed server-side (`SpacesScreen`'s own docblock).
        // The container draws a pressable chip when it is true and a plain one
        // when it is not; there is no separate "is this chip a button" flag.
        $this->assertTrue($row['canManage']);
        $this->assertTrue($row['canFile']);
        $this->assertFalse($row['archived']);
    }

    /**
     * ⚠️ THE READABLE CARD GETS A PLAIN CHIP. Both boards are on the page, so
     * an assertion that `canFile` is false somewhere would pass with a
     * control on every OTHER card — this reads the card itself.
     */
    public function test_a_board_you_can_only_read_keeps_a_plain_chip(): void
    {
        $props = $this->page();

        $this->assertContains('Their Board', array_column($props['spaces'], 'name'));

        $row = $this->row($props, $this->theirs);

        $this->assertFalse($row['canManage']);
        $this->assertFalse($row['canFile']);
    }

    /**
     * The create dialog's own bundle is offered to somebody who may make a
     * board, on the partial visit its open fires — never on the first render,
     * the same `Inertia::optional()` bargain page 4's `access` and
     * `identityCatalogue` strike.
     */
    public function test_the_create_dialog_is_on_the_page(): void
    {
        $bare = $this->page();

        $this->assertTrue($bare['canCreate']);
        $this->assertArrayNotHasKey('createOptions', $bare);

        TenantContext::apply([$this->tenant], $this->tenant);
        DB::table('teams')->insert([
            'name' => 'Card Team', 'created_at' => now(), 'updated_at' => now(),
        ]);

        $options = $this->createOptions('/spaces');

        $this->assertSame($this->tenant, $options['workspaceId']);
        $this->assertArrayHasKey('teams', $options);
        $this->assertArrayHasKey('people', $options);

        // ⚠️ queue §A5 — a team's own initials, computed server-side rather
        // than reimplemented client-side (`PersonInitials::of('Card Team')`
        // is 'C' + 'T').
        $team = collect($options['teams'])->firstWhere('name', 'Card Team');
        $this->assertNotNull($team, 'the seeded team is offered');
        $this->assertSame('CT', $team['initials']);

        $this->assertSame(3, count($options['visibilities']));

        // ⚠️ NO OWNER AMONG THE TEAM ROLES — a team cannot own a board.
        $this->assertNotContains('owner', array_column($options['teamRoles'], 'value'));
        $this->assertContains('owner', array_column($options['memberRoles'], 'value'));

        // ⚠️ queue §A1/H — EDITOR FIRST, NOT OWNER. The add row seeds its role
        // picker from `memberRoles[0]`; an untouched press must post 'editor',
        // never 'owner' — see `SpacesScreen`'s own docblock on why the order
        // IS the security control.
        $this->assertSame('editor', $options['memberRoles'][0]['value']);

        $this->assertArrayHasKey('catalogue', $options);
        $this->assertArrayHasKey('colours', $options['catalogue']);
        $this->assertArrayHasKey('icons', $options['catalogue']);
        $this->assertArrayHasKey('emoji', $options['catalogue']);

        // ⚠️ THE PICTURE HALF OF THE CATALOGUE IS THE HALF THIS DIALOG USED TO
        // HAVE NO USE FOR. It has always been on the wire — `catalogue` IS
        // `SpaceMast::identityCatalogue()`, whole — but nothing drew it,
        // because this method sent none of the three WORDS the tab needs. Now
        // that the create dialog stages a picture and posts it once the board
        // has an id, both halves have to be there.
        $this->assertArrayHasKey('picture', $options['catalogue']);
        $this->assertArrayHasKey('accept', $options['catalogue']['picture']);
        $this->assertNotSame('', (string) $options['catalogue']['picture']['hint']);

        // ⚠️ A LITERAL `:space`, NOT A BUILT PATH — the container has no id
        // until the create has answered. Same idiom as this page's own
        // `writes.grantTeam`/`writes.revokeTeam`.
        $this->assertStringContainsString(':space', $options['iconHref']);
        $this->assertStringEndsWith('/icon', $options['iconHref']);

        // ⚠️ queue §A2/§F1/§F2 — the component's own field names, not the
        // ones this method used to send (`createSpace`, no `addMember`/`role`
        // at all).
        $this->assertSame(__('app.create_space'), $options['labels']['create']);
        $this->assertSame(__('app.add_member'), $options['labels']['addMember']);
        $this->assertSame(__('app.role'), $options['labels']['role']);
        $this->assertSame(__('app.space_name_needed'), $options['labels']['nameRequired']);
        $this->assertSame(__('app.space_share_off'), $options['labels']['removeStaged']);
        $this->assertSame(__('app.manage_teams'), $options['labels']['manageTeams']);

        // ⚠️ THE THREE PICTURE WORDS, BACK — and deliberately the SAME three
        // `__()` calls `SpaceMast::labels()` makes for the identity editor.
        // One component picks a board's face in both places now
        // (`packages/ui/components/app/FacePicker.tsx`); two vocabularies for one
        // control is how the two of them drifted apart in the first place.
        $this->assertSame(__('app.face_picture'), $options['labels']['facePicture']);
        $this->assertSame(__('app.space_picture_choose'), $options['labels']['pictureChoose']);
        $this->assertSame(__('app.space_picture_remove'), $options['labels']['pictureRemove']);

        // The search field over the icon/emoji grids, and the sentence the
        // container flashes when a staged picture is refused AFTER the board
        // has already been made.
        $this->assertSame(__('app.search'), $options['labels']['faceSearch']);
        $this->assertArrayHasKey('faceSearchNone', $options['labels']);
        $this->assertArrayHasKey('picturePostponed', $options['labels']);

        // ⚠️ queue §A6 — the empty-picker links, gated on being an admin OF
        // THIS WORKSPACE (Card Org, whose owner `$this->person` is).
        $this->assertNotNull($options['manageTeamsHref']);
        $this->assertStringContainsString('/workspace/teams', $options['manageTeamsHref']);
        $this->assertNotNull($options['invitePeopleHref']);
        $this->assertStringContainsString('/workspace/people', $options['invitePeopleHref']);
    }

    /**
     * ⚠️ THE ROSTER FOLLOWS THE PICKER, NOT THE SESSION — queue §H3, the
     * security-shaped fix this fixer round exists for. Before it,
     * `createOptions()` never called `TenantContext::actIn()`, so switching
     * the dialog's own workspace picker refreshed `teams` (a plain `WHERE
     * tenant_id`) but never `people` (read through `TaskAccessService::
     * appViewerIds()`, keyed by the ACTIVE workspace) — offering a roster that
     * belonged to whichever workspace the SESSION happened to be acting in,
     * never the one the picker was actually showing.
     */
    public function test_switching_the_dialogs_workspace_scopes_both_teams_and_people(): void
    {
        [$second, $secondPersonId] = $this->seedASecondWorkspace();

        $options = $this->createOptions('/spaces?tenant_id=' . $second);

        $this->assertSame($second, $options['workspaceId']);
        $this->assertContains('Second Org Team', array_column($options['teams'], 'name'));
        $this->assertContains($secondPersonId, array_column($options['people'], 'id'));

        // ⚠️ NOT CARD ORG'S OWN MEMBER — the exact defect: before the fix,
        // `people` never moved off the session's workspace no matter what the
        // picker asked for.
        $this->assertNotContains(72, array_column($options['people'], 'id'));
    }

    /**
     * ⚠️ THE DIALOG'S OWN FETCH MUST NEVER MOVE THE SESSION-WIDE LENS — queue
     * §H2. `GET /spaces` carries `workspace.lens`, and `RemembersWorkspaceLens`
     * persists `?workspace=` to the session on ANY GET. Before this fix the
     * dialog's picker re-asked through that same key, so opening "New space",
     * looking at another workspace and pressing Cancel narrowed Home, Focus,
     * Plan my day and this very page from then on — with nothing on screen
     * saying why. `tenant_id` is a key neither `RemembersWorkspaceLens` nor
     * `NarrowsToWorkspace::workspaceLens()` reads, so asking with it cannot do
     * this.
     */
    public function test_switching_the_dialogs_workspace_does_not_move_the_session_lens(): void
    {
        [$second] = $this->seedASecondWorkspace();

        $response = $this->actingAs($this->person)
            ->withSession(['active_tenant_id' => $this->tenant])
            ->withHeaders([
                'X-Inertia' => 'true',
                'X-Inertia-Partial-Component' => 'App/Spaces',
                'X-Inertia-Partial-Data' => 'createOptions',
                'X-Inertia-Version' => (new HandleInertiaRequests())->version($this->app['request']),
            ])
            ->get('/spaces?tenant_id=' . $second)
            ->assertOk();

        $response->assertSessionMissing(\App\Http\Middleware\RemembersWorkspaceLens::SESSION_KEY);
    }

    /**
     * A second workspace `$this->person` also belongs to, with its own team
     * and its own invitable member — neither of which Card Org (the fixture
     * `setUp()` already builds) has any of.
     *
     * @return array{0: int, 1: int} the workspace id, and the member's user id
     */
    private function seedASecondWorkspace(): array
    {
        DB::connection('pgsql_provisioning')->table('users')->insert([
            ['id' => 75, 'name' => 'Second Org Owner', 'email' => 'second-org-owner@example.test', 'password' => 'x'],
            ['id' => 76, 'name' => 'Second Org Member', 'email' => 'second-org-member@example.test', 'password' => 'x'],
        ]);

        $provisioner = new TenantProvisioner();
        $second = $provisioner->workspace('Second Org', ownerId: 75);
        $provisioner->addMember($second, $this->person->id);
        $provisioner->addMember($second, 76);

        // ⚠️ THE COLUMN DEFAULT IS WHAT PUTS `tenant_id` ON THIS ROW — see
        // `WorkspaceLensTest`'s own fixture note. Narrowed to ONLY the second
        // workspace for the length of this insert so it lands there and not
        // in Card Org, which is `TenantContext`'s ACTIVE workspace otherwise.
        TenantContext::apply([$second], $second);
        DB::table('teams')->insert([
            'name' => 'Second Org Team', 'created_at' => now(), 'updated_at' => now(),
        ]);

        return [$second, 76];
    }

    /**
     * `createOptions`, fetched exactly as the dialog's own open (or workspace
     * switch) fetches it — a partial visit naming nothing else.
     *
     * @param string $url
     * @return array<string, mixed>
     */
    private function createOptions(string $url): array
    {
        return $this->actingAs($this->person)
            ->withSession(['active_tenant_id' => $this->tenant])
            ->withHeaders([
                'X-Inertia' => 'true',
                'X-Inertia-Partial-Component' => 'App/Spaces',
                'X-Inertia-Partial-Data' => 'createOptions',
                'X-Inertia-Version' => (new HandleInertiaRequests())->version($this->app['request']),
            ])
            ->get($url)
            ->assertStatus(200)
            ->json('props.createOptions');
    }

    /**
     * The data the chip fetches is the board's own Access roster — the same
     * bundle the board's header opens, with the visibility choice, the
     * members and the grantable teams in it.
     *
     * ⚠️ PART OF THIS PAGE'S PROPS NOW, UNLIKE BEFORE. The chip's press is a
     * partial visit naming `access` and `?access_space=`, answered by
     * `SpacesScreen::accessFor()` — not a `GET .../settings?panel=access`
     * fetch of a Blade fragment, which `space-access.blade.php` going away
     * makes moot.
     */
    public function test_the_chip_fetches_the_boards_access_data(): void
    {
        $access = $this->accessData($this->mine);

        $this->assertNotNull($access, 'the partial visit must answer with the pressed card\'s own roster.');
        $this->assertSame($this->mine, $access['spaceId']);
        $this->assertArrayHasKey('visibility', $access);
        $this->assertArrayHasKey('members', $access);
        $this->assertArrayHasKey('teams', $access);
        $this->assertArrayHasKey('grantableTeams', $access);
    }

    /**
     * `access`, fetched exactly as the card's own chip press fetches it — a
     * partial visit naming `access_space`.
     *
     * @param int $spaceId
     * @return array<string, mixed>|null
     */
    private function accessData(int $spaceId): ?array
    {
        return $this->actingAs($this->person)
            ->withSession(['active_tenant_id' => $this->tenant])
            ->withHeaders([
                'X-Inertia' => 'true',
                'X-Inertia-Partial-Component' => 'App/Spaces',
                'X-Inertia-Partial-Data' => 'access',
                'X-Inertia-Version' => (new HandleInertiaRequests())->version($this->app['request']),
            ])
            ->get('/spaces?access_space=' . $spaceId)
            ->assertOk()
            ->json('props.access');
    }
}
