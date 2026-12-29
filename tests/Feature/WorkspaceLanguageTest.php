<?php

namespace Tests\Feature;

use App\Models\User;
use App\Services\TenantProvisioner;
use App\Support\Locales;
use App\Support\Tenancy\Plans;
use App\Support\Tenancy\TenantContext;
use Illuminate\Support\Facades\DB;
use Tests\TestCase;

/**
 * Settings › Workspace: the language a workspace speaks to somebody who has
 * not chosen one of their own.
 *
 * ⚠️ IT IS A DEFAULT, NEVER AN OVERRIDE, and every test here is built around
 * that one sentence. `SetUserLocale` asks the signed-in person's own
 * `language_preference` FIRST and only falls through to
 * {@see Locales::forWorkspace()} when that column is empty — so the test that
 * matters most in this file is not "does the workspace's choice get read", it
 * is "does it get read only for somebody who never chose".
 *
 * ⚠️ THE WRITE FOLLOWS THE SAME `actIn()` RULE AS EVERY OTHER WRITE IN THE
 * WORKSPACE SECTION. `settings` takes its `tenant_id` from the column
 * DEFAULT, which follows the ACTIVE workspace — so a save that forgot to move
 * there first would write the chosen workspace's language onto the session's,
 * silently, because the INSERT policy does not object to a row the writer may
 * hold. {@see WorkspaceSettingsTest::test_an_admin_of_two_renames_the_one_the_session_is_not_in()}
 * is the same shape for the name; this file's version of it is below.
 *
 * ⚠️ AND THE OTHER HALF OF THE SENTENCE IS DOWN AT THE BOTTOM OF THIS FILE.
 * Nobody chooses the FIRST value a workspace's language row holds — a
 * workspace is born already speaking whatever its maker was reading in, never
 * "nothing chosen" — because {@see TenantProvisioner::workspace()} and
 * {@see TenantProvisioner::personalTenantFor()} both call `seedLanguage()`
 * before handing the new id back. That is a different write than the one this
 * docblock is about (nobody posted a form; there is no admin gate to check),
 * so it earns its own section rather than being folded into the tests above.
 */
class WorkspaceLanguageTest extends TestCase
{
    use \Tests\Concerns\BuildsTaskSchema;

    public function test_an_admin_saves_the_workspace_language_and_locales_reads_it_back(): void
    {
        $this->actingAs($this->tenantAdmin('boss'))
            ->post('/workspace/language', ['tenant_id' => self::TENANT, 'locale' => 'it'])
            ->assertRedirect();

        // ⚠️ THE CONTEXT IS RE-APPLIED BEFORE THE READ, the pattern
        // {@see WorkspaceSettingsTest::row()} uses for the same reason: the
        // request that just ran may have left the connection sitting in
        // whichever tenant the middleware last resolved, and a read here is
        // about proving what the WRITE did, not about the state the HTTP layer
        // happens to leave behind.
        TenantContext::apply([self::TENANT], self::TENANT);

        $this->assertSame(
            'it',
            DB::table('settings')
                ->where('tenant_id', self::TENANT)
                ->where('setting_key', Locales::SETTING)
                ->value('setting_value')
        );

        $this->assertSame('it', Locales::forWorkspace(self::TENANT));
    }

    /**
     * ⚠️ TWO GATES, AND THIS PINS THE ONE THE MIDDLEWARE CANNOT SEE. The route
     * carries `tenant.admin`, which answers about the ACTIVE workspace; the
     * case only `assertAdminOf()` catches is somebody who runs the workspace
     * they arrived through and aims this form at a SECOND one where they are
     * merely a member — the same case
     * {@see WorkspaceSettingsTest::test_a_member_of_the_chosen_workspace_is_offered_no_controls()}
     * exists for the rest of the General page.
     */
    public function test_a_member_of_the_named_workspace_who_is_not_its_admin_is_refused(): void
    {
        DB::connection('pgsql_provisioning')->table('users')->insert([
            ['id' => 601, 'name' => 'Runs Elsewhere', 'email' => 'runselsewhere@example.test', 'password' => 'x'],
        ]);
        $provisioner = new TenantProvisioner();
        $elsewhere = $provisioner->workspace('Elsewhere', ownerId: 601);

        $boss = $this->tenantAdmin('boss');
        $provisioner->addMember($elsewhere, (int) $boss->id);

        // ⚠️ CAPTURED, NOT ASSUMED NULL. `workspace()` now seeds `$elsewhere`
        // with whatever `app()->getLocale()` was at the moment it was made —
        // see TenantProvisioner::seedLanguage() — so this workspace is never
        // "nothing chosen" by the time this test can touch it. What the refused
        // POST has to leave untouched is that seeded value, not an absence.
        TenantContext::apply([self::TENANT, $elsewhere], self::TENANT);
        $seeded = Locales::forWorkspace($elsewhere);

        $this->actingAs($boss)
            ->post('/workspace/language', ['tenant_id' => $elsewhere, 'locale' => 'it'])
            ->assertForbidden();

        TenantContext::apply([self::TENANT, $elsewhere], self::TENANT);

        $this->assertSame(
            $seeded,
            Locales::forWorkspace($elsewhere),
            'A member who does not run the workspace changed its language anyway.'
        );
    }

    /**
     * ⚠️ THE PICKER'S SET IS THE VALIDATOR'S SET, the rule
     * {@see WorkspaceLocaleRequest} states at length: the value is
     * concatenated onto `lang/` and a Vite entry name for every member of the
     * workspace, so a language this application does not carry is refused here
     * rather than degraded quietly downstream.
     */
    public function test_a_locale_this_application_does_not_ship_is_rejected(): void
    {
        $this->actingAs($this->tenantAdmin('boss'))
            ->post('/workspace/language', ['tenant_id' => self::TENANT, 'locale' => 'hr'])
            ->assertSessionHasErrors('locale');

        TenantContext::apply([self::TENANT], self::TENANT);

        $this->assertNull(Locales::forWorkspace(self::TENANT));
    }

    /**
     * ⚠️ THE PICKER LOST ITS BLANK OPTION, AND THE VALIDATOR FOLLOWED IT. This
     * replaces `test_the_empty_choice_clears_the_workspace_language`, which
     * pinned the opposite of what the feature does today: an empty string used
     * to be STORED as "nothing chosen", read back as null through
     * {@see Locales::forWorkspace()}. `WorkspaceLocaleRequest::rules()` moved
     * `locale` from `nullable` to `required`, because there is no state any
     * screen offers a way back to — a workspace is created already speaking its
     * maker's language (see the bottom of this file), so "use the
     * installation's" was never a real answer, only a blank nobody could
     * reselect once they had chosen something else.
     *
     * ⚠️ AND THE PREVIOUSLY STORED LANGUAGE HAS TO SURVIVE THE REFUSAL. The old
     * version of this test existed to prove a DELETE-shaped bug was not
     * happening; the shape of the bug worth guarding against now is a handler
     * that validates too late and writes the blank anyway, clobbering a real
     * choice with one that was never supposed to reach the database at all.
     */
    public function test_an_empty_locale_is_rejected_and_the_stored_language_is_unchanged(): void
    {
        $boss = $this->tenantAdmin('boss');

        $this->actingAs($boss)
            ->post('/workspace/language', ['tenant_id' => self::TENANT, 'locale' => 'it'])
            ->assertRedirect();

        $this->actingAs($boss)
            ->post('/workspace/language', ['tenant_id' => self::TENANT, 'locale' => ''])
            ->assertSessionHasErrors('locale');

        TenantContext::apply([self::TENANT], self::TENANT);

        $this->assertSame(
            'it',
            Locales::forWorkspace(self::TENANT),
            'A refused empty choice cleared the previously stored language.'
        );
    }

    public function test_a_persons_own_language_outranks_the_workspaces_and_the_workspaces_fills_in_for_nobody_elses(): void
    {
        $this->actingAs($this->tenantAdmin('boss'))
            ->post('/workspace/language', ['tenant_id' => self::TENANT, 'locale' => 'it'])
            ->assertRedirect();

        // ⚠️ `forceFill()->save()`, NOT A BARE `DB::table()` UPDATE. `actingAs()`
        // hands the guard THIS in-memory model, and `SessionGuard::user()`
        // answers from it directly rather than re-querying — so a raw UPDATE
        // beside a stale model would leave `Auth::user()->language_preference`
        // reading the value the object had when it was fetched, not the row
        // now in the database, and `SetUserLocale` would see null and fall
        // through to the workspace regardless of what got written.
        $chose = $this->admin('chose');
        $chose->forceFill(['language_preference' => 'es'])->save();

        $choseNothing = $this->admin('chose-nothing');

        $this->actingAs($chose)->get('/account/profile')->assertOk();
        $this->assertSame(
            'es',
            app()->getLocale(),
            "Somebody who chose a language is reading the workspace's instead."
        );

        $this->actingAs($choseNothing)->get('/account/profile')->assertOk();
        $this->assertSame(
            'it',
            app()->getLocale(),
            'Somebody who chose nothing is not falling through to the workspace default.'
        );
    }

    /**
     * ⚠️ THE SEAM THIS WHOLE SCREEN RESTS ON, the same one
     * {@see WorkspaceSettingsTest::test_an_admin_of_two_renames_the_one_the_session_is_not_in()}
     * pins for the name. `settings.tenant_id` comes from the column DEFAULT,
     * which follows the ACTIVE tenant — so without `TenantContext::actIn()`
     * before the write, saving "Beta"'s language while the session sits in
     * "Alpha" would either write onto Alpha (wrong workspace, no error) or fail
     * the INSERT policy outright, depending on which row Alpha happens to be
     * for this admin. Both are wrong; the correct behaviour is that Beta's row
     * changes and Alpha's does not.
     */
    public function test_saving_while_the_session_sits_elsewhere_writes_onto_the_named_workspace(): void
    {
        DB::connection('pgsql_provisioning')->table('users')->insert([
            ['id' => 602, 'name' => 'In Two', 'email' => 'intwolang@example.test', 'password' => 'x'],
        ]);
        $provisioner = new TenantProvisioner();
        $alpha = $provisioner->workspace('Alpha Org', ownerId: 602);
        $beta = $provisioner->workspace('Beta Org', ownerId: 602);

        // ⚠️ CAPTURED, NOT ASSUMED NULL — the same reason as the member-refusal
        // test above. Both Alpha and Beta were seeded with the maker's language
        // the instant `workspace()` made them, so Alpha already carries a
        // value before this test ever posts to Beta. What has to hold is that
        // Alpha's value is the SAME one afterwards, not that Alpha has none.
        TenantContext::apply([$alpha, $beta], $alpha);
        $alphaBefore = Locales::forWorkspace($alpha);

        $this->actingAs(User::findOrFail(602))
            ->withSession(['active_tenant_id' => $alpha])
            ->post('/workspace/language', ['tenant_id' => $beta, 'locale' => 'it'])
            ->assertRedirect();

        TenantContext::apply([$alpha, $beta], $alpha);

        $this->assertSame('it', Locales::forWorkspace($beta));
        $this->assertSame(
            $alphaBefore,
            Locales::forWorkspace($alpha),
            "The session's own workspace changed language it was not asked to."
        );
    }

    // ── A workspace is born speaking its maker's language ──────────────────
    //
    // `TenantProvisioner::seedLanguage()` is the private method both
    // `workspace()` and `personalTenantFor()` call before handing their new
    // tenant id back. Nothing above this line posts a form to reach it — it
    // runs on every workspace's very first moment, admin gate or not — so it
    // gets tests of its own rather than being folded into the ones above.

    /**
     * ⚠️ THE MAKER'S OWN COLUMN, AND THIS TEST USED TO PASS WITHOUT TOUCHING IT.
     * It set `app()->setLocale('it')` and asserted the new workspace spoke
     * Italian — which held for the wrong reason twice over. `seedLanguage()`
     * originally read `app()->getLocale()`; when it was changed to read the
     * maker's `language_preference` with a config fallback, the assertion still
     * passed, because `Application::setLocale()` WRITES `config('app.locale')`.
     * The test could not tell the three implementations apart.
     *
     * So it says the thing that distinguishes them: the maker has a column, and
     * it is not the language this process happens to be running in.
     */
    public function test_a_new_workspace_speaks_the_language_its_maker_chose(): void
    {
        $owner = $this->tenantAdmin('boss');
        $owner->forceFill(['language_preference' => 'it'])->save();

        // ⚠️ THE PROCESS IS DELIBERATELY IN A DIFFERENT LANGUAGE. If the seed
        // ever goes back to reading ambient state, this is the line that makes
        // it answer 'es' and fail.
        app()->setLocale('es');

        $id = (new TenantProvisioner())->workspace('Nuova Azienda', ownerId: (int) $owner->id);

        TenantContext::apply([self::TENANT, $id], self::TENANT);

        $this->assertSame('it', Locales::forWorkspace($id));
    }

    /**
     * ⚠️ AND A MAKER WHO HAS CHOSEN NOTHING GETS `app.fallback_locale`, NEVER
     * `app.locale`. This is the commonest path there is — at registration the
     * account is seconds old and the column is empty — so the fallback IS the
     * behaviour rather than a corner of it, and it has to be as stable as the
     * column is.
     *
     * ⚠️ THE TWO CONFIG KEYS ARE NOT INTERCHANGEABLE, which is the whole point
     * of this test. `Illuminate\Foundation\Application::setLocale()` does
     * `$this['config']->set('app.locale', $locale)` — so `config('app.locale')`
     * is not the installation's setting but the last language anything in this
     * process asked for, and the mailers and the digest each set it around
     * their own render. A worker that sent an Italian digest and then handled
     * an English signup would have seeded the new workspace Italian.
     */
    public function test_a_maker_who_has_chosen_nothing_gets_the_installations_own(): void
    {
        $owner = $this->tenantAdmin('nobody');
        $this->assertNull($owner->language_preference, 'the fixture must not have chosen one');

        config(['app.fallback_locale' => 'en']);

        // The ambient locale is moved to a DIFFERENT shipped language. Reading
        // `app.locale` here — as the first fix mistakenly did — answers 'it'.
        app()->setLocale('it');

        $id = (new TenantProvisioner())->workspace('Nobody Ltd', ownerId: (int) $owner->id);

        TenantContext::apply([self::TENANT, $id], self::TENANT);

        $this->assertSame('en', Locales::forWorkspace($id));
    }

    /**
     * ⚠️ THE TEST THAT MATTERS MOST IN THIS FILE. `seedLanguage()` has to widen
     * `app.tenant_ids` to write into a workspace that does not exist yet at the
     * start of the call — AGENTS.md's own words are "the entire blast radius"
     * of the isolation model — and then put it back. A `finally` that restored
     * the wrong thing, or that ran before the write instead of after it, would
     * leave the NEW workspace sitting in a reader's membership list for the
     * rest of a request that has nothing to do with it: readable by every
     * later query on that connection, which is already the whole danger
     * AGENTS.md names, whether or not anything goes on to write through it.
     *
     * ⚠️ BOTH HALVES, ASSERTED SEPARATELY. `TenantContext::current()` bundles
     * the id list and the active tenant into one array, so a bare equality
     * against `$before` already proves both at once — checked again as two
     * distinct assertions (the new id is not in the list; the active tenant did
     * not move) so that a future edit which loosened the main equality to
     * something partial would still have to break two named assertions, not
     * one, before this test would let a leak through.
     */
    public function test_seeding_the_new_workspaces_language_restores_the_makers_context_exactly(): void
    {
        $boss = $this->tenantAdmin('boss');

        TenantContext::apply([self::TENANT], self::TENANT);
        $before = TenantContext::current();

        app()->setLocale('it');
        $id = (new TenantProvisioner())->workspace('Widened Then Restored Ltd', ownerId: (int) $boss->id);

        $after = TenantContext::current();

        $this->assertSame(
            $before,
            $after,
            'app.tenant_ids or app.tenant_id was left different from what seedLanguage() found before it ran.'
        );
        $this->assertNotContains(
            $id,
            $after['ids'],
            'the new workspace was left in app.tenant_ids after the write that needed it there had already finished.'
        );
        $this->assertSame(
            $before['active'],
            $after['active'],
            'the active tenant moved to the workspace being created.'
        );
    }

    /**
     * ⚠️ THE REDIRECT IS DECIDED BY THE ACTIVE TENANT, READ AFTER
     * `seedLanguage()` HAS ALREADY RUN AND RESTORED IT.
     * {@see WorkspaceController::create()} asks `TenantRole::isAdmin()`
     * about the active workspace — exactly the value
     * {@see test_seeding_the_new_workspaces_language_restores_the_makers_context_exactly()}
     * pins as unmoved — so this is the outside view of the same fact: whatever
     * `seedLanguage()` does internally to `app.tenant_ids` along the way, an
     * admin of their active workspace still lands on the company they just
     * started, exactly as {@see WorkspaceRosterTest::test_an_workspace_is_created_with_its_maker_as_admin()}
     * found before this feature existed.
     */
    public function test_the_create_redirect_is_unchanged_by_seeding_the_new_workspaces_language(): void
    {
        $boss = $this->tenantAdmin('boss');

        app()->setLocale('it');

        $response = $this->actingAs($boss)
            ->post('/workspace/new', ['name' => 'Redirect Ancora Uguale Ltd', 'plan' => Plans::PLUS]);

        $made = (int) DB::connection('pgsql_provisioning')->table('tenants')
            ->where('name', 'Redirect Ancora Uguale Ltd')->value('id');

        $this->assertNotSame(0, $made, 'the workspace was not created at all.');

        $response->assertRedirect('/workspace?workspace=' . $made);
    }

    /**
     * ⚠️ THE OTHER CALLER OF `seedLanguage()`, AND THE ONE EVERY NEW PERSON
     * ACTUALLY GOES THROUGH. `personalTenantFor()` is reached from registration,
     * from social sign-in's first arrival, from `piju:create-account` and from
     * the Sentient OS import — this pins the door with no admin behind it yet
     * to gate anything: a brand-new account, not signed in a moment ago.
     *
     * ⚠️ AND IT IS THE TEST FOR THE DEFERRED WRITE, which is the part that was
     * broken and silent. `RegisterController::store()` wraps
     * `$tenants->personalTenantFor(...)` in
     * `DB::connection('pgsql_provisioning')->transaction(...)`, so
     * `TenantProvisioner::create()`'s own inner transaction releases a SAVEPOINT
     * rather than committing. `seedLanguage()` writes through the DEFAULT
     * `pgsql` connection — a separate Postgres session — which genuinely cannot
     * see a `tenants` row nobody has committed: the insert failed
     * `settings_tenant_id_foreign` with 23503 and `Settings::set()`'s
     * `catch (Throwable)` swallowed it, so registration returned its normal
     * redirect while every account made that way got no workspace language at
     * all. `seedLanguage()` defers to `afterCommit()` now; a row here is the
     * proof, and its absence is that bug coming back.
     *
     * ⚠️ THE EXPECTED VALUE IS `app.fallback_locale`, NOT THE AMBIENT ONE. A
     * registrant has no `language_preference` — the account is seconds old —
     * so this is the fallback path, and it must not follow whatever language
     * this process was last set to. `app()->setLocale()` below is there to
     * prove it does not.
     */
    public function test_a_personal_workspace_made_at_registration_gets_the_installations_language(): void
    {
        config(['app.fallback_locale' => 'en']);

        // ⚠️ MOVED ON PURPOSE, AND TO A LANGUAGE THAT SHIPS. If the seed ever
        // reads ambient state again — `app()->getLocale()`, or `config('app.locale')`,
        // which `Application::setLocale()` also writes — this line makes the
        // assertion below answer 'it' and the test goes red.
        app()->setLocale('it');

        $this->post('/register', [
            'full_name' => 'Nuova Persona',
            'email' => 'nuova-persona@piju.test',
            'password' => 'a-long-enough-password',
            'password_confirmation' => 'a-long-enough-password',
        ])->assertRedirect();

        $person = User::where('email', 'nuova-persona@piju.test')->firstOrFail();

        $tenantId = (int) DB::connection('pgsql_provisioning')->table('tenants')
            ->where('personal_for_user_id', $person->id)
            ->value('id');

        $this->assertNotSame(0, $tenantId, 'registration did not create a personal workspace at all.');

        TenantContext::apply([$tenantId], $tenantId);

        // Non-null is the deferral working at all; 'en' is it reading the
        // stable config key rather than the mutable one.
        $this->assertNotNull(
            Locales::forWorkspace($tenantId),
            'the deferred settings write never landed: the afterCommit hook is not firing.'
        );
        $this->assertSame('en', Locales::forWorkspace($tenantId));
    }

    // ── From outside the workspace ───────────────────────────────────────

    /**
     * ⚠️ THE WRITER IS IN NEITHER THE WORKSPACE NOR ANY QUARREL WITH IT, WHICH
     * IS THE WHOLE CASE. `settings` is RLS-protected and
     * {@see Locales::forWorkspace()} reads it on the REQUEST connection, under
     * the ACTING person's `app.tenant_ids` — so a superadmin naming somebody
     * else's workspace gets zero rows, and zero rows is spelled exactly like
     * "this workspace has chosen nothing". {@see Locales::forPerson()} then
     * falls through to `config('app.locale')` and the letter goes out in the
     * installation's language with no error anywhere to say so.
     *
     * ⚠️ THE FIRST TWO ASSERTIONS PIN THE BLINDNESS DELIBERATELY, not as a
     * defect. Moving `forWorkspace()` itself to `pgsql_reporting` would widen
     * eight call sites that are all correct — `SetUserLocale` on every request,
     * the unauthenticated `/p/{token}` render, the invitation mail, the
     * workspace General tab — to a `BYPASSRLS` role, to fix none of them. The
     * crossing is named at the call site instead, and these lines are what goes
     * red if somebody later decides otherwise without reading this file.
     *
     * ⚠️ AND THE LAST TWO ARE THE OTHER HALF OF THE CONTRACT. A workspace
     * language is a DEFAULT, never an override — somebody who chose Spanish
     * keeps Spanish and costs no crossing at all — and `Locales` is the guard
     * on the way out either way: the value is concatenated onto `lang/` by the
     * translation FileLoader, so a separator in it is a traversal rather than a
     * language and degrades to the workspace's answer.
     */
    public function test_a_writer_outside_the_workspace_reads_its_language_only_over_reporting(): void
    {
        DB::connection('pgsql_provisioning')->table('users')->insert([
            ['id' => 701, 'name' => 'Owns Altrove', 'email' => 'owns-altrove@example.test', 'password' => 'x'],
        ]);
        $elsewhere = (new TenantProvisioner())->workspace('Altrove', ownerId: 701);

        // Written from inside, the only place the product ever writes it from.
        TenantContext::apply([$elsewhere], $elsewhere);
        $this->assertTrue(\App\Support\Settings::set(Locales::SETTING, 'it'));

        // ⚠️ AND NOW THE ACTOR IS SOMEBODY ELSE ENTIRELY. A superadmin has
        // their own memberships like anybody else; what they do not have is
        // this one.
        TenantContext::apply([self::TENANT], self::TENANT);

        $this->assertSame(
            'en',
            (string) config('app.locale'),
            'The installation default has to differ from the workspace language, or this proves nothing.'
        );

        $this->assertNull(
            Locales::forWorkspace($elsewhere),
            'RLS did not hide the other workspace\'s language row, so this test is asserting nothing.'
        );
        $this->assertSame(
            'en',
            Locales::forPerson(null, $elsewhere),
            'The shared path is expected to be blind here; that is what the reporting spelling exists for.'
        );

        $this->assertSame('it', Locales::forPersonOverReporting(null, $elsewhere));
        $this->assertSame('es', Locales::forPersonOverReporting('es', $elsewhere));
        $this->assertSame('it', Locales::forPersonOverReporting('../en', $elsewhere));

        $this->assertSame(
            [11 => 'it', 12 => 'es'],
            Locales::forPeopleOverReporting($elsewhere, [11 => null, 12 => 'es']),
            'The batch and the single answer have to agree, keys and all.'
        );

        // ⚠️ AND NOTHING AFTER THE LOOKUP RUNS ON A ROLE THAT CANNOT WRITE.
        // `Reporting::asWorkspace()` restores in a `finally`; a notify() that
        // followed a leaked swap would fail on the queue insert instead.
        $this->assertSame('pgsql', DB::getDefaultConnection());
    }

    /**
     * ⚠️ THE BATCH NEVER CROSSES FOR A LIST THAT DOES NOT NEED IT, which is
     * what keeps this off the cost of the common case. Everybody here has
     * chosen, so the answer is theirs and the reporting role is never opened —
     * asserted by asking about a workspace that does not exist at all, which
     * would be a lookup returning null and a fall to `config('app.locale')` if
     * the crossing happened anyway.
     */
    public function test_a_list_in_which_everybody_chose_never_asks_the_workspace(): void
    {
        $this->assertSame(
            [11 => 'it', 12 => 'es'],
            Locales::forPeopleOverReporting(987654, [11 => 'it', 12 => 'es'])
        );

        $this->assertSame([], Locales::forPeopleOverReporting(987654, []));
    }
}
