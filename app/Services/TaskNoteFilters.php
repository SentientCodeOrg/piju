<?php

namespace App\Services;

use App\Support\LikeSearch;
use App\Models\Note;

/**
 * Which of a board's notes are on screen.
 *
 * A companion to {@see TaskNoteSort} and deliberately not part of it — the rule
 * {@see SpaceFilters} states: a filter decides WHICH notes are drawn, a sort
 * only where each one sits, and folding them together means every "clear"
 * silently resets an order nobody complained about.
 *
 * ⚠️ JUNK WIDENS RATHER THAN NARROWS. An unrecognised value is no filter at
 * all: a list showing nothing because of a typo in a link is indistinguishable
 * from a board somebody emptied. Same rule as the board's own filters.
 *
 * ⚠️ EVERY KEY WEARS AN `n` PREFIX so the board's filters can ride through the
 * notes screen untouched — the reason the file cabinet's four wear an `f`.
 *
 * @package App\Services
 */
final class TaskNoteFilters
{
    /** `?nfolder=none` — the notes nobody has filed. */
    public const UNFILED = 'none';

    /**
     * @param string|null $search Words in the title or the prose.
     * @param int|null $folderId A shelf, or null for "any".
     * @param bool $unfiled Only the notes on no shelf at all.
     * @param int|null $editorId Who touched it last.
     * @param bool $pinnedOnly Only what the board put at the top.
     * @param int|null $labelId One of the board's own words, or null for "any".
     * @param bool $sharedOnly Only what is readable from the open web.
     */
    private function __construct(
        public readonly ?string $search,
        public readonly ?int $folderId,
        public readonly bool $unfiled,
        public readonly ?int $editorId,
        public readonly bool $pinnedOnly,
        public readonly ?int $labelId,
        public readonly bool $sharedOnly = false
    ) {
    }

    /**
     * Read them off a query string.
     *
     * @param array<string, mixed> $query
     * @return self
     */
    public static function from(array $query): self
    {
        $search = isset($query['nq']) && is_string($query['nq']) ? trim($query['nq']) : '';
        $folder = $query['nfolder'] ?? null;

        return new self(
            $search === '' ? null : $search,
            is_numeric($folder) && (int) $folder > 0 ? (int) $folder : null,
            $folder === self::UNFILED,
            isset($query['nby']) && is_numeric($query['nby']) && (int) $query['nby'] > 0
                ? (int) $query['nby']
                : null,
            ($query['npin'] ?? null) === '1',
            isset($query['nlabel']) && is_numeric($query['nlabel']) && (int) $query['nlabel'] > 0
                ? (int) $query['nlabel']
                : null,
            ($query['nshared'] ?? null) === '1'
        );
    }

    /**
     * Whether the reader has narrowed anything.
     *
     * ⚠️ IT DECIDES WHICH EMPTY STATE IS DRAWN. "This board has no notes" and
     * "nothing matches what you asked for" are different facts, and showing the
     * first over an active filter is the fastest way to make somebody believe
     * their notes are gone.
     *
     * @return bool
     */
    public function isNarrowed(): bool
    {
        return $this->search !== null
            || $this->folderId !== null
            || $this->unfiled
            || $this->editorId !== null
            || $this->pinnedOnly
            || $this->sharedOnly
            || $this->labelId !== null;
    }

    /**
     * Whether a shelf with nothing on this page is still drawn.
     *
     * ⚠️ THE HEADINGS THEMSELVES STAY EITHER WAY. A note filed under "Receipts"
     * is still under Receipts when the reader filters by who wrote it, and
     * flattening the list would take that fact away exactly when they are
     * hunting. What a narrowing removes is the EMPTY shelves: under a search
     * they are a column of headings with nothing beneath them, answering a
     * question nobody asked.
     *
     * @return bool
     */
    public function wantsEmptyFolders(): bool
    {
        return !$this->isNarrowed();
    }

    /**
     * What has to ride along in a link, so one control never clears another.
     *
     * ⚠️ EVERY FILTER THIS CLASS HOLDS, AND `nshared` WAS MISSING FROM IT.
     * `sharedOnly` was wired into the constructor, {@see from()},
     * {@see isNarrowed()}, {@see apply()} and {@see withoutPinned()} and left
     * out of here alone, which broke this method's own contract — the one
     * {@see SpaceFilters::toQuery()} states: this is the WHOLE filter state,
     * and a consumer reading it as such simply lost the filter.
     *
     * ⚠️ AND WHAT IT IS NOT NAMED HERE IT IS TAKEN FOR ELSEWHERE. The notes
     * screen carries the BOARD's query string through untouched beside its own
     * (`NoteController::boardQuery()`), and anything this method does not claim
     * is left in that set: `?nshared=1` rode into the view switcher as a
     * board parameter, so pressing Board on a narrowed list produced
     * `/tasks/{id}?nshared=1&view=board` — a notes filter carried into a
     * screen that has none, and one nothing on the board can clear.
     *
     * @return array<string, string>
     */
    public function toQuery(): array
    {
        $out = [];

        if ($this->search !== null) {
            $out['nq'] = $this->search;
        }

        if ($this->folderId !== null) {
            $out['nfolder'] = (string) $this->folderId;
        }

        if ($this->unfiled) {
            $out['nfolder'] = self::UNFILED;
        }

        if ($this->editorId !== null) {
            $out['nby'] = (string) $this->editorId;
        }

        if ($this->pinnedOnly) {
            $out['npin'] = '1';
        }

        if ($this->labelId !== null) {
            $out['nlabel'] = (string) $this->labelId;
        }

        if ($this->sharedOnly) {
            $out['nshared'] = '1';
        }

        return $out;
    }

    /**
     * Narrow a note query by all of them.
     *
     * ⚠️ THE SEARCH NEEDLE IS ESCAPED. A note called "50% off" is one somebody
     * will look for, and an unescaped `%` matches every note on the board — a
     * search that quietly answers "everything".
     *
     * @param \Illuminate\Database\Eloquent\Builder $query
     * @return \Illuminate\Database\Eloquent\Builder
     */
    public function apply($query)
    {
        if ($this->search !== null) {
            $needle = \App\Support\LikeSearch::contains($this->search);

            $query->where(function ($inner) use ($needle) {
                // Accent-folded, so "cafe" finds "Café" (D6).
                $inner->whereRaw(LikeSearch::folded('notes.title'), [$needle])
                    ->orWhereRaw(LikeSearch::folded('notes.body'), [$needle]);
            });
        }

        // ⚠️ THE SUBTREE (D4): a folder holds its subfolders' notes too.
        if ($this->folderId !== null) {
            $query->whereRaw(
                'notes.folder_id in (' . \App\Models\NoteFolder::subtreeSql('select id from note_folders where id = ?') . ')',
                [$this->folderId]
            );
        }

        if ($this->unfiled) {
            $query->whereNull('notes.folder_id');
        }

        if ($this->editorId !== null) {
            $query->where('notes.updated_by', $this->editorId);
        }

        if ($this->pinnedOnly) {
            $query->whereNotNull('notes.pinned_at');
        }

        // ⚠️ TWO WAYS TO BE PUBLIC, AND THE FILTER HAS TO KNOW BOTH. A note is
        // readable from the open web if it has a publication of its own OR if
        // it sits in a folder that has one — a folder publishes as a SET. A
        // filter that asked only the first would quietly answer "nothing is
        // shared" for a board that shares a whole folder, which is the answer
        // somebody is most likely to be checking.
        //
        // ⚠️ AND `published_notes` IS UNPROTECTED (Category D), so this is
        // scoped to the board by hand. Every note this builder can reach is on
        // a board the reader may see; the `space_id` here is what stops the
        // sub-select naming a publication on somebody else's.
        if ($this->sharedOnly) {
            $query->where(function ($scoped): void {
                $scoped
                    ->whereExists(function ($own): void {
                        $own->from('published_notes')
                            ->whereColumn('published_notes.note_id', 'notes.id')
                            ->whereColumn('published_notes.space_id', 'notes.space_id');
                    })
                    // ⚠️ A PUBLISHED FOLDER PUBLISHES ITS SUBTREE (D4), so the
                    // shelf may be any ancestor. The roots are matched to their
                    // own board by hand (the table is unprotected); a subtree
                    // never leaves its board (`moveFolder()` refuses that).
                    ->orWhereRaw(
                        'notes.folder_id in (' . \App\Models\NoteFolder::subtreeSql(
                            'select pn.folder_id from published_notes pn'
                            . ' join note_folders pnf on pnf.id = pn.folder_id and pnf.space_id = pn.space_id'
                        ) . ')'
                    );
            });
        }

        // ⚠️ `whereHas` AND NOT A JOIN. A note wears several labels, and a join
        // would draw it once per matching row — the list would show "Rota"
        // three times for a note carrying three of the words being filtered on.
        // ⚠️ AND THE PIVOT IS NAMED IN FULL, because this builder is already
        // joined to `task_notes` by the visibility scope and an unqualified
        // `label_id` is ambiguous the day anything else carries one.
        if ($this->labelId !== null) {
            $labelId = $this->labelId;

            $query->whereHas('labels', function ($inner) use ($labelId): void {
                $inner->where('labels.id', $labelId);
            });
        }

        return $query;
    }

    /**
     * The same filters, minus the pinned one.
     *
     * ⚠️ THE PINNED STRIP IS DRAWN FROM ITS OWN QUERY, and it must not be
     * narrowed by "pinned only" — that filter is about the LIST, and applying
     * it to the strip as well would be the same rows twice.
     *
     * @return self
     */
    public function withoutPinned(): self
    {
        return new self(
            $this->search,
            $this->folderId,
            $this->unfiled,
            $this->editorId,
            false,
            // ⚠️ THE LABEL SURVIVES, because it narrows what the reader asked to
            // see and the strip is part of that. Only the PINNED flag is
            // dropped here, and only because the strip IS the pinned notes.
            $this->labelId,
            // And "shared" survives for the same reason the label does: it is
            // about which notes, not about which list.
            $this->sharedOnly
        );
    }

    /**
     * Only the notes visible to this admin on this board, already narrowed.
     *
     * ⚠️ ONE BOARD OR SEVERAL, AND SEVERAL IS NOT AN AGGREGATE. An array is My
     * tasks handing over every PERSONAL board this reader has — one per
     * workspace since the 2026_09_01_200000 migration — because "my notes" is
     * one list across every workspace exactly as "my tasks" is. Nothing else
     * passes more than one. {@see \App\Models\Note::scopeInSpaces()}.
     *
     * @param int|array<int, int> $space One board, or the span My tasks reads.
     * @param int $adminId
     * @return \Illuminate\Database\Eloquent\Builder
     */
    public function scope(int|array $space, int $adminId)
    {
        $notes = Note::visibleTo($adminId);

        return $this->apply(
            is_array($space) ? $notes->inSpaces($space) : $notes->inSpace($space)
        );
    }
}
