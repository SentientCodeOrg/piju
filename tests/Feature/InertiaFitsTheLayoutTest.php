<?php

namespace Tests\Feature;

use App\Models\User;
use App\Services\TenantProvisioner;
use App\Support\Tenancy\TenantContext;
use DOMDocument;
use DOMElement;
use Illuminate\Support\Facades\DB;
use Tests\Support\FindsFiles;
use Tests\TestCase;

/**
 * Nothing requires the page to be a direct child of the content wrapper.
 *
 * ⚠️ BECAUSE THE WRAPPER CHANGED HANDS ONCE AND MAY AGAIN. Until Phase 3 the
 * layout rendered `<div class="app-section">` and Inertia put its own div
 * inside it, so a React screen's outermost element was a grandchild and any
 * rule written `:has(> …)` or `.app-section > …` silently stopped matching.
 * Since Phase 3 the React shell draws `.app-page > .app-section > {screen}`
 * itself and the screen IS a direct child again — and Phase 7's server render
 * will put a wrapper of its own somewhere in between. Directness was never
 * part of any rule's intent; keeping every rule descendant-based is what lets
 * the wrapper move without a dark-mode regression nobody's suite can see.
 *
 * Measured on 2026-09-05, the day Trash became the first React screen:
 * `.app-section:has(> .tasks-shell)` is what removes the default white card
 * behind a page, and with the extra div in place it stopped firing — so in DARK
 * MODE the bin was a white slab around a dark screen. The PHP suite asserts
 * props and saw nothing, `tests/js` never loads a stylesheet, and in light mode
 * a white card is what it is supposed to look like. It was reported from a
 * browser, which was the only place it could be.
 *
 * ⚠️ THE FIX IS NEVER TO DELETE THE RULE, ALWAYS TO WIDEN IT. Directness was
 * not part of the intent — "this section holds a shell, so do not draw a card
 * behind it" is true at any depth. A descendant `:has()` says that and survives
 * a wrapper.
 *
 * ⚠️ AND THIS ONLY COVERS THE ONE WRAPPER THE LAYOUT OWNS. Deeper `:has(> …)`
 * rules inside a page's own markup are that page's business and are not
 * touched by Inertia; there are 18 of them and they are all fine.
 *
 * ⚠️ IT USED TO SAY "NO CONTAINER", AND FOUR OF ITS SEVEN TESTS STILL READ
 * FILES AND NOTHING ELSE. The two page-6 guards below cannot: one walks the
 * ANCESTORS of `#tasks-drawer` in a rendered document, and the other asks
 * whether a shared prop resolved on a request that carried `X-Inertia`.
 * Neither is a fact about a template's text — a string assertion on include
 * order would pass the day somebody wraps the include in a div, and a template
 * cannot be read for what a middleware decided. So this class extends
 * `Tests\TestCase` now, and the four file readers pay a boot for it.
 *
 * ⚠️ AND THE PREMISE TEST BELOW IS A THIRD KIND, SINCE THE STANDALONE-DOCUMENT
 * FLIP: half source, half response. Whether this view extends another is a
 * compile-time fact only the source can state (a rendered document looks the
 * same either way); whether every real request still gets the Inertia pair is
 * a fact only a response can state (the source states an intent, not an
 * outcome) — see that test's own docblock.
 */
class InertiaFitsTheLayoutTest extends TestCase
{
    use FindsFiles;

    /** The wrappers the layout renders around a page, which Inertia now nests inside. */
    private const WRAPPERS = ['.app-section', '.app-page'];

    private int $tenant;

    private int $space;

    protected function setUp(): void
    {
        parent::setUp();

        DB::connection('pgsql_provisioning')->table('users')->insert([
            'id' => 971, 'name' => 'layout', 'email' => 'layout@inertia.test',
            'password' => 'x', 'is_superadmin' => false, 'full_name' => 'Layout Reader',
        ]);

        $this->tenant = (new TenantProvisioner())->workspace('Layout Org', ownerId: 971);

        TenantContext::apply([$this->tenant], $this->tenant);

        $this->space = (int) DB::table('spaces')->insertGetId([
            'name' => 'Marketing', 'visibility' => 'private', 'owner_user_id' => 971, 'created_by' => 971,
            'icon' => 'fas fa-star', 'color' => '#123456',
            'created_at' => now(), 'updated_at' => now(),
        ]);

        DB::table('space_members')->insert([
            'space_id' => $this->space, 'user_id' => 971, 'role' => 'owner',
            'created_by' => 971, 'created_at' => now(),
        ]);
    }

    /** A reader with one board, on a React screen that needs no props of its own. */
    private function asReader()
    {
        return $this->withoutMiddleware(\App\Http\Middleware\SeedTasksDemoSpace::class)
            ->actingAs(User::find(971))
            ->withSession(['active_tenant_id' => $this->tenant]);
    }

    private function root(): string
    {
        return dirname(__DIR__, 2);
    }

    /**
     * ⚠️ THE PREMISE, REWRITTEN FOR THE STANDALONE DOCUMENT. Until
     * `4644ffcf port(join)` this view extended `app.layouts.admin` with
     * `['reactShell' => true]`, and `@section('content')` was where the pair
     * below landed inside that layout's own `@yield('content')`. There is no
     * layout to extend any more — that commit took the last Blade page that
     * needed one — so neither literal exists in this file as CODE any more;
     * asserting for them the old way would be guarding a structure nobody
     * renders, exactly the failure this docblock always warned about.
     *
     * ⚠️ AND AN EARLIER DRAFT OF THIS FIX PASSED BY ACCIDENT, which is why
     * both checks below strip comments first. `@extends` and `'reactShell' =>
     * true` both still appear, spelled out, in this view's OWN prose — as
     * history ("it used to extend…", "wrapped in `@if (!($reactShell ??
     * false))`") — so a source check that does not strip `{{-- … --}}` first
     * finds them there and passes having proved nothing, the same trap
     * `test_the_guest_root_view_writes_its_own_pair_and_never_calls_inertia()`
     * already guards its own `@inertia` check against.
     *
     * ⚠️ TWO DIFFERENT KINDS OF FACT, TWO DIFFERENT SURFACES. Whether this
     * view extends another is a compile-time fact `@extends` states or does
     * not — nothing about a rendered response can prove its ABSENCE, since the
     * output looks identical whether the pair was composed through a layout
     * chain or written by hand — so that half stays a comment-stripped source
     * check, on the same footing as this file's other load-order pins. What
     * `'reactShell' => true` used to guarantee — that EVERY request through
     * this view gets the Inertia pair, unconditionally — is a fact about what
     * ships, not about what is written, so that half is asked of a real
     * response instead, per this file's own docblock on why the two page-6
     * guards below cannot be file reads either.
     */
    public function test_the_root_view_extends_nothing_and_always_ships_the_inertia_pair(): void
    {
        $view = (string) file_get_contents($this->root() . '/resources/views/inertia.blade.php');
        $withoutComments = (string) preg_replace('/\{\{--.*?--\}\}/s', '', $view);

        $this->assertDoesNotMatchRegularExpression(
            '/@extends\s*\(/',
            $withoutComments,
            'the root view must extend nothing — see its own docblock on why a layout with one extender stopped being a layout'
        );

        // ⚠️ NOT `@inertia`. The root element is written by hand; what
        // Inertia's client needs is the page as a JSON script and a root with
        // the same id, which is what the directive emits — read the directive
        // (vendor/inertiajs/inertia-laravel/src/Directive.php) before
        // changing either line, because the client reads the SCRIPT.
        //
        // ⚠️ FIVE FLAGS, NOT FOUR. `JSON_UNESCAPED_UNICODE` rides beside the
        // four `JSON_HEX_*` flags without weakening any of them — it changes
        // none of `<`, `>`, `&`, `'`, `"`, only whether a non-ASCII byte
        // leaves PHP as itself or as `\uXXXX`. See the view's own docblock.
        $this->assertStringContainsString(
            '<script data-page="app" type="application/json">{!! json_encode($page, JSON_HEX_TAG | JSON_HEX_AMP | JSON_HEX_APOS | JSON_HEX_QUOT | JSON_UNESCAPED_UNICODE) !!}</script>',
            $withoutComments
        );
        $this->assertStringContainsString('<div id="app">', $withoutComments);

        // ⚠️ AND EVERY REAL REQUEST GETS THE PAIR — the question `'reactShell'
        // => true` actually answered before the flip ("does the reader get
        // it"), asked here of an actual response rather than of the source
        // that used to carry the flag. This view is the only root view a
        // signed-in request renders through (`AppServiceProvider`), so
        // "extends nothing" above already makes the pair unconditional; this
        // is that promise, checked rather than assumed.
        $html = $this->asReader()->get('/trash')->assertOk()->getContent();

        $this->assertStringContainsString('<script data-page="app" type="application/json">', $html);
        $this->assertStringContainsString('<div id="app">', $html);
    }

    /**
     * The guest root view — `inertia-auth.blade.php`, Phase 7's second root
     * view for the sign-in host. Unlike the premise test above, this reads
     * files rather than asserting behaviour, because rendering it needs a
     * real `$page`/SSR gateway no request in this suite renders (the sign-in
     * host is a second root view on a second host) cannot be leant on; `GuestScreenTest` (a Laravel `Tests\TestCase`) covers the
     * behaviour this view's markup exists to produce.
     *
     * See dev-docs/2026-09-06-pijuapp-phase7-sign-in-host-and-public-pages.md
     * §3.4 and §6.
     */
    public function test_the_guest_root_view_writes_its_own_pair_and_never_calls_inertia(): void
    {
        $view = (string) file_get_contents($this->root() . '/resources/views/inertia-auth.blade.php');

        // ⚠️ NOT `@inertia`, OUTSIDE THE COMMENT THAT SAYS SO. `Directive.
        // php:24` encodes the page with none of the four JSON_HEX_* flags,
        // which is exactly the gap this view's own hand-written pair exists
        // to close — its `{{-- … --}}` docblock says as much, in words that
        // themselves contain `@inertia`, so the comment is stripped before
        // this checks for the directive itself. `\b` after `@inertia` is what
        // tells the directive apart from `@inertiaHead`: there is no word
        // boundary between the `a` and the `H` of `@inertiaHead`, so this
        // pattern matches the bare directive only.
        $withoutComments = (string) preg_replace('/\{\{--.*?--\}\}/s', '', $view);

        $this->assertDoesNotMatchRegularExpression('/@inertia\b/', $withoutComments);
        $this->assertStringContainsString('@inertiaHead', $view);

        // The fallback pair, written by hand, with all five flags — the four
        // `JSON_HEX_*` guards plus `JSON_UNESCAPED_UNICODE`, which this view's
        // own docblock argues for at length: it guards nothing, it only stops
        // every accented word and every non-ASCII workspace name from leaving
        // PHP as `\uXXXX`.
        $this->assertStringContainsString(
            '<script data-page="app" type="application/json">{!! json_encode($page, JSON_HEX_TAG | JSON_HEX_AMP | JSON_HEX_APOS | JSON_HEX_QUOT | JSON_UNESCAPED_UNICODE) !!}</script>',
            $view
        );
        $this->assertStringContainsString('<div id="app"></div>', $view);

        // Neither the signed-in layout nor its directive is in play here.
        $this->assertStringNotContainsString("@extends('app.layouts.admin'", $view);
    }

    /**
     * ⚠️ THE BOX REACT MOUNTS INTO HAS TO BE GIVEN A WIDTH, AND ONLY THIS
     * FILE CAN GIVE IT ONE. `<main class="card">` used to be the flex item of
     * the body itself; `#app` is now, and a flex item whose `width` is `auto`
     * takes its MAX-CONTENT size — against which the card's own `width: 100%`
     * resolves to `auto` in turn. Without this rule `/login` renders as wide
     * as its longest unwrapped line (~314px, the foot row), the same page in
     * Spanish renders wider, `/login/app/declined` renders narrowest of the
     * eight, and a `role="alert"` sentence widens the card mid-flow. Nothing
     * in the React tree can fix that from the inside, and no test that renders
     * a component can see it: it is a fact about the document.
     */
    public function test_the_guest_root_view_sizes_the_box_react_mounts_into(): void
    {
        $view = (string) file_get_contents($this->root() . '/resources/views/inertia-auth.blade.php');

        $withoutComments = (string) preg_replace('/\{\{--.*?--\}\}/s', '', $view);

        $this->assertMatchesRegularExpression(
            '/#app\s*\{[^}]*\bwidth:\s*100%/',
            $withoutComments,
            'the guest document must give #app a real width, or the card measures its own longest sentence'
        );

        $this->assertMatchesRegularExpression(
            '/#app\s*\{[^}]*\bmax-width:\s*380px/',
            $withoutComments,
            "the card's 380px cap belongs on the flex item, which is #app"
        );
    }

    /**
     * The `react-native-stylesheet` placeholder: present only in the
     * SSR-absent branch, never unconditionally and never inside the SSR
     * branch too (which would be a second element sharing RNW's own id the
     * moment SSR actually answers). See plan §3.3's warning on where the two
     * paths would otherwise disagree in the cascade.
     */
    public function test_the_guest_root_view_carries_the_rnw_placeholder_only_when_ssr_did_not_answer(): void
    {
        $view = (string) file_get_contents($this->root() . '/resources/views/inertia-auth.blade.php');

        $this->assertStringContainsString('<style id="react-native-stylesheet"></style>', $view);

        $unlessPos = strpos($view, '@unless ($ssr)');
        $placeholderPos = strpos($view, '<style id="react-native-stylesheet"></style>');
        $endUnlessPos = strpos($view, '@endunless');

        $this->assertNotFalse($unlessPos);
        $this->assertNotFalse($placeholderPos);
        $this->assertNotFalse($endUnlessPos);
        $this->assertGreaterThan($unlessPos, $placeholderPos, 'the placeholder must be inside the @unless ($ssr) block');
        $this->assertLessThan($endUnlessPos, $placeholderPos, 'the placeholder must be inside the @unless ($ssr) block');

        // And only one such element in the whole document — not also printed
        // unconditionally somewhere else.
        $this->assertSame(1, substr_count($view, '<style id="react-native-stylesheet">'));
    }

    public function test_no_stylesheet_requires_the_page_to_be_a_direct_child(): void
    {
        $problems = [];

        foreach ($this->filesUnder($this->root() . '/resources/css', '.css') as $file) {
            $relative = str_replace($this->root() . '/', '', $file);

            foreach (explode("\n", (string) file_get_contents($file)) as $number => $line) {
                foreach (self::WRAPPERS as $wrapper) {
                    $quoted = preg_quote($wrapper, '#');

                    // `.app-section > x` and `.app-section:has(> x)` alike:
                    // both name a child of a wrapper that now has Inertia's div
                    // in it.
                    if (preg_match('#' . $quoted . '\s*(>|:has\(\s*>)#', $line) === 1) {
                        $problems[] = sprintf('%s:%d %s', $relative, $number + 1, trim($line));
                    }
                }
            }
        }

        sort($problems);

        $this->assertSame(
            [],
            $problems,
            "Inertia renders a div between the layout's wrapper and the page, so these will not match on a React screen:\n"
            . implode("\n", $problems)
        );
    }

    /**
     * ⚠️ INVERTED BY THE STAGE 2 FLIP, 2026-09-08 — this test used to prove
     * the drawer partial was a SIBLING of `#app` on an Inertia document, and
     * now proves it is not on one at all. `inertia.blade.php` no longer
     * `@include`s `app.partials.task-drawer`: the React panel
     * (`TaskPanelHost`, mounted by `Shell.tsx`) is what answers a press on
     * every Inertia page, and `seams.ts`'s `openDrawer`/`closeDrawer` write to
     * `taskPanelStore.ts` instead of calling `window.TasksDrawer`.
     *
     * ⚠️ THE OLD REASON IS KEPT BECAUSE IT IS WHY THE INCLUDE COULD NEVER
     * SIMPLY MOVE. `resources/js/pages/inertia.tsx:111` does
     * `createRoot(el).render(app)` where `el` is `#app`, and React CLEARS that
     * element's children on its first commit. Every Blade page includes the
     * partial inside its own `@section('content')` immediately before
     * `@endsection`; done here that lands INSIDE `<div id="app">` and the
     * drawer is deleted on every load, silently — no error, no missing
     * element in the source, just a task row that opens nothing. Anyone
     * restoring the include on this document has to solve that again, so the
     * paragraph stays.
     *
     * ⚠️ AND THE VANILLA IS NOT RETIRED, which is the half a bare
     * `assertNull` would let rot. This asserts BOTH sides of the boundary:
     * absent on an Inertia document, present and still a sibling of nothing in
     * particular on a Blade one. A test that only proved the absence would
     * pass just as well the day somebody deleted the partial outright.
     *
     * ⚠️ THE BLADE EXEMPLAR RAN OUT, AND THE VANILLA DRAWER WENT WITH IT —
     * exactly as this docblock's own earlier paragraph said it would the day
     * it did: "`/mine` is the last one left, and only while
     * `config('tasks.react_mine')` is false… When that flag flips for good,
     * this half has nothing left to point at and the vanilla drawer is
     * retired; that is the moment to delete it, not to find a fourth page."
     * `space.blade.php` and `plan.blade.php` went first (stated above);
     * `my-tasks.blade.php` and `config/tasks.php`'s `react_mine` key are both
     * deleted now too, and
     * `resources/views/app/partials/task-drawer.blade.php` — `web/drawer.ts`'s
     * last `@include`r — is deleted with them. There is no fourth page, and
     * no Blade side of the boundary left to assert: the SUBJECT of that half
     * is gone, not merely its guard, so it is removed here rather than left
     * pointing at a partial that cannot exist. The Inertia half below is
     * untouched and still has real teeth — it does not need a Blade sibling
     * to be non-vacuous, it needs `#app` (the premise) and no `#tasks-drawer`
     * beside it.
     */
    public function test_the_task_drawer_is_off_every_inertia_document(): void
    {
        $html = $this->asReader()->get('/trash')->assertOk()->getContent();

        $document = new DOMDocument();
        $previous = libxml_use_internal_errors(true);
        $document->loadHTML('<?xml encoding="utf-8" ?>' . $html);
        libxml_clear_errors();
        libxml_use_internal_errors($previous);

        $this->assertNotNull($document->getElementById('app'), 'the premise: this document has a React root');
        $this->assertNull(
            $document->getElementById('tasks-drawer'),
            'stage 2 is on: an Inertia document must carry no #tasks-drawer, or task-drawer.js reaches past its own `if (!drawer) return` and two panels answer the same press'
        );
    }

    /**
     * The four dialog windows phase 8 part 2b round 4a took out of Blade, and
     * the four ids that must never come back to an Inertia document.
     *
     * ⚠️ MOUNTING THE REACT HOSTS AND DELETING THE BLADE HAD TO BE ONE CHANGE,
     * AND THIS IS THE TEST THAT SAYS SO. Each of the four partials shipped its
     * own vanilla driver beside its own markup, and each driver assigned the
     * same `window.Tasks*` name the React store assigns at import time:
     *   - `prompt-dialog.js` and `web/chrome/promptStore.ts` both write
     *     `window.TasksPrompt` bare. With both on the page the winner is
     *     whichever deferred module the document happens to run last — the
     *     Blade one won only by line number.
     *   - `event-detail.js` and `web/chrome/EventDetailDialogHost.tsx` each
     *     bind a `document` listener over the identical chip selector. One
     *     press, two panels.
     *   - `block-repeat.js` and `delete-dialog.js` are the same shape of
     *     collision on `window.TasksBlockRepeat` / `window.TasksDeleteDialog`.
     * So restoring any one of these four includes is not "a little dead
     * markup" — it is a coin toss over which implementation answers, which is
     * why this asserts the rendered document rather than trusting the view.
     *
     * ⚠️ THE DOM, NOT `assertDontSee`. An `assertDontSee` on app markup passes
     * for free on an Inertia document — `#app` is a static skeleton and almost
     * no app markup ships in the source at all — so a string search here would
     * be one of this suite's vacuous negatives. `#app` being present is the
     * premise; the four ids being absent beside it is the claim.
     *
     * ⚠️ AND THE VIEW'S OWN SOURCE, BECAUSE THE DOM HALF ALONE WOULD PASS FOR
     * THE WRONG REASON. With the partials deleted, restoring an `@include`
     * makes Blade throw rather than render the id, so the DOM half would fail
     * on a 500 and tell the reader nothing about what they did. Reading the
     * root view names the exact line that came back — and it is also the half
     * that still has teeth the day somebody restores a partial AND its
     * include together.
     */
    public function test_the_four_react_dialog_windows_are_off_every_inertia_document(): void
    {
        $html = $this->asReader()->get('/trash')->assertOk()->getContent();

        $document = new DOMDocument();
        $previous = libxml_use_internal_errors(true);
        $document->loadHTML('<?xml encoding="utf-8" ?>' . $html);
        libxml_clear_errors();
        libxml_use_internal_errors($previous);

        $this->assertNotNull($document->getElementById('app'), 'the premise: this document has a React root');

        $windows = [
            'tasks-prompt-modal' => 'resources/js/web/chrome/PromptDialogHost.tsx',
            'tasks-delete-modal' => 'resources/js/web/chrome/DeleteDialogHost.tsx',
            'tasks-block-repeat-modal' => 'resources/js/web/chrome/BlockRepeatDialogHost.tsx',
            'tasks-event-detail-modal' => 'resources/js/web/chrome/EventDetailDialogHost.tsx',
        ];

        foreach ($windows as $id => $host) {
            $this->assertNull($document->getElementById($id), sprintf(
                'an Inertia document must carry no #%s — %s is mounted from web/chrome/Shell.tsx and'
                . ' publishes the same window.Tasks* seam the deleted vanilla driver did, so two of'
                . ' them on one page is a coin toss over which one answers a press.',
                $id,
                $host
            ));
        }

        $root = (string) file_get_contents(base_path('resources/views/inertia.blade.php'));

        // ⚠️ `app.partials.task-dialogs` JOINED THIS LIST IN ROUND 5 (2026-09-18),
        // AND IT IS THE LAST ONE. Until then it was asserted PRESENT, with the
        // note "it survives for the MERGE dialog, which `app/task-drawer.js`
        // drives and which retires with that file in round 5" — that round has
        // happened. The partial, its `#tasks-merge-modal` markup and the
        // `window.TASKS_ME` it published are deleted along with
        // `resources/js/app/task-drawer.js`, which was the only reader of
        // either. Merge is not lost with them: `web/app/task/TaskSurface.tsx`
        // drives it and `ui/app/task/TaskDialogs.tsx` draws it, as React state
        // over the panel rather than a UIkit window beside `#app`.
        foreach ([
            'app.partials.prompt-dialog',
            'app.partials.block-repeat',
            'app.partials.event-detail',
            'app.partials.task-dialogs',
        ] as $partial) {
            $this->assertStringNotContainsString("@include('" . $partial . "')", $root, sprintf(
                "%s is back in the root view. Its partial and its driver are deleted; see this test's"
                . ' own docblock for what including it alongside the React host does.',
                $partial
            ));
        }

        // ⚠️ AND THE MERGE DIALOG'S OWN ID JOINS THE ABSENT FOUR ABOVE, ASKED
        // OF THE RENDERED DOCUMENT FOR THE SAME REASON THEY ARE. It is not in
        // the `$windows` map because there is no `window.Tasks*` seam to
        // collide over — the React merge dialog is component state inside
        // `TaskSurface.tsx`, not a global — so what a returning
        // `#tasks-merge-modal` would be is a second, permanently hidden UIkit window
        // that `isOverlayExempt()` no longer spares.
        $this->assertNull(
            $document->getElementById('tasks-merge-modal'),
            'an Inertia document must carry no #tasks-merge-modal — the merge dialog is TaskDialogs.tsx now,'
            . ' and this node was the last bare `uk-modal` attribute in the product, which round 5 retired'
            . " from web/chrome/overlayInert.ts's isOverlayExempt()."
        );

        foreach ([
            'resources/views/app/partials/prompt-dialog.blade.php',
            'resources/views/app/partials/block-repeat.blade.php',
            'resources/views/app/partials/event-detail.blade.php',
            'resources/views/app/partials/task-dialogs.blade.php',
            'resources/js/app/prompt-dialog.js',
            'resources/js/app/delete-dialog.js',
            'resources/js/app/block-repeat.js',
            'resources/js/app/event-detail.js',
            'resources/js/app/task-drawer.js',
        ] as $gone) {
            $this->assertFileDoesNotExist(base_path($gone));
        }
    }

    /**
     * ⚠️ THE LIVE BOOT IS A DOCUMENT THING, NOT A VISIT THING.
     * `resources/views/inertia.blade.php` renders exactly once per document —
     * an Inertia visit carries `X-Inertia` and never re-renders the root view —
     * so `HandleInertiaRequests`'s `live` prop resolves `visibleSpaceIds()` on a
     * document request and answers `null` on a visit. Resolving it on every
     * visit would be a query per navigation for a script tag that is already in
     * the page, and it would be the same answer every time: the set is
     * READER-scoped, not page-scoped.
     *
     * ⚠️ AND THE SCREEN IS `/stats`, NOT `/trash`, ON PURPOSE. The PROP is
     * shared and reaches every Inertia document; the BOOT is gated on
     * `appShell` (`inertia.blade.php`), because Blade included
     * `app.partials.live` on exactly three views and an account or `/system`
     * screen booted no socket at all. `/trash` predates `RendersAppScreen` and
     * sends no `appShell`, so it carries the prop and subscribes to nothing —
     * which is the status quo it has always had, not a loss. `/stats` is an
     * app screen that sends the flag, so it is where the boot can be seen.
     * {@see \Tests\Feature\ProfileTest::test_the_page_and_the_dialog_carry_the_same_payload}
     * for the other half: the prop reaching a screen that does not boot it.
     */
    public function test_the_live_boot_is_written_on_a_document_and_not_on_a_visit(): void
    {
        $document = $this->asReader()->get('/stats')->assertOk();

        $props = (array) ($document->viewData('page')['props'] ?? []);

        $this->assertArrayHasKey('live', $props);
        $this->assertIsArray($props['live']);
        $this->assertSame([$this->space], $props['live']['spaces']);
        $this->assertArrayHasKey('hold', $props['live']);

        // The boot itself: the guard `live.blade.php:49` keeps, fed by the prop.
        $html = (string) $document->getContent();

        $this->assertStringContainsString('window.TASKS_LIVE', $html);
        $this->assertStringContainsString('pages/inertia.tsx', $html);

        // And on a visit — same reader, same route, two headers different.
        // ⚠️ THE VERSION HEADER IS NOT DECORATION: without it Inertia answers
        // 409 + `X-Inertia-Location` (the asset-version mismatch that makes a
        // stale browser reload) and the props never resolve at all. Read from
        // the middleware itself rather than restated here.
        $visit = $this->asReader()->get('/trash', [
            'X-Inertia' => 'true',
            'X-Inertia-Version' => (string) (new \App\Http\Middleware\HandleInertiaRequests())->version(request()),
        ])->assertOk();

        $visited = (array) ($visit->json('props') ?? []);

        $this->assertArrayHasKey('live', $visited, 'the prop must be sent and null, not simply absent');
        $this->assertNull($visited['live']);
    }
}
