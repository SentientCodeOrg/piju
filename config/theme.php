<?php

/**
 * The product's colour tokens — the ONE place a colour is decided.
 *
 * ⚠️ THIS FILE EXISTS BECAUSE THE PALETTE WAS WRITTEN DOWN THREE TIMES. The
 * same values were in `resources/css/dispatch-shell.css` (on four wrapper
 * selectors, never on `:root`), in the former Blade sign-in layout's inline
 * `<style>` (Phase 7 replaced it with `resources/views/inertia-auth.blade.php`,
 * which reads this file's own projection through `partials.theme-tokens`
 * instead), and again in `resources/views/errors/layout.blade.php`'s.
 * Around them sat 549 hex literals and 130 rgb()/rgba() calls in 19
 * stylesheets, and two `:root` declarations in the whole tree — neither of
 * them a colour. Nothing could be themed, because there was nothing to theme.
 *
 * ⚠️ AND IT IS PHP RATHER THAN CSS BECAUSE TWO OF THOSE THREE PLACES CANNOT
 * READ A BUILT ASSET. The sign-in layout and the error layout both inline
 * their CSS on purpose — `errors/layout.blade.php` says so in its own header:
 * it asks the container for nothing but the locale, so it still renders when
 * the build is the thing that broke. A 500 page that throws `Vite manifest not
 * found` cannot tell anybody there was a 500. So the source is an array, and
 * `php artisan theme:css` projects it into `resources/css/tokens.css` for the
 * application while `partials.theme-tokens` renders the same array inline for
 * those two. Exactly the `php artisan lang:js` arrangement, for exactly the
 * same reason.
 *
 * ⚠️ THE NAMES ARE THE ONES ALREADY IN USE, and that is deliberate. Adopting
 * `dispatch-shell.css`'s existing set means the 2,930 `var()` reads across the
 * tree keep resolving while the literals are migrated file by file. One name
 * did have to change, in phase 2 rather than phase 1: `--ember*` became
 * `--accent*` across 588 references, because an ember is a COLOUR and an accent
 * is a JOB — and the whole point of the accent series is that the job stops
 * being indigo. The 34 places the comments called it "the ember tint" were
 * renamed with it: prose describing the reader's chosen hue as an ember is
 * wrong the moment they choose green.
 *
 * ⚠️ THE `dark` MAP IS A PARTIAL OVERRIDE — 34 names against light's 40, and
 * an absent name means "unchanged", never "empty". `Theme::tokens(DARK)`
 * answers `[]` rather than throwing when there is no dark map at all, which is
 * what let this file ship light-only while 679 colour literals were still
 * hard-coded; the literals are gone and the map is here.
 * See dev-docs/2026-09-03-pijuapp-dark-mode-and-accent-colours.md.
 *
 * ⚠️ A VALUE HERE IS RENDERED INTO A `<style>` BLOCK. `App\Support\Theme`
 * validates every one of them against a strict character allowlist before it
 * emits anything, so a stray `;` or `<` is a thrown exception rather than a
 * broken sheet or worse. Add a value that needs a character it rejects and
 * widen the allowlist deliberately, in that class, with a reason.
 */

return [

    /*
    |--------------------------------------------------------------------------
    | Light
    |--------------------------------------------------------------------------
    |
    | Key => value, emitted in this order as `--key: value;` on `:root`.
    | Lifted verbatim from `dispatch-shell.css`'s token block, which is where
    | they had been agreed; nothing here is a new colour.
    |
    */

    'light' => [

        // ── Ground and paper.
        'paper' => '#f4f6fb',
        'paper-deep' => '#eef1f8',
        'surface' => '#ffffff',
        'surface-2' => '#f6f8fc',

        // ── Text, four weights.
        'ink' => '#1e293b',
        'ink-soft' => '#334155',
        'muted' => '#505e74', // 6.08:1 on paper, 6.57 surface, 6.18 surface-2
        'faint' => '#5f6f85', // 4.74:1 on paper, 5.12 surface, 4.82 surface-2

        // ⚠️ THE ONE THAT MUST NOT FOLLOW THE THEME. `color: #fff` appears
        //    around a hundred times in the tree and it is almost never "the
        //    surface": it is the label on a filled button, the glyph on a
        //    coloured chip, the count in an accent pill. Migrating those to
        //    `--surface` would read identically today and turn every one of
        //    them dark-on-dark the day `--surface` does. They are a different
        //    question — what goes ON a filled colour — and they get their own
        //    token, which stays light in both themes.
        'on-accent' => '#ffffff',

        // ⚠️ AND THE ONE THAT MUST NOT FOLLOW THE THEME EITHER, FOR THE
        //    OPPOSITE REASON. `--on-accent` inverts because the accent under it
        //    inverts. This goes on a colour that came out of the DATABASE — a
        //    label's own hex, chosen to read at 14px on white and deliberately
        //    never migrated — and that ground is the same pale amber on a dark
        //    page as on a light one. Ink that followed the theme would go
        //    near-white on it: measured, #e7ecf5 on #f59e0b is 1.9:1, which is
        //    a chip whose word cannot be read at all.
        'on-colour' => '#1e293b',

        // ── Borders.
        'line' => '#e6eaf1',
        'line-soft' => '#e2e8f0',
        'line-strong' => '#d5dce8',

        // ── The accent. The values have been indigo since the shell was
        //    extracted, and #667eea is what SpaceColours::FALLBACK and
        //    TaskFieldTemplates both mean by "this product's own colour".
        //    Phase 6 makes which hue this is the reader's own choice.
        'accent' => '#667eea',
        'accent-deep' => '#5461c8',
        'accent-tint' => '#eef0fd',

        // ── Status. A fill, a tint, and — for two of them — the same hue taken
        //    down far enough to be TEXT.
        //
        //    ⚠️ `--forest`, `--gold` AND `--brick` ARE FILL COLOURS AND TWO OF
        //    THEM WERE BEING USED AS INK. Measured on this file's own paper (#f4f6fb): #0ea472 comes
        //    out at 2.96:1 and #b7791f at 3.36:1, both under WCAG AA's 4.5:1
        //    for body text — and the green was carrying the planner's single
        //    most important figure. The `-ink` pair are those hues at 4.9:1 and
        //    4.8:1 on the same ground. The FILL tokens are untouched: a 4px
        //    bar, a tint and a border have no text-contrast floor to meet.
        'forest' => '#0ea472',
        'forest-tint' => '#e5f5ee',
        'forest-ink' => '#0a7a55',
        'brick' => '#dc4a4f',
        'brick-tint' => '#fbeceb',
        'brick-ink' => '#b3261e',
        'gold' => '#b7791f',
        'gold-tint' => '#fbf0d6',
        'gold-ink' => '#96620f',
        'ink-blue' => '#5461c8',

        // ── The post-it's paper. A sub-palette of six, and the reason it is a
        //    sub-palette rather than six more surface tokens is the one
        //    `.tasks-postit`'s own header states: every other floating thing in
        //    the product is `--surface` on `--line`, because they are parts of
        //    the application showing you the application. A post-it is a piece
        //    of paper somebody stuck on the screen, and half the point of one is
        //    knowing at a glance which of the boxes on your screen is the one
        //    you put there.
        //
        //    ⚠️ THEY WERE LITERALS UNTIL DARK MODE ARRIVED, AND THAT IS EXACTLY
        //    THE FAILURE ThemeTokensTest's budget describes. `--ink` inverted
        //    with the theme and the paper did not, so a post-it on a dark page
        //    was near-white text on pale cream — the note unreadable, and the
        //    one box on screen a reader is most sure they can read.
        'note-paper' => '#fdf6d8',
        'note-paper-bar' => '#f9edc0',
        'note-line' => '#e6d38a',
        'note-line-soft' => '#ecdfa4',
        // A field standing ON the paper: lighter than it here, deeper than it
        // in the dark, which is the same sentence about the same relationship.
        'note-field' => '#fffdf3',
        'note-field-line' => '#d8c47f',

        // ⚠️ `--muted`'s OWN VALUE FAILS ON PAPER, and the review that added
        // this token is what found it: #64748b measures 4.13–4.30:1 on the
        // five `postit_colour` papers and bars above, under the 4.5:1 floor
        // the rest of the product holds text to. `--note-muted` is a second
        // property for exactly {@see LIFTED}'s reason — `.tasks-postit` sets
        // `--muted: var(--note-muted)` on itself (`shared/postit.css`), so
        // every other rule in the tree goes on reading `var(--muted)`
        // unchanged and only the post-it's own text darkens. Measured worst
        // case (lilac's bar): 4.74:1.
        'note-muted' => '#4f5d72',

        // ── Five more sub-palettes, same six-token shape as the post-it's
        //    own paper above, for `postit_colour` (`AppearancePreference::
        //    postitColours()`). `yellow` is not here — it IS the `note-*` set
        //    above, unchanged, which is why the list of names has six entries
        //    and this file has five extra palettes. `ink` on every paper and
        //    bar clears 4.5:1 and `muted` clears 4.0:1 on the paper, measured
        //    the same way the comment above measures the yellow pair.
        'postit-pink-paper' => '#fdeaf1',
        'postit-pink-paper-bar' => '#f9d7e6',
        'postit-pink-line' => '#eab3cb',
        'postit-pink-line-soft' => '#efc5d8',
        'postit-pink-field' => '#fff5f9',
        'postit-pink-field-line' => '#dba0bb',

        'postit-blue-paper' => '#e8f1fd',
        'postit-blue-paper-bar' => '#d3e6fa',
        'postit-blue-line' => '#a8c9ee',
        'postit-blue-line-soft' => '#bcd7f1',
        'postit-blue-field' => '#f5faff',
        'postit-blue-field-line' => '#96b8dc',

        'postit-green-paper' => '#e9f7ec',
        'postit-green-paper-bar' => '#d3f0d9',
        'postit-green-line' => '#a9dbb4',
        'postit-green-line-soft' => '#c0e6c8',
        'postit-green-field' => '#f5fdf6',
        'postit-green-field-line' => '#97cca3',

        'postit-orange-paper' => '#fdecdc',
        'postit-orange-paper-bar' => '#fad9bb',
        'postit-orange-line' => '#eebb8a',
        'postit-orange-line-soft' => '#f0c79f',
        'postit-orange-field' => '#fff6ee',
        'postit-orange-field-line' => '#dba873',

        'postit-lilac-paper' => '#f1eaf9',
        'postit-lilac-paper-bar' => '#e3d3f4',
        'postit-lilac-line' => '#cbaee6',
        'postit-lilac-line-soft' => '#d7c1ec',
        'postit-lilac-field' => '#f8f4fd',
        'postit-lilac-field-line' => '#b998d6',

        // ── The neutral wash under a pointer.
        //
        //    ⚠️ IT WAS A VARIABLE NOBODY DECLARED. Five rules read
        //    `var(--hover, rgba(127, 127, 127, .1))`, and because `--hover` was
        //    defined in no stylesheet in the tree, every one of them had been
        //    painting a flat grey since the day it was written — the fallback,
        //    forever. A dead variable with a plausible fallback is the quietest
        //    kind of dead code there is.
        'hover' => 'color-mix(in srgb, var(--ink) 6%, transparent)',

        // ── What a shadow and a scrim are made OF.
        //
        //    ⚠️ NOT `--ink`, AND NOT EACH OTHER. The tree draws its drops in two
        //    different darks — plain black for hairlines and modal backdrops,
        //    slate-900 for the layered elevation shadows — and both were written
        //    a hundred times as `rgba(0, 0, 0, .15)` and `rgba(15, 23, 42, .18)`.
        //    They are tokens so a dark theme can decide what a shadow even means
        //    on a dark ground, where black adds nothing and the answer is usually
        //    a lighter border instead.
        'shade' => '#000000',
        'shade-deep' => '#0f172a',

        // ── Elevation. Two shadows, not a scale: the tree uses these two.
        // ⚠️ DRAWN IN `--shade-deep` RATHER THAN A LITERAL, so a dark theme can
        //    say what a shadow is. These were `rgba(30, 41, 59, .05)`; the token
        //    is `#0f172a`, half a step deeper, which at five per cent alpha is a
        //    difference no screen shows and every dark theme needs.
        'shadow-sm' => '0 1px 2px color-mix(in srgb, var(--shade-deep) 5%, transparent), 0 4px 14px color-mix(in srgb, var(--shade-deep) 6%, transparent)',
        'shadow-md' => '0 2px 6px color-mix(in srgb, var(--shade-deep) 7%, transparent), 0 18px 40px -14px color-mix(in srgb, var(--shade-deep) 22%, transparent)',

        // ── The two families `php artisan fonts:sync` mirrors. Not colours,
        //    but the same duplication in the same three files, and the sign-in
        //    and error pages each carried their own copy of the sans stack.
        'font-display' => "'Fraunces', 'Iowan Old Style', 'Palatino Linotype', Georgia, serif",
        'font-sans' => "'Hanken Grotesk', system-ui, -apple-system, 'Segoe UI', sans-serif",
        'font-mono' => 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace',
    ],

    /*
    |--------------------------------------------------------------------------
    | Dark
    |--------------------------------------------------------------------------
    |
    | ⚠️ ONLY WHAT CHANGES. A token whose light value is DERIVED — `--hover` is
    | a mix of `--ink`, the two shadows are mixes of `--shade-deep`, the fonts
    | are fonts — needs no entry here, because the thing it derives from has
    | one. `ThemeTokensTest` enforces exactly that: every token whose light
    | value is a raw colour must appear below, and nothing may appear that is
    | not a token.
    |
    | ⚠️ `--on-accent` INVERTS, AND THAT IS THE POINT OF HAVING IT. The dark
    | accent is LIGHTER than its ground, so what goes on top of it is dark.
    | Every one of the hundred `color: #fff` rules phase 2 moved onto this token
    | follows without being touched again.
    |
    | ⚠️ AND THE STATUS HUES ARE NOT THE LIGHT ONES DIMMED. #0ea472 on #10131a
    | is a green nobody can read; these are the same hues lifted until they
    | carry on a dark ground, and their `-tint` partners are not tints at all
    | any more but deep washes.
    |
    */

    'dark' => [

        'paper' => '#10131a',
        'paper-deep' => '#0b0e15',
        'surface' => '#181d27',
        'surface-2' => '#202634',

        'ink' => '#e7ecf5',
        'ink-soft' => '#c6cede',
        'muted' => '#97a3b8',
        'faint' => '#8893a5', // 4.87:1 on surface-2, 5.99 paper

        'on-accent' => '#0d1017',

        // ⚠️ DARKER, NOT LIGHTER. The ground it sits on did not move.
        'on-colour' => '#10131a',

        'line' => '#2a3140',
        'line-soft' => '#232936',
        'line-strong' => '#3a4354',

        'accent' => '#8b9bff',
        'accent-deep' => '#a9b5ff',
        'accent-tint' => '#1d2340',

        'forest' => '#34c793',
        'forest-tint' => '#10261e',
        'forest-ink' => '#4fd6a6',
        'brick' => '#f0787c',
        'brick-tint' => '#2c1719',
        'brick-ink' => '#ff9a9a',
        'gold' => '#e7bf63',
        'gold-tint' => '#2b2214',
        'gold-ink' => '#f2d191',
        'ink-blue' => '#a9b5ff',

        // ⚠️ THE PAPER IS NOT THE LIGHT PAPER DIMMED. #fdf6d8 taken down is a
        //    grey with a yellow memory; these are the same warm hue built on a
        //    dark ground, deep enough for `--ink` (11.9:1) and `--muted`
        //    (5.8:1) and still the only warm thing on a cool page — which is
        //    the whole job. The bar stays a step DEEPER than the paper, as it
        //    is in the light, so the relationship survives the inversion.
        'note-paper' => '#2f2716',
        'note-paper-bar' => '#271f11',
        'note-line' => '#4d4022',
        'note-line-soft' => '#3d3319',
        'note-field' => '#1e1809',
        'note-field-line' => '#5a4a26',

        // ⚠️ THE SAME VALUE AS `--muted` — unlike the light map, the dark
        // `--muted` (#97a3b8) already clears 4.5:1 on all six papers, all six
        // bars and all six fields (worst case 5.80:1), so there is nothing to
        // lift. The token stays a second property regardless, because
        // `.tasks-postit` sets `--muted` FROM it — an absent dark entry would
        // read as "unchanged from light", which is wrong here in the opposite
        // direction from every other `note-*` pair.
        'note-muted' => '#97a3b8',

        // The same five sub-palettes, each hue's own deep wash rather than
        // the light paper dimmed — see the light map's own comment.
        'postit-pink-paper' => '#2f1a24',
        'postit-pink-paper-bar' => '#26141d',
        'postit-pink-line' => '#4d2c3a',
        'postit-pink-line-soft' => '#3d232e',
        'postit-pink-field' => '#1e0f16',
        'postit-pink-field-line' => '#5a3646',

        'postit-blue-paper' => '#16222f',
        'postit-blue-paper-bar' => '#111a26',
        'postit-blue-line' => '#26384d',
        'postit-blue-line-soft' => '#1e2c3d',
        'postit-blue-field' => '#0d151f',
        'postit-blue-field-line' => '#324b6a',

        'postit-green-paper' => '#16281c',
        'postit-green-paper-bar' => '#112016',
        'postit-green-line' => '#26422f',
        'postit-green-line-soft' => '#1e3426',
        'postit-green-field' => '#0d1810',
        'postit-green-field-line' => '#325a3c',

        'postit-orange-paper' => '#2f2213',
        'postit-orange-paper-bar' => '#26190d',
        'postit-orange-line' => '#4d3a20',
        'postit-orange-line-soft' => '#3d2e19',
        'postit-orange-field' => '#1e1509',
        'postit-orange-field-line' => '#5a441f',

        'postit-lilac-paper' => '#241a2f',
        'postit-lilac-paper-bar' => '#1c1426',
        'postit-lilac-line' => '#3c2c4d',
        'postit-lilac-line-soft' => '#2f223d',
        'postit-lilac-field' => '#160f1e',
        'postit-lilac-field-line' => '#4a3860',

        // ⚠️ BOTH BLACK ON A DARK GROUND. A shadow is a hole, and #0f172a over
        //    #10131a is not one — it is a slightly bluer patch of the same
        //    dark. The elevation that survives here comes from `--surface`
        //    being lighter than `--paper`, not from the drop.
        'shade' => '#000000',
        'shade-deep' => '#000000',
    ],

    /*
    |--------------------------------------------------------------------------
    | High contrast
    |--------------------------------------------------------------------------
    |
    | Two PARTIAL override maps, one per theme, the same six names in both:
    | `ink-soft`, `muted`, `faint` (the secondary/tertiary text) and `line`,
    | `line-soft`, `line-strong` (the borders). Same hues as the base maps
    | above, pushed further from their ground so `muted`/`faint`/`ink-soft`
    | clear 7:1 against `paper`, `surface` and `surface-2` (WCAG AAA) and the
    | three border tokens clear 3:1 against `surface` (WCAG non-text). Nothing
    | else — accents, status and note-paper keep their own contrast story.
    |
    */

    /*
    |--------------------------------------------------------------------------
    | Pure black (OLED)
    |--------------------------------------------------------------------------
    |
    | A PARTIAL override of `dark`, GROUNDS ONLY: `paper`/`paper-deep` go true
    | black, `surface`/`surface-2` step up from it, elevation order kept
    | (`surface` lighter than `paper`, `surface-2` lighter than `surface`, as
    | in the base dark map). Text, borders and accents are untouched — they
    | keep the measured pairs `dark` already carries, and `dark-contrast` owns
    | the same two token families for its own reason, so the two never name
    | the same key. Darkening only the ground can only raise every existing
    | contrast ratio, never lower one.
    |
    | ⚠️ `surface`/`surface-2` ARE A VISIBLE STEP UP FROM `#000000`, NOT A
    | WHISPER OF ONE. An earlier draft (`#0c0d10`/`#15171c`) measured 1.08:1
    | against pure black — under WCAG's own "just noticeable" floor, so a
    | card on the page read as flat black with a hairline round it rather
    | than a raised surface. `#16181d` clears 1.18:1 and `#1f2229` clears
    | 1.32:1, both against `#000000`; `ThemeTokensTest`'s own elevation-step
    | assertion holds every future value here to at least 1.15:1.
    |
    */

    'dark-black' => [
        'paper' => '#000000',
        'paper-deep' => '#000000',
        'surface' => '#16181d',
        'surface-2' => '#1f2229',
    ],

    'light-contrast' => [
        'ink-soft' => '#334155',
        'muted' => '#3f4a5c',
        'faint' => '#495465',
        'line' => '#7486a8',
        'line-soft' => '#7b8bab',
        'line-strong' => '#6a7c9c',
        // ⚠️ THE POST-IT'S OWN, MEASURED AGAINST THE PAPER, NOT `--surface`
        // — same reason `--note-muted` itself exists. Worst case (lilac's
        // bar): 7.43:1.
        'note-muted' => '#36404f',
    ],

    'dark-contrast' => [
        'ink-soft' => '#c6cede',
        'muted' => '#b6bfce',
        'faint' => '#a8b2c3',
        'line' => '#6b7a96',
        'line-soft' => '#627089',
        'line-strong' => '#74839f',
        // ⚠️ THE SAME VALUE AS `--muted`'s OWN dark-contrast entry — it
        // already clears 7:1 on every one of the six dark papers, bars and
        // fields (worst case, yellow's bar: 7.97:1), so there is nothing this
        // sub-palette needs that is not already sitting in `muted` above.
        'note-muted' => '#b6bfce',
    ],

    /*
    |--------------------------------------------------------------------------
    | The accent series
    |--------------------------------------------------------------------------
    |
    | One hue the reader picks, applied to the primary button, links, the
    | focused field, the active rail item and the today marker — and to nothing
    | else. A reader who wants an orange product should not get an orange
    | background.
    |
    | ⚠️ A SPACE STORES A HEX; AN ACCENT STORES A NAME, AND THE DIFFERENCE IS
    | NOT TIDINESS. A board's colour is a label: its job is to be told apart
    | from the eleven others in the rail, which is what SpaceColours' docblock
    | describes, and nothing is ever printed on top of it. An accent is a
    | BACKGROUND WITH TEXT ON IT — the primary button's label, the active rail
    | item, the focus ring against the field it surrounds. Contrast is a promise
    | and a free hex cannot keep it: somebody picks #ffe600 and the button's
    | white label disappears in both themes at once. Storing the name means the
    | pair for the theme in force is LOOKED UP, never derived.
    |
    | ⚠️ AND THAT IS ALSO WHY THIS IS NOT `SpaceColours::CHOICES`. Those ten are
    | chosen to read at 14px ON WHITE, which its docblock states outright. That
    | is a different question from "is white legible on this", and #84cc16 lime
    | answers the first yes and the second no.
    |
    | ⚠️ `tint` AND `on` ARE PART OF THE ENTRY RATHER THAN COMPUTED. A wash has
    | no legibility floor and could be a `color-mix`; the ink on top has the
    | only floor that matters, so it is stated and tested rather than derived
    | and hoped for. ThemeTokensTest measures every pair in both themes.
    |
    */

    'default_accent' => 'indigo',

    /**
     * Every colour a post-it may wear, in the order the settings screen and
     * the picker draw them — the same "one list" `accents` above states for
     * itself. `yellow` needs no tokens of its own: it IS `note-*`. The other
     * five each name a `postit-{name}-*` sub-palette above.
     */
    'postit_colours' => ['yellow', 'pink', 'blue', 'green', 'orange', 'lilac'],

    'accents' => [

        // ⚠️ THE PRODUCT'S OWN, AND THE FALLBACK EVERYWHERE. #667eea is what
        //    SpaceColours::FALLBACK and TaskFieldTemplates both mean by "this
        //    product's colour"; a second idea of that is worse than an
        //    unexciting first one.
        'indigo' => [
            'light' => ['accent' => '#667eea', 'deep' => '#5461c8', 'tint' => '#eef0fd', 'on' => '#ffffff'],
            'dark' => ['accent' => '#8b9bff', 'deep' => '#a9b5ff', 'tint' => '#1d2340', 'on' => '#0d1017'],
        ],
        'blue' => [
            'light' => ['accent' => '#2563eb', 'deep' => '#1d4ed8', 'tint' => '#e8effd', 'on' => '#ffffff'],
            'dark' => ['accent' => '#6ba5ff', 'deep' => '#8dbaff', 'tint' => '#16233a', 'on' => '#0b0f18'],
        ],
        'teal' => [
            'light' => ['accent' => '#0d9488', 'deep' => '#0f766e', 'tint' => '#e2f5f2', 'on' => '#ffffff'],
            'dark' => ['accent' => '#3fd0c0', 'deep' => '#6fdfd2', 'tint' => '#0f2a28', 'on' => '#06201d'],
        ],
        'green' => [
            'light' => ['accent' => '#0e8a5f', 'deep' => '#0a7048', 'tint' => '#e6f4ee', 'on' => '#ffffff'],
            'dark' => ['accent' => '#43cf95', 'deep' => '#6fdfb0', 'tint' => '#0f2a20', 'on' => '#05231a'],
        ],
        'amber' => [
            'light' => ['accent' => '#b45309', 'deep' => '#92400e', 'tint' => '#fdf1dc', 'on' => '#ffffff'],
            'dark' => ['accent' => '#e8b45f', 'deep' => '#f0cb8b', 'tint' => '#2a2113', 'on' => '#1c1508'],
        ],
        'red' => [
            'light' => ['accent' => '#dc2626', 'deep' => '#b91c1c', 'tint' => '#fdecec', 'on' => '#ffffff'],
            'dark' => ['accent' => '#f5787c', 'deep' => '#ff9ba0', 'tint' => '#2c1618', 'on' => '#1a0c0e'],
        ],
        'pink' => [
            'light' => ['accent' => '#be185d', 'deep' => '#9d174d', 'tint' => '#fdeaf2', 'on' => '#ffffff'],
            'dark' => ['accent' => '#f472b6', 'deep' => '#f9a3cd', 'tint' => '#2c1524', 'on' => '#1a0a14'],
        ],
        'slate' => [
            'light' => ['accent' => '#475569', 'deep' => '#334155', 'tint' => '#eef1f6', 'on' => '#ffffff'],
            'dark' => ['accent' => '#9aa8bd', 'deep' => '#b8c3d4', 'tint' => '#232a36', 'on' => '#0d1017'],
        ],
    ],
];
