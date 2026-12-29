<?php

namespace SentientOS\Tests\Tasks;

use App\Services\TaskPreferences;
use App\Models\User;
use App\Services\AppearancePreference;
use App\Services\TaskAccessService;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Inertia\Testing\AssertableInertia as Assert;
use Tests\TestCase;

/**
 * The appearance tab: how dense, how bright and how still one reader's screens
 * are, and nobody else's.
 *
 * Three properties worth pinning, because each is a way this could be quietly
 * wrong rather than visibly broken:
 *
 *  1. **Every default is today's screen.** A default that muted colours or
 *     compacted rows would change the product for everybody on the instance the
 *     morning it deployed, with nothing on any screen to explain it.
 *  2. **A view-only admin gets it.** Nothing here changes what anybody else
 *     sees — it does not change what its own reader may see either, only how it
 *     is drawn — so gating it would take "the animation is too much for me"
 *     away from the people most likely to need it.
 *  3. **The classes reach the shell.** The answers are useless unless a view
 *     composer writes them onto every screen the product draws, which is what
 *     the last test here asserts through a real page rather than a unit.
 *
 * Run with:
 *   docker exec -e DB_CONNECTION=sqlite -e DB_DATABASE=:memory: sentient-os-app \
 *     php vendor/bin/phpunit tests/Tasks/AppearanceSettingsScreenTest.php
 */
final class AppearanceSettingsScreenTest extends TestCase
{
    protected function setUp(): void
    {
        parent::setUp();


        $this->buildSchema();

        app(TaskAccessService::class)->flush();
    }

    // -------------------------------------------------------- the defaults

    /**
     * ⚠️ EVERY DEFAULT IS TODAY'S SCREEN, and the failure would be silent in
     * the worst direction: a default of "compact" or "muted" changes the
     * product for everybody the morning it deploys.
     */
    public function test_an_admin_who_never_opened_the_tab_gets_the_usual_look(): void
    {
        $reader = $this->admin('plain', ['module_tasks_view']);

        $answers = app(AppearancePreference::class)->forAdmin((int) $reader->id);

        $this->assertSame(AppearancePreference::DENSITY_COMFORTABLE, $answers['density']);
        $this->assertFalse($answers['mute_colours']);
        $this->assertFalse($answers['reduce_motion']);
        $this->assertSame(AppearancePreference::THEME_SYSTEM, $answers['theme']);
        $this->assertSame(AppearancePreference::defaultAccent(), $answers['accent']);
        $this->assertFalse($answers['chosen']);
        $this->assertSame('', AppearancePreference::bodyClasses($answers));

        // ⚠️ AND NO ATTRIBUTE AT ALL, which is not the same as "system". The
        // generated stylesheet answers an unattributed root with
        // `prefers-color-scheme`; writing `data-theme="system"` would match
        // neither of its selectors and pin this reader to light for ever.
        $this->assertNull(AppearancePreference::themeAttribute($answers));
    }

    // ---------------------------------------------------------- the saving

    public function test_the_four_answers_round_trip(): void
    {
        $reader = $this->admin('chooser', ['module_tasks_view']);

        $this->actingAs($reader)
            ->post('/account/appearance', [
                'density' => AppearancePreference::DENSITY_COMPACT,
                'mute_colours' => '1',
                'reduce_motion' => '1',
                'theme' => AppearancePreference::THEME_DARK,
                'accent' => 'teal',
                'postit_colour' => 'pink',
                'high_contrast' => '1',
                'text_size' => AppearancePreference::TEXT_SIZE_LARGE,
                'pure_black' => '1',
            ])
            ->assertRedirect('/account/appearance');

        $answers = app(AppearancePreference::class)->forAdmin((int) $reader->id);

        $this->assertSame(AppearancePreference::DENSITY_COMPACT, $answers['density']);
        $this->assertTrue($answers['mute_colours']);
        $this->assertTrue($answers['reduce_motion']);
        $this->assertSame(AppearancePreference::THEME_DARK, $answers['theme']);
        $this->assertSame('teal', $answers['accent']);
        $this->assertTrue($answers['high_contrast']);
        $this->assertSame('pink', $answers['postit_colour']);
        $this->assertSame(AppearancePreference::TEXT_SIZE_LARGE, $answers['text_size']);
        $this->assertTrue($answers['pure_black']);
        $this->assertTrue($answers['chosen']);
    }

    public function test_a_postit_colour_the_series_does_not_carry_is_refused(): void
    {
        $reader = $this->admin('postitinventive', ['module_tasks_view']);

        $this->actingAs($reader)
            ->post('/account/appearance', [
                'density' => AppearancePreference::DENSITY_COMFORTABLE,
                'theme' => AppearancePreference::THEME_SYSTEM,
                'accent' => AppearancePreference::defaultAccent(),
                'postit_colour' => 'chartreuse',
            ])
            ->assertSessionHasErrors('postit_colour');

        $this->assertFalse(app(AppearancePreference::class)->forAdmin((int) $reader->id)['chosen']);
    }

    /**
     * ⚠️ ABSENT, NOT REFUSED — the field is `sometimes`, and the controller
     * falls back to what is already held, exactly as the API endpoint does
     * for every field it accepts.
     */
    public function test_a_save_missing_postit_colour_leaves_it_alone(): void
    {
        $reader = $this->admin('postitabsent', ['module_tasks_view']);

        app(AppearancePreference::class)->remember(
            (int) $reader->id,
            AppearancePreference::DENSITY_COMFORTABLE,
            false,
            false,
            AppearancePreference::THEME_SYSTEM,
            AppearancePreference::defaultAccent(),
            false,
            'pink'
        );

        $this->actingAs($reader)
            ->post('/account/appearance', [
                'density' => AppearancePreference::DENSITY_COMPACT,
                'theme' => AppearancePreference::THEME_SYSTEM,
                'accent' => AppearancePreference::defaultAccent(),
            ])
            ->assertRedirect('/account/appearance');

        $this->assertSame('pink', app(AppearancePreference::class)->forAdmin((int) $reader->id)['postit_colour']);
    }

    /** Same shape as {@see test_a_save_missing_postit_colour_leaves_it_alone}. */
    public function test_a_save_missing_pure_black_leaves_it_alone(): void
    {
        $reader = $this->admin('blackabsent', ['module_tasks_view']);

        app(AppearancePreference::class)->remember(
            (int) $reader->id,
            AppearancePreference::DENSITY_COMFORTABLE,
            false,
            false,
            AppearancePreference::THEME_SYSTEM,
            AppearancePreference::defaultAccent(),
            false,
            AppearancePreference::defaultPostitColour(),
            AppearancePreference::TEXT_SIZE_DEFAULT,
            true
        );

        $this->actingAs($reader)
            ->post('/account/appearance', [
                'density' => AppearancePreference::DENSITY_COMPACT,
                'theme' => AppearancePreference::THEME_SYSTEM,
                'accent' => AppearancePreference::defaultAccent(),
            ])
            ->assertRedirect('/account/appearance');

        $this->assertTrue(app(AppearancePreference::class)->forAdmin((int) $reader->id)['pure_black']);
    }

    /**
     * ⚠️ THE ACCOUNT-MENU THEME ROW KNOWS ONE THING — see
     * `AppearanceSettingsController::theme()`'s own docblock: "one answer in,
     * five answers written". `high_contrast` has to be read back from the
     * stored answers and re-saved unchanged, exactly as density, the two
     * switches and the accent already are — a save that forgot it would turn
     * high contrast off for anybody who ever flips the theme from the avatar
     * menu.
     */
    public function test_flipping_the_theme_from_the_menu_leaves_high_contrast_alone(): void
    {
        $reader = $this->admin('menuflip', ['module_tasks_view']);

        app(AppearancePreference::class)->remember(
            (int) $reader->id,
            AppearancePreference::DENSITY_COMFORTABLE,
            false,
            false,
            AppearancePreference::THEME_LIGHT,
            AppearancePreference::defaultAccent(),
            true,
            AppearancePreference::defaultPostitColour(),
            AppearancePreference::TEXT_SIZE_LARGE,
            true
        );

        $this->actingAs($reader)
            ->post('/account/appearance/theme', ['theme' => AppearancePreference::THEME_DARK])
            ->assertRedirect();

        $answers = app(AppearancePreference::class)->forAdmin((int) $reader->id);

        $this->assertSame(AppearancePreference::THEME_DARK, $answers['theme']);
        $this->assertTrue($answers['high_contrast']);
        $this->assertSame(AppearancePreference::TEXT_SIZE_LARGE, $answers['text_size']);
        $this->assertTrue($answers['pure_black']);
    }

    /**
     * ⚠️ AN UNTICKED BOX POSTS NOTHING AT ALL, so absence has to read as off —
     * the only reading that lets a switch be turned back off.
     */
    public function test_absent_switches_read_as_off(): void
    {
        $reader = $this->admin('untick', ['module_tasks_view']);
        $preference = app(AppearancePreference::class);

        $this->actingAs($reader)->post('/account/appearance', [
            'density' => AppearancePreference::DENSITY_COMPACT,
            'mute_colours' => '1',
            'reduce_motion' => '1',
            'theme' => AppearancePreference::THEME_SYSTEM,
            'accent' => AppearancePreference::defaultAccent(),
            'postit_colour' => AppearancePreference::defaultPostitColour(),
        ]);

        $this->actingAs($reader)->post('/account/appearance', [
            'density' => AppearancePreference::DENSITY_COMFORTABLE,
            'theme' => AppearancePreference::THEME_SYSTEM,
            'accent' => AppearancePreference::defaultAccent(),
            'postit_colour' => AppearancePreference::defaultPostitColour(),
        ]);

        $answers = $preference->forAdmin((int) $reader->id);

        $this->assertFalse($answers['mute_colours']);
        $this->assertFalse($answers['reduce_motion']);
    }

    /**
     * ⚠️ THE DENSITY IS `required`, unlike the two switches, because it is a
     * pair of radios and one of them is always on. An absent density is not a
     * reader choosing nothing; it is something other than this form posting.
     */
    public function test_a_density_the_screen_does_not_offer_is_refused(): void
    {
        $reader = $this->admin('inventive', ['module_tasks_view']);

        $this->actingAs($reader)
            ->post('/account/appearance', [
                'density' => 'microscopic',
                'theme' => AppearancePreference::THEME_SYSTEM,
                'accent' => AppearancePreference::defaultAccent(),
                'postit_colour' => AppearancePreference::defaultPostitColour(),
            ])
            ->assertSessionHasErrors('density');

        $this->actingAs($reader)
            ->post('/account/appearance', [])
            ->assertSessionHasErrors('density');

        $this->assertFalse(app(AppearancePreference::class)->forAdmin((int) $reader->id)['chosen']);
    }

    /**
     * ⚠️ THE SERVICE REFUSES IT AGAIN, and this is the half no form can reach:
     * a console, a migration or a hand-edited row can put anything in that
     * column, and a density nothing has a rule for would be a body class that
     * exists in no stylesheet.
     */
    public function test_a_stored_density_nobody_can_draw_falls_back(): void
    {
        $reader = $this->admin('garbled', ['module_tasks_view']);

        // ⚠️ EVERY CASE IS VALID JSON, BECAUSE THE COLUMN IS `jsonb`. The list
        // held `not json` and an empty string — shapes `admin_settings` accepted
        // as text and `preferences.value` refuses outright (22P02), so the loop
        // died on its own arrangement rather than on the density. What the
        // screen has to survive is a stored answer it cannot draw, and a
        // document of the wrong shape is exactly that.
        foreach (['{"density":"tiny"}', '{"density":null}', '"not a matrix"', '[]', 'null'] as $stored) {
            DB::table(TaskPreferences::TABLE)->updateOrInsert(
                ['user_id' => (int) $reader->id, 'key' => AppearancePreference::SETTING_KEY],
                ['value' => $stored]
            );

            $answers = (new AppearancePreference())->forAdmin((int) $reader->id);

            $this->assertSame(
                AppearancePreference::DENSITY_COMFORTABLE,
                $answers['density'],
                sprintf('%s was drawn as something else.', var_export($stored, true))
            );
        }
    }

    /**
     * ⚠️ A ROW THAT WOULD NOT PARSE IS "NEVER CHOSEN", not "chosen and empty".
     * The tab draws a different sentence for the two, and telling somebody they
     * picked this look when the row was rubbish sends them hunting for a
     * control they never touched.
     */
    public function test_rubbish_reads_as_never_chosen(): void
    {
        $reader = $this->admin('rubbish', ['module_tasks_view']);

        DB::table(TaskPreferences::TABLE)->insert([
            'user_id' => (int) $reader->id,
            'key' => AppearancePreference::SETTING_KEY,
            // ⚠️ VALID JSON OF THE WRONG SHAPE, where this said `not json at
            // all`. The column is `jsonb` now and refuses a bare word outright,
            // so "a hand-edited value nothing can be copied from" is expressed
            // as a document the reader cannot make sense of rather than as one
            // the database cannot store.
            'value' => json_encode('not a settings matrix'),
        ]);

        $this->assertFalse((new AppearancePreference())->forAdmin((int) $reader->id)['chosen']);
    }

    public function test_the_reset_puts_the_reader_back_on_the_usual_look(): void
    {
        $reader = $this->admin('undo', ['module_tasks_view']);

        $this->actingAs($reader)->post('/account/appearance', [
            'density' => AppearancePreference::DENSITY_COMPACT,
            'reduce_motion' => '1',
            'theme' => AppearancePreference::THEME_DARK,
            'accent' => AppearancePreference::defaultAccent(),
            'postit_colour' => AppearancePreference::defaultPostitColour(),
        ]);

        $this->actingAs($reader)
            ->post('/account/appearance/reset')
            ->assertRedirect('/account/appearance');

        $answers = app(AppearancePreference::class)->forAdmin((int) $reader->id);

        $this->assertFalse($answers['chosen']);
        $this->assertSame(AppearancePreference::DENSITY_COMFORTABLE, $answers['density']);
        $this->assertSame(0, DB::table(TaskPreferences::TABLE)
            ->where('key', AppearancePreference::SETTING_KEY)
            ->count());
    }

    // ---------------------------------------------------------- the classes

    public function test_each_answer_puts_its_own_class_on_the_shell(): void
    {
        $this->assertSame('tasks-compact', AppearancePreference::bodyClasses([
            'density' => AppearancePreference::DENSITY_COMPACT,
            'mute_colours' => false,
            'reduce_motion' => false,
        ]));

        $this->assertSame('tasks-mute-colours tasks-reduce-motion', AppearancePreference::bodyClasses([
            'density' => AppearancePreference::DENSITY_COMFORTABLE,
            'mute_colours' => true,
            'reduce_motion' => true,
        ]));
    }

    /**
     * ⚠️ THROUGH A REAL PAGE, because the composer is what carries this to two
     * dozen views and a unit test of `bodyClasses()` would pass just as happily
     * on a product where nothing ever wrote them onto the shell.
     *
     * ⚠️ AND IT ASSERTS `tasks-page` SURVIVES. The composer APPENDS; overwriting
     * `$bodyClass` would take the product's own styling off every screen for
     * anybody who had set a preference — a far bigger failure than the feature
     * not working.
     */
    public function test_the_shell_wears_the_answers_on_an_ordinary_screen(): void
    {
        $reader = $this->admin('dressed', ['module_tasks_view']);

        app(AppearancePreference::class)->remember(
            (int) $reader->id,
            AppearancePreference::DENSITY_COMPACT,
            true,
            true,
            AppearancePreference::THEME_SYSTEM
        );

        $html = (string) $this->actingAs($reader)
            ->get('/account/appearance')
            ->assertStatus(200)
            ->getContent();

        foreach (['tasks-page', 'tasks-compact', 'tasks-mute-colours', 'tasks-reduce-motion'] as $class) {
            $this->assertStringContainsString($class, $html, $class . ' never reached the shell.');
        }
    }

    /**
     * ⚠️ AND A READER WHO HAS CHOSEN NOTHING GETS NOTHING APPENDED, which is
     * nearly everybody. Stated because an empty preference that still wrote a
     * class would put every reader on a code path only some of them asked for.
     */
    public function test_a_reader_who_has_chosen_nothing_dresses_the_shell_in_nothing(): void
    {
        $reader = $this->admin('bare', ['module_tasks_view']);

        $html = (string) $this->actingAs($reader)
            ->get('/account/appearance')
            ->assertStatus(200)
            ->getContent();

        // ⚠️ THE BODY'S OWN CLASS LIST, PULLED OUT AND SPLIT. The assertion
        // here used to be `assertStringNotContainsString('body class="' . $class)`,
        // which could not fail: the composer APPENDS, so the class it guards
        // against never lands first in the attribute and the searched-for
        // string never occurs. It passed whether or not the guard worked.
        $this->assertSame(1, preg_match('/<body[^>]*\sclass="([^"]*)"/', $html, $found));

        $worn = preg_split('/\s+/', trim($found[1]), -1, PREG_SPLIT_NO_EMPTY);

        foreach (AppearancePreference::CLASSES as $class) {
            $this->assertNotContains($class, $worn, $class . ' was worn by a reader who chose nothing.');
        }

        $this->assertContains('tasks-page', $worn);
    }

    // ------------------------------------------------------------ the theme

    /**
     * ⚠️ "SYSTEM" IS THE ABSENCE OF THE ATTRIBUTE, and the other two are the
     * attribute. Asserted on the class rather than only through a page,
     * because this is the one function the layout, the settings modal's
     * JavaScript and the save's JSON answer all read.
     */
    public function test_only_an_explicit_choice_becomes_an_attribute(): void
    {
        $this->assertNull(AppearancePreference::themeAttribute(['theme' => AppearancePreference::THEME_SYSTEM]));
        $this->assertNull(AppearancePreference::themeAttribute([]));
        $this->assertNull(AppearancePreference::themeAttribute(['theme' => 'midnight']));
        $this->assertSame('light', AppearancePreference::themeAttribute(['theme' => AppearancePreference::THEME_LIGHT]));
        $this->assertSame('dark', AppearancePreference::themeAttribute(['theme' => AppearancePreference::THEME_DARK]));
    }

    public function test_a_theme_the_screen_does_not_offer_is_refused(): void
    {
        $reader = $this->admin('midnight', ['module_tasks_view']);

        $this->actingAs($reader)
            ->post('/account/appearance', [
                'density' => AppearancePreference::DENSITY_COMFORTABLE,
                'theme' => 'midnight',
                'accent' => AppearancePreference::defaultAccent(),
                'postit_colour' => AppearancePreference::defaultPostitColour(),
            ])
            ->assertSessionHasErrors('theme');

        $this->assertFalse(app(AppearancePreference::class)->forAdmin((int) $reader->id)['chosen']);
    }

    /**
     * ⚠️ A STORED THEME NOTHING CAN DRAW FALLS BACK TO `system`, the same way a
     * stored density does — and the fallback matters more here, because an
     * unrecognised value written onto `<html>` would match neither selector in
     * tokens.css and leave the reader on light with a control that says
     * otherwise.
     */
    public function test_a_stored_theme_nobody_can_draw_falls_back(): void
    {
        $reader = $this->admin('garbledtheme', ['module_tasks_view']);

        foreach (['{"theme":"midnight"}', '{"theme":null}', '{"theme":true}', '[]'] as $stored) {
            DB::table(TaskPreferences::TABLE)->updateOrInsert(
                ['user_id' => (int) $reader->id, 'key' => AppearancePreference::SETTING_KEY],
                ['value' => $stored]
            );

            $answers = (new AppearancePreference())->forAdmin((int) $reader->id);

            $this->assertSame(AppearancePreference::THEME_SYSTEM, $answers['theme'], $stored);
            $this->assertNull(AppearancePreference::themeAttribute($answers));
        }
    }

    /**
     * ⚠️ ON `<html>`, NOT ON `<body>`, and that is the whole reason this is not
     * a fourth body class: `color-scheme` counts only on the root, and the
     * root's background is painted before `<body>` exists.
     */
    public function test_a_chosen_theme_reaches_the_root_element(): void
    {
        $reader = $this->admin('nightowl', ['module_tasks_view']);

        app(AppearancePreference::class)->remember(
            (int) $reader->id,
            AppearancePreference::DENSITY_COMFORTABLE,
            false,
            false,
            AppearancePreference::THEME_DARK
        );

        $html = (string) $this->actingAs($reader)->get('/account/appearance')->assertStatus(200)->getContent();

        $this->assertSame(1, preg_match('/<html[^>]*>/', $html, $tag));
        $this->assertStringContainsString('data-theme="dark"', $tag[0]);
    }

    // -------------------------------------------------------- the contrast

    /**
     * ⚠️ SAME SHAPE AS `themeAttribute()`: absence is "standard" and needs no
     * attribute, because `:root` already is the standard map.
     */
    public function test_only_high_contrast_becomes_an_attribute(): void
    {
        $this->assertNull(AppearancePreference::contrastAttribute([]));
        $this->assertNull(AppearancePreference::contrastAttribute(['high_contrast' => false]));
        $this->assertSame('high', AppearancePreference::contrastAttribute(['high_contrast' => true]));
    }

    public function test_a_chosen_high_contrast_reaches_the_root_element(): void
    {
        $reader = $this->admin('contrastreader', ['module_tasks_view']);

        app(AppearancePreference::class)->remember(
            (int) $reader->id,
            AppearancePreference::DENSITY_COMFORTABLE,
            false,
            false,
            AppearancePreference::THEME_SYSTEM,
            AppearancePreference::defaultAccent(),
            true
        );

        $html = (string) $this->actingAs($reader)->get('/account/appearance')->assertStatus(200)->getContent();

        $this->assertSame(1, preg_match('/<html[^>]*>/', $html, $tag));
        $this->assertStringContainsString('data-contrast="high"', $tag[0]);
    }

    // ------------------------------------------------------- pure black

    /**
     * ⚠️ `true` OR `null`, NEVER A STRING — unlike `contrastAttribute()`'s
     * `'high'`. `data-black` carries no value to choose between.
     */
    public function test_only_pure_black_becomes_an_attribute(): void
    {
        $this->assertNull(AppearancePreference::blackAttribute([]));
        $this->assertNull(AppearancePreference::blackAttribute(['pure_black' => false]));
        $this->assertTrue(AppearancePreference::blackAttribute(['pure_black' => true]));
    }

    public function test_a_chosen_pure_black_reaches_the_root_element(): void
    {
        $reader = $this->admin('blackreader', ['module_tasks_view']);

        app(AppearancePreference::class)->remember(
            (int) $reader->id,
            AppearancePreference::DENSITY_COMFORTABLE,
            false,
            false,
            AppearancePreference::THEME_SYSTEM,
            AppearancePreference::defaultAccent(),
            false,
            AppearancePreference::defaultPostitColour(),
            AppearancePreference::TEXT_SIZE_DEFAULT,
            true
        );

        $html = (string) $this->actingAs($reader)->get('/account/appearance')->assertStatus(200)->getContent();

        $this->assertSame(1, preg_match('/<html[^>]*>/', $html, $tag));
        $this->assertStringContainsString('data-black', $tag[0]);
    }

    /** Same shape as {@see test_a_reader_with_standard_contrast_gets_no_attribute}. */
    public function test_a_reader_with_pure_black_off_gets_no_attribute(): void
    {
        $reader = $this->admin('noblack', ['module_tasks_view']);

        $html = (string) $this->actingAs($reader)->get('/account/appearance')->assertStatus(200)->getContent();

        $this->assertSame(1, preg_match('/<html[^>]*>/', $html, $tag));
        $this->assertStringNotContainsString('data-black', $tag[0]);
    }

    /**
     * ⚠️ THE BROWSER CHROME FOLLOWS `data-black` TOO — see the layout's own
     * comment on `$darkMetaPaper`. Without this, a reader with pure black on
     * gets a `#10131a` address bar over a `#000000` page.
     */
    public function test_the_meta_theme_color_is_pure_black_when_the_switch_is_on(): void
    {
        $reader = $this->admin('blackmeta', ['module_tasks_view']);

        app(AppearancePreference::class)->remember(
            (int) $reader->id,
            AppearancePreference::DENSITY_COMFORTABLE,
            false,
            false,
            AppearancePreference::THEME_SYSTEM,
            AppearancePreference::defaultAccent(),
            false,
            AppearancePreference::defaultPostitColour(),
            AppearancePreference::TEXT_SIZE_DEFAULT,
            true
        );

        $html = (string) $this->actingAs($reader)->get('/account/appearance')->assertStatus(200)->getContent();

        $this->assertStringContainsString(
            'media="(prefers-color-scheme: dark)" content="' . config('theme.dark-black.paper') . '"',
            $html
        );
        $this->assertStringNotContainsString(
            'media="(prefers-color-scheme: dark)" content="' . config('theme.dark.paper') . '"',
            $html
        );
    }

    /** Same page, pure black off: today's ordinary dark paper, unchanged. */
    public function test_the_meta_theme_color_is_the_ordinary_dark_paper_when_the_switch_is_off(): void
    {
        $reader = $this->admin('nonblackmeta', ['module_tasks_view']);

        $html = (string) $this->actingAs($reader)->get('/account/appearance')->assertStatus(200)->getContent();

        $this->assertStringContainsString(
            'media="(prefers-color-scheme: dark)" content="' . config('theme.dark.paper') . '"',
            $html
        );
    }

    // ------------------------------------------------------- the text size

    /** Same shape again: `default` is the absence of the attribute. */
    public function test_only_a_non_default_text_size_becomes_an_attribute(): void
    {
        $this->assertNull(AppearancePreference::textSizeAttribute([]));
        $this->assertNull(AppearancePreference::textSizeAttribute(['text_size' => AppearancePreference::TEXT_SIZE_DEFAULT]));
        $this->assertSame(
            AppearancePreference::TEXT_SIZE_LARGE,
            AppearancePreference::textSizeAttribute(['text_size' => AppearancePreference::TEXT_SIZE_LARGE])
        );
    }

    public function test_a_chosen_text_size_reaches_the_root_element(): void
    {
        $reader = $this->admin('textsizereader', ['module_tasks_view']);

        app(AppearancePreference::class)->remember(
            (int) $reader->id,
            AppearancePreference::DENSITY_COMFORTABLE,
            false,
            false,
            AppearancePreference::THEME_SYSTEM,
            AppearancePreference::defaultAccent(),
            false,
            AppearancePreference::defaultPostitColour(),
            AppearancePreference::TEXT_SIZE_SMALL
        );

        $html = (string) $this->actingAs($reader)->get('/account/appearance')->assertStatus(200)->getContent();

        $this->assertSame(1, preg_match('/<html[^>]*>/', $html, $tag));
        $this->assertStringContainsString('data-text-size="small"', $tag[0]);
    }

    public function test_a_reader_with_standard_contrast_gets_no_attribute(): void
    {
        $reader = $this->admin('standardcontrast', ['module_tasks_view']);

        $html = (string) $this->actingAs($reader)->get('/account/appearance')->assertStatus(200)->getContent();

        $this->assertSame(1, preg_match('/<html[^>]*>/', $html, $tag));
        $this->assertStringNotContainsString('data-contrast', $tag[0]);
    }

    public function test_a_reader_on_system_gets_no_attribute_to_pin_them(): void
    {
        $reader = $this->admin('followsos', ['module_tasks_view']);

        $html = (string) $this->actingAs($reader)->get('/account/appearance')->assertStatus(200)->getContent();

        $this->assertSame(1, preg_match('/<html[^>]*>/', $html, $tag));
        $this->assertStringNotContainsString('data-theme', $tag[0]);

        // ⚠️ AND THE BROWSER CHROME IS ASKED THE SAME QUESTION THE SAME WAY. A
        // single unconditional `theme-color` is what this used to emit, and it
        // is the line that leaves a dark phone with an indigo bar over a dark
        // page.
        $this->assertStringContainsString('media="(prefers-color-scheme: dark)"', $html);
    }

    /**
     * ⚠️ UIKIT'S OWN GREY MUST NOT BE ON THE ELEMENT THE THEME OWNS.
     * `uk-background-muted` beat `--paper` on every page in the product, which
     * is invisible for exactly as long as the two agree.
     */
    public function test_the_body_does_not_wear_uikits_own_background(): void
    {
        $reader = $this->admin('nogrey', ['module_tasks_view']);

        $html = (string) $this->actingAs($reader)->get('/account/appearance')->assertStatus(200)->getContent();

        $this->assertSame(1, preg_match('/<body[^>]*\sclass="([^"]*)"/', $html, $found));
        $this->assertStringNotContainsString('uk-background-muted', $found[1]);
    }

    // ----------------------------------------------------------- the accent

    /**
     * ⚠️ THE DEFAULT ACCENT IS THE ABSENCE OF THE ATTRIBUTE, exactly as
     * "system" is: `:root` already declares it, so the commonest reader's page
     * carries nothing extra and matches no extra block.
     */
    public function test_only_a_non_default_accent_becomes_an_attribute(): void
    {
        $default = AppearancePreference::defaultAccent();

        $this->assertNull(AppearancePreference::accentAttribute(['accent' => $default]));
        $this->assertNull(AppearancePreference::accentAttribute([]));
        $this->assertNull(AppearancePreference::accentAttribute(['accent' => 'chartreuse']));
        $this->assertSame('teal', AppearancePreference::accentAttribute(['accent' => 'teal']));
    }

    public function test_an_accent_the_series_does_not_carry_is_refused(): void
    {
        $reader = $this->admin('chartreuse', ['module_tasks_view']);

        $this->actingAs($reader)
            ->post('/account/appearance', [
                'density' => AppearancePreference::DENSITY_COMFORTABLE,
                'theme' => AppearancePreference::THEME_SYSTEM,
                'accent' => 'chartreuse',
                'postit_colour' => AppearancePreference::defaultPostitColour(),
            ])
            ->assertSessionHasErrors('accent');

        $this->assertFalse(app(AppearancePreference::class)->forAdmin((int) $reader->id)['chosen']);
    }

    public function test_a_chosen_accent_reaches_the_root_element(): void
    {
        $reader = $this->admin('tealer', ['module_tasks_view']);

        app(AppearancePreference::class)->remember(
            (int) $reader->id,
            AppearancePreference::DENSITY_COMFORTABLE,
            false,
            false,
            AppearancePreference::THEME_SYSTEM,
            'teal'
        );

        $html = (string) $this->actingAs($reader)->get('/account/appearance')->assertStatus(200)->getContent();

        $this->assertSame(1, preg_match('/<html[^>]*>/s', $html, $tag));
        $this->assertStringContainsString('data-accent="teal"', $tag[0]);
    }

    /**
     * ⚠️ REWRITTEN FOR REACT (batch 4): the live preview
     * (`resources/js/web/settings/appearancePreview.ts`) reads the
     * `defaultAccent` PROP now, not a `data-default-accent` HTML attribute —
     * Tier A draws no such attribute at all. The vanilla modal's own
     * `?panel=1` fragment is gone with the flip that deleted it.
     */
    public function test_the_panel_tells_the_script_which_accent_is_the_default(): void
    {
        $reader = $this->admin('previewer', ['module_tasks_view']);

        $this->actingAs($reader)
            ->get('/account/appearance')
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page
                ->component('Account/Appearance')
                ->where('defaultAccent', AppearancePreference::defaultAccent()));
    }

    /**
     * ⚠️ THE DEFAULT IS MARKED, AND IT IS ONE OF THE EIGHT. A ninth option
     * called "Default" would put the same colour on screen twice and ask the
     * reader to choose between two identical swatches. Picking the marked one
     * IS clearing the accent — it stores the default, and `accentAttribute()`
     * then writes nothing at all.
     *
     * ⚠️ REWRITTEN FOR REACT (batch 4): `resources/js/ui/system/Choice.tsx`
     * (shared, not this batch's own) draws one line of text per option, with
     * no separate tag element for the Blade's `<span class="tasks-accent-
     * tag">` — the default is marked by `accents[].isDefault` instead
     * (`AppearanceSettingsController::show()`), and by the word appended to
     * that option's own label. The `?panel=1` fragment that once carried the
     * old markup is gone with the flip that deleted it.
     */
    public function test_the_default_accent_is_marked_as_the_way_back(): void
    {
        $reader = $this->admin('marker', ['module_tasks_view']);
        $default = AppearancePreference::defaultAccent();

        $accents = $this->actingAs($reader)
            ->get('/account/appearance')
            ->assertOk()
            ->inertiaProps('accents');

        $defaultEntries = array_values(array_filter(
            $accents,
            static fn (array $accent): bool => $accent['isDefault'] === true
        ));

        $this->assertCount(1, $defaultEntries, 'exactly one accent is marked default');
        $this->assertSame($default, $defaultEntries[0]['value'], 'the default swatch must wear the mark, and only it');
        $this->assertStringContainsString(
            __('app.appearance_accent_default'),
            $defaultEntries[0]['label'],
            'the default accent names itself as the way back'
        );

        // And choosing it is the same state as never having chosen.
        $this->assertNull(AppearancePreference::accentAttribute(['accent' => $default]));
    }

    /** `postits` is the same "one list", same swatch shape and same mark. */
    public function test_the_default_postit_colour_is_marked_and_names_every_colour(): void
    {
        $reader = $this->admin('postitmarker', ['module_tasks_view']);

        $postits = $this->actingAs($reader)
            ->get('/account/appearance')
            ->assertOk()
            ->inertiaProps('postits');

        $this->assertSame(AppearancePreference::postitColours(), array_column($postits, 'value'));

        $defaultEntries = array_values(array_filter(
            $postits,
            static fn (array $postit): bool => $postit['isDefault'] === true
        ));

        $this->assertCount(1, $defaultEntries);
        $this->assertSame(AppearancePreference::defaultPostitColour(), $defaultEntries[0]['value']);
        $this->assertNotSame('', $defaultEntries[0]['hex']);
    }

    // -------------------------------------------------- the React transport

    /**
     * ⚠️ THE JSON BRANCH AND THE PAGE CARRY THE SAME PAYLOAD — the trait's
     * own long-standing promise, never checked until now (dev-docs/2026-09-05-
     * react-settings-dialog.md §6).
     *
     * ⚠️ NOTHING EXCLUDED FROM THE CONTROLLER'S OWN `$props` — `title`,
     * `url`, `bodyClass` and `flash` are compared too, because
     * `AppearanceSettingsController::show()` puts them straight into `$props`
     * rather than adding them only to the Inertia branch. What IS excluded
     * is everything `HandleInertiaRequests::share()` adds to every Inertia
     * visit and `response()->json($props)` never reaches at all — `chrome`,
     * `reader`, `locale`, `errors`, the dialog's own `settings` — so the
     * comparison is `Arr::only($pageProps, array_keys($json))`, not the
     * page's whole prop bag.
     */
    public function test_the_dialogs_json_and_the_pages_props_are_the_same_payload(): void
    {
        $reader = $this->admin('parity', ['module_tasks_view']);

        $pageProps = $this->actingAs($reader)
            ->get('/account/appearance')
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page->component('Account/Appearance'))
            ->inertiaProps();

        $json = $this->actingAs($reader)
            ->withHeaders(['X-Tasks-Panel' => '1'])
            ->getJson('/account/appearance')
            ->assertOk()
            ->json();

        $this->assertNotSame([], $json, 'an empty payload would make every claim below vacuous');

        $this->assertSame($json, \Illuminate\Support\Arr::only($pageProps, array_keys($json)));
    }

    public function test_the_dialog_answers_json_with_every_field_the_view_needs(): void
    {
        $reader = $this->admin('dialoguser', ['module_tasks_view']);

        $this->actingAs($reader)
            ->withHeaders(['X-Tasks-Panel' => '1'])
            ->getJson('/account/appearance')
            ->assertOk()
            ->assertJsonStructure([
                'values' => ['theme', 'accent', 'density', 'mute_colours', 'reduce_motion', 'high_contrast', 'postit_colour', 'text_size', 'pure_black'],
                'chosen',
                'defaultAccent',
                'themes',
                'accents',
                'postits',
                'densities',
                'textSizes',
                'labels',
                'title',
                'url',
                'bodyClass',
                'flash',
            ]);
    }

    public function test_a_write_from_the_dialog_answers_ok_message_and_status(): void
    {
        $reader = $this->admin('dialogsave', ['module_tasks_view']);

        $this->actingAs($reader)
            ->withHeaders(['X-Tasks-Panel' => '1'])
            ->post('/account/appearance', [
                'density' => AppearancePreference::DENSITY_COMPACT,
                'theme' => AppearancePreference::THEME_DARK,
                'accent' => AppearancePreference::defaultAccent(),
                'postit_colour' => AppearancePreference::defaultPostitColour(),
            ])
            ->assertOk()
            ->assertJsonStructure(['ok', 'message', 'status', 'shell' => ['classes', 'managed', 'theme', 'accent', 'contrast', 'textSize', 'black']])
            ->assertJson(['ok' => true]);
    }

    public function test_the_shell_answer_carries_text_size_only_when_it_is_not_default(): void
    {
        $reader = $this->admin('shelltextsize', ['module_tasks_view']);

        $default = $this->actingAs($reader)
            ->withHeaders(['X-Tasks-Panel' => '1'])
            ->post('/account/appearance', [
                'density' => AppearancePreference::DENSITY_COMFORTABLE,
                'theme' => AppearancePreference::THEME_SYSTEM,
                'accent' => AppearancePreference::defaultAccent(),
                'postit_colour' => AppearancePreference::defaultPostitColour(),
                'text_size' => AppearancePreference::TEXT_SIZE_DEFAULT,
            ])
            ->assertOk()
            ->json();

        $this->assertNull($default['shell']['textSize']);

        $large = $this->actingAs($reader)
            ->withHeaders(['X-Tasks-Panel' => '1'])
            ->post('/account/appearance', [
                'density' => AppearancePreference::DENSITY_COMFORTABLE,
                'theme' => AppearancePreference::THEME_SYSTEM,
                'accent' => AppearancePreference::defaultAccent(),
                'postit_colour' => AppearancePreference::defaultPostitColour(),
                'text_size' => AppearancePreference::TEXT_SIZE_LARGE,
            ])
            ->assertOk()
            ->json();

        $this->assertSame(AppearancePreference::TEXT_SIZE_LARGE, $large['shell']['textSize']);
    }

    public function test_it_refuses_a_text_size_that_is_not_one(): void
    {
        $reader = $this->admin('badtextsize', ['module_tasks_view']);

        $this->actingAs($reader)
            ->post('/account/appearance', [
                'density' => AppearancePreference::DENSITY_COMFORTABLE,
                'theme' => AppearancePreference::THEME_SYSTEM,
                'accent' => AppearancePreference::defaultAccent(),
                'postit_colour' => AppearancePreference::defaultPostitColour(),
                'text_size' => 'huge',
            ])
            ->assertSessionHasErrors('text_size');
    }

    public function test_the_shell_answer_carries_contrast_only_when_it_is_on(): void
    {
        $reader = $this->admin('shellcontrast', ['module_tasks_view']);

        $off = $this->actingAs($reader)
            ->withHeaders(['X-Tasks-Panel' => '1'])
            ->post('/account/appearance', [
                'density' => AppearancePreference::DENSITY_COMFORTABLE,
                'theme' => AppearancePreference::THEME_SYSTEM,
                'accent' => AppearancePreference::defaultAccent(),
                'postit_colour' => AppearancePreference::defaultPostitColour(),
            ])
            ->assertOk()
            ->json();

        $this->assertNull($off['shell']['contrast']);

        $on = $this->actingAs($reader)
            ->withHeaders(['X-Tasks-Panel' => '1'])
            ->post('/account/appearance', [
                'density' => AppearancePreference::DENSITY_COMFORTABLE,
                'theme' => AppearancePreference::THEME_SYSTEM,
                'accent' => AppearancePreference::defaultAccent(),
                'postit_colour' => AppearancePreference::defaultPostitColour(),
                'high_contrast' => '1',
            ])
            ->assertOk()
            ->json();

        $this->assertSame('high', $on['shell']['contrast']);
    }

    /** Same shape as {@see test_the_shell_answer_carries_contrast_only_when_it_is_on}. */
    public function test_the_shell_answer_carries_black_only_when_it_is_on(): void
    {
        $reader = $this->admin('shellblack', ['module_tasks_view']);

        $off = $this->actingAs($reader)
            ->withHeaders(['X-Tasks-Panel' => '1'])
            ->post('/account/appearance', [
                'density' => AppearancePreference::DENSITY_COMFORTABLE,
                'theme' => AppearancePreference::THEME_SYSTEM,
                'accent' => AppearancePreference::defaultAccent(),
                'postit_colour' => AppearancePreference::defaultPostitColour(),
            ])
            ->assertOk()
            ->json();

        $this->assertNull($off['shell']['black']);

        $on = $this->actingAs($reader)
            ->withHeaders(['X-Tasks-Panel' => '1'])
            ->post('/account/appearance', [
                'density' => AppearancePreference::DENSITY_COMFORTABLE,
                'theme' => AppearancePreference::THEME_SYSTEM,
                'accent' => AppearancePreference::defaultAccent(),
                'postit_colour' => AppearancePreference::defaultPostitColour(),
                'pure_black' => '1',
            ])
            ->assertOk()
            ->json();

        $this->assertTrue($on['shell']['black']);
    }

    /**
     * ⚠️ `shell.managed`/`.classes` ARE STRINGS, NOT ARRAYS — this batch's
     * own reconciliation note: `SettingsAnswer.shell`
     * (`resources/js/web/settings/useSettingsForm.ts`) is typed
     * `Record<string, string | null>`, and `resources/js/web/settings/
     * answers.ts`'s `dressShellClasses()` splits on whitespace.
     */
    public function test_the_shell_answers_managed_classes_as_a_string(): void
    {
        $reader = $this->admin('shellstring', ['module_tasks_view']);

        $json = $this->actingAs($reader)
            ->withHeaders(['X-Tasks-Panel' => '1'])
            ->post('/account/appearance', [
                'density' => AppearancePreference::DENSITY_COMPACT,
                'mute_colours' => '1',
                'reduce_motion' => '1',
                'theme' => AppearancePreference::THEME_DARK,
                'accent' => AppearancePreference::defaultAccent(),
                'postit_colour' => AppearancePreference::defaultPostitColour(),
            ])
            ->assertOk()
            ->json();

        $this->assertIsString($json['shell']['managed']);
        $this->assertIsString($json['shell']['classes']);
        $this->assertSame(
            ['tasks-compact', 'tasks-mute-colours', 'tasks-reduce-motion'],
            preg_split('/\s+/', $json['shell']['managed'], -1, PREG_SPLIT_NO_EMPTY)
        );
    }

    public function test_a_refusal_from_the_dialog_answers_422_with_a_field_error(): void
    {
        $reader = $this->admin('dialogrefuse', ['module_tasks_view']);

        $this->actingAs($reader)
            ->withHeaders(['X-Tasks-Panel' => '1'])
            ->postJson('/account/appearance', [
                'density' => 'microscopic',
                'theme' => AppearancePreference::THEME_SYSTEM,
                'accent' => AppearancePreference::defaultAccent(),
                'postit_colour' => AppearancePreference::defaultPostitColour(),
            ])
            ->assertStatus(422)
            ->assertJsonStructure(['success', 'error', 'message', 'errors' => ['density']]);
    }

    /**
     * ⚠️ THE WHOLE-PAYLOAD SECRET CHECK — dev-docs/2026-09-05-react-settings-
     * dialog.md §6. Neither tab this batch owns carries a one-shot secret,
     * but `$user->remember_token` is checked on every tab regardless, because
     * `Inertia::render()`/`response()->json()` would ship it if any handler
     * ever passed a model whole.
     */
    public function test_no_branch_ever_carries_remember_token(): void
    {
        $reader = $this->admin('nosecret', ['module_tasks_view']);
        DB::table('users')->where('id', $reader->id)->update(['remember_token' => 'super-secret-token-value']);

        $pageBody = (string) $this->actingAs($reader)->get('/account/appearance')->assertOk()->getContent();
        $this->assertStringNotContainsString('super-secret-token-value', $pageBody);

        $jsonBody = (string) $this->actingAs($reader)
            ->withHeaders(['X-Tasks-Panel' => '1'])
            ->getJson('/account/appearance')
            ->assertOk()
            ->getContent();
        $this->assertStringNotContainsString('super-secret-token-value', $jsonBody);
    }

    private function buildSchema(): void
    {
        // Nothing to build: the baseline migration owns the schema, and
        // Tests\TestCase runs it once per suite. This method used to
        // assemble the tables by requiring migration files by name.
        \App\Support\Settings::clearCache();
    }

    /**
     * @param string $name
     * @param string[] $permissions
     * @return User
     */
    private function admin(string $name, array $permissions): User
    {
        $id = (int) DB::table('users')->insertGetId([
            'username' => $name,
            'email' => $name . '@example.test',
            'full_name' => ucfirst($name),
        ]);

        // ⚠️ THE MEMBERSHIP IS UNCONDITIONAL, AND THIS LOOPED OVER THE OLD
        // MODULE PERMISSIONS TO WRITE IT. Every entry wrote the same row —
        // `insertOrIgnore`, so two grants meant one membership — and an EMPTY
        // list wrote none at all, which made "an admin with no permissions" a
        // person in no workspace by accident. There is no module gate here
        // (see Tests\Concerns\BuildsTaskSchema::admin(), which says so at
        // length); a fixture that wants somebody outside builds them
        // deliberately.
        DB::table('tenant_users')->insertOrIgnore([
            'tenant_id' => self::TENANT,
            'user_id' => $id,
            'role' => 'member',
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        return User::findOrFail($id);
    }
}
