<?php

namespace App\Services;

use App\Models\Task;
use App\Models\TimeBlock;
use Illuminate\Database\Eloquent\Collection as EloquentCollection;
use Throwable;

/**
 * What the agenda asks for: this reader's own time blocks on one day, as
 * chips.
 *
 * The split {@see \App\Services\Google\GoogleCalendarReader} and
 * {@see GoogleEventChip} make, followed here for the same reason: this class
 * queries and resolves access, so it cannot be pure, and {@see TimeBlockChip}
 * stays pure by taking the words it needs rather than looking them up.
 *
 * ⚠️ ONE QUERY FOR THE BLOCKS, ONE FOR THE TASKS THEY NAME, ONE FOR THE RULES
 * SINCE PHASE A2, AND ONE FOR THE BOARD LINKS BEHIND "MAY THEY FINISH IT" —
 * never one query per block. A busy day can hold a dozen of them, and asking
 * `canViewTask()` per row is a dozen visibility queries where one `whereIn()`
 * answers the whole page; the same arithmetic is why the badge asks for this
 * reader's rules once rather than asking the rule table per occurrence, and why
 * {@see completableTaskIds()} goes through
 * {@see TaskAccessService::editableAmong()} rather than letting `canEditTask()`
 * fetch a task's boards one task at a time.
 *
 * ⚠️ AND THE TASK READ IS ONE, NOT TWO. The words and the rights are different
 * questions about the same rows, and this class briefly asked `visibleTo()`
 * once for each — the visibility subquery run twice per render, on every screen
 * that draws a block. {@see visibleTasks()} is the read; {@see titlesOf()} and
 * {@see completableTaskIds()} are what it is asked for.
 *
 * @package App\Services
 */
final class TimeBlockReader
{
    /**
     * @param TaskTimeBlockService $blocks
     * @param TaskTimeBlockRecurrenceService $series The rule table's one reader
     *        and writer. Injected rather than reached for with `app()` so the
     *        two young-table guards — this class's own, and that service's —
     *        stay the only two places a missing table is answered.
     * @param TaskAccessService $access The product's one answer to "what may
     *        this admin do with this task", asked here only by
     *        {@see completableTaskIds()}. Injected rather than `app()`-ed for
     *        the reason above and one more: it is a SINGLETON that memoises
     *        `roleIn()` per space for the request, so the agenda, the Today
     *        card and My Tasks all share one set of answers rather than each
     *        paying for its own.
     */
    public function __construct(
        private readonly TaskTimeBlockService $blocks,
        private readonly TaskTimeBlockRecurrenceService $series,
        private readonly TaskAccessService $access
    ) {
    }

    /**
     * This admin's own blocks on one day, as chips.
     *
     * @param int $adminId
     * @param string $ymd `Y-m-d`, the day on screen.
     * @return array<int, array<string, mixed>>
     */
    public function chips(int $adminId, string $ymd): array
    {
        if ($adminId <= 0) {
            return [];
        }

        try {
            // access-checked: TaskTimeBlockService::forDay() is WHERE user_id = ?
            // throughout — there is no cross-admin read path for this table at
            // all, the same GoogleEventChip precedent the design doc names.
            $blocks = $this->blocks->forDay($adminId, $ymd);
        } catch (Throwable $e) {
            // ⚠️ THE YOUNG-TABLE POSTURE, the one DetailPreference and
            // TaskGoals state: a deploy checks out code before it migrates,
            // and inside that window this read throws on every request — an
            // agenda with no blocks on it is a quiet gap for one reader; a
            // 500 here is My Tasks down for everybody. The write endpoints
            // deliberately carry no such guard: a write into a table that is
            // not there yet should fail loudly, not pretend it saved.
            return [];
        }

        if ($blocks->isEmpty()) {
            return [];
        }

        // ⚠️ ONE READ OF `tasks`, TWO ANSWERS OUT OF IT. The words and "may they
        // finish it" are different questions about the same rows, and asking
        // `visibleTo()` twice for one id set was the visibility subquery run
        // twice on every render of every screen that draws a block.
        $tasks = $this->visibleTasks($adminId, $blocks);
        $titles = $this->titlesOf($tasks);
        $rules = $this->rulesBehind($adminId, $blocks);
        $completable = $this->completableTaskIds($adminId, $tasks);
        $timeable = $this->timeableTaskIds($adminId, $tasks);

        $chips = [];

        foreach ($blocks as $block) {
            $chips[] = TimeBlockChip::from(
                $block,
                $this->titleFor($block, $titles),
                $this->openUrlFor($block, $titles),
                $this->focusUrlFor($block, $titles),
                $this->taskIdFor($block, $titles),
                $this->recurrenceFor($block, $rules),
                $this->completableFor($block, $completable),
                $this->completableFor($block, $timeable)
            );
        }

        return $chips;
    }

    /**
     * This admin's own blocks across a stretch of days, as chips keyed by day.
     *
     * ⚠️ THE WEEK CLOCK'S ENTRY POINT, and it is ONE round of queries for the
     * whole week rather than seven of {@see chips()}. That method costs three
     * reads — the blocks, their tasks' titles, the rules behind them — so seven
     * days asked one at a time is twenty-one, on a screen that has one question
     * to ask. The blocks come in one `whereBetween`, and the titles and rules
     * are resolved once over all of them.
     *
     * ⚠️ SAME YOUNG-TABLE POSTURE AS {@see chips()}: a deploy checks out code
     * before it migrates, and a week with no blocks on it for one reader beats
     * a 500 for everybody.
     *
     * ⚠️ AND A DAY WITH NOTHING ON IT IS ABSENT RATHER THAN EMPTY, which is
     * what the caller's `array_merge($byDate[$key] ?? [], $chips[$key] ?? [])`
     * is already written for.
     *
     * @param int $adminId
     * @param string $fromYmd `Y-m-d`, inclusive.
     * @param string $toYmd `Y-m-d`, inclusive.
     * @return array<string, array<int, array<string, mixed>>> Keyed `Y-m-d`.
     */
    public function chipsForRange(int $adminId, string $fromYmd, string $toYmd): array
    {
        if ($adminId <= 0) {
            return [];
        }

        try {
            // access-checked: TaskTimeBlockService::forRange() is
            // WHERE user_id = ? throughout — there is no cross-admin read path
            // for this table at all.
            $byDay = $this->blocks->forRange($adminId, $fromYmd, $toYmd);
        } catch (Throwable $e) {
            return [];
        }

        if ($byDay->isEmpty()) {
            return [];
        }

        // ⚠️ FLATTENED BACK INTO ONE COLLECTION FOR THE TWO LOOKUPS, because
        // both of them take a set of blocks and answer for all of it — asking
        // per day would put the seven queries back that this method exists to
        // avoid. `EloquentCollection` rather than the grouped one, since that is
        // what both helpers are typed for.
        $all = new EloquentCollection();

        foreach ($byDay as $blocks) {
            foreach ($blocks as $block) {
                $all->push($block);
            }
        }

        // ⚠️ OVER THE FLATTENED SET, like the rules below. A week's worth of
        // blocks names a handful of distinct tasks, and asking per day would be
        // seven roundtrips for one question — and one read of `tasks` answers
        // both the words and the rights, as it does in chips().
        $tasks = $this->visibleTasks($adminId, $all);
        $titles = $this->titlesOf($tasks);
        $rules = $this->rulesBehind($adminId, $all);
        $completable = $this->completableTaskIds($adminId, $tasks);
        $timeable = $this->timeableTaskIds($adminId, $tasks);

        $chips = [];

        foreach ($byDay as $ymd => $blocks) {
            foreach ($blocks as $block) {
                $chips[(string) $ymd][] = TimeBlockChip::from(
                    $block,
                    $this->titleFor($block, $titles),
                    $this->openUrlFor($block, $titles),
                    $this->focusUrlFor($block, $titles),
                    $this->taskIdFor($block, $titles),
                    $this->recurrenceFor($block, $rules),
                    $this->completableFor($block, $completable),
                    $this->completableFor($block, $timeable)
                );
            }
        }

        return $chips;
    }

    /**
     * The rules this day's blocks are occurrences of, keyed by rule id.
     *
     * ⚠️ ONE QUERY, AND ONLY WHERE A BLOCK ACTUALLY NAMES A RULE. The commonest
     * day holds no series at all, and `forAdmin()` on every agenda render would
     * be a query bought for nothing on most of them — so the loaded rows decide
     * whether the question is asked, which costs no query to answer.
     *
     * ⚠️ `forAdmin()` RATHER THAN A `whereIn()` OF ITS OWN, AND RATHER THAN A
     * LOOKUP PER BLOCK. Per block is a query per chip, which is the thing this
     * whole class exists not to do. A `whereIn()` would be a second owner-scoped
     * read of that table written here, where the rule table deliberately has
     * exactly one reader and writer — and `forAdmin()` is the read phase A1 left
     * parked for this caller (it had no caller at all, which is why the by-id
     * read beside it has since been deleted rather than kept for a day that was
     * not coming). A personal rule list is a handful of rows; fetching all of
     * them and picking is cheaper than a second spelling of `WHERE user_id = ?`
     * outside the service that owns it.
     *
     * ⚠️ AND IT IS ALREADY YOUNG-TABLE GUARDED. `forAdmin()` answers `[]` on a
     * missing table, so a deploy inside its own migrate window draws every block
     * with no badge rather than 500ing My Tasks — the same posture `chips()`
     * takes for the blocks themselves, arrived at without a second try/catch
     * here.
     *
     * @param int $adminId
     * @param EloquentCollection<int, TimeBlock> $blocks
     * @return array<int, array{id: int, frequency: string, interval: int,
     *         weekdays: string|null, ends_on: string|null}> Keyed by rule id.
     */
    private function rulesBehind(int $adminId, EloquentCollection $blocks): array
    {
        $wanted = false;

        foreach ($blocks as $block) {
            if ($this->series->attachedRuleIdOf($block) !== null) {
                $wanted = true;

                break;
            }
        }

        if (!$wanted) {
            return [];
        }

        $rules = [];

        // access-checked: forAdmin() is `WHERE user_id = ?`, this table's one
        // and only read shape — see TaskTimeBlockRecurrenceService.
        foreach ($this->series->forAdmin($adminId) as $rule) {
            $rules[(int) $rule->id] = [
                'id' => (int) $rule->id,
                'frequency' => (string) $rule->frequency,
                'interval' => (int) $rule->interval,
                'weekdays' => $rule->weekdays === null ? null : (string) $rule->weekdays,
                // ⚠️ THE CAST'S OWN `Y-m-d`, NOT A SECOND FORMAT CALL. The model
                // casts this `date:Y-m-d` precisely so a JSON consumer is never
                // handed a UTC instant, and the editor round-trips the string
                // straight into a `<input type="date">`, which accepts that one
                // shape and silently blanks itself on any other.
                'ends_on' => $rule->ends_on === null ? null : $rule->ends_on->format('Y-m-d'),
            ];
        }

        return $rules;
    }

    /**
     * The rule one block is an occurrence of, or null.
     *
     * ⚠️ ATTACHED, AND THE RULE READABLE — two conditions, and each of them
     * drops the badge on its own.
     *
     * A block somebody has moved or resized keeps its `recurrence_id` (that is
     * what holds its slot in the UNIQUE; see
     * {@see TaskTimeBlockService::detachFromSeries()}) and is no longer the
     * series' to redraw, so `attachedRuleIdOf()` is what is asked rather than the
     * raw column — a reshaped morning draws no ↻ and is offered "Repeat…" rather
     * than an edit that would reshape everybody else's.
     *
     * And a rule whose row is absent from `$rules` — deleted under an open page,
     * or unreachable in the code-before-migrate window — is answered null too,
     * so the chip never states a series the menu could not act on.
     * `array_key_exists()` for the reason {@see visibleTaskId()} gives: presence
     * is the answer.
     *
     * @param TimeBlock $block
     * @param array<int, array<string, mixed>> $rules Keyed by rule id.
     * @return array<string, mixed>|null
     */
    private function recurrenceFor(TimeBlock $block, array $rules): ?array
    {
        $ruleId = $this->series->attachedRuleIdOf($block);

        if ($ruleId === null || !array_key_exists($ruleId, $rules)) {
            return null;
        }

        return $rules[$ruleId];
    }

    /**
     * Where a task block's task can be opened, for a task this admin can
     * still see.
     *
     * ⚠️ THE SAME BATCH THAT RESOLVED THE TITLE, and that is the whole point
     * of resolving it here rather than in the chip: `$titles` is one
     * `visibleTo()` query for the whole day, so a link is offered exactly
     * where the words are — losing access loses both in one answer, with no
     * second visibility question to fall out of step with the first.
     *
     * ⚠️ `tasks.items.open` IS THE PRODUCT'S ONE STABLE LINK TO A TASK. A task
     * has no page of its own, so this is the route that resolves an id to a
     * place — the same one the right-click menu's "Copy task link" and "Open
     * in new tab" already use. Named, never hand-built: the prefix is the
     * router's to change.
     *
     * @param TimeBlock $block
     * @param array<int, string> $titles Keyed by task id — see taskTitles().
     * @return string|null Null for a bare block and for a task this admin can
     *         no longer see. Both are "nowhere to go", and the chip draws no
     *         attribute for either.
     */
    private function openUrlFor(TimeBlock $block, array $titles): ?string
    {
        $taskId = $this->visibleTaskId($block, $titles);

        return $taskId === null ? null : route('app.items.open', ['task' => $taskId]);
    }

    /**
     * Where a task block's task opens on the focus screen, for a task this
     * admin can still see.
     *
     * ⚠️ THE SAME BATCH AND THE SAME `$titles` MAP {@see openUrlFor()} READS,
     * deliberately: a block that shows the words shows both ways in, and one
     * that has lost the words has lost both. Two visibility questions asked
     * separately are two answers free to disagree — the exact drift the
     * phase-4 note about `open_url` was written against.
     *
     * ⚠️ THE SAME URL THE TASK MENU'S OWN "Open in focus" ROW GOES TO —
     * `/tasks/focus?task=<id>` — so a block and the task chip beside it send
     * the reader to one screen rather than to two spellings of it. Named
     * (`app.focus`), never hand-built: the prefix is the router's to change,
     * and `task` is a query parameter because the route takes no segment.
     *
     * ⚠️ AND IT LANDS READY, NOT RUNNING, which is the focus screen's own
     * rule and needs nothing here — this is a link to a page, and starting
     * somebody's timer for them is a thing only they may do.
     *
     * @param TimeBlock $block
     * @param array<int, string> $titles Keyed by task id — see taskTitles().
     * @return string|null Null for a bare block and for a task this admin can
     *         no longer see.
     */
    private function focusUrlFor(TimeBlock $block, array $titles): ?string
    {
        $taskId = $this->visibleTaskId($block, $titles);

        return $taskId === null ? null : route('app.focus', ['task' => $taskId]);
    }

    /**
     * Which task a block's PEEK is about, for a task this admin can still see.
     *
     * ⚠️ THE SAME `$titles` MAP AGAIN, and that is the point of all three of
     * these living here: the id, the open URL and the focus URL are ONE
     * visibility answer said three times, off one `visibleTo()` query. A block
     * that shows the words offers all three ways in; one that has lost the
     * words offers none. Three separate questions would be three answers free
     * to disagree — and the one that disagrees here puts a task id on the page
     * for a task the reader may not read, which is the failure the other two
     * were written to prevent.
     *
     * ⚠️ AN ID AND NOT A URL, deliberately, and it is the only one of the
     * three that is. The drawer fetches `/tasks/items/{id}` for itself — it
     * takes an id, not a place — so a URL here would be a second spelling of
     * the same fact that the client would then have to take apart. The chip
     * draws it as `data-block-task` and never as `data-task-id`; see
     * {@see TimeBlockChip}'s own docblock for why that distinction is the
     * whole of a block staying inert.
     *
     * ⚠️ AND IT IS NOT A PERMISSION. `Task::visibleTo()` answering here means
     * the reader may SEE the task, which is exactly what a peek is; every
     * write the drawer then offers is refused or allowed by the service
     * behind it, as it is from any other screen. The endpoint the drawer
     * fetches is scoped by the same `visibleTo()` regardless, so this is the
     * page declining to offer a door it knows is locked rather than the thing
     * locking it.
     *
     * @param TimeBlock $block
     * @param array<int, string> $titles Keyed by task id — see taskTitles().
     * @return int|null Null for a bare block and for a task this admin can no
     *         longer see — the same null, in the same cases, as openUrlFor().
     */
    private function taskIdFor(TimeBlock $block, array $titles): ?int
    {
        return $this->visibleTaskId($block, $titles);
    }

    /**
     * The one visibility answer the three methods above are three sayings of.
     *
     * ⚠️ IT WAS WRITTEN OUT THREE TIMES, BYTE FOR BYTE, and every one of those
     * docblocks says the three must never disagree. A rule stated three times
     * is a rule that can be changed twice: the failure it invites is the worst
     * one this class has — a chip that draws `data-block-task` for a task whose
     * TITLE it redacted, which is a task id on the page for work the reader may
     * not read. Said once, that cannot happen by editing.
     *
     * ⚠️ `array_key_exists`, NOT `isset` OR `??`. A task the owner can see but
     * has left untitled is stored as an empty string, which `isset` reports as
     * present and `??` as absent — see taskTitles(), where the same subtlety is
     * why the map holds every visible id rather than only the named ones. The
     * key's PRESENCE is the visibility answer; its value is the words.
     *
     * @param TimeBlock $block
     * @param array<int, string> $titles Keyed by task id — see taskTitles().
     * @return int|null Null for a bare block, and for a task this admin can no
     *         longer see.
     */
    private function visibleTaskId(TimeBlock $block, array $titles): ?int
    {
        if ($block->task_id === null || !array_key_exists((int) $block->task_id, $titles)) {
            return null;
        }

        return (int) $block->task_id;
    }

    /**
     * The same batch at COMMENTER level, for the timer's controls.
     *
     * ⚠️ NOT `completableTaskIds()`, AND THE DIFFERENCE IS A REAL ROLE. Ticking
     * a task off is an EDITOR's; starting or stopping a clock on it is a
     * COMMENTER's — `TaskTimeService::startRun()` and `log()` both ask for view
     * then comment and nothing more. Gating the ▶ on the tick's answer hides it
     * from somebody the service would have let press it, which is the same
     * defect as offering one it refuses, pointing the other way.
     *
     * @param int $adminId
     * @param EloquentCollection<int, Task> $tasks
     * @return array<int, bool> Keyed by task id.
     */
    private function timeableTaskIds(int $adminId, EloquentCollection $tasks): array
    {
        if ($tasks->isEmpty()) {
            return [];
        }

        return array_filter($this->access->commentableAmong($tasks, $adminId));
    }

    /**
     * Of the tasks these blocks name, the ones this reader may FINISH from the
     * block's own menu — still open, and editable by them.
     *
     * ⚠️ NARROWER THAN VISIBILITY, WHICH IS THE ONLY REASON IT EXISTS. Every
     * other fact this class resolves about a block's task — the open URL, the
     * focus URL, the id — is one visibility answer said three times, and a
     * reader is allowed to plan an hour against a task on a board they may only
     * VIEW. Deriving "may finish it" from any of those three would draw a row
     * whose endpoint answers 403, which is the menu lying about itself.
     *
     * ⚠️ AND ALREADY-DONE IS THE OTHER HALF. A block planned against a task
     * somebody has since ticked keeps every URL above and has nothing left to
     * finish; the `completed_at` test below is what keeps the row off it.
     * Re-opening is a different act, on the task's own menu.
     *
     * ⚠️ IT IS HANDED THE ROWS AND FETCHES NOTHING. This used to run a second
     * `Task::visibleTo()` over the same ids {@see taskTitles()} had just read,
     * because the words and the rights are different questions — but they are
     * different questions about the SAME rows, and the visibility subquery is
     * not cheap enough to ask twice per render. {@see visibleTasks()} is the one
     * read; this filters what it returned.
     *
     * ⚠️ AND THE RIGHTS ARE BATCHED, the rule this class's own docblock states.
     * `canEditTask()` walks every board a task is on, and `taskSpaceIds()` is
     * deliberately uncached — so a bare loop over a week's blocks is one SELECT
     * per task. {@see TaskAccessService::editableAmong()} is that loop with the
     * priming around it, written once for every caller rather than here.
     *
     * ⚠️ THE MODULE'S `,edit` GRANT IS ALREADY IN THIS ANSWER and needs no
     * second term. `roleIn()` caps every role at viewer for an admin who fails
     * `canEditApp()` — which in this product answers "an active member of
     * this workspace" rather than anything about editing, since
     * Directory::editorIds() returns viewerIds(). What actually decides whether
     * `POST /items/{task}/complete` goes through is the per-space role.
     *
     * @param int $adminId
     * @param EloquentCollection<int, Task> $tasks {@see visibleTasks()} — every
     *        task these blocks name that this admin may see.
     * @return array<int, bool> Keyed by task id, `true` throughout. A task id
     *         absent from this map is one that cannot be finished from here.
     */
    private function completableTaskIds(int $adminId, EloquentCollection $tasks): array
    {
        $open = $tasks->filter(static fn (Task $task): bool => $task->completed_at === null);

        if ($open->isEmpty()) {
            return [];
        }

        return array_filter($this->access->editableAmong($open, $adminId));
    }

    /**
     * Whether THIS block's task can be finished from its menu.
     *
     * ⚠️ `array_key_exists()` ON THE MAP, never a read of the block. A bare
     * block has a null `task_id`, which is not a key in anything, so it answers
     * false without a branch of its own.
     *
     * @param TimeBlock $block
     * @param array<int, bool> $completable {@see completableTaskIds()}.
     * @return bool
     */
    private function completableFor(TimeBlock $block, array $completable): bool
    {
        return $block->task_id !== null
            && array_key_exists((int) $block->task_id, $completable);
    }

    /**
     * A task block's title, or the redacted line for one the owner can no
     * longer see, or a bare block's own words.
     *
     * @param TimeBlock $block
     * @param array<int, string> $titles Keyed by task id — see taskTitles().
     * @return string
     */
    private function titleFor(TimeBlock $block, array $titles): string
    {
        if ($block->task_id === null) {
            // A bare block always carries its own title — the service
            // enforces the title-xor-task_id rule on every write.
            return (string) $block->title;
        }

        // ⚠️ `array_key_exists()`, NOT `isset()`. A task titled the empty
        // string is a task the actor CAN see — isset() would treat that
        // falsy value as "missing" and redact a task that is not.
        if (array_key_exists((int) $block->task_id, $titles)) {
            return $titles[(int) $block->task_id];
        }

        // Missing, trashed, or on a space this admin cannot currently see —
        // the block itself is never touched, so the words are simply not
        // drawn this time. Nothing to scrub: the title was never stored.
        return __('app.time_block_task_unavailable');
    }

    /**
     * The live titles of every task these blocks name, scoped to what this
     * admin may currently see.
     *
     * ⚠️ PUBLIC BECAUSE THE CALENDAR FEED ASKS THE SAME QUESTION, and asking
     * it twice in two files is how the two answers come to disagree. The
     * subtleties here — one batched query rather than one per block, and
     * `array_key_exists()` rather than `isset()` at the reading end — are
     * exactly the kind that get copied wrong. {@see TaskCalendarFeedService}
     * publishes a block's SUMMARY through this map and redacts on a miss, the
     * same three-way decision {@see titleFor()} makes for the screen.
     *
     * ⚠️ THE SCREEN NO LONGER CALLS IT, AND THE SHAPE IS WHY. This class needs
     * two answers out of one read — the words and whether the task can be
     * finished — so {@see chips()} takes {@see visibleTasks()} and maps it
     * twice; the feed wants only the words and keeps the door it has always
     * had. Same query underneath, same map out.
     *
     * @param int $adminId
     * @param EloquentCollection<int, TimeBlock> $blocks
     * @return array<int, string> Keyed by task id. A task id absent from this
     *         map is one this admin cannot (or can no longer) see.
     */
    public function taskTitles(int $adminId, EloquentCollection $blocks): array
    {
        return $this->titlesOf($this->visibleTasks($adminId, $blocks));
    }

    /**
     * Every task these blocks name that this admin may currently see.
     *
     * ⚠️ ONE QUERY FOR THE WHOLE SET, never one per block — the rule this
     * class's own docblock states, and the reason the id list is unique'd
     * before it is asked about.
     *
     * ⚠️ AND IT CARRIES `completed_at` AND `space_id` BESIDE THE TITLE, which
     * is what lets one read answer both questions this class asks about a
     * task. Selecting them costs nothing a `WHERE` did not already pay for,
     * and the alternative — {@see taskTitles()} for the words and a second
     * `visibleTo()` for the rights — ran the visibility subquery twice on
     * every render of every screen that draws a block.
     *
     * @param int $adminId
     * @param EloquentCollection<int, TimeBlock> $blocks
     * @return EloquentCollection<int, Task> Empty where no block names a task,
     *         and short of the ids asked for wherever one is no longer visible.
     */
    private function visibleTasks(int $adminId, EloquentCollection $blocks): EloquentCollection
    {
        $taskIds = $blocks->pluck('task_id')->filter()->unique()->values()->all();

        if ($taskIds === []) {
            return new EloquentCollection();
        }

        // access-checked: visibleTo() scopes the batch to this one admin —
        // the same read TaskTimeBlockService::assertTaskReachable() makes per
        // task at write time, done here once for the whole day instead of
        // once per block.
        return Task::visibleTo($adminId)
            ->whereIn('id', $taskIds)
            ->get(['id', 'space_id', 'title', 'completed_at']);
    }

    /**
     * Those tasks' words, keyed by id.
     *
     * ⚠️ EVERY VISIBLE ID GETS A KEY, INCLUDING AN UNTITLED ONE. A task stored
     * with an empty title is a task the reader CAN see, and the whole three-way
     * decision in {@see titleFor()} turns on the key's PRESENCE rather than on
     * its value — which is why every reader of this map uses
     * `array_key_exists()` and never `isset()` or `??`.
     *
     * @param EloquentCollection<int, Task> $tasks
     * @return array<int, string>
     */
    private function titlesOf(EloquentCollection $tasks): array
    {
        $titles = [];

        foreach ($tasks as $task) {
            $titles[(int) $task->id] = (string) $task->title;
        }

        return $titles;
    }
}
