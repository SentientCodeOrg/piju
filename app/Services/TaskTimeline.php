<?php

namespace App\Services;

use App\Models\Task;
use App\Models\Activity;
use Illuminate\Support\Carbon;

/**
 * A task's `task_events` rows, turned into sentences.
 *
 * ⚠️ THE SENTENCES THEMSELVES ARE NOT HERE ANY MORE. They moved to
 * {@see TaskEventSentence}, which the activity feed reads too — a type rendered
 * one way in the drawer and another way on the feed is the product contradicting
 * itself about what happened. What is left here is the one thing that is the
 * drawer's alone: how much of one task's history a panel shows, and whether it
 * had to leave any out.
 *
 * @package App\Services
 */
final class TaskTimeline
{
    /**
     * How many rows a timeline answers with.
     *
     * ⚠️ A CONSTANT SO THE PANEL CAN SAY THE NUMBER. The drawer draws a line
     * under the activity tab when a task has hit this — a list that silently
     * stops at fifty reads as a complete history, and "oldest first" on a
     * capped list is the oldest of the most recent fifty rather than the oldest
     * of the task, which is a different claim. The browser is told the number
     * rather than repeating it.
     */
    public const LIMIT = 50;

    /**
     * Whether the last {@see for()} call had to leave rows out.
     *
     * ⚠️ READ IT RIGHT AFTER for(), and about that call only. It is state on a
     * service resolved fresh per read, which is the smallest thing that answers
     * "was this cut" without changing for()'s return shape — every caller of
     * which expects a plain list of rows.
     */
    private bool $hadMore = false;

    /**
     * ⚠️ THE DEFAULT IS LOAD-BEARING. This service is resolved from the
     * container in one place and constructed with `new` in another; a required
     * argument would break the second without the first noticing.
     *
     * @param TaskEventSentence $sentence
     */
    public function __construct(
        private readonly TaskEventSentence $sentence = new TaskEventSentence()
    ) {
    }

    /**
     * Whether the timeline just built left older rows out.
     *
     * @return bool
     */
    public function hadMore(): bool
    {
        return $this->hadMore;
    }

    /**
     * The whole timeline for one task, newest first.
     *
     * ⚠️ Newest first, unlike `Activity::chronological()`. A timeline in a
     * drawer is read to answer "what just happened", and the answer should not
     * be at the bottom of a list that grows forever.
     *
     * @param Task $task Already resolved through the visibility scope.
     * @param int $readerId Who is reading — whose boards' section names the
     *        moves may say. Passed, never read off the session, so a caller
     *        with no request still names what its reader may see.
     * @param int $limit
     * @param int|null $before Page cursor: an event id of THIS task; only events strictly older than it
     *        (same `created_at desc nulls last, id desc` order) come back. An unknown or foreign id is an
     *        empty page, unless `$beforeAt` names the cursor row's `stamp`: a row a retention sweep
     *        removed between two pages still lets the next one continue from where it stood.
     * @param string|null $beforeAt The cursor row's ISO-8601 `stamp`; read only when that row is gone.
     * @return array<int, array{id: int, icon: string, text: string, actor: string, at: string, label: string, type: string, stamp: ?string}>
     *         `at` is {@see inReaderZone()}'s own return: never null, only `''`
     *         when `$event->created_at` is empty. `type` is the event type
     *         (never `commented`: that row duplicates a comment card). `stamp` is the
     *         ISO-8601 instant, for sorting against a comment's `created_at`.
     */
    public function for(Task $task, int $readerId, int $limit = self::LIMIT, ?int $before = null, ?string $beforeAt = null): array
    {
        // access-checked: the task was resolved through Task::visibleTo() by the
        // caller, and these rows are keyed by that task's id.
        //
        // ⚠️ ONE MORE THAN ASKED FOR, AND THEN DROPPED. A list that comes back
        // exactly `$limit` long cannot say whether it was cut: the caller sees
        // fifty either way, so `happened.length >= limit` fired the "only the
        // last 50 are shown" note under a task with precisely fifty events and
        // nothing hidden — and that note also qualifies the "oldest first"
        // caption beside it, so it made a true caption read as false. The extra
        // row is the only cheap way to tell the two apart, and it is one row.
        $query = Activity::where('task_id', $task->id);

        // Keyset on (created_at, id) in the feed's own order, `created_at DESC NULLS LAST, id DESC`
        // ({@see TaskActivityFeed}): an unstamped row is a real row and sorts after every stamped one,
        // so it is not skipped and not repeated. The stamp is compared in SQL so it keeps its
        // microseconds. The cursor row is looked up scoped to THIS task: a foreign id is no cursor.
        if ($before !== null) {
            $row = Activity::where('id', $before)->where('task_id', $task->id)->first(['id', 'created_at']);
            $beforeAt = $row === null && $beforeAt !== null ? $this->instant($beforeAt) : null;

            if ($row !== null && $row->created_at === null) {
                // Past the last stamped row: only the unstamped ones with a smaller id remain.
                $query->whereNull('created_at')->where('id', '<', $before);
            } elseif ($row !== null || $beforeAt !== null) {
                // The row is gone (retention sweep) and the client named its stamp: continue from
                // there. ponytail: the stamp is whole seconds, so a sibling event inside the cursor's
                // own second can be skipped; the id is only a tiebreak at that precision.
                [$at, $bind] = $row !== null ? ['(select created_at from activity where id = ?)', [$before]] : ['?::timestamptz', [$beforeAt]];

                $query->whereRaw("(created_at is null or (created_at, id) < ({$at}, ?))", [...$bind, $before]);
            } else {
                $query->whereRaw('false');
            }
        }

        $events = $query
            ->with('actor')
            // ⚠️ BEFORE THE LIMIT: the drawer draws no `commented` row (the
            // comment card is in the feed), so counting them would spend the
            // cap on rows nobody sees and make `hadMore` talk about them.
            ->where('event_type', '!=', Activity::TYPE_COMMENTED)
            ->orderByRaw('created_at DESC NULLS LAST')
            ->orderByDesc('id')
            ->limit($limit + 1)
            ->get();

        $this->hadMore = $events->count() > $limit;
        $events = $events->take($limit);

        if ($events->isEmpty()) {
            return [];
        }

        $names = $this->sentence->names($events);
        // ⚠️ THE SHOWN BOARD'S SECTION NAMES — the home's only when the reader
        // can see the home. A task reached through a board it was linked onto
        // may live on a private one ({@see Task::shownSpace()}); a move made
        // there then reads with the neutral "no section" wording rather than
        // naming that board's columns. Asked by id, as {@see Task::shownSpace()}
        // picks it (home, else the lowest board of theirs): the drawer has
        // already replaced `space` on this model with an array by now.
        $visible = app(TaskAccessService::class)->visibleSpaceIds($readerId);
        $sections = $this->sentence->sections([in_array((int) $task->space_id, $visible, true)
            ? (int) $task->space_id
            : (int) $task->links()->whereIn('space_id', $visible)->min('space_id')]);

        return $events->map(fn (Activity $event): array => [
            'id' => (int) $event->id,
            'icon' => $this->sentence->icon((string) $event->event_type),
            'text' => $this->sentence->text($event, $names, $sections),
            'actor' => $this->sentence->actorName($event),
            // ⚠️ THE READER'S CLOCK, NOT STORAGE — `created_at` is a
            // `timestamptz`, cast by Eloquent in `app.timezone` (UTC).
            // `task-drawer.js` used to print this string as-is (`entry.at`);
            // its successor, `TaskDetailView.tsx`, still does
            // (`row.at !== null ? ` · ${row.at}` : ''`), so the shape stays
            // 'Y-m-d H:i'; only the zone changes. See AGENTS.md
            // and dev-docs/2026-09-02-pijuapp-time-zones.md.
            'at' => inReaderZone($event->created_at, 'Y-m-d H:i'),
            // ⚠️ A LABEL NEXT TO `at`, NOT INSTEAD OF IT — `TaskDetailView.tsx`
            // prints `at` raw today; this is what it moves to printing
            // (week-start-and-time-format plan §4). `Formatter::clockOf()`
            // alone drew the CLOCK only and dropped the date — a timeline
            // spans more than one day, and two rows a week apart would have
            // read identically. `inReaderZone()`'s own default format is the
            // date and the clock together, in this reader's own zone and
            // 12h/24h clock, exactly the pairing `at` above no longer shows
            // once the client stops printing it raw.
            'label' => inReaderZone($event->created_at),
            // The drawer merges these with the comments and orders by
            // `stamp`, which `at`/`label` (reader-zone strings) cannot do.
            'type' => (string) $event->event_type,
            'stamp' => $event->created_at?->toIso8601String(),
        ])->all();
    }

    /** A client's stamp as an ISO-8601 instant, or null when it is not a date. */
    private function instant(string $stamp): ?string
    {
        try {
            return Carbon::parse($stamp)->toIso8601String();
        } catch (\Throwable) {
            return null;
        }
    }
}
