<?php

namespace Tests\Feature;

use Illuminate\Http\Request;
use Illuminate\Routing\Exceptions\UrlGenerationException;
use Illuminate\Support\Facades\Route;
use RecursiveDirectoryIterator;
use RecursiveIteratorIterator;
use Symfony\Component\HttpKernel\Exception\HttpException;
use Tests\TestCase;

/**
 * A form's `action` must be a path something actually serves.
 *
 * ⚠️ WRITTEN AFTER FOUR ROUTES SHIPPED AS NOTHING. The profile photo's upload
 * form posts to `url('/account/profile/avatar')`, and the route serving it sat
 * uncommitted in `routes/app.php` for a day — the view went out, the route
 * did not, and `GET /account/profile/avatar/1` answered 404 on production
 * while `/account/profile` answered 302. Nothing in the suite noticed, and
 * nothing could have: tests run against the working tree, where the route was
 * there the whole time.
 *
 * ⚠️ AND A `route('x')` SCAN WOULD NOT HAVE CAUGHT IT EITHER, which is the
 * reason this test is shaped the way it is rather than copied from Sentient
 * OS's `EveryRouteNameInBladeExistsTest`. Every form on the profile page names
 * its target with `url('/literal/path')`, not `route()` — an undefined route
 * NAME throws, which is loud, but a path no route matches is just a 404 the
 * form posts into. The loud half was already covered. This is the quiet half.
 *
 * ⚠️ IT ALSO CHECKS THE VERB. A path that exists for GET and not for POST is
 * the same silent failure with a 405 instead of a 404 — `Route::match()`
 * raises `MethodNotAllowedHttpException`, which this treats as a miss rather
 * than letting it pass for having matched something.
 *
 * ⚠️ NOT A ROUTE-NAME TEST AS WELL. `route()` throws on a name that does not
 * exist, so any page rendering one fails in whatever test renders it. The
 * failure mode worth a test of its own is the one that produces a working
 * page and a dead button.
 *
 * ⚠️ THE CHROME THAT USED TO CARRY MOST OF THESE FORMS IS GONE. Every
 * `url()`-addressed Blade form this test used to find — `app/partials/*` and
 * `components/*` — crossed to React with the rest of the chrome this round,
 * and `bladeFiles()` was finding zero as a result: not "every form is fine",
 * but the scan had lost its subject. Two things changed to give it one again:
 *
 *  1. **The two POST forms Blade still draws** — `public/board/locked.blade
 *     .php` and `public/note/locked.blade.php`, the passphrase gates in front
 *     of a published board or note — name their action with `route()`, not
 *     `url()`. `formActions()` now reads both shapes; `route()` is resolved
 *     by name and method (`Route::has()` plus the route's own `methods()`),
 *     never by building a path from a guessed parameter, because `route()`
 *     substitutes a parameter without checking a `where()` constraint the way
 *     matching an incoming request does — building `/p/1/unlock` and asking
 *     whether IT is served would 404 on the token's own length regex, a false
 *     failure this test does not exist to produce.
 *  2. **React's own native `<form method="POST">`s are named, not scanned.**
 *     `formActions()` reads a literal path or route name out of Blade source;
 *     the two files left with a real `<form>` — `UserMenu.tsx` and
 *     `Security.tsx` — post to `action={someProp}`, a value built in PHP and
 *     handed across as data, which this scan's regex cannot follow into
 *     another language's source. `test_every_native_react_form_is_accounted_
 *     for()` is the disclosure, not a resolver: it fails the moment a new raw
 *     `<form method="POST">` appears anywhere under `resources/js` with
 *     nobody having named where its action comes from, the same way a new
 *     Blade form failing this scan means somebody has to say where ITS action
 *     goes. See that test's own docblock for what is and is not proved about
 *     the two forms it already knows about.
 *
 * @package Tests\Feature
 */
class EveryFormPostsSomewhereRealTest extends TestCase
{
    /**
     * Form actions this scan sees but cannot judge.
     *
     * ⚠️ EMPTY, AND WORTH KEEPING EMPTY. An entry here is a form nobody is
     * checking any more. If one has to be added, say which view and why.
     *
     * @var string[]
     */
    private const UNCHECKABLE = [];

    /**
     * @return void
     */
    public function test_every_form_action_in_a_view_matches_a_route(): void
    {
        $actions = $this->formActions();

        $this->assertNotEmpty(
            $actions,
            'The scan found no form actions at all, which means it stopped '
            . 'reading the views rather than that every form is fine.'
        );

        $dead = [];

        foreach ($actions as $path => $views) {
            if (in_array($path, self::UNCHECKABLE, true)) {
                continue;
            }

            if (!$this->isServed($path)) {
                $label = str_starts_with($path, 'route:') ? 'route ' . substr($path, 6) : $path;
                $dead[] = $label . '  (' . implode(', ', array_unique($views)) . ')';
            }
        }

        $this->assertSame(
            [],
            $dead,
            "These forms post to a path no POST route matches:\n" . implode("\n", $dead)
        );
    }

    /**
     * ⚠️ A DISCLOSURE, NOT A RESOLVER — see this file's own docblock, point 2.
     * `formActions()` reads a literal path or route name out of Blade
     * source; a React `<form>`'s `action` is a runtime prop
     * (`action={user.urls.logout}`, `action={provider.action}`), built in
     * PHP and handed across as data, so there is no source-level literal
     * for a regex here to resolve the way it resolves `url('/literal/path')`.
     * What this proves instead: the exact set of raw `<form method="POST">`
     * tags in `resources/js` today, so a new one landing with nobody having
     * named its target fails this test rather than silently joining the ones
     * already accounted for.
     *
     * As of this test, there are 4, in 2 files:
     *
     *  - `resources/js/web/chrome/UserMenuView.tsx` (3): `user.urls.language`,
     *    `.theme`, `.logout` — built by `App\Services\Chrome::user()` from
     *    fixed literals (`/account/language`, `/account/appearance/theme`,
     *    `/logout`) and proved as real, working POSTs by
     *    `AccountMenuTest::test_it_posts_the_language_and_the_person_keeps_it`,
     *    `test_choosing_a_theme_changes_the_theme_and_nothing_else`, and
     *    `test_every_destination_on_the_page_is_served` (the same
     *    `Route::match()` check this file makes, asked of the `chrome` props
     *    instead of a view).
     *  - `resources/js/web/settings/tabs/Security.tsx` (1, looped once per
     *    linkable identity provider): `provider.action`, built by
     *    `SecurityController::socialRows()` as
     *    `Hosts::signIn('/login/' . $slug . '/link')` — proved as real,
     *    working POSTs by several of `SocialSignInTest`'s own
     *    `post('/login/google/link', …)` calls, which this scan does not read —
     *    they ask a real provider slug for a real redirect, which is a
     *    stronger proof than this file's route-and-method check would be.
     */
    public function test_every_native_react_form_is_accounted_for(): void
    {
        $found = 0;

        foreach ($this->tsxFiles() as $file) {
            // Comments are not markup: SecurityView.tsx's own docblock SAYS
            // `<form method="POST">`, describing the prop `Security.tsx`
            // hands it, and must not be counted as one.
            $source = preg_replace('#/\*.*?\*/#s', '', (string) file_get_contents($file));

            $found += preg_match_all(
                '/<form\b[^>]*\bmethod=(?:"|\')post(?:"|\')[^>]*>/is',
                (string) $source
            );
        }

        $this->assertSame(
            4,
            $found,
            'A native <form method="POST"> appeared or disappeared under resources/js. '
            . 'Update this count and the list in this test\'s own docblock — name the new '
            . 'form\'s file and where its action comes from, or say why it still cannot be proved.'
        );
    }

    /**
     * Is there a POST route for this path?
     *
     * ⚠️ MATCHED AGAINST THE COLLECTION, NOT REQUESTED. A real request would
     * run `RouteByHost`, the session and the tenant context, and would answer
     * 302 for every path on the wrong host — which says nothing about whether
     * a route exists. `RouteCollection::match()` asks only the question this
     * test is about.
     *
     * @param string $path a concrete path, or `route:` followed by a route name
     * @return bool
     */
    private function isServed(string $path): bool
    {
        // ⚠️ A ROUTE NAME, ASKED BY NAME AND METHOD — never by building a path
        // from it. `route()` substitutes a parameter without checking a
        // `where()` constraint the way matching an incoming request does, so
        // a placeholder like `1` in place of a real token can 404 against the
        // route's own regex while the route is perfectly real. Asking
        // `Route::has()` and reading the matched route's own `methods()`
        // sidesteps the constraint entirely — it does not need a guessed
        // parameter to be a real one.
        if (str_starts_with($path, 'route:')) {
            $name = substr($path, 6);

            if (!Route::has($name)) {
                return false;
            }

            $route = Route::getRoutes()->getByName($name);

            return $route !== null && in_array('POST', $route->methods(), true);
        }

        try {
            Route::getRoutes()->match(Request::create($path, 'POST'));

            return true;
        } catch (HttpException | UrlGenerationException) {
            // NotFound (no such path) and MethodNotAllowed (no POST for it)
            // are both misses, and both are the bug this test is about.
            return false;
        }
    }

    /**
     * Every `action="{{ url(...) }}"` or `action="{{ route(...) }}"` in a
     * view, as a concrete path or (for `route()`) `route:` plus its name.
     *
     * @return array<string, string[]>  path => views that post to it
     */
    private function formActions(): array
    {
        $found = [];

        foreach ($this->bladeFiles() as $file) {
            $source = (string) file_get_contents($file);
            $view = str_replace(dirname(__DIR__, 2) . '/', '', $file);

            // ⚠️ THE WHOLE OPENING TAG, NOT THE `action=` ALONE, because this
            // test is about forms that POST and a view may hold one that does
            // not. The Collaboration section's workspace picker is a GET
            // form — `?workspace=` is what the page already reads, so submitting it
            // IS the mechanism — and scanning for `action=` on its own reported
            // it as posting to a route that will never exist.
            //
            // ⚠️ AND NO METHOD MEANS GET, which is HTML's default and not this
            // application's habit. Reading a missing `method` as POST would put
            // the guard back where it was.
            //
            // ⚠️ `[^>]*` ALONE STOPS AT A `>` INSIDE A QUOTED ATTRIBUTE, and
            // both surviving Blade POST forms have one: `route('public.board
            // .unlock', ['token' => $published->token])` carries a `>` in its
            // own `->` operator, ahead of the tag's real close. Matched as
            // `[^>]*`, `$tags[0]` came back truncated mid-expression and
            // neither the `url()` nor the `route()` branch below ever saw a
            // complete tag — which is how this scan came back with zero
            // actions found even after `route()` support was added, rather
            // than the two real forms it should have. Each attribute value is
            // matched whole now — quoted or not — so a `>` inside one is
            // never mistaken for the tag's close.
            preg_match_all('/<form\b(?:[^>"\']|"[^"]*"|\'[^\']*\')*>/is', $source, $tags);

            foreach ($tags[0] as $tag) {
                if (preg_match('/\bmethod=(?:"|\')\s*post\s*(?:"|\')/i', $tag) !== 1) {
                    continue;
                }

                if (preg_match('/action=(?:"|\')\{\{\s*url\((.+?)\)\s*\}\}/s', $tag, $m) === 1) {
                    $path = $this->concretePath($m[1]);

                    if ($path !== null) {
                        $found[$path][] = $view;
                    }

                    continue;
                }

                // ⚠️ `route()`, THE OTHER SHAPE A FORM'S ACTION TAKES —
                // both surviving Blade POST forms use it, and neither uses
                // `url()`. See this file's own docblock for why the name is
                // resolved by `Route::has()` rather than turned into a path.
                if (preg_match('/action=(?:"|\')\{\{\s*route\((.+?)\)\s*\}\}/s', $tag, $m) === 1) {
                    $name = $this->routeName($m[1]);

                    if ($name !== null) {
                        $found['route:' . $name][] = $view;
                    }
                }
            }
        }

        return $found;
    }

    /**
     * Turn a `url()` argument into one path this test can look up.
     *
     * ⚠️ A CONCATENATION IS STILL CHECKABLE, and most of the interesting ones
     * are concatenations: `url('/account/profile/identities/' . $identity->id
     * . '/unlink')` is exactly the shape a route file forgets. Every non-literal
     * term becomes `1`, which every `whereNumber()` and every slug pattern in
     * this application accepts — so the path that comes out is a real one, and
     * a miss means the route is missing rather than that the id was wrong.
     *
     * Anything with no literal part at all (`url($somewhere)`) returns null:
     * guessing there would report failures nobody can act on.
     *
     * @param string $argument
     * @return string|null
     */
    private function concretePath(string $argument): ?string
    {
        $terms = $this->splitOnConcatenation($argument);

        if ($terms === []) {
            return null;
        }

        $path = '';
        $sawLiteral = false;

        foreach ($terms as $term) {
            if (preg_match("/^'([^']*)'$/", $term, $m) === 1) {
                $path .= $m[1];
                $sawLiteral = true;

                continue;
            }

            $path .= '1';
        }

        if (!$sawLiteral || !str_starts_with($path, '/')) {
            return null;
        }

        return $path;
    }

    /**
     * Turn a `route(name[, params])` argument into the route's own name.
     *
     * ⚠️ THE NAME ONLY. A path built from it by substituting `1` for every
     * parameter, the way `concretePath()` does for `url()`, would fail this
     * test on a route whose `where()` constraint a literal `1` does not
     * satisfy — `public.board.unlock`'s token is a fixed-length hex string,
     * and `/p/1/unlock` matches no route at all even though the real one is
     * fine. `isServed()` asks `Route::has()` and the route's own `methods()`
     * instead, which needs the name and nothing else.
     *
     * @param string $argument
     * @return string|null
     */
    private function routeName(string $argument): ?string
    {
        $terms = $this->splitOnConcatenation($argument);

        if ($terms === [] || preg_match("/^'([^']*)'$/", $terms[0], $m) !== 1) {
            return null;
        }

        return $m[1];
    }

    /**
     * Split a PHP expression on its top-level `.` operators.
     *
     * Quotes are tracked so that a dot INSIDE a string — `'/a.b'`, or a route
     * segment with one — is not mistaken for the operator.
     *
     * @param string $argument
     * @return string[]
     */
    private function splitOnConcatenation(string $argument): array
    {
        $terms = [];
        $current = '';
        $quote = null;
        $depth = 0;

        foreach (str_split(trim($argument)) as $char) {
            if ($quote !== null) {
                $current .= $char;

                if ($char === $quote) {
                    $quote = null;
                }

                continue;
            }

            if ($char === "'" || $char === '"') {
                $quote = $char;
                $current .= $char;

                continue;
            }

            if ($char === '(' || $char === '[') {
                $depth++;
            }

            if ($char === ')' || $char === ']') {
                $depth--;
            }

            // A comma at depth zero is url()'s SECOND argument, not part of
            // the path.
            if ($char === ',' && $depth === 0) {
                break;
            }

            if ($char === '.' && $depth === 0) {
                $terms[] = trim($current);
                $current = '';

                continue;
            }

            $current .= $char;
        }

        if (trim($current) !== '') {
            $terms[] = trim($current);
        }

        return array_values(array_filter($terms, fn (string $t): bool => $t !== ''));
    }

    /**
     * @return string[]
     */
    private function bladeFiles(): array
    {
        $found = [];
        $views = dirname(__DIR__, 2) . '/resources/views';

        /** @var \SplFileInfo $file */
        foreach (new RecursiveIteratorIterator(new RecursiveDirectoryIterator($views)) as $file) {
            if ($file->isFile() && str_ends_with($file->getFilename(), '.blade.php')) {
                $found[] = $file->getPathname();
            }
        }

        sort($found);

        return $found;
    }

    /**
     * Every `.ts`/`.tsx` source file the product ships, `__tests__` excluded.
     *
     * ⚠️ A VITEST FIXTURE DRAWS SYNTHETIC PROPS, NOT REAL ONES. A suite under
     * `__tests__` can construct a `<form method="POST">` of its own to
     * exercise a component in isolation — that is not a form the product
     * ships, so it is not this scan's subject.
     *
     * @return string[]
     */
    private function tsxFiles(): array
    {
        $found = [];
        $root = dirname(__DIR__, 2) . '/resources/js';

        /** @var \SplFileInfo $file */
        foreach (new RecursiveIteratorIterator(new RecursiveDirectoryIterator($root)) as $file) {
            if (!$file->isFile()) {
                continue;
            }

            $name = $file->getFilename();

            if (!str_ends_with($name, '.ts') && !str_ends_with($name, '.tsx')) {
                continue;
            }

            if (str_contains($file->getPathname(), DIRECTORY_SEPARATOR . '__tests__' . DIRECTORY_SEPARATOR)) {
                continue;
            }

            $found[] = $file->getPathname();
        }

        sort($found);

        return $found;
    }
}
