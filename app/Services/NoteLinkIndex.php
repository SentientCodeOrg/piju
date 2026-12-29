<?php

namespace App\Services;

use App\Models\Note;
use App\Models\NoteLink;
use App\Models\Task;
use App\Support\Tenancy\TenantContext;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * Every reference a body makes, written down so the other direction can be
 * asked: "what points at this note?"
 *
 * ⚠️ DERIVED, AND REBUILT WHOLE. There is no add and no remove — a save
 * deletes the source's rows and writes what the body says now. Anything else
 * means reconciling two descriptions of the same prose, and the one that
 * drifts is always the index.
 *
 * ⚠️ WITH ONE EXCEPTION, AND IT IS ABOUT A TITLE RATHER THAN ABOUT PROSE.
 * {@see retitled()} re-resolves rows it does not rewrite: renaming a note
 * changes what `[[Rota]]` MEANS in thirty bodies whose words have not moved a
 * character, and rebuilding all thirty would be thirty body reads and thirty
 * board scans to produce thirty byte-identical `wiki_title`s. So that path
 * updates the resolved half — `to_note_id` and `to_title` — and never the
 * record of what somebody typed. See its own header for the three ways a
 * rename can move a row.
 *
 * ⚠️ IT READS THE MARKDOWN, NOT THE RENDERED HTML, and that is the cheaper of
 * the two: the body is already in hand at save time, and rendering it would
 * mean resolving every wiki link against the board a second time for an answer
 * the resolver has already given.
 *
 * ⚠️ THE THREE SHAPES IT LOOKS FOR ARE THE THREE THE PRODUCT WRITES. The `/`
 * picker writes `[Title](/notes/12/open)` and `[Title](/items/7/open)` —
 * {@see \App\Http\Controllers\NoteController::noteOptions()} builds both — and
 * `[[Title]]` is the third. A link somebody pasted by hand is matched by the
 * same patterns, which is right: it points at the same note.
 *
 * ⚠️ AN UNRESOLVED `[[Title]]` IS STILL A ROW. It is what makes the panel able
 * to say "three notes are waiting for you to write this", and it is how a note
 * created later finds the pages that were already asking for it — the second
 * half of that promise being {@see retitled()}, which a create calls with no
 * previous title at all.
 *
 * ⚠️ TWO KINDS OF PROSE ARE INDEXED AND A THIRD IS DELIBERATELY NOT. A note's
 * body ({@see forNote()}) and a task's DESCRIPTION ({@see forTask()}) are; a
 * task COMMENT is not, and cannot be — `note_links` has `from_note_id` and
 * `from_task_id` and no column for a comment, so a row from one could not say
 * where it came from and the panel could not draw a link back to it. The
 * matching decision is on the rendering side and is the same one:
 * {@see \App\Http\Controllers\TaskController::detailPayload()} renders a
 * comment with NO resolver, so `[[Rota]]` typed in one stays the brackets
 * somebody typed rather than link-styled prose that could never resolve and
 * would never be listed anywhere.
 *
 * @package App\Services
 */
class NoteLinkIndex
{
    /**
     * `[Title](/notes/12/open)` — what the `/` picker writes for a note.
     */
    private const NOTE_HREF = '/\]\(\s*\/notes\/(\d+)\/open\s*\)/';

    /**
     * `[Title](/items/7/open)` — and for a task.
     */
    private const TASK_HREF = '/\]\(\s*\/items\/(\d+)\/open\s*\)/';

    /**
     * `[[Title]]`, WITHOUT its modifiers — {@see wikiPattern()} adds them.
     *
     * The same shape {@see Markdown\WikiLinkParser} parses, and the two have to
     * agree: a link the renderer draws and this class does not see is a
     * backlink the panel will never show.
     */
    private const WIKI = '/\[\[([^\[\]\n]{1,160})\]\]/';

    /**
     * Whether `note_links` is there, asked once per instance.
     *
     * @var bool|null
     */
    private ?bool $tableIsThere = null;

    /**
     * Rebuild the index for one note.
     *
     * @param Note $note The note whose body was just saved.
     * @return void
     */
    public function forNote(Note $note): void
    {
        $spaceId = (int) $note->space_id;

        $this->rebuild(
            $spaceId,
            ['from_note_id' => (int) $note->id],
            (string) ($note->body ?? ''),
            NoteWikiLinks::forIndex($spaceId, (int) $note->id),
        );
    }

    /**
     * Rebuild the index for one task's description.
     *
     * ⚠️ A TASK IS ON SEVERAL BOARDS AND A NOTE IS ON ONE, so a task's links
     * are indexed against its HOME board — the board whose notes the
     * description's `[[Title]]`s were written against. The rule is
     * {@see NoteWikiLinks::boardOf()}'s and not this method's, because the
     * renderer that draws those links has to pick the same board or the panel
     * and the page disagree. A task with no board in scope indexes nothing
     * rather than guessing at one.
     *
     * ⚠️ AND IT IS CALLED WHEREVER A DESCRIPTION IS WRITTEN, which is four
     * endpoints on {@see \App\Http\Controllers\TaskController} — create,
     * create-in-my-board, edit, and ticking a box in the prose. For the first
     * ten weeks of this table's life it was called from NOWHERE: the editor
     * offered the `[[` trigger (`task-detail.blade.php` passes `taskLinks`),
     * the parser drew the span, and `note_links.from_task_id` was never
     * written by anything — so a task naming a note showed up in no panel and
     * its own link stayed grey forever.
     *
     * @param Task $task The task whose description was just saved.
     * @return void
     */
    public function forTask(Task $task): void
    {
        $spaceId = NoteWikiLinks::boardOf($task);

        if ($spaceId === null) {
            return;
        }

        $this->rebuild(
            $spaceId,
            ['from_task_id' => (int) $task->id],
            (string) ($task->description ?? ''),
            // ⚠️ NO `$exclude`. A note may not link itself; a task naming a
            // note is two different things, and there is no id here that could
            // collide with one.
            NoteWikiLinks::forIndex($spaceId),
        );
    }

    /**
     * A note now answers to a different title. Move the rows that named it.
     *
     * ⚠️ THE HALF OF THE FEATURE THE REBUILD CANNOT DO. `forNote()` rebuilds
     * rows keyed on the note being SAVED, and a rename changes what other
     * people's bodies mean. Note A saying `See [[Rota]]` with note B titled
     * "Rota" gives a row `from_note_id=A, to_note_id=B, wiki_title='Rota'`;
     * rename B to "Roster" and A's body draws `[[Rota]]` unresolved while the
     * panel goes on reporting A as a backlink of B — for as long as nobody
     * happens to re-save A.
     *
     * ⚠️ THREE KINDS OF ROW CAN MOVE, AND THE THIRD IS THE ONE THAT GETS
     * FORGOTTEN:
     *
     *  1. Rows resolved to this note under its OLD title. They must re-resolve
     *     — to a namesake if the board has one, and to nothing if it does not.
     *  2. Rows still UNRESOLVED under the new title. The note now answers to
     *     it, so they resolve. A create is this case and only this case, which
     *     is why it calls in with no previous title.
     *  3. Rows resolved to somebody ELSE'S note under the new title. Two notes
     *     may wear one title and the OLDER wins; renaming an older note ONTO
     *     that title takes every row that pointed at the younger one.
     *
     * ⚠️ THE ROWS ARE RE-RESOLVED, NOT REBUILT. Their prose has not changed —
     * re-reading those bodies would produce the same `wiki_title` byte for
     * byte — so what is written is the resolved half and nothing else. It is
     * the one place this class updates rather than replaces, and the reason is
     * cost: a board where forty notes name the rota would otherwise pay forty
     * body reads and forty board scans for a rename.
     *
     * ⚠️ AND THIS IS WHAT `idx_note_link_unresolved` IS FOR. The migration
     * calls `(space_id, to_title)` "the unresolved-title lookup a rename runs"
     * and, until this method existed, no query in the product read `to_title`
     * at all.
     *
     * ⚠️ A DELETE DOES NOT COME THROUGH HERE, deliberately. A binned note stops
     * resolving — {@see NoteWikiLinks} reads through the soft-delete scope — but
     * its rows are left pointing at it, exactly as {@see backlinksFor()}'s own
     * header argues: the join drops them while it is in the bin and gets them
     * back when it is restored. Unresolving them on delete would need the
     * restore to put them back, and restoring a note is not this class's call
     * site.
     *
     * @param int $spaceId The board. A rename cannot cross one.
     * @param int $noteId The note that was renamed, or created.
     * @param string|null $before The title it answered to, or NULL on a create.
     * @param string $after The title it answers to now.
     * @return void
     */
    public function retitled(int $spaceId, int $noteId, ?string $before, string $after): void
    {
        if (! $this->tableExists()) {
            return;
        }

        $was = $before === null ? null : NoteWikiLinks::fold($before);
        $now = NoteWikiLinks::fold($after);

        // ⚠️ A RENAME THAT FOLDS TO WHAT IT ALREADY WAS MOVES NOTHING — "Rota"
        // to " rota ", or the title re-stated unchanged by a save that was
        // really about the body. It is asked here rather than at the call site
        // because the fold is this pair of classes' rule and not the caller's.
        if ($was !== null && $was === $now) {
            return;
        }

        $titles = [];

        foreach ([$was, $now] as $folded) {
            if ($folded !== null && $folded !== '' && ! in_array($folded, $titles, true)) {
                $titles[] = $folded;
            }
        }

        if ($titles === []) {
            return;
        }

        $wiki = NoteWikiLinks::forIndex($spaceId);

        // ⚠️ THE THREE KINDS OF ROW AS ONE PREDICATE, AND A CREATE ASKS FOR
        // LESS THAN A RENAME DOES. Case 1 is the note's own id — it has stopped
        // answering to the old title, so the board can no longer name it. Case
        // 2 is every unresolved row on this board, which is exactly what
        // `idx_note_link_unresolved` was built for. Case 3 is the namesakes,
        // and it is IMPOSSIBLE on a create: a new note has the highest id on
        // the board and the OLDEST namesake wins, so it can never take a row
        // off one that was already there. Asking anyway would read every title
        // on the board on every note create — the scan this class is otherwise
        // careful to reach only once a body actually holds a `[[`.
        $pointingAt = [$noteId];

        if ($before !== null) {
            foreach ($titles as $folded) {
                foreach ($wiki->idsFor($folded) as $id) {
                    $pointingAt[] = $id;
                }
            }
        }

        $rows = DB::table('note_links')
            ->where('note_links.space_id', $spaceId)
            // Only a `[[Title]]` can be moved by a rename. A row the `/` picker
            // wrote names an id and carries no title at all, which is the whole
            // reason both spellings of a link are kept.
            ->whereNotNull('note_links.wiki_title')
            ->where(function ($query) use ($pointingAt): void {
                $query->whereNotNull('note_links.to_title')
                    ->orWhereIn('note_links.to_note_id', array_values(array_unique($pointingAt)));
            })
            ->get([
                'note_links.id',
                'note_links.from_note_id',
                'note_links.wiki_title',
                'note_links.to_note_id',
                'note_links.to_title',
            ]);

        // Grouped by where they land, so a rename is a handful of UPDATEs and
        // not one per row: forty notes naming the rota move together.
        $moves = [];

        foreach ($rows as $row) {
            $folded = NoteWikiLinks::fold((string) $row->wiki_title);

            // ⚠️ THE EXACT FOLD IS APPLIED HERE AND THE QUERY ABOVE IS ONLY A
            // NARROWING. See NoteWikiLinks::fold(): PostgreSQL's `lower()` and
            // `mb_strtolower()` are two case tables, and a row missed because
            // they disagree is the stale backlink this method exists to remove.
            if (! in_array($folded, $titles, true)) {
                continue;
            }

            // A note may not link itself, so its own rows resolve to the
            // next-oldest namesake — the same rule `$exclude` states, applied
            // per row because one read of the board serves every source here.
            $from = $row->from_note_id === null ? null : (int) $row->from_note_id;
            $lands = null;

            foreach ($wiki->idsFor($folded) as $id) {
                if ($id !== $from) {
                    $lands = $id;

                    break;
                }
            }

            $toNote = $lands;
            // Exactly one of `to_note_id` / `to_title` is set — `ck_note_link_one_target`
            // checks it — and an unresolved row's title is the one that was typed.
            $toTitle = $lands === null ? (string) $row->wiki_title : null;

            $wasNote = $row->to_note_id === null ? null : (int) $row->to_note_id;
            $wasTitle = $row->to_title === null ? null : (string) $row->to_title;

            if ($wasNote === $toNote && $wasTitle === $toTitle) {
                continue;
            }

            $key = ($toNote ?? 'n') . '|' . ($toTitle ?? '');

            $moves[$key]['to_note_id'] = $toNote;
            $moves[$key]['to_title'] = $toTitle;
            $moves[$key]['ids'][] = (int) $row->id;
        }

        foreach ($moves as $move) {
            DB::table('note_links')
                ->whereIn('note_links.id', $move['ids'])
                ->update([
                    'to_note_id' => $move['to_note_id'],
                    'to_title' => $move['to_title'],
                    'updated_at' => now(),
                ]);
        }
    }

    /**
     * What one body points at, as rows.
     *
     * ⚠️ PUBLIC SO THE TESTS CAN ASK WITHOUT A DATABASE. Everything about this
     * class that can be got wrong is in here — which shapes count, what a
     * duplicate is, what an unresolved title becomes — and the writing half is
     * a delete and an insert.
     *
     * @param string $body
     * @param NoteWikiLinks $wiki How `[[Title]]` resolves on this board.
     * @return array<int, array{to_note_id: int|null, to_task_id: int|null, to_title: string|null, wiki_title: string|null}>
     */
    public function targets(string $body, NoteWikiLinks $wiki): array
    {
        $rows = [];
        // ⚠️ ONE ROW PER TARGET, not one per mention. A note that names another
        // three times is one backlink, and a panel that listed it three times
        // would be reporting how somebody writes rather than what they linked.
        $seen = [];

        $keep = static function (array $row) use (&$rows, &$seen): void {
            $key = ($row['to_note_id'] ?? 'n') . '|' . ($row['to_task_id'] ?? 't')
                . '|' . NoteWikiLinks::fold((string) ($row['to_title'] ?? ''));

            if (array_key_exists($key, $seen)) {
                // ⚠️ THE DUPLICATE STILL GIVES UP ITS `wiki_title`, and this
                // is not tidiness. A body that links one note BOTH ways —
                // `[Rota](/notes/12/open)` and `[[Rota]]` — produces the same
                // key for both, because a resolved wiki row's `to_title` is
                // null and its target is the id. The href block runs first, so
                // the href row won and carried `wiki_title => null`: the one
                // column a rename has to match against, dropped by the mention
                // that supplied it.
                $at = $seen[$key];

                if ($rows[$at]['wiki_title'] === null && $row['wiki_title'] !== null) {
                    $rows[$at]['wiki_title'] = $row['wiki_title'];
                }

                return;
            }

            $seen[$key] = count($rows);
            $rows[] = $row;
        };

        if (preg_match_all(self::NOTE_HREF, $body, $found)) {
            foreach ($found[1] as $id) {
                $keep([
                    'to_note_id' => (int) $id,
                    'to_task_id' => null,
                    'to_title' => null,
                    'wiki_title' => null,
                ]);
            }
        }

        if (preg_match_all(self::TASK_HREF, $body, $found)) {
            foreach ($found[1] as $id) {
                $keep([
                    'to_note_id' => null,
                    'to_task_id' => (int) $id,
                    'to_title' => null,
                    'wiki_title' => null,
                ]);
            }
        }

        if (preg_match_all(self::wikiPattern($body), $body, $found)) {
            foreach ($found[1] as $title) {
                $words = trim((string) $title);

                if ($words === '') {
                    continue;
                }

                // ⚠️ THE ID, ASKED FOR. This used to take the resolver's PATH
                // and dig the number back out of it with `preg_replace('/\D+/',
                // '', $path)` — an id recovered from a URL, correct only while
                // every note path holds exactly one number, and
                // `/spaces/2?view=notes&note=1` strips to `21`.
                $id = $wiki->idFor($words);

                $keep([
                    'to_note_id' => $id,
                    'to_task_id' => null,
                    // The title is the TARGET only while nothing answers to it;
                    // once it resolves, the id is the target and the title is
                    // kept beside it so a rename can find this row again.
                    'to_title' => $id === null ? $words : null,
                    'wiki_title' => $words,
                ]);
            }
        }

        return $rows;
    }

    /**
     * What points at one note, for the panel that says so.
     *
     * ⚠️ SCOPED HERE, NOT AT WRITE TIME. The index records what the PROSE says
     * — a fact about a body, the same for everybody — and whether this
     * particular reader may open the page that says it is decided on the way
     * out. {@see NoteWikiLinks::forIndex()} states the other half of this.
     *
     * ⚠️ SOFT-DELETED SOURCES ARE DROPPED BY THE JOIN, not by a sweep. A note
     * in the bin still has its rows; it stops being a backlink because the
     * join asks for a live one, and gets them back if it is restored — which
     * is the behaviour a bin is for.
     *
     * @param int $noteId
     * @param int $adminId
     * @return array<int, array{kind: string, title: string, url: string}>
     */
    public function backlinksFor(int $noteId, int $adminId): array
    {
        $notes = Note::query()
            ->visibleTo($adminId)
            ->whereIn('notes.id', $this->sources($noteId, 'from_note_id'))
            ->whereNull('notes.deleted_at')
            ->orderBy('notes.title')
            ->get(['notes.id', 'notes.title'])
            ->map(static fn (Note $note): array => [
                'kind' => 'note',
                'title' => (string) $note->title,
                'url' => NoteWikiLinks::pathTo((int) $note->id),
            ]);

        $tasks = Task::query()
            ->visibleTo($adminId)
            ->whereIn('tasks.id', $this->sources($noteId, 'from_task_id'))
            ->whereNull('tasks.deleted_at')
            ->orderBy('tasks.title')
            ->get(['tasks.id', 'tasks.title'])
            ->map(static fn (Task $task): array => [
                'kind' => 'task',
                'title' => (string) $task->title,
                'url' => '/items/' . (int) $task->id . '/open',
            ]);

        // Notes first: a note that explains something is more often what
        // somebody following a backlink is looking for than the card that
        // mentioned it in passing.
        return $notes->concat($tasks)->values()->all();
    }

    /**
     * Whether `note_links` is there at all.
     *
     * ⚠️ THE NARROW GUARD THAT REPLACED A BLANKET `catch (\Throwable)`, and the
     * difference is which way this table fails. It is a DELETE and an INSERT in
     * one transaction, so an INSERT that throws rolls the DELETE back and the
     * source keeps its PREVIOUS rows: a swallowed failure did not leave a note
     * missing from the panel, it left a `[[Rota]]` somebody had DELETED being
     * listed forever. The mechanism the catch was written for is real and
     * narrow — a deploy checks the tree out and THEN runs `migrate`, so for the
     * seconds between them this table does not exist and every note save in the
     * product would 500 on an index nobody is reading — and it is the same one
     * {@see TaskDependencyService::tableExists()} handles the same way.
     *
     * Memoised per instance: a save asks once, not once per statement.
     *
     * @return bool
     */
    public function tableExists(): bool
    {
        if ($this->tableIsThere === null) {
            $this->tableIsThere = Schema::hasTable('note_links');
        }

        return $this->tableIsThere;
    }

    /**
     * The `[[Title]]` pattern, with the modifier CommonMark would have used.
     *
     * ⚠️ THE PARSER COUNTS CHARACTERS AND THIS USED TO COUNT BYTES.
     * `InlineParserEngine::matchParsers()` does
     * `$isMultibyte = ! mb_check_encoding($contents, 'ASCII')` and appends `u`
     * to every parser's regex when the text is not ASCII — and a CJK title
     * makes its own paragraph non-ASCII by construction, so the divergence was
     * guaranteed rather than possible. Measured on a 60-character CJK title
     * (180 bytes): the parser matched it, `{1,160}` over bytes did not. The
     * link rendered live, no row was written, the panel omitted it, and no
     * `wiki_title` survived for a rename to find. Every existing test body is
     * ASCII, which is why the suite agreed.
     *
     * ⚠️ ASKED OF THE WHOLE BODY WHERE THE PARSER ASKS IT PER PARAGRAPH, which
     * is not a second divergence: for an ASCII paragraph the two counts are the
     * same number, so widening the question can only make this class agree with
     * the parser on more inputs, never on fewer.
     *
     * @param string $body
     * @return string
     */
    private static function wikiPattern(string $body): string
    {
        return self::WIKI . (mb_check_encoding($body, 'ASCII') ? '' : 'u');
    }

    /**
     * Every `[[Title]]` a body writes, trimmed, empty ones dropped, no repeats.
     *
     * ⚠️ CODE IS NOT BLANKED OUT, as {@see TaskMentions::ids()} does — a SUPERSET
     * of what the parser draws as a link, which is harmless for the one caller
     * ({@see Markdown\ProseContext}: each title only costs a lookup).
     *
     * @param string $body
     * @return string[]
     */
    public static function titlesIn(string $body): array
    {
        if (!preg_match_all(self::wikiPattern($body), $body, $found)) {
            return [];
        }

        return array_values(array_unique(array_filter(array_map('trim', $found[1]), 'strlen')));
    }

    /**
     * The ids of everything pointing at one note, as a sub-select.
     *
     * ⚠️ A SUB-SELECT AND NOT A JOIN, which is not a preference. `visibleTo()`
     * filters on a bare `space_id` — it is written for a query with one table
     * in it — and `note_links` carries a `space_id` of its own, so joining the
     * two made every one of those scopes ambiguous and the notes screen
     * answered 500. Measured. A sub-select keeps the two tables apart, and
     * Postgres plans it as the same semi-join anyway.
     *
     * @param int $noteId
     * @param string $column `from_note_id` or `from_task_id`.
     * @return \Illuminate\Database\Query\Builder
     */
    private function sources(int $noteId, string $column)
    {
        return DB::table('note_links')
            ->where('note_links.to_note_id', $noteId)
            ->whereNotNull('note_links.' . $column)
            ->select('note_links.' . $column);
    }

    /**
     * Delete this source's rows and write what the body says now.
     *
     * @param int $spaceId
     * @param array<string, int> $source One of `from_note_id` / `from_task_id`.
     * @param string $body
     * @param NoteWikiLinks $wiki
     * @return void
     */
    private function rebuild(int $spaceId, array $source, string $body, NoteWikiLinks $wiki): void
    {
        // ⚠️ THE INDEX NEVER BREAKS A SAVE, and this is the whole of what that
        // means now. See {@see tableExists()}: the deploy window is the case
        // that is not hypothetical, and everything else — a constraint the
        // rebuild violates, a column that has moved — is a bug that must reach
        // whoever is on call rather than a panel that quietly stops agreeing
        // with the prose.
        if (! $this->tableExists()) {
            return;
        }

        // ⚠️ THE TENANT COMES FROM THE CONTEXT, never from the row being saved.
        // `app.tenant_id` is what the INSERT policy checks, so a value read off
        // anything else would be refused by the database anyway — and reading
        // it from the note would be one more place a tenant id can enter a
        // write, which is exactly what the tenancy rules forbid.
        $tenantId = TenantContext::active();

        // 0 is "nobody is signed in", which a console command reaches. The
        // INSERT policy would refuse the row anyway; returning is the version
        // that says so rather than raising from inside somebody's save.
        if ($tenantId === 0) {
            return;
        }

        $rows = array_map(
            static fn (array $row): array => $row + $source + [
                'tenant_id' => $tenantId,
                'space_id' => $spaceId,
                'created_at' => now(),
                'updated_at' => now(),
            ],
            $this->targets($body, $wiki)
        );

        DB::transaction(function () use ($source, $rows): void {
            NoteLink::query()->where($source)->delete();

            if ($rows !== []) {
                NoteLink::query()->insert($rows);
            }
        });
    }
}
