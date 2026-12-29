<?php

namespace App\Services;

use App\Models\Task;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Throwable;

/**
 * Work that comes round again.
 *
 * A rule lives on the CURRENTLY-LIVE occurrence of a series and is repointed at
 * each new one — see the migration for why. This service is the only thing that
 * writes `task_recurrences`, and the only thing that turns a rule into a task.
 *
 * ⚠️ SPAWNING NEVER REQUIRES EDIT RIGHTS, and that is deliberate. The
 * authorisation happened when the rule was written:
 *
 *  - the scheduled spawner has no actor at all, and
 *  - completing what was assigned to you is a COMMENTER-level right, so
 *    requiring edit would mean a recurring task assigned to a commenter
 *    silently stopped repeating the first time they closed one.
 *
 * WRITING a rule does require edit rights, which is where the check belongs.
 *
 * ⚠️ Every read is wrapped. An instance whose table has not been migrated must
 * still complete tasks — a missing recurrence table may cost the next
 * occurrence, but it must never cost the completion.
 *
 * @package App\Services
 */
class TaskRecurrenceService
{
    /**
     * @param TaskService $tasks
     * @param TaskAccessService $access
     */
    public function __construct(
        private readonly TaskService $tasks,
        private readonly TaskAccessService $access
    ) {
    }

    /**
     * The rule on a task, if it has one.
     *
     * @param int $taskId
     * @return object|null
     */
    public function ruleFor(int $taskId): ?object
    {
        try {
            return DB::table('recurrences')->where('task_id', $taskId)->first();
        } catch (Throwable $e) {
            return null;
        }
    }

    /**
     * A rule flattened to the fields the picker needs — the drawer's payload
     * and the sync feed's task row send this one shape.
     *
     * @param object|null $rule A `recurrences` row.
     * @return array<string, mixed>|null
     */
    public static function wire(?object $rule): ?array
    {
        return $rule === null ? null : [
            'frequency' => (string) $rule->frequency,
            'interval' => (int) $rule->interval,
            'weekdays' => (string) ($rule->weekdays ?? ''),
            'mode' => (string) $rule->mode,
            'ends_on' => $rule->ends_on === null ? null : substr((string) $rule->ends_on, 0, 10),
            'max_occurrences' => $rule->max_occurrences === null ? null : (int) $rule->max_occurrences,
        ];
    }

    /**
     * Which of these task ids carry a rule.
     *
     * One query for a whole board, rather than one per card. Returns a set
     * keyed by id so the view can ask `isset()` rather than search a list.
     *
     * @param array<int, int|string> $taskIds
     * @return array<int, bool>
     */
    public function repeatingAmong(array $taskIds): array
    {
        if ($taskIds === []) {
            return [];
        }

        try {
            return DB::table('recurrences')
                ->whereIn('task_id', $taskIds)
                ->pluck('task_id')
                ->mapWithKeys(fn ($id): array => [(int) $id => true])
                ->all();
        } catch (Throwable $e) {
            // No table, no badges. Not a reason to lose the board.
            return [];
        }
    }

    /**
     * Set or replace the rule on a task.
     *
     * @param Task $task
     * @param array<string, mixed> $rule frequency, interval, weekdays, mode,
     *        ends_on, max_occurrences.
     * @param int $actorId
     * @return void
     * @throws TaskAccessDenied
     * @throws TaskRuleViolation
     */
    public function set(Task $task, array $rule, int $actorId): void
    {
        $this->assertCanEdit($task, $actorId);

        // ⚠️ A sub-task cannot repeat. A series of orphans under a parent that
        // does not repeat is not something any screen could show sensibly, and
        // it is not what anybody means by "repeat this".
        if ($task->parent_task_id !== null) {
            throw TaskRuleViolation::subtaskCannotRepeat();
        }

        $frequency = (string) ($rule['frequency'] ?? '');

        if (!in_array($frequency, RecurrenceRule::FREQUENCIES, true)) {
            throw TaskRuleViolation::unknownFrequency();
        }

        $mode = in_array($rule['mode'] ?? '', RecurrenceRule::MODES, true)
            ? (string) $rule['mode']
            : RecurrenceRule::AFTER_COMPLETION;

        $interval = max(1, min(RecurrenceRule::MAX_INTERVAL, (int) ($rule['interval'] ?? 1)));
        $weekdays = RecurrenceRule::parseWeekdays($rule['weekdays'] ?? null);

        $values = [
            'frequency' => $frequency,
            'interval' => $interval,
            'weekdays' => $weekdays === [] ? null : implode(',', $weekdays),
            'mode' => $mode,
            // Only `on_schedule` has a date to run on. Setting one for the
            // other mode would leave the command spawning occurrences the
            // rule says should wait for a completion.
            'next_run_on' => $mode === RecurrenceRule::ON_SCHEDULE
                ? $this->firstRunDate($task, $frequency, $interval, $weekdays)
                : null,
            'ends_on' => $this->dateOrNull($rule['ends_on'] ?? null),
            'max_occurrences' => isset($rule['max_occurrences']) && (int) $rule['max_occurrences'] > 0
                ? (int) $rule['max_occurrences']
                : null,
            'updated_at' => now(),
        ];

        $existing = $this->ruleFor((int) $task->id);

        if ($existing !== null) {
            // ⚠️ `created_by` AND `created_at` LEFT ALONE on a change. They say
            // who set this series up and when, and updateOrInsert() wrote both
            // on the update branch too — so changing weekly to monthly in
            // August made a rule written in January claim it was written in
            // August, and reassigned its authorship to whoever made the edit.
            // The second of those is not cosmetic: spawnDue() records each
            // occurrence against `created_by`.
            DB::table('recurrences')->where('id', (int) $existing->id)->update($values);

            return;
        }

        DB::table('recurrences')->insert($values + [
            'task_id' => (int) $task->id,
            'created_by' => $actorId,
            'created_at' => now(),
        ]);
    }

    /**
     * Stop a task repeating.
     *
     * @param Task $task
     * @param int $actorId
     * @return void
     * @throws TaskAccessDenied
     */
    public function clear(Task $task, int $actorId): void
    {
        $this->assertCanEdit($task, $actorId);

        try {
            DB::table('recurrences')->where('task_id', (int) $task->id)->delete();
        } catch (Throwable $e) {
            // Nothing to undo, and nothing worth failing a request over.
        }
    }

    /**
     * Drop the rules belonging to tasks that are gone.
     *
     * ⚠️ CALLED BY {@see TaskService::delete()}, and it has to be. `tasks` is
     * SOFT-deleted, so the `ON DELETE CASCADE` on `task_recurrences.task_id`
     * fires on a purge and never on the delete a reader performs — the same
     * trap `task_field_values` documents against itself. Without this the rule
     * outlives its task, {@see spawnDue()} still finds it, and the series
     * resurrects on the next scheduled run with nothing left on screen to stop
     * it.
     *
     * No access check: the caller asserted it, and a rule keyed to a task the
     * caller has just deleted is not a wider set than the delete itself.
     *
     * @param int[] $taskIds The deleted task and its descendants.
     * @return void
     */
    public function forgetTasks(array $taskIds): void
    {
        $taskIds = array_values(array_unique(array_map('intval', $taskIds)));

        if ($taskIds === []) {
            return;
        }

        try {
            DB::table('recurrences')->whereIn('task_id', $taskIds)->delete();
        } catch (Throwable $e) {
            // Same reasoning as everywhere else here: a rule nobody could drop
            // is not worth losing the delete over. spawnDue() refuses a trashed
            // anchor as well, so the series still stops.
        }
    }

    /**
     * A task was completed: produce the next one if its rule says so.
     *
     * @param Task $task
     * @param int $actorId
     * @return Task|null The new occurrence, or null if there is not one.
     */
    public function onCompleted(Task $task, int $actorId): ?Task
    {
        $rule = $this->ruleFor((int) $task->id);

        if ($rule === null || $rule->mode !== RecurrenceRule::AFTER_COMPLETION) {
            return null;
        }

        // Anchored on TODAY, not on the old due date. "Every two weeks after I
        // do it" means two weeks from now — anchoring on a due date three weeks
        // overdue would produce an occurrence already late on the day it
        // appears.
        return $this->spawn($rule, $task, Carbon::today(), $actorId);
    }

    /**
     * A task was REOPENED: take back the occurrence its completion produced.
     *
     * ⚠️ THIS IS THE OTHER HALF OF `onCompleted()`, AND WITHOUT IT AN UNDO IS
     * NOT ONE. Completing a repeating task spawns its successor and repoints
     * the rule at it; `TaskService::reopen()` cleared `completed_at` and
     * nothing else, so a reader who took a tick back was left with the task
     * they reopened AND the occurrence that tick had created — two rows where
     * they had one, from a control whose whole promise is putting things back.
     * The front page offers exactly that control beside every tick.
     *
     * ⚠️ ONLY WHERE THE SUCCESSOR IS STILL UNTOUCHED, and "untouched" is asked
     * of the things a person does to a task rather than of a timestamp:
     * finished, time logged against it, or commented on. Any of those and the
     * occurrence is somebody's work now, so it stays and this returns false —
     * the reopen still happens, because refusing to reopen would be a worse
     * answer than an extra row the reader can see and delete. In practice the
     * undo is pressed within seconds and none of them is ever true.
     *
     * ⚠️ AND IT UNDOES THE BOOKKEEPING, NOT JUST THE ROW. `occurrences` counts
     * back down (it is what `max_occurrences` is measured against, so leaving
     * it would shorten the series by one for ever) and the rule is repointed at
     * the task being reopened, which is where it stood before the tick.
     *
     * ⚠️ SOFT-DELETED, NOT ERASED. `tasks` is soft-deleted throughout and the
     * bin is how this product takes things back; an occurrence removed here is
     * removed the same way `TaskService::delete()` removes one, so a reader who
     * wanted it after all can still find it.
     *
     * @param Task $task The occurrence being reopened.
     * @param int $actorId
     * @return bool Whether an occurrence was actually taken back.
     */
    public function onReopened(Task $task, int $actorId): bool
    {
        try {
            $rule = DB::table('recurrences')
                ->where('previous_task_id', (int) $task->id)
                ->where('mode', RecurrenceRule::AFTER_COMPLETION)
                ->first();
        } catch (Throwable $e) {
            // The column is not migrated yet on this instance. A reopen that
            // cannot find its bookkeeping is still a reopen.
            return false;
        }

        if ($rule === null) {
            return false;
        }

        $successor = Task::find((int) $rule->task_id);

        if ($successor === null || !$this->untouched($successor)) {
            return false;
        }

        $successor->updated_by = $actorId;
        $successor->save();
        $successor->delete();

        try {
            DB::table('recurrences')->where('id', (int) $rule->id)->update([
                'task_id' => (int) $task->id,
                'previous_task_id' => null,
                'occurrences' => max(0, (int) $rule->occurrences - 1),
                'updated_at' => now(),
            ]);
        } catch (Throwable $e) {
            // The occurrence is gone; the bookkeeping is not. The next
            // completion repoints the rule anyway.
        }

        return true;
    }

    /**
     * Has anybody done anything to this occurrence since it appeared?
     *
     * ⚠️ ASKED OF ACTS, NOT OF `updated_at`. The spawn itself writes that
     * column — labels, boards and repeating sub-tasks are all copied after the
     * row is created — so a timestamp comparison would answer "touched" for
     * every occurrence this service has ever made.
     *
     * @param Task $task
     * @return bool
     */
    private function untouched(Task $task): bool
    {
        if ($task->completed_at !== null) {
            return false;
        }

        try {
            if (DB::table('time_entries')->where('task_id', (int) $task->id)->exists()) {
                return false;
            }

            if (DB::table('comments')->where('task_id', (int) $task->id)->exists()) {
                return false;
            }
        } catch (Throwable $e) {
            // A table this instance does not have cannot hold anybody's work.
        }

        return true;
    }

    /**
     * Produce every occurrence that is due today, for scheduled rules.
     *
     * ⚠️ ONE OCCURRENCE PER RULE PER RUN, never a catch-up loop. A scheduler
     * that was down for a month has a `next_run_on` a month in the past, and a
     * loop would answer that by creating thirty back-dated tasks nobody can act
     * on. The next date is set from the occurrence just created, so the series
     * resumes from today rather than dragging its backlog forward.
     *
     * @param Carbon|null $today Injected so the command can be tested.
     * @return array{created: int, skipped: int, log: array<int, string>}
     */
    public function spawnDue(?Carbon $today = null): array
    {
        $day = ($today ?? Carbon::today())->startOfDay();
        $result = ['created' => 0, 'skipped' => 0, 'log' => []];

        try {
            $rules = DB::table('recurrences')
                ->where('mode', RecurrenceRule::ON_SCHEDULE)
                ->whereNotNull('next_run_on')
                ->whereDate('next_run_on', '<=', $day->format('Y-m-d'))
                ->get();
        } catch (Throwable $e) {
            $result['log'][] = 'recurrences is not available: ' . $e->getMessage();

            return $result;
        }

        foreach ($rules as $rule) {
            // access-checked: there is no reader here to scope against. This
            // runs from the scheduler, on a rule whose author had edit rights
            // when they wrote it, and it reads exactly the one task the rule
            // names. Adding visibleTo() would need an admin to resolve it for,
            // and the only candidate — the rule's author — may since have lost
            // the space, which would silently stop a series the workspace
            // still depends on.
            $from = Task::withTrashed()->find((int) $rule->task_id);

            // ⚠️ A TRASHED ANCHOR ENDS THE SERIES. `tasks` is soft-deleted, so
            // the FK cascade never fires on the delete a reader performs — and
            // withTrashed() would happily hand back the deleted row and spawn a
            // fresh occurrence from it every run, for ever, with nothing on
            // screen left to stop it. TaskService::delete() drops the rule up
            // front; this is the backstop for rows that predate that, and for
            // any other path that soft-deletes a task.
            if ($from === null || $from->trashed()) {
                $this->deleteRule((int) $rule->id);
                $result['skipped']++;
                continue;
            }

            $created = $this->spawn($rule, $from, $day, (int) ($rule->created_by ?? 0));

            if ($created === null) {
                $result['skipped']++;
                $result['log'][] = sprintf('Rule %d produced nothing (ended, or refused).', (int) $rule->id);
                continue;
            }

            $result['created']++;
            $result['log'][] = sprintf(
                'Task %d: "%s" due %s',
                (int) $created->id,
                (string) $created->title,
                $created->due_date?->format('Y-m-d') ?? '—'
            );
        }

        return $result;
    }

    /**
     * Build the next occurrence and repoint the rule at it.
     *
     * @param object $rule
     * @param Task $from The occurrence being repeated.
     * @param Carbon $anchor The date to count forward from.
     * @param int $actorId
     * @return Task|null Null when the series has ended or the copy failed.
     */
    private function spawn(object $rule, Task $from, Carbon $anchor, int $actorId): ?Task
    {
        if ($this->hasEnded($rule)) {
            $this->deleteRule((int) $rule->id);

            return null;
        }

        $weekdays = RecurrenceRule::parseWeekdays($rule->weekdays ?? null);
        $due = RecurrenceRule::next($anchor, (string) $rule->frequency, (int) $rule->interval, $weekdays);

        // Past the end date is the end of the series, not an occurrence nobody
        // asked for.
        if ($rule->ends_on !== null && $due->gt(Carbon::parse((string) $rule->ends_on)->startOfDay())) {
            $this->deleteRule((int) $rule->id);

            return null;
        }

        try {
            $next = $this->tasks->createForSystem((int) $from->space_id, [
                'title' => (string) $from->title,
                'description' => $from->description,
                // ⚠️ THE SECTION ON THE BOARD THE OCCURRENCE IS CREATED ON,
                // which is the series' home. The other boards it draws on get
                // their membership copied below, each keeping its own section.
                'section_id' => app(TaskSpaceLinkService::class)
                    ->sectionFor((int) $from->id, (int) $from->space_id),
                'assigned_to' => $from->assigned_to,
                // The gap between start and due is part of the task's shape:
                // "prepare three days before" must still be three days before.
                'start_date' => $this->shiftedStart($from, $due),
                'due_date' => $due->format('Y-m-d'),
                'due_time' => $from->due_time,
                // The next stand-up is a quarter of an hour, like this one.
                'duration_minutes' => $from->duration_minutes,
                // No reminder here: TaskReminders::copy() below copies every
                // person's `task_reminders` rows (the column is gone since R3
                // of dev-docs/2026-09-25-multiple-task-reminders.md).
                'priority' => $from->priority,
            ], $actorId > 0 ? $actorId : (int) ($from->created_by ?? 0));
        } catch (Throwable $e) {
            // An assignee who has since lost the space, a section that is gone.
            // The series is not the place to fail loudly — but it must not
            // silently retry the same broken copy every day either, so the rule
            // still advances below.
            $this->advance($rule, $due);

            return null;
        }

        $this->copyLabels((int) $from->id, (int) $next->id);

        // ⚠️ EVERY PERSON'S REMINDERS COPY — "Decided by default" §2 of
        // dev-docs/2026-09-25-multiple-task-reminders.md. An offset copies as
        // it is; an exact `at` shifts by the same whole days as the due date,
        // which is why this needs `$this->daysBetween($from, $due)`.
        app(TaskReminders::class)->copy($from, $next, $this->daysBetween($from, $due));

        $this->copyBoards($from, $next);
        // ⚠️ THE STEPS THE READER MARKED, AND ONLY THOSE. A sub-task is a STEP
        // — part of the method, belonging to the series — or an ITEM, a piece
        // of this occurrence's content that dies with it; the flag is how one
        // says which. Copying wholesale would drift, because this copies from
        // the occurrence just COMPLETED rather than from a template: each month
        // would inherit the last one's ad-hoc additions with nowhere to correct
        // them. An unflagged child is never a source, so it cannot.
        $this->tasks->copyRepeatingDescendants(
            $from,
            $next,
            $actorId > 0 ? $actorId : (int) ($from->created_by ?? 0),
            $this->daysBetween($from, $due)
        );
        $this->repoint($rule, $next, $due, $from);

        return $next;
    }

    /**
     * Put the next occurrence on every board this one is on.
     *
     * ⚠️ THE WORST FAILURE THIS FEATURE HAS, if it is forgotten. A repeating
     * task that quietly stopped appearing on one of its boards next month is
     * not a visible bug — the board simply has one fewer card on it — and
     * nobody discovers it until the work is late.
     *
     * ⚠️ UNSECTIONED ON THE FAR BOARDS. The occurrence keeps its home board's
     * section (createForSystem() is handed it), because that is where the
     * series was written; a section belongs to one board and there is no honest
     * way to guess which one over there means the same.
     *
     * ⚠️ THE SYSTEM ACTOR IS THE SERIES' AUTHOR. This runs from the scheduler,
     * where there is no reader — and `link()` asserts an edit right, which
     * whoever wrote the rule had on every board it was on.
     *
     * ⚠️ EACH BOARD ON ITS OWN, and a refusal on one is not a refusal for the
     * rest. A board the author has since lost costs that board its card, which
     * is a smaller failure than an occurrence that does not exist at all.
     *
     * @param Task $from The occurrence being repeated.
     * @param Task $next The one just created.
     * @return void
     */
    private function copyBoards(Task $from, Task $next): void
    {
        $links = app(TaskSpaceLinkService::class);
        $actorId = (int) ($from->created_by ?? 0);

        if ($actorId <= 0) {
            return;
        }

        foreach ($links->linkedSpaceIds((int) $from->id, true) as $spaceId) {
            if ($spaceId === (int) $next->space_id) {
                continue;
            }

            try {
                $links->link($next, $spaceId, null, $actorId, true);
            } catch (Throwable $e) {
                // See the docblock: one board's card, not the occurrence.
                continue;
            }
        }
    }

    /**
     * The start date of the new occurrence, keeping its distance from the due
     * date.
     *
     * @param Task $from
     * @param Carbon $due
     * @return string|null
     */
    private function shiftedStart(Task $from, Carbon $due): ?string
    {
        if ($from->start_date === null || $from->due_date === null) {
            return null;
        }

        $gap = $from->start_date->diffInDays($from->due_date, false);

        return $due->copy()->subDays((int) abs($gap))->format('Y-m-d');
    }

    /**
     * How far the occurrence moved, in days, so its steps can move with it.
     *
     * ⚠️ MEASURED ON THE DUE DATES, which is what a step is positioned against.
     * A step due ten days before its parent must still be ten days before it
     * next month; carrying its date unchanged would deliver it already overdue,
     * on work that has not started.
     *
     * ⚠️ AND AN UNDATED ANCHOR SHIFTS NOTHING. A series filed under no deadline
     * has no distance to measure, so a dated step under it keeps the date it
     * has rather than being moved by an arbitrary number.
     *
     * @param Task $from The occurrence being repeated.
     * @param Carbon $due The new occurrence's deadline.
     * @return int
     */
    private function daysBetween(Task $from, Carbon $due): int
    {
        if ($from->due_date === null) {
            return 0;
        }

        return (int) $from->due_date->copy()->startOfDay()->diffInDays($due->copy()->startOfDay(), false);
    }

    /**
     * Carry the labels over: they describe the work, and the work is the same.
     *
     * @param int $fromId
     * @param int $toId
     * @return void
     */
    private function copyLabels(int $fromId, int $toId): void
    {
        try {
            $labelIds = DB::table('label_task')->where('task_id', $fromId)->pluck('label_id');

            foreach ($labelIds as $labelId) {
                DB::table('label_task')->insert([
                    'task_id' => $toId,
                    'label_id' => (int) $labelId,
                    'created_at' => now(),
                ]);
            }
        } catch (Throwable $e) {
            // A copy without its chips is still the right task.
        }
    }

    /**
     * Move the rule onto the new occurrence.
     *
     * @param object $rule
     * @param Task $next
     * @param Carbon $due
     * @return void
     */
    private function repoint(object $rule, Task $next, Carbon $due, ?Task $from = null): void
    {
        try {
            DB::table('recurrences')->where('id', (int) $rule->id)->update([
                'task_id' => (int) $next->id,
                // ⚠️ THE ONE STEP BACK AN UNDO NEEDS. Reopening the occurrence
                // that produced this one has to take this one away again, or
                // the reader who undid a tick is left with both — see
                // `onReopened()` below and the migration that added the column.
                'previous_task_id' => $from === null ? null : (int) $from->id,
                'occurrences' => (int) $rule->occurrences + 1,
                // ⚠️ Set from the occurrence just created, NOT stepped from the
                // old value. A scheduler that missed a week would otherwise
                // wake up still behind and spawn again tomorrow, and again the
                // day after, until it caught up.
                'next_run_on' => $rule->mode === RecurrenceRule::ON_SCHEDULE ? $due->format('Y-m-d') : null,
                'updated_at' => now(),
            ]);
        } catch (Throwable $e) {
            // The occurrence exists; the bookkeeping did not. Worth no more
            // than the next run correcting it.
        }
    }

    /**
     * Advance a rule that produced nothing, so it does not retry every day.
     *
     * @param object $rule
     * @param Carbon $due
     * @return void
     */
    private function advance(object $rule, Carbon $due): void
    {
        try {
            DB::table('recurrences')->where('id', (int) $rule->id)->update([
                'next_run_on' => $rule->mode === RecurrenceRule::ON_SCHEDULE ? $due->format('Y-m-d') : null,
                'updated_at' => now(),
            ]);
        } catch (Throwable $e) {
            // Nothing else to try.
        }
    }

    /**
     * Whether this rule has produced everything it was asked for.
     *
     * @param object $rule
     * @return bool
     */
    private function hasEnded(object $rule): bool
    {
        if ($rule->max_occurrences !== null && (int) $rule->occurrences >= (int) $rule->max_occurrences) {
            return true;
        }

        return $rule->ends_on !== null
            && Carbon::parse((string) $rule->ends_on)->startOfDay()->lt(Carbon::today());
    }

    /**
     * The first date a scheduled rule fires on.
     *
     * From the task's own due date when it has one — a monthly report due on
     * the 3rd should next appear on the 3rd — and from today otherwise.
     *
     * @param Task $task
     * @param string $frequency
     * @param int $interval
     * @param int[] $weekdays
     * @return string
     */
    private function firstRunDate(Task $task, string $frequency, int $interval, array $weekdays): string
    {
        $anchor = $task->due_date !== null
            ? $task->due_date->copy()->startOfDay()
            : Carbon::today();

        return RecurrenceRule::next($anchor, $frequency, $interval, $weekdays)->format('Y-m-d');
    }

    /**
     * @param int $ruleId
     * @return void
     */
    private function deleteRule(int $ruleId): void
    {
        try {
            DB::table('recurrences')->where('id', $ruleId)->delete();
        } catch (Throwable $e) {
            // Same reasoning as everywhere else here.
        }
    }

    /**
     * @param mixed $value
     * @return string|null
     */
    private function dateOrNull($value): ?string
    {
        if (!is_string($value) || trim($value) === '') {
            return null;
        }

        try {
            return Carbon::parse($value)->format('Y-m-d');
        } catch (Throwable $e) {
            return null;
        }
    }

    /**
     * @param Task $task
     * @param int $actorId
     * @return void
     * @throws TaskAccessDenied
     */
    private function assertCanEdit(Task $task, int $actorId): void
    {
        $spaceId = (int) $task->space_id;

        if (!$this->access->canView($spaceId, $actorId)) {
            throw TaskAccessDenied::invisible($spaceId, $actorId);
        }

        if (!$this->access->canEdit($spaceId, $actorId)) {
            throw TaskAccessDenied::needsRole($spaceId, $actorId, \App\Models\SpaceMember::ROLE_EDITOR);
        }
    }
}
