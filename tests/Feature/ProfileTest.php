<?php

namespace Tests\Feature;

use App\Models\Identity;
use App\Models\User;
use App\Services\RegionPreference;
use App\Services\SuggestionsPreference;
use App\Services\TimezonePreference;
use App\Support\Formatter;
use Illuminate\Support\Facades\App;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Route;
use Illuminate\Testing\TestResponse;
use Inertia\Testing\AssertableInertia;
use Tests\TestCase;

/**
 * A person's own account.
 *
 * ⚠️ TWO ACTS HERE CAN LOCK SOMEBODY OUT OR SIGN THEM OUT EVERYWHERE, and both
 * are the point of this file. The rest of the screen is a form.
 *
 * @package Tests\Feature
 */
class ProfileTest extends TestCase
{
    private const PASSWORD = 'a-long-enough-password';

    /**
     * @param string|null $password Null means they arrived over SSO.
     * @return User
     */
    private function person(?string $password = self::PASSWORD, string $email = 'me@piju.test'): User
    {
        $id = (int) DB::connection('pgsql_provisioning')->table('users')->insertGetId([
            'name' => 'Me', 'full_name' => 'Me', 'email' => $email,
            'password_hash' => $password === null ? null : Hash::make($password),
            'is_active' => true, 'created_at' => now(), 'updated_at' => now(),
        ]);

        DB::connection('pgsql_provisioning')->table('tenant_users')->insert([
            'tenant_id' => self::TENANT, 'user_id' => $id, 'role' => 'admin',
            'created_at' => now(), 'updated_at' => now(),
        ]);

        return User::findOrFail($id);
    }

    // ------------------------------------------------------------------ page

    public function test_profile_redirects_to_the_settings_tab(): void
    {
        // ⚠️ THE SSO CALLBACK SENDS PEOPLE HERE after attaching an identity. A
        // /profile that 404s would make a successful link look like a failure.
        $this->actingAs($this->person())->get('/profile')->assertRedirect('/account/profile');
    }

    /**
     * ⚠️ THE PAGE IS REACT NOW, SO `assertSee` PROVES NOTHING HERE — the rule
     * `AccountDeletionTest::peopleById()` already states of `/system/users`.
     * An Inertia response is a root `<div>` and a `<script data-page>` of
     * escaped JSON; reading the prop is the only assertion that means what
     * the old one meant.
     */
    public function test_it_shows_this_person_and_nobody_else(): void
    {
        $me = $this->person();
        $this->person(self::PASSWORD, 'other@piju.test');

        $response = $this->actingAs($me)->get('/account/profile')->assertOk();

        $response->assertInertia(
            fn (AssertableInertia $page) => $page
                ->component('Account/Profile')
                ->where('person.email', 'me@piju.test')
                ->where('person.fullName', 'Me')
                ->where('exportUrl', url('/export/personal'))
                ->where('title', __('profile.title'))
                ->where('url', '/account/profile')
                ->has('zones')
                ->has('locales')
                ->has('labels')
                // ⚠️ `ZonePicker`'s truncation row, finished here rather than
                // shipped as a literal — see the controller's own ⚠️ on the key.
                ->where('labels.timezoneNarrow', __('app.timezone_narrow'))
                // The standing preference, default off — {@see TimezonePreference}.
                ->where('person.timezoneAuto', false)
                ->where('labels.timezoneAuto', __('profile.timezone_auto'))
                ->where('labels.timezoneAutoHint', __('profile.timezone_auto_hint'))
        );

        $response->assertDontSee('other@piju.test');
    }

    /**
     * The stored `timezone_auto` preference, read back onto the profile
     * payload — per person, not a fact any control on the page invents.
     */
    public function test_it_shows_the_timezone_auto_preference_once_set(): void
    {
        $me = $this->person();
        app(TimezonePreference::class)->remember((int) $me->id, true);

        $this->actingAs($me)->get('/account/profile')->assertOk()->assertInertia(
            fn (AssertableInertia $page) => $page->where('person.timezoneAuto', true)
        );
    }

    /**
     * The dialog's own branch — dev-docs/2026-09-05-react-settings-dialog.md
     * §3.3. Same action, same gate, a different shape.
     */
    public function test_the_dialog_is_answered_in_json(): void
    {
        $this->actingAs($this->person())
            ->withHeaders(['X-Tasks-Panel' => '1'])
            ->getJson('/account/profile')
            ->assertOk()
            ->assertJsonPath('person.email', 'me@piju.test')
            ->assertJsonPath('urls.save', url('/account/profile'))
            ->assertJsonPath('urls.avatar', url('/account/profile/avatar'))
            ->assertJsonPath('urls.avatarRemove', url('/account/profile/avatar/remove'))
            ->assertJsonPath('urls.delete', url('/account/delete'))
            ->assertJsonPath('exportUrl', url('/export/personal'))
            ->assertJsonPath('labels.timezoneNarrow', __('app.timezone_narrow'));
    }

    /**
     * ⚠️ WHAT THE TRAIT HAS ALWAYS PROMISED AND NOTHING EVER CHECKED: a tab
     * cannot show one thing in the dialog and another on the page, because
     * both branches are handed ONE array. Every key is compared, `title`,
     * `url`, `bodyClass` and `flash` included — this tab excludes nothing
     * from the JSON.
     */
    public function test_the_page_and_the_dialog_carry_the_same_payload(): void
    {
        $me = $this->person();

        $page = [];

        $this->actingAs($me)->get('/account/profile')->assertOk()->assertInertia(
            function (AssertableInertia $inertia) use (&$page): void {
                $page = (array) $inertia->toArray()['props'];
            }
        );

        $json = $this->actingAs($me)
            ->withHeaders(['X-Tasks-Panel' => '1'])
            ->getJson('/account/profile')
            ->assertOk()
            ->json();

        // ⚠️ WHAT `HandleInertiaRequests::share()` ADDS IS NOT THIS TAB'S.
        // `reader`, `locale`, `chrome`, `settings` and `live` reach every
        // Inertia visit in the product, and `errors` is Inertia's own bag; the
        // JSON branch is not an Inertia response and carries none of them. The
        // list is spelled out rather than computed so a new shared prop fails
        // here loudly instead of being subtracted in silence — and it worked:
        // `live` (page 6, the socket that feeds the task drawer's quiet
        // re-pull) was added as the sixth and this test is what said so. It is
        // listed here because it IS shared, not because this tab wants it;
        // `inertia.blade.php` gates the socket BOOT on `appShell`, so an
        // account screen carries the prop and subscribes to nothing.
        foreach (['reader', 'locale', 'chrome', 'settings', 'live', 'mineFlags', 'errors'] as $shared) {
            unset($page[$shared]);
        }

        ksort($page);
        ksort($json);

        $this->assertSame($page, $json);
    }

    /**
     * ⚠️ THE WHOLE-PAYLOAD SECRET CHECK — plan §6. `assertJsonMissing` on a
     * key is a different, weaker assertion: what this refuses is the VALUE
     * appearing anywhere in either body, which is exactly what handing an
     * Eloquent model to `Inertia::render()` or `response()->json()` does.
     */
    public function test_no_secret_of_this_persons_reaches_either_body(): void
    {
        $me = $this->person();

        DB::connection('pgsql_provisioning')->table('users')
            ->where('id', $me->id)
            ->update(['remember_token' => 'a-remember-token-nobody-should-see']);

        $hash = (string) $me->refresh()->password_hash;

        $this->assertNotSame('', $hash, 'the fixture has no password to leak, so this would prove nothing');

        // ⚠️ AND THE JSON-ESCAPED FORM TOO. A bcrypt hash contains `/`, which
        // `json_encode` writes as `\/` — so a hash that DID ship would slip
        // past a search for its literal text on both bodies, the Inertia
        // page's `<script data-page>` included.
        $escaped = trim((string) json_encode($hash), '"');

        foreach ([
            $this->actingAs($me)->get('/account/profile')->assertOk(),
            $this->actingAs($me)->withHeaders(['X-Tasks-Panel' => '1'])->getJson('/account/profile')->assertOk(),
        ] as $response) {
            $response->assertDontSee('a-remember-token-nobody-should-see', false);
            $response->assertDontSee($hash, false);
            $response->assertDontSee($escaped, false);
            $response->assertDontSee('remember_token', false);
            $response->assertDontSee('password_hash', false);
        }
    }

    public function test_a_guest_gets_no_profile(): void
    {
        $this->get('/account/profile')->assertRedirect();
        $this->assertGuest();
    }

    // ------------------------------------------------------------------ save

    public function test_it_saves_the_name_language_and_timezone(): void
    {
        $me = $this->person();

        $this->actingAs($me)->post('/account/profile', [
            'full_name' => 'Alessandro Ricciuti',
            'email' => 'me@piju.test',
            'language_preference' => 'it',
            'timezone' => 'Europe/Rome',
        ])->assertRedirect('/account/profile');

        $me->refresh();
        $this->assertSame('Alessandro Ricciuti', $me->full_name);
        $this->assertSame('it', $me->language_preference);
        $this->assertSame('Europe/Rome', $me->timezone);
    }

    /**
     * ⚠️ NOT A COLUMN ON `users` — see {@see TimezonePreference}'s own
     * docblock for why this is a `preferences` row instead, saved from the
     * same request as every other field on this form.
     *
     * ⚠️ AND A SENT VALUE IS THE ONLY THING THAT MOVES IT. `0` — which is what
     * `useSettingsForm` posts for an unticked switch, never nothing — turns it
     * off; see {@see test_a_save_that_says_nothing_about_the_switch_leaves_it_alone()}
     * for the half of this rule that changed.
     */
    public function test_it_saves_the_timezone_auto_preference(): void
    {
        $me = $this->person();

        $this->actingAs($me)->post('/account/profile', [
            'full_name' => 'Me', 'email' => 'me@piju.test', 'timezone_auto' => true,
        ])->assertRedirect('/account/profile');

        $this->assertTrue(app(TimezonePreference::class)->isAuto((int) $me->id));

        $this->actingAs($me)->post('/account/profile', [
            'full_name' => 'Me', 'email' => 'me@piju.test', 'timezone_auto' => '0',
        ])->assertRedirect('/account/profile');

        $this->assertFalse(app(TimezonePreference::class)->isAuto((int) $me->id));
    }

    public function test_it_saves_the_quick_add_suggestions_preference_and_an_absent_one_leaves_it_alone(): void
    {
        $me = $this->person();
        $id = (int) $me->id;

        $this->assertTrue(app(SuggestionsPreference::class)->isOn($id));

        $this->actingAs($me)->post('/account/profile', [
            'full_name' => 'Me', 'email' => 'me@piju.test', 'quick_add_suggestions' => '0',
        ])->assertRedirect('/account/profile');
        $this->assertFalse(app(SuggestionsPreference::class)->isOn($id));

        $this->actingAs($me)->post('/account/profile', ['full_name' => 'Me', 'email' => 'me@piju.test'])
            ->assertRedirect('/account/profile');
        $this->assertFalse(app(SuggestionsPreference::class)->isOn($id));

        $this->actingAs($me)->post('/account/profile', [
            'full_name' => 'Me', 'email' => 'me@piju.test', 'quick_add_suggestions' => '1',
        ])->assertRedirect('/account/profile');
        $this->assertTrue(app(SuggestionsPreference::class)->isOn($id));

        // A null is refused rather than read as off (the API would read it as on).
        $this->actingAs($me)->post('/account/profile', [
            'full_name' => 'Me', 'email' => 'me@piju.test', 'quick_add_suggestions' => null,
        ])->assertSessionHasErrors('quick_add_suggestions');
        $this->assertTrue(app(SuggestionsPreference::class)->isOn($id));
    }

    /**
     * ⚠️ AN ABSENT SWITCH IS NOT AN ANSWER, AND THIS TEST USED TO ASSERT THE
     * OPPOSITE. It posted a body with no `timezone_auto` in it and pinned the
     * preference reading false afterwards — the HTML rule, where an unticked
     * checkbox sends nothing at all, and correct for the Blade form this page
     * had when the preference shipped. That form is gone: `/account/profile`
     * is React, and `Profile.tsx` posts the switch as `0` or `1` on every
     * save. What the old rule was actually doing by then was turning
     * somebody's standing preference OFF on any POST to this route that did
     * not mention it — silently, in a request about their name — and the API's
     * copy of this save did not write the preference at all, so the two
     * disagreed about a field one of them could not set.
     *
     * So it was pinning a defect rather than an intent, and the rule is now
     * the one the API has always applied to `timezone` beside it: absent means
     * leave it alone. Turning it off is a value, not a silence.
     */
    public function test_a_save_that_says_nothing_about_the_switch_leaves_it_alone(): void
    {
        $me = $this->person();
        app(TimezonePreference::class)->remember((int) $me->id, true);

        $this->actingAs($me)->post('/account/profile', [
            'full_name' => 'Me', 'email' => 'me@piju.test',
        ])->assertRedirect('/account/profile');

        $this->assertTrue(
            app(TimezonePreference::class)->isAuto((int) $me->id),
            'A save that never mentioned the switch turned it off.'
        );
    }

    /**
     * ⚠️ ONE RULE, TWO SAVES, ASSERTED ON BOTH. The web form and the phone
     * write the same `preferences` row, and until this round only one of them
     * wrote it at all — a reader who set the switch on a laptop and then
     * PATCHed their zone from the app got the switch they chose, and a reader
     * who did the reverse could not set it from the app at all.
     *
     * The four claims a body can make are the same on both paths: `true` on,
     * `false` off, absent unchanged, and an explicit null read as off (the web
     * takes one because a form can post an empty field, and the API's rule is
     * `nullable` for no other reason than to answer it the same way).
     */
    public function test_the_web_save_and_the_api_save_agree_about_the_switch(): void
    {
        $me = $this->person();
        $preference = app(TimezonePreference::class);
        $id = (int) $me->id;

        foreach (['web', 'api'] as $door) {
            $save = fn (array $body) => $door === 'web'
                ? $this->actingAs($me)
                    ->post('/account/profile', $body + ['full_name' => 'Me', 'email' => 'me@piju.test'])
                    ->assertSessionHasNoErrors()
                : $this->patchTheApi($me, $body)->assertOk();

            $preference->remember($id, false);

            $save(['timezone_auto' => true]);
            $this->assertTrue($preference->isAuto($id), $door . ' would not turn the switch on.');

            $save(['timezone' => 'Europe/Rome']);
            $this->assertTrue($preference->isAuto($id), $door . ' turned the switch off without being asked.');

            $save(['timezone_auto' => false]);
            $this->assertFalse($preference->isAuto($id), $door . ' would not turn the switch off.');

            $preference->remember($id, true);

            $save(['timezone_auto' => null]);
            $this->assertFalse($preference->isAuto($id), $door . ' read an empty switch as "leave it alone".');
        }
    }

    // ------------------------------------------------------- week start & clock

    /**
     * The stored choices, read back onto the profile payload — plan
     * dev-docs/2026-09-25-week-start-and-time-format.md §7 P1. `auto` is a
     * real, round-tripped answer, not the clock it resolves to.
     */
    public function test_it_shows_the_week_start_and_time_format_once_set(): void
    {
        $me = $this->person();
        app(RegionPreference::class)->remember((int) $me->id, RegionPreference::WEEK_SUNDAY, RegionPreference::FORMAT_12H);

        $this->actingAs($me)->get('/account/profile')->assertOk()->assertInertia(
            fn (AssertableInertia $page) => $page
                ->where('person.weekStart', 'sunday')
                ->where('person.timeFormat', '12h')
        );
    }

    /** A reader who has never chosen gets the product's own: Monday, `auto`. */
    public function test_a_reader_who_never_chose_gets_the_defaults(): void
    {
        $this->actingAs($this->person())->get('/account/profile')->assertOk()->assertInertia(
            fn (AssertableInertia $page) => $page
                ->where('person.weekStart', 'monday')
                ->where('person.timeFormat', 'auto')
        );
    }

    public function test_it_saves_the_week_start_and_time_format(): void
    {
        $me = $this->person();

        $this->actingAs($me)->post('/account/profile', [
            'full_name' => 'Me', 'email' => 'me@piju.test',
            'week_start' => 'saturday', 'time_format' => '24h',
        ])->assertRedirect('/account/profile');

        $stored = app(RegionPreference::class)->forUser((int) $me->id);
        $this->assertSame('saturday', $stored['week_start']);
        $this->assertSame('24h', $stored['time_format']);
    }

    /**
     * ⚠️ ABSENT LEAVES THE PAIR ALONE, the same rule
     * {@see test_a_save_that_says_nothing_about_the_switch_leaves_it_alone()}
     * pins for `timezone_auto` — {@see RegionPreference::remember()} takes
     * both together, so a save naming neither must not decide either.
     */
    public function test_a_region_save_that_says_nothing_leaves_it_alone(): void
    {
        $me = $this->person();
        app(RegionPreference::class)->remember((int) $me->id, RegionPreference::WEEK_SUNDAY, RegionPreference::FORMAT_12H);

        $this->actingAs($me)->post('/account/profile', [
            'full_name' => 'Me', 'email' => 'me@piju.test',
        ])->assertRedirect('/account/profile');

        $stored = app(RegionPreference::class)->forUser((int) $me->id);
        $this->assertSame('sunday', $stored['week_start'], 'A save that never mentioned the pair moved it.');
        $this->assertSame('12h', $stored['time_format']);
    }

    /** The same pair, saved through the phone's PATCH. */
    public function test_the_web_save_and_the_api_save_agree_about_the_region(): void
    {
        $me = $this->person();
        $region = app(RegionPreference::class);
        $id = (int) $me->id;

        $this->patchTheApi($me, ['week_start' => 'saturday', 'time_format' => '12h'])->assertOk();
        $this->assertSame(['week_start' => 'saturday', 'time_format' => '12h'], $region->forUser($id));

        // Naming only one field leaves the other exactly where the first save put it.
        $this->patchTheApi($me, ['week_start' => 'sunday'])->assertOk();
        $this->assertSame(['week_start' => 'sunday', 'time_format' => '12h'], $region->forUser($id));
    }

    /**
     * ⚠️ `clock` RESOLVES `auto` AGAINST THIS READER'S OWN LANGUAGE, not the
     * ambient request locale — the same {@see \App\Support\Locales::forPerson()}
     * resolution `Api\ProfileController::drawn()` computes for its own
     * `locale` key. A PATCH that moves `language` and leaves `time_format`
     * at `auto` must answer with the NEW clock in the SAME response: the
     * request's own locale was resolved from the OLD language before this
     * PATCH ever ran, so reading it here would answer one save late.
     */
    public function test_the_api_clock_resolves_auto_against_this_readers_own_language(): void
    {
        $me = $this->person();
        $me->forceFill(['language_preference' => 'it'])->save();

        $this->patchTheApi($me, ['time_format' => 'auto'])->assertOk();
        $this->assertSame(
            '24h',
            $this->patchTheApi($me, [])->assertOk()->json('profile.clock'),
            'An Italian reader on auto should read a 24h clock.'
        );

        // ⚠️ `RegionPreference` IS `scoped()`, and its own `languageOf()`
        // memoises per user id for the lifetime of the container — real
        // per-request behaviour that a same-process test call must reproduce
        // itself, or this assertion would pass on a STALE cached language
        // rather than on the fresh read the fix depends on.
        $this->app->forgetScopedInstances();

        $this->assertSame(
            '12h',
            $this->patchTheApi($me, ['language' => 'en'])->assertOk()->json('profile.clock'),
            'The same response that just moved the language to English should already answer 12h.'
        );
    }

    /**
     * D9/D11: `clock()` reads the SIGNED-IN reader's stored choice;
     * `clockFor()` reads a LOCALE alone and never the viewer's own — a public
     * page must not vary by who happens to be looking.
     */
    public function test_formatter_clock_reads_the_readers_own_choice(): void
    {
        $me = $this->person();
        app(RegionPreference::class)->remember((int) $me->id, RegionPreference::WEEK_MONDAY, RegionPreference::FORMAT_12H);

        App::setLocale('it');

        $this->assertSame('1:05 PM', Formatter::clock('13:05', (int) $me->id));
        // The reader's own choice, not the locale `auto` would have resolved.
        $this->assertSame('13:05', Formatter::clockFor('13:05', 'it'));
        $this->assertSame('1:05 PM', Formatter::clockFor('13:05', 'en'));

        App::setLocale('en');
    }

    /**
     * ⚠️ `auto` RESOLVES AGAINST THE RECIPIENT'S OWN LANGUAGE, never the
     * ambient/current-request locale — {@see RegionPreference::clock()}'s own
     * docblock. A mail or push job passes the RECIPIENT here (plan D11), and
     * the signed-in caller sending it — or a console with no signed-in caller
     * at all — is never who the label is drawn for. Left at `app()->getLocale()`,
     * an Italian recipient's `auto` would draw whatever the SENDER's own
     * session locale happened to be.
     */
    public function test_formatter_clock_resolves_auto_against_the_recipients_own_language(): void
    {
        $recipient = $this->person(email: 'recipient@piju.test');
        $recipient->forceFill(['language_preference' => 'it'])->save();
        // time_format stays the default, `auto` — never set for this reader.

        App::setLocale('en');

        $this->assertSame(
            '14:05',
            Formatter::clock('14:05', (int) $recipient->id),
            "An Italian recipient's auto should read 24h even though the caller's own session is en."
        );

        App::setLocale('en');
    }

    /** D9: midnight and noon at 12h, the two values every "off by 12" bug misses. */
    public function test_formatter_clock_midnight_and_noon(): void
    {
        App::setLocale('en');

        $this->assertSame('12:00 AM', Formatter::clock('00:00'));
        $this->assertSame('12:00 PM', Formatter::clock('12:00'));
        $this->assertSame('1:05 PM', Formatter::clock('13:05'));

        App::setLocale('en');
    }

    /**
     * `PATCH /api/v1/profile` as this person's phone.
     *
     * ⚠️ `flushController()` AND `forgetGuards()` FOR THE REASON
     * {@see \Tests\Concerns\CallsTheApi} SPELLS OUT: a route caches its
     * resolved controller, and Sanctum caches the resolved user on the guard,
     * so a second call in one test method is otherwise served by the first
     * one's objects.
     *
     * @param array<string, mixed> $body
     */
    private function patchTheApi(User $person, array $body): TestResponse
    {
        Route::getRoutes()->getByName('api.v1.profile.update')?->flushController();
        $this->app['auth']->forgetGuards();

        return $this->patchJson('/api/v1/profile', $body, [
            'Authorization' => 'Bearer ' . $person->createToken('probe')->plainTextToken,
        ]);
    }

    public function test_saving_without_touching_the_address_is_not_a_duplicate(): void
    {
        // The unique rule has to ignore this person, or the commonest possible
        // save — change the name, leave the address — fails on the address they
        // already hold.
        $me = $this->person();

        $this->actingAs($me)->post('/account/profile', [
            'full_name' => 'New Name', 'email' => 'me@piju.test',
        ])->assertSessionHasNoErrors();
    }

    public function test_it_refuses_an_address_somebody_else_holds(): void
    {
        $me = $this->person();
        $this->person(self::PASSWORD, 'taken@piju.test');

        $this->actingAs($me)->post('/account/profile', [
            'full_name' => 'Me', 'email' => 'taken@piju.test',
        ])->assertSessionHasErrors('email');

        $this->assertSame('me@piju.test', $me->refresh()->email);
    }

    public function test_it_refuses_a_language_this_application_does_not_carry(): void
    {
        // The picker's choices and this rule are one list. A locale accepted
        // here and ignored by the middleware would be a setting that reports
        // success and does nothing.
        $me = $this->person();

        $this->actingAs($me)->post('/account/profile', [
            'full_name' => 'Me', 'email' => 'me@piju.test', 'language_preference' => 'hr',
        ])->assertSessionHasErrors('language_preference');
    }

    public function test_it_refuses_a_timezone_that_is_not_one(): void
    {
        $me = $this->person();

        $this->actingAs($me)->post('/account/profile', [
            'full_name' => 'Me', 'email' => 'me@piju.test', 'timezone' => '../etc',
        ])->assertSessionHasErrors('timezone');
    }

    // ------------------------------------------------- save, from the dialog

    /** The panel's own answer shape: `{ok, message, status}`. */
    public function test_a_save_from_the_dialog_is_answered_in_json(): void
    {
        $me = $this->person();

        $this->actingAs($me)
            ->withHeaders(['X-Tasks-Panel' => '1'])
            ->post('/account/profile', [
                'full_name' => 'Alessandro Ricciuti',
                'email' => 'me@piju.test',
            ])
            ->assertOk()
            ->assertJsonPath('ok', true)
            ->assertJsonPath('status', 'success')
            ->assertJsonPath('message', __('profile.saved'));

        $this->assertSame('Alessandro Ricciuti', $me->refresh()->full_name);
    }

    /**
     * ⚠️ THE ENVELOPE `ProfileRequest` WAS REPARENTED FOR. It extended
     * Laravel's own FormRequest and answered `{message, errors}`, which draws
     * no field error in this product's dialog. `X-Requested-With` is what the
     * React write sends and what `wantsJsonFailure()`'s `ajax()` reads, since
     * the class declares `$respondsWithJson = false` for the browser form.
     */
    public function test_a_refusal_from_the_dialog_is_a_422_naming_the_field(): void
    {
        $me = $this->person();
        $this->person(self::PASSWORD, 'taken@piju.test');

        $this->actingAs($me)
            ->withHeaders(['X-Tasks-Panel' => '1', 'X-Requested-With' => 'XMLHttpRequest'])
            ->post('/account/profile', ['full_name' => 'Me', 'email' => 'taken@piju.test'])
            ->assertStatus(422)
            ->assertJsonPath('success', false)
            ->assertJsonStructure(['success', 'error', 'message', 'errors' => ['email']]);

        $this->assertSame('me@piju.test', $me->refresh()->email);
    }

    /**
     * ⚠️ A LANGUAGE CHANGE IS A WHOLE-PAGE CONSEQUENCE — plan §3.3's table.
     * Every sentence already on screen was chosen under the old locale, so
     * the answer carries a `reload`; the container substitutes the URL the
     * reader is actually on before the host acts on it.
     */
    public function test_a_language_change_tells_the_dialog_to_reload(): void
    {
        $me = $this->person();

        $this->actingAs($me)
            ->withHeaders(['X-Tasks-Panel' => '1'])
            ->post('/account/profile', [
                'full_name' => 'Me', 'email' => 'me@piju.test', 'language_preference' => 'it',
            ])
            ->assertOk()
            ->assertJsonPath('ok', true)
            ->assertJsonPath('reload', '/account/profile');
    }

    /** And a save that left the language alone does not. */
    public function test_a_save_that_keeps_the_language_carries_no_reload(): void
    {
        $me = $this->person();

        $this->actingAs($me)
            ->withHeaders(['X-Tasks-Panel' => '1'])
            ->post('/account/profile', ['full_name' => 'Renamed', 'email' => 'me@piju.test'])
            ->assertOk()
            ->assertJsonMissingPath('reload');
    }

    /**
     * ⚠️ A WEEK-START OR TIME-FORMAT CHANGE IS THE SAME WHOLE-PAGE
     * CONSEQUENCE AS A LANGUAGE CHANGE, and for the same reason: grids, keys,
     * chips and the vanilla picker's `data-*` attributes on `<html>` are all
     * drawn from this reader's region preference at render time.
     */
    public function test_a_week_start_change_tells_the_dialog_to_reload(): void
    {
        $me = $this->person();

        $this->actingAs($me)
            ->withHeaders(['X-Tasks-Panel' => '1'])
            ->post('/account/profile', [
                'full_name' => 'Me', 'email' => 'me@piju.test', 'week_start' => 'sunday',
            ])
            ->assertOk()
            ->assertJsonPath('ok', true)
            ->assertJsonPath('reload', '/account/profile');
    }

    /** The same claim, for `time_format` alone. */
    public function test_a_time_format_change_tells_the_dialog_to_reload(): void
    {
        $me = $this->person();

        $this->actingAs($me)
            ->withHeaders(['X-Tasks-Panel' => '1'])
            ->post('/account/profile', [
                'full_name' => 'Me', 'email' => 'me@piju.test', 'time_format' => '12h',
            ])
            ->assertOk()
            ->assertJsonPath('ok', true)
            ->assertJsonPath('reload', '/account/profile');
    }

    /** Neither field moved, so nothing about the region caused a reload. */
    public function test_a_save_that_keeps_the_region_carries_no_reload(): void
    {
        $me = $this->person();
        app(RegionPreference::class)->remember((int) $me->id, RegionPreference::WEEK_SUNDAY, RegionPreference::FORMAT_12H);

        $this->actingAs($me)
            ->withHeaders(['X-Tasks-Panel' => '1'])
            ->post('/account/profile', [
                'full_name' => 'Me', 'email' => 'me@piju.test',
                'week_start' => 'sunday', 'time_format' => '12h',
            ])
            ->assertOk()
            ->assertJsonMissingPath('reload');
    }

    // -------------------------------------------------------------- password

    public function test_it_changes_the_password_and_the_new_one_works(): void
    {
        $me = $this->person();

        $this->actingAs($me)->post('/account/profile/password', [
            'current_password' => self::PASSWORD,
            'password' => 'a-brand-new-password',
            'password_confirmation' => 'a-brand-new-password',
        ])->assertRedirect('/account/security#profile-password');

        // ⚠️ ASSERTED BY SIGNING IN, not by reading a column. Both `password`
        // and `password_hash` exist here, and writing the wrong one produces an
        // account that reports a changed password and only opens to the old one.
        $this->post('/logout');
        $this->post('/login', ['email' => 'me@piju.test', 'password' => 'a-brand-new-password']);
        $this->assertAuthenticatedAs($me);
    }

    /**
     * ⚠️ THE CONFIRMATION IS DRAWN ON THE PAGE THE SAVE COMES BACK TO. The
     * password form moved to Security and the redirect went with it — but
     * SecurityController::show() never read the flash the save left, so the
     * page said nothing and "Password changed" surfaced above whichever tab
     * was opened next. Every write on that screen flashes the same way, so
     * one of them stands for all.
     */
    public function test_a_changed_password_is_confirmed_on_the_security_page(): void
    {
        $me = $this->person();

        $this->actingAs($me)->post('/account/profile/password', [
            'current_password' => self::PASSWORD,
            'password' => 'a-brand-new-password',
            'password_confirmation' => 'a-brand-new-password',
        ])->assertRedirect('/account/security#profile-password');

        $this->actingAs($me->fresh())
            ->get('/account/security')
            ->assertOk()
            ->assertSee(__('profile.password_changed'));

        // Read once: the second visit says nothing, and the flash is not left
        // for another page to surface.
        $this->actingAs($me->fresh())
            ->get('/account/security')
            ->assertOk()
            ->assertDontSee(__('profile.password_changed'));
    }

    public function test_the_wrong_current_password_changes_nothing(): void
    {
        $me = $this->person();

        $this->actingAs($me)->post('/account/profile/password', [
            'current_password' => 'not-it',
            'password' => 'a-brand-new-password',
            'password_confirmation' => 'a-brand-new-password',
        ])->assertSessionHasErrors('current_password');

        $this->assertTrue(Hash::check(self::PASSWORD, $me->refresh()->password_hash));
    }

    public function test_somebody_who_arrived_over_sso_can_set_a_first_password(): void
    {
        // ⚠️ THE ONE THAT WOULD BE MISSED. They have no current password to
        // type, and requiring one would leave them unable to add the only thing
        // that gets them in when their workspace is unreachable.
        $me = $this->person(null);

        $this->actingAs($me)->post('/account/profile/password', [
            'password' => 'a-brand-new-password',
            'password_confirmation' => 'a-brand-new-password',
        ])->assertSessionHasNoErrors();

        $this->assertTrue(Hash::check('a-brand-new-password', $me->refresh()->password_hash));
    }

    public function test_a_short_password_is_refused(): void
    {
        $me = $this->person();

        $this->actingAs($me)->post('/account/profile/password', [
            'current_password' => self::PASSWORD,
            'password' => 'short', 'password_confirmation' => 'short',
        ])->assertSessionHasErrors('password');
    }

    // ------------------------------------------------------------ identities

    public function test_unlinking_removes_the_identity(): void
    {
        $me = $this->person();
        $a = Identity::create(['user_id' => $me->id, 'provider' => 'google', 'subject' => '8']);
        Identity::create(['user_id' => $me->id, 'provider' => 'apple', 'subject' => '1']);

        $this->actingAs($me)->post("/account/profile/identities/{$a->id}/unlink")
            ->assertRedirect('/account/security#profile-identities');

        $this->assertSame(1, Identity::where('user_id', $me->id)->count());
    }

    public function test_the_last_way_in_cannot_be_unlinked(): void
    {
        // ⚠️ THE ONE THAT MATTERS. No password, one identity: unlinking it
        // locks somebody out of an account they are looking at, and there is no
        // self-service way back.
        $me = $this->person(null);
        $only = Identity::create(['user_id' => $me->id, 'provider' => 'google', 'subject' => '8']);

        $this->actingAs($me)->post("/account/profile/identities/{$only->id}/unlink")
            ->assertSessionHasErrors('identity');

        $this->assertSame(1, Identity::where('user_id', $me->id)->count());
    }

    /**
     * ⚠️ A ROW LEFT BY THE REMOVED SENTIENT OS HANDOFF IS NOT ANOTHER WAY IN.
     * Counting it would let somebody with no password unlink Google and keep
     * only a provider nothing redeems any more.
     */
    public function test_a_dead_handoff_identity_does_not_count_as_another_way_in(): void
    {
        $me = $this->person(null);
        $google = Identity::create(['user_id' => $me->id, 'provider' => 'google', 'subject' => '8']);
        Identity::create(['user_id' => $me->id, 'provider' => 'ripa-network', 'subject' => '1']);

        $this->actingAs($me)->post("/account/profile/identities/{$google->id}/unlink")
            ->assertSessionHasErrors('identity');

        $this->assertSame(2, Identity::where('user_id', $me->id)->count());
    }

    public function test_the_last_identity_goes_when_there_is_a_password(): void
    {
        // The other side of the same rule: with a password there is still a way
        // in, so the refusal must not fire.
        $me = $this->person();
        $only = Identity::create(['user_id' => $me->id, 'provider' => 'google', 'subject' => '8']);

        $this->actingAs($me)->post("/account/profile/identities/{$only->id}/unlink")
            ->assertSessionHasNoErrors();

        $this->assertSame(0, Identity::where('user_id', $me->id)->count());
    }

    public function test_somebody_elses_identity_cannot_be_unlinked(): void
    {
        $me = $this->person();
        $other = $this->person(self::PASSWORD, 'other@piju.test');
        $theirs = Identity::create(['user_id' => $other->id, 'provider' => 'google', 'subject' => '9']);

        $this->actingAs($me)->post("/account/profile/identities/{$theirs->id}/unlink")
            ->assertSessionHasErrors('identity');

        $this->assertSame(1, Identity::where('id', $theirs->id)->count());
    }
}
