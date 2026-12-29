<?php

/**
 * A board published to the web, and the passphrase gate in front of some of
 * them.
 *
 * The product's second endpoint with no session — the first is the calendar
 * feed — and the first that answers HTML. Everything that makes that safe is
 * one floor down in {@see SpacePublication::resolve()}: the token names a
 * PUBLISHER, that person's memberships become the tenant context, and every
 * row is then read through `Task::visibleTo()` as them. This controller turns
 * the answer into a page.
 *
 * ⚠️ NOTHING HERE DECIDES ACCESS. Not the token's shape, not the passphrase,
 * not the board's archived flag: the service decides all of it and answers
 * null, and null is one 404. A distinct status for "revoked" and "archived"
 * and "no such token" would tell whoever holds a dead address why it died.
 *
 * ⚠️ ONE WRITE ON THE READ PATH, and it is a fact about the fetch itself:
 * `last_viewed_at`, throttled to an hour in the service. The unlock POST
 * writes a session flag for the poster and nothing else.
 *
 * ⚠️ READ-ONLY IS ENFORCED BY WHAT IS NOT HERE. There is no write endpoint on
 * this prefix that changes a board, the templates load no application
 * JavaScript, and every board endpoint the signed-in page would use sits
 * behind `auth`. The one extra GET under `/p` — {@see edit()} — only parks a
 * session intent and sends the reader to sign-in; it writes nothing on the
 * board.
 *
 * @package App\Http\Controllers
 */

namespace App\Http\Controllers;

use App\Models\PublishedSpace;
use App\Services\PublishedBoard;
use App\Services\SpacePublication;
use App\Support\Hosts;
use App\Support\Locales;
use App\Support\PublishEditIntent;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Response;
use Illuminate\Support\Facades\Auth;
use Symfony\Component\HttpKernel\Exception\NotFoundHttpException;

class PublicSpaceController extends Controller
{
    /**
     * Which publications this browser has already answered for.
     *
     * ⚠️ A LIST, NOT ONE ID. Somebody following two links from the same
     * newsletter must not be asked again for the first one because they opened
     * the second.
     */
    private const UNLOCKED = 'published.unlocked';

    /**
     * @param SpacePublication $publications
     * @param PublishedBoard $boards
     */
    public function __construct(
        private readonly SpacePublication $publications,
        private readonly PublishedBoard $boards
    ) {
    }

    /**
     * GET /p/{token}
     *
     * @param Request $request
     * @param string $token
     * @return Response
     */
    public function show(Request $request, string $token): Response
    {
        $published = $this->resolveOr404($token);

        // ⚠️ THE LOCALE IS THE WORKSPACE'S, and it is set HERE rather than in
        // SetUserLocale because that middleware deliberately refuses to read a
        // workspace for a guest — for a guest of the APPLICATION, whose
        // language would then leak which workspace the connection last served.
        // This request has named a workspace out loud, by holding an address
        // its owner minted, so an Italian company's published board reads
        // Italian to a stranger rather than in whatever the instance defaults
        // to.
        $locale = Locales::forWorkspace();

        if ($locale !== null) {
            app()->setLocale($locale);
        }

        if ($this->isLockedFor($request, $published)) {
            return $this->page('public.board.locked', [
                'published' => $published,
                'title' => $this->boards->title($published),
                'wrong' => false,
                'edit' => $this->editLink($published),
            ]);
        }

        $this->publications->markViewed($published);

        return $this->page(
            'public.board.page',
            $this->boards->forPage($published, $request->query()) + [
                'edit' => $this->editLink($published),
            ]
        );
    }

    /**
     * GET /p/{token}/edit
     *
     * Remembers the signed-in board path in the session and sends a guest to
     * sign-in — the published-board twin of opening `/join/{token}` before
     * authenticating. A reader who is already signed in goes straight to the
     * board.
     *
     * ⚠️ A GET, AND IT WRITES ONLY THE SESSION. It is not a board write, and
     * it must not become one: read-only on `/p` is the absence of endpoints
     * that change work, not the absence of a way back into the product.
     *
     * @param Request $request
     * @param string $token
     * @return RedirectResponse
     */
    public function edit(Request $request, string $token): RedirectResponse
    {
        $published = $this->resolveOr404($token);

        // ⚠️ A NON-MEMBER IS SENT BACK TO THE PAGE THEY CAME FROM, never to a
        // board path — that path spells the board's internal name.
        if (Auth::check()) {
            return redirect()->to(PublishEditIntent::forVisitor($published) ?? $published->publicPath());
        }

        // A guest is nobody yet: park THIS address, which asks again after sign-in.
        PublishEditIntent::remember($request, route('public.board.edit', ['token' => $published->token], false));

        // ⚠️ Hosts::signIn(), NOT route('login') ON THIS HOST. With the split
        // on, `/login` on the application host is a 302 that turns into a GET
        // on the sign-in host — fine for a link, but the intent is already in
        // the shared session cookie, so naming the sign-in host keeps one hop.
        return redirect()->away(Hosts::signIn());
    }

    /**
     * POST /p/{token}/unlock
     *
     * ⚠️ A POST, WITH A CSRF TOKEN LIKE EVERY OTHER FORM IN THIS PRODUCT. The
     * guest has a session — the `web` group gives everybody one — so there is a
     * token to check, and a GET carrying a passphrase would put it in every
     * proxy log between here and the reader.
     *
     * ⚠️ THROTTLED ON THE ROUTE. The passphrase is short by design (see
     * PublishedSpace::PASSPHRASE_MIN and why), so the thing that makes it worth
     * having is that it cannot be tried a thousand times a minute.
     *
     * @param Request $request
     * @param string $token
     * @return Response|RedirectResponse
     */
    public function unlock(Request $request, string $token): Response|RedirectResponse
    {
        $published = $this->resolveOr404($token);

        // Nothing to unlock: the publisher took the passphrase off while
        // somebody was typing it. Send them to the board rather than refusing
        // a question that no longer exists.
        if (!$published->isLocked()) {
            return redirect($published->publicPath());
        }

        $typed = $request->input('passphrase');
        $typed = is_string($typed) ? $typed : '';

        if (!$this->publications->unlocks($published, $typed)) {
            // ⚠️ RENDERED, NOT REDIRECTED WITH A FLASH. A redirect would make
            // the browser re-ask for a page the reader cannot see yet, and the
            // wrong-passphrase state has to survive on the screen that has the
            // box on it.
            return $this->page('public.board.locked', [
                'published' => $published,
                'title' => $this->boards->title($published),
                'wrong' => true,
                'edit' => $this->editLink($published),
            ]);
        }

        $opened = $request->session()->get(self::UNLOCKED, []);
        $opened = is_array($opened) ? $opened : [];
        $opened[] = (int) $published->id;

        // ⚠️ THE SESSION IS REGENERATED ON THE WAY IN, which is the same
        // precaution a sign-in takes: the browser arrived holding an id
        // somebody could have fixed for it, and this request is the moment
        // that id starts meaning "may read this board".
        $request->session()->regenerate();
        $request->session()->put(self::UNLOCKED, array_values(array_unique($opened)));

        return redirect($published->publicPath());
    }

    /**
     * The publication one address names, or the one refusal this file has.
     *
     * @param string $token
     * @return PublishedSpace
     */
    private function resolveOr404(string $token): PublishedSpace
    {
        $published = $this->publications->resolve($token);

        if ($published === null) {
            throw new NotFoundHttpException();
        }

        return $published;
    }

    /**
     * Whether this browser still owes a passphrase.
     *
     * @param Request $request
     * @param PublishedSpace $published
     * @return bool
     */
    private function isLockedFor(Request $request, PublishedSpace $published): bool
    {
        if (!$published->isLocked()) {
            return false;
        }

        if (!$request->hasSession()) {
            return true;
        }

        $opened = $request->session()->get(self::UNLOCKED, []);

        return !is_array($opened) || !in_array((int) $published->id, array_map('intval', $opened), true);
    }

    /**
     * The masthead link that takes a stranger (or a signed-in member) into the
     * real board.
     *
     * ⚠️ NONE FOR SOMEBODY SIGNED IN WHO CANNOT OPEN THE BOARD: its path is
     * the internal name a custom title hides. See PublishEditIntent::forVisitor().
     *
     * @param PublishedSpace $published
     * @return array{href: string, label: string}|null
     */
    private function editLink(PublishedSpace $published): ?array
    {
        if (Auth::check()) {
            $path = PublishEditIntent::forVisitor($published);

            return $path === null ? null : [
                'href' => $path,
                'label' => __('app.publish_open_board'),
            ];
        }

        return [
            'href' => route('public.board.edit', ['token' => $published->token]),
            'label' => __('app.publish_login_to_edit'),
        ];
    }

    /**
     * One rendered page, wearing the headers every answer on this prefix wears.
     *
     * @param string $view
     * @param array<string, mixed> $data
     * @return Response
     */
    private function page(string $view, array $data): Response
    {
        return response()->view($view, $data)->withHeaders([
            // ⚠️ THE URL IS A BEARER CREDENTIAL. It should never be in an
            // index, and a crawler that finds one in a shared document must not
            // publish somebody's board. This is the same header the calendar
            // feed carries, for the same reason, and it is the reason the
            // product's own robots.txt is not enough: the address will be
            // pasted into places that fetch it.
            'X-Robots-Tag' => 'noindex, nofollow, noarchive',
            // ⚠️ `no-store`, NOT A SHORT max-age. A passphrase-gated board
            // stored by a shared proxy is the whole lock defeated, and a board
            // without one is live data whose stale copy reads as the product
            // being broken.
            'Cache-Control' => 'no-store, private',
            'Referrer-Policy' => 'no-referrer',
        ]);
    }
}
