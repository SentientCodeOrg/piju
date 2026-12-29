<?php

/**
 * A note — or a folder of them — published to the web, and the passphrase gate
 * in front of some of them.
 *
 * {@see PublicSpaceController} is this file one screen back and every rule it
 * states holds here: nothing on this page decides access ({@see
 * \App\Services\NotePublication::resolve()} decides all of it and answers
 * null, and null is one 404); the only write on the read path is
 * `last_viewed_at`; and read-only is enforced by what is NOT here — no write
 * endpoint on this prefix, no application JavaScript in the templates, and
 * every note endpoint the signed-in page would use behind `auth`. The one
 * extra GET under `/n` — {@see edit()} — only parks a session intent and sends
 * the reader to sign-in; it writes nothing on the note.
 *
 * ⚠️ THE PROSE IS RENDERED WITH NO WIKI RESOLVER AND NO ANCHOR PREFIX. A
 * `[[Title]]` on a published page draws as unwritten rather than as a link,
 * deliberately: resolving it would mean the visitor could learn which titles
 * exist on a board they cannot see, one guess at a time, and the link would
 * lead somewhere they cannot open anyway. `follow_links` governs the links the
 * publisher WROTE, and even then only within this publication.
 *
 * ⚠️ AND NOTHING ON THE PAGE MAY ASK THE READER'S BROWSER FOR SOMEBODY ELSE'S
 * BYTES. {@see forStrangers()} is where that is enforced, for links and for
 * pictures alike: a reader here is anonymous by construction, and a fetch we
 * emit is us handing a third party their IP, their User-Agent and the minute
 * they read it.
 *
 * @package App\Http\Controllers
 */

namespace App\Http\Controllers;

use App\Models\Attachment;
use App\Models\Note;
use App\Models\PublishedNote;
use App\Services\AttachmentPreview;
use App\Services\NotePublication;
use App\Services\TaskAttachmentService;
use App\Services\Markdown\UnwrittenWikiLinks;
use App\Services\TaskMarkdown;
use App\Support\Formatter;
use App\Support\Hosts;
use App\Support\Locales;
use App\Support\PublishEditIntent;
use App\Support\Tenancy\TenantContext;
use DOMDocument;
use DOMElement;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Response;
use Symfony\Component\HttpFoundation\BinaryFileResponse;
use Symfony\Component\HttpFoundation\HeaderUtils;
use Illuminate\Support\Facades\Auth;
use Symfony\Component\HttpKernel\Exception\NotFoundHttpException;

class PublicNoteController extends Controller
{
    /**
     * Which publications this browser has already answered for.
     *
     * ⚠️ ITS OWN LIST, not the board's. The two prefixes mint different
     * tokens against different tables, and an id that unlocked a board must
     * never unlock the note that happens to share it.
     */
    private const UNLOCKED = 'published.notes.unlocked';

    /**
     * @param NotePublication $publications
     */
    public function __construct(private readonly NotePublication $publications)
    {
    }

    /**
     * GET /n/{token}
     *
     * @param Request $request
     * @param string $token
     * @return Response
     */
    public function show(Request $request, string $token): Response
    {
        $published = $this->resolveOr404($token);

        // The workspace's own language — this request has named a workspace out
        // loud by holding an address its owner minted. See
        // PublicSpaceController::show() for why it is not SetUserLocale's job.
        $locale = Locales::forWorkspace();

        if ($locale !== null) {
            app()->setLocale($locale);
        }

        if ($this->isLockedFor($request, $published)) {
            return $this->page('public.note.locked', [
                'published' => $published,
                'title' => $this->title($published),
                'footer' => $this->footer(),
                'wrong' => false,
                'edit' => $this->editLink($published),
            ]);
        }

        $this->publications->markViewed($published);

        return $this->page('public.note.page', $this->forPage($published) + [
            'edit' => $this->editLink($published),
        ]);
    }

    /**
     * GET /n/{token}/files/{attachment} — a picture or file the page draws.
     *
     * ⚠️ ONLY A NOTE'S OWN FILE, NAMED BY ITS NOTE'S BODY, OF A NOTE THIS PAGE
     * DRAWS ({@see NotePublication::draws()}), and only past the passphrase. A task's file
     * stays private. Read in the publisher's workspace — RLS answers zero rows
     * otherwise — and sent with the page's own headers. An image goes inline
     * under the attachment preview's inert policy; anything else downloads.
     *
     * @param Request $request
     * @param string $token
     * @param int $attachment
     * @return BinaryFileResponse
     */
    public function file(Request $request, string $token, int $attachment): BinaryFileResponse
    {
        $published = $this->resolveOr404($token);

        if ($this->isLockedFor($request, $published)) {
            throw new NotFoundHttpException();
        }

        // ⚠️ THIS ONE FILE ONLY: its note is on the page and its OWN body names
        // it. No page scan per picture.
        $found = Attachment::query()->whereNotNull('note_id')->find($attachment);
        $note = $found === null ? null : Note::query()->find((int) $found->note_id);

        if ($note === null
            || !in_array($attachment, Attachment::namedIn((string) $note->body), true)
            || !$this->publications->draws($published, (int) $note->id)) {
            throw new NotFoundHttpException();
        }

        TenantContext::actIn((int) $note->tenant_id);

        $path = app(TaskAttachmentService::class)->absolutePath($found);

        if (!is_file($path)) {
            throw new NotFoundHttpException();
        }

        $stored = (string) $found->filename;
        $image = AttachmentPreview::kind($stored) === AttachmentPreview::IMAGE;
        $original = (string) $found->original_name;
        $offered = $original === '' || preg_match('~[/\\\\%]~', $original) === 1 ? $stored : $original;

        return response()->file($path, [
            'Content-Type' => $image ? (string) AttachmentPreview::contentType($stored) : 'application/octet-stream',
            'Content-Disposition' => HeaderUtils::makeDisposition(
                $image ? HeaderUtils::DISPOSITION_INLINE : HeaderUtils::DISPOSITION_ATTACHMENT,
                $offered,
                $stored
            ),
            'X-Content-Type-Options' => 'nosniff',
            'Content-Security-Policy' => "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'",
            'X-Robots-Tag' => 'noindex, nofollow, noarchive',
            'Cache-Control' => 'no-store, private',
            'Referrer-Policy' => 'no-referrer',
        ]);
    }

    /**
     * The files this page may serve: owned by a note it draws AND named in
     * that note's own body. One query.
     *
     * @param \Illuminate\Support\Collection<int, Note> $notes
     * @return array<int, int>
     */
    private function servedFiles($notes): array
    {
        $named = [];

        foreach ($notes as $note) {
            foreach (Attachment::namedIn((string) $note->body) as $id) {
                $named[$id] = (int) $note->id;
            }
        }

        if ($named === []) {
            return [];
        }

        return Attachment::query()
            ->whereIn('id', array_keys($named))
            ->whereIn('note_id', $notes->pluck('id')->all())
            ->get(['id', 'note_id'])
            ->filter(static fn (Attachment $file): bool => in_array(
                (int) $file->id,
                Attachment::namedIn((string) $notes->firstWhere('id', (int) $file->note_id)?->body),
                true
            ))
            ->map(static fn (Attachment $file): int => (int) $file->id)
            ->values()
            ->all();
    }

    /**
     * GET /n/{token}/edit
     *
     * Remembers the signed-in notes path in the session and sends a guest to
     * sign-in — the published-note twin of {@see PublicSpaceController::edit()}.
     *
     * @param Request $request
     * @param string $token
     * @return RedirectResponse
     */
    public function edit(Request $request, string $token): RedirectResponse
    {
        $published = $this->resolveOr404($token);

        // ⚠️ A NON-MEMBER IS SENT BACK TO THE PAGE — see PublicSpaceController::edit().
        if (Auth::check()) {
            return redirect()->to(PublishEditIntent::forVisitor($published) ?? $published->publicPath());
        }

        PublishEditIntent::remember($request, route('public.note.edit', ['token' => $published->token], false));

        return redirect()->away(Hosts::signIn());
    }

    /**
     * POST /n/{token}/unlock
     *
     * @param Request $request
     * @param string $token
     * @return Response|RedirectResponse
     */
    public function unlock(Request $request, string $token): Response|RedirectResponse
    {
        $published = $this->resolveOr404($token);

        // The publisher took the passphrase off while somebody was typing it.
        if (!$published->isLocked()) {
            return redirect($published->publicPath());
        }

        $typed = $request->input('passphrase');
        $typed = is_string($typed) ? $typed : '';

        if (!$this->publications->unlocks($published, $typed)) {
            // Rendered, not redirected: the wrong-passphrase state has to
            // survive on the screen that has the box on it.
            return $this->page('public.note.locked', [
                'published' => $published,
                'title' => $this->title($published),
                'footer' => $this->footer(),
                'wrong' => true,
                'edit' => $this->editLink($published),
            ]);
        }

        $opened = $request->session()->get(self::UNLOCKED, []);
        $opened = is_array($opened) ? $opened : [];
        $opened[] = (int) $published->id;

        $request->session()->regenerate();
        $request->session()->put(self::UNLOCKED, array_values(array_unique($opened)));

        return redirect($published->publicPath());
    }

    /**
     * What the page draws.
     *
     * @param PublishedNote $published
     * @return array<string, mixed>
     */
    private function forPage(PublishedNote $published): array
    {
        // ⚠️ ONE MORE ROW THAN THE PAGE DRAWS, WHICH IS HOW IT KNOWS IT WAS
        // CUT — the rule {@see \App\Services\PublishedBoard::forPage()} states
        // above the same three lines, and the same bug. The view used to ask
        // `count($notes) >= MAX_NOTES` of a list SQL had capped at exactly
        // MAX_NOTES, so a folder holding precisely 200 notes told every
        // visitor it was showing "the first 200" of more while it was showing
        // all of them. Truncation is not derivable from a capped count; it
        // needs the row the cap left out.
        $rows = $this->publications->notesFor($published);
        $truncated = $rows->count() > NotePublication::MAX_NOTES;
        $notes = $truncated ? $rows->take(NotePublication::MAX_NOTES)->values() : $rows;

        // Which notes are ON this page, so a link between two of them can
        // become a jump rather than a dead end.
        $ids = $notes->pluck('id')->map(static fn ($id): int => (int) $id)->all();
        // The note files this page serves itself (`file()`), for forStrangers().
        $files = $this->servedFiles($notes);
        // A published folder's subfolders, for the headings between its notes (D4).
        $shelves = $this->publications->shelvesFor($published);

        return [
            'published' => $published,
            'title' => $this->title($published),
            'footer' => $this->footer(),
            'isSet' => $published->isFolder(),
            'truncated' => $truncated,
            'notes' => $notes->map(function (Note $note) use ($published, $ids, $files, $shelves): array {
                [$html, $headings] = TaskMarkdown::renderWithHeadings(
                    $note->body,
                    // ⚠️ A RESOLVER THAT ANSWERS NOTHING — see this file's
                    // header, and {@see UnwrittenWikiLinks}. Not `null`, which
                    // now means "these brackets are prose": a reader of a
                    // published note should still see that a link was meant.
                    new UnwrittenWikiLinks(),
                    'n' . (int) $note->id . '-'
                );

                $shelf = $shelves[(int) $note->folder_id] ?? null;

                return [
                    'id' => (int) $note->id,
                    // The subfolder it sits in — null for the published folder itself.
                    'shelf' => $shelf !== null && $shelf['depth'] > 0 ? $shelf : null,
                    'title' => (string) $note->title,
                    'html' => $this->forStrangers($html, $published, $ids, $files),
                    'headings' => self::contents($headings),
                    // ⚠️ OFF BY DEFAULT, and this is where that column is
                    // spent: a colleague's name on the open web is a fact
                    // about somebody who was not asked.
                    'editedBy' => $published->show_authors && $note->editor !== null
                        ? ($note->editor->full_name ?: $note->editor->username)
                        : null,
                    // ⚠️ `Formatter::whenFor()`, NOT `inReaderZone()` — plan
                    // D11. A visitor here is anonymous by construction (this
                    // file's own header), so the clock label resolves
                    // against the page's own locale, never a signed-in
                    // viewer's — this route can still be opened by the
                    // publisher themselves, signed in.
                    'when' => $published->show_authors
                        ? Formatter::whenFor($note->updated_at, (string) app()->getLocale())
                        : null,
                ];
            })->all(),
        ];
    }

    /**
     * Every link the publisher wrote and every picture they left in, made
     * honest for a stranger.
     *
     * ⚠️ AN APPLICATION LINK ON THIS PAGE IS A DEAD END AT BEST. A visitor has
     * no session, so `/notes/12/open` bounces them to a sign-in form for a
     * workspace they are not in — the product asking a stranger to prove they
     * are somebody, because the publisher happened to link a colleague's page.
     *
     * So an internal link becomes one of two things: a JUMP, when the note it
     * names is on this very page and the publisher turned `follow_links` on;
     * or plain text, marked as prose that once pointed somewhere. It never
     * becomes a link out of the publication, and `follow_links` cannot make it
     * one — the column widens what is reachable WITHIN what was published, and
     * nothing widens what was published.
     *
     * ⚠️ AN ABSOLUTE LINK IS LEFT ALONE. `TaskMarkdown` has already refused
     * every scheme but http, https, mailto and tel, and a publisher linking
     * their own site is doing what a published page is for. A PICTURE is the
     * opposite case and the reason this method stopped being about links: a
     * link is followed only if the reader chooses to, an `<img>` is fetched by
     * every reader before they have decided anything. See {@see ownOrigin()}.
     *
     * ⚠️ IT IS PARSED, NOT PATTERN-MATCHED, AND THAT IS THE FIX RATHER THAN
     * TIDYING. This was `#<a href="(/[^"]*)"([^>]*)>(.*?)</a>#s` — which reads
     * `href` FIRST, and `WikiLinkRenderer` writes `class` first. A resolved
     * wiki link therefore slipped through every one of the rules above
     * untouched, and an internal `/notes/12/open` path went out to a stranger:
     * the one thing this method exists to prevent, missed because the ORDER of
     * two attributes is not something the rule was ever about. Nothing was
     * leaking only because the page hands the renderer a resolver that
     * resolves nothing — a latent hole waiting for the first caller who passes
     * a real one. `NoteImport` parses for the same reason.
     *
     * @param string $html
     * @param PublishedNote $published
     * ⚠️ AND A NOTE'S OWN FILE THIS PAGE SERVES (`$files`) IS POINTED AT
     * `/n/{token}/files/{id}` — a picture and a link alike — rather than at the
     * signed-in `/attachments/…` route a stranger cannot open.
     *
     * @param array<int, int> $ids Notes drawn on this page.
     * @param array<int, int> $files Attachment ids {@see file()} serves.
     * @return string
     */
    private function forStrangers(string $html, PublishedNote $published, array $ids, array $files = []): string
    {
        $document = self::parse($html);

        if ($document === null) {
            // Nothing to neutralise, or nothing that would parse. The prose
            // goes out as WORDS rather than as markup nothing has read: a
            // page that loses its formatting is a disappointment, and one
            // whose pictures were never checked is a disclosure.
            return $html === '' ? '' : strip_tags($html);
        }

        // ⚠️ SNAPSHOTTED, because both lists are LIVE. Replacing an element
        // while walking `getElementsByTagName()` renumbers what is left and
        // the walk skips its neighbour — silently, so the anchor that got
        // away is the one nobody sees on the page.
        foreach (iterator_to_array($document->getElementsByTagName('a')) as $anchor) {
            if (!self::servePublicly($anchor, 'href', $published, $files)) {
                self::neutralise($document, $anchor, $published, $ids);
            }
        }

        foreach (iterator_to_array($document->getElementsByTagName('img')) as $image) {
            if (!self::servePublicly($image, 'src', $published, $files)) {
                self::unhotlink($document, $image);
            }
        }

        return self::serialise($document);
    }

    /**
     * Point an `/attachments/N/…` reference at this page's own file route,
     * when N is one it serves. Answers whether it did.
     *
     * @param DOMElement $element
     * @param string $attribute `href` or `src`.
     * @param PublishedNote $published
     * @param array<int, int> $files
     * @return bool
     */
    private static function servePublicly(DOMElement $element, string $attribute, PublishedNote $published, array $files): bool
    {
        // Rooted or on one of OUR hosts ({@see ownOrigin()}); a query string is ignored.
        $value = trim($element->getAttribute($attribute));
        $path = (string) (parse_url($value, PHP_URL_PATH) ?? '');

        if (!self::ownOrigin($value)
            || preg_match('~^/attachments/(\d+)(?:/(?:preview|download))?/?$~', $path, $named) !== 1
            || !in_array((int) $named[1], $files, true)) {
            return false;
        }

        $element->setAttribute($attribute, '/n/' . $published->token . '/files/' . (int) $named[1]);

        return true;
    }

    /**
     * One anchor, turned into a jump or into words.
     *
     * @param DOMDocument $document
     * @param DOMElement $anchor
     * @param PublishedNote $published
     * @param array<int, int> $ids
     * @return void
     */
    private static function neutralise(
        DOMDocument $document,
        DOMElement $anchor,
        PublishedNote $published,
        array $ids
    ): void {
        $href = $anchor->getAttribute('href');

        // Not one of ours. An `https://` link out, a `mailto:`, an empty
        // href — none of them are the application asking a stranger to sign
        // in, which is what the rest of this is about.
        if (!str_starts_with($href, '/')) {
            return;
        }

        if ($published->follow_links && preg_match('#^/notes/(\d+)/open$#', $href, $named)) {
            $id = (int) $named[1];

            if (in_array($id, $ids, true)) {
                // ⚠️ EVERY OTHER ATTRIBUTE GOES, which is what the string this
                // replaced built too. `class="tasks-wiki"` and
                // `data-wiki-title` are the signed-in screen's furniture — the
                // editor reads that attribute to write the brackets back — and
                // neither means anything on a page with no editor in it.
                foreach (iterator_to_array($anchor->attributes) as $attribute) {
                    $anchor->removeAttribute((string) $attribute->nodeName);
                }

                $anchor->setAttribute('href', '#note-' . $id);

                return;
            }
        }

        // Kept as words, and said to be what it is. The class is what the
        // stylesheet dims: a link nobody can follow drawn as a link is a page
        // that looks broken.
        $span = $document->createElement('span');
        $span->setAttribute('class', 'pn-was-link');

        // The CHILDREN move across, not the text: a link whose words are
        // `**bold**` keeps its `<strong>`.
        while ($anchor->firstChild !== null) {
            $span->appendChild($anchor->firstChild);
        }

        $anchor->parentNode?->replaceChild($span, $anchor);
    }

    /**
     * One picture, kept if we serve it and read aloud if somebody else does.
     *
     * ⚠️ A REMOTE IMAGE IS A THIRD PARTY BEING TOLD WHO IS READING THIS.
     * `![shot](https://somewhere.else/px.gif)` renders to an `<img>` that
     * every anonymous reader's browser fetches on sight, handing that server
     * their IP, their User-Agent and the minute they opened the link — one
     * request per reader, from a page whose whole premise is that the
     * publisher chose the audience. `allow_unsafe_links: false` does not touch
     * it: that option drops `javascript:`, `data:` and `vbscript:` HREFS, and
     * `data:` survives on an `img` anyway — measured, not assumed.
     *
     * ⚠️ AND THE PRODUCT ALREADY MAKES THIS ARGUMENT ONCE, in
     * `resources/js/web/rich/editor.ts`'s `markdownFromHtml()`, which turns a
     * pasted image into its alt text on the way IN and names this page as the
     * reason. Two routes get past it — `NoteImport::fromMarkdown()` takes a
     * `.md` file's image verbatim, and a pasted Markdown image round-trips
     * `/markdown/preview` — so the same rule is stated again at the point of
     * publication, where it is the last one that can be applied.
     *
     * ⚠️ ITS ALT TEXT, NOT A HOLE. What somebody wrote about the picture is
     * the part a reader can still use, and it is the same replacement the
     * editor makes. An image with no alt leaves nothing behind, because there
     * was nothing to say.
     *
     * @param DOMDocument $document
     * @param DOMElement $image
     * @return void
     */
    private static function unhotlink(DOMDocument $document, DOMElement $image): void
    {
        if (self::ownOrigin(trim($image->getAttribute('src')))) {
            return;
        }

        $image->parentNode?->replaceChild(
            $document->createTextNode(trim($image->getAttribute('alt'))),
            $image
        );
    }

    /**
     * Whether a `src` names something THIS product serves.
     *
     * ⚠️ AN UPLOADED IMAGE SURVIVES, and that is the case worth keeping: the
     * editor's own image button inserts `/attachments/{id}/preview`, a rooted
     * path on this origin, so a picture somebody put in a note with the tools
     * the product gave them is not a hotlink and never was.
     *
     * ⚠️ THE HOSTS COME FROM CONFIGURATION AND NEVER FROM THE REQUEST. Reading
     * `Host` here would let whoever sends the header decide what counts as our
     * own origin, which is the whole test answering to the person it is meant
     * to constrain.
     *
     * ⚠️ A HOST OF ANY KIND IS SOMEBODY ELSE'S UNLESS IT IS ONE OF OURS —
     * including `//evil.example.test/px.png`, which carries no scheme and is
     * fetched from that host over ours. `parse_url()` finds the host in both
     * shapes; a `src` with no host at all is ours only if it is ROOTED, since
     * a bare `pixel.png` names nothing this product serves and `data:` names
     * no origin.
     *
     * @param string $src
     * @return bool
     */
    private static function ownOrigin(string $src): bool
    {
        if ($src === '') {
            return false;
        }

        $host = mb_strtolower((string) (parse_url($src, PHP_URL_HOST) ?? ''));

        if ($host === '') {
            return str_starts_with($src, '/');
        }

        $ours = array_filter([
            mb_strtolower((string) config('piju.hosts.app', '')),
            mb_strtolower((string) config('piju.hosts.auth', '')),
            mb_strtolower((string) (parse_url((string) config('app.url', ''), PHP_URL_HOST) ?? '')),
        ]);

        return in_array($host, $ours, true);
    }

    /**
     * The rendered body as a document, or null when there is nothing to read.
     *
     * ⚠️ `LIBXML_HTML_NOIMPLIED | LIBXML_HTML_NODEFDTD`, so this stays the
     * FRAGMENT it is. Without them libxml wraps the prose in `<html><body>`
     * and a doctype, and the page would print a second document inside itself.
     *
     * ⚠️ AND THE ENCODING IS DECLARED, because libxml assumes ISO-8859-1 for
     * bytes nothing labelled — an unlabelled `—` comes back as `â€"`. The
     * processing instruction is how it is told; {@see serialise()} drops it
     * again.
     *
     * ⚠️ `LIBXML_NONET`, the rule `NoteImport::parse()` states: nothing this
     * parser meets may cause a fetch.
     *
     * @param string $html
     * @return DOMDocument|null
     */
    private static function parse(string $html): ?DOMDocument
    {
        if (trim($html) === '') {
            return null;
        }

        $previous = libxml_use_internal_errors(true);
        $document = new DOMDocument();

        $ok = $document->loadHTML(
            '<?xml encoding="UTF-8">' . $html,
            LIBXML_HTML_NOIMPLIED | LIBXML_HTML_NODEFDTD | LIBXML_NONET | LIBXML_NOERROR | LIBXML_NOWARNING
        );

        libxml_clear_errors();
        libxml_use_internal_errors($previous);

        return $ok ? $document : null;
    }

    /**
     * The document back as a fragment, without the declaration that told
     * libxml how to read it.
     *
     * @param DOMDocument $document
     * @return string
     */
    private static function serialise(DOMDocument $document): string
    {
        $html = '';

        foreach ($document->childNodes as $child) {
            if ($child->nodeType === XML_PI_NODE) {
                continue;
            }

            $html .= (string) $document->saveHTML($child);
        }

        return $html;
    }

    /**
     * The contents list of one note, indented from ITS OWN top heading.
     *
     * ⚠️ RELATIVE, NEVER THE ABSOLUTE LEVEL, and `NotePane.renderContents()`
     * is where the rule is written: it indents from
     * `Math.min(...rows.map(r => r.level))`, three steps deep and no further.
     * This page took the level itself, so a note written entirely in `##` and
     * `###` — which is most of them, because `#` is the title — drew flush in
     * the signed-in pane and one step to the right for a stranger. The same
     * prose had two shapes depending on who was reading it.
     *
     * ⚠️ TWO HEADINGS OR NOTHING, the rule `NotesScreen` applies to the pane's
     * own prop: a contents list over one heading says nothing the heading did
     * not.
     *
     * @param array<int, array{level: int, id: string, text: string}> $headings
     * @return array<int, array{depth: int, id: string, text: string}>
     */
    private static function contents(array $headings): array
    {
        if (count($headings) < 2) {
            return [];
        }

        $top = min(array_column($headings, 'level'));

        return array_map(static fn (array $heading): array => [
            'depth' => min((int) $heading['level'] - $top, 3),
            'id' => (string) $heading['id'],
            'text' => (string) $heading['text'],
        ], $headings);
    }

    /**
     * The masthead link that takes a stranger (or a signed-in member) into the
     * real notes screen.
     *
     * ⚠️ NONE FOR SOMEBODY SIGNED IN WHO CANNOT OPEN THE BOARD — a note page
     * never prints the board's name, and its path would.
     *
     * @param PublishedNote $published
     * @return array{href: string, label: string}|null
     */
    private function editLink(PublishedNote $published): ?array
    {
        if (Auth::check()) {
            $path = PublishEditIntent::forVisitor($published);

            return $path === null ? null : [
                'href' => $path,
                'label' => $published->isFolder()
                    ? __('app.publish_open_notes')
                    : __('app.publish_open_note'),
            ];
        }

        return [
            'href' => route('public.note.edit', ['token' => $published->token]),
            'label' => __('app.publish_login_to_edit'),
        ];
    }

    /**
     * The line under the rule at the foot of the page.
     *
     * The shared layout's default says "board", which this page is not.
     *
     * @return string
     */
    private function footer(): string
    {
        return (string) __('app.share_footer', ['app' => config('app.name')]);
    }

    /**
     * What the page calls itself: the publisher's own name for it, or the
     * subject's.
     *
     * @param PublishedNote $published
     * @return string
     */
    private function title(PublishedNote $published): string
    {
        $given = trim((string) ($published->title ?? ''));

        if ($given !== '') {
            return $given;
        }

        if ($published->isFolder()) {
            return (string) ($published->folder?->name ?? '');
        }

        return (string) ($published->note?->title ?? '');
    }

    /**
     * The publication one address names, or the one refusal this file has.
     *
     * @param string $token
     * @return PublishedNote
     */
    private function resolveOr404(string $token): PublishedNote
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
     * @param PublishedNote $published
     * @return bool
     */
    private function isLockedFor(Request $request, PublishedNote $published): bool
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
     * One rendered page, wearing the headers every answer on this prefix wears.
     *
     * The address is a bearer credential: never indexed, never stored by a
     * shared proxy, and no referrer on the way out.
     *
     * @param string $view
     * @param array<string, mixed> $data
     * @return Response
     */
    private function page(string $view, array $data): Response
    {
        return response()->view($view, $data)->withHeaders([
            'X-Robots-Tag' => 'noindex, nofollow, noarchive',
            'Cache-Control' => 'no-store, private',
            'Referrer-Policy' => 'no-referrer',
        ]);
    }
}
