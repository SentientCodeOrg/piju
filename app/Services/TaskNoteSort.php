<?php

namespace App\Services;

use App\Contracts\HostDirectory;
use App\Models\NoteFolder;
use App\Services\Ordering\RankOrder;
use App\Services\Ordering\TextFold;

/**
 * What order a board's notes are listed in.
 *
 * ⚠️ ONE CHOICE, NOT A SEQUENCE, which is where this parts company with
 * {@see TaskSort}. A board's cards carry five facts a team argues about the
 * order of — deadline, then priority, then who — and that is why the board's
 * picker builds a stack. A note carries a name, two dates and one person; "by
 * name, then by author" is not a sentence anybody has said, and a stack here
 * would be machinery in front of a list of six links.
 *
 * ⚠️ MANUAL IS THE DEFAULT AND MANUAL IS NOT AN ORDERING — the rule TaskSort
 * states, and it applies here for the same reason: `position` is what dragging
 * writes, everything else is a VIEW of it, so the screen must turn dragging off
 * while one is in force or a dropped note is given a place nobody can see.
 * Manual is the empty string, so an untouched board keeps a bare URL.
 *
 * ⚠️ IN SQL, NOT IN PHP, which is the other divergence from TaskSort — and it
 * is pagination that forces it. That class orders a board rendered whole, where
 * a comparator over models already in memory is the cheaper answer; this one
 * decides which twenty-five rows page three holds, and a page cannot be
 * computed from rows the query did not return.
 *
 * ⚠️ AND THE ARRANGED ORDER IS **COMPOSED** SINCE PHASE 3 STAGE 4. A note's
 * `rank` is scoped to its SHELF — that is the whole reason the phase was worth
 * paying for, because a board-wide number means moving one shelf renumbers
 * every note on the board — so `ORDER BY task_notes.rank` on its own is wrong
 * by construction and would interleave the shelves. The reading order is
 * *(unfiled first, then the folder's rank, then the note's rank)*, which is
 * what {@see self::apply()}'s MANUAL case builds and what
 * {@see TaskNoteService::folders()} draws the headings in.
 *
 * Nearly pure: a key in, a builder decorated. The one thing it now asks the
 * world is whether these two tables have a `rank` column at all — see
 * {@see \App\Services\Ordering\RankOrder}, which memoises the answer
 * on a container singleton. No request, no state of its own.
 *
 * @package App\Services
 */
final class TaskNoteSort
{
    /** The order the team arranged, which is what dragging writes. */
    public const MANUAL = '';

    /** By the note's own name, A→Z. */
    public const NAME = 'name';

    /** And Z→A, which is the one thing a single-choice picker must not make
     *  people hunt for: a reversed alphabet is a different question. */
    public const NAME_DESC = 'name_desc';

    /** Most recently written first. */
    public const ADDED = 'added';

    /** And the oldest first, which is how a runbook written in order reads. */
    public const OLDEST = 'oldest';

    /** Most recently edited first — what the list did before there was a
     *  choice, and still the answer to "what changed while I was away". */
    public const EDITED = 'edited';

    /** By who touched it last, A→Z. Nobody sorts last: a note whose editor
     *  closed their account is not somebody called "". */
    public const AUTHOR = 'author';

    /**
     * Every order this screen offers, in the order the picker lists them.
     */
    public const OPTIONS = [
        self::MANUAL,
        self::NAME,
        self::NAME_DESC,
        self::ADDED,
        self::OLDEST,
        self::EDITED,
        self::AUTHOR,
    ];

    /**
     * @param string $key One of OPTIONS.
     */
    private function __construct(public readonly string $key)
    {
    }

    /**
     * The order a query string asked for.
     *
     * ⚠️ AN UNKNOWN KEY IS THE ARRANGED ORDER, not an error. A stale link or a
     * typo should land the reader on the board as the team arranged it, which
     * is the same rule `?view=` follows two files away.
     *
     * @param mixed $raw
     * @return self
     */
    public static function from(mixed $raw): self
    {
        $key = is_string($raw) ? $raw : self::MANUAL;

        return new self(in_array($key, self::OPTIONS, true) ? $key : self::MANUAL);
    }

    /**
     * Whether this is the order the team put the notes in.
     *
     * The screens ask this to decide whether dragging is offered.
     *
     * @return bool
     */
    public function isManual(): bool
    {
        return $this->key === self::MANUAL;
    }

    /**
     * The `?nsort=` value, or '' for the arranged order.
     *
     * @return string
     */
    public function toQuery(): string
    {
        return $this->key;
    }

    /**
     * Order a note query by this.
     *
     * ⚠️ EVERY ORDER ENDS WITH `id`, so a page boundary cannot fall inside a
     * tie. Two notes edited in the same second would otherwise be free to swap
     * between page one and page two, and the reader would see one of them
     * twice and the other never.
     *
     * ⚠️ THE AUTHOR ORDER JOINS, and it is a LEFT join: a note whose editor has
     * closed their account still has to appear. `orderByRaw` with a null test
     * in front keeps those at the bottom, because nobody is not a name.
     *
     * ⚠️ AND THE ARRANGED ORDER IS THE COMPOSED ONE — {@see self::arranged()},
     * which is where the interesting paragraph lives.
     *
     * @param \Illuminate\Database\Eloquent\Builder $query
     * @return \Illuminate\Database\Eloquent\Builder
     */
    public function apply($query)
    {
        switch ($this->key) {
            case self::NAME:
                return $query->orderBy('notes.title')->orderBy('notes.id');

            case self::NAME_DESC:
                return $query->orderByDesc('notes.title')->orderBy('notes.id');

            case self::ADDED:
                return $query->orderByDesc('notes.created_at')->orderByDesc('notes.id');

            case self::OLDEST:
                return $query->orderBy('notes.created_at')->orderBy('notes.id');

            case self::EDITED:
                return $query->orderByDesc('notes.updated_at')->orderByDesc('notes.id');

            case self::AUTHOR:
                // ⚠️ THE ONLY PLACE IN THE PRODUCT THAT JOINS THE HOST'S PEOPLE.
                // Ordering by the editor's name has to happen in SQL — a fetch
                // would mean loading every note in the space to sort it — so
                // the host names the table and the two columns its display name
                // falls through, and this COALESCEs them in the host's own
                // order rather than inventing one.
                $people = app(HostDirectory::class)->joinable();

                return $query
                    ->leftJoin(
                        $people['table'] . ' as note_editor',
                        'note_editor.' . $people['id'],
                        '=',
                        'notes.updated_by'
                    )
                    // ⚠️ THE SELECT IS RESTATED because a join otherwise drags
                    // the joined primary key into the row and Eloquent hydrates
                    // the note with somebody else's.
                    ->select('notes.*')
                    ->orderByRaw('CASE WHEN note_editor.' . $people['id'] . ' IS NULL THEN 1 ELSE 0 END')
                    // ⚠️ SINGLE QUOTES INSIDE THE SQL. Double quotes are an
                    // IDENTIFIER in SQLite and in MySQL's ANSI mode, so `""`
                    // is an empty column name rather than an empty string.
                    //
                    // ⚠️ THE COLUMN NAMES ARE THE HOST'S, NOT A REQUEST'S. They
                    // come from joinable(), which is code, and never from
                    // anything a reader can type — this is the one raw fragment
                    // in the product built out of interpolated identifiers.
                    //
                    // ⚠️ AND THE FOLD IS SPELLED BY {@see TextFold::sql()},
                    // which emits exactly this `lower(...)`. Nothing here
                    // compares the result in PHP, so there is no second case
                    // table to disagree with — but a bare `LOWER(` in the
                    // product is the shape that hid eight silent misses before
                    // {@see \Tests\Feature\TheTwoFoldsAreOneFoldTest}, and
                    // the guard is only worth having with no exceptions in it.
                    ->orderByRaw(
                        TextFold::sql(
                            'COALESCE(note_editor.' . $people['name']
                            . ', note_editor.' . $people['fallback'] . ", '')"
                        )
                    )
                    ->orderBy('notes.id');

            case self::MANUAL:
            default:
                return $this->arranged($query);
        }
    }

    /**
     * The order the team arranged, composed out of two ranks.
     *
     * ⚠️ **A NOTE'S RANK IS SCOPED TO ITS SHELF, SO IT NEVER MEANS ANYTHING ON
     * ITS OWN.** Two notes on two different shelves hold ranks minted against
     * two different sets of neighbours, and comparing them is comparing two
     * answers to two different questions — `ORDER BY task_notes.rank` alone
     * interleaves the shelves and would look right on any board that has only
     * one. The reading order is three terms, and each has a job:
     *
     *  1. **The folder's rank**, correlated off `task_notes.folder_id`. NULL —
     *     which is what an unfiled note and a note pointing at a shelf that is
     *     no longer there both produce — sorts FIRST on both drivers, which is
     *     exactly where {@see TaskNoteService::groupRows()} draws them: unfiled
     *     leads the page, and anything not on a listed shelf is unfiled.
     *  2. **The note's own rank**, which now decides only among the notes on
     *     one shelf, which is the only comparison it was ever a claim about.
     *  3. **`position`, then `id`** — the order this method had before stage 4,
     *     kept underneath as the tie-break for the same belt-and-braces reason
     *     everything else in the product keeps it.
     *
     * ⚠️ **AND THIS IS THE ORDER THE SCREEN DRAWS, WHICH THE FLAT `position`
     * ONLY AGREES WITH AFTER A RENUMBER.** `TaskNoteService::renumber()` walks
     * the whole board with one counter — unfiled, then each shelf in the
     * shelves' own order — so `task_notes.position` is that same composition
     * flattened into an integer, and it goes stale the moment a shelf moves or
     * a note is created on the last shelf. The composed order above is right
     * immediately in both cases. That is an improvement rather than a
     * disagreement, and it is why the ordering test asserts the RENDERED order
     * rather than the numbers behind it.
     *
     * ⚠️ **A CORRELATED SUBSELECT, NOT A JOIN.** A join to `task_note_folders`
     * would drag that table's `id` into every row and Eloquent would hydrate
     * each note with its shelf's primary key — the trap the AUTHOR order above
     * restates its `select()` to escape — and it would also need a LEFT join to
     * keep the unfiled notes at all. `limit(1)` for the reason
     * {@see \App\Models\Task::scopeWithPlaceOn()} gives: a scalar subquery
     * that returns two rows is `1242 Subquery returns more than one row`, a 500
     * on the page rather than a wrong order, and `id` being the primary key is
     * not something to bet a page on.
     *
     * ⚠️ **`rank` IS QUOTED BY THE BUILDER, NEVER BY HAND.** It is a reserved
     * word in MySQL 8 and legal bare in SQLite, so a raw `ORDER BY rank` here
     * would be a syntax error in production that no test in this repository
     * could catch. `select(RankOrder::COLUMN)` and `orderBy()` both backtick it.
     *
     * @param \Illuminate\Database\Eloquent\Builder $query
     * @return \Illuminate\Database\Eloquent\Builder
     */
    private function arranged($query)
    {
        $ranks = RankOrder::of();

        if ($ranks->has('note_folders')) {
            // ⚠️ NULLS FIRST, SAID OUT LOUD, BECAUSE POSTGRES DOES NOT AGREE.
            // The paragraph above says a null folder rank "sorts FIRST on both
            // drivers" — true of MySQL and SQLite, and false here: PostgreSQL
            // sorts NULL LAST ascending, which is the trap AGENTS.md names
            // under Schema ("ordering code ported from Sentient OS assumes
            // first"). Unfiled notes are exactly the null, so the page drew
            // them at the FOOT while `groupRows()` went on drawing their
            // heading at the top.
            //
            // ⚠️ AND IT IS A SEPARATE TERM RATHER THAN `NULLS FIRST` ON THE
            // SUBSELECT, because Laravel's `orderBy()` takes the query as its
            // column and gives no place to hang a null ordering; a raw
            // expression would have to spell the correlated subquery out by
            // hand, which is the copy this method's docblock argues against.
            // ⚠️ THE RANK PATH, NOT THE RANK (D4): a shelf's rank orders it
            // among its SIBLINGS, so the key is its ancestors' ranks then its
            // own, '/'-joined — '/' sorts below every rank character, so a
            // parent's notes come before its subfolders' and a subtree before
            // the parent's next sibling: depth-first, `folders()`'s order.
            // Three levels at most, so two joins.
            $folderRank = NoteFolder::query()
                ->from('note_folders as nf_self')
                // Each segment is `rank.id` (id zero-padded) so two shelves on
                // one rank never interleave their notes; '.' and '/' both sort
                // below every rank character.
                ->selectRaw("concat(nf_top.rank || '.' || lpad(nf_top.id::text, 19, '0') || '/', nf_mid.rank || '.' || lpad(nf_mid.id::text, 19, '0') || '/', nf_self.rank || '.' || lpad(nf_self.id::text, 19, '0')) collate \"C\"")
                ->leftJoin('note_folders as nf_mid', 'nf_mid.id', '=', 'nf_self.parent_id')
                ->leftJoin('note_folders as nf_top', 'nf_top.id', '=', 'nf_mid.parent_id')
                ->whereColumn('nf_self.id', 'notes.folder_id')
                ->limit(1);

            $query
                ->orderByRaw('(' . $folderRank->toSql() . ') IS NULL DESC')
                ->addBinding($folderRank->getBindings(), 'order')
                ->orderBy(clone $folderRank);
        }

        return $ranks->by($query, 'notes', 'notes.rank', 'notes.id');
    }
}
