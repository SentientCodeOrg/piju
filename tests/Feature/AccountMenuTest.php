<?php

namespace Tests\Feature;

use App\Models\User;
use App\Services\AppearancePreference;
use Illuminate\Http\Request;
use Illuminate\Routing\Exceptions\UrlGenerationException;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Route;
use Inertia\Testing\AssertableInertia as Assert;
use Symfony\Component\HttpKernel\Exception\HttpException;
use Tests\TestCase;

/**
 * The account menu in the app bar, and the mark beside it.
 *
 * ⚠️ WRITTEN BECAUSE BOTH WERE INERT ON EVERY PAGE. The menu came across from
 * Sentient OS with its entries guarded on `Route::has()` for four routes only
 * that application has, a language list read from a `config/admin.php` that
 * does not exist here, and inline `onclick` handlers naming two functions that
 * are in neither repository's `resources/js`. Nothing errored: the button was
 * drawn, the panel was styled, and a click threw into the console. Behind it
 * were an empty language row and a Sign out.
 *
 * The workspace's mark, in the rail and in the phone bar, linked to
 * `/admin` — Sentient OS's module list. There is no such route here, so the
 * logo on every page was a click to a 404.
 *
 * ⚠️ IT ASSERTS DESTINATIONS, NOT MARKUP. A test that the menu contains an
 * `<a>` passes on the version that was broken: the anchors were all there, and
 * one of them pointed at nothing. So every href and every form action on the
 * page is looked up in the route table.
 *
 * ⚠️ AND IT READS A REAL PAGE rather than rendering the component. The
 * component reads `Auth::user()`, the avatar service and the locale, and it is
 * drawn inside a bar that resolves the module from the request — rendering it
 * in isolation would test a situation no reader is ever in.
 *
 * ⚠️ REPOINTED AT `chrome.user`/`chrome.brand`, THE BLADE MENU AND MARK HAVING
 * GONE WITH THE REST OF THE CHROME. `resources/views/components/user-menu
 * .blade.php` and the rail's own brand markup are unreachable now — the menu
 * is `resources/js/web/chrome/UserMenu.tsx`, fed by `App\Services\Chrome::
 * user()`, and the mark is `chrome.brand`. Where the fact under test is now a
 * client-rendering one — the language and theme rows being real POST forms
 * with a CSRF field, never a link — this file proves the server's half (the
 * props the form is built from: `user.csrf`, `user.urls`, `user.locales`,
 * `user.themes`) and says in each test's own docblock which vitest suite
 * proves the rendering half: `resources/js/web/chrome/__tests__/UserMenu
 * .test.tsx`.
 *
 * @package Tests\Feature
 */
class AccountMenuTest extends TestCase
{
    private const PASSWORD = 'a-long-enough-password';

    /**
     * @param string $email
     * @return User
     */
    private function person(string $email = 'menu@piju.test'): User
    {
        $id = (int) DB::connection('pgsql_provisioning')->table('users')->insertGetId([
            'name' => 'Menu Reader', 'full_name' => 'Menu Reader', 'email' => $email,
            'password_hash' => Hash::make(self::PASSWORD),
            'is_active' => true, 'created_at' => now(), 'updated_at' => now(),
        ]);

        DB::connection('pgsql_provisioning')->table('tenant_users')->insert([
            'tenant_id' => self::TENANT, 'user_id' => $id, 'role' => 'admin',
            'created_at' => now(), 'updated_at' => now(),
        ]);

        return User::findOrFail($id);
    }

    /**
     * `chrome`, off a real request to `/account/profile` — `page()`'s own
     * replacement now that the menu's facts live in the prop rather than in
     * markup.
     *
     * @return array<string, mixed>
     */
    private function chromeProp(?User $reader = null): array
    {
        return $this->actingAs($reader ?? $this->person())
            ->get('/account/profile')
            ->assertOk()
            ->inertiaProps('chrome');
    }

    /**
     * `chrome.user` — the account menu's own half of the prop, which
     * `resources/js/web/chrome/UserMenu.tsx` draws from.
     *
     * @return array<string, mixed>
     */
    private function chromeUser(?User $reader = null): array
    {
        return $this->chromeProp($reader)['user'];
    }

    // ------------------------------------------------------------- the menu

    public function test_the_menu_offers_the_profile_the_languages_and_the_way_out(): void
    {
        $user = $this->chromeUser();

        $this->assertStringContainsString('/account/profile', $user['urls']['profile']['href']);
        $this->assertStringContainsString('/account/language', $user['urls']['language']);
        $this->assertStringContainsString('/logout', $user['urls']['logout']);
    }

    /**
     * ⚠️ REPOINTED. THE BUTTON IS THE FACE, NOT A HAMBURGER — still true, but
     * no longer something this file can read off markup: the button is
     * `UserMenu.tsx` now, and it structurally cannot draw `fa-bars` — that
     * glyph does not appear anywhere in that component's source, which draws
     * `.user-avatar`/`.user-avatar-letters` and nothing else on the button.
     * Proven by that component's own suite,
     * `resources/js/web/chrome/__tests__/UserMenu.test.tsx`'s "draws the name
     * and the initials, and no photo when the reader has none" and "draws the
     * photo, under the letters, on both avatars when the reader has one".
     * What a Feature test can still prove is the server's half: the letters
     * the avatar falls back to are the reader's real initials.
     */
    public function test_the_menu_opens_from_the_readers_own_face(): void
    {
        $this->assertSame('MR', $this->chromeUser()['initials']);
    }

    /**
     * ⚠️ SHORTCUTS INTO /account, AND NOTHING THE WORKSPACE OWNS. A row here
     * pointing at Teams, Reminders, AI or billing would offer a 403 to every
     * member who is not an admin — those are pages of the Collaboration
     * section, behind `tenant.admin`.
     *
     * ⚠️ REPOINTED AT THE URL SET ITSELF. `UserMenu.tsx` draws exactly the six
     * destinations `user.urls` carries and nothing it was not handed — see
     * that component's source — so asserting the key set closed is what
     * `menuMarkup()`'s scoped HTML used to give by construction.
     */
    public function test_the_menu_reaches_only_the_readers_own_section(): void
    {
        $urls = $this->chromeUser()['urls'];

        $this->assertSame(
            ['profile', 'security', 'appearance', 'language', 'theme', 'logout'],
            array_keys($urls),
            'UserMenu.tsx offers exactly these six destinations'
        );

        // The three worth reaching from anywhere.
        $this->assertStringContainsString('/account/security', $urls['security']['href']);
        $this->assertStringContainsString('/account/appearance', $urls['appearance']['href']);

        foreach ($urls as $key => $url) {
            $href = is_array($url) ? $url['href'] : $url;

            foreach (['/workspace/teams', '/workspace/reminders', '/workspace/ai'] as $workspaces) {
                $this->assertStringNotContainsString(
                    $workspaces,
                    $href,
                    $key . ': ' . $workspaces . ' belongs to the workspace, not behind a picture of a person'
                );
            }
        }
    }

    /**
     * ⚠️ ONE WRITE, ONE ENTRANCE ON A SETTINGS TAB, AND A SECOND ONE BESIDE IT
     * THAT IS NOT A TAB. The appearance tab used to carry a language picker of
     * its own, writing the same `language_preference` column the profile tab's
     * `<select name="language_preference">` writes — two SCREENS for one
     * setting, which is the exact duplication the account menu's own docblock
     * above says this whole split was undoing. Language left the appearance
     * tab for the profile tab, beside the time zone it is the other half of,
     * and nothing here reads `Locales` any more — see the docblock on
     * `appearance-body.blade.php` and on `AppearanceSettingsController`.
     *
     * ⚠️ THE ROW BEHIND THE AVATAR IS UNCHANGED, and asserting that here is the
     * point rather than an afterthought. It is a second ENTRANCE to the one
     * write `/account/language` still performs — not a second screen for it —
     * and that distinction is what stops somebody "tidying up" by deleting the
     * row on the theory that the profile tab now makes it redundant.
     */
    public function test_the_avatar_row_still_posts_the_language_and_the_appearance_tab_carries_none(): void
    {
        // ⚠️ ONE PERSON, ASKED TWICE. person() INSERTS on every call and the
        // email is fixed, so calling it once per request is a duplicate-key
        // error rather than a second visit by the same reader.
        $reader = $this->person();

        $action = url('/account/language');

        // ⚠️ REPOINTED. The one-click row behind the avatar is
        // `UserMenu.tsx` now, on every page including this one, built from
        // `chrome.user.urls.language` — this proves that the fact the row
        // posts to is still the one write.
        $user = $this->actingAs($reader)->get('/account/profile')->assertOk()->inertiaProps('chrome.user');
        $this->assertSame($action, $user['urls']['language']);

        // ⚠️ REWRITTEN FOR REACT (batch 4): THE TAB'S OWN BODY IS A JSON PROP
        // NOW, NOT RENDERED HTML TO SLICE A HEADING OUT OF. `values`
        // (`AppearanceSettingsController::show()`) is exactly `{theme,
        // accent, density, mute_colours, reduce_motion}` — asserted directly
        // rather than sliced from a heading id that no longer exists (Tier A
        // draws no `id`s at all).
        $props = $this->actingAs($reader)
            ->get('/account/appearance')
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page->component('Account/Appearance'))
            ->inertiaProps();

        $this->assertArrayNotHasKey('language_preference', $props['values']);
        $this->assertStringNotContainsString(
            $action,
            (string) json_encode($props),
            'The appearance tab props still carry the language route, which moved to the profile tab.'
        );
    }

    /**
     * ⚠️ THE SET IS `Locales::shipped()`, NOT A CONFIG ARRAY, and this is what
     * says so: the ported list was empty for the whole life of the component
     * because it read a config file this application does not have. An empty
     * `@foreach` renders no rows and no error.
     *
     * @return void
     */
    /**
     * ⚠️ REPOINTED AT `chrome.user.locales`, THE `name="locale" value="…"`
     * BUTTONS HAVING GONE WITH THE REST OF THE MENU — `UserMenu.tsx` draws one
     * `<button name="locale">` per entry now.
     */
    public function test_every_shipped_language_is_offered(): void
    {
        $shipped = \App\Support\Locales::shipped();

        // Guards the loop below against a `shipped()` that answers nothing,
        // which would make every assertion in it vacuous — the exact shape of
        // the bug this test exists for.
        $this->assertGreaterThanOrEqual(3, count($shipped));

        $locales = $this->chromeUser()['locales'];
        $this->assertCount(count($shipped), $locales, 'every shipped language and no other');

        $codes = array_column($locales, 'code');

        foreach ($shipped as $code) {
            $this->assertContains(
                $code,
                $codes,
                "The language menu does not offer {$code}, which the application ships."
            );
        }
    }

    /**
     * ⚠️ THE ROW HAS TO BE A SUBMIT, not a link. Choosing a language is a
     * write, and a GET that writes is a one-click CSRF whatever else guards it.
     *
     * ⚠️ REPOINTED. The form itself — `method="POST"`, the hidden `_token`
     * field, no `<a href>` — is `UserMenu.tsx` now
     * (`<form className="language-submenu" method="POST" action={user.urls
     * .language}><input type="hidden" name="_token" value={user.csrf} />`),
     * proven by that component's own suite: `resources/js/web/chrome
     * /__tests__/UserMenu.test.tsx`'s "gives every form the token and its own
     * action". What a Feature test can still prove is the server's half: a
     * real, non-empty token for that hidden field to carry.
     *
     * @return void
     */
    public function test_choosing_a_language_is_a_post(): void
    {
        $user = $this->chromeUser();

        $this->assertIsString($user['csrf']);
        $this->assertNotSame('', $user['csrf'], 'the hidden field UserMenu.tsx posts with every write has nothing to carry');
    }

    public function test_it_posts_the_language_and_the_person_keeps_it(): void
    {
        $user = $this->person();

        $this->actingAs($user)->post('/account/language', ['locale' => 'it'])
            ->assertRedirect();

        $this->assertSame('it', $user->fresh()->language_preference);
    }

    /**
     * ⚠️ A LANGUAGE THIS APPLICATION DOES NOT SHIP IS REFUSED, and not for
     * tidiness: `SetUserLocale` concatenates the value onto `lang/` and the
     * layout onto a Vite entry name, so an unshipped value is a path.
     *
     * @return void
     */
    public function test_it_refuses_a_language_that_is_not_shipped(): void
    {
        $user = $this->person();
        $user->forceFill(['language_preference' => 'en'])->save();

        $this->actingAs($user)->post('/account/language', ['locale' => '../../etc'])
            ->assertRedirect();

        $this->assertSame('en', $user->fresh()->language_preference);
    }

    public function test_a_guest_cannot_set_a_language(): void
    {
        $this->post('/account/language', ['locale' => 'it'])->assertRedirect();
        $this->assertGuest();
    }

    // ------------------------------------------------------------- the theme

    /**
     * ⚠️ THREE SUBMITS IN ONE FORM, AND THE FORM POSTS TO THE THEME ROUTE. The
     * settings-surfaces design (§8) puts a Theme row beside Language so the
     * palette is flipped from any page without a dialog. It is the same shape
     * as the language list for the same reason: changing the theme is a write,
     * so each answer is a submit button and never a link.
     *
     * ⚠️ THE SET IS `AppearancePreference::THEMES`, which is what the POST
     * validates against — so the menu cannot offer a theme the save refuses.
     * Guarded against an empty list the way the language test is, because an
     * empty `@foreach` renders no rows and no error.
     *
     * ⚠️ REPOINTED. The form — `method="POST"`, its own action, the hidden
     * `_token`, no `<a href>` — is `UserMenu.tsx` now
     * (`<form className="theme-menu-item" method="POST" action={user.urls
     * .theme}>`), proven by `resources/js/web/chrome/__tests__/UserMenu
     * .test.tsx`'s "gives every form the token and its own action", the same
     * suite `test_choosing_a_language_is_a_post` cites. This proves the set
     * of themes the form is built from and the token it needs.
     */
    public function test_the_menu_offers_every_theme_as_a_submit(): void
    {
        $themes = AppearancePreference::THEMES;
        $this->assertCount(3, $themes, 'System, Light and Dark: the row is drawn for three');

        $user = $this->chromeUser();

        $this->assertSame($themes, array_column($user['themes'], 'value'));
        $this->assertIsString($user['csrf']);
        $this->assertNotSame('', $user['csrf'], 'the hidden field UserMenu.tsx posts with every write has nothing to carry');
    }

    /**
     * ⚠️ THE STORED THEME IS THE ONE MARKED, AND ONLY IT. The row reads the
     * same answers the layout writes onto `<html>`, so a reader on Dark sees
     * Dark lit here and `data-theme="dark"` up there — one read, two places.
     * Marked the way the language rows mark theirs: `active` for the
     * stylesheet, `aria-current` for a screen reader, the check for the eye.
     *
     * ⚠️ REPOINTED AT `chrome.user.themes[].current` — the three marks
     * themselves (`active`, `aria-current`, the check) are `UserMenu.tsx`'s
     * rendering of that one boolean, proven by
     * `resources/js/web/chrome/__tests__/UserMenu.test.tsx`'s "marks the
     * current locale and the current theme active, with aria-current".
     */
    public function test_the_stored_theme_is_the_one_marked(): void
    {
        $reader = $this->person();

        app(AppearancePreference::class)->remember(
            (int) $reader->id,
            AppearancePreference::DENSITY_COMFORTABLE,
            false,
            false,
            AppearancePreference::THEME_DARK
        );

        $this->assertMarked(AppearancePreference::THEME_DARK, $this->chromeUser($reader)['themes']);
    }

    /**
     * ⚠️ NOBODY IS GRANDFATHERED ONTO LIGHT. A reader who has never opened the
     * Appearance tab is on System — `normalize()` says so for every account
     * that predates the control — and the row has to say the same thing.
     */
    public function test_a_reader_who_never_chose_is_marked_system(): void
    {
        $this->assertMarked(AppearancePreference::THEME_SYSTEM, $this->chromeUser()['themes']);
    }

    /**
     * Exactly one of the three theme entries is marked current, and it is
     * this one — `assertMarked()`'s own replacement, reading
     * `chrome.user.themes` rather than the three `<button>`s `UserMenu.tsx`
     * builds from it.
     *
     * @param string $theme
     * @param array<int, array{value: string, label: string, current: bool}> $themes
     */
    private function assertMarked(string $theme, array $themes): void
    {
        $this->assertCount(3, $themes, 'the prop did not carry three themes');

        foreach ($themes as $entry) {
            if ($entry['value'] === $theme) {
                $this->assertTrue($entry['current'], "{$theme} is the stored theme and is not marked");
            } else {
                $this->assertFalse($entry['current'], "{$entry['value']} is marked and was not chosen");
            }
        }
    }

    /**
     * ⚠️ ONE ANSWER IN, FIVE ANSWERS WRITTEN, FOUR OF THEM UNCHANGED. `remember()`
     * takes the whole set every time, and a menu row knows one thing — so the
     * action has to read the other four back. A version that passed defaults
     * for what it was not given would put a compact, muted, still, teal reader
     * back on comfortable indigo the moment they flipped to dark, with nothing
     * on screen to say why.
     */
    public function test_choosing_a_theme_changes_the_theme_and_nothing_else(): void
    {
        $reader = $this->person();
        $id = (int) $reader->id;

        app(AppearancePreference::class)->remember(
            $id,
            AppearancePreference::DENSITY_COMPACT,
            true,
            true,
            AppearancePreference::THEME_LIGHT,
            'teal',
            false,
            null,
            null,
            true
        );

        // ⚠️ `from()` IS THE PAGE THE ROW WAS ON, and the answer has to be that
        // page: this row is in the bar of every screen, and a theme change that
        // also moved you somewhere would be a navigation nobody asked for.
        $this->actingAs($reader)
            ->from('/account/profile')
            ->post('/account/appearance/theme', ['theme' => AppearancePreference::THEME_DARK])
            ->assertRedirect('/account/profile')
            ->assertSessionDoesntHaveErrors();

        // ⚠️ A FRESH INSTANCE. AppearancePreference caches per admin and is not
        // a singleton, so `app()` here reads the row and not the answer the
        // fixture above remembered.
        $answers = app(AppearancePreference::class)->forAdmin($id);

        $this->assertSame(AppearancePreference::THEME_DARK, $answers['theme']);
        $this->assertSame(AppearancePreference::DENSITY_COMPACT, $answers['density'], 'the density did not survive the flip');
        $this->assertTrue($answers['mute_colours'], 'the mute switch did not survive the flip');
        $this->assertTrue($answers['reduce_motion'], 'the motion switch did not survive the flip');
        $this->assertSame('teal', $answers['accent'], 'the accent did not survive the flip');
        $this->assertTrue($answers['pure_black'], 'pure black did not survive the flip');
    }

    /**
     * ⚠️ REFUSED, NOT NORMALISED. `normalize()` reads an unknown theme as
     * "system", so an action that stored first and normalised later would turn
     * `purple` into a real change of somebody's answer. Nothing may move.
     */
    public function test_a_theme_the_screen_does_not_offer_is_refused_and_changes_nothing(): void
    {
        $reader = $this->person();
        $id = (int) $reader->id;

        app(AppearancePreference::class)->remember(
            $id,
            AppearancePreference::DENSITY_COMPACT,
            true,
            false,
            AppearancePreference::THEME_LIGHT,
            'teal'
        );

        $this->actingAs($reader)
            ->from('/account/profile')
            ->post('/account/appearance/theme', ['theme' => 'purple'])
            ->assertRedirect('/account/profile')
            ->assertSessionHasErrors('theme');

        $answers = app(AppearancePreference::class)->forAdmin($id);

        $this->assertSame(AppearancePreference::THEME_LIGHT, $answers['theme'], 'a refused theme was stored anyway');
        $this->assertSame(AppearancePreference::DENSITY_COMPACT, $answers['density']);
        $this->assertTrue($answers['mute_colours']);
        $this->assertFalse($answers['reduce_motion']);
        $this->assertSame('teal', $answers['accent']);
    }

    public function test_a_guest_cannot_set_a_theme(): void
    {
        $this->post('/account/appearance/theme', ['theme' => AppearancePreference::THEME_DARK])->assertRedirect();
        $this->assertGuest();
    }

    // -------------------------------------------------------------- the mark

    /**
     * ⚠️ REPOINTED AT `chrome.brand`, THE `app-sidebar-brand` BLADE MARKUP
     * HAVING GONE WITH THE REST OF THE RAIL. `App\Services\Chrome::brand()`
     * builds the mark's `href` with `buildLocalUrl('/')`, never `/admin`, and
     * `resources/js/web/chrome/Rail.tsx`/`AppBar.tsx` draw it straight off
     * that prop.
     */
    public function test_the_workspaces_mark_links_to_home_and_not_to_a_module_list(): void
    {
        $brand = $this->chromeProp()['brand'];

        $this->assertNotSame(
            '/admin',
            $brand['href'],
            "The mark still points at Sentient OS's module list, which 404s here."
        );

        $this->assertSame(
            '/',
            $brand['href'],
            'The rail draws no mark, or draws one that does not link home.'
        );
    }

    // ------------------------------------------------------ every desination

    /**
     * Every destination `chrome` offers on `/account/profile` is one the
     * router actually serves.
     *
     * ⚠️ REPOINTED AT THE PROP TREE, NOT THE MARKUP — the `<a>`/`<form>` scan
     * this test used to run found nothing at all once the chrome moved to
     * React: `/account/profile` renders a static skeleton and a JSON blob now
     * (see `resources/views/inertia.blade.php`), so `$links`/`$forms` would
     * both come back empty and the two `assertNotEmpty()` guards below would
     * have caught that rather than passing vacuously — this is what sent this
     * test here instead of leaving it silently proving nothing.
     *
     * `/account/profile` draws the section sidebar, so `chrome.rail` and
     * `chrome.bottom` are both null for it (`Chrome::props()`); this walks
     * exactly the keys that page's own chrome DOES carry — the mark, the
     * section's own rows and foot, the tab strip, and the account menu's six.
     *
     * @return void
     */
    public function test_every_destination_on_the_page_is_served(): void
    {
        $chrome = $this->chromeProp();

        $links = [$chrome['brand']['href']];

        if ($chrome['section']['backHref'] !== null) {
            $links[] = $chrome['section']['backHref'];
        }

        foreach ($chrome['section']['rows'] as $row) {
            foreach ($row['items'] as $item) {
                $links[] = $item['href'];
            }
        }

        if ($chrome['section']['foot'] !== null) {
            $links[] = $chrome['section']['foot']['href'];
        }

        // ⚠️ NULL ON THIS PAGE TODAY — `Chrome::picker()` only ever answers
        // for the 'workspace' section — but read rather than assumed, so a
        // picker `/account` ever grows is not a silent gap in this sweep.
        if ($chrome['section']['picker'] !== null) {
            $links[] = $chrome['section']['picker']['action'];
        }

        foreach ($chrome['bar']['subnav'] as $tab) {
            $links[] = $tab['href'];
        }

        $links[] = $chrome['user']['urls']['profile']['href'];

        if ($chrome['user']['urls']['security'] !== null) {
            $links[] = $chrome['user']['urls']['security']['href'];
        }

        $links[] = $chrome['user']['urls']['appearance']['href'];

        if ($chrome['banner'] !== null) {
            $links[] = $chrome['banner']['linkHref'];
        }

        // The three writes — language, theme, sign out — matched against
        // POST, the way the old scan matched a `<form method="POST">`.
        $forms = [
            $chrome['user']['urls']['language'],
            $chrome['user']['urls']['theme'],
            $chrome['user']['urls']['logout'],
        ];

        $this->assertNotEmpty($links, 'The page carries no links at all.');
        $this->assertNotEmpty($forms, 'The page carries no forms at all.');

        $dead = [];

        foreach (array_unique($links) as $href) {
            if (!$this->isServed($href, 'GET')) {
                $dead[] = 'GET ' . $href;
            }
        }

        foreach (array_unique($forms) as $action) {
            if (!$this->isServed($action, 'POST')) {
                $dead[] = 'POST ' . $action;
            }
        }

        $this->assertSame([], $dead, "Nothing serves:\n" . implode("\n", $dead));
    }

    /**
     * ⚠️ MATCHED AGAINST THE COLLECTION, NOT REQUESTED. A real request would
     * run `RouteByHost` and answer 302 for anything on the wrong host, which
     * says nothing about whether a route exists.
     *
     * @param string $path
     * @param string $method
     * @return bool
     */
    private function isServed(string $path, string $method): bool
    {
        try {
            Route::getRoutes()->match(Request::create($path, $method));

            return true;
        } catch (HttpException | UrlGenerationException) {
            return false;
        }
    }
}
