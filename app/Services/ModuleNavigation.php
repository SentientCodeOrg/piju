<?php

namespace App\Services;

/**
 * Base for per-module navigation registries: item definitions (paths, icons,
 * translation keys), group definitions, and active-state resolution from a
 * request path. Subclasses supply the data; this class owns the algorithm.
 *
 * Consumed by the shared sidebar / subnav / mobile-bar Blade components so a
 * module's active states cannot drift between them.
 *
 * Pure PHP by design — no container, no __() — so the unit test harness
 * (which boots no Laravel app) can exercise it. Labels are translation KEYS;
 * Blade translates them.
 */
abstract class ModuleNavigation
{
    /** URL prefix owned by the module, no trailing slash. E.g. '/newsletter'. */
    abstract public static function prefix(): string;

    /** Item key the module's root path resolves to. */
    abstract public static function rootPage(): string;

    /**
     * Navigation items in sidebar order. 'primary' items render as sidebar
     * entries; 'more' items live in the More flyout; 'bottom' items are rail
     * entries too, but held against the foot of the rail, under a rule, for
     * the destination you go to when something needs changing rather than
     * when there is work to do. Declaring one makes the rail full height
     * (.app-sidebar--tall), so the opening <aside> tag gains a second
     * class — a handful of Feature tests match on that tag. 'external' items
     * open in a new tab. 'url_helper', when non-null, is the name of a global function
     * returning the item's href instead of prefix() . path.
     *
     * ⚠️ 'badge_id' IS OPTIONAL AND IS AN ELEMENT ID, not a count. A module
     * whose rail says how much is waiting behind an entry — Advance Expenses
     * counts people, events, expenses and pending reimbursements — declares the
     * id here and the rail renders an empty, hidden <span> carrying it; the
     * module's own script fills it after its fetch returns. It is not a number
     * because these counts are not known when the page renders, and asking
     * every controller in the module to compute all four of them for the sake
     * of the rail would be four queries per page to draw a badge that arrives
     * a moment later anyway. A module that declares none renders no span.
     *
     * @return array<string, array{label: string, icon: string, path: string, placement: string, external: bool, url_helper: ?string, badge_id?: string}>
     */
    abstract public static function items(): array;

    /**
     * Secondary-nav tabs for grouped pages, keyed by group.
     *
     * @return array<string, array<string, array{label: string, icon: string, path: string}>>
     */
    abstract public static function groups(): array;

    /** Item keys rendered as primary icons in the mobile bottom bar. */
    abstract public static function mobilePrimary(): array;

    /**
     * Request-path prefix => page key. Order matters: first match wins, so
     * longer paths must precede any path they extend.
     *
     * @return array<string, string>
     */
    abstract protected static function pagePrefixes(): array;

    /** @return array<string, string> Page key => sidebar item key. */
    abstract protected static function pageToSidebar(): array;

    /** @return array<string, string> Page key => secondary-nav group. */
    abstract protected static function pageToGroup(): array;

    /**
     * Sidebar items and group tabs that lead somewhere only an admin who can
     * EDIT may go, keyed to the module permission that decides it.
     *
     * For destinations that are edit-only in full — a settings editor, not a
     * list with buttons on it. A read screen that merely hides its write
     * affordances does NOT belong here: it stays in the rail and hands the
     * blade a $canEdit.
     *
     * Empty by default; a module that has no such destination overrides
     * nothing.
     *
     * ⚠️ A LIST OF KEYS, NOT A MAP TO A PERMISSION. It used to name the
     * permission each entry wanted, because upstream an item could point at one
     * of twenty modules. There is one thing to hold here, so the only question
     * an entry can ask is whether the reader may write at all — and a map whose
     * every value is the same string is a parameter pretending to be a choice.
     *
     * @return array<int, string> Item or tab keys that want edit rights.
     */
    public static function editOnly(): array
    {
        return [];
    }

    /**
     * Sidebar items and group tabs only a superadmin may be offered.
     *
     * For a destination whose gate is the `superadmin` middleware rather than a
     * module permission — an instance-wide screen that is nobody's daily work.
     * Distinct from {@see editOnly()} because a module permission cannot
     * express it: superadmins hold every module grant without being given one,
     * so keying this off `module_tasks` would offer the tab to every editor.
     *
     * Empty by default.
     *
     * @return string[] Item or tab keys.
     */
    public static function superadminOnly(): array
    {
        return [];
    }

    /**
     * Sidebar items and group tabs only whoever RUNS this workspace may be
     * offered.
     *
     * The third gate, and none of the other two can express it.
     * {@see editOnly()} asks a module permission, which says what somebody may
     * do on a board and nothing about who pays for it; {@see superadminOnly()}
     * asks about platform staff, who operate every workspace and belong to
     * none. This one asks `tenant_users.role` — settings, billing and creating
     * teams — through {@see \App\Support\Tenancy\TenantRole}.
     *
     * ⚠️ THE ANSWER MOVES WITH THE ACTIVE WORKSPACE, so a key listed here is
     * offered to the same person on one workspace and withheld on the next.
     * That is the role being honest rather than an inconsistency to iron out.
     *
     * Empty by default.
     *
     * @return string[] Item or tab keys.
     */
    public static function adminOnly(): array
    {
        return [];
    }

    /**
     * Drop the entries this admin may not be offered.
     *
     * Presentation, never the control: the routes behind these keys keep their
     * own gates, because a link that is not drawn is still a URL that can be
     * typed.
     *
     * The permission question is asked by the caller rather than here — this
     * class is pure PHP with no container (canEditApp() resolves a service),
     * which is what lets the nav tables be unit-tested without booting an app.
     *
     * ⚠️ `$isSuperadmin` AND `$isTenantAdmin` BOTH DEFAULT TO NO. A caller that
     * forgets one hides those entries from everybody, which is the harmless
     * direction: a missing tab is a bug report, an offered one is a screen
     * somebody was not meant to be shown.
     *
     * @param  array<string, mixed>    $entries  Items or tabs, keyed by key.
     * @param  callable(string): bool  $mayEdit  Answers one module permission.
     * @param  (callable(): bool)|null $isSuperadmin  Answers "is this a superadmin".
     * @param  (callable(): bool)|null $isTenantAdmin Answers "does this person run the active workspace".
     * @return array<string, mixed>
     */
    public static function permitted(
        array $entries,
        callable $mayEdit,
        ?callable $isSuperadmin = null,
        ?callable $isTenantAdmin = null
    ): array {
        $editOnly = static::editOnly();
        $superadminOnly = static::superadminOnly();
        $adminOnly = static::adminOnly();

        return array_filter(
            $entries,
            static function (string $key) use ($editOnly, $superadminOnly, $adminOnly, $mayEdit, $isSuperadmin, $isTenantAdmin): bool {
                if (in_array($key, $superadminOnly, true) && !($isSuperadmin !== null && $isSuperadmin())) {
                    return false;
                }

                if (in_array($key, $adminOnly, true) && !($isTenantAdmin !== null && $isTenantAdmin())) {
                    return false;
                }

                return ! in_array($key, $editOnly, true) || $mayEdit();
            },
            ARRAY_FILTER_USE_KEY
        );
    }

    /**
     * Every module navigation registry, in no particular order.
     *
     * ⚠️ A LIST, NOT A SCAN. `get_declared_subclasses()` only sees classes the
     * autoloader has already touched, so on a page that loads exactly one of
     * these it would answer "one module exists" — right by accident on the
     * module's own pages and wrong everywhere else. Adding a module means
     * adding its line here; forgetting costs the app bar its subnav, which is
     * visible on the first page load.
     *
     * @return class-string<ModuleNavigation>[]
     */
    public static function registry(): array
    {
        return [
            // ⚠️ ONE MODULE, AND THE LIST IS THE POINT.
            //
            // Sentient OS enumerated twenty navigations here because it was
            // twenty modules in one application. This product is the Tasks
            // module, so the other nineteen classes do not exist — and
            // naming a class that is not there 500s EVERY page that renders
            // the app bar, which is every page.
            //
            // If this product grows a second surface, it goes in this list.
            \App\Services\TasksNavigation::class,
        ];
    }

    /**
     * The module that owns a request path, or null outside every module.
     *
     * What it is for: the shared app bar draws a module's subnav and asks the
     * module whether the deadlines digest belongs above it, and it is rendered
     * from a VIEW — inside a section that Blade captures before the layout
     * runs, so the layout cannot hand it anything. Resolving from the path is
     * what saves every call site from repeating which module it is in.
     *
     * ⚠️ LONGEST PREFIX WINS, not first match. `/forms` is a prefix of
     * `/forms-something` only by string, but `/donation-forms` and `/forms`
     * are two real modules and a shorter-first loop would answer the wrong one
     * for whichever came first in the registry.
     *
     * ⚠️ AND THE MATCH IS SEGMENT-WISE. Bare `str_starts_with` makes `/formsy`
     * a Forms page; the prefix has to be followed by `/` or by nothing.
     *
     * @return class-string<ModuleNavigation>|null
     */
    public static function forPath(string $requestPath): ?string
    {
        $path = rtrim(parse_url($requestPath, PHP_URL_PATH) ?: '', '/');

        $best = null;
        $bestLength = -1;

        foreach (static::registry() as $module) {
            $prefix = $module::prefix();

            if ($path !== $prefix && ! str_starts_with($path, $prefix . '/')) {
                continue;
            }

            if (strlen($prefix) > $bestLength) {
                $best = $module;
                $bestLength = strlen($prefix);
            }
        }

        return $best;
    }

    /**
     * Whether the deadlines digest belongs in this module's app bar.
     *
     * The badge is a CROSS-MODULE digest — board expiries, CRM follow-ups,
     * project sections and tasks in one 60-day list — which earns its place
     * above Newsletter or Donors. A module that already answers that question
     * better on a page of its own says no here; see TasksNavigation.
     */
    public static function showsDeadlines(): bool
    {
        return true;
    }

    /**
     * Resolve the active page, owning sidebar item, and secondary-nav group
     * for a request URI (query string tolerated).
     *
     * @return array{page: ?string, sidebar: ?string, group: ?string}
     */
    public static function resolve(string $requestPath): array
    {
        $path = rtrim(parse_url($requestPath, PHP_URL_PATH) ?: '', '/');
        $prefix = static::prefix();

        $page = null;
        if (in_array($path, [$prefix, $prefix . '/index.php'], true)) {
            $page = static::rootPage();
        } else {
            foreach (static::pagePrefixes() as $candidatePrefix => $candidate) {
                if (str_starts_with($path, $candidatePrefix)) {
                    $page = $candidate;
                    break;
                }
            }
        }

        return [
            'page'    => $page,
            'sidebar' => $page === null ? null : (static::pageToSidebar()[$page] ?? null),
            'group'   => $page === null ? null : (static::pageToGroup()[$page] ?? null),
        ];
    }
}
