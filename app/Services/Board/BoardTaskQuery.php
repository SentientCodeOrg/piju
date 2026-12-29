<?php

namespace App\Services\Board;

use App\Models\Task;
use App\Services\MineWire;
use App\Services\MyTaskWindow;
use App\Services\Ordering\RankOrder;
use App\Services\Ordering\TextFold;
use App\Services\SpaceFilters;
use App\Services\TaskSort;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Collection as EloquentCollection;
use Illuminate\Support\Collection;

/**
 * One board's cards, whole or one page at a time.
 *
 * ⚠️ **A SECOND QUERY, NOT A PARAMETER ON {@see \App\Services\MyTaskQuery}, AND
 * THAT CLASS SAYS WHY ITSELF.** At `MyTaskQuery.php:182` it calls
 * `->withPlaceOn($personalSpaceIds, $adminId)`, and the comment above it
 * (`:179-181`) states the reason in one line: "`withPlaceOn()`, NOT
 * `inSpace()`. That one is a join, and a join is a filter: it would narrow this
 * page to the reader's own board and drop everything assigned to them
 * elsewhere." Narrowing to ONE board is exactly what a board page wants, so the
 * two differ in the one clause everything else hangs off — and a flag that
 * swapped them would put two orders, two tie-break tails and two cursor
 * vocabularies behind one method.
 *
 * ⚠️ **THE ORDER IS THE BOARD'S OWN RANK, WHICH IS NOT `/mine`'s.** `/mine`
 * arranges rows by the READER's personal board (`mine_links`, falling back to
 * the personal `space_links` row) and has to carry `NULLS LAST` because a row
 * on nobody's personal board projects a NULL rank. Through `inSpace()` there is
 * no such row: the join only matches memberships, and `space_links.rank` is
 * `varchar(255) NOT NULL DEFAULT ''` (`2026_09_01_140000_create_task_schema.php:613`).
 * So the board's tail is a plain `link_rank ASC, tasks.id ASC` — byte for byte
 * `RankOrder::of()->by($query, 'space_links', 'link_rank', 'tasks.id')`, which
 * is what `SpaceController.php:600-604` already runs — and every term of it is
 * NOT NULL, which is what makes the keyset cursor below a total order with no
 * null branch on its last two terms.
 *
 * ⚠️ **AND THE CURSOR IS TIED TO THE ORDER IT WAS MINTED UNDER, INCLUDING
 * WHICH OF THESE TWO QUERIES MINTED IT.** A `/mine` cursor's `link_rank` came
 * out of a correlated subselect over the reader's personal boards; a board
 * cursor's came out of this join. The same `?sort=` therefore means a DIFFERENT
 * expression on the two pages, and a cursor carried across would resume
 * somewhere the other order never puts a row — rows skipped, or repeated, on
 * the tie-break tail. {@see mintCursor()} stamps three things no reader can
 * usefully forge past: the query KIND ({@see CURSOR_KIND}), the board
 * ({@see boardFingerprint()}) and the order (`TaskSort::toParam()`). Anything
 * that does not match all three is no cursor at all — start at the top, exactly
 * as {@see TaskSort::from()} treats an unrecognised `?sort=`.
 *
 * ⚠️ **NO `LIMIT` UNLESS A `$window` IS HANDED IN, AND THAT IS THE OPT-IN.**
 * `/spaces/{space}` is still Blade and still renders the WHOLE board
 * (`SpaceController.php:554-604`), so the unwindowed path here is that query
 * spelled again — same scopes, same relations, same counts, same `ORDER BY` —
 * and {@see \Tests\Tasks\BoardPagingTest} pins the two against each other row
 * for row. Nothing in this class changes what any route answers today.
 *
 * @package App\Services\Board
 */
final class BoardTaskQuery
{
    /**
     * What PHP's `trim()` strips, spelled for `btrim()`.
     *
     * Postgres' `btrim()` strips spaces and nothing else by default, while
     * PHP's `trim()` — which {@see TaskSort} folds through — also strips tab,
     * newline, carriage return and vertical tab. `\0` is left out because a
     * `text` column cannot hold one. Copied from `MyTaskQuery::TRIM_CHARS`,
     * which is private; see {@see keyTerm()} on why the copy rather than a
     * shared constant lifted out of a class `/mine` runs in production.
     */
    private const TRIM_CHARS = "E' \\t\\n\\r\\x0B'";

    /**
     * Which pager minted a cursor, carried inside it.
     *
     * ⚠️ THE CHEAPEST HALF OF "A CURSOR IS MEANINGLESS UNDER ANOTHER ORDER".
     * The board fingerprint below would already refuse a `/mine` cursor by
     * accident — the two hash different things — but by accident is not a
     * property anybody can rely on, and `/mine` may one day hash a space id
     * too. This makes the refusal deliberate and readable in the payload.
     */
    private const CURSOR_KIND = 'board';

    /**
     * What every card and row on a BOARD draws — `SpaceController.php:568-571`'s
     * own list, not `MyTaskQuery::renderRelations()`.
     *
     * ⚠️ THE BOARD'S SET IS STILL SMALLER ON PURPOSE. `/mine` also loads
     * `space`, `parent` and the listed `spaces` because a row there can come
     * from any board and has to say which; every row here came from THIS board
     * and the page already knows which. Loading `/mine`'s set would be three
     * more eager loads per page to render facts the board does not draw — and,
     * the reason it is stated rather than assumed, it would make a row off the
     * bounded path carry attributes a row off the unbounded one does not,
     * which is the one claim this class makes.
     *
     * ⚠️ `followers` WAS IN THAT LIST OF OMISSIONS AND IS NOW LOADED, because
     * a board draws the collaborators column — the one `/mine` had and a board
     * did not. It is loaded HERE as well as in `SpaceController`'s own
     * `->with()` for the reason the paragraph above gives: this list is what
     * the BOUNDED path renders from, and a relation loaded on one path only is
     * a column that fills in on a small board and comes back empty on a board
     * big enough to page — silently, because
     * {@see \App\Services\Mine\TaskWireRow::collaboratorIdsFor()} tests
     * `relationLoaded()` rather than touching the relation, so an unloaded one
     * reads as "nobody" instead of costing a query per row or erroring.
     *
     * ⚠️ ONE LIST, SO THE TWO PATHS CANNOT DRIFT. The unwindowed path eager
     * loads these before the fetch; the bounded one loads the same set after
     * the `LIMIT` ({@see bounded()}).
     *
     * @return array<int, string>
     */
    public static function renderRelations(): array
    {
        return ['labels', 'assignee', 'creator', 'followers'];
    }

    /**
     * The three aggregates a board card draws — `SpaceController.php:573-589`.
     *
     * ⚠️ `is_listed` ON `board_count`, WHICH `MyTaskQuery` DOES NOT ASK. An
     * inherited membership is a sub-task carried along, not a board the card
     * draws on, and the "on N boards" marker means the second.
     *
     * @return array<int|string, string|\Closure>
     */
    public static function renderCounts(): array
    {
        return [
            'subtasks',
            'subtasks as completed_subtasks_count' => fn ($query) => $query->whereNotNull('completed_at'),
            'links as board_count' => fn ($query) => $query->where('is_listed', true),
        ];
    }

    /**
     * This board's top-level cards.
     *
     * @param int $adminId The reader. Scoped through `Task::visibleTo()` like
     *        every other read in this product — `inSpace()` says which board's
     *        cards are wanted, never who may see them.
     * @param int $spaceId The board.
     * @param SpaceFilters|null $filters Nothing filtered when absent.
     * @param MyTaskWindow|null $window One page of the reader's chosen order,
     *        or null for every matching row in board order — which is what
     *        `/spaces/{space}` answers today and what every caller in the tree
     *        passes.
     * @return Collection<int, Task>
     */
    public function tasks(
        int $adminId,
        int $spaceId,
        ?SpaceFilters $filters = null,
        ?MyTaskWindow $window = null
    ): Collection {
        $query = Task::visibleTo($adminId)
            // ⚠️ `inSpace()`, NOT `where('space_id', …)`. A task can be on
            // several boards at once and sits in a different section, at a
            // different place, on each — so which cards this board draws is a
            // question about membership, and the rank comes back off the
            // membership row as `link_rank`.
            ->inSpace($spaceId)
            ->topLevel()
            // ⚠️ DEFERRED PAST THE `LIMIT` ON THE BOUNDED PATH, AND ONLY
            // THERE. These relations are what the CARD draws, not what the
            // ORDER reads: the bounded `ORDER BY` reaches the assignee's and
            // the creator's names through correlated subselects on the row
            // itself, so nothing here decides WHICH rows a page holds. Loading
            // them before the limit is queries over every candidate row to
            // render 258 of them. {@see bounded()} re-loads exactly these, by
            // name, over the page's rows alone.
            ->with($window === null ? self::renderRelations() : [])
            ->withCount(self::renderCounts());

        if ($filters !== null) {
            $filters->apply($query, $adminId);
        }

        if ($window !== null) {
            return $this->bounded($query, $window, $spaceId);
        }

        // ⚠️ `SpaceController.php:600-604`'S OWN ORDER, ASKED THE SAME WAY.
        // Not a hand-written `orderBy('link_rank')`: the two guards have to be
        // one guard, or a board sorts by a column the select did not add — see
        // {@see \App\Models\Task::scopeInSpace()} on the 42809 that is.
        return RankOrder::of()->by($query, 'space_links', 'link_rank', 'tasks.id')->get();
    }

    /**
     * Every sub-task hanging under the rows of ONE page, at any depth.
     *
     * ⚠️ **THIS IS THE ANSWER TO `SpaceController.php:632-660`, WHICH HAS NO
     * BOUND AT ALL.** That fetch is `inSpace($board)->whereNotNull('parent_task_id')`
     * — EVERY sub-task on the board, at every depth, whatever is on screen.
     * Unwindowed that is right and cheap-ish, because every parent IS on
     * screen. Against a PAGE it is not a page: 258 parents out of 5,000 cards
     * would still drag the whole board's children back, and the disclosure
     * rows, `fieldValues`, `blockedIds`, `dependencyLinks` and `mineLabels`
     * are all keyed off that collection, so the page's cost would scale with
     * the BOARD rather than with the page.
     *
     * So a windowed caller walks down from the page instead, one level at a
     * time, exactly as `MyTasksController::descendantsOf()` (`:1466-1535`)
     * does for `/mine`. Bounded by {@see \App\Services\TaskTree::MAX_DEPTH},
     * cycle-safe, and `is_listed`-scoped through `inSpace()` like the rows
     * above them.
     *
     * ⚠️ FETCHED WHOLE AND NARROWED AFTERWARDS, which is the board's own rule
     * (`SpaceController.php:620-631`): `data-subtree-height` and the branch
     * depth need the tree as it really is, and `SpaceFilters::keep()` decides
     * what draws.
     *
     * @param Collection<int, Task> $page The rows one window returned.
     * @param int $adminId
     * @param int $spaceId
     * @return Collection<int, Task> Breadth-first, in board order at each level.
     */
    public function descendantsOf(Collection $page, int $adminId, int $spaceId): Collection
    {
        $frontier = $page->pluck('id')->map(fn ($id): int => (int) $id)->all();
        $found = new Collection();
        $seen = [];
        $depth = 0;

        while ($frontier !== [] && $depth < \App\Services\TaskTree::MAX_DEPTH) {
            // access-checked: visibleTo() scopes it, exactly as the page's own
            // query is scoped.
            $children = RankOrder::of()->by(
                Task::visibleTo($adminId)
                    ->inSpace($spaceId)
                    ->whereIn('parent_task_id', $frontier)
                    ->with(self::renderRelations())
                    ->withCount(['links as board_count' => fn ($query) => $query->where('is_listed', true)]),
                'space_links',
                'link_rank',
                'tasks.id'
            )->get();

            $frontier = [];

            foreach ($children as $child) {
                $id = (int) $child->id;

                // ⚠️ The cycle guard every walk in this product carries. Depth
                // is capped on write, but a ring can still exist in data.
                if (isset($seen[$id])) {
                    continue;
                }

                $seen[$id] = true;
                $found->push($child);
                $frontier[] = $id;
            }

            $depth++;
        }

        return $found;
    }

    /**
     * Whether an order can be pushed into SQL at all.
     *
     * ⚠️ **AN ALLOW-LIST, NOT A DENY-LIST, FOR THE REASON
     * `MyTaskQuery::sqlOrderable()` GIVES AT LENGTH.** Written as "everything
     * except LABEL and `field.*`", a key added to {@see TaskSort::KEYS}
     * tomorrow would arrive here claiming to be expressible, fall through
     * {@see keyTerm()}'s `match` to its `default` arm and order the page by
     * something nobody asked for. Named explicitly, a new key is simply not
     * SQL-orderable until somebody writes its expression: the capped candidate
     * set, which is slower and right.
     *
     * Eight of the ten keys a board offers ({@see TaskSort::OPTIONS}) reduce to
     * one expression over the row. Two do not:
     *
     *  - {@see TaskSort::LABEL} — a task carries several labels and the order is
     *    "the alphabetically first one", a `MIN()` over a many-to-many.
     *  - `field.<id>` — the answer lives in `field_values` and its comparison
     *    depends on the field's TYPE ({@see TaskSort::compareField()}), which
     *    is a per-type expression this query has no vocabulary for. Unlike
     *    `/mine` the id needs no cross-board fold here, so this one is
     *    expressible in principle and simply is not expressed yet.
     *
     * {@see TaskSort::SPACE} and {@see TaskSort::WORKSPACE} are absent
     * deliberately: a board is one board in one workspace, `TaskSort::OPTIONS`
     * never offers them, and a caller that hand-built such a sort would be
     * asking for an order with exactly one value — the capped path answers it
     * correctly and costs nothing to leave out.
     *
     * @param TaskSort $sort
     * @return bool
     */
    public static function sqlOrderable(TaskSort $sort): bool
    {
        $expressible = [
            TaskSort::TITLE,
            TaskSort::DUE,
            TaskSort::PRIORITY,
            TaskSort::ASSIGNEE,
            TaskSort::CREATOR,
            TaskSort::CREATED,
            TaskSort::MODIFIED,
            TaskSort::COMPLETED,
        ];

        foreach ($sort->sorts as $entry) {
            if (!in_array($entry['key'], $expressible, true)) {
                return false;
            }
        }

        return true;
    }

    /**
     * One page of the reader's order, taken in SQL.
     *
     * ⚠️ **THE TIE-BREAK TAIL IS THE WHOLE CORRECTNESS PROBLEM.** The board is
     * fetched in rank order and re-sorted in PHP afterwards
     * (`SpaceController.php:785`), so a bare `LIMIT` bolted onto that query
     * would take the first N by RANK and sort those — a DIFFERENT SET from the
     * first N of the sorted whole, with nothing on the page to say so.
     * {@see orderTerms()} reproduces {@see TaskSort::compare()} term for term:
     * the chosen keys, then the implicit `DUE` ascending that method asks when
     * nobody asked for it, then the rank, then the id.
     *
     * ⚠️ **AND THE TWO PHP-ONLY ORDERS STOP BEING UNBOUNDED WITHOUT BECOMING A
     * PAGE.** LABEL and `field.<id>` come back as the first
     * {@see MineWire::DISPLAY_CAP} rows in the CHEAP board order, for
     * {@see \App\Services\MineWire::pagedOwnAssigned()} to sort and cut in
     * memory — which it already does for `/mine`, keyed on
     * {@see MyTaskWindow::sortedInSql()}. Above 5,000 matching cards those two
     * orders sort an ARBITRARY 5,000 rather than the true first 5,000; below
     * it, which is every board this product has, the answer is exact.
     *
     * @param Builder $query The query as {@see tasks()} built it.
     * @param MyTaskWindow $window
     * @param int $spaceId
     * @return Collection<int, Task>
     */
    private function bounded(Builder $query, MyTaskWindow $window, int $spaceId): Collection
    {
        $sort = $window->sort;
        $sortedInSql = self::sqlOrderable($sort);
        $terms = $sortedInSql ? $this->orderTerms($sort) : [];
        $board = self::boardFingerprint($spaceId);

        foreach ($terms as $term) {
            if ($term['select']) {
                $query->selectRaw($term['sql'] . ' as ' . $term['alias'], $term['bindings']);
            }
        }

        // ⚠️ THE CURSOR IS READ AGAINST THE ORDER IT WAS MINTED UNDER, and
        // against the BOARD and the QUERY KIND too — see the class docblock.
        // {@see cursorValues()} answers null (start at the top) rather than
        // throwing for anything that does not match, because these arrive from
        // URL bars and stale bookmarks.
        $resumeAt = $sortedInSql ? self::cursorValues($window->cursor, $sort, count($terms), $board) : null;

        // How many rows this pager has already handed out, carried by the
        // cursor because nothing else on the server knows: a keyset page has no
        // offset, and the count is what the display cap is measured against.
        $delivered = $resumeAt === null ? 0 : $resumeAt['delivered'];

        if ($resumeAt !== null) {
            $this->applyCursor($query, $terms, $resumeAt['values']);
        }

        if ($sortedInSql) {
            foreach ($terms as $term) {
                $query->orderByRaw(
                    $term['order']
                    . ($term['desc'] ? ' desc' : ' asc')
                    . ($term['nullable'] ? ' nulls last' : '')
                );
            }
        } else {
            RankOrder::of()->by($query, 'space_links', 'link_rank', 'tasks.id');
        }

        // The page, clamped onto the display cap so the sequence lands ON it
        // rather than over it. The two PHP-sorted orders take the cap as their
        // whole limit instead: they are one candidate set, not a sequence.
        $take = $sortedInSql
            ? max(0, min($window->size(), MineWire::DISPLAY_CAP - $delivered))
            : MineWire::DISPLAY_CAP;

        // ⚠️ ONE ROW MORE THAN THE PAGE, AND THAT IS WHAT ANSWERS "IS THERE
        // MORE" — a `COUNT` over the whole matching set is the second full scan
        // a window exists to stop paying. A board whose size is an exact
        // multiple of the page therefore ends on a full page that says it is
        // the last, rather than on a phantom empty one.
        $rows = $query->limit($take + 1)->get();
        $more = $rows->count() > $take;

        /** @var EloquentCollection<int, Task> $page */
        $page = $rows->take($take)->values();

        // The relations for the PAGE's rows, never for the candidates — see the
        // `->with()` this replaces in {@see tasks()}.
        $page->load(self::renderRelations());

        $reached = $delivered + $page->count();

        // ⚠️ THE CAP WITHHOLDS THE CURSOR AND `hasMore` STILL TELLS THE TRUTH.
        // Those two together are what `MineWire::commonProps()` reads as
        // `truncated` — "more exists and no cursor can reach it".
        $atCap = $sortedInSql && $reached >= MineWire::DISPLAY_CAP;

        $window->answer(
            $sortedInSql && $more && !$atCap
                ? self::mintCursor($page->last(), $sort, $terms, $reached, $board)
                : null,
            $more,
            $sortedInSql
        );

        // ⚠️ THE SORT-KEY COLUMNS COME OFF AGAIN THE MOMENT THE CURSOR IS
        // MINTED. They exist to carry the database's own comparison values out
        // of the query and nowhere further: a `Task` reaching a view or a
        // payload carrying `btq_k0` would be an internal serialised at a
        // reader, and — the reason this is not merely tidy — a row off the
        // bounded path would then not be the same row the unbounded path
        // returns, which is the whole claim this class makes.
        foreach ($page as $row) {
            foreach ($terms as $term) {
                if ($term['select']) {
                    $row->offsetUnset((string) $term['alias']);
                }
            }
        }

        return $page;
    }

    /**
     * Every term of the ORDER BY, in the order {@see TaskSort::compare()} asks
     * them — and therefore every term of the keyset cursor, which has to carry
     * a value for each or it cannot say "strictly after".
     *
     * ⚠️ **THE IMPLICIT `DUE` IS A TERM, NOT A NICETY.** `compare()` asks the
     * deadline ascending after the chosen keys whenever DUE was not one of them
     * ("Deadline is the last question when nobody asked it"), so an `ORDER BY`
     * without it agrees with PHP only until two rows tie on the chosen key — at
     * which point the bounded page holds rows the unbounded first page does
     * not. Skipped for MANUAL alone, because {@see TaskSort::sort()} returns the
     * collection untouched there and never reaches `compare()`.
     *
     * ⚠️ **AND THE TAIL IS `comparePlace()`'s, MINUS ITS FIRST TERM.** That
     * comparator asks three things: unplaced last, then the rank, then the id.
     * Through `inSpace()` there is no unplaced row — the join is the placement
     * — so the first term is constant here and a `NULLS LAST` on the rank would
     * be `NULLS LAST` over a NOT NULL column. Two terms, both total when taken
     * together, which is what a keyset cursor needs.
     *
     * ⚠️ **AND THE RANK CARRIES NO `COLLATE`, DELIBERATELY.** Every other text
     * term below carries `COLLATE "C"` because the PHP side is `strcmp()` over
     * a folded value and this cluster's default collation is not a byte order.
     * A rank needs none: `2026_09_01_170000_rank_columns_sort_by_byte.php`
     * already declares `space_links.rank` as `varchar(255) COLLATE "C"`, and
     * `Rank`'s own docblock forbids an explicit one here because it would take
     * the comparison away from the column's own — and `idx_space_links_rank`
     * with it.
     *
     * @param TaskSort $sort
     * @return array<int, array{sql: string, bindings: array<int, mixed>, order: string, alias: string, select: bool, desc: bool, nullable: bool}>
     */
    private function orderTerms(TaskSort $sort): array
    {
        $terms = [];
        $at = 0;

        foreach ($sort->sorts as $entry) {
            $terms[] = $this->keyTerm($entry['key'], $entry['direction'], 'btq_k' . $at++);
        }

        if (!$sort->isManual() && !$sort->has(TaskSort::DUE)) {
            $terms[] = $this->keyTerm(TaskSort::DUE, TaskSort::ASC, 'btq_k' . $at++);
        }

        // ⚠️ THE SAME GUARD {@see \App\Models\Task::scopeInSpace()} PUTS ON THE
        // PROJECTION, because they have to be one guard: without the column the
        // scope adds no `link_rank`, and an `ORDER BY link_rank` over a select
        // that skipped it is a 500 on every board — the exact window a deploy
        // opens between a checkout and its migration.
        if (RankOrder::of()->has('space_links')) {
            $terms[] = [
                // ⚠️ THE JOINED COLUMN WRITTEN OUT, not the alias: a `WHERE`
                // cannot name an output alias, only `ORDER BY` can. Quoted,
                // because Postgres reads a bare `rank` as the built-in
                // ordered-set aggregate and answers 42809 rather than naming a
                // missing column — the trap `scopeInSpace()` records.
                'sql' => 'space_links."' . RankOrder::COLUMN . '"',
                'bindings' => [],
                'order' => 'link_rank',
                'alias' => 'link_rank',
                'select' => false,
                'desc' => false,
                // NOT NULL on the column, and the join is what places the row.
                'nullable' => false,
            ];
        }

        $terms[] = [
            // ⚠️ THE ONLY TOTAL ORDER IN THE LIST. Every rank on a board that
            // nothing has arranged is `''`, so `id` is what makes two fetches
            // of one page agree — and what makes a keyset cursor possible at
            // all, since a cursor over a non-unique key cannot say where in a
            // run of equals it stopped.
            //
            // ⚠️ QUALIFIED. `inSpace()` joins `space_links`, which has an `id`
            // of its own; a bare `id` here is ambiguous.
            'sql' => 'tasks.id',
            'bindings' => [],
            'order' => 'tasks.id',
            'alias' => 'id',
            'select' => false,
            'desc' => false,
            'nullable' => false,
        ];

        return $terms;
    }

    /**
     * One chosen order, as SQL that answers what its comparator answers.
     *
     * ⚠️ **A DELIBERATE COPY OF `MyTaskQuery::keyTerm()`, MINUS TWO ARMS.**
     * That method is private on a class serving `/mine` in production; lifting
     * it into a shared parent or a trait would edit the hot path of the one
     * page in this product that is already paged, for a board that is not yet
     * flipped. The copy is the move this repo makes for exactly this problem —
     * see {@see \Tests\Tasks\BoardWirePropsContractTest}'s own class docblock
     * on copying `props.ts` parsing rather than extracting it. What must not
     * drift is the SEMANTICS, and those are pinned from both ends: `TextFold`
     * is the single spelling of the fold on both sides, and the fixtures below
     * compare a bounded page against the unbounded set.
     *
     * ⚠️ **`COLLATE "C"` ON EVERY TEXT TERM, AND IT IS NOT DECORATION.** The
     * PHP comparators are `strcmp()` over a {@see TextFold::fold()}ed value — a
     * BYTE comparison — and this cluster's default collation is `en_US.utf8`,
     * which is not one: it sorts `Card 100` before `Card 10` before `Card 1`
     * because it ignores punctuation at the first level. Without the collation
     * the bounded page is a different SET from the unbounded sorted one for any
     * title carrying punctuation or an accent.
     *
     * ⚠️ **`CREATED`/`MODIFIED`/`COMPLETED` RUN BACKWARDS, WHICH IS THE
     * COMPARATOR'S OWN INVERSION.** {@see TaskSort::compareStamp()} is
     * `-strcmp()`: `asc` means NEWEST first, because "recently changed" is what
     * a modification order is for. So `asc` compiles to `DESC` here, and it is
     * the only place in this class where the word and the SQL disagree.
     *
     * @param string $key One of {@see TaskSort::KEYS}, LABEL and `field.<id>`
     *        excluded by {@see sqlOrderable()}.
     * @param string $direction TaskSort::ASC or ::DESC.
     * @param string $alias The output name the cursor reads this term back off.
     * @return array{sql: string, bindings: array<int, mixed>, order: string, alias: string, select: bool, desc: bool, nullable: bool}
     */
    private function keyTerm(string $key, string $direction, string $alias): array
    {
        $trim = self::TRIM_CHARS;
        $fold = static fn (string $expression): string => TextFold::sql($expression);
        $person = static fn (string $column): string => '(select ' . $fold(
            "nullif(coalesce(nullif(btrim(u.full_name, {$trim}), ''), btrim(u.username, {$trim})), '')"
        ) . " from users u where u.id = tasks.{$column}) collate \"C\"";

        // [expression, bindings, may be null, runs the other way round]
        [$sql, $bindings, $nullable, $inverted] = match ($key) {
            TaskSort::TITLE => [
                $fold("btrim(coalesce(tasks.title, ''), {$trim})") . ' collate "C"',
                [],
                // `title` is NOT NULL and required on every write, and
                // compareTitle() is the one comparator with no null branch: an
                // empty name sorts FIRST, the truthful place for a nameless
                // task.
                false,
                false,
            ],
            TaskSort::DUE => ['tasks.due_date', [], true, false],
            TaskSort::PRIORITY => [
                // ⚠️ A MISSING PRIORITY IS NOT "MEDIUM" — TaskSort::PRIORITY_RANK
                // puts it after `low`, in BOTH directions, which is `NULL` plus
                // `NULLS LAST`. An unknown string ranks there too, exactly as
                // `PRIORITY_RANK[$priority] ?? count(...)` does.
                'case tasks.priority when ? then 0 when ? then 1 when ? then 2 when ? then 3 else null end',
                [Task::PRIORITY_URGENT, Task::PRIORITY_HIGH, Task::PRIORITY_MEDIUM, Task::PRIORITY_LOW],
                true,
                false,
            ],
            TaskSort::ASSIGNEE => [$person('assigned_to'), [], true, false],
            TaskSort::CREATOR => [$person('created_by'), [], true, false],
            // Truncated to the second because {@see TaskSort::stampKey()}
            // formats `'Y-m-d H:i:s'` — two rows written in the same second are
            // EQUAL to PHP and fall to the tie-break. These columns are
            // `timestamptz(0)` today, so it changes nothing that is stored; it
            // is what the two halves of the comparison actually agree on, and
            // raising the precision one day must not silently make the bounded
            // page a different set from the unbounded one.
            TaskSort::CREATED => ["date_trunc('second', tasks.created_at)", [], true, true],
            TaskSort::MODIFIED => ["date_trunc('second', tasks.updated_at)", [], true, true],
            TaskSort::COMPLETED => ["date_trunc('second', tasks.completed_at)", [], true, true],
            // Unreachable while {@see sqlOrderable()} and this `match` name the
            // same eight keys, which is what makes that method an allow-list.
            // It throws rather than ordering by something plausible, because a
            // page silently in the wrong order is the harder bug of the two by
            // a long way.
            default => throw new \LogicException(
                "BoardTaskQuery::sqlOrderable() admitted the key '{$key}' and BoardTaskQuery::keyTerm() has "
                . 'no expression for it. The two lists have to name the same orders.'
            ),
        };

        $desc = $direction === TaskSort::DESC;

        return [
            'sql' => $sql,
            'bindings' => $bindings,
            'order' => $alias,
            'alias' => $alias,
            'select' => true,
            'desc' => $inverted ? !$desc : $desc,
            'nullable' => $nullable,
        ];
    }

    /**
     * Narrow a bounded query to the rows strictly after the cursor's own.
     *
     * ⚠️ **A LEXICOGRAPHIC OR-CHAIN, NOT A ROW COMPARISON.** `(a, b) > (x, y)`
     * would be the short way and it is wrong here twice over: the terms do not
     * all run the same way — a sequence may ask title ascending and modified
     * descending — and the key terms are nullable under `NULLS LAST`, which no
     * row constructor understands. So each term contributes "after it" OR
     * "equal to it AND the rest", and the rest bottoms out on `tasks.id`.
     *
     * @param Builder $query
     * @param array<int, array<string, mixed>> $terms {@see orderTerms()}.
     * @param array<int, mixed> $values One per term, from the cursor.
     * @return void
     */
    private function applyCursor(Builder $query, array $terms, array $values): void
    {
        [$sql, $bindings] = $this->cursorPredicate($terms, $values, 0);

        // Reachable only if every term of the cursor is null, which the id term
        // cannot be — kept because "no rows are after this one" is a real
        // answer and an unguarded null here would be a page with no WHERE.
        $query->whereRaw($sql ?? '0 = 1', $bindings);
    }

    /**
     * "Strictly after the cursor" from term `$at` down.
     *
     * ⚠️ `NULLS LAST` IS WHY A NULL CURSOR VALUE ENDS THE BRANCH. Under it a
     * NULL is the LAST value, so no row sorts after one: the "after" half of
     * that term is simply absent, and only rows tying on the same NULL can
     * carry the chain further.
     *
     * @param array<int, array<string, mixed>> $terms
     * @param array<int, mixed> $values
     * @param int $at
     * @return array{0: string|null, 1: array<int, mixed>}
     */
    private function cursorPredicate(array $terms, array $values, int $at): array
    {
        /** @var array{sql: string, bindings: array<int, mixed>, desc: bool, nullable: bool} $term */
        $term = $terms[$at];
        $value = $values[$at];
        $nullHere = $term['nullable'] && $value === null;

        [$restSql, $restBindings] = $at === count($terms) - 1
            ? [null, []]
            : $this->cursorPredicate($terms, $values, $at + 1);

        $tail = null;
        $tailBindings = [];

        if ($restSql !== null) {
            $tail = $nullHere
                ? '(' . $term['sql'] . ' is null and ' . $restSql . ')'
                : '(' . $term['sql'] . ' = ? and ' . $restSql . ')';
            $tailBindings = $nullHere
                ? [...$term['bindings'], ...$restBindings]
                : [...$term['bindings'], $value, ...$restBindings];
        }

        if ($nullHere) {
            return [$tail, $tailBindings];
        }

        $after = '(' . $term['sql'] . ($term['desc'] ? ' < ?' : ' > ?');
        $afterBindings = [...$term['bindings'], $value];

        if ($term['nullable']) {
            $after .= ' or ' . $term['sql'] . ' is null';
            $afterBindings = [...$afterBindings, ...$term['bindings']];
        }

        $after .= ')';

        return $tail === null
            ? [$after, $afterBindings]
            : ['(' . $after . ' or ' . $tail . ')', [...$afterBindings, ...$tailBindings]];
    }

    /**
     * The cursor that resumes after one row.
     *
     * ⚠️ **THE VALUES ARE THE DATABASE'S OWN, NOT RECOMPUTED IN PHP.** Every
     * key term is projected as an output column ({@see orderTerms()}), so what
     * the cursor carries is literally what the `ORDER BY` compared — a
     * `lower()`/`btrim()`/`date_trunc()` answer, not PHP's attempt at the same
     * one. The rank and the id are the row's own columns and need no
     * projection.
     *
     * ⚠️ **AND THEY ARE VALUES, NOT AN OFFSET, WHICH IS THE WHOLE POINT.** An
     * offset pager re-slices a set that has moved under it: one card dragged
     * above the cut and every later page repeats a row. This says "the row
     * after THIS position in THIS order" — a row inserted, deleted or dragged
     * elsewhere moves nothing. A row that itself crosses the exact boundary
     * between two fetches is the one case no cursor scheme promises, this one
     * or {@see \App\Services\TaskActivityFeed}'s.
     *
     * ⚠️ **THE ORDER, THE BOARD AND THE PAGER ALL TRAVEL WITH IT** — see the
     * class docblock. The FILTERS deliberately do not: those narrow WHICH rows
     * match, and resuming "after this position in this order" inside a narrower
     * set is the right answer; only a change that re-values the ORDER's own
     * terms invalidates a keyset position.
     *
     * ⚠️ **AND THE ROWS DELIVERED SO FAR TRAVEL WITH IT TOO**, because
     * {@see MineWire::DISPLAY_CAP} could otherwise never be stated on the wire.
     * It is a count, not a proof: a reader who rewrites it pages further
     * through their OWN board, which is the same thing every other value in
     * here can do and the reason none of them is trusted for anything but
     * position.
     *
     * @param Task|null $row The last row of the page just returned.
     * @param TaskSort $sort
     * @param array<int, array<string, mixed>> $terms
     * @param int $delivered Rows handed out through the end of this page.
     * @param string $board {@see boardFingerprint()}.
     * @return string|null
     */
    private static function mintCursor(
        ?Task $row,
        TaskSort $sort,
        array $terms,
        int $delivered,
        string $board
    ): ?string {
        if ($row === null) {
            return null;
        }

        $values = [];

        foreach ($terms as $term) {
            $value = $row->getAttribute((string) $term['alias']);
            $values[] = $value === null ? null : (string) $value;
        }

        $json = json_encode([
            'k' => self::CURSOR_KIND,
            'o' => $sort->toParam(),
            'b' => $board,
            'n' => $delivered,
            'v' => $values,
        ]);

        return $json === false ? null : rtrim(strtr(base64_encode($json), '+/', '-_'), '=');
    }

    /**
     * The board an `ORDER BY` was written against, short enough to ride in a
     * cursor.
     *
     * ⚠️ IT NAMES THE BOARD AND NOTHING ELSE. `/mine`'s equivalent hashes a
     * SET of personal boards because the reader can join or leave a workspace
     * between two fetches; a board page is one board and the id is the whole
     * fact. What it defends is the link somebody pastes: the same `?cursor=`
     * pointed at another board would otherwise resume at a rank that board
     * happens to hold too.
     *
     * @param int $spaceId
     * @return string
     */
    private static function boardFingerprint(int $spaceId): string
    {
        return substr(sha1(self::CURSOR_KIND . ':' . $spaceId), 0, 12);
    }

    /**
     * A cursor read back, or null for "start at the top".
     *
     * ⚠️ NEVER THROWS, AND NEVER TRUSTS. A cursor arrives in a URL, so it is
     * the same class of input as `?sort=` and gets the same treatment
     * {@see TaskSort::from()} gives: anything unreadable, stale, of the wrong
     * length, minted by another pager, under another order or against another
     * board is no cursor at all. The values are bound parameters and the
     * EXPRESSIONS they are compared against come from {@see orderTerms()} —
     * never from the cursor — so a hostile one can move the reader's own page
     * and nothing else.
     *
     * @param string|null $cursor
     * @param TaskSort $sort
     * @param int $terms How many values this order needs.
     * @param string $board {@see boardFingerprint()}.
     * @return array{values: array<int, string|null>, delivered: int}|null
     */
    private static function cursorValues(?string $cursor, TaskSort $sort, int $terms, string $board): ?array
    {
        if ($cursor === null || $cursor === '') {
            return null;
        }

        $raw = base64_decode(strtr($cursor, '-_', '+/'), true);

        if ($raw === false) {
            return null;
        }

        $read = json_decode($raw, true);

        if (!is_array($read)
            || ($read['k'] ?? null) !== self::CURSOR_KIND
            || ($read['o'] ?? null) !== $sort->toParam()
            || ($read['b'] ?? null) !== $board
            || !is_int($read['n'] ?? null)
            || $read['n'] < 0
            || !is_array($read['v'] ?? null)
            || count($read['v']) !== $terms
            || array_keys($read['v']) !== range(0, $terms - 1)
        ) {
            return null;
        }

        $values = [];

        foreach ($read['v'] as $value) {
            if ($value !== null && !is_scalar($value)) {
                return null;
            }

            $values[] = $value === null ? null : (string) $value;
        }

        return ['values' => $values, 'delivered' => (int) $read['n']];
    }
}
