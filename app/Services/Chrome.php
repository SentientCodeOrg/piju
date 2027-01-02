<?php

namespace App\Services;

use App\Models\Space;
use App\Services\Admin\AvatarService;
use App\Services\Auth\ConfirmEmailDialog;
use App\Services\Auth\EmailConfirmations;
use App\Services\Invitations;
use App\Support\Demo;
use App\Support\Hosts;
use App\Support\Locales;
use App\Support\SpacePath;
use App\Support\Tenancy\Plans;
use App\Support\Tenancy\TenantContext;
use App\Support\Tenancy\Workspaces;
use App\Support\Tour;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Route;

/**
 * Everything the React shell draws around a screen, as one array.
 *
 * ⚠️ THIS IS THE `chrome` PROP EVERY INERTIA PAGE IS GIVEN, and it is the
 * server-side half of a contract whose other half is
 * `resources/js/web/chrome/types.ts`. The rail, the bottom bar and its sheet,
 * the section sidebar, the tab strip, the account menu, the footer and the
 * deletion banner all read from here; `ChromePropsTest` pins the shape.
 *
 * ⚠️ IT READS THE SAME TABLES THE BLADE CHROME READS, AND NOTHING ELSE.
 * `TasksNavigation` for the items and their gates, `TaskSpacePins` for the
 * pinned boards, `Workspaces` for the lens, `AvatarService` and `Locales` for
 * the account menu — the Blade components under `resources/views/components/`
 * ask exactly these questions, so a rail item added to the nav table appears
 * in both chromes in the same commit. What is NOT shared is the markup: the
 * Blade chrome is drawn on Blade pages and as the server-side first paint of a
 * React page (see `resources/views/inertia.blade.php`), and Phase 8 deletes
 * it. Until then the two are kept honest by `ChromePropsTest`, which renders a
 * Blade page and compares what it drew with what this would have said.
 *
 * ⚠️ EVERY SENTENCE LEAVES HERE TRANSLATED AND EVERY HREF BUILT. AGENTS.md's
 * rule for a screen whose words cannot change before the server speaks again:
 * `__()` here, strings in the browser. The one template is the activity
 * badge's tooltip, which carries a literal `:count` because the number is
 * fetched after the page loads.
 *
 * ⚠️ `REACT` IS THE LIST OF DESTINATIONS THAT ARE INERTIA SCREENS, and it is
 * what decides whether the shell draws a `<Link>` or an `<a href>`. A visit to
 * a Blade page must be a full load — Inertia keeps its tree alive only across
 * visits it answers itself — and a visit to a React page must not be, or the
 * shell is torn down and redrawn for nothing. `ChromeReactPathsTest` asks each
 * of these paths for an Inertia response so the list cannot drift from the
 * routes.
 *
 * ⚠️ AND ONE DESTINATION IS A RULE RATHER THAN A LIST ENTRY: the board,
 * `/spaces/13-marketing-site`, matched by {@see \App\Support\SpacePath::isBoardPath()}
 * inside {@see self::isReact()}. It is the one Inertia destination with no
 * literal form to list, so the two lists cannot hold it and the guard loop
 * over them cannot fetch it — `ChromePropsTest` pins the predicate's blast
 * radius against `routes/app.php` instead.
 */
final class Chrome
{
    /**
     * Paths answered by `Inertia::render()`. A link whose path is one of
     * these, or under one of these, is an Inertia visit.
     *
     * ⚠️ THE NINE ACCOUNT TABS ARE LISTED ONE BY ONE, NEVER AS A BARE
     * `/account`. `isReact()` matches by segment, so `/account` alone would
     * claim `/account/devices` (Blade), `/account/language` and
     * `/account/appearance/theme` (both native form POSTs the account menu
     * submits, never visits) and every future `/account/*` route the moment
     * it is written — a link the shell would `<Link>` into a response that is
     * not Inertia. The nine are exactly the keys of
     * `TasksNavigation::groups()['account']`, which is also what
     * `SettingsDialog::tabs()` serialises.
     *
     * ⚠️ AND A POST PATH UNDER ONE OF THEM MATCHING IS HARMLESS.
     * `/account/profile/avatar` is `str_starts_with('/account/profile/')`, so
     * `isReact()` says true for it — but nothing asks: this list is read only
     * to choose `<Link>` over `<a>` for hrefs THIS class builds, and none of
     * them is a write path. `ChromeReactPathsTest` (and
     * `ChromePropsTest::test_every_react_path_answers_an_inertia_visit`) ask
     * each listed path itself, never a child of it.
     *
     * @var list<string>
     */
    public const REACT = [
        '/trash',
        '/stats',
        '/habits',
        '/activity',
        '/focus',
        '/guide',
        // ⚠️ THE BARE PREFIX, LISTED SEPARATELY FROM ITS OWN CHILDREN BELOW.
        // `isReact()` matches by segment (`$path === $react ||
        // str_starts_with($path, $react . '/')`), so `/system` alone already
        // covers every `/system/*` route in this list — the individual
        // entries stay because deleting them would be the wrong risk to take
        // in the same commit as this one, not because they still do work.
        '/system',
        '/system/users',
        '/system/non-profits',
        '/system/spaces',
        '/system/workspaces',
        '/system/audit',
        '/system/jobs',
        '/system/usage',
        '/system/ai-usage',
        '/system/mailbox',
        '/system/log',
        '/account/profile',
        '/account/security',
        '/account/appearance',
        '/account/notifications',
        '/account/new-tasks',
        '/account/goals',
        '/account/focus',
        '/account/habits',
        '/account/calendar-feeds',
        '/account/email',
        // ⚠️ THE PREFIX LIST IS SAFE FOR THIS ONE, AND `/mine` IS NOT HERE.
        // Work surfaces page 9 crossed a space's settings, and `/mine/settings`
        // is the only one of its two paths with a literal form: a board's is
        // `/spaces/13-marketing-site/settings`, which no entry can spell — the
        // same wall `?view=` tabs and boards hit (sub-plan §3.7), and why
        // `/spaces` sits in REACT_EXACT rather than here.
        //
        // Listing it cannot drag `/mine` in early (page 11): `isReact()` asks
        // `$path === $react || str_starts_with($path, $react . '/')`, and
        // `/mine` is neither `/mine/settings` nor under `/mine/settings/`. And
        // it has no GET children of its own to claim by accident.
        '/mine/settings',
        // ⚠️ THE PREFIX IS SAFE HERE, UNLIKE `/spaces`. `/t/{task}` is the
        // only child `/t` has — no sibling route starts `/t` and nothing
        // else answers under it — so the prefix match cannot claim a page
        // that is not this one, the way it would for `/spaces/…`. Work
        // surfaces page 10: `TaskController::page()` answers
        // `Inertia::render('App/Task')` and `task.blade.php` is gone.
        // ⚠️ `/t` IS ALSO THE ONE ENTRY THE GUARD LOOP CANNOT FETCH.
        // `test_every_react_path_answers_an_inertia_visit` `->get()`s every
        // path in these two lists; `/t` is a bare prefix with no route of its
        // own, since `/t/{task}` needs a real id. It is excluded there and
        // covered instead by `test_the_task_page_answers_an_inertia_visit`,
        // which seeds a task and asks for it.
        '/t',
        // ⚠️ ONE ENTRY FOR SEVEN SCREENS, AND THE PREFIX IS THE POINT HERE
        // RATHER THAN THE HAZARD IT IS FOR `/spaces`. Work surfaces page 14
        // crossed the whole Collaboration section in one commit — General,
        // People, Teams, Reminders, AI, Payments and the create page — so
        // every GET under `/workspace` genuinely IS an Inertia screen, and
        // `/workspace` in `REACT_EXACT` would leave the other six drawing
        // `<a href>` into pages that answer Inertia.
        //
        // ⚠️ AND BECAUSE ONE ENTRY CLAIMS ALL SEVEN, ALL SEVEN CROSSED IN ONE
        // COMMIT. Staging them would have meant `REACT_EXACT: '/workspace'`
        // plus six individually-listed children and a section drawing a Blade
        // strip over a React sidebar for the duration.
        //
        // What else the prefix claims, and why each is harmless — the same
        // class of harmlessness this list already records for
        // `/account/profile/avatar`:
        //   - `GET /workspace/{tenant}/image` is an `<img src>`, never a
        //     chrome link;
        //   - `/workspace/danger` is a `Route::redirect` to `/workspace`, and
        //     `Banner.tsx` draws it as a plain `<a href>` with no flag, so
        //     `isReact()` is never asked about it;
        //   - the twenty-odd POSTs under `/workspace/` are write paths, and
        //     nothing builds a `<Link>` to one.
        '/workspace',
        // ⚠️ THE PREFIX IS SAFE HERE FOR `/t`'s OWN REASON. `/join/{token}` is
        // the only child `/join` has — no sibling route starts `/join` and
        // nothing else answers under it — so the prefix match cannot claim a
        // page that is not this one. `REACT_EXACT` cannot hold it instead: it
        // matches by identity, and a token is not a literal string. The last
        // work-surface Blade page: `InvitationController::show()` answers
        // `appScreen('App/Join', ...)` for a signed-in reader now, and
        // `app/join.blade.php` is gone.
        // ⚠️ AND `/join` IS EXCLUDED FROM THE GUARD LOOP FOR `/t`'s OWN
        // REASON TOO. `test_every_react_path_answers_an_inertia_visit` `->get()`s
        // every path in these two lists; `/join` is a bare prefix with no
        // route of its own, since `/join/{token}` needs a real token. It is
        // excluded there and covered instead by
        // `test_the_join_page_answers_an_inertia_visit`, which mints one and
        // asks for it.
        '/join',
    ];

    /**
     * Paths that are React only when they are the WHOLE path — never a
     * prefix, unlike {@see self::REACT}.
     *
     * ⚠️ `/spaces` IS THE FIRST ENTRY, AND THE REASON THIS SECOND LIST EXISTS
     * AT ALL (work surfaces page 5). `REACT` matches by prefix, so adding
     * `/spaces` there would also match `/spaces/13-marketing-site` — a board —
     * and the rail would stop full-loading it: `<Link>` would carry an Inertia
     * visit onto a route that answers Blade, tearing the tree down without a
     * page to show for it. `isReact()` checks this list by identity, before it
     * ever reaches the prefix loop.
     *
     * ⚠️ AND `/spaces` STAYS HERE NOW THE BOARD HAS CROSSED. The board is
     * claimed by {@see SpacePath::isBoardPath()} in `isReact()` — a third
     * clause, not a fourth list entry — because the set of board paths is
     * unbounded (`REACT_EXACT` can hold none of it) and a `/spaces` PREFIX
     * entry would claim far more than the board: `/spaces/new` (the create
     * screen, Blade), `/spaces/13-marketing-site/settings`,
     * `/spaces/{space}/icon`, `/spaces/{space}/labels`,
     * `/spaces/{space}/quick-add`, `/spaces/{space}/assignable`,
     * `/spaces/{space}/notes/link-options` and the thirty-odd POSTs under
     * `/spaces/`. `isBoardPath()` matches ONE segment after the prefix and
     * nothing under it, which is exactly the one GET that crossed.
     *
     * ⚠️ `/search` JOINED IT AT WORK SURFACES PAGE 6, for the same reason:
     * `/search` has two children, `/search/facets` and `/search/results`,
     * which are JSON endpoints and are not React. `isReact()` drops the
     * query, so `/search?q=ledger` normalises to `/search` and matches.
     *
     * ⚠️ `/` JOINED IT AT WORK SURFACES PAGE 8, AND IT CANNOT BE ANYTHING
     * ELSE. `isReact()` normalises an empty path to `'/'`, so Home's own href
     * matches here by identity — while in the PREFIX list it would make
     * `str_starts_with($path, '/')` true of every path in the product, and the
     * rail would carry an Inertia visit onto every Blade screen left.
     *
     * ⚠️ `/plan` JOINED IT AT WORK SURFACES PAGE 13, AND IT WAS A PREFIX
     * ENTRY FIRST. The batch that crossed the page added it to `REACT` below,
     * where `isReact()`'s segment match (`$path === $react ||
     * str_starts_with($path, $react . '/')`) claimed all ELEVEN of its
     * children — `/plan/head`, `/plan/slot`, `/plan/suggest`, `/plan/extract`,
     * `/plan/close`, `/plan/close/facts`, `/plan/close/tomorrow`,
     * `/plan/week/facts`, `/plan/week/intentions`,
     * `/plan/week/intentions/held` and `/plan/week/close` — every one of which
     * is a JSON endpoint and none of which answers an Inertia visit. Nothing
     * links to them, so nothing was visibly broken; it was the same mistake
     * `/spaces` is kept out of the prefix list to avoid, and `ChromePropsTest`
     * caught it on the one assertion written to catch exactly this
     * (`ChromePropsTest.php:722`, "the one that would have caught a
     * `Chrome::REACT` entry").
     *
     * ⚠️ `/mine` JOINED IT WHEN THE LAST WORK-SURFACE BLADE PAGE WENT, AND IT
     * IS HERE RATHER THAN IN `REACT` FOR `/spaces`'s REASON. It was a CLAUSE
     * in `isReact()` for as long as `config('tasks.react_mine')` existed —
     * the one conditional Inertia destination in the product — and this is
     * the constant entry that docblock promised in its last line. It cannot
     * go in the prefix list: `/mine/settings` is already a `REACT` prefix
     * entry, and `/mine` there would additionally claim `/mine/tasks/*` and
     * every other child the segment match reaches, exactly as it would for a
     * board under `/spaces`. Identity is the whole of what the chrome asks
     * about `/mine`, because `isReact()` drops the query first — so a bare
     * `/mine` and `/mine?view=timeline` are one question, and every answer
     * `/mine` can now give is Inertia.
     *
     * ⚠️ `/notes` JOINED IT 2026-09-23 (dev-docs/2026-09-23-notes-page.md D5),
     * FOR `/spaces`'s REASON AGAIN. A `REACT` prefix entry would also claim
     * `/notes/{note}/open` (a redirecting GET) and `/notes/{note}/card` (a
     * JSON GET) — neither answers Inertia, and the rail would tear itself
     * down opening either.
     *
     * @var list<string>
     */
    public const REACT_EXACT = ['/spaces', '/search', '/', '/plan', '/mine', '/notes'];

    /**
     * The query keys the workspace lens drops when it changes workspace,
     * because each names a row inside a board — a shelf, a label, a field, a
     * note, a page of notes — which the new workspace has not got. Copied from
     * `app/partials/rail-workspace.blade.php`, which `ChromePropsTest` holds
     * this to.
     *
     * @var list<string>
     */
    private const LENS_DROPS = ['space', 'note', 'label', 'nlabel', 'nfolder', 'field', 'fv', 'fvop', 'npage', 'page'];

    public function __construct(
        private readonly TaskSpacePins $pins,
        private readonly WorkspaceDeletion $deletion,
        private readonly EmailConfirmations $confirmations,
        private readonly ConfirmEmailDialog $confirmEmailDialog,
    ) {
    }

    /**
     * Is a link to this path an Inertia visit?
     *
     * ⚠️ THE PATH IS NORMALISED `rtrim($path, '/') ?: '/'`, so `/spaces/` and
     * `/spaces` answer the same — a trailing slash must not be the one thing
     * that turns an exact match into a miss. `REACT_EXACT` is checked BESIDE
     * the prefix loop, by identity, before it: an exact list is cheap to test
     * and wrong to fold into the prefix one, which would need every entry
     * spelled with its own "but not a child of it" exception instead of one.
     *
     * ⚠️ AND THE BOARD IS A RULE RATHER THAN A LIST ENTRY. A board is
     * `/spaces/13-marketing-site`, an unbounded set no literal list can spell,
     * so it is matched by {@see SpacePath::isBoardPath()} — one segment after
     * `/spaces`, nothing under it. That predicate was written for this clause
     * and had no caller until it; see its own docblock. Across the whole of
     * `routes/app.php` it claims exactly one route, `GET /spaces/{space}`:
     * every other path under `/spaces/` either carries a further segment
     * (`/settings`, `/icon`, `/labels`, `/quick-add`, `/assignable`,
     * `/notes/link-options`, `/pins/reorder` and the POSTs) or is the literal
     * `/spaces/new`, which is not `[0-9]+`.
     *
     * ⚠️ THE QUERY STRING IS DROPPED, AND THAT IS ONLY HONEST BECAUSE ALL
     * FOUR BOARD VIEWS CROSSED TOGETHER. `parse_url(..., PHP_URL_PATH)` throws
     * `?view=` away, so `/spaces/13?view=list`, `?view=calendar` and
     * `?view=timeline` all normalise to `/spaces/13` and all answer TRUE from
     * this one clause — this method cannot tell them apart and must not be
     * asked to. That is correct today only because `board`, `list`, `calendar`
     * and `timeline` flipped in ONE commit, and `activity`/`files`/`notes`/
     * `trash` already answered Inertia. Flip one view alone and the rail's
     * `<Link>` carries an Inertia visit onto a Blade route: `@inertiajs/core`
     * answers a non-Inertia 200 by opening `#inertia-error-dialog` rather than
     * falling back to a document load — browser-proven twice, recorded at
     * `Mine/MineScreen.php`'s `tabs()` docblock. A view that ever has to
     * leave again takes the whole clause with it, or the board goes back to
     * full-loading.
     *
     * ⚠️ AND THIS IS NOT WHAT A `?view=` TAB READS. The tab strip's own
     * `inertia` flag is {@see SpaceTabs::REACT_VIEWS}, for exactly the reason
     * above — see {@see SpaceTabStrip}. This clause answers "is the BOARD
     * PATH an Inertia destination", which is the only question the chrome (a
     * rail pin, a section row, a subnav tab) ever asks it.
     *
     * ⚠️ `/mine` HAS NO CLAUSE HERE ANY MORE, AND ITS ABSENCE IS THE POINT.
     * It was the one CONDITIONAL Inertia destination in the product for as
     * long as `config('tasks.react_mine')` existed: a constant entry would
     * have been right in production, where `TASKS_REACT_MINE=true`, and wrong
     * in every local and test tree, where a `<Link>` onto the Blade response
     * opens `#inertia-error-dialog` rather than falling back to a document
     * load. `my-tasks.blade.php` is gone, the flag with it, and `/mine` is
     * now an ordinary `REACT_EXACT` entry — see that constant's own docblock.
     * Every answer `/mine` can give is Inertia: `list`, `board`, `timeline`
     * and all five `calendar` windows leave through `appScreen()`, while
     * `?view=notes` and `?view=files` never reach
     * {@see \App\Http\Controllers\MyTasksController::rendersReact()} at all
     * and leave through {@see \App\Http\Controllers\NoteController::forSpace()}
     * and {@see \App\Http\Controllers\FilesController::forSpace()}, both of
     * which crossed at work surfaces pages 7 and 4.
     *
     * ⚠️ `/mine/settings` NEVER DEPENDED ON THIS. It is a `REACT` prefix
     * entry and has always answered Inertia; the exact list is matched by
     * identity, so the two cannot interfere.
     */
    public static function isReact(string $href): bool
    {
        $path = rtrim((string) (parse_url($href, PHP_URL_PATH) ?: ''), '/');
        $path = $path === '' ? '/' : $path;

        if (in_array($path, self::REACT_EXACT, true)) {
            return true;
        }

        if (SpacePath::isBoardPath($path)) {
            return true;
        }

        foreach (self::REACT as $react) {
            if ($path === $react || str_starts_with($path, $react . '/')) {
                return true;
            }
        }

        return false;
    }

    /**
     * @return array<string, mixed>
     */
    public function props(Request $request): array
    {
        $uri = $request->getRequestUri() ?? '';
        $resolved = TasksNavigation::resolve($uri);
        $section = TasksNavigation::sectionFor($request->getPathInfo());
        $gates = $this->gates();
        $items = TasksNavigation::permitted(TasksNavigation::items(), ...$gates);
        // Habits tracker can be switched off in Account › Habits; keep the
        // settings tab, drop the primary rail item so `/habits` is not offered.
        $userId = Auth::id();
        if ($userId !== null && !app(HabitPreferences::class)->enabled((int) $userId)) {
            unset($items['habits']);
        }
        $groups = array_map(
            fn (array $tabs): array => TasksNavigation::permitted($tabs, ...$gates),
            TasksNavigation::groups()
        );

        return [
            'spaceNavigation' => $userId === null ? null : ['accountId' => (int) $userId, 'spaces' => SpaceNavigation::for((int) $userId)],
            'active' => ['sidebar' => $resolved['sidebar'], 'page' => $resolved['page']],
            'brand' => $this->brand(),
            'rail' => $section === null ? $this->rail($request, $items) : null,
            'bottom' => $section === null ? $this->bottom($items, $groups) : null,
            'section' => $section === null ? null : $this->section($section, $resolved, $groups, $request),
            'bar' => ['subnav' => $this->subnav($resolved, $groups), 'actions' => $this->placed($items, 'bar')],
            'user' => $this->user($this->placed($items, 'menu')),
            'footer' => [
                'name' => (string) config('app.name'),
                'year' => date('Y'),
                'holder' => (string) config('app.copyright_holder'),
                'website' => (string) config('app.website'),
            ],
            'banner' => $this->banner(),
            'confirmEmail' => $this->confirmEmailBanner(),
            'timezone' => $this->timezone(),
            'invitations' => $this->invitations(),
            // Section pages draw no rail for it to point at, so nothing is asked there.
            'tour' => $section === null && Tour::waitingOnWeb($request->user()),
            'dialogs' => $this->dialogs(),
        ];
    }

    /**
     * The words the shell's own dialog hosts are drawn with — the ones no
     * browser translator can reach, shipped once per page rather than per
     * surface.
     *
     * ⚠️ ON THE SHARED CHROME PROP, NOT ON THE SCREENS THAT OPEN THE EDITOR,
     * AND THAT IS THE WHOLE REASON THIS KEY EXISTS. The block-repeat editor
     * opens from three places — a chip on the day agenda, a row on Home's
     * "Today" card, a chip on the planner's clock — and the `⋯` panel that
     * opens it (`resources/js/web/menu/row.ts`) is on every page. Its Blade
     * ancestor was included from the layout for exactly that reason:
     * "a window included per surface is a window the third one would have
     * forgotten". {@see \App\Services\BlockRepeatChrome} states why the nine
     * words are props at all rather than `t()` calls — four of them are
     * root-only keys `PijuT` renders as themselves.
     *
     * ⚠️ NESTED UNDER `dialogs` RATHER THAN A BARE `blockRepeat`, DELIBERATELY.
     * The search overlay is a `search` sibling here (round 4b-i,
     * {@see \App\Services\SearchChrome}), quick add is a `quickAdd` sibling
     * since round 4b-ii, and round 5 takes the task drawer's own windows. Each
     * arrives as a sibling here rather than as another top-level chrome key, so
     * `types.ts`'s `ChromeProps` grows by nothing and `Shell.tsx` reads one
     * object.
     *
     * ⚠️ A GUEST PAGE NEVER REACHES THIS AT ALL, AND IT IS REFUSED TWICE OVER.
     * `App\Http\Middleware\HandleInertiaRequests` sends `chrome` as `null` for
     * a guest screen — and a guest screen is not drawn by `Shell.tsx` in the
     * first place: `resources/js/pages/inertia-auth.tsx` sets no layout, so
     * there is no shell, and therefore no `BlockRepeatDialogHost` and no
     * `window.TasksBlockRepeat.ask` on the document at all.
     * `web/menu/row.ts`'s own feature detect would draw no editor row there
     * even if that menu were on the page. A page with nobody signed in has no
     * block to repeat.
     *
     * ⚠️ THE HOST'S `labels: … | null` IS THEREFORE FOR A DIFFERENT CASE, AND
     * IT IS A REAL ONE. Inertia keeps the whole page object in
     * `history.state`, so a reader who presses Back after a deploy hands the
     * NEW bundle a `chrome` shaped the way the PRE-deploy server shaped it,
     * with no `dialogs` key at all. There `Shell.tsx` IS mounted and
     * `chrome.dialogs?.blockRepeat ?? null` is what stops it reading
     * `blockRepeat` off `undefined` and taking the whole chrome down. The host
     * withdraws `ask` for that one restored page and the ⋯ panel is one row
     * short until the next real visit — which is why the answer is `null`
     * rather than nine empty strings: an editor drawn with blank labels is
     * worse than an editor not offered.
     *
     * ⚠️ THE THREE SIBLINGS DO NOT SHARE A SHAPE, AND THAT IS FINE.
     * `blockRepeat` is a flat `array<string, string>` because every word it
     * carries is a label; `search` is `{labels, maxLength, urls}` because
     * {@see \App\Services\SearchChrome} also ships a cap and two hrefs beside
     * its words; `quickAdd` is `{labels, quickWords}` because
     * {@see \App\Services\QuickAddChrome} also ships the seventeen sigil
     * spellings the parser matches against — see each class's own docblock for
     * why those facts are not folded into `labels` itself. Each dialog's own
     * shape is whatever it needs; only the top-level nesting under `dialogs` is
     * the contract.
     *
     * ⚠️ `quickAdd` IS THE ONE WHOSE ABSENCE WOULD BE SILENT RATHER THAN LOUD.
     * Its `quickWords` reached the browser as `window.TASKS_QUICK_WORDS`, written
     * by a `<script>` at the foot of `app.partials.quick-add` until round 4b-ii
     * deleted that partial. Nothing in this repository reports a sigil spelling
     * that has stopped matching, so this key is what keeps `@tomorrow` a date
     * rather than four letters — {@see \App\Services\QuickAddChrome} on why
     * `quickWords()` is a method of its own beside `labels()`.
     *
     * ⚠️ `quickAdd.suggestions` IS THE READER'S SWITCH, so a reader who turned
     * suggestions off is never asked about every pause in their typing.
     *
     * @return array<string, mixed>
     */
    private function dialogs(): array
    {
        $userId = Auth::id();

        return [
            'blockRepeat' => BlockRepeatChrome::labels(),
            'search' => [
                'labels' => SearchChrome::labels(),
                'maxLength' => SearchChrome::maxSearchLength(),
                'urls' => SearchChrome::urls(),
            ],
            'quickAdd' => [
                'labels' => QuickAddChrome::labels(),
                'quickWords' => QuickAddChrome::quickWords(),
                'suggestions' => $userId !== null && app(SuggestionsPreference::class)->isOn((int) $userId),
            ],
        ];
    }

    /**
     * The three gates every chrome component asks, failing CLOSED exactly as
     * the Blade components do: a deploy where a helper never loaded hides the
     * item rather than offering a 403.
     *
     * @return array{0: callable, 1: callable, 2: callable}
     */
    private function gates(): array
    {
        return [
            fn (): bool => function_exists('canEditApp') && canEditApp(),
            fn (): bool => function_exists('isSuperadminUser') && isSuperadminUser(),
            fn (): bool => function_exists('isTenantAdmin') && isTenantAdmin(),
        ];
    }

    /**
     * @return array<string, mixed>
     */
    private function brand(): array
    {
        return [
            'wide' => function_exists('getOrgLogoUrl') ? getOrgLogoUrl() : '',
            'square' => function_exists('getOrgSquareLogoUrl') ? getOrgSquareLogoUrl() : '',
            'href' => buildLocalUrl('/'),
            'label' => (string) config('app.name'),
        ];
    }

    /**
     * @param array<string, array<string, mixed>> $items
     * @return array<string, mixed>
     */
    private function link(string $key, array $item): array
    {
        $href = !empty($item['url_helper']) && function_exists($item['url_helper'])
            ? (string) call_user_func($item['url_helper'])
            : buildLocalUrl(TasksNavigation::prefix() . $item['path']);

        return [
            'key' => $key,
            'label' => __($item['label']),
            'icon' => (string) $item['icon'],
            'href' => $href,
            // Another site's `/` is not our Home, which is all the path says.
            'inertia' => empty($item['external']) && self::isReact($href),
            'external' => (bool) ($item['external'] ?? false),
            'shortcut' => $item['shortcut'] ?? null,
            // ⚠️ THE ACTIVITY ITEM'S COUNT IS FETCHED, NOT RENDERED, AND THIS
            // IS NOW WHERE THE ENDPOINT IS DECIDED. `activity-badge.js` used to
            // derive the same URL from the item's href in the browser; round 6
            // (2026-09-18) deleted it, and `web/chrome/Rail.tsx`'s `RailBadge`
            // asks this `url` instead. The tooltip is unchanged, with the
            // number left for the browser to fill.
            'badge' => empty($item['badge_id']) ? null : [
                'url' => buildLocalUrl(TasksNavigation::prefix() . rtrim($item['path'], '/') . '/unseen'),
                'title' => __('app.js.activity_unseen', ['count' => ':count']),
            ],
        ];
    }

    /**
     * The items drawn in one place — `primary`/`more`/`bottom` on the rail,
     * `bar` in the app bar, `menu` in the account menu.
     *
     * @param array<string, array<string, mixed>> $items
     * @return list<array<string, mixed>>
     */
    private function placed(array $items, string $placement): array
    {
        return array_values(array_map(
            fn (string $key): array => $this->link($key, $items[$key]),
            array_keys(array_filter($items, fn (array $item): bool => $item['placement'] === $placement))
        ));
    }

    /**
     * The rail's `primary` rows as this reader arranged them: Search, Home and
     * My tasks first, in table order; then the movable rows drawn flat; then
     * one "More" group holding the rest. The phone's bottom bar and More sheet
     * are built from `$items` and never see this.
     *
     * ⚠️ MORE HAS NO PLACE OF ITS OWN — it is drawn after the flat rows, and an
     * empty one is not drawn at all. What goes where is
     * {@see RailLayout::arrange()}, whose twin is `arrangeRail()` in
     * `packages/core/view/railLayout.ts` (the desktop rail builds the same
     * shape in `apps/desktop/src/chrome/buildChrome.ts`).
     *
     * @param list<array<string, mixed>> $primary
     * @param array{top: list<string>, more: list<string>} $layout
     * @return list<array<string, mixed>>
     */
    private function arrange(array $primary, array $layout): array
    {
        $byKey = array_column($primary, null, 'key');
        $fixed = array_values(array_filter($primary, fn (array $link): bool => in_array($link['key'], RailLayout::FIXED, true)));
        $rows = array_merge($fixed, array_map(fn (string $key): array => $byKey[$key], $layout['top']));

        if ($layout['more'] === []) {
            return $rows;
        }

        $rows[] = [
            'key' => 'more',
            'label' => __('app.js.rail_more'),
            'icon' => 'fas fa-ellipsis',
            'href' => '#',
            'inertia' => false,
            'external' => false,
            'shortcut' => null,
            'badge' => null,
            'children' => array_map(fn (string $key): array => $byKey[$key], $layout['more']),
        ];

        return $rows;
    }

    /**
     * @param array<string, array<string, mixed>> $items
     * @return array<string, mixed>
     */
    private function rail(Request $request, array $items): array
    {
        $lens = $this->lens($request);
        $primary = $this->placed($items, 'primary');
        $present = array_values(array_diff(array_column($primary, 'key'), RailLayout::FIXED));
        $layout = RailLayout::arrange(RailLayout::forUser((int) (Auth::id() ?? 0)), $present);
        $order = static fn (array $layout): array => ['order' => [...$layout['top'], ...$layout['more']], 'more' => $layout['more']];

        return [
            'primary' => $this->arrange($primary, $layout),
            'more' => $this->placed($items, 'more'),
            'bottom' => $this->placed($items, 'bottom'),
            'pins' => $this->pins($lens === null ? null : $lens['workspace']),
            'lens' => $lens,
            'reorderUrl' => route('app.pins.reorder', absolute: false),
            // ⚠️ WHAT THE "CUSTOMISE SIDEBAR" DIALOG STARTS FROM: the layout drawn
            // now, the default it resets to (the same rule with no saved layout),
            // and where it saves. Movable keys only, this reader's rows only.
            'customise' => [
                'layout' => $order($layout),
                'defaults' => $order(RailLayout::arrange(null, $present)),
                'url' => route('app.preferences.rail', absolute: false),
            ],
            'labels' => [
                'collapse' => __('Collapse sidebar'),
                'expand' => __('Expand sidebar'),
                'more' => __('More'),
                'pinned' => __('app.pinned'),
                'pinnedEmpty' => __('app.pinned_none'),
                'unpin' => __('app.unpin_space'),
                'reorderHint' => __('app.pinned_reorder_hint'),
                // ⚠️ THE ONE SENTENCE THE RAIL NEEDS THAT NO ROW CARRIES: what to
                // say when an unpin or a reorder is refused without a reason.
                // `space-pin.js` read it from the `js` group; the chrome takes it
                // from here.
                'saveFailed' => __('app.js.save_failed'),
            ],
        ];
    }

    /**
     * The reader's pinned boards, exactly as `app/layouts/admin.blade.php`
     * resolves them for the Blade rail.
     *
     * A lens narrowed to one workspace shows that workspace's pins only.
     *
     * @return list<array<string, mixed>>
     */
    private function pins(?int $workspace = null): array
    {
        $workspaces = Workspaces::names();
        $workspaces = Workspaces::several($workspaces) ? $workspaces : [];
        $rows = [];

        foreach ($this->pins->forRail((int) (Auth::id() ?? 0)) as $pin) {
            if ($workspace !== null && (int) ($pin['tenant_id'] ?? 0) !== $workspace) {
                continue;
            }

            $color = (string) ($pin['color'] ?? '');

            $rows[] = [
                'id' => (int) $pin['id'],
                'name' => (string) $pin['name'],
                'workspace' => $workspaces[(int) ($pin['tenant_id'] ?? 0)] ?? '',
                'url' => space_path($pin),
                'icon' => (string) ($pin['icon'] ?? ''),
                'emoji' => (string) ($pin['emoji'] ?? ''),
                'image' => (string) ($pin['image'] ?? ''),
                // Re-checked, not trusted, as the Blade rail checks it: a
                // semicolon in a colour opens a second declaration.
                'color' => preg_match('/^#[0-9a-fA-F]{6}$/', $color) === 1 ? $color : null,
                // ⚠️ `true` FOR EVERY PIN SINCE THE BOARD FLIP, AND THIS LINE
                // DID NOT CHANGE TO SAY SO. It was written switched-off
                // (a20e7495) against the day `isReact()` learned board paths;
                // that day is this commit, and the board clause lives in
                // `isReact()` alone — so a second `SpacePath::isBoardPath()`
                // call here would be the same question asked twice, and the
                // one that could drift. `space_path($pin)` is a pin's
                // canonical `/spaces/{id}-{slug}`, which is precisely what
                // `isBoardPath()` matches. `Rail.tsx` already branches on
                // `pin.inertia`; see `ChromePin.inertia` in `types.ts`.
                'inertia' => self::isReact(space_path($pin)),
                'unpinUrl' => '/spaces/' . (int) $pin['id'] . '/pin',
            ];
        }

        return $rows;
    }

    /**
     * The workspace switcher, for a reader in more than one workspace: live on
     * a page whose route carries `workspace.lens`, {@see fixedLens()} on any
     * other.
     *
     * @return array<string, mixed>|null
     */
    private function lens(Request $request): ?array
    {
        $route = $request->route();
        $honours = $route !== null && in_array('workspace.lens', $route->gatherMiddleware(), true);
        $names = Workspaces::names();

        if (!Workspaces::several($names)) {
            return null;
        }

        if (!$honours) {
            return $this->fixedLens($request, $names);
        }

        $asked = $request->query('workspace');
        $asked = is_string($asked) && ctype_digit($asked) ? (int) $asked : 0;
        $current = isset($names[$asked]) ? $asked : null;
        $marks = Workspaces::images();
        $remembers = $route->getName() === 'app.mine';

        $href = static function (?int $id) use ($request, $remembers): string {
            $query = $request->query();
            $query = $id === null ? $query : array_diff_key($query, array_flip(self::LENS_DROPS));

            unset($query['workspace']);

            if ($remembers && !ViewState::isExplicit($query)) {
                $query[ViewState::RESET] = 1;
            }

            $query['workspace'] = $id ?? 'all';

            return '/' . ltrim($request->path(), '/') . '?' . http_build_query($query);
        };

        $options = [[
            'id' => null,
            'name' => __('app.home_all_workspaces'),
            'href' => $href(null),
            'image' => null,
            'current' => $current === null,
        ]];

        foreach ($names as $id => $name) {
            $options[] = [
                'id' => (int) $id,
                'name' => (string) $name,
                'href' => $href((int) $id),
                'image' => $marks[(int) $id] ?? null,
                'current' => $current === (int) $id,
            ];
        }

        $said = $current === null ? __('app.home_all_workspaces') : (string) $names[$current];

        return [
            'label' => __('app.rail_workspace_label'),
            'said' => $said,
            'tooltip' => __('app.rail_workspace_showing', ['name' => $said]),
            'image' => $current === null ? null : ($marks[$current] ?? null),
            'narrowed' => $current !== null,
            'workspace' => $current,
            'options' => $options,
        ];
    }

    /**
     * The lens on a page that cannot narrow, for a reader in several
     * workspaces: drawn in its place, so the destinations under it never move
     * between pages, but fixed — no list, and a tip that says so. Inside a
     * space it names the space's own workspace; anywhere else the page spans
     * every workspace (`/trash` lists them all), so it says so — never the
     * choice the session remembers, which this page does not apply.
     *
     * `workspace` stays null: a fixed lens narrows nothing, pins included.
     *
     * @param array<int, string> $names
     * @return array<string, mixed>
     */
    private function fixedLens(Request $request, array $names): array
    {
        $space = $request->route()?->parameter('space');
        $id = is_int($space) ? Space::query()->whereKey($space)->value('tenant_id') : null;
        $id = is_numeric($id) && isset($names[(int) $id]) ? (int) $id : null;
        $said = $id === null ? __('app.home_all_workspaces') : (string) $names[$id];

        return [
            'label' => __('app.rail_workspace_label'),
            'said' => $said,
            'tooltip' => __('app.js.rail_workspace_fixed', ['name' => $said]),
            'image' => $id === null ? null : (Workspaces::images()[$id] ?? null),
            'narrowed' => $id !== null,
            'workspace' => null,
            'options' => [],
            'disabled' => true,
        ];
    }

    /**
     * The phone's bar and the sheet behind its More item, as
     * `components/app-mobile-bar.blade.php` lays them out.
     *
     * @param array<string, array<string, mixed>> $items
     * @param array<string, array<string, array<string, mixed>>> $groups
     * @return array<string, mixed>
     */
    private function bottom(array $items, array $groups): array
    {
        $primaryKeys = array_values(array_filter(
            TasksNavigation::mobilePrimary(),
            fn (string $key): bool => isset($items[$key])
        ));
        $sheet = [];

        foreach ($items as $key => $item) {
            if (in_array($key, $primaryKeys, true)) {
                continue;
            }

            if (!empty($groups[$key])) {
                $sheet[] = ['type' => 'header', 'label' => __($item['label'])];

                foreach ($groups[$key] as $tabKey => $tab) {
                    $sheet[] = ['type' => 'link', 'link' => $this->link($tabKey, $tab + ['placement' => 'more'])];
                }

                $sheet[] = ['type' => 'divider'];

                continue;
            }

            $sheet[] = ['type' => 'link', 'link' => $this->link($key, $item)];
        }

        return [
            'primary' => array_map(fn (string $key): array => $this->link($key, $items[$key]), $primaryKeys),
            'sheet' => $sheet,
            // The raised "+" in the middle of the bar; null when the reader cannot add.
            'add' => function_exists('canEditApp') && canEditApp() ? ['label' => __('app.add_task')] : null,
            'labels' => [
                'more' => __('More'),
                'close' => __('Close'),
            ],
        ];
    }

    /**
     * A full-screen section's own sidebar, as `components/section-sidebar
     * .blade.php` builds it from the same three tables.
     *
     * ⚠️ THE WORKSPACE SECTION CARRIES ITS PICKER AND ITS `?workspace=`, and
     * neither comes from view data any more. Both are
     * {@see WorkspaceSectionContext::forRequest()}, which the Blade sidebar and
     * the Blade picker ask too — one class, so the first paint and the React
     * sidebar cannot draw six rows pointing at two different companies. The
     * foot is the one row that never carries the workspace: `/workspace/new` is
     * about a workspace that does not exist yet.
     *
     * ⚠️ AND `picker` IS `null` FOR THE OTHER TWO SECTIONS, and for a reader
     * with one workspace. A person's account and the product have one answer
     * each; a picker naming the only workspace there is would be noise on
     * every page of the section for the commonest kind of account. The guard
     * was `picker.blade.php`'s own `count() > 1`; it lives here now, where a
     * test can ask it.
     *
     * @param array{page: ?string, sidebar: ?string, group: ?string} $resolved
     * @param array<string, array<string, array<string, mixed>>> $groups
     * @return array<string, mixed>
     */
    private function section(string $section, array $resolved, array $groups, Request $request): array
    {
        // ⚠️ NO `active` ON A ROW. What is lit is the screen's answer, given
        // through `useChrome()` after every visit; a flag computed for the
        // request that drew the document would be stale one visit later.
        $item = static fn (string $key, string $id, string $href, string $label, string $icon): array => [
            'key' => $key,
            'id' => $id,
            'href' => $href,
            'label' => __($label),
            'icon' => $icon,
            'inertia' => self::isReact($href),
        ];
        $rows = [];
        $foot = null;
        $picker = null;

        if ($section === 'workspace') {
            $context = WorkspaceSectionContext::forRequest($request);
            $title = $context['personal'] ? 'app.personal_workspace' : 'app.collaboration';
            $icon = 'fas fa-building';

            if (function_exists('isTenantAdmin') && isTenantAdmin()) {
                $items = [];

                foreach (WorkspaceSection::pagesFor($context['personal'], $context['plan']) as $key => $page) {
                    $items[] = $item(
                        'workspace-' . $key,
                        'workspace-page-' . $key,
                        url($page['path'] . $context['query']),
                        $page['label'],
                        $page['icon']
                    );
                }

                $rows[] = ['label' => null, 'items' => $items];
            }

            // ⚠️ THE FOOT NEVER CARRIES THE WORKSPACE, matching
            // `section-sidebar.blade.php`: there is no per-workspace version of
            // "start one", and `?workspace=` on it would answer with the same
            // blank form and look as though the link did nothing.
            $foot = $item('workspace-new', 'workspace-page-new', url('/workspace/new'), 'app.workspace_new', 'fas fa-plus');
            $picker = $this->picker($context, $request);
        } elseif ($section === 'system') {
            $title = 'app.system';
            $icon = 'fas fa-shield-halved';
            $items = [];

            foreach ($groups['system'] ?? [] as $key => $tab) {
                $items[] = $item($key, 'system-page-' . $key, url($tab['path']), $tab['label'], $tab['icon']);
            }

            $rows[] = ['label' => null, 'items' => $items];
        } else {
            $title = 'app.account';
            $icon = 'fas fa-circle-user';

            foreach (TasksNavigation::sections() as $sectionKey => $sectionLabel) {
                $items = [];

                foreach ($groups['account'] ?? [] as $key => $tab) {
                    if (($tab['section'] ?? null) !== $sectionKey) {
                        continue;
                    }

                    $items[] = $item($key, 'account-page-' . $key, url($tab['path']), $tab['label'], $tab['icon']);
                }

                if ($items !== []) {
                    $rows[] = ['label' => __($sectionLabel), 'items' => $items];
                }
            }
        }

        return [
            'key' => $section,
            'title' => __($title),
            'icon' => $icon,
            'backLabel' => __('app.section_back'),
            'backHref' => url('/'),
            'rows' => $rows,
            'foot' => $foot,
            'picker' => $picker,
        ];
    }

    /**
     * The one control that says which workspace the Collaboration section is
     * about, as `app/workspace/picker.blade.php` draws it.
     *
     * ⚠️ THE NAME ARRIVES FINISHED, member suffix and all. It is a server fact
     * about a row — not a sentence the browser composes — so it is built here
     * with `__()`, the same way the Blade partial builds it, rather than shipped
     * as a name and a flag for a component to join.
     *
     * ⚠️ AND THE PROVISIONAL ROW IS `disabled` AND `selected` AT ONCE, which is
     * not a contradiction: it is what keeps a 0 out of `?workspace=`. A select
     * whose selected option is disabled submits no value at all, so pressing
     * Show on `/workspace/new` without choosing anything asks for General with
     * no workspace named — the reader's own. Anything drawing this contract has
     * to keep that: an option marked `disabled` is shown and never navigable,
     * and Show with it still selected goes to `action` bare.
     *
     * ⚠️ AND `action` IS THE CURRENT PATH. Choosing another company from the
     * People page answers with that company's people, rather than dropping the
     * reader on General to navigate back to where they were. The create page is
     * the one exception, for the reason the partial records.
     *
     * @param array{chosen: int, provisional: bool, query: string, options: list<array{id: int, name: string, admin: bool, active: bool}>} $context
     * @return array<string, mixed>|null
     */
    private function picker(array $context, Request $request): ?array
    {
        if (count($context['options']) <= 1) {
            return null;
        }

        $options = [];

        foreach ($context['options'] as $option) {
            $options[] = [
                'id' => $option['id'],
                'name' => $option['admin']
                    ? $option['name']
                    : $option['name'] . ' — ' . __('app.workspace_you_are_a_member'),
                'disabled' => $option['id'] === 0,
                'selected' => $option['id'] === $context['chosen'],
            ];
        }

        return [
            'label' => __('app.workspace_which_label'),
            'showLabel' => __('app.workspace_which_show'),
            'action' => url($context['provisional'] ? '/workspace' : $request->path()),
            'options' => $options,
        ];
    }

    /**
     * The tab strip under the bar: only inside a nav group, as
     * `components/app-subnav.blade.php` draws it.
     *
     * @param array{page: ?string, sidebar: ?string, group: ?string} $resolved
     * @param array<string, array<string, array<string, mixed>>> $groups
     * @return list<array<string, mixed>>
     */
    private function subnav(array $resolved, array $groups): array
    {
        if ($resolved['group'] === null) {
            return [];
        }

        $tabs = [];

        foreach ($groups[$resolved['group']] ?? [] as $key => $tab) {
            $href = buildLocalUrl(TasksNavigation::prefix() . $tab['path']);
            $tabs[] = [
                'key' => $key,
                'label' => __($tab['label']),
                'icon' => (string) $tab['icon'],
                'href' => $href,
                'inertia' => self::isReact($href),
            ];
        }

        return $tabs;
    }

    /**
     * The account menu, as `components/user-menu.blade.php` resolves it.
     *
     * @param list<array<string, mixed>> $links The `menu`-placed items, drawn under Appearance.
     * @return array<string, mixed>
     */
    private function user(array $links = []): array
    {
        $person = Auth::user();

        // ⚠️ `full_name` FIRST — the name on somebody's work is the one every
        // other surface draws; the username is the fallback, not the answer.
        $name = trim((string) ($person->full_name ?? '')) !== ''
            ? (string) $person->full_name
            : (trim((string) ($person->username ?? '')) ?: __('profile.administrator'));

        $locale = app()->getLocale();
        $theme = $person === null
            ? AppearancePreference::THEME_SYSTEM
            : app(AppearancePreference::class)->forAdmin((int) $person->id)['theme'];
        $themeLabels = [
            AppearancePreference::THEME_SYSTEM => __('app.appearance_theme_system'),
            AppearancePreference::THEME_LIGHT => __('app.appearance_theme_light'),
            AppearancePreference::THEME_DARK => __('app.appearance_theme_dark'),
        ];

        return [
            'name' => $name,
            'initials' => PersonInitials::of($name) ?: '?',
            'photo' => $person === null ? null : AvatarService::urlFor((int) $person->id, $person->avatar_path ?? null),
            'workspace' => $this->workspace(),
            'locales' => array_map(static fn (string $code): array => [
                'code' => $code,
                'name' => Locales::name($code),
                'current' => $code === $locale,
            ], Locales::shipped()),
            'themes' => array_map(static fn (string $value): array => [
                'value' => $value,
                'label' => $themeLabels[$value] ?? $value,
                'current' => $value === $theme,
            ], AppearancePreference::THEMES),
            'labels' => [
                'account' => __('Account'),
                'profile' => __('profile.title'),
                'security' => __('security.title'),
                'appearance' => __('app.appearance'),
                'language' => Locales::name($locale),
                'theme' => __('app.appearance_theme'),
                'signOut' => __('Sign out'),
            ],
            'urls' => [
                'profile' => $this->accountUrl('/account/profile'),
                // The demo has no security page to change (Security carries Devices).
                'security' => Route::has('security.show') && !Demo::is($person) ? $this->accountUrl('/account/security') : null,
                'appearance' => $this->accountUrl('/account/appearance'),
                'language' => url('/account/language'),
                'theme' => url('/account/appearance/theme'),
                'logout' => url('/logout'),
            ],
            'links' => $links,
            'csrf' => csrf_token(),
        ];
    }

    /**
     * The plan badge and the team row drawn beside the reader's name.
     *
     * ⚠️ ON `user()`, NEVER `rail()`. `props()` sends `rail`/`bottom` as
     * `null` on every Account, System and Workspace section page — see
     * `$section === null ? … : null` there — which is exactly where this
     * badge matters most: it belongs on the account menu `user()` fills on
     * every page, section or not.
     *
     * ⚠️ `applied()`, NOT `active()`. This asks about the workspace the
     * request ARRIVED in, the same one `isTenantAdmin()` below asks about —
     * {@see \App\Support\Tenancy\TenantRole::isAdminOfSession()}'s own
     * docblock draws the same line: presentation reads the session's
     * workspace, a write that follows a row reads `active()` after
     * `actIn()` has moved it. Chrome is drawn once per request and is
     * presentation throughout, so every fact here follows `applied()`.
     *
     * ⚠️ A NARROW READ, NOT
     * {@see \App\Http\Controllers\Concerns\ManagesWorkspace::workspaceRow()}.
     * That trait answers six more facts no badge needs — SSO state, a
     * team/seat aggregate, a deletion-due lookup — each paid for again on
     * every page this prop ships on. `plan` and the personal flag, read the
     * way {@see \App\Http\Controllers\Concerns\ManagesWorkspace} itself
     * reads the personal one, are the whole of what this row draws.
     *
     * @return array{planLabel: string, team: array{href: string, inertia: bool, label: string, icon: string}|null}|null
     */
    private function workspace(): ?array
    {
        $id = TenantContext::applied();

        if ($id === 0) {
            return null;
        }

        $row = DB::table('tenants')->where('id', $id)->first(['plan', 'personal_for_user_id']);

        if ($row === null) {
            return null;
        }

        $personal = $row->personal_for_user_id !== null;
        // ⚠️ NO QUERY FOR A PERSONAL WORKSPACE — `personal_for_user_id` is
        // `unique()`, so it can never carry a second member.
        $members = $personal ? 1 : (int) DB::table('tenant_users')->where('tenant_id', $id)->count();
        $isAdmin = function_exists('isTenantAdmin') && isTenantAdmin();
        $canInvite = $isAdmin && !$personal;
        $isPersonalAdmin = $isAdmin && $personal;
        $team = null;

        if ($members > 1) {
            // ⚠️ THE HREF SPLITS ON ADMIN. `/workspace/people` shows the
            // roster but sits behind `tenant.admin` and refuses a non-admin;
            // `/workspace` is the one path in `routes/app.php` deliberately
            // left ungated for everybody, so a plain member goes there instead.
            $href = $isAdmin ? url('/workspace/people') : url('/workspace');
            $team = [
                'href' => $href,
                'inertia' => self::isReact($href),
                'label' => trans_choice('app.member_count', $members, ['count' => $members]),
                'icon' => 'fas fa-users',
            ];
        } elseif ($canInvite) {
            $href = url('/workspace/people');
            $team = [
                'href' => $href,
                'inertia' => self::isReact($href),
                'label' => __('app.invite_people'),
                'icon' => 'fas fa-user-plus',
            ];
        } elseif ($isPersonalAdmin) {
            // ⚠️ THE SECTION'S FRONT DOOR, NOT `/workspace/new`. The row used
            // to offer "Start another workspace" — the one thing a lone
            // personal admin has no way to ask for elsewhere, since the rail's
            // own `workspace` item is filtered out of the foot (`Rail.tsx`)
            // and the card is what says that fact instead. It is still one
            // press away: `/workspace` IS that section, and its own sidebar
            // carries the create on its foot (`section()`'s workspace branch,
            // below). What the old row cost was the settings of the workspace
            // they are already in, which had no link from here at all.
            $href = url('/workspace');
            $team = [
                'href' => $href,
                'inertia' => self::isReact($href),
                'label' => __('app.workspace_settings'),
                'icon' => 'fas fa-gear',
            ];
        }

        return [
            'planLabel' => __(Plans::label((string) $row->plan)),
            'team' => $team,
        ];
    }

    /**
     * `profile`, `security` and `appearance` in `user()['urls']` — plan §3.4:
     * once the nine account tab paths join `Chrome::REACT` these answer an
     * Inertia visit, and `UserMenu.tsx` must draw a `<Link>` rather than a
     * plain `<a>` or the shell tears itself down for nothing. `language` and
     * `theme` stay bare strings: native forms, never a visit at all.
     *
     * @return array{href: string, inertia: bool}
     */
    private function accountUrl(string $path): array
    {
        $href = url($path);

        return ['href' => $href, 'inertia' => self::isReact($href)];
    }

    /**
     * "This workspace will be deleted on the 9th" — about the ACTIVE workspace,
     * memoised per request by the service, null on the common path. See
     * `app/partials/workspace-deletion-banner.blade.php`.
     *
     * @return array<string, string>|null
     */
    private function banner(): ?array
    {
        // The shared demo: this banner outranks the deletion notice (§D6).
        if (Demo::is(Auth::user())) {
            return [
                'text' => trans_choice('demo.banner', $minutes = Demo::minutesToReset(), ['minutes' => $minutes]),
                'linkLabel' => __('demo.banner_link'),
                'linkHref' => url('/demo/leave'),
            ];
        }

        $active = TenantContext::active();
        $due = $active === 0 ? null : $this->deletion->dueFor($active);

        if ($due === null) {
            return null;
        }

        return [
            'text' => __('app.workspace_delete_banner', ['date' => $due->isoFormat('LL')]),
            'linkLabel' => __('app.workspace_delete_banner_link'),
            'linkHref' => url('/workspace/danger'),
        ];
    }

    /**
     * "Confirm your email address" — a SEPARATE banner from {@see banner()}
     * above, never folded into it: that one is about the active WORKSPACE
     * and this one is about the ACCOUNT, and a person can be shown both at
     * once. `null` the moment the address is proven, which is the common
     * case for everybody who has ever confirmed one.
     *
     * ⚠️ INDEPENDENT OF THE WALL. `EmailConfirmations::past()` is what
     * `RequireConfirmedEmail` asks and reads `graceDays()` on the way; this
     * asks only `proven()`, so turning `piju.verification.grace_days` off —
     * the switch to reach for if deliverability turns out to be the problem —
     * removes the wall and leaves this banner asking, exactly as plan §3.1
     * says it must.
     *
     * ⚠️ THREE SENTENCES, NOT TWO. Days 1 to 4 ask with no number at all —
     * `shouldCount()` false — because a countdown starting at six is noise;
     * days 5 and 6 count down; day 7 (and day 0, past the deadline but before
     * the wall middleware has had a chance to act on THIS request) say it is
     * the last day rather than printing a number that has reached its floor.
     *
     * @return array<string, mixed>|null
     */
    private function confirmEmailBanner(): ?array
    {
        $user = Auth::user();

        if ($user === null || $this->confirmations->proven($user)) {
            return null;
        }

        // ⚠️ ONE CALL, AND THE ADDRESS COMES OUT OF IT. The strip and the dialog
        // it opens are one surface in two states, so naming two different
        // mailboxes is the one thing they may not do — and they did: this line
        // read `users.email` while {@see ConfirmEmailDialog::props()} resolved
        // the PENDING address, "because saying the old one would send them to
        // the wrong inbox". The always-visible half was the one pointing at the
        // wrong inbox, for as long as a change was in flight.
        $dialog = $this->confirmEmailDialog->props();

        $email = $dialog === null ? (string) $user->email : (string) $dialog['email'];
        $left = (int) $this->confirmations->daysLeft($user);

        // ⚠️ THE TONE IS A FACT, NOT A DECORATION, and the three names are what
        // the two renderers colour by: `asking` is a note, `counting` is a
        // deadline, `last` is today. A banner that looks the same on day one
        // and on the last day has spent its only escalation before it was
        // needed — and one that looks like an error on day one is what
        // teaches people to stop reading banners.
        if (!$this->confirmations->shouldCount($user)) {
            $tone = 'asking';
            $detail = __('auth.confirm_banner_detail', ['email' => $email]);
        } elseif ($left > 1) {
            $tone = 'counting';
            $detail = __('auth.confirm_banner_detail_counting', ['email' => $email, 'days' => $left]);
        } else {
            $tone = 'last';
            $detail = __('auth.confirm_banner_detail_last_day', ['email' => $email]);
        }

        return [
            'tone' => $tone,
            'title' => __('auth.confirm_banner_title'),
            'detail' => $detail,
            'linkLabel' => __('auth.confirm_banner_link'),

            // ⚠️ STILL THE SIGN-IN HOST'S SCREEN, AND IT IS NOT DEAD COPY.
            // The button opens `ConfirmEmailDialog`'s surface over the page
            // the reader is already on; this stays as its `href` so that a
            // middle click, "open in a new tab", a reader whose JavaScript
            // never ran and a chunk that fails to load all reach the screen
            // that answers the same errand. `resources/js/pages/confirm-email-
            // dialog.tsx` claims the plain left click only — the same rule
            // `settings/capture.ts` already states for every settings link.
            'linkHref' => Hosts::signIn('/verify-email'),

            // ⚠️ THE DIALOG'S OWN FACTS, BESIDE THE BANNER'S, RATHER THAN A
            // SECOND PROP ON `chrome`. They are one surface in two states —
            // the strip is what the dialog looks like closed — and a reader
            // with no banner has no way to open the dialog either, so a
            // second nullable key would only ever be null in the same breath
            // as this one. `null` is impossible here in practice (this whole
            // method has already returned for a proven account), and the type
            // says nullable anyway because `props()` answers the same
            // question independently and must be allowed to say no.
            'dialog' => $dialog,
        ];
    }

    /**
     * The two facts about this reader's zone the client needs to decide
     * whether to offer "update my time zone" — or, with the standing
     * preference on, to say nothing and simply post the update.
     *
     * ⚠️ SENT ON EVERY REQUEST, NEVER NULL-WHEN-NOTHING, unlike
     * {@see confirmEmailBanner()} above. Only the browser knows the device's
     * zone — `Intl.DateTimeFormat().resolvedOptions().timeZone` — so the
     * decision of whether there is anything to draw is the client's to make,
     * not this server's; withholding the fact whenever it happens to match
     * would just move that comparison here and still leave the client unable
     * to tell "matches" from "nothing sent".
     *
     * @return array{stored: string, auto: bool}
     */
    private function timezone(): array
    {
        $user = Auth::user();

        return [
            'stored' => (string) ($user?->timezone ?? ''),
            'auto' => $user === null
                ? false
                : app(TimezonePreference::class)->isAuto((int) $user->getAuthIdentifier()),
        ];
    }

    /**
     * The invitations waiting for this reader, for the strip under the bar.
     *
     * ⚠️ `null` WHEN THERE ARE NONE, AND NEVER ANYTHING UNTIL THE ADDRESS IS
     * PROVEN — {@see Invitations::awaitingFor()} is the gate. Every sentence is
     * finished here: the strip is drawn by a screen that has no `js` lang group.
     *
     * @return array{items: list<array<string, mixed>>, labels: array<string, string>}|null
     */
    private function invitations(): ?array
    {
        $user = Auth::user();

        $waiting = $user === null ? [] : app(Invitations::class)->awaitingFor($user);

        if ($waiting === []) {
            return null;
        }

        return [
            'items' => array_map(static fn (array $row): array => [
                'id' => $row['id'],
                'line' => __('profile.invitation_banner_line_' . $row['role'], ['workspace' => $row['tenant_name']]),
                'acceptUrl' => route('app.invitation.take', $row['id'], false),
                'declineUrl' => route('app.invitation.decline', $row['id'], false),
            ], $waiting),
            'labels' => [
                'join' => __('profile.invitation_banner_join'),
                'decline' => __('profile.invitation_banner_decline'),
                'dismiss' => __('profile.invitation_banner_dismiss'),
            ],
        ];
    }
}
