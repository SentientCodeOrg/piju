<?php

namespace SentientOS\Tests\Tasks;

use App\Models\Note;
use App\Models\NoteLink;
use App\Models\Task;
use App\Models\User;
use App\Services\NoteLinkIndex;
use App\Services\NoteWikiLinks;
use App\Services\TaskAccessService;
use App\Services\TaskCommentService;
use App\Services\TaskEventRecorder;
use App\Services\TaskMarkdown;
use App\Services\TaskNoteService;
use App\Services\TaskNotifier;
use App\Services\TaskService;
use App\Services\TaskSpaceService;
use Illuminate\Database\QueryException;
use Illuminate\Support\Facades\DB;
use Tests\TestCase;

/**
 * The LINK INDEX: `[[Title]]`, `[Title](/notes/12/open)`, and the panel that
 * asks the other direction.
 *
 * Every test here is a defect that was live on `main`. In the order it cost a
 * reader something:
 *
 *  - **The task half of the feature was never wired.** `forTask()` had NO
 *    caller anywhere in `app/`, `routes/` or `resources/` — while the editor
 *    offered the `[[` trigger on a task description (`task-detail.blade.php`
 *    passes `taskLinks`). So typing `[[Rota]]` on a card drew a grey unresolved
 *    span for ever, `note_links.from_task_id` was never written by anything,
 *    and `backlinksFor()`'s whole `$tasks` branch was unreachable code.
 *  - **The wiki regex counted BYTES where CommonMark counts CHARACTERS.**
 *    `InlineParserEngine` appends `u` to every parser's regex the moment the
 *    text is not ASCII, and a CJK title makes its paragraph non-ASCII by
 *    construction — so a title over ~53 CJK characters rendered as a live link
 *    that the index could not see. Every existing test body is ASCII, which is
 *    why the suite agreed with itself.
 *  - **A rename left a stale backlink**, in both directions, and `to_title` —
 *    the column the migration calls "the unresolved-title lookup a rename runs"
 *    — was written by the rebuild and read by nothing.
 *  - **The dedupe key ignored `wiki_title`**, so a body linking one note both
 *    ways dropped the one column a rename needs.
 *  - **A blanket `catch (\Throwable)` left STALE rows, not missing ones.** The
 *    DELETE and the INSERT are one transaction, so a swallowed insert failure
 *    rolled the delete back and a `[[Rota]]` somebody had deleted went on being
 *    listed.
 *  - **The index was rebuilt on every save**, folder-only writes included,
 *    through the endpoint `web/liveSave.ts` autosaves to every 1.2 seconds.
 *
 * Run with:
 *   PIJU_TEST_SUFFIX=lnk php vendor/bin/phpunit tests/Tasks/NoteLinkIndexTest.php
 */
final class NoteLinkIndexTest extends TestCase
{
    // ⚠️ FOR `dropTableForTest()` AND `dropColumnForTest()`, which the guard
    // test calls and which put the schema back afterwards. PostgreSQL commits
    // DDL immediately and this suite builds the schema once per process, so a
    // drop-and-forget would take the table out for the rest of the run.
    use \Tests\Concerns\BuildsTaskSchema;

    private TaskAccessService $access;
    private TaskSpaceService $spaces;
    private TaskService $tasks;
    private TaskNoteService $notes;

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
        $this->tasks = new TaskService($this->access, new TaskEventRecorder(), $notifier);
        $this->notes = $this->noteService();

        $this->owner = $this->admin('owner');
        $this->outsider = $this->admin('outsider');
        $this->access->flush();

        $space = $this->spaces->create(['name' => 'Ops', 'visibility' => 'private'], (int) $this->owner->id);
        $this->spaceId = (int) $space->id;
        $this->access->flush();
    }

    // ------------------------------------------------------------------
    // 1 — the task half of the feature
    // ------------------------------------------------------------------

    /**
     * ⚠️ THE FINDING IN ONE TEST: a `[[Title]]` typed on a TASK both RESOLVES
     * on the task's own surface and turns up in the note's backlinks.
     *
     * Written through the endpoint rather than the service on purpose. The
     * defect was not that `forTask()` was wrong — it was that nothing in the
     * product called it, so a test that called it directly would have passed on
     * the broken tree.
     */
    public function test_a_wiki_link_typed_on_a_task_resolves_and_becomes_a_backlink(): void
    {
        $rota = $this->note('Rota', 'Who is on when.');
        $task = $this->task('Cover Friday');

        $this->save($task, 'See [[Rota]] before you swap.');

        // The browser draws the description itself: the reply says which title
        // is a note this reader may open.
        $wiki = $this->actingAs($this->owner)
            ->getJson('/items/' . $task->id . '?prose=1')
            ->assertStatus(200)
            ->json('task.prose.wiki');

        $this->assertSame(['rota' => (int) $rota->id], $wiki);

        $this->assertSame(
            [['kind' => 'task', 'title' => 'Cover Friday', 'url' => '/items/' . $task->id . '/open']],
            (new NoteLinkIndex())->backlinksFor((int) $rota->id, (int) $this->owner->id)
        );

        // And the row says which board it was written against — a task is on
        // several and a note is on one, so the index and the renderer have to
        // have picked the SAME one.
        $row = DB::table('note_links')->where('from_task_id', (int) $task->id)->first();

        $this->assertNotNull($row);
        $this->assertSame($this->spaceId, (int) $row->space_id);
        $this->assertSame((int) $rota->id, (int) $row->to_note_id);
        $this->assertSame('Rota', $row->wiki_title);
    }

    /**
     * ⚠️ AND THE ROWS FOLLOW THE PROSE. Taking the link back out of a
     * description has to take the backlink with it, which is the half a
     * write-only index cannot do.
     */
    public function test_deleting_the_link_from_a_task_takes_the_backlink_with_it(): void
    {
        $rota = $this->note('Rota', 'Who is on when.');
        $task = $this->task('Cover Friday');

        $this->save($task, 'See [[Rota]].');
        $this->assertCount(1, (new NoteLinkIndex())->backlinksFor((int) $rota->id, (int) $this->owner->id));

        $this->save($task, 'Ask somebody.');

        $this->assertSame([], (new NoteLinkIndex())->backlinksFor((int) $rota->id, (int) $this->owner->id));
        $this->assertSame(0, DB::table('note_links')->where('from_task_id', (int) $task->id)->count());
    }

    /**
     * ⚠️ EVERY ENDPOINT THAT PUTS PROSE ON A TASK, not only the two the drawer
     * types into. A copy carries the original's description word for word, and
     * a follow-up's body is a link BY CONSTRUCTION — `app.follow_up_body` is
     * `Follows on from [:title](:url)` with an `/items/{id}/open` url, which is
     * the exact shape `TASK_HREF` matches. Both were leaving the index behind.
     */
    public function test_a_copy_and_a_follow_up_are_indexed_like_any_other_description(): void
    {
        $rota = $this->note('Rota', 'Who is on when.');
        $task = $this->task('Cover Friday');

        $this->save($task, 'See [[Rota]].');

        $this->actingAs($this->owner)
            ->postJson('/items/' . $task->id . '/duplicate')
            ->assertStatus(200);

        $this->assertCount(
            2,
            (new NoteLinkIndex())->backlinksFor((int) $rota->id, (int) $this->owner->id),
            'the copy carries the prose and should carry the backlink'
        );

        $next = (int) $this->actingAs($this->owner)
            ->postJson('/items/' . $task->id . '/follow-up')
            ->assertStatus(200)
            ->json('task_id');

        $row = DB::table('note_links')->where('from_task_id', $next)->first();

        $this->assertNotNull($row);
        $this->assertSame((int) $task->id, (int) $row->to_task_id);
        $this->assertNull($row->wiki_title);
    }

    /**
     * ⚠️ A TASK COMMENT IS THE SURFACE THAT DELIBERATELY DOES NOT RESOLVE, and
     * this pins the decision rather than the accident. `note_links` has
     * `from_note_id` and `from_task_id` and no column for a comment, so a
     * `[[Rota]]` in one could never be indexed and Rota's panel could never
     * point back at it — drawing it as a link would be link-styled prose that
     * resolves for nobody and is listed nowhere.
     */
    public function test_a_wiki_link_in_a_task_comment_stays_the_brackets_somebody_typed(): void
    {
        $rota = $this->note('Rota', 'Who is on when.');
        $task = $this->task('Cover Friday');

        app(TaskCommentService::class)->create($task, 'Check [[Rota]] first.', (int) $this->owner->id);

        $reply = $this->actingAs($this->owner)
            ->getJson('/items/' . $task->id . '?prose=1')
            ->assertStatus(200)
            ->json('task');

        // The comment's Markdown arrives as typed and `wiki` is built from the
        // description alone (empty here), so the client has nothing to resolve
        // `[[Rota]]` against.
        $this->assertSame('Check [[Rota]] first.', $reply['comments'][0]['body']);
        $this->assertSame([], $reply['prose']['wiki']);
        $this->assertSame([], (new NoteLinkIndex())->backlinksFor((int) $rota->id, (int) $this->owner->id));
    }

    /**
     * ⚠️ AND IT MUST NOT ANSWER A QUESTION THE READER COULD NOT ASK. A task can
     * be opened by somebody who is on the TASK and not on its BOARD, and a
     * `[[Rota]]` drawn as a live link would tell them a note called Rota is on
     * a board they cannot see — which is the argument `NoteWikiLinks`' own
     * header makes for scoping resolution by `visibleTo()`.
     */
    public function test_a_reader_outside_the_board_is_not_told_the_note_exists(): void
    {
        $rota = $this->note('Rota', 'Who is on when.');
        $task = $this->task('Cover Friday');

        $this->save($task, 'See [[Rota]] before you swap.');

        // The state that makes this reachable: the card is drawn on a SECOND
        // board the outsider belongs to, while its home board — the one whose
        // notes the `[[Rota]]` was written against — stays private to the
        // owner. `tasks.space_id` does not move, so the index and the renderer
        // both still mean Ops.
        $shared = $this->spaces->create(
            ['name' => 'Front of house', 'visibility' => 'private'],
            (int) $this->owner->id
        );
        $this->spaces->addMember($shared, (int) $this->outsider->id, 'editor', (int) $this->owner->id);
        $this->access->flush();

        app(\App\Services\TaskSpaceLinkService::class)
            ->link($task, (int) $shared->id, null, (int) $this->owner->id);
        $this->access->flush();

        $this->assertSame([], $this->actingAs($this->outsider)
            ->getJson('/items/' . $task->id . '?prose=1')
            ->assertStatus(200)
            ->json('task.prose.wiki'));

        // The owner, on the same task, still gets the link — so this is the
        // reader's answer and not the surface refusing everybody.
        $this->assertSame(
            ['rota' => (int) $rota->id],
            $this->actingAs($this->owner)
                ->getJson('/items/' . $task->id . '?prose=1')
                ->json('task.prose.wiki')
        );
    }

    // ------------------------------------------------------------------
    // 2 — bytes where the parser counts characters
    // ------------------------------------------------------------------

    /**
     * ⚠️ 60 CJK CHARACTERS IS 180 BYTES, AND `{1,160}` OVER BYTES REFUSES IT.
     * The parser does not: `InlineParserEngine::matchParsers()` appends `u`
     * whenever the text is not ASCII, so it counted 60 and matched. The link
     * rendered live, no row was written, the panel omitted it, and no
     * `wiki_title` survived for a rename to find.
     *
     * Both halves are asserted here BECAUSE that is the bug: the renderer
     * agreeing with the index is the whole property, and either one alone would
     * have passed on the broken tree.
     */
    public function test_a_long_multibyte_title_is_indexed_where_the_parser_matches_it(): void
    {
        $title = str_repeat('見', 60);

        $target = $this->note($title, 'Read this.');
        $source = $this->note('Source', 'みて [[' . $title . ']] です。');

        // What the notes screen draws — the exact resolver NoteController::pane()
        // builds for the note it is rendering.
        $html = TaskMarkdown::render(
            (string) $source->body,
            new NoteWikiLinks($this->spaceId, (int) $this->owner->id, (int) $source->id)
        );

        $this->assertStringContainsString('href="/notes/' . $target->id . '/open"', $html);

        $row = DB::table('note_links')->where('from_note_id', (int) $source->id)->first();

        $this->assertNotNull($row, 'the parser drew a link the index never saw');
        $this->assertSame((int) $target->id, (int) $row->to_note_id);
        $this->assertSame($title, $row->wiki_title);

        $this->assertSame(
            [['kind' => 'note', 'title' => 'Source', 'url' => '/notes/' . $source->id . '/open']],
            (new NoteLinkIndex())->backlinksFor((int) $target->id, (int) $this->owner->id)
        );
    }

    /**
     * ⚠️ AND THE ASCII BODIES STILL BEHAVE EXACTLY AS THEY DID. The `u`
     * modifier is added only where CommonMark would have added it, so nothing
     * that was matching stops.
     */
    public function test_an_ascii_body_matches_the_same_titles_it_always_did(): void
    {
        $target = $this->note('Cash-up', 'Count the float.');
        $source = $this->note('Till', 'See [[cash-up]] and [[Never written]].');

        $rows = DB::table('note_links')
            ->where('from_note_id', (int) $source->id)
            ->orderBy('id')
            ->get();

        $this->assertCount(2, $rows);
        $this->assertSame((int) $target->id, (int) $rows[0]->to_note_id);
        $this->assertNull($rows[1]->to_note_id);
        $this->assertSame('Never written', $rows[1]->to_title);
    }

    // ------------------------------------------------------------------
    // 3 — the dedupe key dropped `wiki_title`
    // ------------------------------------------------------------------

    /**
     * ⚠️ ONE ROW, AND IT KEEPS THE TITLE. A body linking one note BOTH by href
     * and by `[[Title]]` produced the same dedupe key for both — a resolved
     * wiki row's `to_title` is null and its target is the id — and the href
     * block runs first, so the href row won carrying `wiki_title => null`. The
     * one column a rename matches against, dropped by the mention that supplied
     * it.
     */
    public function test_a_note_linked_both_ways_is_one_row_that_still_remembers_the_title(): void
    {
        $rota = $this->note('Rota', 'Who is on when.');
        $source = $this->note('Swaps', 'See [Rota](/notes/' . $rota->id . '/open) — or just [[Rota]].');

        $rows = DB::table('note_links')->where('from_note_id', (int) $source->id)->get();

        $this->assertCount(1, $rows);
        $this->assertSame((int) $rota->id, (int) $rows[0]->to_note_id);
        $this->assertSame('Rota', $rows[0]->wiki_title);
    }

    /**
     * ⚠️ AND THE CONSEQUENCE, WHICH IS WHY THE COLUMN MATTERS. With
     * `wiki_title` dropped by the dedupe, a rename could not find this row —
     * the panel went on listing it and the prose went on drawing one live link
     * and one dead one.
     */
    public function test_a_rename_still_finds_the_row_a_double_link_produced(): void
    {
        $rota = $this->note('Rota', 'Who is on when.');
        $source = $this->note('Swaps', 'See [Rota](/notes/' . $rota->id . '/open) — or just [[Rota]].');

        $this->notes->update($rota->fresh(), ['title' => 'Roster'], (int) $this->owner->id);

        $row = DB::table('note_links')->where('from_note_id', (int) $source->id)->first();

        // The href half of that sentence still points at the note by id — an id
        // survives a rename, which is the whole reason both spellings are kept
        // — so the row does NOT unresolve. What it must not do is forget the
        // title, which is what this pins.
        $this->assertSame('Rota', $row->wiki_title);
    }

    // ------------------------------------------------------------------
    // 4 — a rename, in both directions
    // ------------------------------------------------------------------

    /**
     * ⚠️ THE STALE BACKLINK. Note A saying `See [[Rota]]` with note B titled
     * "Rota" gives a row `from_note_id=A, to_note_id=B`; renaming B left A's
     * body drawing `[[Rota]]` unresolved while the panel went on reporting A as
     * a backlink of B — for as long as nobody happened to re-save A.
     */
    public function test_renaming_a_note_unresolves_the_rows_that_named_its_old_title(): void
    {
        $rota = $this->note('Rota', 'Who is on when.');
        $source = $this->note('Swaps', 'See [[Rota]].');

        $links = new NoteLinkIndex();

        $this->assertCount(1, $links->backlinksFor((int) $rota->id, (int) $this->owner->id));

        $this->notes->update($rota->fresh(), ['title' => 'Roster'], (int) $this->owner->id);

        $row = DB::table('note_links')->where('from_note_id', (int) $source->id)->first();

        $this->assertNull($row->to_note_id);
        $this->assertSame('Rota', $row->to_title);
        $this->assertSame('Rota', $row->wiki_title);

        $this->assertSame([], $links->backlinksFor((int) $rota->id, (int) $this->owner->id));

        // And the page agrees with the panel: the prose draws it as unwritten,
        // which is what it has always drawn — the panel was the half that lied.
        $this->assertStringContainsString(
            'tasks-wiki--unwritten',
            TaskMarkdown::render(
                (string) $source->body,
                new NoteWikiLinks($this->spaceId, (int) $this->owner->id, (int) $source->id)
            )
        );
    }

    /**
     * ⚠️ AND THE OTHER DIRECTION, WHICH THE CLASS HEADER HAS PROMISED SINCE THE
     * TABLE EXISTED: "it is how a note created later finds the pages that were
     * already asking for it". Nothing did that. An unresolved row stayed
     * unresolved until somebody re-saved the body holding it, and
     * `backlinksFor()` only ever reads `to_note_id`.
     */
    public function test_writing_the_note_at_last_resolves_the_pages_that_were_asking_for_it(): void
    {
        $source = $this->note('Till', 'Plan: [[Cash-up]].');

        $row = DB::table('note_links')->where('from_note_id', (int) $source->id)->first();
        $this->assertNull($row->to_note_id);
        $this->assertSame('Cash-up', $row->to_title);

        $cash = $this->note('Cash-up', 'Count the float.');

        $row = DB::table('note_links')->where('from_note_id', (int) $source->id)->first();

        $this->assertSame((int) $cash->id, (int) $row->to_note_id);
        $this->assertNull($row->to_title);

        $this->assertSame(
            [['kind' => 'note', 'title' => 'Till', 'url' => '/notes/' . $source->id . '/open']],
            (new NoteLinkIndex())->backlinksFor((int) $cash->id, (int) $this->owner->id)
        );
    }

    /**
     * ⚠️ THE THIRD KIND OF ROW, AND THE ONE THAT GETS FORGOTTEN. Two notes may
     * wear one title and the OLDER wins — `NoteWikiLinks` says so — so renaming
     * an older note ONTO a title takes every row that pointed at the younger
     * one. A pass that only looked at rows naming the renamed note would leave
     * those pointing at a note the prose no longer resolves to.
     */
    public function test_renaming_an_older_note_onto_a_title_takes_the_rows_off_its_namesake(): void
    {
        $older = $this->note('Rota', 'The old one.');
        $younger = $this->note('Roster', 'The new one.');
        $source = $this->note('Swaps', 'See [[Roster]].');

        $row = DB::table('note_links')->where('from_note_id', (int) $source->id)->first();
        $this->assertSame((int) $younger->id, (int) $row->to_note_id);

        $this->notes->update($older->fresh(), ['title' => 'Roster'], (int) $this->owner->id);

        $row = DB::table('note_links')->where('from_note_id', (int) $source->id)->first();

        $this->assertSame((int) $older->id, (int) $row->to_note_id);

        $links = new NoteLinkIndex();
        $this->assertCount(1, $links->backlinksFor((int) $older->id, (int) $this->owner->id));
        $this->assertSame([], $links->backlinksFor((int) $younger->id, (int) $this->owner->id));
    }

    /**
     * ⚠️ AND A NOTE STILL DOES NOT LINK ITSELF THROUGH THE RENAME PATH. The
     * rebuild excludes the note being saved; the re-resolution has to apply the
     * same exclusion per row, or renaming a note onto a title its own body
     * names would make it its own backlink.
     */
    public function test_a_note_naming_its_own_title_does_not_resolve_to_itself(): void
    {
        $note = $this->note('Draft', 'This will become [[Rota]].');

        $this->notes->update($note->fresh(), ['title' => 'Rota'], (int) $this->owner->id);

        $row = DB::table('note_links')->where('from_note_id', (int) $note->id)->first();

        $this->assertNull($row->to_note_id);
        $this->assertSame('Rota', $row->to_title);
        $this->assertSame([], (new NoteLinkIndex())->backlinksFor((int) $note->id, (int) $this->owner->id));
    }

    // ------------------------------------------------------------------
    // 5 — the guard is narrow, and real failures surface
    // ------------------------------------------------------------------

    /**
     * ⚠️ THE DEPLOY WINDOW IS THE CASE THE CATCH WAS WRITTEN FOR, and it still
     * works: a deploy checks the tree out and THEN runs `migrate`, so for the
     * seconds between them `note_links` does not exist and an unguarded write
     * would 500 every note save in the product.
     *
     * ⚠️ AND THE CASE IT WAS NOT WRITTEN FOR NOW SURFACES. A DELETE and an
     * INSERT in one transaction means a failed insert ROLLS THE DELETE BACK, so
     * a swallowed failure did not leave the panel missing a row — it left it
     * listing a `[[Rota]]` the writer had deleted, for as long as the cause
     * persisted. Both halves are asserted in one test because each schedules a
     * schema rebuild and two tests would pay for it twice.
     */
    public function test_a_missing_table_is_survived_and_a_broken_write_is_not_swallowed(): void
    {
        $rota = $this->note('Rota', 'Who is on when.');
        $source = $this->note('Swaps', 'See [[Rota]].');

        $this->assertSame(1, DB::table('note_links')->where('from_note_id', (int) $source->id)->count());

        // A column the rebuild writes, taken away: the INSERT fails, the DELETE
        // rolls back with it, and the note keeps rows that no longer describe
        // its prose. That must reach whoever is on call.
        $this->dropColumnForTest('note_links', 'wiki_title');

        $threw = false;

        try {
            $this->noteService()->update(
                $source->fresh(),
                ['body' => 'Rota is gone. See [[Cash-up]].'],
                (int) $this->owner->id
            );
        } catch (QueryException $e) {
            $threw = true;
        }

        $this->assertTrue($threw, 'a failed index write is being swallowed again');

        // ⚠️ AND THIS IS THE SHAPE OF THE WRONGNESS THE CATCH USED TO HIDE. The
        // body no longer names Rota — the note itself saved — while the index
        // still says it does, because the failed INSERT took the DELETE down
        // with it. Not a missing backlink: a backlink that goes on being
        // listed for as long as the cause persists.
        $stale = DB::table('note_links')->where('from_note_id', (int) $source->id)->get();

        $this->assertCount(1, $stale);
        $this->assertSame((int) $rota->id, (int) $stale[0]->to_note_id);

        // ⚠️ A FRESH SERVICE, because `tableExists()` is memoised per instance
        // — a request that started before the migration is a different object
        // from the one that starts after it.
        $this->dropTableForTest('note_links');

        $saved = $this->noteService()->update($source->fresh(), ['body' => 'Still saves.'], (int) $this->owner->id);

        $this->assertSame('Still saves.', (string) $saved->body);
        $this->assertSame((int) $rota->space_id, (int) $saved->space_id);
    }

    // ------------------------------------------------------------------
    // 6 — the rebuild is gated
    // ------------------------------------------------------------------

    /**
     * ⚠️ A FOLDER MOVE IS NOT A CHANGE TO THE PROSE. `NoteController::writtenFields()`
     * builds its `$fields` from the keys the request carried, so "Move to
     * folder" arrives as `['folder_id' => 3]` — and every such write used to pay
     * a DELETE, an INSERT and, whenever the body held a `[[Title]]`, a scan of
     * every note title on the board. `liveSave.ts` autosaves through the same
     * endpoint on each 1.2 s pause in somebody's typing.
     */
    public function test_a_folder_only_save_does_not_touch_the_index(): void
    {
        $this->note('Rota', 'Who is on when.');
        $note = $this->note('Swaps', 'See [[Rota]].');
        $shelf = $this->notes->createFolder($this->spaceId, 'Shifts', (int) $this->owner->id);

        $sql = $this->watchQueries(function () use ($note, $shelf): void {
            $this->notes->update($note->fresh(), ['folder_id' => (int) $shelf->id], (int) $this->owner->id);
        });

        $this->assertSame([], array_values(array_filter(
            $sql,
            static fn (string $query): bool => str_contains($query, 'note_links')
        )));

        // And the board's own titles are not read either — that scan is the
        // expensive half, and it stays uncapped by design, because the fold
        // that matches a title is PHP's and not the database's.
        $this->assertSame([], array_values(array_filter(
            $sql,
            static fn (string $query): bool => str_contains($query, 'select "notes"."id", "notes"."title"')
        )));
    }

    /**
     * ⚠️ AND THE GATE IS NOT TOO TIGHT, which is the other half of it. A body
     * change rebuilds and a TITLE change re-resolves — the second one being the
     * case the old unconditional call was accidentally right about.
     */
    public function test_a_body_or_a_title_still_pays_for_what_it_changed(): void
    {
        $this->note('Rota', 'Who is on when.');
        $note = $this->note('Swaps', 'Nothing yet.');

        $wrote = $this->watchQueries(function () use ($note): void {
            $this->notes->update($note->fresh(), ['body' => 'See [[Rota]].'], (int) $this->owner->id);
        });

        $this->assertNotSame([], array_values(array_filter(
            $wrote,
            static fn (string $query): bool => str_contains($query, 'note_links')
        )));

        $renamed = $this->watchQueries(function () use ($note): void {
            $this->notes->update($note->fresh(), ['title' => 'Shift swaps'], (int) $this->owner->id);
        });

        $this->assertNotSame([], array_values(array_filter(
            $renamed,
            static fn (string $query): bool => str_contains($query, 'note_links')
        )));
    }

    /**
     * ⚠️ AND THE NEW WORK PAYS ITS OWN WAY. Making a create resolve the rows
     * that were waiting for its title could easily have put a scan of every
     * note title on the board into every note create — the exact cost this
     * class is otherwise careful to reach only once a body holds a `[[`. It
     * does not: the waiting rows are an indexed lookup, and the board is read
     * only when one of them turns out to name the new title.
     */
    public function test_creating_a_note_nobody_was_waiting_for_does_not_scan_the_board(): void
    {
        $this->note('Rota', 'Who is on when.');

        $sql = $this->watchQueries(function (): void {
            $this->note('Standup', 'Nothing links anywhere.');
        });

        $this->assertSame([], array_values(array_filter(
            $sql,
            static fn (string $query): bool => str_contains($query, 'select "notes"."id", "notes"."title"')
        )));
    }

    // ------------------------------------------------------------------
    // 7 — an id is asked for, not dug out of a URL
    // ------------------------------------------------------------------

    /**
     * ⚠️ `(int) preg_replace('/\D+/', '', $path)` IS ONLY RIGHT WHILE EVERY
     * NOTE PATH HOLDS EXACTLY ONE NUMBER. `NoteListRow`'s own href is already
     * `/spaces/2?view=notes&note=1`, which strips to `21` — a row pointing at
     * somebody else's note, or at nothing. The resolver is asked for the
     * identity now; this pins that the path is never parsed for one.
     */
    public function test_the_target_id_comes_from_the_resolver_and_not_from_the_path(): void
    {
        $wiki = new class (1, null) extends NoteWikiLinks {
            public function pathFor(string $title): ?string
            {
                return '/spaces/2?view=notes&note=1';
            }

            public function idFor(string $title): ?int
            {
                return 1;
            }
        };

        $rows = (new NoteLinkIndex())->targets('See [[Rota]].', $wiki);

        $this->assertCount(1, $rows);
        $this->assertSame(1, $rows[0]['to_note_id']);
        $this->assertSame('Rota', $rows[0]['wiki_title']);
        $this->assertNull($rows[0]['to_title']);
    }

    // ------------------------------------------------------------------
    // 8 — the unscoped relations are gone
    // ------------------------------------------------------------------

    /**
     * ⚠️ FOUR `belongsTo`s WITH NO CALLER, TESTS INCLUDED, sitting beside the
     * raw `DB::table('note_links')` queries and reading as the sanctioned way
     * to reach the other end of a row. None of them carried `visibleTo()`, so
     * the first person to trust one would have handed a reader the title of a
     * note on a board they cannot open. Every read of the far end goes through
     * `backlinksFor()`, where the ids are a sub-select inside a scoped query.
     */
    public function test_the_model_offers_no_unscoped_way_to_the_other_end(): void
    {
        foreach (['fromNote', 'fromTask', 'toNote', 'toTask'] as $relation) {
            $this->assertFalse(
                method_exists(NoteLink::class, $relation),
                $relation . '() has no caller and no space filter — see the model header'
            );
        }
    }

    // ------------------------------------------------------------------
    // fixtures
    // ------------------------------------------------------------------

    /**
     * A note on the board, written by the owner.
     *
     * @param string $title
     * @param string $body
     * @return Note
     */
    private function note(string $title, string $body = ''): Note
    {
        return $this->notes->create(
            $this->spaceId,
            ['title' => $title, 'body' => $body],
            (int) $this->owner->id
        );
    }

    /**
     * A task on the board, with no description yet.
     *
     * @param string $title
     * @return Task
     */
    private function task(string $title): Task
    {
        return $this->tasks->create($this->spaceId, ['title' => $title], (int) $this->owner->id);
    }

    /**
     * Write a task's description through the endpoint the drawer posts to.
     *
     * @param Task $task
     * @param string $description
     * @return void
     */
    private function save(Task $task, string $description): void
    {
        $this->actingAs($this->owner)
            ->postJson('/items/' . $task->id . '/update', [
                'title' => (string) $task->title,
                'description' => $description,
            ])
            ->assertStatus(200);
    }

    /**
     * A note service with a FRESH index — `tableExists()` is memoised per
     * instance, so a test that changes the schema needs a new one.
     *
     * @return TaskNoteService
     */
    private function noteService(): TaskNoteService
    {
        $access = app(TaskAccessService::class);
        $notifier = new TaskNotifier($access);

        return new TaskNoteService(
            $access,
            $notifier,
            new TaskEventRecorder(),
            new TaskService($access, new TaskEventRecorder(), $notifier)
        );
    }

    /**
     * Every statement one act ran.
     *
     * @param callable $act
     * @return array<int, string>
     */
    private function watchQueries(callable $act): array
    {
        $seen = [];

        DB::listen(static function ($query) use (&$seen): void {
            $seen[] = (string) $query->sql;
        });

        $act();

        return $seen;
    }
}
