<?php

namespace App\Services;

use App\Contracts\HostClock;
use App\Models\Task;
use App\Models\TaskReminder as TaskReminderRow;
use App\Support\Tenancy\TenantContext;
use DateTimeZone;
use Illuminate\Database\UniqueConstraintViolationException;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;

/**
 * Every rule about `task_reminders` in one place — R1 of
 * dev-docs/2026-09-25-multiple-task-reminders.md (D2).
 *
 * Replaces the reminder half of {@see TaskService} — `applyReminder()`,
 * `recomputeReminder()` and `recomputeRemindersForReader()` — with the
 * per-person table's equivalents. {@see \App\Services\TaskReminder::triggerAt()}
 * (a different class — the pure arithmetic) is unchanged and is what every
 * method below calls to turn a spec into an instant.
 *
 * ⚠️ EACH REMINDER IS ONE PERSON'S. Every method here is handed the user id
 * whose rows it is touching — never the task's `assigned_to`/`created_by` —
 * because decision 3 is "nobody sets a reminder for somebody else."
 *
 * @package App\Services
 */
class TaskReminders
{
    /**
     * Replace one person's whole reminder set on one task.
     *
     * ⚠️ A DIFF, NOT A DELETE-AND-INSERT. `task.reminders` and the web PUT are
     * both idempotent under replay, and a delete-and-insert would clear
     * `sent_at` on every row every time, re-arming a reminder that has
     * already been delivered whenever the same set is sent twice.
     *
     * @param Task $task
     * @param int $userId
     * @param array<int, array{offset?: int, at?: string}> $specs
     * @return \Illuminate\Support\Collection<int, TaskReminderRow>
     * @throws TaskRuleViolation More than {@see TaskReminderRow::MAX_PER_PERSON},
     *         a duplicate spec, or an `at` that is not a valid instant.
     */
    public function replace(Task $task, int $userId, array $specs): \Illuminate\Support\Collection
    {
        $specs = $this->normalise($specs);

        // ⚠️ ONE TRANSACTION, AND A LOST RACE IS A DUPLICATE. Two identical
        // calls at once both read "not there yet" and both insert; the unique
        // key refuses the second, which is the 422 `duplicateReminder()` says,
        // not a 500. The transaction (a savepoint inside a caller's) keeps the
        // refused statement from aborting anybody else's.
        try {
            return DB::transaction(fn () => $this->replaceNormalised($task, $userId, $specs));
        } catch (UniqueConstraintViolationException) {
            throw TaskRuleViolation::duplicateReminder();
        }
    }

    /**
     * @param Task $task
     * @param int $userId
     * @param array<int, array{offset?: int, at?: string}> $specs Already normalised.
     * @return \Illuminate\Support\Collection<int, TaskReminderRow>
     */
    private function replaceNormalised(Task $task, int $userId, array $specs): \Illuminate\Support\Collection
    {
        $zone = $this->zoneFor($userId);
        $allDayHour = TaskSettings::allDayHour();

        $existing = TaskReminderRow::query()
            ->where('task_id', $task->id)
            ->where('user_id', $userId)
            ->get()
            ->keyBy(fn (TaskReminderRow $row): string => $this->key($row->offset_minutes, $row->at?->toIso8601String()));

        $wanted = [];
        foreach ($specs as $spec) {
            $wanted[$this->key($spec['offset'] ?? null, $spec['at'] ?? null)] = $spec;
        }

        // Removed: whatever is stored but no longer wanted.
        //
        // ⚠️ NOT `$existing->only($toDelete)` — Eloquent's Collection::only()
        // treats its argument as PRIMARY KEYS regardless of a custom keyBy(),
        // so it silently matched nothing (or the wrong rows) against this
        // collection's spec-shaped keys. A plain lookup by key is what
        // keyBy() is actually for.
        $toDelete = $existing->keys()->diff(array_keys($wanted));
        if ($toDelete->isNotEmpty()) {
            $deleteIds = $toDelete->map(fn (string $key) => $existing[$key]->id)->all();

            TaskReminderRow::query()
                ->where('task_id', $task->id)
                ->where('user_id', $userId)
                ->whereIn('id', $deleteIds)
                ->delete();
        }

        // Unchanged and new: unchanged rows keep sent_at, new rows are inserted armed.
        foreach ($wanted as $wantedKey => $spec) {
            if ($existing->has($wantedKey)) {
                continue;
            }

            $row = new TaskReminderRow([
                'task_id' => $task->id,
                'user_id' => $userId,
                'offset_minutes' => $spec['offset'] ?? null,
                'at' => $spec['at'] ?? null,
            ]);
            $row->remind_at = $this->trigger($task, $spec, $allDayHour, $zone);
            $row->save();
        }

        return TaskReminderRow::query()
            ->where('task_id', $task->id)
            ->where('user_id', $userId)
            ->orderBy('id')
            ->get();
    }

    /**
     * Recompute every reminder on this task, in each row's OWN owner's zone —
     * called on every due/time/all-day change, the same seam
     * {@see TaskService}'s `applyReminder()` used to be called from.
     *
     * ⚠️ `sent_at` IS CLEARED ONLY WHEN THE MOMENT ACTUALLY MOVES, exactly
     * `applyReminder()`'s rule, applied per row instead of per task.
     *
     * ⚠️ NOT CALLED ON REASSIGNMENT. Decision 5: "reassignment moves
     * nothing" — a row belongs to whoever set it, and moving `assigned_to`
     * does not move who a reminder is for.
     *
     * @param Task $task
     * @return void
     */
    public function rearm(Task $task): void
    {
        $rows = TaskReminderRow::query()->where('task_id', $task->id)->get();

        if ($rows->isEmpty()) {
            return;
        }

        $allDayHour = TaskSettings::allDayHour();

        foreach ($rows as $row) {
            $zone = $this->zoneFor((int) $row->user_id);
            $spec = $row->offset_minutes !== null
                ? ['offset' => (int) $row->offset_minutes]
                : ['at' => $row->at?->copy()->setTimezone('UTC')->toIso8601String()];

            $computed = $this->trigger($task, $spec, $allDayHour, $zone);
            $stored = $row->remind_at?->copy()->setTimezone('UTC')->format('Y-m-d H:i:s');

            if ($stored === $computed) {
                continue;
            }

            $row->remind_at = $computed;
            $row->sent_at = null;
            $row->save();
        }
    }

    /**
     * Recompute every armed, undelivered reminder this person owns, in the
     * zone they have just moved to. Each row is written in its own workspace
     * ({@see TenantContext::actIn()}), and the active one is put back after.
     *
     * @param int $userId
     * @param DateTimeZone $zone
     * @return int How many rows actually moved.
     */
    public function recomputeRemindersForReader(int $userId, DateTimeZone $zone): int
    {
        if ($userId <= 0) {
            return 0;
        }

        $rows = TaskReminderRow::query()
            ->where('user_id', $userId)
            ->whereNull('sent_at')
            ->whereNotNull('remind_at')
            ->get();

        $allDayHour = TaskSettings::allDayHour();
        $moved = 0;
        // ⚠️ WRITES FOLLOW THE ROW. Reads span every membership, but a save is
        // checked against the ACTIVE workspace alone, so a row in another one
        // answered 42501 — and both profile doors swallowed it.
        $active = TenantContext::active();

        try {
            foreach ($rows as $row) {
                $task = Task::query()->whereNull('deleted_at')->whereNull('completed_at')->find($row->task_id);

                if ($task === null) {
                    continue;
                }

                $spec = $row->offset_minutes !== null
                    ? ['offset' => (int) $row->offset_minutes]
                    : ['at' => $row->at?->copy()->setTimezone('UTC')->toIso8601String()];

                $computed = $this->trigger($task, $spec, $allDayHour, $zone);
                $stored = $row->remind_at?->copy()->setTimezone('UTC')->format('Y-m-d H:i:s');

                if ($stored === $computed) {
                    continue;
                }

                TenantContext::actIn((int) $row->tenant_id);
                $row->remind_at = $computed;
                $row->save();
                $moved++;
            }
        } finally {
            TenantContext::actIn($active);
        }

        return $moved;
    }

    /**
     * Copy reminders from one task to another — recurrence's next occurrence,
     * or a duplication.
     *
     * @param Task $from
     * @param Task $to
     * @param int $dayShift Whole days the due date moved by; an `at` shifts by
     *        the same amount, an offset copies unchanged.
     * @param int|null $onlyUserId When given, copy only this person's rows —
     *        "Decided by default" §3: duplicating a section or space copies
     *        only the actor's own reminders, never other people's. Null
     *        copies everybody's — recurrence, §2.
     * @return void
     */
    public function copy(Task $from, Task $to, int $dayShift, ?int $onlyUserId = null): void
    {
        $query = TaskReminderRow::query()->where('task_id', $from->id);

        if ($onlyUserId !== null) {
            $query->where('user_id', $onlyUserId);
        }

        $source = $query->get();

        if ($source->isEmpty()) {
            return;
        }

        $allDayHour = TaskSettings::allDayHour();

        foreach ($source as $row) {
            $zone = $this->zoneFor((int) $row->user_id);

            if ($row->offset_minutes !== null) {
                $spec = ['offset' => (int) $row->offset_minutes];
            } else {
                $shifted = $row->at?->copy()->addDays($dayShift);
                $spec = ['at' => $shifted?->setTimezone('UTC')->toIso8601String()];
            }

            $copy = new TaskReminderRow([
                'task_id' => $to->id,
                'user_id' => $row->user_id,
                'offset_minutes' => $spec['offset'] ?? null,
                'at' => $spec['at'] ?? null,
            ]);
            // The copy has never been sent anything, so it starts armed —
            // never copy sent_at.
            $copy->remind_at = $this->trigger($to, $spec, $allDayHour, $zone);
            $copy->save();
        }
    }

    /**
     * The reader's own reminders on this task, as the wire shape both
     * `task.reminders` and the web drawer's props use.
     *
     * @param int $taskId
     * @param int $userId
     * @return array<int, array{offset?: int, at?: string}>
     */
    public function forTask(int $taskId, int $userId): array
    {
        return TaskReminderRow::query()
            ->where('task_id', $taskId)
            ->where('user_id', $userId)
            ->orderBy('id')
            ->get()
            ->map(fn (TaskReminderRow $row): array => $row->spec())
            ->values()
            ->all();
    }

    /**
     * Every reminder this reader has, across every workspace they belong to,
     * trimmed to tasks they can still see — the feed's `my_reminders` set.
     *
     * @param int $userId
     * @return array<int, array{tenant_id: int, task_id: int, offset?: int, at?: string}>
     */
    public function wholeSetFor(int $userId): array
    {
        // Trimmed to what the reader can still see — `mineArrangement()`'s
        // shape — and to live boards, the send job's own rule: a board lost or
        // deleted keeps its rows but stops ringing on any device.
        // ⚠️ A COMPLETED TASK STAYS IN: the drawer draws its reminders and a
        // reopen must find them. Clients skip it when they ring (`wantedReminders()`).
        $visible = Task::visibleTo($userId)->select('tasks.id');

        $rows = TaskReminderRow::query()
            ->join('tasks', 'tasks.id', '=', 'task_reminders.task_id')
            ->where('task_reminders.user_id', $userId)
            ->whereIn('task_reminders.task_id', $visible)
            ->whereNull('tasks.deleted_at')
            ->whereExists(function ($query): void {
                $query->from('spaces')
                    ->whereColumn('spaces.id', 'tasks.space_id')
                    ->whereNull('spaces.deleted_at');
            })
            ->orderBy('task_reminders.task_id')
            ->orderBy('task_reminders.id')
            ->get([
                'task_reminders.tenant_id',
                'task_reminders.task_id',
                'task_reminders.offset_minutes',
                'task_reminders.at',
            ]);

        return $rows->map(static function (object $row): array {
            $out = ['tenant_id' => (int) $row->tenant_id, 'task_id' => (int) $row->task_id];

            if ($row->offset_minutes !== null) {
                $out['offset'] = (int) $row->offset_minutes;
            } else {
                $out['at'] = Carbon::parse($row->at)->setTimezone('UTC')->toIso8601String();
            }

            return $out;
        })->values()->all();
    }

    /**
     * Validate and normalise a wire-shaped spec list, refusing anything the
     * table's own constraints would reject anyway plus the two rules the
     * schema cannot express: the 5-per-person cap and no duplicate spec.
     *
     * Public so the MCP task tools can ask it BEFORE they create a task.
     *
     * @param array<int, array{offset?: mixed, at?: mixed}> $specs
     * @return array<int, array{offset?: int, at?: string}>
     * @throws TaskRuleViolation
     */
    public function normalise(array $specs): array
    {
        if (count($specs) > TaskReminderRow::MAX_PER_PERSON) {
            throw TaskRuleViolation::tooManyReminders();
        }

        $seen = [];
        $out = [];

        foreach ($specs as $spec) {
            if (!is_array($spec)) {
                throw TaskRuleViolation::badReminderInstant();
            }

            $hasOffset = array_key_exists('offset', $spec) && $spec['offset'] !== null;
            $hasAt = array_key_exists('at', $spec) && $spec['at'] !== null;

            if ($hasOffset === $hasAt) {
                // Both or neither — the check constraint's own rule, refused
                // here so a bad command never reaches the database at all.
                throw TaskRuleViolation::badReminderInstant();
            }

            if ($hasOffset) {
                $offset = (int) $spec['offset'];

                if (!in_array($offset, TaskReminder::OFFSETS, true)) {
                    throw TaskRuleViolation::badReminderInstant();
                }

                $normalised = ['offset' => $offset];
                $key = 'o' . $offset;
            } else {
                $instant = $this->parseInstant($spec['at']);
                $normalised = ['at' => $instant];
                $key = 'a' . $instant;
            }

            if (isset($seen[$key])) {
                throw TaskRuleViolation::duplicateReminder();
            }

            $seen[$key] = true;
            $out[] = $normalised;
        }

        return $out;
    }

    /**
     * An `at` reminder is an ISO-8601 instant, within the next five years. A
     * past instant is accepted — an offline replay can arrive late and it is
     * simply never armed — see D1.
     *
     * @param mixed $raw
     * @return string ISO-8601, UTC.
     * @throws TaskRuleViolation
     */
    private function parseInstant($raw): string
    {
        // ⚠️ STRICT ISO-8601 WITH AN OFFSET OR `Z`. Carbon::parse() alone
        // takes "tomorrow", and a bare wall clock would be read in the
        // server's zone — neither is an instant anybody meant.
        if (!is_string($raw)
            || preg_match('/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:?\d{2})$/', $raw) !== 1) {
            throw TaskRuleViolation::badReminderInstant();
        }

        try {
            $parsed = Carbon::parse($raw);
        } catch (\Throwable) {
            throw TaskRuleViolation::badReminderInstant();
        }

        // A day that does not exist (2026-02-30) parses by rolling over; refuse it.
        if ($parsed->format('Y-m-d') !== substr($raw, 0, 10)) {
            throw TaskRuleViolation::badReminderInstant();
        }

        if ($parsed->gt(Carbon::now()->addYears(5))) {
            throw TaskRuleViolation::badReminderInstant();
        }

        return $parsed->copy()->setTimezone('UTC')->toIso8601String();
    }

    /**
     * The instant one spec fires at, on this task — {@see TaskReminder::triggerAt()}
     * for an offset, or the spec's own instant for an `at` row (dormant, per
     * D2, while the task has no due date — "Decided by default" §4).
     *
     * @param Task $task
     * @param array{offset?: int, at?: string} $spec
     * @param int $allDayHour
     * @param DateTimeZone $zone
     * @return string|null `Y-m-d H:i:s` UTC.
     */
    private function trigger(Task $task, array $spec, int $allDayHour, DateTimeZone $zone): ?string
    {
        if (isset($spec['offset'])) {
            return TaskReminder::triggerAt(
                $task->due_date?->format('Y-m-d'),
                $task->due_time,
                $spec['offset'],
                $allDayHour,
                $zone
            );
        }

        if (!isset($spec['at'])) {
            return null;
        }

        return Carbon::parse($spec['at'])->setTimezone('UTC')->format('Y-m-d H:i:s');
    }

    /**
     * @param int|null $offset
     * @param string|null $at
     * @return string
     */
    private function key(?int $offset, ?string $at): string
    {
        return $offset !== null ? 'o' . $offset : 'a' . $at;
    }

    private function zoneFor(int $userId): DateTimeZone
    {
        return app(HostClock::class)->timezoneFor($userId);
    }
}
