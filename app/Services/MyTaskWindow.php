<?php

namespace App\Services;

/**
 * The bound a caller of {@see MyTaskQuery::tasks()} asks for, and the answer
 * it gets back.
 *
 * ⚠️ THIS OBJECT IS THE WHOLE OF THE OPT-IN. `MyTaskQuery::tasks()` has no
 * `LIMIT` and never has had one; `/mine` is still Blade and still renders the
 * WHOLE set through that method, so a bound applied unconditionally would cut
 * the live page to one page of rows. Handing this object in is the only way to
 * get a bounded page, absence of it is byte-for-byte the query the method has
 * always run, and every caller in the tree today passes nothing.
 *
 * ⚠️ **INPUTS ARE READONLY; THE ANSWER IS WRITTEN BACK ONCE.** Three facts
 * come out of a bounded fetch and only one of them is the rows —
 * {@see nextCursor()}, {@see hasMore()} and {@see sortedInSql()} are the other
 * three — and `tasks()` may not change its return type without changing every
 * caller, which is the one thing this revision must not do. So the request
 * object carries the reply. {@see answer()} refuses a second write, because a
 * window reused across two fetches answering with the first one's cursor is a
 * pager that silently repeats a page.
 *
 * ⚠️ **`sortedInSql()` IS NOT A DETAIL — IT IS WHICH OF TWO CONTRACTS YOU
 * GOT.** Eleven of the twelve orders {@see TaskSort::MINE_OPTIONS} offers are
 * expressible in SQL and come back as exactly the page the reader asked for,
 * already in order, with a keyset cursor for the next one. Two are not
 * ({@see TaskSort::LABEL} and `field.<id>` — see
 * {@see MyTaskQuery::sqlOrderable()}), and those come back as a CANDIDATE SET
 * capped at {@see MineWire::DISPLAY_CAP} in the cheap board order, for the
 * caller to sort with {@see TaskSort::sort()} and then cut to {@see size()}
 * itself. `sortedInSql()` false means "you still have to sort this, and what
 * you are holding is not a page".
 *
 * ⚠️ **AND A CALLER THAT IGNORES `sortedInSql()` SHIPS THE WHOLE CANDIDATE
 * SET.** Measured: 900 own tasks under `?sort=label` with a 258-row window
 * put 900 rows and 177,541 bytes on one response — over the 163 kB budget with
 * a minimal payload, and ~1.4 MB of rows alone at the cap — while that
 * response's own `ceiling` still said 258 and its `hasMore` said false. A
 * `LIMIT` in SQL bounds ten of the twelve orders; the caller bounds the other
 * two or nothing does. {@see \App\Services\MineWire::forView()} is where that
 * now happens, in the reader's own order across both arms.
 *
 * @package App\Services
 */
final class MyTaskWindow
{
    /** Whether {@see answer()} has been called; a second call is a bug. */
    private bool $answered = false;

    /**
     * Where to resume — a string or nothing at all, whatever the URL held.
     * Promoted out of the constructor signature so the guard in there can run;
     * still readonly to every caller.
     */
    public readonly ?string $cursor;

    private ?string $nextCursor = null;

    private bool $hasMore = false;

    private bool $sortedInSql = false;

    /**
     * @param TaskSort $sort The reader's chosen order — the SAME object the
     *        caller would hand {@see TaskSort::sort()}, so the two can never
     *        disagree about what was asked for.
     * @param int $limit How many rows this page holds. Clamped to at least 1:
     *        a window is a request for a page, and a page of nothing is a
     *        caller that meant to pass no window at all.
     * @param mixed $cursor Where to resume, as the PREVIOUS page's
     *        {@see nextCursor()} spelled it. Null starts at the top.
     *        ⚠️ NEVER TRUSTED: it arrives from a URL, and
     *        {@see MyTaskQuery::cursorValues()} answers null — "start at the
     *        top" — for anything it cannot read, exactly as
     *        {@see TaskSort::from()} treats an unrecognised `?sort=`.
     *
     *        ⚠️ AND `mixed`, NOT `?string`, FOR THE REASON THAT PARAGRAPH
     *        ALREADY GIVES. The container contract in
     *        {@see \App\Services\MineWire}'s own docblock builds this object
     *        as `new MyTaskWindow($sort, PAGE_SIZE, $request->query('cursor'))`
     *        — and `Illuminate\Http\Request::query()` returns `array|string|null`,
     *        so `?cursor[]=x` typed into a URL bar was a `TypeError` in this
     *        constructor and a 500 on the page. {@see TaskSort::from()} guards
     *        exactly this shape one line into itself ("A STRING, AND ONLY A
     *        STRING. An array reaches here when somebody writes `?sort[]=due`")
     *        and this constructor, taking the same class of input from the same
     *        request, did not. Anything that is not a string is no cursor:
     *        start at the top.
     */
    public function __construct(
        public readonly TaskSort $sort,
        public readonly int $limit,
        mixed $cursor = null,
    ) {
        $this->cursor = is_string($cursor) && $cursor !== '' ? $cursor : null;
    }

    /**
     * What {@see limit} means once it has been made sane.
     *
     * @return int At least 1.
     */
    public function size(): int
    {
        return max(1, $this->limit);
    }

    /**
     * Record what one bounded fetch found. Called by {@see MyTaskQuery} only.
     *
     * @param string|null $nextCursor Null when this page is the last one.
     * @param bool $hasMore Whether the database held a row past this page.
     * @param bool $sortedInSql Whether the rows are already in the reader's
     *        order, or are a candidate set the caller must still sort.
     * @return void
     */
    public function answer(?string $nextCursor, bool $hasMore, bool $sortedInSql): void
    {
        if ($this->answered) {
            throw new \LogicException(
                'A MyTaskWindow answers one fetch. Build a new one for the next page, or the second '
                . 'page hands back the first page\'s cursor.'
            );
        }

        $this->answered = true;
        $this->nextCursor = $nextCursor;
        $this->hasMore = $hasMore;
        $this->sortedInSql = $sortedInSql;
    }

    /**
     * The cursor that fetches the page AFTER the one just returned.
     *
     * ⚠️ NULL IS "THAT WAS THE LAST PAGE", and it is answered from an
     * over-fetch of one row rather than from a `COUNT` — so a set whose size
     * is an exact multiple of {@see size()} ends on a full page saying it is
     * the last, not on a phantom empty one.
     *
     * ⚠️ ALWAYS NULL WHEN {@see sortedInSql()} IS FALSE. Those two orders are
     * sorted in PHP after the fetch, so a SQL cursor over a SQL order the
     * query never ran would resume in the wrong place. What comes back for
     * them is one capped CANDIDATE SET, not a page:
     * {@see \App\Services\MineWire} cuts it to this window's own
     * {@see size()} and says so, because a response holding
     * {@see \App\Services\MineWire::DISPLAY_CAP} rows is not a page whatever
     * the order.
     *
     * ⚠️ AND NULL AT THE DISPLAY CAP, WHICH IS THE OTHER TIME IT MEANS "NO
     * FURTHER". {@see MyTaskQuery::bounded()} clamps the final page onto
     * {@see \App\Services\MineWire::DISPLAY_CAP} and then withholds the
     * cursor while {@see hasMore()} stays true — the pair
     * `MineWire` reads as `truncated`. Null therefore means "this pager stops
     * here", which is a different sentence from "that was everything", and
     * `hasMore()` is which of the two.
     *
     * @return string|null
     */
    public function nextCursor(): ?string
    {
        return $this->nextCursor;
    }

    /**
     * Whether the database held at least one row past this page.
     *
     * @return bool
     */
    public function hasMore(): bool
    {
        return $this->hasMore;
    }

    /**
     * Whether the rows came back already in the reader's order.
     *
     * False means the caller must still run {@see TaskSort::sort()} over them
     * — and that what it holds is the capped candidate set, not a page.
     *
     * @return bool
     */
    public function sortedInSql(): bool
    {
        return $this->sortedInSql;
    }
}
