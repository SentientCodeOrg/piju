<?php

namespace Tests\Feature;

use App\Http\Middleware\SeedTasksDemoSpace;
use App\Models\User;
use App\Services\TenantProvisioner;
use App\Services\WorkspaceDeletion;
use App\Support\Tenancy\TenantContext;
use DOMDocument;
use DOMXPath;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Tests\TestCase;

/**
 * `resources/views/inertia.blade.php` draws a static skeleton inside `#app` —
 * a rail band, an app-bar band, an empty section — so the document has
 * something to paint before React has parsed at all. Two things about a
 * READER's actual state cannot be known from that skeleton alone, and this
 * file pins the two fixes the view carries for them:
 *
 *  1. THE RAIL'S COLLAPSED WIDTH. `Shell.tsx` decides the rail's width from
 *     `localStorage['sentientos.app-rail.collapsed']`, synchronously, in its
 *     first render — a fact no server-rendered skeleton can have. Without a
 *     matching answer in the skeleton itself, a reader who shut the rail
 *     would see it painted open and then collapse out from under them the
 *     moment React mounts. The view answers this with a small inline script,
 *     immediately after `#app`, that reads the same key the same way and
 *     toggles the same class `Shell.tsx` toggles.
 *
 *  2. THE CONFIRM-EMAIL STRIP'S HEIGHT. `resources/css/app.css` reserves a
 *     fixed floor height keyed on `body:has(#confirm-email-banner)` — a
 *     selector that matches only once something with that id exists on the
 *     page. The Blade chrome this view replaced always drew that banner on
 *     the first paint, so the floor always applied from the start; the bare
 *     skeleton draws nothing at that id, so an account with an unconfirmed
 *     email used to grow by the strip's height the instant React mounted and
 *     drew the real banner. The view answers this by reserving an EMPTY box
 *     at the same id, but only when the server's own `chrome.confirmEmail`
 *     prop says the real banner will draw.
 *
 *  3. THE WORKSPACE-DELETION BANNER'S HEIGHT. The same shape as (2), one
 *     level down: `Shell.tsx` draws `<Banner>` inside `.app-page`, between
 *     the bar and `.app-section`, the instant `chrome.banner` is not null —
 *     which is the server's own answer for whether the ACTIVE workspace is
 *     scheduled for deletion. Unlike the confirm-email strip this box carries
 *     no id (nothing in CSS keys a layout off this one's presence), so the
 *     tests below find it by DOM position inside `.app-page` rather than by
 *     `getElementById()`.
 *
 *     ⚠️ THE HEIGHT ITSELF SPLITS ON `appShell`, measured rather than
 *     computed — see `$workspaceBannerHeight`'s own docblock in the view.
 *     44px on a document page (`/trash` below), 84px on a work surface
 *     (`/mine`), because `.app-page` is a flex column only on the latter and
 *     a flex item does not let a child's margin collapse through it the way
 *     a plain block does. The view used to state 94px unconditionally, taken
 *     from `.uk-alert`'s padding — a class `Banner.tsx` has never carried.
 *
 *  4. THE SECTION BACK-ROW'S HEIGHT, a second jump found while answering
 *     that same investigation's phone-width question. `Shell.tsx` draws
 *     `.tasks-section-backbar` as `.app-shell-main`'s first child on every
 *     `/account/*` or `/system/*` page, and `resources/css/app-section.css`
 *     shows it only below 960px — the sidebar's stand-in, since every
 *     sidebar is hidden there. The view reserves it, empty, with the real
 *     class name so the existing width rule shows and hides the placeholder
 *     for free, whenever `$inertiaSection` (the same fact `chrome.section`
 *     resolves from) says the request is inside a section.
 *
 *  5. THE APP BAR IS DELIBERATELY *NOT* RESERVED FOR A SUBNAV EITHER, and
 *     that is a finding pinned rather than an omission. `.app-bar:has(
 *     .app-subnav)` (app-chrome.css:467-472) grows the real bar to two rows
 *     once `chrome.bar.subnav` is non-empty — but every page that can carry
 *     a subnav is also a section page (`account`/`system` are the only nav
 *     groups, and both resolve to a non-null `chrome.section`), and
 *     `app-section.css:19-23` hides `.app-bar-nav` at exactly the same
 *     `min-width:960px` the growth rule targets, because the section
 *     sidebar already shows the same tabs vertically there. The test below
 *     pins the invariant this argument depends on — a subnav-bearing
 *     response is always a sectioned one — against the real `chrome` prop
 *     rather than the view's comment, so a future nav group that breaks the
 *     assumption fails the build instead of shipping a silent jump.
 *
 * All assertions below run against a REAL rendered response — an actual
 * `GET`, parsed as a document — never against this view's own source text,
 * so a match inside one of the view's own (Blade-stripped, in any case)
 * comments cannot pass either one by accident.
 *
 * Run with:
 *   PIJU_TEST_SUFFIX=skeleton php vendor/bin/phpunit tests/Feature/InertiaSkeletonAvoidsFirstPaintJumpsTest.php
 */
final class InertiaSkeletonAvoidsFirstPaintJumpsTest extends TestCase
{
    /**
     * A signed-in reader, in the suite's already-seeded default tenant
     * (`Tests\TestCase::TENANT`), with no demo space auto-created — the same
     * shape `InertiaFitsTheLayoutTest::asReader()` uses to render a real
     * Inertia document.
     *
     * @param array<string, mixed> $overrides
     */
    private function asReader(array $overrides = []): User
    {
        $attrs = array_merge([
            'name' => 'Skeleton Reader',
            'full_name' => 'Skeleton Reader',
            'email' => 'skeleton-' . bin2hex(random_bytes(6)) . '@piju.test',
            'password_hash' => Hash::make('a-long-enough-password'),
            'is_active' => true,
            'email_verified_at' => null,
            'timezone' => 'Europe/Rome',
            'created_at' => now(),
            'updated_at' => now(),
        ], $overrides);

        $id = (int) DB::connection('pgsql_provisioning')->table('users')->insertGetId($attrs);

        DB::connection('pgsql_provisioning')->table('tenant_users')->insert([
            'tenant_id' => self::TENANT,
            'user_id' => $id,
            'role' => 'admin',
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        return User::findOrFail($id);
    }

    /** The raw HTML of one reader hitting one ordinary Inertia screen. */
    private function htmlFor(User $user): string
    {
        return $this->htmlForTenant($user, self::TENANT);
    }

    /** The same request as {@see htmlFor()}, but acting inside an arbitrary workspace. */
    private function htmlForTenant(User $user, int $tenantId): string
    {
        return (string) $this->withoutMiddleware(SeedTasksDemoSpace::class)
            ->actingAs($user)
            ->withSession(['active_tenant_id' => $tenantId])
            ->get('/trash')
            ->assertOk()
            ->getContent();
    }

    private function parse(string $html): DOMDocument
    {
        $document = new DOMDocument();
        $previous = libxml_use_internal_errors(true);
        $document->loadHTML('<?xml encoding="utf-8" ?>' . $html);
        libxml_clear_errors();
        libxml_use_internal_errors($previous);

        return $document;
    }

    /** A real, parsed document for one reader hitting one ordinary Inertia screen. */
    private function documentFor(User $user): DOMDocument
    {
        return $this->parse($this->htmlFor($user));
    }

    // ------------------------------------------------------- confirm-email

    /**
     * The regression this pins: revert the `@if ($confirmEmailReserved)` box
     * (or the `$confirmEmailReserved` computation) and this goes red because
     * `#confirm-email-banner` is simply absent from an unconfirmed reader's
     * document — the exact state that used to jump when React mounted the
     * real banner over nothing.
     */
    public function test_an_unconfirmed_readers_document_reserves_the_confirm_email_strips_space(): void
    {
        $user = $this->asReader(['email_verified_at' => null]);
        $html = $this->htmlFor($user);
        $document = $this->parse($html);

        $box = $document->getElementById('confirm-email-banner');

        $this->assertNotNull(
            $box,
            'an unconfirmed reader must have a #confirm-email-banner reservation in the skeleton'
        );
        $this->assertInstanceOf(\DOMElement::class, $box);

        // A direct child of #app, exactly where Shell.tsx draws the real
        // banner — not buried inside .app-shell, which would reserve the
        // wrong box's worth of layout entirely.
        $parent = $box->parentNode;
        $this->assertInstanceOf(\DOMElement::class, $parent);
        $this->assertSame('app', $parent->getAttribute('id'));

        // Ahead of .app-shell in document order, matching the order
        // Shell.tsx itself renders the banner and the shell in.
        //
        // ⚠️ `class="app-shell"`, NOT A BARE `app-shell` SUBSTRING SEARCH —
        // the <head> links a `resources/css/app-shell.css` stylesheet long
        // before the body, and a bare search for the word would find THAT
        // occurrence first and pass this assertion for the wrong reason on
        // every run, whether the box is ordered correctly or not.
        $shellPos = strpos($html, 'class="app-shell"');
        $bannerPos = strpos($html, 'id="confirm-email-banner"');

        $this->assertIsInt($shellPos, '.app-shell must be present in the document');
        $this->assertIsInt($bannerPos);
        $this->assertLessThan(
            $shellPos,
            $bannerPos,
            'the reserved box must sit before .app-shell, the same order Shell.tsx renders the real banner in'
        );

        // A RESERVATION, not a second banner: no text, no icon, no act link —
        // an empty box, or this is exactly the second implementation the
        // skeleton's own docblock forbids.
        $this->assertSame('', trim($box->textContent));
        $this->assertSame(0, $box->childNodes->length);

        // It must actually carry a height, or it reserves nothing at all.
        $this->assertStringContainsString('height', $box->getAttribute('style'));

        $this->assertSame('true', $box->getAttribute('aria-hidden'));
    }

    /**
     * The other half of the same fact: a confirmed reader's document must
     * reserve NOTHING, or every reader would carry a permanent 58px gap
     * whether or not the banner will ever draw — which is its own layout
     * defect and would fail `chrome.confirmEmail === null` the moment
     * anybody looked at `AppBar.tsx`'s real measured height against it.
     */
    public function test_a_confirmed_readers_document_reserves_nothing(): void
    {
        $user = $this->asReader(['email_verified_at' => now()]);
        $document = $this->documentFor($user);

        $this->assertNull(
            $document->getElementById('confirm-email-banner'),
            'a confirmed reader has no banner to draw, so the skeleton must reserve no space for one'
        );
    }

    // ---------------------------------------------------- workspace banner

    /**
     * `.app-page`'s direct element children, in document order — `<header
     * class="app-bar">`, optionally the reserved banner box, then
     * `<div class="app-section">`. Fetched by structure rather than by id:
     * the reserved box carries none (see `$workspaceBannerReserved`'s own
     * docblock in the view for why), so a test that wants it has to ask the
     * same way a browser laying the page out would — where it sits.
     *
     * @return list<\DOMElement>
     */
    private function appPageChildren(DOMDocument $document): array
    {
        $xpath = new DOMXPath($document);
        $page = $xpath->query('//div[@class="app-page"]')->item(0);

        $this->assertInstanceOf(\DOMElement::class, $page, '.app-page must be in the document');

        $children = [];

        foreach ($page->childNodes as $node) {
            if ($node instanceof \DOMElement) {
                $children[] = $node;
            }
        }

        return $children;
    }

    /**
     * A fresh, isolated workspace — never touched by any other test — whose
     * `delete_after` is set. `TenantProvisioner::workspace()` rather than
     * `self::TENANT`: this suite does not run inside a transaction (see
     * `Tests\TestCase`'s own docblock on `$keepTables`), so scheduling a
     * workspace for deletion would otherwise persist past this test and
     * every other one sharing the default tenant would inherit the banner.
     *
     * `TenantContext::apply()` before `WorkspaceDeletion::schedule()` for
     * the reason `ChromePropsTest::test_the_banner_names_the_date_the_
     * active_workspace_goes()` already needs it: `schedule()` calls
     * `TenantContext::actIn()`, which silently no-ops on a tenant that is
     * not already in the applied membership list.
     *
     * @return array{0: User, 1: int} The reader and the doomed workspace's id.
     */
    private function readerInAWorkspaceScheduledForDeletion(): array
    {
        $user = $this->asReader(['email_verified_at' => now()]);
        $tenantId = app(TenantProvisioner::class)->workspace('Doomed Workspace', ownerId: $user->id);

        TenantContext::apply([$tenantId], $tenantId);
        app(WorkspaceDeletion::class)->schedule($tenantId);

        return [$user, $tenantId];
    }

    /**
     * The regression this pins: revert the `@if ($workspaceBannerReserved)`
     * box (or the `$workspaceBannerReserved` computation) and this goes red
     * because `.app-page` carries only two children — the bar and the
     * section — on a workspace whose `chrome.banner` is not null, which is
     * the exact state that used to jump when React mounted `<Banner>` over
     * nothing.
     */
    public function test_a_reader_whose_active_workspace_is_scheduled_for_deletion_reserves_the_banners_space(): void
    {
        [$user, $tenantId] = $this->readerInAWorkspaceScheduledForDeletion();
        $html = $this->htmlForTenant($user, $tenantId);
        $document = $this->parse($html);

        $children = $this->appPageChildren($document);

        $this->assertCount(
            3,
            $children,
            '.app-page must carry the bar, the reserved banner box and the section — in that order'
        );

        $bar = $children[0];
        $box = $children[1];
        $section = $children[2];

        $this->assertSame('header', $bar->tagName);
        $this->assertStringContainsString('app-bar', $bar->getAttribute('class'));

        $this->assertSame('div', $section->tagName);
        $this->assertStringContainsString('app-section', $section->getAttribute('class'));

        // A RESERVATION, not a second banner: no text, no icon, no act link,
        // no id (nothing in CSS keys a layout off this one — see the view's
        // own docblock) — an empty box, or this is exactly the second
        // implementation the skeleton's own top docblock forbids.
        $this->assertSame('div', $box->tagName);
        $this->assertSame('', $box->getAttribute('id'));
        $this->assertSame('', trim($box->textContent));
        $this->assertSame(0, $box->childNodes->length);
        $this->assertSame('true', $box->getAttribute('aria-hidden'));

        // It must actually carry the measured height for a DOCUMENT page —
        // `/trash` carries no `appShell` prop, so `.app-page` is a plain
        // block and the banner's own bottom margin collapses through it (see
        // `$workspaceBannerHeight`'s own docblock in the view).
        $this->assertStringContainsString('height: 44px', $box->getAttribute('style'));
    }

    /**
     * The other half of the same fact, on a WORK SURFACE rather than a
     * document page: `/mine` carries `appShell`, so `.app-page` is a flex
     * column (app-chrome.css:170-171) and the banner's own `<p>` margin does
     * NOT collapse through it — measured 84px there against 44px on `/trash`
     * above, which is the whole reason the view's reservation is conditional
     * on `$inertiaAppShell` rather than one constant. The regression this
     * pins: hard-code the non-appShell figure (or drop the condition) and
     * this goes red on a work surface while the document-page test above
     * stays green, which is exactly the kind of miss one fixed number would
     * make.
     */
    public function test_a_work_surface_whose_active_workspace_is_scheduled_for_deletion_reserves_the_appshell_height(): void
    {
        [$user, $tenantId] = $this->readerInAWorkspaceScheduledForDeletion();

        $html = (string) $this->withoutMiddleware(SeedTasksDemoSpace::class)
            ->actingAs($user)
            ->withSession(['active_tenant_id' => $tenantId])
            ->get('/mine')
            ->assertOk()
            ->getContent();

        $document = $this->parse($html);
        $children = $this->appPageChildren($document);

        $this->assertCount(3, $children, '.app-page must carry the bar, the reserved banner box and the section');

        $box = $children[1];

        $this->assertSame('div', $box->tagName);
        $this->assertSame('', trim($box->textContent));
        $this->assertSame(0, $box->childNodes->length);
        $this->assertSame('true', $box->getAttribute('aria-hidden'));
        $this->assertStringContainsString('height: 84px', $box->getAttribute('style'));
    }

    /**
     * The other half: a workspace with nothing scheduled reserves nothing —
     * `.app-page` carries exactly the bar and the section, or every reader
     * would carry a permanent gap whether or not the banner will ever
     * draw.
     */
    public function test_a_reader_whose_workspace_is_not_scheduled_for_deletion_reserves_nothing(): void
    {
        $user = $this->asReader(['email_verified_at' => now()]);
        $document = $this->documentFor($user);

        $children = $this->appPageChildren($document);

        $this->assertCount(
            2,
            $children,
            '.app-page must carry only the bar and the section when chrome.banner is null'
        );
        $this->assertSame('header', $children[0]->tagName);
        $this->assertSame('div', $children[1]->tagName);
        $this->assertStringContainsString('app-section', $children[1]->getAttribute('class'));
    }

    // ------------------------------------------------------- section back-row

    /**
     * A second, unrelated jump found while investigating the phone-width
     * question this view's own docblock argues (search it for "WAY OUT"):
     * `Shell.tsx:344-352` draws `.tasks-section-backbar` as `.app-shell-main`'s
     * first child on every section page, and `app-section.css:35-47` shows it
     * only below 960px. The regression this pins: revert the
     * `@if (!empty($inertiaSection ?? ''))` box and this goes red because
     * `.app-shell-main`'s first child on a section page becomes `.app-page`
     * itself — the exact state that used to jump when React mounted the real
     * row on a phone.
     */
    public function test_a_section_pages_document_reserves_the_back_rows_space(): void
    {
        $user = $this->asReader(['email_verified_at' => now()]);

        $html = (string) $this->withoutMiddleware(SeedTasksDemoSpace::class)
            ->actingAs($user)
            ->withSession(['active_tenant_id' => self::TENANT])
            ->get('/account/profile')
            ->assertOk()
            ->getContent();

        $document = $this->parse($html);
        $xpath = new DOMXPath($document);
        $main = $xpath->query('//div[@class="app-shell-main"]')->item(0);

        $this->assertInstanceOf(\DOMElement::class, $main, '.app-shell-main must be in the document');

        $children = [];

        foreach ($main->childNodes as $node) {
            if ($node instanceof \DOMElement) {
                $children[] = $node;
            }
        }

        $this->assertNotEmpty($children);

        $backRow = $children[0];

        $this->assertSame('div', $backRow->tagName);
        $this->assertStringContainsString('tasks-section-backbar', $backRow->getAttribute('class'));

        // A RESERVATION, not the real link: no `href`, no icon, no label — an
        // empty box carrying the real class purely so the existing
        // `@media (max-width: 959px)` rule shows and sizes it, per the view's
        // own comment beside it.
        $this->assertSame('', trim($backRow->textContent));
        $this->assertSame(0, $backRow->childNodes->length);
        $this->assertSame('true', $backRow->getAttribute('aria-hidden'));
        $this->assertStringContainsString('height: 39px', $backRow->getAttribute('style'));
    }

    /**
     * The other half: a work-surface page (`chrome.section === null`, e.g.
     * `/trash`) reserves nothing for the back row — `.app-shell-main`'s first
     * child is `.app-page` itself, never `.tasks-section-backbar`.
     */
    public function test_a_work_surface_pages_document_reserves_no_back_row(): void
    {
        $user = $this->asReader(['email_verified_at' => now()]);
        $document = $this->documentFor($user);

        $xpath = new DOMXPath($document);
        $main = $xpath->query('//div[@class="app-shell-main"]')->item(0);

        $this->assertInstanceOf(\DOMElement::class, $main);

        $first = null;

        foreach ($main->childNodes as $node) {
            if ($node instanceof \DOMElement) {
                $first = $node;

                break;
            }
        }

        $this->assertInstanceOf(\DOMElement::class, $first);
        $this->assertStringContainsString('app-page', $first->getAttribute('class'));
        $this->assertStringNotContainsString('tasks-section-backbar', $first->getAttribute('class'));
    }

    // ------------------------------------------------------------- the rail

    /**
     * The regression this pins: remove the inline script (or point it at a
     * different key, or a different truthy test, or a different class) and
     * this goes red — either no classic script contains the three fragments
     * together, or the key/comparison drifts from what `Shell.tsx:105-114`
     * actually reads.
     */
    public function test_the_document_carries_an_inline_script_that_matches_shell_tsxs_own_rail_key(): void
    {
        $user = $this->asReader(['email_verified_at' => now()]);
        $document = $this->documentFor($user);

        $xpath = new DOMXPath($document);
        // Classic scripts only — not the `application/json` page payload, not
        // the `module` entries, not the `speculationrules` block — the same
        // narrowing a real browser would apply before executing any of them.
        $scripts = $xpath->query('//script[not(@type)]');

        $this->assertNotNull($scripts);

        $match = null;

        foreach ($scripts as $script) {
            $text = (string) $script->textContent;

            if (
                str_contains($text, "localStorage.getItem('sentientos.app-rail.collapsed')")
                && str_contains($text, "=== '1'")
                && str_contains($text, "classList.add('is-rail-collapsed')")
            ) {
                $match = $text;

                break;
            }
        }

        $this->assertNotNull(
            $match,
            'no classic <script> reads the exact key Shell.tsx:105-114 reads and toggles .is-rail-collapsed the way Shell.tsx:330 does'
        );

        // ⚠️ AND IT MUST FAIL OPEN. A browser denying storage (a private
        // window, blocked site data) must not turn a skeleton into a blank
        // page — the whole reason Shell.tsx's own readCollapsed() is
        // try/catch rather than a bare read.
        $this->assertStringContainsString('try', (string) $match);
        $this->assertStringContainsString('catch', (string) $match);
    }

    /**
     * `/workspace` draws the section sidebar, which has no collapse control.
     * The work rail's remembered shut state must not paint that skeleton
     * shut — Shell.tsx leaves `is-rail-collapsed` off the same page.
     */
    public function test_a_workspace_document_does_not_carry_the_rail_collapse_script(): void
    {
        $user = $this->asReader(['email_verified_at' => now()]);
        $html = (string) $this->withoutMiddleware(SeedTasksDemoSpace::class)
            ->actingAs($user)
            ->withSession(['active_tenant_id' => self::TENANT])
            ->get('/workspace')
            ->assertOk()
            ->getContent();

        $this->assertStringNotContainsString("classList.add('is-rail-collapsed')", $html);
    }

    // -------------------------------------------------------- subnav / bar

    /**
     * The `chrome` prop as the browser reads it — parsed from the same
     * `<script data-page="app">` JSON `Shell.tsx` and `AppBar.tsx` consume,
     * never from this view's own source text.
     *
     * @return array<string, mixed>
     */
    private function chromePropFor(User $user, string $path): array
    {
        $html = (string) $this->withoutMiddleware(SeedTasksDemoSpace::class)
            ->actingAs($user)
            ->withSession(['active_tenant_id' => self::TENANT])
            ->get($path)
            ->assertOk()
            ->getContent();

        $document = $this->parse($html);
        $xpath = new DOMXPath($document);
        $script = $xpath->query('//script[@data-page="app"]')->item(0);

        $this->assertInstanceOf(\DOMElement::class, $script, 'the page payload script must be on the document');

        $page = json_decode((string) $script->textContent, true);

        $this->assertIsArray($page);

        return (array) ($page['props']['chrome'] ?? []);
    }

    /**
     * The regression this pins: this file's own top docblock (item 5) and the
     * view's comment beside the skeleton's `<header class="app-bar">` both
     * argue that no extra reservation is needed for `.app-bar:has(
     * .app-subnav)`'s two-row growth, because every subnav-bearing page is
     * also a sectioned one — true only as long as
     * `TasksNavigation::pageToGroup()`'s keys stay a subset of
     * `pageToSidebar()`'s section-mapped keys. `/account/profile` is the
     * concrete case measured against a real browser: it carries both a
     * non-empty `bar.subnav` (the nine account tabs) and a non-null
     * `section`, which is what lets `app-section.css`'s
     * `@media (min-width:960px){body.tasks-section .app-bar-nav{display:
     * none}}` hide the subnav at exactly the width the growth rule targets.
     * If a future nav group ever sets one without the other, this test goes
     * red — the signal that the un-reserved app-bar needs re-measuring
     * against a real browser again, not just re-reading the CSS.
     */
    public function test_a_subnav_bearing_page_is_always_a_sectioned_one(): void
    {
        $user = $this->asReader(['email_verified_at' => now()]);
        $chrome = $this->chromePropFor($user, '/account/profile');

        $this->assertNotEmpty(
            $chrome['bar']['subnav'] ?? [],
            'this test only means something on a page that actually carries a subnav'
        );
        $this->assertNotNull(
            $chrome['section'] ?? null,
            'a subnav-bearing page must also be a sectioned one, or the app-bar skeleton the view leaves unreserved needs a real box'
        );
    }
}
