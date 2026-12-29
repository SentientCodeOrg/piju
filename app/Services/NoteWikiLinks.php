<?php

namespace App\Services;

use App\Contracts\WikiLinkResolver;
use App\Models\Note;
use App\Models\Task;

/**
 * What `[[Title]]` means on one board, for one reader.
 *
 * ⚠️ ONE QUERY FOR THE WHOLE BODY, not one per link. A note with thirty wiki
 * links would otherwise be thirty `where title = ?` round trips inside a
 * render — and the notes screen renders every note on the board. The titles of
 * one board's notes are two columns and a few hundred rows at the very
 * outside, so they are read once, lazily, and matched in PHP.
 *
 * ⚠️ LAZILY, AND THAT WORD IS LOAD-BEARING. {@see NoteLinkIndex} builds one of
 * these for every save whether the body holds a wiki link or not, and
 * `web/liveSave.ts` autosaves on every 1.2 s pause in somebody's typing. The
 * board is read the first time a title is actually looked up, so a save whose
 * prose contains no `[[` costs nothing here — and the rows it does read are
 * plain stdClass, not hydrated {@see Note} models, because two columns of a
 * two-thousand-row board is a cheap query and two thousand Eloquent models is
 * not. The `space_id` filter is served by `idx_notes_folder_rank`, which leads
 * on that column.
 *
 * ⚠️ SCOPED BY `visibleTo()`, LIKE EVERY OTHER READ. A wiki link is a
 * lookup by title, which is exactly the shape that can be used to ASK whether
 * a note exists: `[[Redundancies]]` rendering as a link on a board where the
 * reader cannot open that note would answer a question they were not entitled
 * to ask. Nothing the reader may not open resolves, and an unresolvable title
 * is indistinguishable from one nobody has written.
 *
 * ⚠️ AND MATCHING IS CASE-INSENSITIVE AND WHITESPACE-FOLDED, deliberately.
 * Somebody typing `[[cash-up]]` in a sentence means the note called "Cash-up";
 * a wiki that refused would be teaching people to copy titles character for
 * character, which is what the `/` picker is for. Two notes whose titles differ
 * only in case are a collision, and the FIRST by id wins — the older note,
 * which is the one the writer is more likely to have meant.
 *
 * ⚠️ THE LOSERS OF THAT COLLISION ARE KEPT, NOT DISCARDED. {@see idsFor()}
 * answers with EVERY note on the board wearing a title, oldest first, and the
 * winner is whichever of them the caller has not excluded. Two callers need
 * the losers: `$exclude` (a note may not link itself, so the second-oldest
 * namesake is what its own body resolves to) and
 * {@see NoteLinkIndex::retitled()}, where renaming the older of two namesakes
 * hands the title to the younger one and every row that named it has to move.
 *
 * @package App\Services
 */
class NoteWikiLinks implements WikiLinkResolver
{
    /**
     * Folded title => the ids answering to it, oldest first. Null until the
     * board has been read.
     *
     * @var array<string, array<int, int>>|null
     */
    private ?array $board = null;

    /**
     * @param int $spaceId The board a `[[Title]]` is resolved against.
     * @param int|null $adminId The reader, for `visibleTo()`. NULL means every
     *        note on the board — see {@see forIndex()}, which is the only
     *        caller allowed to pass it.
     * @param int|null $exclude A note that must not resolve to itself — the one
     *        row in any answer that is certainly useless.
     */
    public function __construct(
        private readonly int $spaceId,
        private readonly ?int $adminId,
        private readonly ?int $exclude = null,
    ) {
    }

    /**
     * A resolver for the backlinks INDEX, which is not scoped to a reader.
     *
     * ⚠️ AND THAT IS NOT A HOLE IN THE RULE ABOVE, it is where the rule
     * belongs. `note_links` records what the PROSE says — a fact about the
     * body, identical for everybody — and whether a particular reader may open
     * the target is decided when the panel is read, against `visibleTo()`
     * there. Scoping the write instead would make the index depend on
     * whichever colleague happened to save the note last: the same sentence
     * would produce a different row, and a backlink would appear and disappear
     * as different people edited around it.
     *
     * @param int $spaceId
     * @param int|null $exclude
     * @return self
     */
    public static function forIndex(int $spaceId, ?int $exclude = null): self
    {
        return new self($spaceId, null, $exclude);
    }

    /**
     * The board a TASK's `[[Title]]`s are written against.
     *
     * ⚠️ ONE RULE, TWO CALLERS, AND THEY MUST NOT DISAGREE. A task is on
     * several boards and a note is on one, so "which board did they mean" has
     * to be answered somewhere — and it has to be answered the SAME way by the
     * renderer that draws the link and by {@see NoteLinkIndex::forTask()} that
     * records it. Two spellings of this would give a task whose description
     * draws a live link that the backlinks panel has never heard of.
     *
     * The task's HOME board, because that is the one whose notes were on screen
     * beside the description while somebody typed it — `tasks.space_id`, not
     * the `task_space_links` rows that put the same card on other boards.
     *
     * @param Task $task
     * @return int|null Null when the task names no board, which indexes and
     *         resolves nothing rather than guessing at one.
     */
    public static function boardOf(Task $task): ?int
    {
        $spaceId = (int) $task->space_id;

        return $spaceId > 0 ? $spaceId : null;
    }

    /**
     * A resolver for one task's description, for one reader.
     *
     * ⚠️ READER-SCOPED, UNLIKE {@see forIndex()}. A task can be opened by
     * somebody who is on the task and not on its board — that is what
     * `task_space_links` and an assignee are for — and a `[[Rota]]` drawn as a
     * live link would tell them a note called Rota exists on a board they
     * cannot open. `visibleTo()` answers null instead, and an unresolvable
     * title is indistinguishable from one nobody has written.
     *
     * @param Task $task
     * @param int $adminId The reader.
     * @return self|null Null when the task names no board — the caller passes
     *         that straight to {@see TaskMarkdown::render()}, which leaves the
     *         brackets as the prose somebody typed.
     */
    public static function forTask(Task $task, int $adminId): ?self
    {
        $spaceId = self::boardOf($task);

        return $spaceId === null ? null : new self($spaceId, $adminId);
    }

    /**
     * What a link to a note looks like, in the one place that decides it.
     *
     * ⚠️ AND IT IS A PATH, NOT AN ID, WHICH IS WHY {@see NoteLinkIndex} ASKS
     * {@see idFor()} INSTEAD. That class used to recover the id from this
     * string with `preg_replace('/\D+/', '', $path)` — correct only while every
     * note path holds exactly one number, and `NoteListRow`'s own href is
     * already `/spaces/2?view=notes&note=1`, which strips to `21`.
     *
     * @param int $id
     * @return string
     */
    public static function pathTo(int $id): string
    {
        return '/notes/' . $id . '/open';
    }

    /**
     * The path a `[[Title]]` should open, if anything answers to that title.
     *
     * @param string $title
     * @return string|null
     */
    public function pathFor(string $title): ?string
    {
        $id = $this->idFor($title);

        return $id === null ? null : self::pathTo($id);
    }

    /**
     * The NOTE a `[[Title]]` names, if anything answers to it.
     *
     * ⚠️ THE IDENTITY, FOR A CALLER THAT NEEDS ONE. It is not on
     * {@see WikiLinkResolver} and should not be: that interface is implemented
     * by resolvers with no ids to give — {@see Markdown\UnwrittenWikiLinks}
     * answers nothing on purpose — and by design it knows only how to turn a
     * title into somewhere to go. {@see NoteLinkIndex} holds one of THESE, not
     * the interface, precisely so it can ask this question.
     *
     * @param string $title
     * @return int|null
     */
    public function idFor(string $title): ?int
    {
        foreach ($this->idsFor($title) as $id) {
            if ($this->exclude === null || $id !== $this->exclude) {
                return $id;
            }
        }

        return null;
    }

    /**
     * Every note on this board answering to one title, oldest first.
     *
     * ⚠️ `$exclude` IS NOT APPLIED HERE, and that is the point of the method.
     * This is the board's own answer — who is called this — and which of them
     * a particular body may link is the caller's question. {@see idFor()} asks
     * it one way; {@see NoteLinkIndex::retitled()} asks it once per row,
     * against a different exclusion each time, from a single read of the board.
     *
     * @param string $title
     * @return array<int, int>
     */
    public function idsFor(string $title): array
    {
        return $this->board()[self::fold($title)] ?? [];
    }

    /**
     * How a title is compared: trimmed, folded, inner whitespace collapsed.
     *
     * ⚠️ PUBLIC BECAUSE THE INDEX USES THE SAME RULE. `NoteLinkIndex` writes
     * `note_links.wiki_title` and has to agree with this class about what
     * counts as the same title — two spellings of "the same" would mean a
     * backlinks panel that lists a link the body does not draw.
     *
     * ⚠️ AND BECAUSE THE COMPARISON STAYS IN PHP. A rename asks which stored
     * `wiki_title`s fold to the old and the new title, and it asks it HERE
     * rather than as `lower(regexp_replace(…))` in the query — `mb_strtolower`
     * and PostgreSQL's `lower()` are two case tables, and a rename that missed
     * a row because they disagree about a Turkish dotless i would leave exactly
     * the stale backlink this whole path exists to remove.
     *
     * @param string $title
     * @return string
     */
    public static function fold(string $title): string
    {
        return mb_strtolower(trim((string) preg_replace('/\s+/u', ' ', $title)));
    }

    /**
     * This board's note titles, read once.
     *
     * @return array<string, array<int, int>>
     */
    private function board(): array
    {
        if ($this->board !== null) {
            return $this->board;
        }

        $found = [];

        Note::query()
            ->when($this->adminId !== null, fn ($q) => $q->visibleTo((int) $this->adminId))
            ->inSpace($this->spaceId)
            // Oldest first, so the FIRST writer of a duplicated title wins —
            // see the header. `orderBy` on the key rather than on `created_at`,
            // which is nullable and would sort unpredictably.
            ->orderBy('notes.id')
            // ⚠️ `toBase()` AND NOT `get()`, which is a cost and not a style.
            // It applies the model's scopes — the soft-delete one included, so
            // a binned note still resolves nothing — and then hands back plain
            // rows. Hydrating a board's worth of Note models to read two
            // columns off them was the expensive half of every autosave.
            ->toBase()
            ->get(['notes.id', 'notes.title'])
            ->each(function ($row) use (&$found): void {
                $key = self::fold((string) $row->title);

                if ($key === '') {
                    return;
                }

                $found[$key][] = (int) $row->id;
            });

        return $this->board = $found;
    }
}
