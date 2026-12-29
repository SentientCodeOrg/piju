<?php

namespace Tests\Tasks;

use App\Models\Space;
use App\Models\SpaceMember;
use App\Models\User;
use App\Services\Board\BoardTaskQuery;
use App\Services\Board\BoardWireData;
use App\Services\MineWire;
use App\Services\MyTaskWindow;
use App\Services\SpaceFilters;
use App\Services\TaskAccessService;
use App\Services\TaskSort;
use App\Services\TenantProvisioner;
use App\Support\SpacePath;
use App\Support\Tenancy\TenantContext;
use Illuminate\Support\Facades\DB;
use Tests\TestCase;

/**
 * {@see BoardTaskQuery} — the board's own paging query — and the windowed half
 * of {@see BoardWireData}.
 *
 * ⚠️ **WHY A SECOND QUERY EXISTS AT ALL, RESTATED HERE BECAUSE THE TEMPTATION
 * TO COLLAPSE THE TWO IS PERMANENT.** `MyTaskQuery::tasks()` cannot serve a
 * board: at `MyTaskQuery.php:182` it calls `->withPlaceOn(...)` and the comment
 * above it says why — "`withPlaceOn()`, NOT `inSpace()`. That one is a join,
 * and a join is a filter: it would narrow this page to the reader's own board
 * and drop everything assigned to them elsewhere." Narrowing to one board is
 * what a board page WANTS, so the two queries differ in the clause everything
 * else hangs off, and — the part this file exists to pin — they differ in their
 * ORDER: `/mine` arranges by the reader's personal board's rank with `NULLS
 * LAST`, a board by its OWN `space_links.rank`, which is `NOT NULL`. A cursor
 * minted under one is meaningless under the other.
 *
 * ⚠️ **EVERY TEST BELOW SAYS WHAT BREAKS IF IT REGRESSES**, and the seven
 * marked ⛔ were mutation-checked: the code was broken on purpose and the
 * failure recorded verbatim in each one's docblock, because a paging test that
 * passes whether or not the cursor works is the most expensive kind of green
 * there is. Two of those mutations are recorded because they DID NOT fail
 * everything — dropping the `tasks.id` tie-break leaves the ranked fixture
 * green, which is why there is a second, unranked one.
 *
 * ⚠️ **THE ROUTE PAGES NOW, AND HALF THIS FILE ASKS IT RATHER THAN THE
 * SERVICES.** `SpaceController::show()` answered Blade when this was written,
 * so the windowed tests took the controller's view data off the response and
 * handed it back to `BoardWireData::for()` with a window of their own choosing
 * — four rows, two rows, whatever the assertion needed. The method builds the
 * window itself now ({@see MineWire::PAGED_VIEWS}) and answers Inertia, so the
 * page size is the PRODUCT's and the only way to see a second page is a board
 * past it: {@see self::pagedBoard()}, seeded on first use, walked with the
 * cursor spent in the QUERY STRING exactly as the container spends it. The
 * eleven tests that ask {@see BoardTaskQuery} directly are untouched — a
 * keyset cursor's mechanics are the query's, at any page size, and that is the
 * cheapest place to pin them.
 *
 * Run with:
 *   PIJU_TEST_SUFFIX=cursor php vendor/bin/phpunit tests/Tasks/BoardPagingTest.php
 */
final class BoardPagingTest extends TestCase
{
    /** {@see self::pagedBoard()}'s name — one place, so the URL and the row agree. */
    private const PAGED_BOARD = 'Too big for one page';

    /**
     * Comfortably past a page, so that a second page has real rows on it and
     * the two answers are different — sized off the CONSTANT, never a literal.
     */
    private const PAGED_CARDS = MineWire::PAGE_SIZE + 42;

    private User $reader;
    private int $workspace = 0;

    /** Nine ranked cards: rank a00001..a00009, titles "Card 09".."Card 01". */
    private int $boardId = 0;

    /** A board this reader also owns — the leak fixture, and the promoted pair. */
    private int $otherBoardId = 0;

    /** Six cards that share the empty rank every unarranged board has. */
    private int $flatBoardId = 0;

    /** @var array<int, int> The nine board ids, in rank order. */
    private array $ranked = [];

    /** @var array<int, int> The six flat-board ids, in insertion order. */
    private array $flat = [];

    /** @var array<int, int> The other board's top-level ids, in rank order. */
    private array $elsewhere = [];

    private int $firstChild = 0;
    private int $grandchild = 0;
    private int $lastChild = 0;

    /** A sub-task of a card the `?assignee=` filter drops — a promoted row. */
    private int $promotedChild = 0;

    /**
     * {@see self::pagedBoard()}'s board — seeded on first use, because most of
     * this file never needs {@see self::PAGED_CARDS} rows.
     */
    private int $pagedBoardId = 0;

    /** @var array<int, int> Its top-level ids, in rank order. */
    private array $paged = [];

    private int $pagedFirstChild = 0;
    private int $pagedGrandchild = 0;
    private int $pagedLastChild = 0;
    private int $pagedEpic = 0;
    private int $pagedPromoted = 0;

    private int $rank = 0;

    protected function setUp(): void
    {
        parent::setUp();

        // SeedTasksDemoSpace runs on every authenticated GET and would give the
        // reader a demo board nobody asked this fixture to seed.
        $this->withoutMiddleware(\App\Http\Middleware\SeedTasksDemoSpace::class);

        $readerId = (int) DB::connection('pgsql_provisioning')->table('users')->insertGetId([
            'username' => 'boardpaging_reader',
            'email' => 'boardpaging.reader@example.test',
            'full_name' => 'Board Paging Reader',
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        $provisioner = new TenantProvisioner();
        $this->workspace = $provisioner->workspace('Board Paging Org', ownerId: $readerId);

        $this->reader = User::findOrFail($readerId);

        TenantContext::apply([$this->workspace], $this->workspace);

        $this->boardId = $this->createBoard('Marketing site');
        $this->otherBoardId = $this->createBoard('Operations');
        $this->flatBoardId = $this->createBoard('Nobody arranged this');

        $this->seedWork();

        app(TaskAccessService::class)->flush();
    }

    // ─────────────────────────────────────────────────────────────────────
    // The parity anchor: unwindowed, this query IS the board's own fetch.
    // ─────────────────────────────────────────────────────────────────────

    /**
     * ⚠️ THE CLAIM EVERY OTHER TEST HERE RESTS ON. `BoardTaskQuery` unwindowed
     * must be `SpaceController.php:554-604` spelled again — the same scopes,
     * the same rows, the same order — or the "bounded page is a subsequence of
     * the unbounded set" property below is a claim about a set nothing draws.
     *
     * ⚠️ AND THE FLIP GAVE IT A BETTER ANCHOR THAN IT HAD. The controller used
     * to hand its own fetch to Blade and this test read that array off the
     * response; now it hands it to `BoardWireData`, which for
     * {@see MineWire::PAGED_VIEWS} re-fetches through `BoardTaskQuery` itself
     * — so comparing the LIST response against `BoardTaskQuery` would be
     * comparing the class to itself. `timeline` is NOT in `PAGED_VIEWS`
     * (`b4917889`), so the timeline response is still the controller's OWN
     * unwindowed fetch, and it is what the class is held against here. The
     * list response is compared too: on a board this far short of a page the
     * windowed path and the unwindowed one must agree row for row, and the day
     * they stop is the day a flipped board shows different cards from the
     * chart beside it.
     *
     * **Regression:** a scope, a count or an `ORDER BY` term drifting between
     * the controller and this class. The symptom in production would be a
     * flipped board showing different cards, in a different order, from the
     * Blade one it replaced — with every other suite green.
     */
    public function test_the_unwindowed_query_is_the_boards_own_fetch_row_for_row(): void
    {
        // No `?` beyond the view, so the request carries no filter at all and
        // `null` below is the filter the controller itself resolved.
        $timeline = $this->props('timeline');
        $list = $this->props('list');

        $mine = app(BoardTaskQuery::class)->tasks(
            (int) $this->reader->id,
            $this->boardId,
            null,
            null
        );

        $this->assertSame(
            $this->ranked,
            $this->rowIds($timeline),
            'the controller did not return the nine cards in rank order — the fixture is wrong, not the code.'
        );
        $this->assertSame(
            $this->rowIds($timeline),
            $this->ids($mine),
            'BoardTaskQuery unwindowed must return exactly what SpaceController::show() fetches for the '
            . 'view it does NOT window, in that order.'
        );
        $this->assertSame(
            $this->rowIds($timeline),
            $this->rowIds($list),
            'the windowed view and the unwindowed one disagree on a board of nine cards — a page that '
            . 'cannot even be reached is already cutting or re-ordering.'
        );
    }

    // ─────────────────────────────────────────────────────────────────────
    // The page, the cursor and the last page.
    // ─────────────────────────────────────────────────────────────────────

    /**
     * A page smaller than the board says so, and hands back a cursor that
     * actually moves.
     *
     * **Regression:** `hasMore` computed from a `COUNT` that was never run, or
     * a cursor minted from a row the page did not end on. The symptom is an
     * infinite scroll that either stops one page early (rows unreachable) or
     * never stops.
     */
    public function test_a_page_smaller_than_the_board_reports_more_and_a_usable_cursor(): void
    {
        $window = new MyTaskWindow(TaskSort::from(null, TaskSort::OPTIONS), 4);

        $page = app(BoardTaskQuery::class)->tasks((int) $this->reader->id, $this->boardId, null, $window);

        $this->assertSame(array_slice($this->ranked, 0, 4), $this->ids($page));
        $this->assertTrue($window->hasMore(), 'nine cards do not fit in a page of four.');
        $this->assertNotNull($window->nextCursor(), 'a page with more behind it must hand back a cursor.');
        $this->assertTrue($window->sortedInSql(), 'the board order is expressible in SQL and must be taken there.');

        $next = new MyTaskWindow(TaskSort::from(null, TaskSort::OPTIONS), 4, $window->nextCursor());
        $second = app(BoardTaskQuery::class)->tasks((int) $this->reader->id, $this->boardId, null, $next);

        $this->assertSame(
            array_slice($this->ranked, 4, 4),
            $this->ids($second),
            'the cursor must resume at the row after the one it was minted on.'
        );
    }

    /**
     * ⛔ The whole board, walked four at a time: every card exactly once, in
     * the board's own order, ending on a page that says it is the last.
     *
     * ⚠️ **MUTATION-CHECKED — `BoardTaskQuery::cursorPredicate()`'s `> ?`
     * changed to `>= ?` (and `< ?` to `<= ?`).** Recorded verbatim:
     *
     *     paging must visit every card exactly once, in the board's own order
     *     — a duplicate is a row drawn twice and a gap is a row nobody can
     *     reach.
     *     Failed asserting that two arrays are identical.
     *     --- Expected  +++ Actual
     *          3 => 4,
     *     -    4 => 5,  5 => 6,  6 => 7,  7 => 8,  8 => 9,
     *     +    4 => 4,  5 => 5,  6 => 6,  7 => 7,  8 => 7,  9 => 8,  10 => 9,
     *
     * Eleven rows out of nine cards: each page re-serving the row its cursor
     * was minted on.
     *
     * **Regression:** any change to the keyset predicate, to the `ORDER BY`
     * terms, or to which row the cursor is minted from.
     */
    public function test_following_the_cursor_walks_the_whole_board_exactly_once(): void
    {
        $pages = $this->walk($this->boardId, TaskSort::from(null, TaskSort::OPTIONS), 4);

        $seen = array_merge(...array_column($pages, 'ids'));

        $this->assertSame(
            $this->ranked,
            $seen,
            'paging must visit every card exactly once, in the board\'s own order — a duplicate is a row '
            . 'drawn twice and a gap is a row nobody can reach.'
        );
        $this->assertSame([4, 4, 1], array_map('count', array_column($pages, 'ids')));
        $this->assertSame([true, true, false], array_column($pages, 'hasMore'));
        $this->assertNull(
            $pages[2]['cursor'],
            'the last page hands back no cursor: null is "that was everything" and hasMore false says which.'
        );
    }

    /**
     * A board whose size is an exact multiple of the page ends on a FULL page
     * that says it is the last — not on a phantom empty one.
     *
     * **Regression:** answering `hasMore` from `count($page) === $limit`
     * instead of from the over-fetch of one row. The symptom is one extra
     * round trip per list, forever, and a visible empty "loading" frame.
     */
    public function test_a_board_that_divides_evenly_ends_on_a_full_page(): void
    {
        $pages = $this->walk($this->flatBoardId, TaskSort::from(null, TaskSort::OPTIONS), 3);

        $this->assertSame([3, 3], array_map('count', array_column($pages, 'ids')));
        $this->assertSame([true, false], array_column($pages, 'hasMore'));
        $this->assertSame($this->flat, array_merge(...array_column($pages, 'ids')));
    }

    /**
     * ⛔ Six cards that all carry the empty rank — the state every board is in
     * before anybody drags anything — page correctly, because `tasks.id` is the
     * last term of the order and of the cursor.
     *
     * ⚠️ **MUTATION-CHECKED — the `tasks.id` term deleted from
     * `BoardTaskQuery::orderTerms()`.** Measured: the RANKED fixture above
     * stays GREEN without it (nine distinct ranks are already a total order),
     * which is exactly why this second fixture exists. Recorded verbatim:
     *
     *     an unarranged board is a run of equal ranks: without tasks.id the
     *     cursor cannot say where in that run it stopped.
     *     Failed asserting that two arrays are identical.
     *     --- Expected  +++ Actual
     *      Array &0 [
     *          0 => 17,  1 => 18,
     *     -    2 => 19,  3 => 20,  4 => 21,  5 => 22,
     *      ]
     *
     * Page two came back EMPTY — `rank > ''` is false for every row — so four
     * of the six cards are unreachable by any cursor.
     *
     * **Regression:** anyone "simplifying" the tie-break tail on the grounds
     * that a rank is unique. It is not: `space_links.rank` defaults to `''`.
     */
    public function test_an_unarranged_board_still_pages_because_the_id_breaks_the_tie(): void
    {
        $pages = $this->walk($this->flatBoardId, TaskSort::from(null, TaskSort::OPTIONS), 2);

        $this->assertSame(
            $this->flat,
            array_merge(...array_column($pages, 'ids')),
            'an unarranged board is a run of equal ranks: without tasks.id the cursor cannot say where in '
            . 'that run it stopped.'
        );
    }

    // ─────────────────────────────────────────────────────────────────────
    // Stability.
    // ─────────────────────────────────────────────────────────────────────

    /**
     * ⛔ The classic paging defect: a card inserted ABOVE the cut between two
     * requests must not shift the second page.
     *
     * ⚠️ **AND IT IS STABLE, WHICH AN OFFSET PAGER IS NOT.** `LIMIT 4 OFFSET 4`
     * over a set that grew by one row at the top re-serves the last row of page
     * one at the top of page two. A keyset cursor says "the row after THIS
     * position in THIS order", so a row inserted, deleted or dragged anywhere
     * else moves nothing.
     *
     * ⚠️ **THE ONE THING IT DOES NOT PROMISE, STATED PLAINLY:** a row that
     * itself crosses the cut between two fetches — dragged from below the
     * cursor to above it, or the cursor row itself re-ranked — is seen twice or
     * not at all. No cursor scheme in this product promises otherwise
     * (`MyTaskQuery::mintCursor()` and `TaskActivityFeed` say the same), and
     * the alternative is a snapshot the server would have to hold between
     * requests.
     *
     * ⚠️ **MUTATION-CHECKED — `applyCursor()` in `bounded()` replaced by
     * `$query->offset($delivered)`, which is the same pager written the way it
     * is usually written.** Recorded verbatim:
     *
     *     a card inserted above the cut must not push page two down: that is
     *     the difference between a cursor and an offset.
     *     Failed asserting that two arrays are identical.
     *     --- Expected  +++ Actual
     *      Array &0 [
     *     -    0 => 5,  1 => 6,  2 => 7,  3 => 8,
     *     +    0 => 4,  1 => 5,  2 => 6,  3 => 7,
     *      ]
     *
     * Card 4 served twice and card 9 pushed off the end: the whole board
     * shifted by the one insertion.
     */
    public function test_a_cursor_is_stable_when_a_card_is_inserted_above_it(): void
    {
        $sort = TaskSort::from(null, TaskSort::OPTIONS);

        $first = new MyTaskWindow($sort, 4);
        $page = app(BoardTaskQuery::class)->tasks((int) $this->reader->id, $this->boardId, null, $first);

        $this->assertSame(array_slice($this->ranked, 0, 4), $this->ids($page));

        // A card dragged to the very top of the board, between the two
        // requests: rank `a00000` sorts ahead of every existing one.
        TenantContext::actIn($this->workspace);
        $intruder = $this->createTask($this->boardId, ['title' => 'Card 00 arrived late']);
        $this->linkHome($intruder, $this->boardId, 'a00000');

        $second = new MyTaskWindow($sort, 4, $first->nextCursor());
        $rows = app(BoardTaskQuery::class)->tasks((int) $this->reader->id, $this->boardId, null, $second);

        $this->assertSame(
            array_slice($this->ranked, 4, 4),
            $this->ids($rows),
            'a card inserted above the cut must not push page two down: that is the difference between a '
            . 'cursor and an offset.'
        );
        $this->assertNotContains(
            $intruder,
            $this->ids($rows),
            'the new card belongs above the cursor and is simply not on any page after it — which is the '
            . 'honest answer, not a bug.'
        );
    }

    // ─────────────────────────────────────────────────────────────────────
    // Boards do not leak into each other.
    // ─────────────────────────────────────────────────────────────────────

    /**
     * ⛔ Two boards, one reader who owns both: a page of one must never hold a
     * row of the other, on any page.
     *
     * **Regression:** `inSpace()` degraded to a `where('space_id', …)` (a card
     * LINKED onto this board would vanish and a card homed here but unlinked
     * would appear), or the join's `is_listed` dropped. Both are silent: the
     * page still renders, with the wrong cards on it.
     *
     * ⚠️ **MUTATION-CHECKED — `->inSpace($spaceId)` replaced by
     * `->withPlaceOn($spaceId)`, which is precisely the mistake this class
     * exists to avoid: a correlated subselect PROJECTS a place, it does not
     * NARROW to one.** Page two errors outright, because the tie-break's
     * `space_links."rank"` is only resolvable under the join:
     *
     *     SQLSTATE[42P01]: Undefined table: 7 ERROR: missing FROM-clause entry
     *     for table "space_links"
     *
     * The UNWINDOWED parity test above is where the same mutation shows the
     * leak itself, silently and in full:
     *
     *     BoardTaskQuery unwindowed must return exactly what
     *     SpaceController::show() fetches, in that order.
     *     --- Expected  +++ Actual
     *          8 => 9,
     *     +    9 => 13, 10 => 14 … 19 => 24,
     *
     * Eleven cards from the other two boards — every row the reader can see
     * anywhere — on a page that claims to be one board's.
     */
    public function test_one_boards_pages_never_hold_another_boards_cards(): void
    {
        foreach ([1, 2, 4, 9] as $size) {
            $seen = array_merge(...array_column(
                $this->walk($this->boardId, TaskSort::from(null, TaskSort::OPTIONS), $size),
                'ids'
            ));

            $this->assertSame(
                $this->ranked,
                $seen,
                "a page of {$size} over the marketing board must hold that board's cards and only those."
            );

            foreach ($this->elsewhere as $foreign) {
                $this->assertNotContains($foreign, $seen, 'a card from the other board reached this page.');
            }
        }

        $other = array_merge(...array_column(
            $this->walk($this->otherBoardId, TaskSort::from(null, TaskSort::OPTIONS), 3),
            'ids'
        ));

        $this->assertSame($this->elsewhere, $other, 'and the other board answers with its own cards.');
    }

    /**
     * ⛔ A cursor minted on one board is no cursor on another — it starts at
     * the top rather than resuming at a rank the second board happens to hold
     * too.
     *
     * ⚠️ **MUTATION-CHECKED — the `($read['b'] ?? null) !== $board` clause
     * deleted from `cursorValues()`.** Recorded verbatim:
     *
     *     a cursor carries the board it was minted against; pointed at another
     *     board it must start at the top, not resume at a rank that board
     *     happens to hold too.
     *     Failed asserting that two arrays are identical.
     *     --- Expected  +++ Actual
     *      Array &0 [
     *     -    0 => 13,  1 => 14,  2 => 15,  3 => 16,
     *     +    0 => 14,  1 => 15,  2 => 16,
     *      ]
     *
     * The marketing board's `a00002` was obeyed on the operations board, whose
     * first card carries the very same rank: one card silently skipped.
     *
     * **Regression:** the fingerprint dropped, or made a function of something
     * two boards can share.
     */
    public function test_a_cursor_from_another_board_is_refused_rather_than_obeyed(): void
    {
        $sort = TaskSort::from(null, TaskSort::OPTIONS);

        $mine = new MyTaskWindow($sort, 2);
        app(BoardTaskQuery::class)->tasks((int) $this->reader->id, $this->boardId, null, $mine);
        $this->assertNotNull($mine->nextCursor());

        $elsewhere = new MyTaskWindow($sort, 10, $mine->nextCursor());
        $rows = app(BoardTaskQuery::class)->tasks((int) $this->reader->id, $this->otherBoardId, null, $elsewhere);

        $this->assertSame(
            $this->elsewhere,
            $this->ids($rows),
            'a cursor carries the board it was minted against; pointed at another board it must start at '
            . 'the top, not resume at a rank that board happens to hold too.'
        );
    }

    /**
     * And a cursor minted under one ORDER is no cursor under another: the
     * board's manual order compares a rank, `?sort=title` compares a folded
     * title, and reading one as the other would page through nonsense without
     * erroring.
     *
     * **Regression:** the order dropped from the cursor payload, or compared
     * against something other than `TaskSort::toParam()`.
     */
    public function test_a_cursor_from_another_order_is_refused_rather_than_obeyed(): void
    {
        $manual = new MyTaskWindow(TaskSort::from(null, TaskSort::OPTIONS), 4);
        app(BoardTaskQuery::class)->tasks((int) $this->reader->id, $this->boardId, null, $manual);

        $byTitle = TaskSort::from(TaskSort::TITLE, TaskSort::OPTIONS);
        $window = new MyTaskWindow($byTitle, 4, $manual->nextCursor());
        $rows = app(BoardTaskQuery::class)->tasks((int) $this->reader->id, $this->boardId, null, $window);

        $this->assertSame(
            array_slice(array_reverse($this->ranked), 0, 4),
            $this->ids($rows),
            'a cursor minted under the manual order must be ignored under ?sort=title — start at the top.'
        );
    }

    // ─────────────────────────────────────────────────────────────────────
    // A chosen order, taken in SQL — and the two that cannot be.
    // ─────────────────────────────────────────────────────────────────────

    /**
     * `?sort=title` pages in TITLE order, which on this fixture is the exact
     * reverse of the rank order — so a page that had quietly fallen back to the
     * board's own arrangement would be visibly wrong rather than plausibly
     * wrong.
     *
     * **Regression:** the chosen keys missing from the `ORDER BY` (a `LIMIT`
     * over rank order re-sorted in PHP is a DIFFERENT SET from the first N of
     * the sorted whole), or the implicit `DUE` tie-break dropped so the two
     * halves of the comparison stop agreeing.
     */
    public function test_a_chosen_order_is_taken_in_sql_and_pages_in_that_order(): void
    {
        $sort = TaskSort::from(TaskSort::TITLE, TaskSort::OPTIONS);
        $pages = $this->walk($this->boardId, $sort, 4);

        $this->assertSame(
            array_reverse($this->ranked),
            array_merge(...array_column($pages, 'ids')),
            '"Card 01".."Card 09" ascending is this fixture\'s rank order reversed: a page still in rank '
            . 'order means the chosen key never reached the ORDER BY.'
        );
        $this->assertSame([true, true, false], array_column($pages, 'hasMore'));
    }

    /**
     * The two orders SQL cannot express come back as a CAPPED CANDIDATE SET,
     * not as a page — `sortedInSql()` false, no cursor — which is the contract
     * {@see \App\Services\MineWire::pagedOwnAssigned()} already implements for
     * `/mine` and therefore gets for a board for free.
     *
     * **Regression:** `sqlOrderable()` turned into a deny-list. A twelfth key
     * would then claim to be expressible, fall through `keyTerm()`'s `match`,
     * and order the page by whatever the default arm said — silently, because
     * the rows would still be rows.
     */
    public function test_a_label_order_is_a_candidate_set_and_says_so(): void
    {
        $sort = TaskSort::from(TaskSort::LABEL, TaskSort::OPTIONS);
        $window = new MyTaskWindow($sort, 4);

        $rows = app(BoardTaskQuery::class)->tasks((int) $this->reader->id, $this->boardId, null, $window);

        $this->assertFalse($window->sortedInSql(), 'a label order is a MIN() over a many-to-many, not a column.');
        $this->assertNull($window->nextCursor(), 'a SQL cursor over an order SQL never ran would resume nowhere.');
        $this->assertFalse($window->hasMore(), 'nine cards are well under the display cap.');
        $this->assertSame(
            $this->ranked,
            $this->ids($rows),
            'the candidate set comes back in the cheap board order for the caller to sort and cut.'
        );
    }

    /**
     * The bounded sub-task walk a flipped controller is meant to call in place
     * of `SpaceController.php:632-660`.
     *
     * ⚠️ IT IS NOT WIRED TO ANYTHING YET, AND THAT IS WHY IT IS TESTED HERE.
     * The unbounded fetch lives in a controller this piece of work may not
     * touch; shipping the replacement untested would leave the flip reaching
     * for a method nothing had ever run.
     *
     * **Regression:** the walk stopping at one level (a tree with its branches
     * missing, which is exactly what the controller's own comment refuses), or
     * losing its `inSpace()` scope and dragging in sub-tasks from other boards.
     */
    public function test_the_bounded_subtask_walk_follows_the_page_and_stops_there(): void
    {
        $readerId = (int) $this->reader->id;
        $query = app(BoardTaskQuery::class);

        $window = new MyTaskWindow(TaskSort::from(null, TaskSort::OPTIONS), 4);
        $page = $query->tasks($readerId, $this->boardId, null, $window);

        $under = $this->ids($query->descendantsOf($page, $readerId, $this->boardId));

        sort($under);
        $expected = [$this->firstChild, $this->grandchild];
        sort($expected);

        $this->assertSame(
            $expected,
            $under,
            'the walk must follow the page DOWN — one level would lose the grandchild, and the whole '
            . 'board would pull in a branch the page does not carry.'
        );
        $this->assertNotContains($this->lastChild, $under, 'the last card is not on this page.');

        // And over the whole board it is the board's whole tree, which is what
        // an unwindowed caller still gets.
        $whole = $this->ids($query->descendantsOf(
            $query->tasks($readerId, $this->boardId, null, null),
            $readerId,
            $this->boardId
        ));

        sort($whole);
        $all = [$this->firstChild, $this->grandchild, $this->lastChild];
        sort($all);

        $this->assertSame($all, $whole);
    }

    // ─────────────────────────────────────────────────────────────────────
    // BoardWireData: the windowed path beside the unwindowed one.
    // ─────────────────────────────────────────────────────────────────────

    /**
     * A board that fits in one page says so, rather than claiming a page it
     * never cut.
     *
     * ⚠️ RE-PREMISED AT THE FLIP. It used to assert the UNWINDOWED path — the
     * live `/spaces/{space}` was Blade and shipped its whole set, so "a bound
     * applied unconditionally would cut the live page" was the regression.
     * `SpaceController::show()` builds a window for `list` and `board` now, so
     * the board IS bounded and the honest answer on a nine-card board is
     * "bounded, and the bound was never reached". That distinction is exactly
     * what `MyTaskWindow::wholeSetInHand()` exists to say, and `total` is where
     * it says it: an integer here, `null` the moment a cursor is minted.
     *
     * **Regression:** `hasMore` or `total` computed from the page's length
     * rather than from the over-fetch — a board of exactly `PAGE_SIZE` cards
     * would then claim a second page that has nothing on it.
     */
    public function test_a_board_inside_one_page_is_bounded_and_says_the_bound_was_never_reached(): void
    {
        $props = $this->props('list');

        $this->assertNull($props['cursor']);
        $this->assertFalse($props['hasMore']);
        $this->assertFalse($props['truncated']);
        $this->assertSame(9, count($props['tasks']));
        $this->assertSame(count($props['tasks']), $props['total']);
        $this->assertSame(
            MineWire::PAGE_SIZE,
            $props['ceiling'],
            'the ceiling is the window\'s own size, and the controller\'s window is PAGE_SIZE.'
        );
        $this->assertSame(
            MineWire::DISPLAY_CAP,
            $props['displayCap'],
            'the cap the container stops drawing at is the constant, on every board.'
        );
        // ⚠️ `fetchMoreOnly` IS A LIST OF PROP NAMES, NOT A FLAG — it is what
        // the container puts in a partial visit's `only:` when it scrolls, so
        // a board must ship exactly the list `MineWire` derives for the view
        // being drawn. A board sending `/mine`'s list would fetch more of the
        // wrong keys and merge them onto this page.
        $this->assertSame(
            MineWire::fetchMoreOnly('list'),
            $props['fetchMoreOnly'],
            'the keys the container asks for when it scrolls must be the ones MineWire derives for this view.'
        );
        $this->assertContains('tasks', $props['fetchMoreOnly'], 'a fetch-more that does not fetch rows fetches nothing.');
    }

    /**
     * ⛔ And the windowed path beside it, THROUGH THE ROUTE: one page of rows,
     * an honest `hasMore`, and a cursor the next request can spend.
     *
     * ⚠️ THE PAGE SIZE IS THE PRODUCT'S NOW. This used to hand `forView()` a
     * `new MyTaskWindow($sort, 4)` of its own and read what came back; the
     * controller builds the window, so the only way to see a second page is a
     * board past {@see MineWire::PAGE_SIZE} — {@see self::pagedBoard()}. What
     * that buys is that the CURSOR IS SPENT THE WAY THE CONTAINER SPENDS IT,
     * in the query string, through `SpaceController::show()`'s own
     * `$request->query('cursor')`, rather than by handing an object back to
     * the service that minted it.
     *
     * **Regression:** `BoardWireData` taking the window and then not passing it
     * on — or passing a DIFFERENT window — which produces a response whose rows
     * are one page and whose `cursor`/`hasMore`/`total` describe the whole
     * board. `MineWire` reports `MyTaskWindow`'s answer verbatim and recomputes
     * neither.
     */
    public function test_a_windowed_response_carries_one_page_and_a_cursor_that_moves(): void
    {
        $first = $this->props('list', '', $this->pagedBoard(), self::PAGED_BOARD);

        $this->assertSame(
            array_slice($this->paged, 0, MineWire::PAGE_SIZE),
            $this->rowIds($first),
            'the first page must be the board\'s own first PAGE_SIZE rows, in the board\'s own rank order.'
        );
        $this->assertTrue($first['hasMore'], 'there are more cards than one page holds.');
        $this->assertIsString($first['cursor']);
        $this->assertNotSame('', $first['cursor']);
        $this->assertSame(
            MineWire::PAGE_SIZE,
            $first['ceiling'],
            'the ceiling is the window\'s own size once there is one.'
        );
        $this->assertNull(
            $first['total'],
            'a windowed response never counted the whole set and must not claim to have — '
            . 'MyTaskWindow::wholeSetInHand() is false the moment a cursor is minted.'
        );

        // ⚠️ SPENT AS THE CONTAINER SPENDS IT: in the URL.
        $second = $this->props(
            'list',
            '&cursor=' . urlencode((string) $first['cursor']),
            $this->pagedBoard(),
            self::PAGED_BOARD
        );

        $this->assertSame(
            [],
            array_intersect($this->rowIds($first), $this->rowIds($second)),
            'a page that repeats a row is a cursor minted on the wrong row — the drawer, the row menu and '
            . 'every count key off `data-task-id`.'
        );
        $this->assertFalse($second['hasMore'], 'the leftovers fit on one more page.');
        $this->assertNull($second['cursor']);
    }

    /**
     * ⛔ A promoted sub-task rides on the LAST page, exactly once — and this
     * test exists to pin a STATED LIMITATION rather than a design.
     *
     * ⚠️ **A PROMOTED ROW CANNOT BE PAGED, AND SAYING SO IS THE POINT.** It is
     * a sub-task standing where a top-level row stands; the controller BLANKS
     * its `link_rank` (`SpaceController.php:715-729`) because its index among
     * its siblings is not a place on this board. So it is not in
     * `BoardTaskQuery`'s query at all and has no rank a keyset cursor could
     * resume at. Merging the set into every page repeats every promoted row on
     * every page; dropping it loses rows the filter kept. The last page is the
     * only answer that draws each exactly once, and it agrees with the manual
     * order, where a rank-less row sorts last by construction
     * ({@see \App\Services\TaskSort::comparePlace()}).
     *
     * ⚠️ **WHAT IT COSTS, PLAINLY:** under a NON-manual order the comparator
     * seats these rows among the LAST page's rows rather than at their place in
     * the whole set, so a promoted row can appear later in a paged list than it
     * does in the unpaged one. Never twice, and never missing.
     *
     * ⚠️ **MUTATION-CHECKED IN BOTH DIRECTIONS**, because the gate is one
     * boolean and both of its wrong values are plausible. With
     * `$keepPromoted = true` — merge on every page:
     *
     *     a promoted row must be drawn exactly once across the whole sequence:
     *     `data-task-id` is what the drawer, the row menu and every count key
     *     off.
     *     Failed asserting that 2 is identical to 1.
     *
     * With the gate inverted (`$keepPromoted = $window->hasMore()`), the row is
     * lost instead, which is the silent half:
     *
     *     and it belongs on the LAST page — the only one it can be on without
     *     being repeated or lost.
     *     Failed asserting that an array contains 18.
     */
    public function test_a_promoted_row_rides_on_the_last_page_and_only_there(): void
    {
        $board = $this->pagedBoard();
        $query = '&assignee=' . (int) $this->reader->id;

        // ⚠️ THE WALK IS THE ROUTE'S NOW, IN PAGES OF `PAGE_SIZE`. It used to
        // hand `BoardWireData::for()` a two-row window per iteration; the
        // controller owns the window, so the fixture is a board past the
        // constant and the cursor is spent in the URL.
        $pages = [];
        $cursor = null;

        for ($guard = 0; $guard < 10; $guard++) {
            $props = $this->props(
                'list',
                $query . ($cursor === null ? '' : '&cursor=' . urlencode($cursor)),
                $board,
                self::PAGED_BOARD
            );

            $pages[] = [
                'ids' => $this->rowIds($props),
                'promotedIds' => array_map('intval', array_keys($props['promotedIds'] ?? [])),
            ];

            $cursor = $props['cursor'];

            if ($cursor === null) {
                break;
            }
        }

        $this->assertGreaterThan(
            1,
            count($pages),
            'the fixture did not page at all — everything below would be asserted over a single response.'
        );
        $this->assertNotSame(
            0,
            $this->pagedPromoted,
            'the fixture built no promoted row — everything below would pass over an empty collection.'
        );

        $seen = array_merge(...array_column($pages, 'ids'));

        $this->assertSame(
            1,
            count(array_keys($seen, $this->pagedPromoted, true)),
            'a promoted row must be drawn exactly once across the whole sequence: `data-task-id` is what '
            . 'the drawer, the row menu and every count key off.'
        );
        $this->assertContains(
            $this->pagedPromoted,
            end($pages)['ids'],
            'and it belongs on the LAST page — the only one it can be on without being repeated or lost.'
        );
        $this->assertSame(
            [],
            $pages[0]['promotedIds'],
            'an earlier page must not claim it either: promotedIds is what keeps a row out of the drag and '
            . 'out of a section\'s slots.'
        );
        $this->assertSame(
            [$this->pagedPromoted],
            end($pages)['promotedIds'],
            'the last page names it, or the row is drawn as an ordinary card and can be dragged into a '
            . 'section it has no place in.'
        );
        $this->assertNotContains(
            $this->pagedEpic,
            $seen,
            'the parent does not match the filter and must appear on no page — without that the child '
            . 'would have somewhere to hang and nothing would be promoted.'
        );
    }

    /**
     * ⛔ A page's sub-task trees hold the page's own branches and nobody
     * else's.
     *
     * ⚠️ **THIS IS THE THIRD FINDING, AND IT IS NOT ABOUT PAGING.**
     * `SpaceController.php:632-660` fetches EVERY sub-task on the board at ANY
     * depth, unfiltered by what is on screen — right while every parent is on
     * screen, and not a page when only some are. Left whole, page one of a
     * 5,000-card board would ship `subtasksByParent` entries for parents it
     * does not carry: rows drawn under nothing, counted by nothing, paid for
     * on every page.
     *
     * ⚠️ **MUTATION-CHECKED — the two `self::prunedTo(...)` lines in
     * `BoardWireData::paged()` replaced by the map exactly as handed in.**
     * Recorded verbatim:
     *
     *     the last card is on page three; its branch must not ride on page one.
     *     Failed asserting that an array does not have the key 9.
     *
     * **Regression:** the prune dropped, or keyed on something other than the
     * page's own roots. Note what this does NOT fix: the controller still
     * FETCHES the whole tree. {@see BoardTaskQuery::descendantsOf()} is the
     * bounded walk the later flip should call in its place.
     */
    public function test_a_page_carries_only_its_own_branches(): void
    {
        $board = $this->pagedBoard();

        $first = $this->props('list', '', $board, self::PAGED_BOARD);

        $this->assertArrayHasKey(
            (string) $this->paged[0],
            $first['allSubtasksByParent'],
            'the first card is on page one and its branch must come with it.'
        );
        // ⚠️ THE GRANDCHILD'S LEVEL IS READ OFF `subtreeHeights`, NOT OFF
        // `allSubtasksByParent`, AND THAT IS THE WIRE'S OWN SHAPE RATHER THAN
        // A WEAKENING. This used to assert `$data['allSubtasksByParent']` —
        // `BoardWireData::for()`'s OUTPUT, before `MineWire` ever saw it —
        // where a second level really is a key. On the WIRE it never is:
        // `MineWire::subtaskStructures()` drops every entry whose parent is
        // not one of this response's kept TOP-LEVEL ids, so a grandchild's own
        // level is absent at any depth past one BY DESIGN
        // (`MineWire.php:4262-4270`). What still proves the prune walked DOWN
        // is `subtreeHeights`, which `subtreeHeightsFor()` computes over the
        // RAW tree it was handed: a prune that stopped at the first level
        // would hand over a one-deep branch and this height would be 1.
        $this->assertSame(
            2,
            $first['subtreeHeights'][(string) $this->paged[0]] ?? null,
            'the first card\'s branch is child-then-grandchild, two deep. A height of 1 is a prune that '
            . 'stopped at the page\'s own roots instead of walking down from them, and the indent guard '
            . 'would then light on a row the endpoint refuses with a 422.'
        );
        $this->assertArrayNotHasKey(
            (string) $this->paged[self::PAGED_CARDS - 1],
            $first['allSubtasksByParent'],
            'the last card is on the second page; its branch must not ride on the first.'
        );
        $this->assertArrayNotHasKey((string) $this->paged[self::PAGED_CARDS - 1], $first['subtasksByParent']);

        // ⚠️ AND THE SECOND PAGE CARRIES IT, which is the half that says the
        // branch was PRUNED rather than lost. A prune that dropped both would
        // pass every assertion above.
        $second = $this->props(
            'list',
            '&cursor=' . urlencode((string) $first['cursor']),
            $board,
            self::PAGED_BOARD
        );

        $this->assertArrayHasKey(
            (string) $this->paged[self::PAGED_CARDS - 1],
            $second['allSubtasksByParent'],
            'the last card is on this page and its branch must come with it.'
        );
        $this->assertArrayNotHasKey(
            (string) $this->paged[0],
            $second['allSubtasksByParent'],
            'and the first card\'s branch, which rode on page one, must not ride again.'
        );

        // ⚠️ AND A BOARD THAT NEVER REACHES THE BOUND PRUNES NOTHING — the
        // original's "the unwindowed path is unchanged: the whole board's
        // tree", asked where "whole" is still unambiguous. There is no
        // unwindowed path left to compare against on the paged board (every
        // view carries at least `MineWire::PAGE_SIZE` as a ceiling), so the
        // nine-card board answers it: both ends of it, on one response.
        $small = $this->props('list');

        $this->assertArrayHasKey(
            (string) $this->ranked[0],
            $small['allSubtasksByParent'],
            'a board far short of a page must carry every branch it has.'
        );
        $this->assertArrayHasKey(
            (string) $this->ranked[8],
            $small['allSubtasksByParent'],
            'including the LAST card\'s — a prune firing on a window that was never reached would drop it.'
        );
    }

    /**
     * A window without a reader is refused rather than silently answered with
     * an empty board.
     *
     * **Regression:** defaulting `$adminId` to `0`. `Task::visibleTo(0)`
     * resolves no memberships, so the page would come back empty, `hasMore`
     * false and `total: 0` — a board that looks deleted, with no error
     * anywhere.
     *
     * ⚠️ THE ONE TEST IN THIS FILE THAT CANNOT GO THROUGH THE ROUTE, AND IT
     * NEVER COULD. `SpaceController::show()` passes `$this->adminId()`
     * unconditionally, so no request can reach this guard — it is a service's
     * refusal to be called wrong by a FUTURE caller. It used to take its input
     * from a render only because a render was where the 59-key array came
     * from; the flip consumes that array inside the method, so the input here
     * is now the two values the guard is about and nothing else.
     *
     * ⚠️ AND THE MESSAGE IS ASSERTED. `for()` throws the SAME exception class
     * for a missing `space` (`BoardWireData.php:155`), and that branch is
     * reached FIRST — so a two-key input with no board would satisfy
     * `expectException()` while never reaching the reader check at all.
     */
    public function test_a_window_without_a_reader_is_refused(): void
    {
        $this->expectException(\InvalidArgumentException::class);
        $this->expectExceptionMessage('needs the reader\'s id to take a window');

        BoardWireData::for(
            ['space' => Space::findOrFail($this->boardId)],
            new MyTaskWindow(TaskSort::from(null, TaskSort::OPTIONS), 4),
            null
        );
    }

    // ─────────────────────────────────────────────────────────────────────
    // Helpers.
    // ─────────────────────────────────────────────────────────────────────

    /**
     * Every page of one board, in order, until the cursor runs out.
     *
     * @return array<int, array{ids: array<int, int>, hasMore: bool, cursor: string|null}>
     */
    private function walk(int $spaceId, TaskSort $sort, int $size, ?SpaceFilters $filters = null): array
    {
        $pages = [];
        $cursor = null;

        // A pager that cannot terminate is the failure this whole file is
        // about; bound the loop so it fails as an assertion rather than as a
        // suite that never ends.
        for ($guard = 0; $guard < 40; $guard++) {
            $window = new MyTaskWindow($sort, $size, $cursor);
            $rows = app(BoardTaskQuery::class)->tasks((int) $this->reader->id, $spaceId, $filters, $window);

            $pages[] = [
                'ids' => $this->ids($rows),
                'hasMore' => $window->hasMore(),
                'cursor' => $window->nextCursor(),
            ];

            $cursor = $window->nextCursor();

            if ($cursor === null) {
                return $pages;
            }
        }

        $this->fail('the pager never handed back a null cursor — it does not terminate.');
    }

    /**
     * @param iterable<object> $rows
     * @return array<int, int>
     */
    private function ids(iterable $rows): array
    {
        $ids = [];

        foreach ($rows as $row) {
            $ids[] = (int) $row->id;
        }

        return $ids;
    }

    /**
     * `GET /spaces/{space}?view=…` and the props Inertia really sent.
     *
     * ⚠️ IT USED TO RETURN THE BLADE VIEW DATA — `SpaceController::show()`'s
     * array, which was `BoardWireData::for()`'s documented INPUT, so this file
     * could hand it back to the adapter with a window of its own choosing and
     * watch what came out. The method calls the adapter itself now and answers
     * Inertia, so what comes back here is the adapter's OUTPUT: a real page,
     * cut by the real {@see MineWire::PAGE_SIZE}, with the real `cursor`,
     * `hasMore`, `total`, `truncated`, `ceiling` and `displayCap` on it. Every
     * test below that used to synthesise a four-row window now walks a board
     * seeded past that constant instead ({@see self::pagedBoard()}).
     *
     * @return array<string, mixed>
     */
    private function props(
        string $view,
        string $query = '',
        ?int $spaceId = null,
        string $name = 'Marketing site'
    ): array {
        $url = SpacePath::for($spaceId ?? $this->boardId, $name) . '?view=' . $view . $query;

        $response = $this->actingAs($this->reader)->get($url);
        $response->assertOk();

        $this->assertSame(
            'App/Mine',
            $response->inertiaPage()['component'] ?? null,
            "GET {$url} did not answer the shared work screen."
        );

        $props = $response->inertiaProps();
        $this->assertIsArray($props, "GET {$url} carried no props.");
        $this->assertSame($view, $props['view'] ?? null, "GET {$url} resolved elsewhere.");

        return $props;
    }

    /**
     * The ids on a response's `tasks`, in the order the response carries them.
     *
     * @param array<string, mixed> $props
     * @return array<int, int>
     */
    private function rowIds(array $props): array
    {
        $this->assertIsArray($props['tasks'] ?? null, 'the response carries no `tasks` at all.');

        return array_map(static fn (array $row): int => (int) $row['id'], $props['tasks']);
    }

    /**
     * A board seeded past {@see MineWire::PAGE_SIZE}, so that the ROUTE really
     * pages — built on first use and kept, because eleven of the tests in this
     * file never touch it and two bulk inserts per test would be paid for
     * nothing.
     *
     * ⚠️ THE PAGE SIZE IS THE PRODUCT'S NOW, NOT THE TEST'S. Every windowed
     * assertion here used to pass `new MyTaskWindow($sort, 4)` and read what
     * came back; the controller builds the window, so a page is
     * {@see MineWire::PAGE_SIZE} rows and the only way to see a second one is
     * to have more cards than that. The fixture is therefore sized off the
     * constant rather than off a literal — a changed `PAGE_SIZE` moves the
     * boundary and nothing here has to be edited.
     */
    private function pagedBoard(): int
    {
        if ($this->pagedBoardId !== 0) {
            return $this->pagedBoardId;
        }

        TenantContext::actIn($this->workspace);

        $this->pagedBoardId = $this->createBoard(self::PAGED_BOARD);

        $readerId = (int) $this->reader->id;
        $now = now();
        $rows = [];

        // ⚠️ EVERY CARD IS THE READER'S, so `?assignee=<reader>` narrows
        // NOTHING away and the promoted pair below is the only thing the
        // filter changes — otherwise the promoted assertion would be reading a
        // page boundary the filter moved rather than the one paging made.
        for ($at = 0; $at < self::PAGED_CARDS; $at++) {
            $rows[] = [
                'space_id' => $this->pagedBoardId,
                'title' => sprintf('Paged %04d', $at),
                'client_token' => sprintf('bp-paged-%d-%s', $at, uniqid('', true)),
                'description' => null,
                'type' => 'task',
                'priority' => 'medium',
                'due_date' => null,
                'start_date' => null,
                'assigned_to' => $readerId,
                'created_by' => $readerId,
                'updated_by' => $readerId,
                'created_at' => $now,
                'updated_at' => $now,
            ];
        }

        $tokens = array_column($rows, 'client_token');

        foreach (array_chunk($rows, 500) as $chunk) {
            DB::table('tasks')->insert($chunk);
        }

        $byToken = DB::table('tasks')
            ->whereIn('client_token', $tokens)
            ->pluck('id', 'client_token');

        $links = [];

        foreach ($tokens as $at => $token) {
            $id = (int) $byToken[$token];
            $this->paged[] = $id;
            $links[] = [
                'task_id' => $id,
                'space_id' => $this->pagedBoardId,
                'section_id' => null,
                'rank' => sprintf('p%06d', $at),
                'is_home' => true,
                'is_listed' => true,
                'linked_at' => $now,
                'linked_by' => $readerId,
            ];
        }

        foreach (array_chunk($links, 500) as $chunk) {
            DB::table('space_links')->insert($chunk);
        }

        // A branch under the FIRST card and one under the LAST, which straddle
        // the page boundary — page one must carry the first branch and not the
        // last.
        $this->pagedFirstChild = $this->createTask($this->pagedBoardId, [
            'title' => 'The first paged card\'s child',
            'parent_task_id' => $this->paged[0],
            'assigned_to' => $readerId,
        ]);
        $this->linkHome($this->pagedFirstChild, $this->pagedBoardId, 'q000001');

        $this->pagedGrandchild = $this->createTask($this->pagedBoardId, [
            'title' => 'And its own child',
            'parent_task_id' => $this->pagedFirstChild,
            'assigned_to' => $readerId,
        ]);
        $this->linkHome($this->pagedGrandchild, $this->pagedBoardId, 'q000002');

        $this->pagedLastChild = $this->createTask($this->pagedBoardId, [
            'title' => 'The last paged card\'s child',
            'parent_task_id' => $this->paged[self::PAGED_CARDS - 1],
            'assigned_to' => $readerId,
        ]);
        $this->linkHome($this->pagedLastChild, $this->pagedBoardId, 'q000003');

        // ⚠️ THE PROMOTED PAIR, RANKED LAST AMONG THE ROOTS so that the parent
        // the filter drops is on the final page either way — what the
        // assertion is about is where the CHILD lands, and a parent straddling
        // the boundary would make that harder to read for no gain.
        $epic = $this->createTask($this->pagedBoardId, ['title' => 'Somebody else\'s epic']);
        $this->linkHome($epic, $this->pagedBoardId, 'z000001');
        $this->pagedEpic = $epic;

        $this->pagedPromoted = $this->createTask($this->pagedBoardId, [
            'title' => 'The bit that is mine',
            'assigned_to' => $readerId,
            'parent_task_id' => $epic,
        ]);
        $this->linkHome($this->pagedPromoted, $this->pagedBoardId, 'z000002');

        app(TaskAccessService::class)->flush();

        return $this->pagedBoardId;
    }

    private function seedWork(): void
    {
        TenantContext::actIn($this->workspace);

        // Nine cards whose TITLE order is the exact reverse of their RANK
        // order, so a page that quietly fell back to the board's arrangement
        // under `?sort=title` is visibly wrong rather than plausibly wrong.
        for ($at = 1; $at <= 9; $at++) {
            $id = $this->createTask($this->boardId, [
                'title' => sprintf('Card %02d', 10 - $at),
            ]);
            $this->linkHome($id, $this->boardId, sprintf('a%05d', $at));
            $this->ranked[] = $id;
        }

        // A branch under the FIRST card, two deep, and one under the LAST —
        // page one must carry the first and not the last.
        $this->firstChild = $this->createTask($this->boardId, [
            'title' => 'The first card\'s child',
            'parent_task_id' => $this->ranked[0],
        ]);
        $this->linkHome($this->firstChild, $this->boardId, 'b00001');

        $this->grandchild = $this->createTask($this->boardId, [
            'title' => 'And its own child',
            'parent_task_id' => $this->firstChild,
        ]);
        $this->linkHome($this->grandchild, $this->boardId, 'b00002');

        $this->lastChild = $this->createTask($this->boardId, [
            'title' => 'The last card\'s child',
            'parent_task_id' => $this->ranked[8],
        ]);
        $this->linkHome($this->lastChild, $this->boardId, 'b00003');

        // ⚠️ ASSIGNED TO THE READER, which is what lets `?assignee=` narrow
        // this board without emptying it — the one filter under which
        // `PromotedSubtasks::among()` promotes anything at all.
        for ($at = 1; $at <= 4; $at++) {
            $id = $this->createTask($this->otherBoardId, [
                'title' => sprintf('Ops %02d', $at),
                'assigned_to' => (int) $this->reader->id,
            ]);
            $this->linkHome($id, $this->otherBoardId, sprintf('a%05d', $at));
            $this->elsewhere[] = $id;
        }

        // ⚠️ THE PROMOTED PAIR. A parent the filter DROPS with a child it
        // KEEPS: the child then has nowhere to hang and stands as a row of its
        // own — `PromotedSubtasks::among()`'s one rule.
        $epic = $this->createTask($this->otherBoardId, ['title' => 'Somebody else\'s epic']);
        $this->linkHome($epic, $this->otherBoardId, 'a00005');
        $this->elsewhere[] = $epic;

        $this->promotedChild = $this->createTask($this->otherBoardId, [
            'title' => 'The bit that is mine',
            'assigned_to' => (int) $this->reader->id,
            'parent_task_id' => $epic,
        ]);
        $this->linkHome($this->promotedChild, $this->otherBoardId, 'b00009');

        // ⚠️ THE EMPTY RANK, WHICH IS WHAT A BOARD NOBODY HAS ARRANGED HOLDS —
        // `space_links.rank` is `NOT NULL DEFAULT ''`. Six rows tying on it is
        // what makes `tasks.id` load-bearing rather than decorative.
        for ($at = 1; $at <= 6; $at++) {
            $id = $this->createTask($this->flatBoardId, ['title' => sprintf('Unranked %02d', $at)]);
            $this->linkHome($id, $this->flatBoardId, '');
            $this->flat[] = $id;
        }
    }

    private function createBoard(string $name): int
    {
        $boardId = (int) DB::table('spaces')->insertGetId([
            'name' => $name,
            'visibility' => Space::VISIBILITY_PRIVATE,
            'owner_user_id' => (int) $this->reader->id,
            'created_by' => (int) $this->reader->id,
            'updated_by' => (int) $this->reader->id,
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        DB::table('space_members')->insert([
            'space_id' => $boardId,
            'user_id' => (int) $this->reader->id,
            'role' => SpaceMember::ROLE_OWNER,
            'created_by' => (int) $this->reader->id,
            'created_at' => now(),
        ]);

        return $boardId;
    }

    /**
     * @param array<string, mixed> $overrides
     */
    private function createTask(int $spaceId, array $overrides = []): int
    {
        $token = 'bp-task-' . uniqid('', true);

        return (int) DB::table('tasks')->insertGetId(array_merge([
            'space_id' => $spaceId,
            'title' => 'Board paging task ' . $token,
            'client_token' => $token,
            'description' => null,
            'type' => 'task',
            'priority' => 'medium',
            'due_date' => null,
            'start_date' => null,
            'assigned_to' => null,
            'created_by' => (int) $this->reader->id,
            'updated_by' => (int) $this->reader->id,
            'created_at' => now(),
            'updated_at' => now(),
        ], $overrides));
    }

    private function linkHome(int $taskId, int $spaceId, string $rank): void
    {
        $this->rank++;

        DB::table('space_links')->insert([
            'task_id' => $taskId,
            'space_id' => $spaceId,
            'section_id' => null,
            'rank' => $rank,
            'is_home' => true,
            'is_listed' => true,
            'linked_at' => now(),
            'linked_by' => (int) $this->reader->id,
        ]);
    }
}
