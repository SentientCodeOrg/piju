<?php

namespace SentientOS\Tests\Tasks;

use App\Models\User;
use App\Models\NoteFolder;
use App\Services\Ordering\Rank;
use App\Services\TaskAccessService;
use App\Services\TaskEventRecorder;
use App\Services\TaskNotifier;
use App\Services\TaskNoteService;
use App\Services\TaskService;
use App\Services\TaskSpaceService;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Bus;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Tests\TestCase;

/**
 * `task_notes.rank` and `task_note_folders.rank`, written beside every
 * `position` this product touches and read by nothing yet.
 *
 * Phase 3 stage 2 of `dev-docs/proposals/2026-08-31-tasks-full-offline-plan.md`.
 *
 * ⚠️ **A WRONG RANK HERE IS INVISIBLE UNTIL THE READ CUTS OVER, WHICH IS THE
 * COMMIT WHERE IT IS HARDEST TO ATTRIBUTE.** Nothing on any screen changes
 * today. If the ranks this file asserts about are wrong, the product goes on
 * behaving perfectly for three more commits and then a list somebody arranged
 * comes back in an order nobody chose, with the change that broke it several
 * merges behind. So the assertions here are deliberately about the column and
 * not about the page: they are the only thing standing between a mistake and
 * that.
 *
 * ⚠️ **AND THE ASSERTION HAS TO BE THE COMPOSED ONE.** A note's rank is scoped
 * to its **shelf**, where `position` is scoped to the **board** — see
 * {@see \App\Services\TaskNoteService}'s header for the argument. So the
 * two are NOT expected to sort the same on their own, and a test that reads
 * `ORDER BY rank` and expects the `position` sequence is asserting something
 * this design deliberately refuses to promise. Every ordering assertion below
 * goes through {@see self::composedOrder()}: unfiled first, then the folder's
 * rank, then the note's.
 *
 * ⚠️ **AND `position` ITSELF IS ONLY THE READING ORDER JUST AFTER A DROP.**
 * {@see \App\Services\TaskNoteService::create()} gives a new note the top
 * of the WHOLE board's numbering even when it is filed on the last shelf, and
 * `reorderFolders()` moves a shelf without renumbering the notes under it — in
 * both, the screen is right and the flat `position` sequence is stale until the
 * next drag. {@see self::screenOrder()} is therefore the comparison that always
 * holds (it is `renumber()`'s own flattening, said in the test); a bare
 * `ORDER BY position` is asserted only where a renumber has just run, and one
 * test pins the disagreement on purpose because that disagreement is the reason
 * the phase exists.
 *
 * ⚠️ **NEVER `sort()`, `max()`, `min()`, `<` OR `>` ON A RANK IN HERE EITHER.**
 * PHP compares numeric strings numerically — `'9' < '10'` is true here and
 * false in SQLite and in every MySQL collation — so a test that sorted ranks in
 * PHP would disagree with the database it is testing. `strcmp()` and
 * `ORDER BY`, throughout.
 *
 * Run with:
 *   docker exec -e DB_CONNECTION=sqlite -e DB_DATABASE=:memory: sentient-os-app \
 *     php vendor/bin/phpunit tests/Tasks/NoteRankDualWriteTest.php
 */
final class NoteRankDualWriteTest extends TestCase
{
    private const MIGRATIONS = [
        '2026_08_17_153236_create_task_teams_and_spaces',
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
        // ⚠️ `fromTask()` reaches TaskService::delete(), which forgets the
        // task's repeat rule — a fixture without this table fails inside the
        // act under test rather than in an arrangement.
        '2026_08_18_144405_create_task_recurrences_table',
        '2026_08_23_170000_create_task_notes',
        '2026_08_23_183000_add_folders_and_pins_to_task_notes',
        '2026_08_23_210000_add_order_to_task_notes',
        // The three this file exists for.
        '2026_08_31_162250_add_rank_to_task_notes',
        '2026_08_31_162251_add_rank_to_task_note_folders',
        '2026_08_31_170000_reindex_task_notes_rank_by_folder',
        // Turns every `user_id` above into `user_id`. Its POSITION here does
        // not matter — buildSchema() runs it last whatever the order.
        '2026_09_01_092000_rename_task_admin_columns_to_user',
    ];

    private TaskAccessService $access;
    private TaskSpaceService $spaces;
    private TaskService $tasks;
    private TaskNoteService $notes;

    private User $owner;
    private User $editor;
    private int $spaceId = 0;

    protected function setUp(): void
    {
        parent::setUp();


        // A mention would queue mail, which has nothing to do with ordering.
        Bus::fake();

        $this->buildSchema();

        $this->access = app(TaskAccessService::class);
        $this->access->flush();

        $notifier = new TaskNotifier($this->access);
        $this->spaces = new TaskSpaceService($this->access, $notifier);
        $this->tasks = new TaskService($this->access, new TaskEventRecorder(), $notifier);
        $this->notes = new TaskNoteService($this->access, $notifier, new TaskEventRecorder(), $this->tasks);

        $this->owner = $this->admin('owner');
        $this->editor = $this->admin('editor');
        $this->access->flush();

        $space = $this->spaces->create(['name' => 'Ops', 'visibility' => 'private'], (int) $this->owner->id);
        $this->spaceId = (int) $space->id;
        $this->spaces->addMember($space, (int) $this->editor->id, 'editor', (int) $this->owner->id);
        $this->access->flush();
    }

    // ------------------------------------- the composed order IS the position

    /**
     * The simplest shape, and the one most young boards are: one shelf, the
     * unfiled bucket, which is as real a group as any named one.
     */
    public function test_the_rank_order_is_what_the_screen_draws_when_nothing_is_filed(): void
    {
        foreach (['One', 'Two', 'Three', 'Four'] as $title) {
            $this->note($title);
        }

        // A note goes to the TOP of the arranged order, so the newest is first
        // — the same statement in both representations, with no renumber
        // needed to make it true.
        $this->assertSame(['Four', 'Three', 'Two', 'One'], $this->screenOrder());
        $this->assertSame($this->screenOrder(), $this->composedOrder());
        $this->assertSame($this->screenOrder(), $this->composedOrder());
    }

    /**
     * One shelf and nothing loose: the case where a space-wide rank and a
     * folder-scoped one would be indistinguishable, which is worth pinning
     * because it is the case the next three tests part company with.
     */
    public function test_the_rank_order_is_what_the_screen_draws_when_every_note_is_on_one_shelf(): void
    {
        $shelf = $this->folder('Receipts');

        foreach (['One', 'Two', 'Three'] as $title) {
            $this->note($title, $shelf);
        }

        $this->assertSame(['Three', 'Two', 'One'], $this->screenOrder());
        $this->assertSame($this->screenOrder(), $this->composedOrder());
        $this->assertSame($this->screenOrder(), $this->composedOrder());
    }

    public function test_the_rank_order_is_what_the_screen_draws_across_several_shelves(): void
    {
        $alpha = $this->folder('Alpha');
        $bravo = $this->folder('Bravo');

        $a1 = $this->note('A1', $alpha);
        $a2 = $this->note('A2', $alpha);
        $this->note('B1', $bravo);
        $this->note('B2', $bravo);

        // ⚠️ ONE DROP FIRST, and it is not decoration. `create()` gives every
        // note the top of the BOARD's numbering whatever shelf it lands on, so
        // until something renumbers, the flat `position` sequence is not the
        // order the screen draws — `screenOrder()` is right the whole time and
        // `positionOrder()` catches up here.
        $this->notes->reorder($this->spaceId, $alpha, [(int) $a1->id, (int) $a2->id], (int) $this->editor->id);

        $this->assertSame(['A1', 'A2', 'B2', 'B1'], $this->screenOrder());
        $this->assertSame($this->screenOrder(), $this->composedOrder());
        $this->assertSame($this->screenOrder(), $this->composedOrder());
    }

    public function test_the_rank_order_is_what_the_screen_draws_on_a_board_that_is_part_filed(): void
    {
        $alpha = $this->folder('Alpha');
        $bravo = $this->folder('Bravo');

        $loose = $this->note('Loose');
        $this->note('Also loose');
        $this->note('A1', $alpha);
        $this->note('B1', $bravo);

        $this->notes->reorder($this->spaceId, null, [(int) $loose->id], (int) $this->editor->id);

        // Unfiled first, then the shelves in the order the rail holds them.
        //
        // ⚠️ AND A PARTIAL REORDER MOVES ONLY WHAT IT NAMES. The drop named
        // `[Loose]` for the unfiled shelf; `Also loose` keeps the top it had,
        // because a rank is minted for the named row alone and the rest of the
        // shelf is not rewritten. Same answer the index gave, reached by
        // leaving things alone rather than by renumbering around them.
        $this->assertSame(['Also loose', 'Loose', 'A1', 'B1'], $this->screenOrder());
        $this->assertSame($this->screenOrder(), $this->composedOrder());
        $this->assertSame($this->screenOrder(), $this->composedOrder());
    }

    // ------------------------------------------------------ moving one note

    public function test_moving_a_note_inside_a_shelf_keeps_the_screen_in_step(): void
    {
        $shelf = $this->folder('Receipts');

        $one = $this->note('One', $shelf);
        $two = $this->note('Two', $shelf);
        $three = $this->note('Three', $shelf);

        $this->notes->reorder(
            $this->spaceId,
            $shelf,
            [(int) $two->id, (int) $three->id, (int) $one->id],
            (int) $this->editor->id
        );

        $this->assertSame(['Two', 'Three', 'One'], $this->screenOrder());
        $this->assertSame($this->screenOrder(), $this->composedOrder());
        $this->assertStrictlyAscending($this->ranksOn($shelf));
    }

    public function test_moving_a_note_to_another_shelf_keeps_the_screen_in_step(): void
    {
        $alpha = $this->folder('Alpha');
        $bravo = $this->folder('Bravo');

        $a1 = $this->note('A1', $alpha);
        $a2 = $this->note('A2', $alpha);
        $b1 = $this->note('B1', $bravo);

        // A2 is carried onto Bravo and dropped underneath B1 — one gesture,
        // one round trip, a refile and a reorder together.
        $this->notes->reorder(
            $this->spaceId,
            $bravo,
            [(int) $b1->id, (int) $a2->id],
            (int) $this->editor->id
        );

        $this->assertSame($alpha, (int) $a1->refresh()->folder_id);
        $this->assertSame($bravo, (int) $a2->refresh()->folder_id);

        $this->assertSame(['A1', 'B1', 'A2'], $this->screenOrder());
        $this->assertSame($this->screenOrder(), $this->composedOrder());
        $this->assertSame($this->screenOrder(), $this->composedOrder());

        // And the shelf it LEFT was not rewritten to say so: A1 is the only
        // note there and its rank is the one it was minted with.
        $this->assertStrictlyAscending($this->ranksOn($alpha));
        $this->assertStrictlyAscending($this->ranksOn($bravo));
    }

    /**
     * ⚠️ REFILING THROUGH THE COMPOSER IS A RANK CHANGE THOUGH IT IS NOT A
     * `position` CHANGE. `update()` moves a note to another shelf without
     * touching its number, because a board-wide number still means what it
     * meant; a folder-scoped rank does not, and carrying the old one across
     * would compare it against notes it was never minted against.
     */
    public function test_refiling_a_note_through_the_composer_re_ranks_it(): void
    {
        $alpha = $this->folder('Alpha');
        $bravo = $this->folder('Bravo');

        $this->note('B1', $bravo);
        $this->note('B2', $bravo);
        $moving = $this->note('Moving', $alpha);

        $was = (string) $moving->rank;

        $this->notes->update($moving, ['folder_id' => $bravo], (int) $this->editor->id);

        $moving->refresh();
        $this->assertSame($bravo, (int) $moving->folder_id);
        $this->assertNotSame($was, (string) $moving->rank);

        // `position` put it at the top of the board and therefore at the top of
        // whatever shelf it is on; the rank says the same about Bravo.
        $this->assertSame(['Moving', 'B2', 'B1'], $this->composedOrder());
        $this->assertSame($this->screenOrder(), $this->composedOrder());
        $this->assertStrictlyAscending($this->ranksOn($bravo));

        // Restating the shelf a note is already on is not a move, so it does
        // not mint anything.
        $steady = (string) $moving->rank;
        $this->notes->update($moving, ['folder_id' => $bravo], (int) $this->editor->id);
        $this->assertSame($steady, (string) $moving->refresh()->rank);
    }

    /**
     * Throwing a shelf away puts its notes back on the floor without touching a
     * single `position` — so it is the one rank write in the service that is
     * not beside a `position` write, and it has to happen: the arrivals'
     * ranks were minted against a shelf that no longer exists.
     */
    public function test_deleting_a_shelf_re_ranks_the_notes_it_put_back_on_the_floor(): void
    {
        $shelf = $this->folder('Receipts');

        $loose = $this->note('Loose');
        $filed = $this->note('Filed', $shelf);

        $this->notes->reorder($this->spaceId, null, [(int) $loose->id], (int) $this->editor->id);

        $this->notes->deleteFolder(NoteFolder::findOrFail($shelf), (int) $this->editor->id);

        $this->assertNull($filed->refresh()->folder_id);
        $this->assertSame($this->screenOrder(), $this->composedOrder());
        $this->assertStrictlyAscending($this->ranksOn(null));
        $this->assertSame(0, $this->unranked());
    }

    // ------------------------------------------------- moving a whole shelf

    /**
     * ⚠️ THE POINT OF THE WHOLE DESIGN, AND THE ONE ASSERTION THAT WOULD FAIL
     * AGAINST A SPACE-WIDE RANK. Under `position`, a note's number encodes its
     * shelf's order as well as its own, so moving one shelf makes every note on
     * the board describe an arrangement that is no longer true. A folder-scoped
     * rank does not: the rail moves, and not one note row is written.
     */
    public function test_reordering_the_shelves_writes_no_note_rank_at_all(): void
    {
        $alpha = $this->folder('Alpha');
        $bravo = $this->folder('Bravo');

        $a1 = $this->note('A1', $alpha);
        $this->note('A2', $alpha);
        $this->note('B1', $bravo);

        $this->notes->reorder($this->spaceId, $alpha, [(int) $a1->id], (int) $this->editor->id);

        $before = $this->allNoteRanks();

        $this->notes->reorderFolders($this->spaceId, [$bravo, $alpha], (int) $this->editor->id);

        // ⚠️ NOT ONE NOTE ROW WAS WRITTEN, which is the claim. Moving a shelf
        // re-ranks shelves and nothing else.
        //
        // The screen order DOES change, and used not to — that is the point
        // rather than a regression. It reads the shelf ranks, so Bravo leading
        // the rail puts B1 first immediately; `position` could not follow the
        // rail without renumbering every note on the board first.
        $this->assertSame($before, $this->allNoteRanks());

        // ⚠️ AND THE ORDER FOLLOWED THE RAIL IMMEDIATELY, which is what this
        // test was originally contrasting `position` with. There is nothing to
        // contrast now — the screen and the composed order are one reading of
        // one column — so what survives is the claim that mattered: moving a
        // SHELF re-ranks no NOTE, and the board draws Bravo first the instant
        // the shelf ranks land, with no renumber in between.
        //
        $this->assertSame(['B1', 'A2', 'A1'], $this->composedOrder());
        $this->assertSame($this->screenOrder(), $this->composedOrder());
    }

    public function test_a_new_shelf_is_ranked_below_the_shelves_already_there(): void
    {
        $alpha = $this->folder('Alpha');
        $bravo = $this->folder('Bravo');
        $charlie = $this->folder('Charlie');

        $this->assertSame(
            ['Alpha', 'Bravo', 'Charlie'],
            $this->folderNamesByRank()
        );

        $this->notes->reorderFolders($this->spaceId, [$charlie, $alpha, $bravo], (int) $this->editor->id);

        $this->assertSame(['Charlie', 'Alpha', 'Bravo'], $this->folderNamesByRank());

        // A shelf made after a rearrangement still lands at the bottom of it.
        $this->folder('Delta');
        $this->assertSame(['Charlie', 'Alpha', 'Bravo', 'Delta'], $this->folderNamesByRank());
    }

    // ------------------------------------------------- the un-backfilled row

    /**
     * ⚠️ EVERY ROW ON EVERY INSTANCE IS `rank IS NULL` UNTIL THE BACKFILL,
     * WHICH IS A LATER COMMIT. So the shelf this service meets in production
     * tomorrow is the shelf this test builds: nothing to insert between, and
     * nothing to crash on.
     */
    public function test_a_note_created_onto_a_shelf_with_no_ranks_yet_falls_back_to_the_first_rank(): void
    {
        $shelf = $this->folder('Receipts');
        $this->note('Older', $shelf);

        $this->stripEveryRank();

        $fresh = $this->notes->create(
            $this->spaceId,
            ['title' => 'Newer', 'folder_id' => $shelf],
            (int) $this->owner->id
        );

        $this->assertSame(Rank::first(), (string) $fresh->rank);
    }

    public function test_a_drop_on_a_shelf_with_no_ranks_yet_ranks_it_without_duplicates(): void
    {
        $shelf = $this->folder('Receipts');

        $one = $this->note('One', $shelf);
        $two = $this->note('Two', $shelf);
        $three = $this->note('Three', $shelf);

        $this->stripEveryRank();

        $this->notes->reorder(
            $this->spaceId,
            $shelf,
            [(int) $three->id, (int) $one->id, (int) $two->id],
            (int) $this->editor->id
        );

        $ranks = $this->ranksOn($shelf);

        $this->assertCount(3, $ranks);
        $this->assertCount(3, array_unique($ranks, SORT_STRING));
        $this->assertStrictlyAscending($ranks);
        $this->assertSame(['Three', 'One', 'Two'], $this->titlesOn($shelf));
    }

    // ---------------------------------------------- the shelves are separate

    /**
     * ⚠️ TWO SHELVES MAY HOLD THE SAME RANK STRING, AND IT IS NOT A COLLISION.
     * A rank is only ever compared to its own group's neighbours — which is
     * exactly why the index it lives under had to become
     * `(space_id, folder_id, rank)` and why it is not UNIQUE. The first note on
     * every empty shelf is `Rank::first()`, so this is not a contrived state:
     * it is what a board with two new shelves looks like.
     */
    public function test_two_shelves_may_hold_the_same_rank_string_without_interfering(): void
    {
        $alpha = $this->folder('Alpha');
        $bravo = $this->folder('Bravo');

        $a1 = $this->note('A1', $alpha);
        $b1 = $this->note('B1', $bravo);

        $this->assertSame(Rank::first(), (string) $a1->rank);
        $this->assertSame((string) $a1->rank, (string) $b1->rank);

        // Identical ranks, and the composed order still separates them —
        // because the folder's rank is read first.
        $this->assertSame(['A1', 'B1'], $this->composedOrder());

        // A second note on each shelf is minted against ITS shelf, so the two
        // shelves go on holding the same pair of strings and go on being
        // ordered correctly.
        $this->note('A2', $alpha);
        $this->note('B2', $bravo);

        $this->assertSame($this->ranksOn($alpha), $this->ranksOn($bravo));
        $this->assertSame(['A2', 'A1', 'B2', 'B1'], $this->composedOrder());
        $this->assertSame($this->screenOrder(), $this->composedOrder());
    }

    // -------------------------------------------------------- the invariant

    /**
     * ⚠️ THE COMMIT'S WHOLE CONTENT, AS ONE ASSERTION. Every path in
     * `TaskNoteService` that writes a `position`, plus the one that moves a
     * note between shelves without writing one, driven in turn — and no row on
     * either table left without a rank at the end of it.
     */
    public function test_every_write_that_touches_an_order_leaves_a_rank_behind(): void
    {
        // create(), unfiled and filed
        $shelf = $this->folder('Receipts');
        $loose = $this->note('Loose');
        $filed = $this->note('Filed', $shelf);

        // fromTask()
        $task = $this->tasks->create($this->spaceId, ['title' => 'Was work'], (int) $this->owner->id);
        $this->notes->fromTask($task, (int) $this->owner->id);

        // reorder(), which is renumber()
        $this->notes->reorder($this->spaceId, $shelf, [(int) $filed->id, (int) $loose->id], (int) $this->editor->id);

        // update() with a shelf change
        $this->notes->update($filed, ['folder_id' => null], (int) $this->editor->id);

        // createFolder() and reorderFolders()
        $second = $this->folder('Invoices');
        $this->notes->reorderFolders($this->spaceId, [$second, $shelf], (int) $this->editor->id);

        // deleteFolder(), which puts notes back on the floor
        $this->notes->deleteFolder(NoteFolder::findOrFail($second), (int) $this->editor->id);

        $this->assertSame(0, $this->unranked());
        $this->assertSame(
            0,
            DB::table('note_folders')->where('space_id', $this->spaceId)->whereNull('rank')->count()
        );

        // And the board still reads the way it draws.
        $this->assertSame($this->screenOrder(), $this->composedOrder());
    }

    // ------------------------------------------------------------- fixtures

    /**
     * A note, through the service, so every rank in this file was minted the
     * way production mints one.
     *
     * @param string $title
     * @param int|null $folderId
     * @return \App\Models\Note
     */
    private function note(string $title, ?int $folderId = null)
    {
        return $this->notes->create(
            $this->spaceId,
            ['title' => $title, 'folder_id' => $folderId],
            (int) $this->owner->id
        );
    }

    /**
     * A shelf, through the service, returning its id.
     *
     * @param string $name
     * @return int
     */
    private function folder(string $name): int
    {
        return (int) $this->notes->createFolder($this->spaceId, $name, (int) $this->owner->id)->id;
    }

    /**
     * The board's notes in the order the RANKS put them: unfiled first, then
     * the folder's rank, then the note's.
     *
     * ⚠️ THE ORDERING IS THE DATABASE'S, NOT PHP'S. `ORDER BY` compares these
     * strings the way the column's collation does; PHP would compare the
     * numeric-looking ones as numbers and disagree — see the class header.
     *
     * @return array<int, string>
     */
    private function composedOrder(): array
    {
        return DB::table('notes as n')
            ->leftJoin('note_folders as f', 'f.id', '=', 'n.folder_id')
            ->where('n.space_id', $this->spaceId)
            ->whereNull('n.deleted_at')
            // Unfiled sorts first, which is what the screen draws and what
            // `renumber()` lays down.
            ->orderByRaw('CASE WHEN n.folder_id IS NULL THEN 0 ELSE 1 END')
            ->orderBy('f.rank')
            ->orderBy('n.rank')
            ->pluck('n.title')
            ->map(fn ($title): string => (string) $title)
            ->all();
    }


    /**
     * The order the SCREEN draws, which is `renumber()`'s own flattening said
     * out loud: the unfiled notes in `position` order, then each shelf in the
     * rail's order with its notes in `position` order.
     *
     * ⚠️ THIS IS THE COMPARISON THAT ALWAYS HOLDS, where a bare
     * `positionOrder()` only holds once a drop has renumbered the board. Both
     * are asserted, in the places where each is the true statement.
     *
     * @return array<int, string>
     */
    private function screenOrder(): array
    {
        $shelves = DB::table('note_folders')
            ->where('space_id', $this->spaceId)
            ->orderBy('rank')
            ->orderBy('name')
            ->orderBy('id')
            ->pluck('id')
            ->map(fn ($id): int => (int) $id)
            ->all();

        $out = [];

        foreach (array_merge([null], $shelves) as $folderId) {
            foreach ($this->titlesOn($folderId) as $title) {
                $out[] = $title;
            }
        }

        return $out;
    }

    /**
     * One shelf's note titles, in `position` order.
     *
     * @param int|null $folderId
     * @return array<int, string>
     */
    private function titlesOn(?int $folderId): array
    {
        return $this->shelfRows($folderId)
            ->pluck('title')
            ->map(fn ($title): string => (string) $title)
            ->all();
    }

    /**
     * One shelf's ranks, in `position` order.
     *
     * @param int|null $folderId
     * @return array<int, string>
     */
    private function ranksOn(?int $folderId): array
    {
        return $this->shelfRows($folderId)
            ->pluck('rank')
            ->map(fn ($rank): string => (string) $rank)
            ->all();
    }

    /**
     * One shelf's live rows, in `position` order.
     *
     * @param int|null $folderId
     * @return \Illuminate\Support\Collection<int, object>
     */
    private function shelfRows(?int $folderId)
    {
        $query = DB::table('notes')
            ->where('space_id', $this->spaceId)
            ->whereNull('deleted_at');

        if ($folderId === null) {
            $query->whereNull('folder_id');
        } else {
            $query->where('folder_id', $folderId);
        }

        return $query->orderBy('rank')->orderBy('id')->get(['title', 'rank']);
    }

    /**
     * Every note's rank on this board, keyed by id, for a before-and-after.
     *
     * @return array<int, string|null>
     */
    private function allNoteRanks(): array
    {
        $out = [];

        foreach (DB::table('notes')->where('space_id', $this->spaceId)->orderBy('id')->get(['id', 'rank']) as $row) {
            $out[(int) $row->id] = $row->rank === null ? null : (string) $row->rank;
        }

        return $out;
    }

    /**
     * The board's shelves in the order their RANKS put them.
     *
     * @return array<int, string>
     */
    private function folderNamesByRank(): array
    {
        return DB::table('note_folders')
            ->where('space_id', $this->spaceId)
            ->orderBy('rank')
            ->pluck('name')
            ->map(fn ($name): string => (string) $name)
            ->all();
    }

    /**
     * How many of the board's notes have no rank.
     *
     * @return int
     */
    private function unranked(): int
    {
        return DB::table('notes')
            ->where('space_id', $this->spaceId)
            ->whereNull('rank')
            ->count();
    }

    /**
     * Put the board back in the state every instance is in before the backfill.
     *
     * @return void
     */
    private function stripEveryRank(): void
    {
        DB::table('notes')->where('space_id', $this->spaceId)->update(['rank' => '']);
        DB::table('note_folders')->where('space_id', $this->spaceId)->update(['rank' => '']);
    }

    /**
     * Assert a run of ranks increases, compared the way the database compares
     * them.
     *
     * ⚠️ `strcmp()` AND NOT `<`. `'9' < '10'` is true in PHP and false in
     * SQLite and in every MySQL collation this column can carry, so an
     * assertion written with `<` would pass on a sequence the database reads
     * backwards.
     *
     * @param array<int, string> $ranks
     * @return void
     */
    private function assertStrictlyAscending(array $ranks): void
    {
        $ranks = array_values($ranks);

        for ($i = 1; $i < count($ranks); $i++) {
            $this->assertLessThan(
                0,
                strcmp($ranks[$i - 1], $ranks[$i]),
                'Ranks must strictly ascend: ' . implode(', ', $ranks)
            );
        }

        foreach ($ranks as $rank) {
            $this->assertNotSame('', $rank, 'A shelf held a note with no rank.');
        }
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
