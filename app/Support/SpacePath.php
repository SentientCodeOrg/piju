<?php

namespace App\Support;

use Illuminate\Support\Str;

/**
 * Where a board lives, and what its address says about it.
 *
 * The board used to be served from the ROOT — `/13` — which cost twice. It said
 * nothing: pasted into a chat it reads as an accident rather than as a link to
 * somebody's work. And it made the root namespace a shared one, so every
 * literal top-level path in `routes/app.php` had to be registered ABOVE the
 * board rule or be shadowed by it. Fifteen comments in that file existed only
 * to say so, which is an ordering rule enforced by prose rather than by the
 * router.
 *
 * So a board is `/spaces/13-marketing-site`, and `/spaces` is where it already
 * belonged: the list is `GET /spaces` and seventeen of the board's own
 * endpoints — update, archive, icon, items — were `/spaces/{space}/…` before
 * any of this. A singular `/space/` prefix beside them would have been two
 * prefixes one character apart for one noun.
 *
 * ⚠️ THE NUMBER IS THE ADDRESS AND THE SLUG IS DECORATION. Nothing resolves a
 * board by name: {@see self::id()} reads the leading digits and throws the rest
 * away, so a renamed board is still reachable from every link ever sent for it,
 * and `spaces.name` needs no unique index it could not honour anyway (two
 * workspaces may each hold a "Marketing"). The canonical form is redirected to
 * rather than required — {@see \App\Http\Controllers\SpaceController::show()}.
 *
 * ⚠️ AND THE SLUG IS NOT A SCHEMA CHANGE. It is `spaces.name` at read time.
 * A slug COLUMN would be a second name that drifts from the first the moment
 * somebody renames a board without the write passing through here.
 */
final class SpacePath
{
    /**
     * What a `{space}` segment may look like: the id, optionally trailed by a
     * hyphen and anything that is not a path separator.
     *
     * ⚠️ THIS REPLACES `whereNumber('space')` ON EVERY BOARD ROUTE, including
     * the POSTs the browser modules build from the bare id. Both forms have to
     * match the same rule, because a page reached at its canonical path builds
     * its own form actions from that path — see the `spaceUrl` note in
     * SpaceController::show(). Leaving the writes numeric-only would have made
     * every save on a slugged page a 404.
     */
    public const PATTERN = '[0-9]+(?:-[^/]*)?';

    /** Where every board route hangs. */
    public const PREFIX = '/spaces';

    /**
     * ⚠️ A CAP, BECAUSE `spaces.name` IS 160 CHARS AND A URL IS READ AT A
     * GLANCE. Truncation loses nothing: the id ahead of it is what resolves.
     */
    private const SLUG_MAX = 60;

    /**
     * The canonical path to one board.
     *
     * @param int $id
     * @param string|null $name The board's name, or null where the caller has
     *        only the id — then the path is the bare number, which resolves
     *        identically and is redirected to the named form on arrival.
     * @return string
     */
    public static function for(int $id, ?string $name = null): string
    {
        return self::PREFIX . '/' . self::segment($id, $name);
    }

    /**
     * The `{space}` segment alone — `13-marketing-site`.
     *
     * @param int $id
     * @param string|null $name
     * @return string
     */
    public static function segment(int $id, ?string $name = null): string
    {
        $slug = self::slug((string) $name);

        return $slug === '' ? (string) $id : $id . '-' . $slug;
    }

    /**
     * Which board a segment names.
     *
     * ⚠️ AN EXPLICIT CAST, NOT A TYPED PARAMETER. PHP 8 refuses a
     * leading-numeric string for an `int` argument outright — `f("13-marketing")`
     * is a TypeError, not a coercion — which is why `Route::bind('space', …)`
     * runs this before any controller is called and every handler keeps its
     * `int $space` signature. {@see \App\Providers\TasksServiceProvider::bindSpacePath()}.
     *
     * @param string|int $segment
     * @return int
     */
    public static function id(string|int $segment): int
    {
        return (int) $segment;
    }

    /**
     * The readable tail of a board's address.
     *
     * A name with nothing ASCII in it — a board called only in Chinese, or one
     * named `***` — slugs to the empty string, and then the address is the bare
     * id. That is a board whose name cannot be spelled in a URL, not an error.
     *
     * @param string $name
     * @return string
     */
    public static function slug(string $name): string
    {
        return Str::limit(Str::slug($name), self::SLUG_MAX, '');
    }

    /**
     * True only when `$path` names EXACTLY one board — `/spaces/13-marketing`
     * — and nothing under it.
     *
     * ⚠️ THIS EXISTS SO THE FLIP IS ONE CLAUSE, AND CHANGES NOTHING TODAY.
     * Nothing calls it in a way that affects behaviour yet: `Chrome::isReact()`
     * does not know about board paths, and adding a board clause to it is the
     * board port's atomic flip, later — see `Chrome.php`'s own docblock. Until
     * then this is dead code with a test on it.
     *
     * `/spaces` (the list, `REACT_EXACT`) is false, `/spaces/13-marketing/settings`
     * is false — a board's OWN settings page, still Blade, must not be swept in
     * by a careless prefix match — and `/spaces/13-marketing` is true, slug or
     * no slug. Normalised the way `Chrome::isReact()` normalises its own path:
     * a trailing slash is trimmed, an empty result becomes `/`, and a query
     * string plays no part because `parse_url()` is asked for `PHP_URL_PATH`
     * alone.
     *
     * @param string $path
     * @return bool
     */
    public static function isBoardPath(string $path): bool
    {
        $path = rtrim((string) (parse_url($path, PHP_URL_PATH) ?: ''), '/');
        $path = $path === '' ? '/' : $path;

        return preg_match('#^' . preg_quote(self::PREFIX, '#') . '/' . self::PATTERN . '$#', $path) === 1;
    }
}
