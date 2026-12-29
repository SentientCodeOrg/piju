<?php

namespace App\Support;

use App\Models\PublishedNote;
use App\Models\PublishedSpace;
use App\Services\TaskAccessService;
use App\Services\ViewPreference;
use App\Support\Tenancy\TenantContext;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;

/**
 * A published board or note somebody meant to open for editing after signing in.
 *
 * ⚠️ THE SAME SHAPE AS {@see JoinIntent}, AND FOR THE SAME REASON. Sign-in
 * deliberately reads no `?next=`, no `intended`, no Referer — an open redirect
 * on the host that takes the password is the one that gets used. This is a
 * path this application put in the session itself when a guest asked to edit
 * a published page, and the path it becomes is this application's own.
 *
 * ⚠️ THE BOARD PATH GOES ONLY TO SOMEBODY WHO CAN ALREADY OPEN THE BOARD.
 * `space_path()` is a slug of the board's internal name plus its id — the very
 * name a custom public title exists to hide — so {@see forVisitor()} asks as
 * the VISITOR first, and a guest is parked on the publication's own `/edit`
 * address, which asks again once they are somebody.
 *
 * ⚠️ IT IS SPENT ONCE, UNLIKE A JOIN. An invitation must survive a slow
 * redirect; a "log in to edit" errand is one hop into the product, and leaving
 * it in the session would steal the next unrelated sign-in.
 */
final class PublishEditIntent
{
    private const KEY = 'publish.edit';

    /**
     * The signed-in board path a publication should land on.
     *
     * @param PublishedSpace $published
     * @return string
     */
    public static function pathFor(PublishedSpace $published): string
    {
        $view = (string) $published->view;
        $tail = in_array($view, ViewPreference::VIEWS, true) ? '?view=' . $view : '';

        return space_path($published->space, $tail);
    }

    /**
     * The signed-in notes path a published note or folder should land on.
     *
     * @param PublishedNote $published
     * @return string
     */
    public static function pathForNote(PublishedNote $published): string
    {
        if ($published->isFolder()) {
            $tail = '?view=notes&nfolder=' . (int) $published->folder_id;
        } else {
            $tail = '?view=notes&note=' . (int) $published->note_id;
        }

        return space_path($published->space ?? (int) $published->space_id, $tail);
    }

    /**
     * The signed-in path for this publication, or null unless the signed-in
     * visitor can view its board.
     *
     * ⚠️ AS THE VISITOR, NOT AS THE PUBLISHER. A public page runs under the
     * publisher's memberships ({@see \App\Services\SpacePublication::resolve()}),
     * so the visitor's own are applied for this one question and the
     * publisher's are put back. And with a FRESH access service: the scoped
     * one has memoised the publisher's reads — module-visible boards among
     * them — and would answer for the wrong person.
     *
     * @param PublishedSpace|PublishedNote $published
     * @return string|null
     */
    public static function forVisitor(PublishedSpace|PublishedNote $published): ?string
    {
        $userId = (int) Auth::id();

        if ($userId === 0) {
            return null;
        }

        $publisher = TenantContext::snapshot();

        try {
            TenantContext::apply(TenantContext::membershipsFor($userId), null, $userId);

            if (!(new TaskAccessService())->canView((int) $published->space_id, $userId)) {
                return null;
            }

            return $published instanceof PublishedNote ? self::pathForNote($published) : self::pathFor($published);
        } finally {
            TenantContext::restore($publisher);
        }
    }

    public static function remember(Request $request, string $path): void
    {
        if (self::isOwnPath($path)) {
            $request->session()->put(self::KEY, $path);
        }
    }

    public static function forget(Request $request): void
    {
        $request->session()->forget(self::KEY);
    }

    /**
     * Where to send somebody who just signed in, if they asked to edit.
     *
     * @param Request $request
     * @return RedirectResponse|null
     */
    public static function afterSignIn(Request $request): ?RedirectResponse
    {
        $to = self::pendingUrl($request);

        return $to === null ? null : redirect()->to($to);
    }

    /**
     * The same answer as a URL, for the doors that reply in JSON or with
     * `Inertia::location()`.
     *
     * ⚠️ A `pull()`, NOT A READ. See the class header — this errand is spent
     * the moment a door consumes it.
     *
     * @param Request $request
     * @return string|null
     */
    public static function pendingUrl(Request $request): ?string
    {
        $path = $request->session()->pull(self::KEY);

        return self::isOwnPath($path) ? $path : null;
    }

    /**
     * Whether a session value is a path this product itself would have written.
     *
     * @param mixed $path
     * @return bool
     */
    private static function isOwnPath(mixed $path): bool
    {
        if (!is_string($path) || $path === '') {
            return false;
        }

        $parts = parse_url($path);

        if (!is_array($parts) || isset($parts['scheme']) || isset($parts['host'])) {
            return false;
        }

        $route = (string) ($parts['path'] ?? '');

        // A guest's errand: the publication's own `/edit`, which decides again
        // once they are signed in. See forVisitor().
        if (!isset($parts['query']) && preg_match('#^/[pn]/[a-f0-9]{' . PublishedSpace::TOKEN_LENGTH . '}/edit$#', $route)) {
            return true;
        }

        if (!preg_match('#^' . preg_quote(SpacePath::PREFIX, '#') . '/(' . SpacePath::PATTERN . ')$#', $route)) {
            return false;
        }

        $query = (string) ($parts['query'] ?? '');

        if ($query === '') {
            return true;
        }

        parse_str($query, $params);

        $view = $params['view'] ?? null;

        if (!is_string($view)) {
            return false;
        }

        if (in_array($view, ViewPreference::VIEWS, true)) {
            return array_keys($params) === ['view'];
        }

        if ($view !== 'notes') {
            return false;
        }

        foreach ($params as $key => $value) {
            if ($key === 'view') {
                continue;
            }

            if ($key !== 'note' && $key !== 'nfolder') {
                return false;
            }

            if (!is_string($value) || !ctype_digit($value) || (int) $value < 1) {
                return false;
            }
        }

        return true;
    }
}
