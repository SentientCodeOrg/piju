<?php

/**
 * Task Note Model
 *
 * A page of shared knowledge kept on a board: the supplier's opening hours, how
 * the till is cashed up, what was decided in March. Prose and a title, and
 * deliberately nothing else — see the migration for why a note has no assignee,
 * no deadline and no status.
 *
 * ⚠️ READABLE EXACTLY WHEN ITS BOARD IS, and it belongs to ONE board. A task
 * can be on several and so has `roleInTask()`; a note has no such arity, which
 * is why every question about it is asked of `TaskAccessService` about
 * `space_id` and there is no note-level access rule to keep in step.
 *
 * @package App\Models
 */

namespace App\Models;

use App\Services\TaskMentions;
use App\Support\Fold;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\BelongsToMany;
use Illuminate\Database\Eloquent\SoftDeletes;

/**
 * @property int $id
 * @property int $space_id
 * @property int|null $folder_id
 * @property string $title
 * @property string|null $body
 * @property string|null $postit_colour
 * @property int $position
 * @property string|null $rank
 * @property string|null $client_token
 * @property \Illuminate\Support\Carbon|null $journal_day
 * @property int|null $created_by
 * @property int|null $updated_by
 * @property int|null $converted_from_task_id
 * @property \Illuminate\Support\Carbon|null $pinned_at
 * @property \Illuminate\Support\Carbon|null $created_at
 * @property \Illuminate\Support\Carbon|null $updated_at
 * @property \Illuminate\Support\Carbon|null $deleted_at
 *
 * @method static \Illuminate\Database\Eloquent\Builder visibleTo(int $adminId)
 * @method static \Illuminate\Database\Eloquent\Builder inSpace(int $spaceId)
 *
 * Eloquent's magic static API, which plain PHPStan cannot resolve.
 * @method static Note create(array $attributes)
 * @method static Note|null find(mixed $id)
 * @method static \Illuminate\Database\Eloquent\Builder where(mixed ...$args)
 * @method static \Illuminate\Database\Eloquent\Builder query()
 * @method static \Illuminate\Database\Eloquent\Builder withTrashed()
 */
class Note extends Model
{
    use SoftDeletes;

    protected $table = 'notes';
    protected $guarded = ['id'];

    /**
     * Set by {@see \App\Services\TaskNoteService::create()} on the note it answers: the day's note
     * ANOTHER create of this person's made first, not a note this call made nor a replay of its own
     * token. A declared property, so it is never an attribute and never stored.
     */
    public bool $foundForDay = false;

    protected $casts = [
        'pinned_at' => 'datetime',
        'created_at' => 'datetime',
        'updated_at' => 'datetime',
        'deleted_at' => 'datetime',
        // ⚠️ `date:Y-m-d`, NOT A BARE `date`: that one serialises as a UTC instant, and an
        // east-of-UTC reader gets yesterday ({@see HabitCheckin}'s `day` says the same).
        'journal_day' => 'date:Y-m-d',
        // The sync feed's own cursor — `2026_09_24_120000_a_note_says_when_it_changed.php`'s
        // trigger keeps it current; nothing here writes it directly.
        'touched_at' => 'datetime',
    ];

    /**
     * The board that keeps this note.
     *
     * @return BelongsTo
     */
    public function space(): BelongsTo
    {
        return $this->belongsTo(Space::class, 'space_id');
    }

    /**
     * The shelf it is on, or null for an unfiled note.
     *
     * @return BelongsTo
     */
    public function folder(): BelongsTo
    {
        return $this->belongsTo(NoteFolder::class, 'folder_id');
    }

    /**
     * Whether the board has put this one at the top.
     *
     * ⚠️ A METHOD, so nothing has to remember that the column is a TIMESTAMP
     * and not a flag — `$note->pinned_at` is truthy for a pin made at any time,
     * but `!$note->pinned_at` is the kind of check that gets written as
     * `=== false` by the next reader.
     *
     * @return bool
     */
    public function isPinned(): bool
    {
        return $this->pinned_at !== null;
    }

    /**
     * Who wrote it first. Null once the account is closed — what was written
     * stays, the name goes.
     *
     * @return BelongsTo
     */
    public function author(): BelongsTo
    {
        return $this->belongsTo(User::class, 'created_by');
    }

    /**
     * Who touched it last, which is the name a reader with a question asks.
     *
     * @return BelongsTo
     */
    /**
     * Labels on this note.
     *
     * ⚠️ THE SAME `task_labels` THE BOARD'S TASKS WEAR, through a pivot shaped
     * like `task_label_task`. A board with one vocabulary for its work and
     * another for what it knows is a board where "urgent" means two things.
     *
     * @return BelongsToMany
     */
    public function labels(): BelongsToMany
    {
        return $this->belongsToMany(Label::class, 'label_note', 'note_id', 'label_id')
            ->withPivot('created_at');
    }

    public function editor(): BelongsTo
    {
        return $this->belongsTo(User::class, 'updated_by');
    }

    /**
     * Only notes on boards this admin may read.
     *
     * ⚠️ Resolved through Space's own scope rather than by repeating the
     * three ways into a space, so a note is readable exactly when its board is
     * and the rule stays in one place.
     *
     * @param \Illuminate\Database\Eloquent\Builder $query
     * @param int $adminId
     * @return \Illuminate\Database\Eloquent\Builder
     */
    public function scopeVisibleTo($query, int $adminId)
    {
        return $query->whereIn('space_id', Space::visibleTo($adminId)->select('id'));
    }

    /**
     * One board's notes.
     *
     * @param \Illuminate\Database\Eloquent\Builder $query
     * @param int $spaceId
     * @return \Illuminate\Database\Eloquent\Builder
     */
    public function scopeInSpace($query, int $spaceId)
    {
        return $query->where('space_id', $spaceId);
    }

    /**
     * Several boards' notes, as one list.
     *
     * ⚠️ IT EXISTS FOR ONE READER'S OWN BOARDS, NOT FOR AN AGGREGATE. A personal
     * board is per workspace — somebody in four workspaces has four of them —
     * so "my notes" is a question about four rows in `spaces` and not one, and
     * My tasks was answering it with whichever board the ACTIVE workspace owns:
     * the note was on screen in the front page's card, which spans, and missing
     * from the tab named after the reader. {@see \App\Http\Controllers\MyTasksController::mine()}.
     *
     * ⚠️ AN EMPTY LIST IS NO NOTES, NOT EVERY NOTE. `whereIn` with nothing in it
     * is what Postgres does with `IN ()` — a false predicate — and that is the
     * answer this must give: a caller that worked out a span of none has
     * worked out that there is nothing to read, and widening it to the whole
     * table would be the one failure that leaks another board's rows.
     *
     * @param \Illuminate\Database\Eloquent\Builder $query
     * @param array<int, int> $spaceIds
     * @return \Illuminate\Database\Eloquent\Builder
     */
    public function scopeInSpaces($query, array $spaceIds)
    {
        return $query->whereIn('space_id', array_map('intval', $spaceIds));
    }

    /**
     * The first line of the prose, for the list beside the note.
     *
     * ⚠️ THE MARKDOWN, FLATTENED — never the rendered HTML. A snippet is drawn
     * as text in a narrow column, and running the renderer per row to strip the
     * tags off again would be the product's one renderer used as a text
     * extractor. Marks that carry no meaning without their formatting (`#`,
     * `>`, `*`, backticks) are dropped; a link keeps its words.
     *
     * ⚠️ MENTIONS RESOLVED FIRST, for the same reason: there is no chip to
     * draw in a narrow column of plain text, so a stored `<@18>` would
     * otherwise reach the reader exactly as typed. {@see TaskMentions::plain()}.
     *
     * With `$around` (what the reader searched for) and a first folded match
     * past the head, the snippet starts a short lead-in before that match with `…` at each cut
     * end. Core's `snippetAround()` is the twin; both pass
     * `packages/core/view/fixtures/snippets.json`.
     *
     * @param int $length
     * @param string|null $around
     * @return string
     */
    public function snippet(int $length = 140, ?string $around = null): string
    {
        $text = TaskMentions::plain((string) ($this->body ?? ''));

        // Links first, or the brackets would survive as punctuation around the
        // words they name: `[the rota](…)` reads as "the rota".
        $text = (string) preg_replace('~!?\[([^\]]*)\]\([^)]*\)~u', '$1', $text); // an image reads as its alt text, not `!alt`
        // A task item's box goes with its bullet: `- [ ] buy milk` reads "buy milk", not "[ ] buy milk".
        $text = (string) preg_replace('~^\s{0,3}(#{1,6}|>|(?:[-*+]|\d+\.)(?:\s+\[[ xX]\])?)\s+~mu', '', $text);
        // ⚠️ SLASH-DELIMITED, and the tilde in the class is why. `~` closes a
        // `~…~` pattern wherever it appears, character class or not, so the
        // tilde-delimited version of this line was "Unknown modifier ']'" —
        // a 500 on every note whose snippet was drawn.
        $text = (string) preg_replace('/[*_`~]+/u', '', $text);
        $text = trim((string) preg_replace('~\s+~u', ' ', $text));

        return self::excerpt($text, $length, $around);
    }

    /**
     * Cut flattened text to $length characters, starting a short lead-in before the first folded
     * match of $around when the head would not show it.
     *
     * @param string $text
     * @param int $length
     * @param string|null $around
     * @return string
     */
    public static function excerpt(string $text, int $length, ?string $around = null): string
    {
        $size = mb_strlen($text);

        if ($size <= $length) {
            return $text;
        }

        $match = ($around === null || trim($around) === '') ? null : Fold::find($text, trim($around));

        if ($match === null || $match[0] + $match[1] <= $length - 1 || $match[1] >= $length - 2) {
            return mb_substr($text, 0, $length - 1) . '…';
        }

        [$at, $width] = $match;
        $room = $length - 2;
        // A short lead-in, snapped forward to a word start, so a one- or
        // two-line row still shows the match. Core's snippetAround() is the twin.
        $start = $at - min(24, intdiv($room - $width, 2));
        $space = mb_strpos($text, ' ', $start);

        if ($space !== false && $space < $at) {
            $start = $space + 1;
        }

        // Near the end: keep the lead-in and stop at the end. Anchoring the
        // window to the tail would push the match past a one-line clamp.
        if ($start + $length - 1 >= $size) {
            return '…' . mb_substr($text, $start);
        }

        return '…' . mb_substr($text, $start, $room) . '…';
    }
}
