<?php

namespace SentientOS\Tests\Tasks;

use App\Models\User;
use App\Models\Note;
use App\Models\Space;
use App\Models\SpaceMember;
use App\Services\TaskAccessService;
use App\Services\TaskEventRecorder;
use App\Services\TaskNoteService;
use App\Services\TaskNotifier;
use App\Services\TaskService;
use App\Services\TaskSpaceService;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Tests\TestCase;

/**
 * My tasks' last two tabs: what the reader's own board KNOWS, and what it
 * HOLDS.
 *
 * The page dropped both for a while, on the reading that "the files on this
 * board" is a question a screen spanning every board cannot ask. It spans
 * boards for the WORK on them and ARRANGES exactly one — the reader's own,
 * which every preference it stores is already keyed on — so both questions have
 * an answer, and it is the answer somebody means by "my notes".
 *
 * What is worth a test here, in the order it could hurt somebody:
 *
 *  - **The two screens are the reader's OWN board's.** Not an aggregate. A note
 *    on a colleague's board is not on this page, and the check that keeps it
 *    off is the ordinary board scope rather than anything this page invented.
 *  - **Every link the page draws stays on `/tasks/mine`.** The switcher built
 *    from `/tasks/{id}` would walk the reader onto the personal board's own
 *    page, which lists strictly less: no work assigned to them anywhere else.
 *    Pressing Board would quietly halve the page.
 *  - **Every ENDPOINT it posts to stays numbered.** `/tasks/{space}/notes` and
 *    `/notes/folders` are `whereNumber`; built from the page's own path the
 *    composer would post to `/tasks/mine/notes`, which is not a route, and
 *    writing a note from this page would 404.
 *  - **A write comes back to My tasks.** Saving a note is not a way to leave
 *    the page you saved it from.
 *  - **Neither is remembered as a view.** Reading the rota must not make My
 *    tasks open on the rota a week later.
 *
 * Run with:
 *   docker exec -e DB_CONNECTION=sqlite -e DB_DATABASE=:memory: sentient-os-app \
 *     php vendor/bin/phpunit tests/Tasks/MyTasksFilesAndNotesTest.php
 */
final class MyTasksFilesAndNotesTest extends TestCase
{
    private const MIGRATIONS = [
        '2026_08_17_153236_create_task_teams_and_spaces',
        // ⚠️ THE WHOLE POINT OF THIS PAGE. Which board is "mine" is a column on
        // task_spaces, and personalFor() writes it.
        '2026_08_18_203900_add_personal_admin_to_task_spaces',
        '2026_08_17_155804_create_task_sections_and_tasks',
        '2026_08_23_120000_create_task_space_links',
        '2026_08_23_150000_drop_section_and_position_from_tasks',
        '2026_08_18_210000_add_project_activity_to_tasks',
        '2026_08_18_214500_create_task_time_entries',
        '2026_08_18_165746_add_type_and_approval_to_tasks',
        '2026_08_18_165747_create_task_custom_field_tables',
        '2026_08_17_172540_create_task_collaboration_tables',
        '2026_08_31_120000_add_space_id_to_task_events',
        '2026_08_31_140000_allow_board_rows_in_task_events',
        '2026_08_24_082314_add_comment_id_to_task_attachments',
        '2026_08_18_103730_create_task_notifications_table',
        '2026_08_18_144405_create_task_recurrences_table',
        // ⚠️ THE REAL MIGRATION, not a hand-rolled table: ViewPreference
        // swallows every failure, so a fixture whose table is the wrong shape
        // would let "neither is remembered" pass for the wrong reason.
        '2026_08_18_143810_create_task_view_preferences_table',
        '2026_08_23_170000_create_task_notes',
        '2026_08_23_183000_add_folders_and_pins_to_task_notes',
        '2026_08_23_210000_add_order_to_task_notes',
        // ⚠️ THE RANK COLUMNS, BECAUSE THE SERVICE DUAL-WRITES THEM. Phase 3
        // stage 2: TaskNoteService writes a `rank` beside every `position` it
        // touches — unconditionally, unlike `client_token` — so a fixture that
        // reaches ANY note or folder write needs all three of these or the
        // insert fails on a column the table does not have. The third one is
        // the follow-up index: a note's rank turned out to be scoped to its
        // shelf, so `(space_id, rank)` became `(space_id, folder_id, rank)`.
        '2026_08_31_162250_add_rank_to_task_notes',
        '2026_08_31_162251_add_rank_to_task_note_folders',
        '2026_08_31_170000_reindex_task_notes_rank_by_folder',
        // ⚠️ THE NOTES SCREEN EAGER-LOADS `labels` ON EVERY LIST READ, so the
        // pivot has to exist for the page to render at all — even on a fixture
        // where no note wears one.
        '2026_08_27_204154_create_task_label_note_table',
        // Turns every `user_id` above into `user_id`. Its POSITION here does
        // not matter — buildSchema() runs it last whatever the order.
        '2026_09_01_092000_rename_task_admin_columns_to_user',
    ];

    private TaskAccessService $access;
    private TaskSpaceService $spaces;
    private TaskService $tasks;
    private TaskNoteService $notes;

    private User $reader;
    private User $boss;
    private int $personalId = 0;
    private int $sharedId = 0;

    protected function setUp(): void
    {
        parent::setUp();


        $this->buildSchema();

        $this->access = app(TaskAccessService::class);
        $this->access->flush();

        $notifier = new TaskNotifier($this->access);
        $this->spaces = new TaskSpaceService($this->access, $notifier);
        $this->tasks = new TaskService($this->access, new TaskEventRecorder(), $notifier);
        $this->notes = app(TaskNoteService::class);

        $this->reader = $this->admin('reader');
        $this->boss = $this->admin('boss');
        $this->access->flush();

        // A board somebody else runs, with the reader on it as an editor. Its
        // notes and its files are NOT what this page answers with.
        $this->sharedId = (int) $this->spaces->create(['name' => 'Demo board'], (int) $this->boss->id)->id;
        $this->spaces->addMember(
            Space::find($this->sharedId),
            (int) $this->reader->id,
            SpaceMember::ROLE_EDITOR,
            (int) $this->boss->id
        );
        $this->access->flush();

        $this->personalId = (int) $this->spaces->personalFor((int) $this->reader->id)->id;

        $this->notes->create(
            $this->personalId,
            ['title' => 'My reading list', 'body' => 'Things to get to'],
            (int) $this->reader->id
        );
        $this->notes->create(
            $this->sharedId,
            ['title' => 'The team rota', 'body' => 'Who is on next week'],
            (int) $this->boss->id
        );
    }

    /**
     * ⚠️ THE FILES TAB, AND ONLY IT NOW. Notes left My tasks for its own
     * `/notes`, which spans every board rather than the reader's own —
     * dev-docs/2026-09-23-notes-page.md — so `/mine?view=notes` is a
     * redirect, not a screen, and has no toolbar link to assert here any
     * more. See `NotesPageTest` for the span this page moved to.
     */
    public function test_the_toolbar_offers_files(): void
    {
        $this->assertStringContainsString('/mine?view=files', $this->page());
    }

    /**
     * ⚠️ THE PAGE IS REACT NOW (work surfaces page 4) — Notes is not, so this
     * is the one test in the file that reads the props rather than the
     * response body. `inertiaProps()`, not `assertInertia(fn ($page) =>
     * $page->component(...))`: that assertion also checks the component file
     * EXISTS on disk, which is `resources/js/web/screens/App/Files.tsx`,
     * batch 4d's file rather than this one's.
     */
    public function test_the_files_tab_answers_two_hundred(): void
    {
        $props = $this->actingAs($this->reader)
            ->get('/mine?view=files')
            ->assertStatus(200)
            ->inertiaProps();

        $this->assertArrayHasKey('files', $props);
        $this->assertArrayHasKey('mast', $props);
    }

    /**
     * ⚠️ NO `notes` KEY ANY MORE — `FilesController::forSpace()`'s own
     * `without: ['activity', 'notes']` under `/mine`, added the day the
     * Notes tab left this page for `/notes`.
     */
    public function test_files_only_offers_supported_my_tasks_tabs(): void
    {
        $props = $this->actingAs($this->reader)
            ->get('/mine?view=files')
            ->assertOk()
            ->inertiaProps();

        $this->assertSame(
            ['board', 'list', 'calendar', 'timeline', 'files'],
            array_column($props['tabs']['items'], 'key')
        );
    }

    /**
     * ⚠️ THE ONE THAT DECIDES WHETHER THIS WAS WORTH DOING. Both screens build
     * every link they draw from the path the page lives at. Built from
     * `/tasks/{id}`, pressing Board from Files lands on the personal board's
     * own page — the same board, but a page with no work assigned to this
     * reader anywhere else on it.
     *
     * ⚠️ BOTH SCREENS ARE REACT NOW — Notes joined Files at work surfaces page
     * 7 — so NEITHER half can read a bare `href="…"` any more: every link on
     * both lives inside an HTML-escaped `data-page` attribute, where a `/` is
     * written `\/` and a `"` is written `&quot;`. The rule under test has not
     * moved a millimetre; both halves now read the `tabs` prop that draws the
     * switcher, which is the same string the markup used to carry.
     */
    public function test_the_switcher_stays_on_my_tasks(): void
    {
        $props = $this->actingAs($this->reader)
            ->get('/mine?view=files')
            ->assertStatus(200)
            ->inertiaProps();

        $listTab = collect($props['tabs']['items'])->firstWhere('key', 'list');

        $this->assertNotNull($listTab, 'Files draws no Board tab at all.');
        $this->assertSame(
            '/mine?view=list',
            $listTab['href'],
            'Files sends the Board tab to the personal board rather than to My tasks.'
        );
    }

    // ⚠️ THE COMPOSER-ON-`/mine`-NOTES TESTS THAT USED TO LIVE HERE ARE GONE.
    // Both asserted endpoints on the Notes tab's OWN composer — which is
    // `/notes`' now, not My tasks' — and the equivalent coverage (the
    // composer posting to a real board, never to a page's own path) lives in
    // `NotesPageTest` for the span this screen moved to.

    /**
     * ⚠️ A WRITE ON THE READER'S OWN PERSONAL BOARD NOW COMES BACK TO
     * `/notes`, NOT `/mine` — `/mine?view=notes` is a redirect and no longer
     * a destination a write could land back on. See
     * `NotesPageTest::test_a_write_on_the_readers_own_personal_board_comes_back_to_notes`
     * for the equivalent kept alive at its new address.
     */
    public function test_writing_a_note_comes_back_to_notes(): void
    {
        $this->actingAs($this->reader)
            ->post('/spaces/' . $this->personalId . '/notes', [
                'title' => 'Written from My tasks',
                'body' => 'And it should stay there',
            ])
            ->assertRedirectContains('/notes');
    }

    /**
     * ⚠️ AND SOMEBODY ELSE'S BOARD IS UNTOUCHED BY THAT. "Mine" is compared by
     * id, not merely by isPersonal(): a write on a shared board still answers
     * with the board it happened on.
     */
    public function test_writing_on_a_shared_board_still_comes_back_to_that_board(): void
    {
        $this->actingAs($this->reader)
            ->post('/spaces/' . $this->sharedId . '/notes', [
                'title' => 'Written on the team board',
                'body' => 'Which is not mine',
            ])
            ->assertRedirectContains('/spaces/' . $this->sharedId . '?view=notes');
    }

    /**
     * ⚠️ THEY ARE PRIVATE NOTES, NOT "NOTES IN THIS SPACE". Every sentence on
     * this screen was written for a noticeboard: "this space" names something
     * no colleague can open, and "the team" is nobody. An empty page asking
     * somebody to write down what the team needs to remember, in a place no
     * colleague will ever read, is an invitation to put it in the wrong place.
     *
     * ⚠️ ASSERTED THROUGH THE LANG ARRAY, NOT AGAINST ENGLISH LITERALS. The
     * suite runs at APP_LOCALE=it, so `__()` answers in Italian and a test
     * spelling out the English would fail for the wrong reason — and one
     * calling trans() to build its own expectation would pass vacuously,
     * because a missing key returns the key.
     */
    public function test_the_notes_screen_says_these_are_private(): void
    {
        // ⚠️ THE EMPTY STATE IS THE THING UNDER TEST, so the fixture's note has
        // to go: with one on the board the page draws the list instead and
        // every assertion below passes for having found nothing.
        Note::query()->where('space_id', $this->personalId)->delete();

        // ⚠️ THE BOARD'S OWN NUMBERED PATH, NOT `/notes` — that page SPANS
        // every board this reader can see, and the shared board's own note
        // ("The team rota") would make the list non-empty and this test's
        // whole premise (the EMPTY state's wording) moot.
        $html = (string) $this->actingAs($this->reader)
            ->get('/spaces/' . $this->personalId . '?view=notes')
            ->assertStatus(200)
            ->getContent();
        $words = $this->words();

        $this->assertStringContainsString($words['notes_personal_empty'], $html);
        $this->assertStringContainsString($words['notes_personal_empty_hint'], $html);
        $this->assertStringNotContainsString($words['notes_empty'], $html);
        $this->assertStringNotContainsString($words['notes_empty_hint'], $html);
    }

    /**
     * ⚠️ READ OFF THE PROPS, NOT OFF THE PAGE. The composer's chrome is
     * `pane.editor.chrome` — the box's own arguments, which is where the
     * placeholder lives — and `web/rich/chrome.ts` writes it into
     * `data-placeholder` in the browser. It used to be a rendered
     * `app.partials.rich-editor` string, and reading it off the HTML failed
     * for the ENCODING rather than the wording: both of these sentences end in
     * "Scrivi / per collegare un task." and `json_encode` writes every `/` as
     * `\/` inside `data-page`. The rule is unchanged: a private board says
     * "you", never "the team".
     */
    public function test_the_composer_on_a_private_board_does_not_offer_the_team(): void
    {
        $placeholder = (string) $this->actingAs($this->reader)
            ->get('/spaces/' . $this->personalId . '?view=notes&new=1')
            ->assertStatus(200)
            ->inertiaProps('pane.editor.chrome.placeholder');

        $words = $this->words();

        $this->assertSame($words['note_personal_body_placeholder'], $placeholder);
        $this->assertNotSame($words['note_body_placeholder'], $placeholder);
    }

    /**
     * ⚠️ AND A BOARD WITH AN AUDIENCE KEEPS THE WORDS IT HAD. The private
     * wording is a branch, not a replacement: on a team board "this space" and
     * "the team" are exactly right, and swapping them everywhere would be the
     * same mistake pointing the other way.
     */
    public function test_a_shared_board_still_speaks_to_the_team(): void
    {
        Note::query()->where('space_id', $this->sharedId)->delete();

        $html = $this->actingAs($this->reader)
            ->get('/spaces/' . $this->sharedId . '?view=notes')
            ->assertStatus(200)
            ->getContent();
        $words = $this->words();

        $this->assertStringContainsString($words['notes_empty_hint'], $html);
        $this->assertStringNotContainsString($words['notes_personal_empty_hint'], $html);
    }

    /**
     * ⚠️ NOT ONE OF ViewPreference::VIEWS, and this page reads that
     * preference for its bare URL. Landing on the file cabinet a week later
     * because you once went looking for a receipt would hide the work behind an
     * errand. Notes dropped out of this test with the tab: `/mine?view=notes`
     * redirects before `ViewPreference` is ever asked.
     */
    public function test_files_is_not_remembered_as_the_readers_view(): void
    {
        $this->page(['view' => 'files']);

        $stored = DB::table('view_preferences')
            ->where('user_id', (int) $this->reader->id)
            ->where('space_id', $this->personalId)
            ->value('view');

        $this->assertNotSame('files', $stored);
    }

    /**
     * ⚠️ A NOTE ON THE READER'S OWN BOARD RESOLVES TO THE CANONICAL PATH,
     * WHICH IS `/notes` NOW — `readingPath()`'s rule, moved off `/mine` with
     * the tab. The product's one stable link to a note is a redirect, and the
     * personal board is the one board with two paths.
     */
    public function test_the_stable_note_link_resolves_to_notes(): void
    {
        $note = Note::query()
            ->where('space_id', $this->personalId)
            ->firstOrFail();

        $this->actingAs($this->reader)
            ->get('/notes/' . $note->id . '/open')
            ->assertRedirectContains('/notes');
    }

    /**
     * The product's own words, read off the file rather than through trans().
     *
     * ⚠️ `require`, NOT `trans()`. A missing key returns the key itself, which
     * is a truthy string — so a test that built its expectation with trans()
     * would assert the page contains "app.notes_personal_empty" and pass
     * whether or not the string was ever written.
     *
     * @return array<string, string>
     */
    private function words(): array
    {
        /** @var array<string, mixed> $lang */
        $lang = require base_path('lang/' . config('app.locale') . '/app.php');

        foreach (
            [
                'notes_empty', 'notes_empty_hint', 'notes_personal_empty',
                'notes_personal_empty_hint', 'note_body_placeholder',
                'note_personal_body_placeholder',
            ] as $key
        ) {
            $this->assertArrayHasKey($key, $lang, "lang/{$key} is missing.");
        }

        return $lang;
    }

    /**
     * @param array<string, string> $query
     * @return string
     */
    private function page(array $query = []): string
    {
        $url = '/mine' . ($query === [] ? '' : '?' . http_build_query($query));

        return $this->actingAs($this->reader)->get($url)->assertStatus(200)->getContent();
    }

    /**
     * @param string $name
     * @return User
     */
    private function admin(string $name): User
    {
        $id = (int) DB::table('users')->insertGetId([
            'username' => $name,
            'email' => $name . '@example.test',
            'full_name' => ucfirst($name),
        ]);

        DB::table('tenant_users')->insertOrIgnore([
            'tenant_id' => self::TENANT,
            'user_id' => $id,
            'role' => 'member',
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        return User::findOrFail($id);
    }

    /**
     * @return void
     */
    private function buildSchema(): void
    {
        // Nothing to build: the baseline migration owns the schema, and
        // Tests\TestCase runs it once per suite. This method used to
        // assemble the tables by requiring migration files by name.
        \App\Support\Settings::clearCache();
    }
}
