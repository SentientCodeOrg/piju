<?php

namespace SentientOS\Tests\Tasks;

use App\Http\Controllers\PublicNoteController;
use App\Models\Note;
use App\Models\PublishedNote;
use App\Models\User;
use App\Contracts\WikiLinkResolver;
use App\Services\Markdown\UnwrittenWikiLinks;
use App\Services\NotePublication;
use App\Services\Api\DeviceTokens;
use App\Services\TaskAccessDenied;
use App\Services\TaskAccessService;
use App\Services\TaskEventRecorder;
use App\Services\TaskMarkdown;
use App\Services\TaskNoteService;
use App\Services\TaskNotifier;
use App\Services\TaskService;
use App\Services\TaskSpaceService;
use Illuminate\Support\Facades\DB;
use ReflectionClass;
use Tests\Concerns\BuildsTaskSchema;
use Tests\TestCase;

/**
 * A published note, or a folder of them, fetched by somebody with no account.
 *
 * ⚠️ `PublishedBoardHttpTest`'s ARGUMENT HOLDS HERE UNCHANGED: what a visitor
 * consumes is the STATUS, the HEADERS and the RENDERED PAGE, and no test of
 * the service underneath can see any of them. `SpaceNotesTest` covers what is
 * published and to whom; this file covers what the page then asks the reader's
 * browser to do.
 *
 * The cases here are the ones that fail silently — every one of them found by
 * review rather than by a run:
 *
 *  - a REMOTE IMAGE left in the prose is fetched by every anonymous reader, so
 *    a third party is handed their IP, their User-Agent and the minute they
 *    opened a link the publisher chose the audience for. Nothing on any screen
 *    says it happened, and the picture looks right;
 *  - the link-neutralising matched `href` FIRST while `WikiLinkRenderer` writes
 *    `class` first, so the one shape of anchor the product generates itself
 *    walked straight through the method that exists to stop it;
 *  - "Showing the first 200" printed for a folder holding exactly 200, because
 *    truncation was guessed from a count SQL had already capped;
 *  - the author of each note was lazy-loaded, one query per note, on an
 *    unauthenticated `no-store` route that a wallboard refetches;
 *  - the copy-me address was built from a fourth hand-written copy of the
 *    two-host condition, and the copy disagreed with `Hosts::application()`;
 *  - the contents list indented from the ABSOLUTE heading level, so the same
 *    note had two shapes depending on who was reading it.
 *
 * @see \App\Http\Controllers\PublicNoteController
 * @see \App\Services\NotePublication
 */
final class PublicNotePageTest extends TestCase
{
    use BuildsTaskSchema;

    private TaskAccessService $access;
    private TaskSpaceService $spaces;
    private TaskNoteService $notes;
    private NotePublication $publications;

    private User $owner;
    private User $outsider;
    private int $spaceId = 0;

    protected function setUp(): void
    {
        parent::setUp();

        $this->buildSchema();

        $this->access = app(TaskAccessService::class);
        $this->access->flush();

        $notifier = new TaskNotifier($this->access);
        $this->spaces = new TaskSpaceService($this->access, $notifier);
        $tasks = new TaskService($this->access, new TaskEventRecorder(), $notifier);
        $this->notes = new TaskNoteService($this->access, $notifier, new TaskEventRecorder(), $tasks);
        $this->publications = app(NotePublication::class);

        $this->owner = $this->admin('owner');
        $this->outsider = $this->admin('outsider');
        $this->access->flush();

        // Private, so the board is one an outsider genuinely cannot see.
        $this->spaceId = (int) $this->spaces
            ->create(['name' => 'Ops', 'visibility' => 'private'], (int) $this->owner->id)->id;
        $this->access->flush();
    }

    // ------------------------------------------------- 1. a remote image

    public function test_desktop_share_read_exposes_an_address_only_to_the_publisher(): void
    {
        $note = $this->notes->create($this->spaceId, ['title' => 'Release notes', 'body' => ''], (int) $this->owner->id);
        $path = '/api/v1/notes/' . $note->id . '/share';
        $this->getJson($path)->assertUnauthorized();

        $owner = ['Authorization' => 'Bearer ' . $this->owner->createToken('desktop', [DeviceTokens::READ, DeviceTokens::WRITE])->plainTextToken];
        $this->getJson($path, $owner)->assertOk()->assertJsonPath('canShare', true)->assertJsonPath('share', null);
        $this->postJson($path, ['title' => 'Release notes', 'show_authors' => false, 'follow_links' => false],
            $owner + ['Idempotency-Key' => 'note-share-desktop-1'])->assertOk();
        $this->getJson($path, $owner)->assertOk()->assertJsonStructure(['share' => ['url', 'title', 'locked'], 'shareLabels' => ['revoke']]);

        $this->app['auth']->forgetGuards();
        $this->access->flush();
        $outsider = ['Authorization' => 'Bearer ' . $this->outsider->createToken('desktop', [DeviceTokens::READ])->plainTextToken];
        $this->getJson($path, $outsider)->assertNotFound();
    }

    /**
     * ⚠️ THE ASSERTION IS ABOUT WHAT THE READER'S BROWSER IS ASKED TO FETCH,
     * which is the only place this defect is visible. The page looked correct
     * — the picture drew — and every request for it told
     * `evil.example.test` who was reading a page whose publisher had chosen
     * the audience by handing out an address.
     *
     * Two routes put one in the store: `NoteImport::fromMarkdown()` takes a
     * `.md` file's image verbatim, and a pasted Markdown image round-trips
     * `/markdown/preview`. `web/rich/editor.ts` makes exactly this argument for a
     * pasted fragment; the store is what it could not reach.
     */
    public function test_a_remote_image_is_never_fetched_by_a_reader(): void
    {
        $page = $this->publishNote(
            'Floor plan',
            "![shot](https://evil.example.test/pixel.png)\n\n"
            . "![scheme-relative](//evil.example.test/two.png)\n\n"
            . '![inline](data:image/png;base64,AAAA)'
        );

        $html = $this->readAnonymously($page);

        // Not the host, not the path, not in any attribute: nothing on this
        // page may cause a request to it.
        $this->assertStringNotContainsString('evil.example.test', $html);
        $this->assertStringNotContainsString('data:image/png', $html);

        // ⚠️ AND ITS ALT TEXT SURVIVES. What somebody wrote about the picture
        // is the part a reader can still use, and dropping it would turn a
        // privacy fix into a hole in the prose.
        $this->assertStringContainsString('shot', $html);
        $this->assertStringContainsString('scheme-relative', $html);
    }

    /**
     * ⚠️ AN UPLOADED PICTURE IS NOT A HOTLINK AND MUST SURVIVE. The editor's
     * own image button inserts `/attachments/{id}/preview` — a rooted path on
     * this origin — so a fix that dropped every `<img>` would be deleting the
     * only kind of image the product lets anybody make.
     */
    public function test_an_image_this_product_serves_survives(): void
    {
        $page = $this->publishNote('Floor plan', '![the floor](/attachments/5/preview)');

        $html = $this->readAnonymously($page);

        $this->assertStringContainsString('<img src="/attachments/5/preview"', $html);
    }

    // ------------------------------------------------ 2. the link rewrite

    /**
     * ⚠️ THE ONE ANCHOR SHAPE THE PRODUCT GENERATES ITSELF WAS THE ONE THAT GOT
     * THROUGH. `publicLinks()` matched `#<a href="(/[^"]*)"…#` — `href` first
     * — and `WikiLinkRenderer` emits `class`, then `href`, then
     * `data-wiki-title`. So a resolved `[[Title]]` kept its `/notes/12/open`
     * on a page read by a stranger: the exact leak the method exists to
     * prevent, missed because the ORDER of two attributes is not something the
     * rule was ever about.
     *
     * ⚠️ AND THE MARKUP IS RENDERED, NOT TYPED OUT HERE. A copy of
     * `WikiLinkRenderer`'s output pasted into a test goes stale the day that
     * renderer adds an attribute — which is the same failure again, one layer
     * up. The resolver below is what the page does NOT pass today
     * ({@see UnwrittenWikiLinks} answers null to everything), which is why the
     * hole was latent: this pins the rule for the first caller who passes a
     * real one.
     */
    public function test_an_application_link_is_neutralised_whatever_order_its_attributes_come_in(): void
    {
        $resolver = new class implements WikiLinkResolver {
            public function pathFor(string $title): ?string
            {
                return $title === 'Rota' ? '/notes/12/open' : '/notes/77/open';
            }
        };

        [$html] = TaskMarkdown::renderWithHeadings('see [[Rota]] and [[Gone]]', $resolver, 'n1-');

        // The shape the old pattern could not see: `class`, then `href`.
        $this->assertStringContainsString('<a class="tasks-wiki" href="/notes/12/open"', $html);

        // ⚠️ AND THE DEFECT ITSELF, RECORDED. This literal is the pattern that
        // shipped in `publicLinks()`; against the markup above it matches
        // NOTHING, so the anchor went out to a stranger with its
        // `/notes/12/open` intact. It is asserted rather than described
        // because "a regex over our own output is honest here" was a
        // defensible sentence right up until the output changed shape, and the
        // next reader is owed the measurement rather than the argument.
        $this->assertSame(
            0,
            preg_match_all('#<a href="(/[^"]*)"([^>]*)>(.*?)</a>#s', $html),
            'the shipped pattern matched after all: this test no longer records the defect it was written for'
        );

        $open = $this->neutralised($html, new PublishedNote(['follow_links' => true]), [12]);

        // On this page, so it becomes a jump — and every attribute the
        // signed-in screen needs goes with the link that carried it.
        $this->assertStringContainsString('<a href="#note-12">Rota</a>', $open);
        $this->assertStringNotContainsString('/notes/12/open', $open);
        $this->assertStringNotContainsString('data-wiki-title', $open);

        // Not on this page, so it becomes words.
        $this->assertStringNotContainsString('/notes/77/open', $open);
        $this->assertStringContainsString('<span class="pn-was-link">Gone</span>', $open);

        // And with `follow_links` off, neither is a link at all.
        $shut = $this->neutralised($html, new PublishedNote(['follow_links' => false]), [12]);

        $this->assertStringNotContainsString('/notes/', $shut);
        $this->assertStringContainsString('<span class="pn-was-link">Rota</span>', $shut);
    }

    /**
     * The same rule end to end, on the page a stranger actually gets: an
     * ordinary Markdown link to an application path is never one.
     */
    public function test_the_rendered_page_carries_no_application_path(): void
    {
        $page = $this->publishNote('Rota', 'the [old rota](/notes/4321/open) and [a site](https://example.test/x)');

        $html = $this->readAnonymously($page);

        $this->assertStringNotContainsString('/notes/4321/open', $html);
        $this->assertStringContainsString('<span class="pn-was-link">old rota</span>', $html);
        // An absolute link is the publisher doing what a published page is for.
        $this->assertStringContainsString('https://example.test/x', $html);
    }

    /**
     * ⚠️ THE PROSE ITSELF MUST SURVIVE THE PARSE. Neutralising links by
     * PARSING the fragment rather than pattern-matching it is only correct if
     * what comes back is the same document: an em dash decoded as `â€"`, a
     * code block whose spacing collapsed or a `<html>` wrapper printed inside
     * the page would each be a worse defect than the one being fixed.
     */
    public function test_parsing_the_body_returns_the_same_prose(): void
    {
        $page = $this->publishNote(
            'Cash up',
            "An em dash — and ✅, plus `<code>` and &amp; ampersands.\n\n"
            . "```\nkeep   the   spacing\n```\n\n"
            . '| a | b |' . "\n" . '|---|---|' . "\n" . '| 1 | 2 |'
        );

        $html = $this->readAnonymously($page);

        $this->assertStringContainsString('An em dash — and ✅', $html);
        $this->assertStringContainsString('<code>&lt;code&gt;</code>', $html);
        $this->assertStringContainsString('keep   the   spacing', $html);
        $this->assertStringContainsString('<table>', $html);
        // The fragment stayed a fragment: no second document inside this one.
        $this->assertStringNotContainsString('<!DOCTYPE html PUBLIC', $html);
    }

    // ------------------------------------------------- 3. the truncation

    /**
     * ⚠️ EXACTLY AT THE CAP IS NOT TRUNCATED, and the old test for it could
     * not exist: the view asked `count($notes) >= MAX_NOTES` of a list SQL had
     * capped at MAX_NOTES, so the condition was `==` and the sentence appeared
     * for every full folder. `PublishedBoard` had already fixed this exact bug
     * by fetching one row more than it draws.
     */
    public function test_a_folder_of_exactly_the_cap_does_not_claim_to_be_cut(): void
    {
        $page = $this->publishFolderOf(NotePublication::MAX_NOTES);

        $html = $this->readAnonymously($page);

        $this->assertStringNotContainsString('Showing the first', $html);
        $this->assertStringContainsString(NotePublication::MAX_NOTES . ' notes', $html);
    }

    /** And one note more is, on the same terms. */
    public function test_a_folder_over_the_cap_says_it_was_cut(): void
    {
        $page = $this->publishFolderOf(NotePublication::MAX_NOTES + 1);

        $html = $this->readAnonymously($page);

        $this->assertStringContainsString('Showing the first ' . NotePublication::MAX_NOTES, $html);
        // ⚠️ AND THE LOOKAHEAD ROW IS NOT DRAWN. It exists to be counted; a
        // page that rendered it would draw MAX_NOTES + 1 notes and call it
        // MAX_NOTES.
        $this->assertStringContainsString(NotePublication::MAX_NOTES . ' notes', $html);
        $this->assertStringNotContainsString('Note ' . (NotePublication::MAX_NOTES + 1) . '<', $html);
    }

    // ---------------------------------------------------- 4. the author

    /**
     * ⚠️ ONE QUERY FOR EVERY AUTHOR, NOT ONE PER NOTE. `editedBy` reads
     * `$note->editor` — a `belongsTo` — so a folder of 200 notes was 200 extra
     * `users` lookups per anonymous fetch of a `no-store` page. The assertion
     * is that the cost does not GROW with the folder, which is the only shape
     * of it that cannot be satisfied by accident.
     */
    public function test_the_author_is_not_looked_up_once_per_note(): void
    {
        $small = $this->publishFolderOf(2, ['show_authors' => true]);
        $large = $this->publishFolderOf(8, ['show_authors' => true]);

        $this->assertSame(
            $this->userQueriesWhileReading($small),
            $this->userQueriesWhileReading($large),
            'reading a bigger folder asked about `users` more times: the author is being lazy-loaded per note'
        );
    }

    /**
     * ⚠️ AND THE TOGGLE STILL SHORT-CIRCUITS, which is why the eager load is
     * conditional rather than unconditional. `show_authors` is OFF by default
     * — a colleague's name on the open web is a fact about somebody who was
     * not asked — so loading the relation for every page would be paying for
     * a name almost no page prints.
     */
    public function test_a_page_that_prints_no_author_asks_about_nobody(): void
    {
        $quiet = $this->publishFolderOf(8, ['show_authors' => false]);
        $named = $this->publishFolderOf(8, ['show_authors' => true]);

        $this->assertLessThan(
            $this->userQueriesWhileReading($named),
            $this->userQueriesWhileReading($quiet),
            'the author was fetched for a page that never prints one'
        );
    }

    // -------------------------------------------- 5. the refusal's space

    /**
     * ⚠️ THE SLOT IS A SPACE ID. {@see TaskAccessDenied}'s own header says a
     * caller must decide deliberately what to reveal from it, and 31 call
     * sites pass the owning board's id; these two passed the NOTE's and the
     * FOLDER's. Nothing prints it today, which is exactly why it survived —
     * the first reader of it would have been a log line naming a board that
     * does not exist.
     */
    public function test_a_refusal_about_a_note_names_no_board_rather_than_the_note(): void
    {
        $note = $this->notes->create(
            $this->spaceId,
            ['title' => 'Door codes', 'body' => 'Not for everyone.'],
            (int) $this->owner->id
        );

        try {
            $this->publications->forNote((int) $note->id, (int) $this->outsider->id);
            $this->fail('an outsider was allowed to ask about a note on a board they cannot see');
        } catch (TaskAccessDenied $e) {
            $this->assertNotSame((int) $note->id, $e->spaceId);
            // Zero names no board, which is all this knows: finding out would
            // mean re-reading the row outside the scope that just refused it.
            $this->assertSame(0, $e->spaceId);
            $this->assertFalse($e->hadAnyRole);
        }
    }

    /** And where the board IS knowable, the refusal names it. */
    public function test_a_refusal_about_a_folder_names_the_board_it_is_on(): void
    {
        // ⚠️ THE SECOND FOLDER, so its id cannot COINCIDE with the board's.
        // Both sequences start at one, and a test whose two numbers happen to
        // agree proves nothing about which of them was passed.
        $this->notes->createFolder($this->spaceId, 'Decoy', (int) $this->owner->id);
        $folder = $this->notes->createFolder($this->spaceId, 'Handover', (int) $this->owner->id);

        $this->assertNotSame($this->spaceId, (int) $folder->id);

        try {
            $this->publications->forFolder((int) $folder->id, (int) $this->outsider->id);
            $this->fail('an outsider was allowed to ask about a folder on a board they cannot see');
        } catch (TaskAccessDenied $e) {
            $this->assertNotSame((int) $folder->id, $e->spaceId);
            $this->assertSame($this->spaceId, $e->spaceId);
        }
    }

    // ------------------------------------------------------ 6. the address

    /**
     * ⚠️ HALF A SPLIT IS STILL THE APPLICATION HOST, and `Hosts::application()`
     * is the one place that decides so: it names APP_HOST whenever APP_HOST is
     * set, while the copy in this controller required AUTH_HOST as well.
     * "Requiring both would silently change where a deployment with one of them
     * sends people" — that deployment was handing every publisher an address
     * built from the request's own origin instead of the name the product is
     * served under, and a working link that teaches the wrong hostname is
     * worse than a broken one because nothing reports it.
     */
    public function test_the_address_a_publisher_copies_names_the_application_host(): void
    {
        config(['piju.hosts.app' => 'app.piju.test', 'piju.hosts.auth' => '']);

        $note = $this->notes->create(
            $this->spaceId,
            ['title' => 'Rota', 'body' => 'Doors at seven.'],
            (int) $this->owner->id
        );

        $url = $this->actingAs($this->owner)
            ->postJson('/notes/' . $note->id . '/share', [])
            ->assertOk()
            ->json('share.url');

        $token = (string) PublishedNote::query()->value('token');

        $this->assertSame('https://app.piju.test/n/' . $token, $url);
    }

    // ------------------------------------------------- 7. the contents list

    /**
     * ⚠️ INDENTED FROM THE NOTE'S OWN TOP HEADING, which is the rule
     * `NotePane.renderContents()` states — `Math.min(...rows.map(r =>
     * r.level))`. Nearly every note is written in `##` and `###`, because `#`
     * is the title, so nearly every note drew flush in the signed-in pane and
     * one step to the right on the published page. The same prose had two
     * shapes depending on who was reading it.
     */
    public function test_the_contents_list_indents_from_the_notes_own_top_heading(): void
    {
        $page = $this->publishNote('Cash up', "## Doors\n\nSeven.\n\n### Bar\n\nEleven.\n\n## Keys\n\nUnder the mat.");

        $html = $this->readAnonymously($page);

        // `##` is this note's top level, so it is flush: `pn-toc-1` carries no
        // margin of its own.
        $this->assertStringContainsString('<li class="pn-toc-1">', $html);
        $this->assertStringContainsString('<li class="pn-toc-2">', $html);
        $this->assertStringNotContainsString('pn-toc-3', $html);
    }

    /** A note that does start at `#` is unchanged by the same rule. */
    public function test_a_note_written_from_the_top_level_is_unmoved(): void
    {
        $page = $this->publishNote('Cash up', "# Doors\n\nSeven.\n\n## Bar\n\nEleven.");

        $html = $this->readAnonymously($page);

        $this->assertStringContainsString('<li class="pn-toc-1">', $html);
        $this->assertStringContainsString('<li class="pn-toc-2">', $html);
        $this->assertStringNotContainsString('pn-toc-3', $html);
    }

    /** ⚠️ AND NO DEEPER THAN THREE STEPS, the pane's own `Math.min(…, 3)`. */
    public function test_the_indent_stops_at_the_panes_own_limit(): void
    {
        $page = $this->publishNote('Deep', "## A\n\n###### F\n\n## B");

        $html = $this->readAnonymously($page);

        $this->assertStringContainsString('<li class="pn-toc-4">', $html);
        $this->assertStringNotContainsString('pn-toc-5', $html);
    }

    // ------------------------------------------------------------- fixtures

    /**
     * Publish one note and hand back its public address.
     *
     * @param string $title
     * @param string $body
     * @return string
     */
    private function publishNote(string $title, string $body): string
    {
        $note = $this->notes->create(
            $this->spaceId,
            ['title' => $title, 'body' => $body],
            (int) $this->owner->id
        );

        return $this->publications
            ->publish('note', (int) $note->id, (int) $this->owner->id, [])
            ->publicPath();
    }

    /**
     * Publish a folder holding exactly this many notes.
     *
     * ⚠️ THE ROWS GO IN WITH ONE INSERT, not through `TaskNoteService`. Two
     * hundred creates apiece — each with its access checks, its link index and
     * its rank — is a minute of fixture for a test about a `LIMIT`, and every
     * column this page reads is written here by name. `tenant_id` is not: the
     * RLS policy defaults it to the active tenant, and passing it would be a
     * second way to get it wrong ({@see \App\Support\Tenancy\Rls::protect()}).
     *
     * @param int $count
     * @param array<string, mixed> $options
     * @return string
     */
    private function publishFolderOf(int $count, array $options = []): string
    {
        $folder = $this->notes->createFolder(
            $this->spaceId,
            'Handover ' . uniqid(),
            (int) $this->owner->id
        );

        $rows = [];

        for ($at = 1; $at <= $count; $at++) {
            $rows[] = [
                'space_id' => $this->spaceId,
                'folder_id' => (int) $folder->id,
                'title' => 'Note ' . $at,
                'body' => 'Words ' . $at . '.',
                'created_by' => (int) $this->owner->id,
                // ⚠️ A DIFFERENT EDITOR EVERY OTHER ROW, so an N+1 on the
                // author cannot be hidden by Eloquent answering one id twice.
                'updated_by' => $at % 2 === 0 ? (int) $this->outsider->id : (int) $this->owner->id,
                'created_at' => now(),
                'updated_at' => now(),
            ];
        }

        // Chunked: Postgres refuses a statement over 65,535 bound parameters,
        // and eight columns times two hundred rows is close enough to it that
        // a later column would be the thing that broke this fixture.
        foreach (array_chunk($rows, 100) as $chunk) {
            Note::query()->insert($chunk);
        }

        return $this->publications
            ->publish('folder', (int) $folder->id, (int) $this->owner->id, $options)
            ->publicPath();
    }

    /**
     * The page as somebody with no session gets it.
     *
     * @param string $path
     * @return string
     */
    private function readAnonymously(string $path): string
    {
        return (string) $this->get($path)->assertOk()->getContent();
    }

    /**
     * How many times one anonymous fetch asked the `users` table anything.
     *
     * ⚠️ COUNTED, NOT TIMED. An N+1 is invisible in wall clock on a fixture of
     * eight rows and obvious in the query log, which is the same log a
     * production trace would show.
     *
     * @param string $path
     * @return int
     */
    private function userQueriesWhileReading(string $path): int
    {
        DB::flushQueryLog();
        DB::enableQueryLog();

        try {
            $this->get($path)->assertOk();

            return count(array_filter(
                DB::getQueryLog(),
                static fn (array $query): bool => str_contains((string) $query['query'], '"users"')
            ));
        } finally {
            DB::disableQueryLog();
            DB::flushQueryLog();
        }
    }

    /**
     * `PublicNoteController::forStrangers()` on one rendered body.
     *
     * ⚠️ REACHED BY REFLECTION, AND THAT IS DELIBERATE RATHER THAN LAZY. The
     * page hands the renderer {@see UnwrittenWikiLinks}, which resolves
     * nothing, so no request can produce the anchor shape this is about — the
     * hole is LATENT and waiting for the first caller who passes a real
     * resolver. A rule that cannot be reached through the front door is still
     * a rule, and the alternative was leaving it untested until it was not
     * latent any more.
     *
     * @param string $html
     * @param PublishedNote $published
     * @param array<int, int> $ids
     * @return string
     */
    private function neutralised(string $html, PublishedNote $published, array $ids): string
    {
        $class = new ReflectionClass(PublicNoteController::class);
        $method = $class->getMethod('forStrangers');
        $method->setAccessible(true);

        return (string) $method->invokeArgs(
            $class->newInstanceWithoutConstructor(),
            [$html, $published, $ids]
        );
    }

    // ---------------------------------------------------------- log in to edit

    public function test_the_page_offers_a_way_to_sign_in_and_edit(): void
    {
        $this->get($this->publishNote('Cash-up', 'Count the till.'))
            ->assertOk()
            ->assertSee(__('app.publish_login_to_edit'))
            ->assertSee('pb-edit', false);
    }

    public function test_a_signed_in_reader_sees_open_note_instead(): void
    {
        $this->actingAs($this->owner)
            ->get($this->publishNote('Cash-up', 'Count the till.'))
            ->assertOk()
            ->assertSee(__('app.publish_open_note'))
            ->assertDontSee(__('app.publish_login_to_edit'));
    }

    public function test_asking_to_edit_a_note_remembers_it_and_sends_a_guest_to_sign_in(): void
    {
        \Illuminate\Support\Facades\Auth::logout();
        $this->flushSession();

        $token = basename($this->publishNote('Cash-up', 'Count the till.'));
        $noteId = (int) DB::table('published_notes')->where('token', $token)->value('note_id');
        $expected = \App\Support\SpacePath::for($this->spaceId, 'Ops') . '?view=notes&note=' . $noteId;

        $this->get('/n/' . $token . '/edit')
            ->assertRedirect(\App\Support\Hosts::signIn())
            ->assertSessionHas('publish.edit', '/n/' . $token . '/edit');

        $this->actingAs($this->owner)->get('/n/' . $token . '/edit')->assertRedirect($expected);
    }

    public function test_asking_to_edit_a_folder_remembers_the_notes_screen(): void
    {
        \Illuminate\Support\Facades\Auth::logout();
        $this->flushSession();

        $token = basename($this->publishFolderOf(2));
        $folderId = (int) DB::table('published_notes')->where('token', $token)->value('folder_id');
        $expected = \App\Support\SpacePath::for($this->spaceId, 'Ops') . '?view=notes&nfolder=' . $folderId;

        $this->get('/n/' . $token . '/edit')
            ->assertRedirect(\App\Support\Hosts::signIn())
            ->assertSessionHas('publish.edit', '/n/' . $token . '/edit');

        $this->actingAs($this->owner)->get('/n/' . $token . '/edit')->assertRedirect($expected);
    }

    public function test_a_guest_who_asked_to_edit_a_note_is_brought_there_after_signing_in(): void
    {
        DB::connection('pgsql_provisioning')
            ->table('users')
            ->where('id', (int) $this->owner->id)
            ->update(['password_hash' => \Illuminate\Support\Facades\Hash::make('a-long-enough-password')]);

        \Illuminate\Support\Facades\Auth::logout();
        $this->flushSession();

        $token = basename($this->publishNote('Cash-up', 'Count the till.'));
        $noteId = (int) DB::table('published_notes')->where('token', $token)->value('note_id');
        $expected = \App\Support\SpacePath::for($this->spaceId, 'Ops') . '?view=notes&note=' . $noteId;

        $this->get('/n/' . $token . '/edit')
            ->assertSessionHas('publish.edit', '/n/' . $token . '/edit');

        $this->withSession(['publish.edit' => '/n/' . $token . '/edit'])
            ->post('/login', [
                'email' => $this->owner->email,
                'password' => 'a-long-enough-password',
            ])
            ->assertRedirect('/n/' . $token . '/edit');

        $this->assertTrue(\Illuminate\Support\Facades\Auth::check());
        $this->assertNull(session('publish.edit'));

        $this->get('/n/' . $token . '/edit')->assertRedirect($expected);
    }
}
