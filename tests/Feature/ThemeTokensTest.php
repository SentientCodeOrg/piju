<?php

namespace Tests\Feature;

use App\Support\Theme;
use RuntimeException;
use Tests\Support\FindsFiles;
use Tests\UnitTestCase;

/**
 * The palette is decided in ONE place, and it stays that way.
 *
 * ⚠️ THIS IS THE TEST THAT MAKES THE TOKEN LAYER REAL. Everything phase 1 does
 * is undone by one merge adding `background: #fff` to a new rule, and nothing
 * on screen says so — a light-only hard-coded colour looks perfect until the
 * day there is a dark theme for it to ignore. A rule you have to remember is a
 * rule that gets forgotten; this is the arithmetic version.
 *
 * ⚠️ A BUDGET, NOT AN ALLOWLIST, AND IT IS A RATCHET IN BOTH DIRECTIONS. The
 * 19 stylesheets carry 679 colour literals between them and they are migrated
 * file by file, so "no literals anywhere" cannot be asserted for months. What
 * can be asserted is the count: adding one fails, and REMOVING one fails too
 * until the number here comes down with it. The second half is the half that
 * matters — a budget nobody lowers is an allowlist with extra steps, and the
 * failure tells you to lower it.
 *
 * ⚠️ IT COUNTS BLADE TOO, AND THAT WAS PHASE 7. A stylesheet budget alone was
 * a green run over a surface nobody was watching: the sign-in layout, the error
 * layout, the auth modal, the footer and the module header each carried their
 * own colours in an inline `<style>`, and the module header declared a FOURTH
 * palette on `:root` from inside the body — where it is parsed after tokens.css
 * and would have won any name it shared.
 *
 * ⚠️ NO DATABASE. Extends Tests\UnitTestCase: this reads config and files.
 *
 * See dev-docs/2026-09-03-pijuapp-dark-mode-and-accent-colours.md.
 */
class ThemeTokensTest extends UnitTestCase
{
    use FindsFiles;

    /**
     * How many colour literals each stylesheet is still allowed.
     *
     * Phase 1 opened this at 679. Phase 2 took it to 141 and gave every
     * survivor a reason, because a number with no reason beside it is a number
     * the next person raises. Ten of the nineteen stylesheets are now at zero
     * and are absent from this map, which is how a file is held there: absent
     * means none allowed.
     *
     * @var array<string, int>
     */
    private const BUDGET = [
        // The board's own colour picker offers these ten (SpaceColours::CHOICES
        // drawn as swatches) and a handful of near-black drops are not any
        // token's value.
        //
        // ⚠️ THE STICKY-NOTE PAPERS ARE GONE FROM HERE, which is what phase 4
        // was left to decide. They are six tokens in config/theme.php now —
        // `--note-paper` and its five partners — because a literal paper under
        // an `--ink` that inverts is a post-it drawn in near-white on pale
        // cream: the note unreadable, on the one box a reader is most sure of.
        'app.css' => 27,

        // Moved out of app.css with the in-page file preview (35d3b1c6) so the
        // desktop draws the same lightbox. Its scrim is a near-black in every
        // theme — a photo is judged against dark, whatever the palette — and
        // the caption chip's ink sits on that scrim, not on a surface token.
        'shared/lightbox.css' => 4,

        // Moved out of app.css in phase 2 of the rich-editor plan
        // (dev-docs/2026-09-23-rich-editor-on-every-client.md); it carried no
        // hex/rgba literals when it moved and is loaded by every client, so it
        // stays at zero rather than inheriting app.css's budget.
        'shared/rich.css' => 0,

        // The newsletter and petitions shells' own status and gradient colours.
        // Dispatch is worn by three modules; these are the two that are not
        // this one, and their palette is not this product's to fold in.
        'dispatch-shell.css' => 22,

        // A gradient partner to the accent (#764ba2) and the greys UIkit's own
        // modal chrome is matched against.
        'modals.css' => 18,

        // ⚠️ THE WIDGET IS A DARK CARD ALREADY. Its scheme is the one part of
        // the product that does not follow the light palette, so folding it in
        // would mean inventing tokens that exist to be overridden. It is the
        // first thing phase 4 should look at once there IS a dark palette.
        // The drop zone reuses the same greys as the rest of the modal
        // (severity pills, hints) rather than inventing a second set.
        'bug-report.css' => 3,

        // `admin-header.css` was here and went with the layout-chain deletion
        // — every one of its 70 class names was searched across
        // `resources/js` and `resources/views`; the only survivors were six
        // filename substrings (`blade`, `css`, `js`, `min`, `open`, `php`)
        // and `.user-menu-dropdown`, which React does draw but styles from
        // `user-menu.css`, not this sheet — appearing here only inside a
        // comment, beside two rules scoped to `.header-container` and
        // `.software-header`, neither of which is in the tree at all. Same
        // rule as the entries below: removed rather than left stale.

        // A second indigo (#6366f1) and its alphas, from before the accent had
        // a name.
        'user-menu.css' => 10,

        // ⚠️ BOTH AT ZERO NOW, AND THEY WERE THE MOST VISIBLE HOLD-OUTS. The
        // rail wrote its tint as five fixed greys, so it stayed light while
        // every panel beside it inverted -- a half-migrated theme, reported by
        // a reader rather than by this budget, which counted them and let them
        // stay. They are mixes of `--ink` over `--paper` now, so the direction
        // inverts with the theme and the light values do not move.

        // `app-drawer.css` was here at 4 — the drawer's own green pair, a
        // shade off `--forest`, in `.tasks-drawer-bar .tasks-drawer-complete:hover`
        // and `.is-done:hover` (`#0c8f63` twice, `#d5eee4` twice). Round 6's
        // sweep cut both rules: `.tasks-drawer-bar` is dead, unreached since
        // `#tasks-drawer` itself stopped rendering in round 5. The file is
        // down to 0 now, same as the pair above, and absent for the same
        // reason.

        // Back at 1, deliberately: `.ProseMirror-yjs-cursor-name` is white
        // over the PEER'S colour, which y-prosemirror sets inline. No token
        // stays white in both themes (`--on-accent` inverts), and dark text
        // on a saturated peer colour is what this label must not become.
        'app-drawer.css' => 1,
    ];

    /** The generated file, which is the one place a literal belongs. */
    private const GENERATED = 'tokens.css';

    /**
     * The views still allowed colour literals, and why each one is.
     *
     * @var array<string, int>
     */
    private const VIEW_BUDGET = [
        // ⚠️ MAIL CLIENTS STRIP `<style>`, IGNORE CUSTOM PROPERTIES, AND
        // GMAIL INVERTS WHAT IT LIKES. An email is the one surface where a
        // token is strictly worse than a literal.
        'app/emails/notification-batch.blade.php' => 8,
        'app/emails/digest.blade.php' => 8,
        'app/emails/notification.blade.php' => 6,

        // `welcome.blade.php` was here at 187 — the Laravel starter page,
        // reachable by nothing (`routes/web.php` said so). Deleted 2026-09-21;
        // same rule as the entries below: removed rather than left stale.

        // `app/partials/space-create-pop.blade.php` was here and went with
        // page 5's flip (2026-09-06) — the new-space dialog is React now and
        // its colour input is drawn by `SpaceCreateHost`. The budget map is
        // walked against files that exist, so a stale entry breaks nothing;
        // it is removed because a budget for a file nobody can open is a
        // sentence about the code that is no longer true.
        // `app/partials/space-identity-pop.blade.php` held the same budget for
        // the same reason — the default value of an `<input type="color">`,
        // data rather than style — and went the same way with page 12's board
        // flip: `space.blade.php` was the only view that reached it, no route
        // renders that view, and the board's colour input is `SpacePopovers`
        // now.
        // ⚠️ NO `colour-pick-pop` OR `task-detail` ENTRY ANY MORE. Both views
        // are deleted — the first with `space-access.blade.php`, its only
        // includer, the second earlier in the migration — and a budget for a
        // file that does not exist is a line nobody can ever bring down. There
        // is no guard over this map, so a stale key costs nothing at runtime
        // and everything in trust: the next reader cannot tell which of these
        // numbers still describes something. Removed rather than left stale,
        // the same way the `components/bug-report-widget.blade.php` key went.

        // `components/bug-report-widget.blade.php` was here and went with the
        // layout-chain deletion that followed `inertia.blade.php` becoming a
        // standalone document — the partial's only includer, `layouts/admin
        // .blade.php`, is deleted too. Same rule as the two entries above:
        // removed rather than left stale.
    ];

    private function root(): string
    {
        return dirname(__DIR__, 2);
    }

    /**
     * Every stylesheet under resources/css, one level deep included —
     * `shared/rich.css` is loaded by every client and its colour budget is
     * counted nowhere if this stays a flat glob. Keyed by the path relative
     * to `resources/css/`, not the bare basename, so a subdirectory file
     * never collides with a top-level one of the same name.
     *
     * @return array<string, string>
     */
    private function sheets(): array
    {
        $found = [];
        $base = $this->root() . '/resources/css/';

        foreach (glob($base . '{,*/}*.css', GLOB_BRACE) ?: [] as $path) {
            $found[substr($path, strlen($base))] = (string) file_get_contents($path);
        }

        ksort($found);

        return $found;
    }

    /**
     * Hex literals and rgb()/rgba() calls in one stylesheet.
     *
     * ⚠️ BOTH, BECAUSE HALF A COUNT IS A LOOPHOLE. 130 of the 679 are rgba(),
     * and a migration that only chased `#` would leave every shadow and every
     * translucent overlay hard-coded while the number went green.
     */
    private function literals(string $css): int
    {
        // ⚠️ COMMENTS ARE STRIPPED FIRST, AND THAT IS NOT LENIENCY. 38 of the
        // 679 literals counted before this line existed were PROSE — a rule
        // explaining that #0ea472 measures 2.96:1 on #f4f6fb, a note saying the
        // bar was measured as #fff over #f4f6fb. A budget that counted those
        // would make deleting the explanation the cheapest way to go green,
        // which is the one outcome no guard should ever pay for.
        $code = (string) preg_replace('#/\*.*?\*/#s', '', $css);

        return preg_match_all('/#[0-9a-fA-F]{3,8}\b/', $code)
            + preg_match_all('/\brgba?\(/i', $code);
    }

    /**
     * ⚠️ THE PREMISE. A counter that matched nothing would pass every budget
     * below over a tree in which every colour was still hard-coded.
     */
    public function test_the_counter_finds_the_literals_that_are_there(): void
    {
        $this->assertSame(3, $this->literals('a{color:#fff;border:1px solid #1e293b;box-shadow:0 0 rgba(0,0,0,.1)}'));
        $this->assertSame(0, $this->literals('a{color:var(--ink)}'));
        $this->assertSame(0, $this->literals('/* measured at #fff over rgba(0,0,0,.1) */ a{color:var(--ink)}'));
    }

    public function test_no_stylesheet_carries_more_colour_literals_than_its_budget(): void
    {
        $problems = [];

        foreach ($this->sheets() as $name => $css) {
            if ($name === self::GENERATED) {
                continue;
            }

            $count = $this->literals($css);
            $budget = self::BUDGET[$name] ?? 0;

            if ($count > $budget) {
                $problems[] = sprintf(
                    'resources/css/%s has %d colour literals, %d over its budget of %d. '
                    . 'Use a token from config/theme.php, or raise the budget deliberately and say why.',
                    $name,
                    $count,
                    $count - $budget,
                    $budget
                );
            }
        }

        sort($problems);

        $this->assertSame([], $problems, "Colour literals over budget:\n" . implode("\n", $problems));
    }

    /**
     * ⚠️ THE OTHER DIRECTION, AND THE ONE THAT KEEPS PHASE 2 MOVING. A budget
     * that is never lowered stops meaning anything the moment the first file is
     * migrated: every later addition to that file fits under the old number.
     */
    public function test_no_budget_is_higher_than_the_file_needs(): void
    {
        $stale = [];

        foreach (self::BUDGET as $name => $budget) {
            $path = $this->root() . '/resources/css/' . $name;

            if (!is_file($path)) {
                $stale[] = sprintf('%s is budgeted for %d literals and does not exist; drop the entry.', $name, $budget);
                continue;
            }

            $count = $this->literals((string) file_get_contents($path));

            if ($count < $budget) {
                $stale[] = sprintf(
                    'resources/css/%s is down to %d colour literals from a budget of %d — lower the budget to %d.',
                    $name,
                    $count,
                    $budget,
                    $count
                );
            }
        }

        sort($stale);

        $this->assertSame([], $stale, "Budgets to tighten:\n" . implode("\n", $stale));
    }

    /**
     * ⚠️ A VIEW IS AS GOOD A PLACE TO HIDE A HEX AS A STYLESHEET, and a better
     * one: an inline `<style>` in the body is parsed after every sheet, so a
     * colour written there wins without anybody choosing that.
     */
    public function test_no_view_carries_more_colour_literals_than_its_budget(): void
    {
        $root = $this->root() . '/resources/views/';
        $problems = [];

        foreach ($this->filesUnder(rtrim($root, '/'), '.blade.php') as $path) {
            $name = str_replace($root, '', $path);

            // Blade comments are prose, exactly as CSS comments are.
            $body = (string) preg_replace('#\{\{--.*?--\}\}#s', '', (string) file_get_contents($path));
            $count = $this->literals($body);
            $budget = self::VIEW_BUDGET[$name] ?? 0;

            if ($count > $budget) {
                $problems[] = sprintf(
                    'resources/views/%s has %d colour literals, %d over its budget of %d.',
                    $name,
                    $count,
                    $count - $budget,
                    $budget
                );
            }
        }

        sort($problems);

        $this->assertSame([], $problems, "Colour literals in views:\n" . implode("\n", $problems));
    }

    public function test_the_generated_stylesheet_is_current(): void
    {
        $path = $this->root() . '/resources/css/tokens.css';

        $this->assertFileExists($path, 'resources/css/tokens.css is missing. Run: php artisan theme:css');
        $this->assertSame(
            Theme::css(),
            (string) file_get_contents($path),
            'resources/css/tokens.css does not match config/theme.php. Run: php artisan theme:css'
        );
    }

    /**
     * ⚠️ THE SECOND RENDERING. The sign-in host's document and the error
     * layout cannot call `@vite`, so they inline the same declarations — and
     * the whole point of one PHP source is that the two cannot drift. This
     * asserts the partial emits what the stylesheet does, and that both
     * documents actually include it.
     *
     * ⚠️ `inertia-auth.blade.php`, NOT `auth/layout.blade.php`. Phase 7
     * deleted the Blade sign-in layout screen by screen; the guest root view
     * that replaced it — `App\Http\Controllers\Concerns\RendersGuestScreen::
     * guestScreen()` selects it per response — is the one that now has to
     * carry this include, for the same reason the old layout did: it is
     * served from the OTHER host and must render when the build is broken.
     */
    public function test_both_build_independent_layouts_render_the_same_tokens(): void
    {
        $rendered = (string) view('partials.theme-tokens')->render();

        foreach (Theme::tokens() as $name => $value) {
            $this->assertStringContainsString(
                sprintf('--%s: %s;', $name, $value),
                $rendered,
                sprintf('partials.theme-tokens does not carry --%s', $name)
            );
        }

        // ⚠️ AND IT IS STILL A <style>, not an escaped one. e() turns the
        // quotes in 'Hanken Grotesk' into &#039; and the font stack silently
        // stops parsing — the failure this assertion exists to catch.
        $this->assertStringContainsString("'Hanken Grotesk'", $rendered);
        $this->assertStringNotContainsString('&#039;', $rendered);

        foreach (['inertia-auth.blade.php', 'errors/layout.blade.php'] as $layout) {
            $this->assertStringContainsString(
                "@include('partials.theme-tokens')",
                (string) file_get_contents($this->root() . '/resources/views/' . $layout),
                $layout . ' must render the palette from config/theme.php, not its own copy'
            );
        }
    }

    /**
     * ⚠️ `inertia.blade.php`, NOT `layouts/admin.blade.php`. The layout chain
     * is deleted; this is the one standalone document every Inertia page
     * renders through now, and it carries the same three stylesheets in the
     * same order the chain did.
     */
    public function test_the_application_layout_loads_the_generated_stylesheet(): void
    {
        $layout = (string) file_get_contents($this->root() . '/resources/views/inertia.blade.php');

        $this->assertStringContainsString(
            'resources/css/tokens.css',
            $layout,
            'no view loads the tokens, so every var() in the tree resolves to nothing'
        );

        // ⚠️ AND UIKIT'S OVERRIDES WITH THEM. UIkit is a light theme we do not
        // control, loaded first by design; without this sheet a dark page keeps
        // white inputs, white dropdowns and a white off-canvas, and every one of
        // them looks like a bug in our CSS rather than in the load order.
        $this->assertStringContainsString('resources/css/uikit-theme.css', $layout);

        // ⚠️ AND THE ORDER IS THE BEHAVIOUR: tokens before the overrides, both
        // after UIkit, all three before any page stylesheet.
        $this->assertLessThan(
            strpos($layout, 'resources/css/tokens.css'),
            strpos($layout, 'assets/css/uikit.min.css'),
            'the tokens must load after UIkit, or UIkit wins every tie'
        );
        $this->assertLessThan(
            strpos($layout, 'resources/css/modals.css'),
            strpos($layout, 'resources/css/uikit-theme.css'),
            'the UIkit overrides must load before the page stylesheets'
        );
    }

    /**
     * ⚠️ THE VALUES ARE RENDERED INTO A `<style>` WITH `{!! !!}`, so the
     * allowlist in App\Support\Theme is the only thing between a config value
     * and script injection with a trusted shape. Nothing in config is user
     * input today; a token layer is exactly what somebody later wires to an
     * workspace's branding.
     */
    public function test_a_token_that_could_leave_its_declaration_is_refused(): void
    {
        foreach (['#fff; } body { display: none', '</style><script>x()</script>', 'url(javascript:x)'] as $bad) {
            config(['theme.light' => ['paper' => $bad]]);

            try {
                Theme::tokens();
                $this->fail(sprintf('Theme::tokens() accepted %s', $bad));
            } catch (RuntimeException) {
                $this->addToAssertionCount(1);
            }
        }

        config(['theme.light' => ['pa per' => '#fff']]);
        $this->expectException(RuntimeException::class);
        Theme::tokens();
    }

    /**
     * ⚠️ A TOKEN DEFINED IN ONE THEME AND NOT THE OTHER IS ONE UNREADABLE
     * ELEMENT IN ONE THEME, and it is the failure nobody reports: the reader
     * who meets it is on the theme you do not use.
     *
     * ⚠️ THE DARK MAP CARRIES ONLY WHAT CHANGES, and that is the rule rather
     * than an omission. A token whose light value is DERIVED — `--hover` is a
     * mix of `--ink`, the shadows are mixes of `--shade-deep`, the fonts are
     * fonts — follows on its own, and restating it here would be a second
     * value to keep in step. So the requirement is exactly: every token whose
     * light value is a raw colour must be answered in the dark.
     */
    public function test_every_raw_colour_is_answered_in_the_dark(): void
    {
        $light = Theme::tokens(Theme::LIGHT);
        $dark = Theme::tokens(Theme::DARK);

        $this->assertNotSame([], $dark, 'there is no dark palette at all');

        $missing = [];

        foreach ($light as $name => $value) {
            if (preg_match('/^#[0-9a-fA-F]{3,8}$/', $value) === 1 && !isset($dark[$name])) {
                $missing[] = sprintf('--%s is %s in the light and nothing in the dark', $name, $value);
            }
        }

        $orphans = array_diff(array_keys($dark), array_keys($light));

        sort($missing);

        $this->assertSame([], $missing, implode("\n", $missing));
        $this->assertSame([], array_values($orphans), 'theme.dark names tokens the light palette does not have');
    }

    public function test_the_generated_stylesheet_carries_all_three_states(): void
    {
        $css = Theme::css();

        // System, resolved before first paint and with no script anywhere near it.
        $this->assertStringContainsString('@media (prefers-color-scheme: dark)', $css);

        // ⚠️ AND GUARDED, WHICH IS WHAT MAKES "LIGHT" A CHOICE. Without the
        // `:not()` a reader who picked light on a dark laptop gets dark anyway
        // — the control looking broken in the one case somebody uses it.
        $this->assertStringContainsString(':root:not([data-theme="light"])', $css);
        $this->assertStringContainsString(':root[data-theme="dark"]', $css);

        // ⚠️ `color-scheme` IS THE LINE NO STYLESHEET OF OURS CAN REPLACE. It
        // is what darkens the scrollbars, the native controls and the canvas
        // behind an over-scroll.
        $this->assertStringContainsString('color-scheme: light;', $css);
        $this->assertStringContainsString('color-scheme: dark;', $css);
    }

    /**
     * The relative luminance of a six-digit hex, per WCAG 2.
     *
     * @param string $hex
     * @return float
     */
    private function luminance(string $hex): float
    {
        $hex = ltrim($hex, '#');
        $channels = [];

        foreach ([0, 2, 4] as $offset) {
            $value = hexdec(substr($hex, $offset, 2)) / 255;
            $channels[] = $value <= 0.04045 ? $value / 12.92 : (($value + 0.055) / 1.055) ** 2.4;
        }

        return 0.2126 * $channels[0] + 0.7152 * $channels[1] + 0.0722 * $channels[2];
    }

    /**
     * @param string $a
     * @param string $b
     * @return float
     */
    private function contrast(string $a, string $b): float
    {
        $one = $this->luminance($a);
        $two = $this->luminance($b);

        if ($one < $two) {
            [$one, $two] = [$two, $one];
        }

        return ($one + 0.05) / ($two + 0.05);
    }

    /**
     * ⚠️ THIS IS THE ASSERTION THAT MAKES THE OTHERS WORTH HAVING. A dark
     * palette can satisfy every rule above — one source, both themes complete,
     * the stylesheet current — and still be a palette nobody can read. Four
     * tidy tests and an unreadable product is the outcome this exists to
     * prevent.
     *
     * ⚠️ THE ONE LOW THRESHOLD IS HONEST RATHER THAN CONVENIENT. `--muted` and
     * `--faint` are held to 4.5:1 on paper, surface and surface-2 in both themes
     * (light faint was 2.56:1 on surface until the mobile UX pass darkened it),
     * so the only floor under AA is:
     *
     *   - `--on-accent` on `--accent` is 3.66:1 in the light — enough for a UI
     *     component (3:1) and short of AA for the 15px semibold label it
     *     actually carries. Phase 6 picks eight accents; each should be checked
     *     at 4.5 and this floor raised when they are. The dark theme is at 7.46.
     */
    public function test_every_pair_the_product_puts_text_on_is_readable(): void
    {
        // [foreground, background, floor, why the floor is what it is]
        $pairs = [
            ['ink', 'paper', 4.5],
            ['ink', 'surface', 4.5],
            ['ink-soft', 'surface', 4.5],
            ['muted', 'paper', 4.5],
            ['muted', 'surface', 4.5],
            ['muted', 'surface-2', 4.5],
            ['faint', 'paper', 4.5],
            ['faint', 'surface', 4.5],
            ['faint', 'surface-2', 4.5],
            ['forest-ink', 'paper', 4.5],
            ['gold-ink', 'paper', 4.5],
            ['brick-ink', 'paper', 4.5],
            ['forest-ink', 'forest-tint', 4.5],
            ['gold-ink', 'gold-tint', 4.5],
            ['brick-ink', 'brick-tint', 4.5],
            ['accent-deep', 'surface', 4.5],
            ['accent-deep', 'accent-tint', 4.5],
            ['on-accent', 'accent', 3.0],

            // ⚠️ THE POST-IT IS PAPER AND NOT A SURFACE, so its own ground has
            // to be measured against the ink that lands on it — the product's
            // `--ink` unchanged, because the paper is the only thing that
            // inverts, and `--note-muted` rather than `--muted` itself:
            // #64748b measures 4.05–4.30:1 on the FIVE `postit_colour` papers
            // (config/theme.php's own comment), under this floor — hence the
            // second property `.tasks-postit` sets `--muted` from
            // (`shared/postit.css`). All three grounds a post-it actually
            // draws text on: the paper, the bar and the field.
            ['ink', 'note-paper', 4.5],
            ['ink', 'note-paper-bar', 4.5],
            ['note-muted', 'note-paper', 4.5],
            ['note-muted', 'note-paper-bar', 4.5],
            ['note-muted', 'note-field', 4.5],

            // The five `postit_colour` sub-palettes, same floors and the same
            // reason — see config/theme.php's own comment on them.
            ['ink', 'postit-pink-paper', 4.5],
            ['ink', 'postit-pink-paper-bar', 4.5],
            ['note-muted', 'postit-pink-paper', 4.5],
            ['note-muted', 'postit-pink-paper-bar', 4.5],
            ['note-muted', 'postit-pink-field', 4.5],
            ['ink', 'postit-blue-paper', 4.5],
            ['ink', 'postit-blue-paper-bar', 4.5],
            ['note-muted', 'postit-blue-paper', 4.5],
            ['note-muted', 'postit-blue-paper-bar', 4.5],
            ['note-muted', 'postit-blue-field', 4.5],
            ['ink', 'postit-green-paper', 4.5],
            ['ink', 'postit-green-paper-bar', 4.5],
            ['note-muted', 'postit-green-paper', 4.5],
            ['note-muted', 'postit-green-paper-bar', 4.5],
            ['note-muted', 'postit-green-field', 4.5],
            ['ink', 'postit-orange-paper', 4.5],
            ['ink', 'postit-orange-paper-bar', 4.5],
            ['note-muted', 'postit-orange-paper', 4.5],
            ['note-muted', 'postit-orange-paper-bar', 4.5],
            ['note-muted', 'postit-orange-field', 4.5],
            ['ink', 'postit-lilac-paper', 4.5],
            ['ink', 'postit-lilac-paper-bar', 4.5],
            ['note-muted', 'postit-lilac-paper', 4.5],
            ['note-muted', 'postit-lilac-paper-bar', 4.5],
            ['note-muted', 'postit-lilac-field', 4.5],
        ];

        $problems = [];

        foreach ([Theme::LIGHT, Theme::DARK] as $theme) {
            $light = Theme::tokens(Theme::LIGHT);
            $set = $theme === Theme::LIGHT ? $light : Theme::tokens(Theme::DARK) + $light;

            foreach ($pairs as [$front, $back, $floor]) {
                $ratio = $this->contrast($set[$front], $set[$back]);

                if ($ratio < $floor) {
                    $problems[] = sprintf(
                        '%s: --%s on --%s is %.2f:1, under %.1f:1',
                        $theme,
                        $front,
                        $back,
                        $ratio,
                        $floor
                    );
                }
            }
        }

        $this->assertSame([], $problems, "Unreadable pairs:\n" . implode("\n", $problems));
    }

    /**
     * ⚠️ EVERY ACCENT IS A BACKGROUND WITH TEXT ON IT, WHICH IS WHY THIS
     * EXISTS AND WHY AN ACCENT STORES A NAME RATHER THAN A HEX. A board colour
     * only has to differ from eleven others; an accent carries the primary
     * button's label. Eight accents, two themes, four values each — measured
     * here rather than eyeballed once.
     *
     * ⚠️ THE 3:1 FLOOR IS WCAG's UI-COMPONENT THRESHOLD, NOT AA FOR TEXT, and
     * the gap is named rather than hidden: the product's own indigo puts white
     * on #667eea at 3.66:1 and teal manages 3.74, both short of the 4.5 their
     * 15px semibold label wants. Six of the eight clear 4.5 in the light and
     * all eight clear 7 in the dark. Raising the two means moving the accent
     * this product has always been, which is a decision about the brand and
     * not a thing to slip in with a test.
     */
    public function test_every_accent_carries_its_own_label(): void
    {
        $accents = Theme::accents();

        $this->assertGreaterThanOrEqual(4, count($accents), 'a series of one is not a series');
        $this->assertArrayHasKey(Theme::defaultAccent(), $accents, 'the default accent is not in the series');

        $problems = [];

        foreach ($accents as $name => $entry) {
            foreach ([Theme::LIGHT, Theme::DARK] as $theme) {
                $this->assertArrayHasKey($theme, $entry, $name . ' has no ' . $theme . ' pair');

                foreach (['accent', 'deep', 'tint', 'on'] as $key) {
                    $this->assertArrayHasKey($key, $entry[$theme], sprintf('%s.%s has no %s', $name, $theme, $key));
                }

                $pair = $entry[$theme];

                $on = $this->contrast($pair['on'], $pair['accent']);
                $deep = $this->contrast($pair['deep'], $pair['tint']);

                if ($on < 3.0) {
                    $problems[] = sprintf('%s/%s: the label on the accent is %.2f:1, under 3:1', $name, $theme, $on);
                }

                if ($deep < 4.5) {
                    $problems[] = sprintf('%s/%s: deep on its own tint is %.2f:1, under 4.5:1', $name, $theme, $deep);
                }
            }
        }

        $this->assertSame([], $problems, "Accents nobody can read:\n" . implode("\n", $problems));
    }

    /**
     * ⚠️ THE DEFAULT ACCENT MUST BE WHAT `:root` ALREADY SAYS, or a reader who
     * has chosen nothing gets one accent from the palette and another from the
     * block that is supposed to agree with it.
     */
    public function test_the_default_accent_is_the_one_the_palette_carries(): void
    {
        $default = Theme::accents()[Theme::defaultAccent()];

        foreach ([Theme::LIGHT, Theme::DARK] as $theme) {
            $tokens = Theme::tokens($theme);

            $this->assertSame($default[$theme]['accent'], $tokens['accent'], $theme . ': --accent disagrees with the default');
            $this->assertSame($default[$theme]['deep'], $tokens['accent-deep'], $theme . ': --accent-deep disagrees');
            $this->assertSame($default[$theme]['tint'], $tokens['accent-tint'], $theme . ': --accent-tint disagrees');
            $this->assertSame($default[$theme]['on'], $tokens['on-accent'], $theme . ': --on-accent disagrees');
        }

        // ⚠️ AND THE DEFAULT NEEDS NO BLOCK OF ITS OWN TO BE PICKED, but it has
        // one anyway — somebody switching back to it from another accent needs
        // a rule to switch TO before the attribute is removed. Both paths work.
        $this->assertStringContainsString(
            sprintf(':root[data-accent="%s"]', Theme::defaultAccent()),
            Theme::css()
        );
    }

    /**
     * ⚠️ THE SAME KEY SET IN BOTH, AND EVERY KEY IS A REAL TOKEN. A name in one
     * map and not the other is one unreadable element in whichever theme it is
     * missing from — the same failure {@see test_every_raw_colour_is_answered_in_the_dark}
     * exists to catch for the base palette.
     */
    public function test_high_contrast_maps_carry_the_same_keys_which_all_exist_in_light(): void
    {
        $light = Theme::tokens('light-contrast');
        $dark = Theme::tokens('dark-contrast');
        $base = Theme::tokens(Theme::LIGHT);

        $this->assertNotSame([], $light, 'no light-contrast map at all');
        $this->assertSame(array_keys($light), array_keys($dark), 'light-contrast and dark-contrast name different keys');

        foreach (array_keys($light) as $name) {
            $this->assertArrayHasKey($name, $base, sprintf('theme.light-contrast names --%s, which theme.light does not have', $name));
        }
    }

    /**
     * ⚠️ THE FLOORS ARE WCAG AAA FOR TEXT (7:1) AND WCAG'S NON-TEXT THRESHOLD
     * (3:1) FOR BORDERS — stricter than the base palette's 4.5/3, because the
     * whole point of this control is a reader who needs more than the base
     * theme gives.
     */
    public function test_high_contrast_ratios_clear_their_floors(): void
    {
        $problems = [];

        foreach ([Theme::LIGHT, Theme::DARK] as $theme) {
            $base = $theme === Theme::LIGHT ? Theme::tokens(Theme::LIGHT) : Theme::tokens(Theme::DARK) + Theme::tokens(Theme::LIGHT);
            $contrast = Theme::tokens(($theme === Theme::LIGHT ? 'light' : 'dark') . '-contrast');

            $grounds = ['paper', 'surface', 'surface-2'];

            foreach (['ink-soft', 'muted', 'faint'] as $name) {
                foreach ($grounds as $ground) {
                    $ratio = $this->contrast($contrast[$name], $base[$ground]);

                    if ($ratio < 7.0) {
                        $problems[] = sprintf('%s: --%s on --%s is %.2f:1, under 7:1', $theme, $name, $ground, $ratio);
                    }
                }
            }

            // ⚠️ ALL THREE GROUNDS, NOT ONLY `--surface`. A border reads
            // against whichever of the three panels it sits on, and the
            // review that added this loop found the first draft flattened —
            // three names close enough in luminance that two fell under 3:1
            // on `--paper`/`--surface-2` while `--surface` alone stayed green.
            foreach (['line', 'line-soft', 'line-strong'] as $name) {
                foreach ($grounds as $ground) {
                    $ratio = $this->contrast($contrast[$name], $base[$ground]);

                    if ($ratio < 3.0) {
                        $problems[] = sprintf('%s: --%s on --%s is %.2f:1, under 3:1', $theme, $name, $ground, $ratio);
                    }
                }
            }
        }

        $this->assertSame([], $problems, "High-contrast pairs under floor:\n" . implode("\n", $problems));
    }

    /**
     * ⚠️ A SEPARATE TEST FROM THE ONE ABOVE, because `--note-muted` is not one
     * of that test's fixed three names and a post-it's grounds are not that
     * test's fixed three grounds. Every one of the six `postit_colour` papers,
     * bars and fields, in both themes, at the AAA floor.
     */
    public function test_high_contrast_note_muted_clears_its_floor_on_every_colour(): void
    {
        $problems = [];

        $prefixes = ['note', 'postit-pink', 'postit-blue', 'postit-green', 'postit-orange', 'postit-lilac'];

        foreach ([Theme::LIGHT, Theme::DARK] as $theme) {
            $base = $theme === Theme::LIGHT ? Theme::tokens(Theme::LIGHT) : Theme::tokens(Theme::DARK) + Theme::tokens(Theme::LIGHT);
            $contrast = Theme::tokens(($theme === Theme::LIGHT ? 'light' : 'dark') . '-contrast');

            foreach ($prefixes as $prefix) {
                foreach (['paper', 'paper-bar', 'field'] as $part) {
                    $ground = $prefix . '-' . $part;
                    $ratio = $this->contrast($contrast['note-muted'], $base[$ground]);

                    if ($ratio < 7.0) {
                        $problems[] = sprintf('%s: --note-muted on --%s is %.2f:1, under 7:1', $theme, $ground, $ratio);
                    }
                }
            }
        }

        $this->assertSame([], $problems, "High-contrast note-muted under floor:\n" . implode("\n", $problems));
    }

    /**
     * ⚠️ THE FLOOR ALONE DOES NOT CATCH A FLATTENED MAP. Three names can each
     * clear 7:1/3:1 and still read as one weight if `muted` and `faint` sit
     * within a few hundredths of each other — this is what the first draft of
     * `light-contrast`/`dark-contrast` did (`faint` measured DARKER than
     * `muted` on `--paper`, the two effectively swapped). Ordering is checked
     * by distance from EVERY ground the ratio test above uses, because a name
     * can order correctly on one background and invert on another.
     */
    public function test_high_contrast_text_and_borders_keep_their_own_order(): void
    {
        $problems = [];

        foreach ([Theme::LIGHT, Theme::DARK] as $theme) {
            $base = $theme === Theme::LIGHT ? Theme::tokens(Theme::LIGHT) : Theme::tokens(Theme::DARK) + Theme::tokens(Theme::LIGHT);
            $contrast = Theme::tokens(($theme === Theme::LIGHT ? 'light' : 'dark') . '-contrast');

            foreach (['paper', 'surface', 'surface-2'] as $ground) {
                $inkSoft = $this->contrast($contrast['ink-soft'], $base[$ground]);
                $muted = $this->contrast($contrast['muted'], $base[$ground]);
                $faint = $this->contrast($contrast['faint'], $base[$ground]);

                if (!($inkSoft > $muted && $muted > $faint)) {
                    $problems[] = sprintf(
                        '%s on --%s: ink-soft/muted/faint are %.2f/%.2f/%.2f, not strictly decreasing',
                        $theme,
                        $ground,
                        $inkSoft,
                        $muted,
                        $faint
                    );
                }

                $lineSoft = $this->contrast($contrast['line-soft'], $base[$ground]);
                $line = $this->contrast($contrast['line'], $base[$ground]);
                $lineStrong = $this->contrast($contrast['line-strong'], $base[$ground]);

                if (!($lineSoft < $line && $line < $lineStrong)) {
                    $problems[] = sprintf(
                        '%s on --%s: line-soft/line/line-strong are %.2f/%.2f/%.2f, not strictly increasing',
                        $theme,
                        $ground,
                        $lineSoft,
                        $line,
                        $lineStrong
                    );
                }
            }
        }

        $this->assertSame([], $problems, "High-contrast ordering broken:\n" . implode("\n", $problems));
    }

    /**
     * ⚠️ THE DARK-CONTRAST RULES MUST ALWAYS BEAT THE BASE DARK MAP ON A DARK
     * PAGE, and that is decided by FILE ORDER at equal specificity — see
     * `Theme::contrastBlocks()`'s own docblock. This walks the generated
     * stylesheet's own text rather than trusting the source to keep saying so.
     */
    public function test_high_contrast_css_is_ordered_after_the_base_dark_blocks(): void
    {
        $css = Theme::css();

        // ⚠️ EXACT SELECTOR TEXT, NOT A LOOSE SUBSTRING. `strpos($css,
        // ':root[data-theme="dark"] {')` also matches inside
        // `:root[data-theme="dark"][data-contrast="high"] {` on some PHP
        // versions' regex engines and always matches a PREFIX of the longer
        // selector textually, so a prior draft of this test could pass on file
        // order it never actually checked. Every selector here is asserted to
        // exist exactly once, at the position captured.
        $selectors = [
            // Leading newline and no indent: the TOP-LEVEL dark-attribute
            // rule, not the one nested inside the OS-query media block below
            // (`osDarkContrastAttr` is that one, indented 4 spaces).
            'baseDarkAttr' => "\n:root[data-theme=\"dark\"] {",
            'lightContrastAttr' => ':root[data-contrast="high"] {',
            'osLightContrast' => '@media (prefers-contrast: more) {' . "\n    :root {",
            'osDarkContrastMedia' => '@media (prefers-color-scheme: dark) {' . "\n    :root:not([data-theme=\"light\"])[data-contrast=\"high\"] {",
            'darkContrastAttr' => ':root[data-theme="dark"][data-contrast="high"] {',
            'osDarkContrastCombined' => '@media (prefers-contrast: more) and (prefers-color-scheme: dark) {' . "\n    :root:not([data-theme=\"light\"]) {",
            'osDarkContrastAttr' => '@media (prefers-contrast: more) {' . "\n    :root[data-theme=\"dark\"] {",
        ];

        $positions = [];

        foreach ($selectors as $key => $needle) {
            $count = substr_count($css, $needle);
            $this->assertSame(1, $count, sprintf('%s: expected exactly one "%s", found %d', $key, $needle, $count));
            $positions[$key] = strpos($css, $needle);
        }

        // The base dark block precedes every high-contrast block — the tie at
        // equal specificity resolves to whichever comes LAST in the file.
        foreach (['lightContrastAttr', 'osLightContrast', 'osDarkContrastMedia', 'darkContrastAttr', 'osDarkContrastCombined', 'osDarkContrastAttr'] as $after) {
            $this->assertLessThan(
                $positions[$after],
                $positions['baseDarkAttr'],
                sprintf('the base dark block must come before %s', $after)
            );
        }

        // And the explicit-choice dark-attribute block precedes the OS-query
        // dark-attribute block, which is the exact tie the docblock names.
        $this->assertLessThan(
            $positions['osDarkContrastAttr'],
            $positions['darkContrastAttr'],
            ':root[data-theme="dark"][data-contrast="high"] must come before its OS-query twin'
        );
    }

    /**
     * ⚠️ THE PARTIAL TOO, NOT ONLY `theme:css`'s OWN OUTPUT — the sign-in and
     * error layouts render `Theme::palette()`, and a reader on either page who
     * has turned on "Increase contrast" system-wide must get it there as well.
     */
    public function test_the_sign_in_partial_carries_the_contrast_blocks_too(): void
    {
        $rendered = (string) view('partials.theme-tokens')->render();

        $this->assertStringContainsString(':root[data-contrast="high"] {', $rendered);
        $this->assertStringContainsString('@media (prefers-contrast: more) {', $rendered);
    }

    // ------------------------------------------------------- pure black (OLED)

    /**
     * ⚠️ GROUNDS ONLY. Text, borders and accents are `dark`'s own job; a
     * `dark-black` entry naming any of them would be a second place one of
     * those pairs is decided.
     */
    public function test_dark_black_names_only_the_four_ground_tokens(): void
    {
        $black = Theme::tokens('dark-black');

        $this->assertNotSame([], $black, 'no dark-black map at all');
        $this->assertSame(
            [],
            array_diff(array_keys($black), ['paper', 'paper-deep', 'surface', 'surface-2']),
            'theme.dark-black names something other than a ground token'
        );
    }

    /**
     * ⚠️ NEVER THE SAME KEY AS A CONTRAST MAP. `dark-contrast` owns text and
     * borders; `dark-black` owns grounds. A name in both would leave it
     * ambiguous which override wins on a page with both switches on.
     */
    public function test_dark_black_keys_are_disjoint_from_the_contrast_maps(): void
    {
        $black = array_keys(Theme::tokens('dark-black'));
        $contrast = array_merge(array_keys(Theme::tokens('light-contrast')), array_keys(Theme::tokens('dark-contrast')));

        $this->assertSame([], array_intersect($black, $contrast), 'dark-black overlaps a key the contrast maps also name');
    }

    public function test_dark_black_keeps_the_elevation_order(): void
    {
        // ⚠️ `array_merge`, NOT `+` — `+` keeps the left operand's value for a
        // shared key, and `dark-black` overriding `dark` is the whole point.
        $merged = array_merge(Theme::tokens(Theme::DARK), Theme::tokens('dark-black'));

        $paper = $this->luminance($merged['paper']);
        $surface = $this->luminance($merged['surface']);
        $surface2 = $this->luminance($merged['surface-2']);

        $this->assertLessThan($surface, $paper, '--surface must be lighter than --paper');
        $this->assertLessThan($surface2, $surface, '--surface-2 must be lighter than --surface');
    }

    /**
     * ⚠️ ORDER ALONE DOES NOT CATCH A FLAT CARD. `#0c0d10` was measurably
     * lighter than `#000000` and still read as flat black on screen: WCAG's
     * own contrast formula puts it at 1.08:1 against pure black, under the
     * threshold a sighted reader can tell apart from no step at all. This
     * pins a floor under every future `dark-black` value here, not only
     * today's pair.
     */
    public function test_dark_black_surface_is_a_visible_step_off_pure_black(): void
    {
        $merged = array_merge(Theme::tokens(Theme::DARK), Theme::tokens('dark-black'));

        $ratio = $this->contrast($merged['surface'], $merged['paper']);

        $this->assertGreaterThanOrEqual(1.15, $ratio, sprintf('--surface on --paper is %.3f:1, under the 1.15:1 elevation floor', $ratio));
    }

    /**
     * ⚠️ THE SAME PAIRS {@see test_every_pair_the_product_puts_text_on_is_readable}
     * MEASURES ON `dark`, RE-MEASURED ON THE BLACK GROUNDS. Darkening a ground
     * can only raise a foreground's contrast against it, never lower it — this
     * pins that down rather than trusting the arithmetic.
     */
    public function test_dark_pairs_still_clear_their_floor_on_the_black_grounds(): void
    {
        $set = Theme::tokens(Theme::DARK) + Theme::tokens(Theme::LIGHT);
        $set = array_merge($set, Theme::tokens('dark-black'));

        $pairs = [
            ['ink', 'paper', 4.5],
            ['ink', 'surface', 4.5],
            ['ink-soft', 'surface', 4.5],
            ['muted', 'surface', 4.5],
            ['faint', 'surface', 2.5],
            ['forest-ink', 'paper', 4.5],
            ['gold-ink', 'paper', 4.5],
            ['brick-ink', 'paper', 4.5],
        ];

        $problems = [];

        foreach ($pairs as [$front, $back, $floor]) {
            $ratio = $this->contrast($set[$front], $set[$back]);

            if ($ratio < $floor) {
                $problems[] = sprintf('black: --%s on --%s is %.2f:1, under %.1f:1', $front, $back, $ratio, $floor);
            }
        }

        $this->assertSame([], $problems, "Unreadable pairs on black grounds:\n" . implode("\n", $problems));
    }

    /**
     * ⚠️ THE DARK-CONTRAST FLOORS TOO — a reader can turn on both switches at
     * once, and `dark-contrast`'s 7:1/3:1 promise has to hold on the black
     * grounds, not only on `dark`'s own.
     */
    public function test_dark_contrast_floors_hold_on_the_black_grounds(): void
    {
        $base = array_merge(Theme::tokens(Theme::DARK) + Theme::tokens(Theme::LIGHT), Theme::tokens('dark-black'));
        $contrast = Theme::tokens('dark-contrast');
        $grounds = ['paper', 'surface', 'surface-2'];

        $problems = [];

        foreach (['ink-soft', 'muted', 'faint'] as $name) {
            foreach ($grounds as $ground) {
                $ratio = $this->contrast($contrast[$name], $base[$ground]);

                if ($ratio < 7.0) {
                    $problems[] = sprintf('black: --%s on --%s is %.2f:1, under 7:1', $name, $ground, $ratio);
                }
            }
        }

        foreach (['line', 'line-soft', 'line-strong'] as $name) {
            foreach ($grounds as $ground) {
                $ratio = $this->contrast($contrast[$name], $base[$ground]);

                if ($ratio < 3.0) {
                    $problems[] = sprintf('black: --%s on --%s is %.2f:1, under 3:1', $name, $ground, $ratio);
                }
            }
        }

        $this->assertSame([], $problems, "High-contrast pairs under floor on black grounds:\n" . implode("\n", $problems));
    }

    /**
     * ⚠️ EXACT SELECTOR TEXT, THE SAME DISCIPLINE {@see
     * test_high_contrast_css_is_ordered_after_the_base_dark_blocks} USES — a
     * loose substring match would also hit the OS-query form or a neighbour.
     */
    public function test_black_css_is_ordered_after_the_base_dark_blocks(): void
    {
        $css = Theme::css();

        $selectors = [
            'baseDarkAttr' => "\n:root[data-theme=\"dark\"] {",
            'osBlack' => '@media (prefers-color-scheme: dark) {' . "\n    :root:not([data-theme=\"light\"])[data-black] {",
            'blackAttr' => ':root[data-theme="dark"][data-black] {',
        ];

        $positions = [];

        foreach ($selectors as $key => $needle) {
            $count = substr_count($css, $needle);
            $this->assertSame(1, $count, sprintf('%s: expected exactly one "%s", found %d', $key, $needle, $count));
            $positions[$key] = strpos($css, $needle);
        }

        $this->assertLessThan($positions['osBlack'], $positions['baseDarkAttr'], 'the base dark block must come before the black override');
        $this->assertLessThan($positions['blackAttr'], $positions['osBlack'], 'the black override must be ordered os-query then attribute, like the contrast blocks');
    }

    // ------------------------------------------------------- the text size

    public function test_text_size_blocks_carry_all_three_non_default_scales(): void
    {
        $blocks = Theme::textSizeBlocks();

        $this->assertStringContainsString(':root[data-text-size="small"] {', $blocks);
        $this->assertStringContainsString('font-size: 87.5%;', $blocks);
        $this->assertStringContainsString(':root[data-text-size="large"] {', $blocks);
        $this->assertStringContainsString('font-size: 112.5%;', $blocks);
        $this->assertStringContainsString(':root[data-text-size="larger"] {', $blocks);
        $this->assertStringContainsString('font-size: 125%;', $blocks);
    }

    /** Same reason as the contrast blocks: the sign-in and error pages render `palette()` too. */
    public function test_the_sign_in_partial_carries_the_text_size_blocks_too(): void
    {
        $rendered = (string) view('partials.theme-tokens')->render();

        $this->assertStringContainsString(':root[data-text-size="small"] {', $rendered);
    }

    /**
     * `font-size: Npx` OR the `font:` shorthand carrying a px size
     * (`font: 700 16.8px/1.5 …`) — both set the same property, and a sweep
     * that only chased the longhand left the shorthand's own px size
     * unconverted (adversarial review: `app.css:24934`).
     *
     * ⚠️ `\bfont(?:-size)?\s*:` AND NOT A BARE `font`, so `font-family:` never
     * matches — its own value can legitimately carry a size-shaped substring
     * in a quoted name and is not this property at all.
     */
    private const PX_FONT = '/\bfont(?:-size)?\s*:[^;]*?[0-9]+(?:\.[0-9]+)?px/i';

    /**
     * ⚠️ A HARD ZERO, NOT A BUDGET — every pixel font-size in `resources/css`
     * was converted to `rem` so `data-text-size` (a root font-size percent)
     * actually scales it. Unlike the colour literal counts above, which are
     * ratcheted down file by file, this one has no floor to ratchet toward:
     * nothing here should ever need a fixed pixel size again, so a new one
     * fails the build the day it is written rather than joining a budget.
     *
     * ⚠️ EXCEPT `touch-inputs.css`, DELIBERATELY. Its two rules are Safari's
     * own zoom threshold (see that file's own docblock) and read
     * `max(16px, 1rem)` now, not a bare `16px` — the `16px` inside `max()` is
     * a real device-pixel floor, not a preference this reader set, and it is
     * also why this test cannot simply stop matching that file: `[^;]*?`
     * still finds the literal `16px` sitting inside the `max()` call. The
     * whole FILE is exempted rather than teaching the regex `max()`, because
     * a pattern that ignores `max(Npx, ...)` everywhere would ignore the
     * next real regression written the same way.
     */
    /**
     * A fixed-size avatar disc or badge keeps its initials/digit in px — the
     * box itself (`width`/`height`, a circle or a fixed pill) does not grow
     * with "text size", so letters that did would overflow or shrink away
     * from it. `Avatar.tsx`'s own `faceSize`/`fontSize` (`packages/ui/
     * components/app/Avatar.tsx`) is the Tier A twin of this same rule.
     *
     * ⚠️ BY SELECTOR, NOT BY FILE — unlike `touch-inputs.css` below, which is
     * ALL device-pixel thresholds. `user-menu.css`/`app-chrome.css` are
     * ordinary stylesheets with 37 converted declarations between them; only
     * these three rules are fixed-size discs, so only these three are
     * exempt, and a new px size written anywhere else in either file still
     * fails the build.
     *
     * @var array<string, array<int, string>>
     */
    private const PX_FONT_EXEMPT_SELECTORS = [
        'user-menu.css' => ['.user-avatar', '.user-menu-button .user-avatar'],
        'app-chrome.css' => ['.app-bar-icon-badge'],
    ];

    public function test_no_stylesheet_carries_a_pixel_font_size(): void
    {
        $problems = [];

        foreach ($this->sheets() as $name => $css) {
            if ($name === 'touch-inputs.css') {
                continue;
            }

            // Comments are prose — `literals()`'s own reason above applies
            // just as much to a sentence that happens to mention "13px".
            $code = (string) preg_replace('#/\*.*?\*/#s', '', $css);
            $exempt = self::PX_FONT_EXEMPT_SELECTORS[$name] ?? [];

            // ⚠️ ONE RULE AT A TIME, NOT ONE MATCH FOR THE WHOLE FILE — a
            // flat `selector { declarations }` scan, same shape an `@media`
            // wrapper degrades to: its own `{` opens on a nested rule before
            // this pattern's `[^{}]*` reaches a `}`, so the wrapper itself
            // never matches and every rule nested inside it still does,
            // exactly as if the file had no media query at all.
            if (preg_match_all('/([^{}]+)\{([^{}]*)\}/', $code, $rules, PREG_SET_ORDER) === 0) {
                continue;
            }

            foreach ($rules as $rule) {
                $selector = trim(preg_replace('/\s+/', ' ', $rule[1]) ?? '');
                $body = $rule[2];

                if (in_array($selector, $exempt, true)) {
                    continue;
                }

                if (preg_match(self::PX_FONT, $body, $match) === 1) {
                    $problems[] = sprintf(
                        'resources/css/%s (%s) has "%s" — use rem so text-size scales it.',
                        $name,
                        $selector,
                        trim($match[0])
                    );
                }
            }
        }

        sort($problems);

        $this->assertSame([], $problems, "Pixel font-sizes found:\n" . implode("\n", $problems));
    }

    /**
     * Views still allowed a pixel font size inside an inline `<style>` block,
     * and why each is — the same shape as `VIEW_BUDGET` above, a name rather
     * than a count because "how many" is not the question here.
     *
     * @var array<int, string>
     */
    private const STYLE_BLOCK_EXEMPT = [
        // ⚠️ MAIL CLIENTS STRIP CUSTOM PROPERTIES AND `rem` IS NO SAFER THERE
        // THAN A HEX LITERAL — `VIEW_BUDGET`'s own reasoning for the same
        // three files. An email also never carries `data-text-size`: it is
        // read in a mail client, never inside this document.
        'app/emails/notification-batch.blade.php',
        'app/emails/digest.blade.php',
        'app/emails/notification.blade.php',
        'app/emails/auth-notice.blade.php',

        // ⚠️ PUBLIC, SIGNED-OUT PAGES THAT NEVER READ A READER'S ANSWER.
        // `landing/styles.blade.php` (`landing.blade.php`'s own `@include`)
        // and `errors/layout.blade.php` (its own docblock: "asks the
        // container for nothing but the locale") both render with no admin
        // id at all — `data-text-size` is written from `AppearancePreference
        // ::forAdmin()`, which neither page ever calls. Converting either
        // page's literals would cost real work and fix nothing a reader can
        // reach: there is no `data-text-size` here to scale them.
        'landing/styles.blade.php',
        'errors/layout.blade.php',
    ];

    /**
     * ⚠️ `<style>` BLOCKS ONLY, NOT EVERY `style="…"` ATTRIBUTE. An inline
     * attribute on an ordinary view is `App\Support\Theme`'s own territory
     * covered elsewhere in this file; a `<style>` element is a whole
     * stylesheet hiding inside a view, exactly the surface `test_no_view_
     * carries_more_colour_literals_than_its_budget` already polices for hex
     * literals, restated here for pixel font sizes.
     *
     * ⚠️ COMMENTS STRIPPED BLOCK-FIRST, BOTH SYNTAXES — Blade's `{{-- --}}`
     * and CSS's `/* *‍/`, each non-greedy and dot-all, before either regex
     * ever sees the markup. Stripping a LINE-comment syntax first would let a
     * `/*` opened inside one prose sentence swallow real code before the
     * block form ever ran — this file has no line comments in either
     * language, so the only order that could go wrong does not apply, and
     * both are still removed before the `<style>` extraction to keep it that
     * way if either gains one.
     */
    public function test_no_view_style_block_carries_a_pixel_font_size(): void
    {
        $root = $this->root() . '/resources/views/';
        $problems = [];

        foreach ($this->filesUnder(rtrim($root, '/'), '.blade.php') as $path) {
            $name = str_replace($root, '', $path);

            if (in_array($name, self::STYLE_BLOCK_EXEMPT, true)) {
                continue;
            }

            $body = (string) file_get_contents($path);
            $body = (string) preg_replace('#\{\{--.*?--\}\}#s', '', $body);
            $body = (string) preg_replace('#/\*.*?\*/#s', '', $body);

            if (preg_match_all('#<style[^>]*>(.*?)</style>#is', $body, $blocks) === 0) {
                continue;
            }

            foreach ($blocks[1] as $block) {
                if (preg_match(self::PX_FONT, $block, $match) === 1) {
                    $problems[] = sprintf('resources/views/%s has "%s" — use rem so text-size scales it.', $name, trim($match[0]));
                }
            }
        }

        sort($problems);

        $this->assertSame([], $problems, "Pixel font-sizes found:\n" . implode("\n", $problems));
    }
}
