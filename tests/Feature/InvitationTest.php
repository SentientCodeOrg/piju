<?php

namespace Tests\Feature;

use App\Models\User;
use App\Services\InvitationRefused;
use App\Services\Invitations;
use App\Services\TaskActivityFeed;
use App\Services\TenantProvisioner;
use App\Support\Tenancy\TenantContext;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Inertia\Testing\AssertableInertia;
use Tests\TestCase;

/**
 * Invitations: the general way into a workspace.
 *
 * ⚠️ THE ACCEPTOR IS NOT A MEMBER, which is the whole difficulty. Through the
 * application role the invitation row does not exist for them; the accept
 * path goes through the provisioning role, like signup. Every test here
 * accepts as somebody who is in nothing the admin can see.
 */
class InvitationTest extends TestCase
{
    private User $admin;
    private User $member;
    private User $newcomer;
    private int $org;

    protected function setUp(): void
    {
        parent::setUp();

        DB::connection('pgsql_provisioning')->table('users')->insert([
            ['id' => 121, 'name' => 'Org Admin', 'email' => 'admin@example.test', 'password' => 'x'],
            ['id' => 122, 'name' => 'Org Member', 'email' => 'member@example.test', 'password' => 'x'],
            ['id' => 123, 'name' => 'Newcomer', 'email' => 'new@example.test', 'password' => 'x'],
        ]);
        // The inviter has proven the address; the invitees stay unproven.
        DB::connection('pgsql_provisioning')->table('users')->where('id', 121)->update(['email_verified_at' => now()]);

        $provisioner = new TenantProvisioner();
        $this->org = $provisioner->workspace('Invited Org', ownerId: 121);
        $provisioner->addMember($this->org, 122, 'member');
        // The newcomer has a workspace of their own, as everybody does.
        $provisioner->personalTenantFor(123, 'Newcomer');

        $this->admin = User::find(121);
        $this->member = User::find(122);
        $this->newcomer = User::find(123);
    }

    /**
     * ⚠️ AN ADMIN WHO HAS NOT PROVEN THEIR ADDRESS LETS NOBODY IN. The account
     * may be somebody else's at that address; whoever made it must not fill a
     * workspace with their own people and links for its owner to inherit.
     */
    public function test_an_unconfirmed_admin_cannot_invite_anybody(): void
    {
        DB::connection('pgsql_provisioning')->table('users')->where('id', 121)->update(['email_verified_at' => null]);

        foreach (['', 'friend@example.test'] as $person) {
            $this->actingAs($this->admin->fresh())
                ->withSession(['active_tenant_id' => $this->org])
                ->post("/workspace/{$this->org}/people/add", ['person' => $person, 'role' => 'member'])
                ->assertRedirect()
                ->assertSessionMissing('invitation_url');
            $this->assertSame(__('profile.invite_unconfirmed'), session('flash')['message'] ?? null);
        }

        $this->assertSame(0, DB::connection('pgsql_reporting')->table('invitations')->where('tenant_id', $this->org)->count());

        try {
            app(Invitations::class)->create($this->org, 121, 'member', 'friend@example.test');
            $this->fail('the service minted a link for an unconfirmed admin');
        } catch (InvitationRefused $refused) {
            $this->assertSame('invite_unconfirmed', $refused->reason);
        }
    }

    /**
     * Mint a link from the People page's one control.
     *
     * ⚠️ THE BOX IS `person`, NOT `email`, AND AN EMPTY ONE IS THE UNBOUND
     * LINK. Adding and inviting are one form now, so what comes back depends on
     * what is typed: an address nobody has an account for mints a link bound to
     * it, and nothing at all mints one anybody may take. An address that DOES
     * have an account adds them instead — {@see mintFor()} is how a bound link
     * for one of those is made at all.
     *
     * @param array<string, mixed> $body
     * @return string
     */
    private function mint(array $body = ['role' => 'member']): string
    {
        $response = $this->actingAs($this->admin)
            ->withSession(['active_tenant_id' => $this->org])
            ->post("/workspace/{$this->org}/people/add", $body);

        $response->assertRedirect();
        $response->assertSessionHasNoErrors();
        $url = (string) $response->baseResponse->getSession()?->get('invitation_url', session('invitation_url'));
        $this->assertMatchesRegularExpression('#/join/[A-Za-z0-9]{40}$#', $url);

        return substr($url, -40);
    }

    /**
     * A link bound to an address that already has an account here.
     *
     * ⚠️ NOT REACHABLE FROM THE PAGE ANY MORE, and deliberately: typing such an
     * address into the one control adds that person. The STATE is still an
     * ordinary one — a link is minted for an address with nobody behind it and
     * the account arrives afterwards — and the accept-by-id path below is what
     * that person then uses, so these tests make it the way it happens.
     *
     * @param string $email
     * @param string $role
     * @return string
     */
    private function mintFor(string $email, string $role = 'member'): string
    {
        TenantContext::apply([$this->org], $this->org);

        return app(Invitations::class)->create($this->org, 121, $role, $email);
    }

    public function test_an_admin_mints_a_link_and_a_newcomer_joins_with_it(): void
    {
        $token = $this->mint();

        // The page says what it is for, before anything is taken.
        //
        // ⚠️ THE PROP THAT DRIVES THE BRANCH, NOT `assertSee`. The props blob
        // carries every state's own strings regardless of which one the page
        // is actually drawing (`state.kind` is what the view branches on), so
        // an `assertSee('Invited Org')` would keep passing even if the offer
        // branch never rendered at all — see `App\Http\Controllers\
        // InvitationController::joinAppProps()`.
        $this->actingAs($this->newcomer)->get("/join/{$token}")
            ->assertInertia(fn (AssertableInertia $page) => $page
                ->component('App/Join')
                ->where('state.kind', 'offer')
                ->where('state.tenantName', 'Invited Org'));

        $this->actingAs($this->newcomer)->post("/join/{$token}")->assertRedirect('/');

        $this->assertTrue((new TenantProvisioner())->isMember($this->org, 123));
        $this->assertSame('member', DB::connection('pgsql_reporting')->table('tenant_users')
            ->where('tenant_id', $this->org)->where('user_id', 123)->value('role'));
        $this->assertSame($this->org, (int) session('active_tenant_id'), 'they land in the workspace they joined');
    }

    public function test_the_role_on_the_link_is_the_role_they_get(): void
    {
        $token = $this->mint(['role' => 'admin']);

        $this->actingAs($this->newcomer)->post("/join/{$token}");

        $this->assertSame('admin', DB::connection('pgsql_reporting')->table('tenant_users')
            ->where('tenant_id', $this->org)->where('user_id', 123)->value('role'));
    }

    /** ⚠️ ONCE. The second person to open a used link gets a refusal, not a seat. */
    public function test_a_link_works_once(): void
    {
        $token = $this->mint();

        $this->actingAs($this->newcomer)->post("/join/{$token}")->assertRedirect('/');

        DB::connection('pgsql_provisioning')->table('users')->insert([
            ['id' => 124, 'name' => 'Second', 'email' => 'second@example.test', 'password' => 'x'],
        ]);

        $this->actingAs(User::find(124))->post("/join/{$token}")
            ->assertRedirect("/join/{$token}")->assertSessionHasErrors('invitation');
        $this->assertFalse((new TenantProvisioner())->isMember($this->org, 124));
    }

    public function test_an_expired_link_is_refused(): void
    {
        $token = $this->mint();

        DB::connection('pgsql_provisioning')->table('invitations')->update(['expires_at' => Carbon::now()->subDay()]);

        $this->actingAs($this->newcomer)->post("/join/{$token}")->assertSessionHasErrors('invitation');
        $this->assertFalse((new TenantProvisioner())->isMember($this->org, 123));
    }

    /** ⚠️ THE WRONG ACCOUNT LEARNS NOTHING ABOUT THE LINK'S STATE: used and expired answer as "other address". */
    public function test_the_wrong_address_is_refused_before_used_or_expired(): void
    {
        $token = $this->mint(['role' => 'member', 'person' => 'somebody-else@example.test']);

        DB::connection('pgsql_provisioning')->table('invitations')
            ->update(['accepted_at' => Carbon::now(), 'expires_at' => Carbon::now()->subDay()]);

        try {
            app(\App\Services\Invitations::class)->accept($token, $this->newcomer);
            $this->fail('A link for another address was taken.');
        } catch (\App\Services\InvitationRefused $refused) {
            $this->assertSame('invitation_other_address', $refused->reason);
        }
    }

    public function test_a_link_made_for_an_address_is_refused_to_another(): void
    {
        $token = $this->mint(['role' => 'member', 'person' => 'somebody-else@example.test']);

        $this->actingAs($this->newcomer)->post("/join/{$token}")->assertSessionHasErrors('invitation');
        $this->assertFalse((new TenantProvisioner())->isMember($this->org, 123));
    }

    /** ⚠️ THE ADMIN ROLE IS THE DATABASE'S ANSWER, and a member is not one. */
    /**
     * ⚠️ A LINK FOR SOMEBODY ALREADY IN THE WORKSPACE IS REFUSED AT MINTING,
     * not left for `accept()` to shrug at. It would be taken, `accept()` would
     * find the membership and skip `addMember()`, and the whole exchange would
     * report success while changing nothing — including the ROLE, which is what
     * an admin re-inviting somebody is usually trying to change.
     */
    public function test_a_link_is_refused_for_somebody_already_in(): void
    {
        $before = DB::table('invitations')->where('tenant_id', $this->org)->count();

        $this->actingAs($this->admin)
            ->withSession(['active_tenant_id' => $this->org])
            ->post("/workspace/{$this->org}/people/add", ['role' => 'member', 'person' => 'member@example.test'])
            ->assertRedirect();

        $this->assertSame(
            $before,
            DB::table('invitations')->where('tenant_id', $this->org)->count(),
            'no link may be minted for a member of the workspace'
        );

        // ⚠️ THE ADDRESS IS MATCHED CASE-INSENSITIVELY AND TRIMMED, because it
        // is stored that way — an admin typing it with a capital is the same
        // person, and a check that missed that would mint the link it just
        // refused.
        $this->actingAs($this->admin)
            ->withSession(['active_tenant_id' => $this->org])
            ->post("/workspace/{$this->org}/people/add", ['role' => 'member', 'person' => '  Member@Example.test '])
            ->assertRedirect();

        $this->assertSame($before, DB::table('invitations')->where('tenant_id', $this->org)->count());
    }

    /**
     * And the guard is the SERVICE's, not the page's.
     *
     * ⚠️ THE PAGE STOPPED REACHING IT when adding and inviting merged: an
     * address with an account behind it is added now, so the roster's own
     * `Membership::has()` refusal is what the test above measures. The guard in
     * {@see Invitations::create()} is still the one thing standing between a
     * console command — or any future caller acting outside its own
     * memberships — and a live link for somebody already in, whose acceptance
     * would report success and change nothing. Nothing exercised it any more.
     */
    public function test_the_service_refuses_a_link_for_somebody_already_in(): void
    {
        TenantContext::apply([$this->org], $this->org);

        $before = DB::table('invitations')->where('tenant_id', $this->org)->count();

        try {
            app(Invitations::class)->create($this->org, 121, 'member', 'member@example.test');
            $this->fail('a link for a member of the workspace must be refused');
        } catch (InvitationRefused $refused) {
            $this->assertSame('invite_already_member', $refused->reason);
        }

        $this->assertSame($before, DB::table('invitations')->where('tenant_id', $this->org)->count());
    }

    /**
     * ⚠️ THE MEMBER GUARD MATCHES ON `lower(email)`, NOT ON THE COLUMN.
     * `users.email` is a plain varchar under a plain btree unique index and
     * registration stores what was typed, so an account held as
     * `Member@Example.test` is a different row from `member@example.test` — and
     * an exact match against the lowercased needle finds neither. The guard was
     * defeated by a capital letter, while `accept()` compares
     * case-insensitively and would have let that person take the link.
     */
    public function test_the_member_guard_survives_a_capital_letter(): void
    {
        DB::connection('pgsql_provisioning')->table('users')
            ->where('id', 122)->update(['email' => 'Member@Example.test']);

        $before = DB::table('invitations')->where('tenant_id', $this->org)->count();

        $this->actingAs($this->admin)
            ->withSession(['active_tenant_id' => $this->org])
            ->post("/workspace/{$this->org}/people/add", ['role' => 'member', 'person' => 'member@example.test'])
            ->assertRedirect();

        $this->assertSame(
            $before,
            DB::table('invitations')->where('tenant_id', $this->org)->count(),
            'a mixed-case account is still a member of this workspace'
        );
    }
    /**
     * And a capital letter was only the ASCII half of the question.
     *
     * ⚠️ `mb_strtolower()` AND `lower()` ARE TWO CASE TABLES, and the guard
     * used one on each side. U+0130 `İ` — the dotted capital I of Turkish and
     * Azerbaijani, which Laravel's `email` rule accepts and this product's
     * registration therefore stores — folds to `i` + U+0307 under mbstring's
     * SpecialCasing mapping and to a plain `i` under PostgreSQL. So the needle
     * this guard bound could never equal the `lower(email)` it was compared
     * against, for any address carrying one: the member was not found, and the
     * link the whole method exists to refuse was minted.
     *
     * ⚠️ AND ACCEPTING IT REPORTS SUCCESS AND CHANGES NOTHING, which is the
     * cost. `accept()` compares PHP-fold to PHP-fold and so MATCHES — the
     * invitation is taken, `isMember()` is true, `addMember()` is skipped, and
     * the ROLE the admin was re-inviting them to change stays as it was.
     *
     * {@see \App\Services\Ordering\TextFold} is the one fold that agrees with
     * `lower()`, swept against the live cluster by
     * {@see \Tests\Tasks\MyTasksScaleTest::test_the_php_fold_and_the_sql_fold_are_one_fold()}.
     */
    public function test_the_member_guard_survives_a_dotted_capital_i(): void
    {
        DB::connection('pgsql_provisioning')->table('users')
            ->where('id', 122)->update(['email' => 'İnci@example.test']);

        TenantContext::apply([$this->org], $this->org);

        $before = DB::table('invitations')->where('tenant_id', $this->org)->count();

        try {
            app(Invitations::class)->create($this->org, 121, 'admin', 'İnci@example.test');
            $this->fail('a link for a member of the workspace must be refused');
        } catch (InvitationRefused $refused) {
            $this->assertSame('invite_already_member', $refused->reason);
        }

        $this->assertSame($before, DB::table('invitations')->where('tenant_id', $this->org)->count());
    }

    /**
     * The same two case tables, one gate earlier, and this is the one an admin
     * actually meets.
     *
     * ⚠️ THE ADDRESS IS A PLAIN INVITATION NOW, ACCOUNT OR NOT. An account held
     * at an address carrying U+0130 is invited like any other: the link binds
     * to the `lower()` fold, nobody is added, and the person takes it from
     * their banner.
     */
    public function test_a_colleague_whose_address_carries_a_dotted_capital_i_is_invited_not_added(): void
    {
        DB::connection('pgsql_provisioning')->table('users')
            ->where('id', 123)->update(['email' => 'İnci@example.test']);

        $this->actingAs($this->admin)
            ->withSession(['active_tenant_id' => $this->org])
            ->post("/workspace/{$this->org}/people/add", ['role' => 'member', 'person' => 'İnci@example.test'])
            ->assertRedirect();

        $this->assertNull(
            DB::connection('pgsql_reporting')->table('tenant_users')
                ->where('tenant_id', $this->org)->where('user_id', 123)->value('role'),
            'typing an address never adds anybody'
        );

        $this->assertSame(
            1,
            DB::connection('pgsql_reporting')->table('invitations')
                ->where('tenant_id', $this->org)->where('email', 'inci@example.test')->count(),
            'they were sent a bound invitation instead'
        );
    }

    /**
     * And the address gate on the page was ASCII-only, which is a second
     * mismatched pair of functions on the same road.
     *
     * ⚠️ `filter_var(..., FILTER_VALIDATE_EMAIL)` AND LARAVEL'S `email` RULE
     * DISAGREE. `RegisterController` validates with the rule, which accepts a
     * UTF-8 local part, so `İnci@example.test` is an account this product
     * creates. `filter_var()` refuses that exact string. So a colleague who had
     * NOT registered yet could not be sent a link at all: the old direct-add lookup
     * rightly found nobody, the gate then decided the address was not an
     * address, and the admin was told nobody goes by that.
     *
     * ⚠️ THE STORED VALUE IS THE `lower()` FOLD, which is what makes the link
     * findable again. {@see \App\Services\Ordering\TextFold} folds `İ` to a
     * plain `i`, as PostgreSQL does, so the row this mints is the row
     * `awaiting()` and `acceptAddressedTo()` look for.
     */
    public function test_a_link_can_be_minted_for_an_unregistered_dotted_capital_i_address(): void
    {
        $this->actingAs($this->admin)
            ->withSession(['active_tenant_id' => $this->org])
            ->post("/workspace/{$this->org}/people/add", ['role' => 'member', 'person' => 'İnci@example.test'])
            ->assertRedirect();

        $this->assertSame(
            1,
            DB::connection('pgsql_reporting')->table('invitations')
                ->where('tenant_id', $this->org)->where('email', 'inci@example.test')->count(),
            'an address registration would accept is one this page can mint a link for'
        );
    }
    /**
     * A link minted under the OLD fold is still findable under the new one.
     *
     * ⚠️ THE COLUMN IS A FOLDED VALUE, SO CHANGING THE FOLD ORPHANS ITS ROWS.
     * `awaiting()` and `acceptAddressedTo()` match `invitations.email` EXACTLY
     * against a freshly folded needle, so a row `mb_strtolower()` wrote as
     * `i` + U+0307 can never equal the `inci@…` {@see TextFold} now produces.
     * Such rows are real: `32ef4280` validated the invite form with Laravel's
     * `email` rule — which accepts a UTF-8 local part — and passed it straight
     * to `create()`, until `604318a9` added the ASCII-only `filter_var()` gate
     * seventeen hours later. `LIFETIME_DAYS` is 14, so one is live until
     * 2026-09-16.
     *
     * The migration re-folds them. This asserts the whole round trip, not just
     * the UPDATE: the repaired row is one `awaiting()` hands back.
     */
    public function test_a_link_minted_under_the_old_fold_is_re_folded_and_still_found(): void
    {
        TenantContext::apply([$this->org], $this->org);

        // Exactly what mb_strtolower('İnci@example.test') used to store.
        $stored = mb_strtolower('İnci@example.test');
        $this->assertSame("i\u{0307}nci@example.test", $stored, 'the old fold is what this test is about');

        DB::table('invitations')->insert([
            'tenant_id' => $this->org,
            'token_hash' => hash('sha256', 'a-token-from-before-the-fold-changed'),
            'role' => 'member',
            'email' => $stored,
            'created_by' => 121,
            'expires_at' => Carbon::now()->addDays(7),
            'created_at' => Carbon::now(),
        ]);

        $this->assertSame(
            [],
            app(Invitations::class)->awaiting('İnci@example.test'),
            'before the migration the row is orphaned, which is what it repairs'
        );

        (require base_path(
            'database/migrations/2026_09_09_120000_invitation_addresses_take_the_databases_fold.php'
        ))->up();

        TenantContext::apply([$this->org], $this->org);

        $awaiting = app(Invitations::class)->awaiting('İnci@example.test');

        $this->assertCount(1, $awaiting, 'the re-folded row is the one the new needle finds');
        $this->assertSame($this->org, $awaiting[0]['tenant_id']);
    }

    /**
     * And a second live link for one address is refused for the same reason.
     *
     * ⚠️ THE ADDRESS HAS NO ACCOUNT, which is the only shape that mints a link
     * at all now — an address that has one is added, and there is nothing to
     * mint twice.
     */
    public function test_a_second_link_for_one_address_is_refused(): void
    {
        $this->mint(['role' => 'member', 'person' => 'nobody@example.test']);

        $this->actingAs($this->admin)
            ->withSession(['active_tenant_id' => $this->org])
            ->post("/workspace/{$this->org}/people/add", ['role' => 'member', 'person' => 'nobody@example.test'])
            ->assertRedirect();

        $this->assertSame(
            1,
            DB::table('invitations')->where('tenant_id', $this->org)->where('email', 'nobody@example.test')->count()
        );
    }

    /**
     * ⚠️ AN INVITATION SURVIVES BEING MISSED, and until now it did not. The link
     * is shown once and only its hash is stored; a guest who opens it has the
     * token put in their session, and sign-in spends it on ONE redirect. Miss
     * that and nothing in the product said an invitation existed — the token
     * cannot be recovered from the hash, and the admin who minted it cannot see
     * it either.
     */
    public function test_an_invitation_addressed_to_you_is_listed_and_can_be_taken(): void
    {
        $token = $this->mintFor('new@example.test');

        // ⚠️ LISTED ONLY TO A PROVEN ADDRESS — see the unproven test below.
        DB::connection('pgsql_provisioning')->table('users')->where('id', 123)->update(['email_verified_at' => now()]);
        $this->newcomer = User::findOrFail(123);

        $this->actingAs($this->newcomer)->get('/workspace/new')
            ->assertOk()
            ->assertInertia(fn (AssertableInertia $page) => $page
                ->component('App/Workspace/New')
                ->has('awaiting', 1)
                ->where('awaiting.0.tenantName', 'Invited Org'));

        $id = (int) DB::connection('pgsql_reporting')->table('invitations')
            ->where('tenant_id', $this->org)->where('email', 'new@example.test')->value('id');

        // ⚠️ THE SESSION HOLDS THE TOKEN, which is what the person this path
        // exists for actually has: they opened the link as a guest, signed in,
        // and missed the one redirect. See the refusal test below for why the
        // address alone is not enough.
        $this->actingAs($this->newcomer)
            ->withSession(['join.token' => $token])
            ->post('/invitations/' . $id . '/accept')
            ->assertRedirect('/');

        $this->assertTrue((new TenantProvisioner())->isMember($this->org, 123));
    }

    /**
     * ⚠️ THE ADDRESS ALONE IS NOT A CREDENTIAL, because nothing in this product
     * proves one: `email_verified_at` is never written, and registration
     * enforces `unique:users,email` and nothing else. An invitation minted for
     * an address with no account yet — the commonest shape there is — would
     * otherwise be takeable by whoever registered that address first, having
     * never held the link. One gate where there had been two.
     */
    public function test_the_address_alone_cannot_take_an_invitation(): void
    {
        $this->mintFor('new@example.test', 'admin');

        $id = (int) DB::connection('pgsql_reporting')->table('invitations')
            ->where('tenant_id', $this->org)->where('email', 'new@example.test')->value('id');

        // No token in the session: they never held the link.
        $this->actingAs($this->newcomer)
            ->post('/invitations/' . $id . '/accept')
            ->assertRedirect('/workspace/new');

        $this->assertFalse((new TenantProvisioner())->isMember($this->org, 123));

        // ⚠️ AND A TOKEN FOR A DIFFERENT INVITATION IS NOT A KEY TO THIS ONE.
        // The held token is compared against THIS row's stored hash.
        $other = $this->mint(['role' => 'member']);

        $this->actingAs($this->newcomer)
            ->withSession(['join.token' => $other])
            ->post('/invitations/' . $id . '/accept')
            ->assertRedirect('/workspace/new');

        $this->assertFalse((new TenantProvisioner())->isMember($this->org, 123));
    }

    /** A verified address is the other way through, for when verification lands. */
    public function test_a_verified_address_may_take_it_without_the_link(): void
    {
        $this->mintFor('new@example.test');

        DB::connection('pgsql_provisioning')->table('users')
            ->where('id', 123)->update(['email_verified_at' => now()]);

        $id = (int) DB::connection('pgsql_reporting')->table('invitations')
            ->where('tenant_id', $this->org)->where('email', 'new@example.test')->value('id');

        $this->actingAs(User::findOrFail(123))
            ->post('/invitations/' . $id . '/accept')
            ->assertRedirect('/');

        $this->assertTrue((new TenantProvisioner())->isMember($this->org, 123));
    }

    /**
     * ⚠️ AN UNBOUND LINK IS NEVER LISTED, AND NEVER TAKEN THIS WAY. Its token is
     * the whole of its security — it is a way in for whoever holds it — so
     * showing it to somebody who does not hold it would hand out the
     * workspace.
     */
    public function test_an_unbound_invitation_is_not_listed_and_not_takeable(): void
    {
        $this->mint(['role' => 'member']);    // no address

        $this->actingAs($this->newcomer)->get('/workspace/new')
            ->assertOk()
            ->assertInertia(fn (AssertableInertia $page) => $page
                ->component('App/Workspace/New')
                ->has('awaiting', 0));

        $id = (int) DB::connection('pgsql_reporting')->table('invitations')
            ->where('tenant_id', $this->org)->whereNull('email')->value('id');

        // Even holding its own token: an unbound invitation is taken by the
        // link, through `/join/{token}`, and never by id.
        $this->actingAs($this->newcomer)
            ->post('/invitations/' . $id . '/accept')
            ->assertRedirect('/workspace/new');

        $this->assertFalse((new TenantProvisioner())->isMember($this->org, 123));
    }

    /** And one addressed to somebody else is refused the same way, by id. */
    public function test_an_invitation_for_another_address_cannot_be_taken_by_id(): void
    {
        $this->mint(['role' => 'admin', 'person' => 'somebody@else.test']);

        $id = (int) DB::connection('pgsql_reporting')->table('invitations')
            ->where('tenant_id', $this->org)->where('email', 'somebody@else.test')->value('id');

        $this->actingAs($this->newcomer)
            ->post('/invitations/' . $id . '/accept')
            ->assertRedirect('/workspace/new');

        $this->assertFalse((new TenantProvisioner())->isMember($this->org, 123));
    }

    public function test_a_member_cannot_mint(): void
    {
        $this->actingAs($this->member)
            ->withSession(['active_tenant_id' => $this->org])
            ->post("/workspace/{$this->org}/people/add", ['role' => 'member'])
            ->assertStatus(403);
    }

    /** ⚠️ ONLY THE HASH IS KEPT: a read of the table is not a way in. */
    public function test_the_token_is_stored_hashed(): void
    {
        $token = $this->mint();

        $stored = DB::connection('pgsql_reporting')->table('invitations')->value('token_hash');

        $this->assertNotSame($token, $stored);
        $this->assertSame(hash('sha256', $token), $stored);
    }

    /**
     * A guest opens the link, signs in, and is brought back — through the
     * session, never through a parameter.
     */
    public function test_a_guest_is_brought_back_after_signing_in(): void
    {
        $token = $this->mint();

        // ⚠️ A GUEST, ACTUALLY. actingAs() in mint() keeps the admin signed in
        // for the rest of the test unless the guard is told otherwise.
        \Illuminate\Support\Facades\Auth::logout();
        $this->flushSession();

        // ⚠️ A PROP, NOT `assertSee`, SINCE PHASE 7 CROSSED THIS PAGE. The
        // Blade template's `{{ $invitation['tenant_name'] }}` inside
        // `profile.join_lead` is now `lead`, built server-side with `__()`.
        $this->get("/join/{$token}")
            ->assertInertia(fn (AssertableInertia $page) => $page
                ->component('Auth/Join')
                ->where('lead', __('profile.join_lead', ['name' => 'Invited Org'])))
            ->assertSessionHas('join.token', $token);

        // The password path: the newcomer signs in with a real password.
        DB::connection('pgsql_provisioning')->table('users')->where('id', 123)
            ->update(['password_hash' => \Illuminate\Support\Facades\Hash::make('a-long-enough-password'), 'is_active' => true]);

        $this->withSession(['join.token' => $token])
            ->post('/login', ['email' => 'new@example.test', 'password' => 'a-long-enough-password'])
            ->assertRedirect("/join/{$token}");
    }

    public function test_an_unknown_link_says_so_to_everybody(): void
    {
        $token = str_repeat('a', 40);

        $this->get("/join/{$token}")->assertOk()->assertSessionMissing('join.token');
        // The prop that drives the branch, not `assertSee` — see the sibling
        // conversion above for why.
        $this->actingAs($this->newcomer)->get("/join/{$token}")
            ->assertInertia(fn (AssertableInertia $page) => $page
                ->component('App/Join')
                ->where('state.kind', 'unknown'));
    }

    /**
     * The signed-in join page is NOT a work surface.
     *
     * ⚠️ THIS IS A REGRESSION TEST FOR A PORT THAT SILENTLY DROPPED TWO THINGS.
     * `app/join.blade.php` passed no `moduleApp`, so it drew the ordinary
     * padded page frame and the footer. `RendersAppScreen::appScreen()` sent
     * `appShell: true` unconditionally, and that one boolean is the
     * work-surface opt-in: `body.app .app-page` drops the 32px gutter, and
     * BOTH `inertia.blade.php` and `web/chrome/Shell.tsx` hide the footer.
     * Measured in a browser against the Blade it replaced, the content column
     * moved 32px left and 64px wider and the footer stopped being drawn — and
     * every test in this file stayed green, because a prop nobody asserts is
     * a prop nobody notices.
     */
    public function test_the_join_page_is_not_a_work_surface(): void
    {
        $token = $this->mint();

        $this->actingAs($this->newcomer)->get("/join/{$token}")
            ->assertInertia(fn (AssertableInertia $page) => $page
                ->component('App/Join')
                ->where('appShell', false));
    }

    /**
     * All six shapes of `App/Join`'s `state`, and the ORDER that picks them.
     *
     * ⚠️ THE ORDER IS THE LOGIC, AND ONLY TWO OF THE SIX HAD A SERVER-SIDE TEST.
     * `joinAppProps()` runs `join.blade.php`'s own `@elseif` chain — null →
     * accepted → expired → alreadyIn → offer — and `accepted` is checked BEFORE
     * `alreadyIn`, so a reader who took the link and pressed it again gets
     * "used", not "already in". `JoinView.test.tsx` covers all six, but it is
     * handed a hand-built `state` object, so it proves nothing about which
     * shape this controller chooses. That is the half that was untested.
     */
    public function test_every_join_state_is_chosen_the_way_the_blade_chose_it(): void
    {
        // Used — and by THIS reader, who is therefore also already in. The
        // `accepted`-before-`alreadyIn` order is what makes this 'used'.
        $token = $this->mint();
        $this->actingAs($this->newcomer)->post("/join/{$token}")->assertRedirect();

        $this->actingAs($this->newcomer)->get("/join/{$token}")
            ->assertInertia(fn (AssertableInertia $page) => $page
                ->component('App/Join')
                ->where('state.kind', 'used')
                ->where('state.alreadyIn', true));

        // Used, by somebody else — same kind, the other sub-branch.
        DB::connection('pgsql_provisioning')->table('users')->insert([
            ['id' => 129, 'name' => 'Onlooker', 'email' => 'onlooker@example.test', 'password' => 'x'],
        ]);
        (new TenantProvisioner())->personalTenantFor(129, 'Onlooker');

        $this->actingAs(User::find(129))->get("/join/{$token}")
            ->assertInertia(fn (AssertableInertia $page) => $page
                ->where('state.kind', 'used')
                ->where('state.alreadyIn', false));

        // Already in, on a link that is neither used nor expired.
        $fresh = $this->mint();
        $this->actingAs($this->member)->get("/join/{$fresh}")
            ->assertInertia(fn (AssertableInertia $page) => $page
                ->where('state.kind', 'alreadyIn'));

        // Expired.
        $stale = $this->mint();
        TenantContext::apply([$this->org], $this->org);
        DB::table('invitations')->update([
            'created_at' => Carbon::now()->subDays(Invitations::LIFETIME_DAYS + 2),
            'expires_at' => Carbon::now()->subDays(2),
        ]);

        $this->actingAs(User::find(129))->get("/join/{$stale}")
            ->assertInertia(fn (AssertableInertia $page) => $page
                ->where('state.kind', 'expired'));
    }

    /**
     * The unknown state still SAYS what it used to say.
     *
     * ⚠️ CONVERTING AN `assertSee` TO A PROP CHECK LOSES THE SENTENCE. The
     * branch assertion above is the right one for WHICH state was chosen, and
     * it is deliberately not a sentence — but nothing was left asserting that
     * the words reach the page at all, and `state.message` was there to carry
     * it. Both, not one: the kind proves the branch, the message proves the
     * copy.
     */
    public function test_the_unknown_state_still_carries_its_sentence(): void
    {
        $this->actingAs($this->newcomer)->get('/join/' . str_repeat('a', 40))
            ->assertInertia(fn (AssertableInertia $page) => $page
                ->where('state.kind', 'unknown')
                ->where('state.message', __('profile.invitation_unknown')));
    }

    // --------------------------------------------------- the guest join screen

    /**
     * ⚠️ THE GUEST-SCREEN ASSERTIONS FOR `/join/{token}` LIVE HERE, NOT IN
     * `GuestScreenTest` — batch 3's own brief, so the file that owns
     * `InvitationController` is the file that proves what its guest branch
     * renders. Also pins `chrome`/`settings` are `null`, the same invariant
     * `GuestScreenTest` proves for the other seven screens.
     *
     * @return void
     */
    public function test_an_unknown_link_renders_the_guest_screen_with_no_way_in(): void
    {
        $token = str_repeat('a', 40);

        $this->get("/join/{$token}")
            // The guest document — `/join/{token}` is answered to somebody who
            // is nobody yet, through `RendersGuestScreen::guestScreen()`.
            ->assertViewIs('inertia-auth')
            ->assertInertia(fn (AssertableInertia $page) => $page
                ->component('Auth/Join')
                ->where('lead', __('profile.invitation_unknown'))
                ->where('body', __('profile.join_unknown_body'))
                ->where('signIn', null)
                ->where('registerPrompt', null)
                ->where('chrome', null)
                ->where('settings', null));
    }

    public function test_an_open_invitation_offers_a_way_in_and_a_way_to_register(): void
    {
        $token = $this->mint();

        \Illuminate\Support\Facades\Auth::logout();
        $this->flushSession();

        $this->get("/join/{$token}")
            ->assertInertia(fn (AssertableInertia $page) => $page
                ->component('Auth/Join')
                ->where('body', __('profile.join_guest_body'))
                ->where('signIn.label', __('auth.sign_in'))
                ->where('signIn.href', route('login'))
                ->where('registerPrompt.label', __('profile.join_register'))
                ->where('registerPrompt.href', url('/register')));
    }

    /** ⚠️ ACCEPTED AND EXPIRED BOTH OFFER NEITHER — the link is spent either way. */
    public function test_an_already_accepted_link_offers_no_way_in(): void
    {
        $token = $this->mint();

        DB::connection('pgsql_provisioning')->table('invitations')
            ->update(['accepted_by' => 123, 'accepted_at' => Carbon::now()]);

        \Illuminate\Support\Facades\Auth::logout();
        $this->flushSession();

        $this->get("/join/{$token}")
            ->assertInertia(fn (AssertableInertia $page) => $page
                ->component('Auth/Join')
                ->where('body', __('profile.invitation_used'))
                ->where('signIn', null)
                ->where('registerPrompt', null));
    }

    public function test_an_expired_link_offers_no_way_in_on_the_guest_screen(): void
    {
        $token = $this->mint();

        DB::connection('pgsql_provisioning')->table('invitations')->update(['expires_at' => Carbon::now()->subDay()]);

        \Illuminate\Support\Facades\Auth::logout();
        $this->flushSession();

        $this->get("/join/{$token}")
            ->assertInertia(fn (AssertableInertia $page) => $page
                ->component('Auth/Join')
                ->where('body', __('profile.invitation_expired'))
                ->where('signIn', null)
                ->where('registerPrompt', null));
    }

    /**
     * The record of a join, and who is served it.
     *
     * ⚠️ THE ADMIN IS TOLD AND THE MEMBER IS NOT, which is the whole of the
     * feature: a workspace row carries no board, so `tenant_id` is its access
     * check and the roster's history belongs to whoever runs the place.
     */
    public function test_a_join_on_an_open_link_is_on_the_record_for_the_admins(): void
    {
        $token = $this->mint();

        $this->actingAs($this->newcomer)->post("/join/{$token}")->assertRedirect('/');

        $row = DB::connection('pgsql_reporting')->table('activity')
            ->where('event_type', 'member_joined')->first();

        $this->assertNotNull($row, 'the join was not recorded');
        $this->assertSame($this->org, (int) $row->tenant_id);
        $this->assertSame(123, (int) $row->user_id, 'the actor is the person who joined');
        $this->assertNull($row->task_id);
        $this->assertNull($row->space_id, 'a join belongs to no board');
        $this->assertEqualsCanonicalizing(
            ['role' => 'member', 'via' => 'link'],
            json_decode((string) $row->payload, true)
        );
    }

    /** ⚠️ THE DOOR IS RECORDED. A link bound to an address is not an open one. */
    public function test_a_bound_invitation_is_recorded_as_an_invitation(): void
    {
        $token = $this->mintFor('new@example.test', 'admin');

        $this->actingAs($this->newcomer)->post("/join/{$token}")->assertRedirect('/');

        $payload = json_decode((string) DB::connection('pgsql_reporting')->table('activity')
            ->where('event_type', 'member_joined')->value('payload'), true);

        $this->assertEqualsCanonicalizing(['role' => 'admin', 'via' => 'invitation'], $payload);
    }

    /** The same row, taken from the list of invitations rather than the link. */
    public function test_taking_an_invitation_by_id_is_recorded_too(): void
    {
        $token = $this->mintFor('new@example.test');

        $id = (int) DB::connection('pgsql_reporting')->table('invitations')
            ->where('tenant_id', $this->org)->where('email', 'new@example.test')->value('id');

        $this->actingAs($this->newcomer)
            ->withSession(['join.token' => $token])
            ->post('/invitations/' . $id . '/accept')
            ->assertRedirect('/');

        $this->assertSame(1, DB::connection('pgsql_reporting')->table('activity')
            ->where('event_type', 'member_joined')->count());
    }

    public function test_the_admin_reads_the_join_in_the_feed_and_a_member_does_not(): void
    {
        $token = $this->mint();

        $this->actingAs($this->newcomer)->post("/join/{$token}")->assertRedirect('/');

        TenantContext::apply([$this->org], $this->org);
        $feed = app(TaskActivityFeed::class);

        $bundles = $feed->for(121)['bundles'];

        $this->assertCount(1, $bundles);
        $this->assertTrue($bundles[0]['is_workspace']);
        $this->assertSame($this->org, $bundles[0]['workspace_id']);
        $this->assertTrue($bundles[0]['exists']);
        $this->assertSame('Invited Org', $bundles[0]['task']['title'], 'the workspace is the subject');
        $this->assertStringContainsString('joined the workspace', $bundles[0]['text']);
        // ⚠️ THE ACTOR IS THE JOINER, by id: these fixtures write `users.name`
        // and the product reads `full_name`, so the NAME here is "Someone"
        // for a reason that has nothing to do with the feature.
        $this->assertSame(123, $bundles[0]['actor']['id']);

        // ⚠️ AND THE RAIL LIGHTS FOR THEM, which is what "notified" means on a
        // page nobody has a bell for: the badge reads the same predicate.
        $this->assertSame(1, $feed->unseen(121, Carbon::now()->subDay()));

        // ⚠️ AND THE PAGE DRAWS IT AS THE WORKSPACE, NOT AS A MISSING BOARD.
        // A subject with neither a task nor a board behind it read as
        // `app.event_a_space` and `gone`, which is a row saying something
        // happened to a board that is not there.
        $row = app(\App\Services\ActivityScreen::class)->bundles($bundles, null, [], Carbon::now())[0];

        $this->assertSame('workspace', $row['subject']['kind']);
        $this->assertSame('Invited Org', $row['subject']['title']);
        $this->assertFalse($row['subject']['gone']);
        $this->assertStringContainsString('/workspace/people?workspace=' . $this->org, $row['subject']['href']);

        $this->assertSame([], $feed->for(122)['bundles'], 'a member reads none of the roster history');
        $this->assertSame(0, $feed->unseen(122, Carbon::now()->subDay()));
    }

    /** ⚠️ AND NOT TO THEMSELVES. The badge is news, and your own arrival is not. */
    public function test_the_joiner_is_not_counted_their_own_arrival(): void
    {
        $token = $this->mint(['role' => 'admin']);

        $this->actingAs($this->newcomer)->post("/join/{$token}")->assertRedirect('/');

        TenantContext::apply([$this->org], $this->org);

        $this->assertSame(0, app(TaskActivityFeed::class)->unseen(123, Carbon::now()->subDay()));
    }

    /**
     * ⚠️ THE PREDICATE THAT KEEPS ONE WORKSPACE'S ROSTER OUT OF ANOTHER'S
     * RECORD. `tenant_id` is the whole access check on a workspace row, and
     * the record page spans every workspace the reader is in — so "an admin
     * HERE" and "an admin THERE" are the two answers that must not be
     * confused. Read both ways round, because a predicate that is simply
     * absent passes a test that only looks one way.
     */
    public function test_a_join_stays_inside_the_workspace_it_happened_in(): void
    {
        $provisioner = new TenantProvisioner();
        $other = $provisioner->workspace('Other Org', ownerId: 122);
        DB::connection('pgsql_provisioning')->table('users')->where('id', 122)->update(['email_verified_at' => now()]);
        // The first workspace's admin is a plain MEMBER of the second.
        $provisioner->addMember($other, 121, 'member');

        TenantContext::apply([$other], $other);
        $token = app(Invitations::class)->create($other, 122, 'member');

        $this->actingAs($this->newcomer)->post("/join/{$token}")->assertRedirect('/');

        $feed = app(TaskActivityFeed::class);

        // The admin of the OTHER workspace reads it.
        TenantContext::apply([$other], $other);
        $this->assertCount(1, $feed->for(122)['bundles']);

        // Somebody who runs a different workspace, and is only a member of
        // this one, reads nothing — though the row is in a workspace their own
        // `app.tenant_ids` names, which is what makes this worth asserting.
        TenantContext::apply([$this->org, $other], $this->org);
        $this->assertSame([], $feed->for(121)['bundles']);
        $this->assertSame(0, $feed->unseen(121, Carbon::now()->subDay()));

        // ⚠️ AND THE ROW IS DRAWN WITHOUT A LINK TO AN ADMIN WHO IS ACTING
        // SOMEWHERE ELSE. `/workspace/people` is gated on the workspace the
        // request ARRIVED in, so the roster of `$other` answers 403 to its own
        // admin while their session is in `$this->org` — words, not a link.
        TenantContext::apply([$this->org, $other], $this->org);
        $row = app(\App\Services\ActivityScreen::class)
            ->bundles($feed->for(122)['bundles'], null, [], Carbon::now())[0];

        $this->assertSame('workspace', $row['subject']['kind']);
        $this->assertNull($row['subject']['href']);
        $this->assertFalse($row['subject']['gone'], 'the workspace is there — it is simply not linkable from here');
    }

    /**
     * ⚠️ TAKING A LINK IS NOT THE SAME ACT AS JOINING. An unbound link may be
     * opened by somebody already in the workspace: the membership row is left
     * alone, so there is no arrival to record and a second row would tell the
     * admins somebody joined twice.
     */
    public function test_somebody_already_in_the_workspace_records_no_join(): void
    {
        $token = $this->mint();

        $this->actingAs($this->member)->post("/join/{$token}")->assertRedirect('/');

        $this->assertSame(0, DB::connection('pgsql_reporting')->table('activity')
            ->where('event_type', 'member_joined')->count());
    }

    /**
     * ⚠️ AND A SUSPENDED MEMBERSHIP IS NOT A WORKSPACE ANYBODY CAN ACT IN.
     * `membershipsFor()` drops it on purpose, `TenantContext::apply()` THROWS
     * for an active workspace outside the list, and both of the things
     * acceptance does afterwards — recording the join, applying the plan —
     * have to answer that with a shrug rather than with a 500 on a link that
     * has already been marked spent.
     */
    public function test_a_suspended_member_taking_a_link_records_nothing_and_does_not_throw(): void
    {
        $token = $this->mint();

        DB::connection('pgsql_provisioning')->table('tenant_users')
            ->where('tenant_id', $this->org)->where('user_id', 122)
            ->update(['suspended_at' => Carbon::now()]);

        $this->assertSame($this->org, app(Invitations::class)->accept($token, $this->member));

        $this->assertSame(0, DB::connection('pgsql_reporting')->table('activity')
            ->where('event_type', 'member_joined')->count());
    }

    // ── Fix batch p14l/defect 2: `take()` under the settings-panel header ───

    /**
     * ⚠️ `take()` HAD NO `AnswersSettingsPanel` BRANCH AT ALL — success
     * redirected to `/`, failure to `/workspace/new`, both plain HTML a
     * `fetch()` from `App/Workspace/New` follows silently, so BOTH answered
     * `saved()` as `{kind: 'refused', error: null}` — success read as a
     * refusal. Under the panel header it now answers `settingsSaved()`'s
     * envelope, and `reload` on the success branch is the destination the
     * container follows: `/`, the same page the bare-POST redirect always
     * sent a joiner to, after their `active_tenant_id` moved to the workspace
     * just joined a few lines above `take()`'s own return.
     */
    public function test_taking_an_invitation_under_the_panel_header_answers_json_ok_and_reload(): void
    {
        $token = $this->mintFor('new@example.test');

        $id = (int) DB::connection('pgsql_reporting')->table('invitations')
            ->where('tenant_id', $this->org)->where('email', 'new@example.test')->value('id');

        $this->actingAs($this->newcomer)
            ->withSession(['join.token' => $token])
            ->withHeaders(['X-Tasks-Panel' => '1'])
            ->postJson('/invitations/' . $id . '/accept')
            ->assertOk()
            ->assertJsonPath('ok', true)
            ->assertJsonPath('reload', '/');

        $this->assertTrue((new TenantProvisioner())->isMember($this->org, 123));
    }

    /**
     * ⚠️ AND A REFUSAL UNDER THE PANEL HEADER IS `{ok: false}`, never a
     * redirect `saved()` cannot read either. Same case
     * {@see test_the_address_alone_cannot_take_an_invitation} pins for the
     * bare-POST caller — repeated here for the fetch caller, because telling
     * the two apart under the panel header is the whole point of this fix.
     */
    public function test_a_refused_accept_under_the_panel_header_answers_json_ok_false(): void
    {
        $this->mintFor('new@example.test', 'admin');

        $id = (int) DB::connection('pgsql_reporting')->table('invitations')
            ->where('tenant_id', $this->org)->where('email', 'new@example.test')->value('id');

        // No token in the session: they never held the link.
        $this->actingAs($this->newcomer)
            ->withHeaders(['X-Tasks-Panel' => '1'])
            ->postJson('/invitations/' . $id . '/accept')
            ->assertOk()
            ->assertJsonPath('ok', false);

        $this->assertFalse((new TenantProvisioner())->isMember($this->org, 123));
    }

    // ---------------------------------------------------------------- consent

    /** The People box's answer, as the panel fetch reads it. */
    private function addAnswer(string $person): \Illuminate\Testing\TestResponse
    {
        return $this->actingAs($this->admin)
            ->withSession(['active_tenant_id' => $this->org])
            ->withHeaders(['X-Tasks-Panel' => '1'])
            ->postJson("/workspace/{$this->org}/people/add", ['role' => 'member', 'person' => $person]);
    }

    /**
     * ⚠️ AN ADDRESS WITH AN ACCOUNT BEHIND IT IS INVITED, NEVER ADDED, and the
     * admin reads the same sentence either way — nothing in the answer says
     * whether the account exists.
     */
    public function test_typing_an_address_with_an_account_invites_and_reveals_nothing(): void
    {
        $withAccount = $this->addAnswer('new@example.test')->assertOk()->assertJsonPath('ok', true);
        $without = $this->addAnswer('nobody@example.test')->assertOk()->assertJsonPath('ok', true);

        $this->assertNull(
            DB::connection('pgsql_reporting')->table('tenant_users')
                ->where('tenant_id', $this->org)->where('user_id', 123)->value('role'),
            'no membership is written'
        );
        $this->assertSame(
            1,
            DB::connection('pgsql_reporting')->table('invitations')
                ->where('tenant_id', $this->org)->where('email', 'new@example.test')->whereNull('accepted_at')->count()
        );
        $this->assertStringNotContainsString('Newcomer', (string) $withAccount->getContent());
        $this->assertSame(
            str_replace('nobody@example.test', 'X', (string) $without->json('message')),
            str_replace('new@example.test', 'X', (string) $withAccount->json('message')),
            'the same sentence whether or not an account exists'
        );
    }

    public function test_a_username_is_refused_at_the_form(): void
    {
        DB::connection('pgsql_provisioning')->table('users')->where('id', 123)->update(['username' => 'newcomer']);

        $this->addAnswer('newcomer')->assertOk()->assertJsonPath('ok', false);

        $this->assertSame(0, DB::connection('pgsql_reporting')->table('invitations')->where('tenant_id', $this->org)->count());
        $this->assertNull(
            DB::connection('pgsql_reporting')->table('tenant_users')
                ->where('tenant_id', $this->org)->where('user_id', 123)->value('role')
        );
    }

    /** ⚠️ THE WRONG ACCOUNT NEVER SEES THE OFFER: no workspace name, no bound address. */
    public function test_the_wrong_account_gets_a_dead_end_naming_nothing(): void
    {
        $token = $this->mintFor('new@example.test');

        DB::connection('pgsql_provisioning')->table('users')->insert(
            ['id' => 124, 'name' => 'Stranger', 'email' => 'stranger@example.test', 'password' => 'x']
        );
        (new TenantProvisioner())->personalTenantFor(124, 'Stranger');

        $this->actingAs(User::findOrFail(124))->get('/join/' . $token)
            ->assertOk()
            ->assertInertia(function (AssertableInertia $page): void {
                $props = $page->toArray()['props'];
                $this->assertSame('otherAccount', $props['state']['kind']);
                $this->assertNull($props['tenantChip']);
                $state = json_encode($props['state']);
                $this->assertStringNotContainsString('Invited Org', $state);
                $this->assertStringNotContainsString('new@example.test', $state);
                $this->assertStringContainsString('stranger@example.test', $state);
            });

        // The right account still sees the offer.
        $this->actingAs($this->newcomer)->get('/join/' . $token)
            ->assertInertia(fn (AssertableInertia $page) => $page->where('state.kind', 'offer'));
    }

    public function test_an_unproven_address_is_listed_nothing(): void
    {
        $this->mintFor('new@example.test');

        $this->assertSame([], app(Invitations::class)->awaitingFor($this->newcomer));

        DB::connection('pgsql_provisioning')->table('users')->where('id', 123)->update(['email_verified_at' => now()]);

        $this->assertCount(1, app(Invitations::class)->awaitingFor(User::findOrFail(123)));
    }

    public function test_declining_deletes_the_invitation_for_the_proven_owner_only(): void
    {
        $this->mintFor('new@example.test');
        $id = (int) DB::connection('pgsql_reporting')->table('invitations')->where('email', 'new@example.test')->value('id');

        // Unproven: refused like a missing id, row stays.
        $this->actingAs($this->newcomer)->withHeaders(['X-Tasks-Panel' => '1'])
            ->postJson("/invitations/{$id}/decline")->assertOk()->assertJsonPath('ok', false);
        $this->assertTrue(DB::connection('pgsql_reporting')->table('invitations')->where('id', $id)->exists());

        DB::connection('pgsql_provisioning')->table('users')->where('id', 123)->update(['email_verified_at' => now()]);

        // Somebody else's id: the same refusal, row stays.
        $this->actingAs($this->member)->withHeaders(['X-Tasks-Panel' => '1'])
            ->postJson("/invitations/{$id}/decline")->assertOk()->assertJsonPath('ok', false);
        $this->assertTrue(DB::connection('pgsql_reporting')->table('invitations')->where('id', $id)->exists());

        $this->actingAs(User::findOrFail(123))->withHeaders(['X-Tasks-Panel' => '1'])
            ->postJson("/invitations/{$id}/decline")->assertOk()->assertJsonPath('ok', true);
        $this->assertFalse(DB::connection('pgsql_reporting')->table('invitations')->where('id', $id)->exists());
    }

    public function test_the_chrome_carries_invitations_only_when_there_are_some(): void
    {
        $this->mintFor('new@example.test');
        DB::connection('pgsql_provisioning')->table('users')->where('id', 123)->update(['email_verified_at' => now()]);
        $id = (int) DB::connection('pgsql_reporting')->table('invitations')->where('email', 'new@example.test')->value('id');

        $this->actingAs(User::findOrFail(123))->get('/workspace/new')
            ->assertInertia(fn (AssertableInertia $page) => $page
                ->where('chrome.invitations.items.0.id', $id)
                ->where('chrome.invitations.items.0.declineUrl', "/invitations/{$id}/decline")
                ->where('chrome.invitations.items.0.acceptUrl', "/invitations/{$id}/accept")
                ->has('chrome.invitations.labels.join'));

        $this->actingAs($this->member)->get('/workspace/new')
            ->assertInertia(fn (AssertableInertia $page) => $page->where('chrome.invitations', null));
    }
}
