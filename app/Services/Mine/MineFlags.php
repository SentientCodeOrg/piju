<?php

namespace App\Services\Mine;

use App\Contracts\HostClock;
use App\Models\Task;
use App\Services\TaskAccessDenied;
use App\Services\TaskAccessService;
use App\Services\TaskRuleViolation;
use App\Services\TaskSpacePins;
use App\Support\Tenancy\TenantContext;
use Illuminate\Support\Facades\DB;

/**
 * A person's pin, snooze or someday ("parked") on a task — `mine_flags`.
 * dev-docs/2026-10-12-simpler-surface-features.md D1–D4.
 *
 * ⚠️ ONE STATE AT A TIME. Setting one clears the other two; the table's check
 * constraint says the same. A row with no state left is deleted.
 *
 * ⚠️ VIEWING IS ENOUGH, as for reminders: a flag is the reader's own and
 * changes nothing anybody else sees.
 */
final class MineFlags
{
    /** The same number as the rail, {@see TaskSpacePins::LIMIT}. */
    public const PIN_LIMIT = TaskSpacePins::LIMIT;

    /** `pg_advisory_xact_lock` namespace for the pin limit, per user; unique in this product (see GoogleCalendarConnection). */
    private const LOCK_SPACE = 0x6D666C67;

    public function __construct(private readonly TaskAccessService $access)
    {
    }

    /**
     * Apply the keys present in `$changes`; an absent key leaves its state.
     *
     * `pinned` / `parked`: truthy sets, falsy clears. `snoozed_until`: a
     * `Y-m-d` sets, null clears. When more than one key sets a state, the last
     * of pinned, snoozed_until, parked wins — one state at a time.
     *
     * @param int $userId
     * @param Task $task
     * @param array{pinned?: bool|null, snoozed_until?: string|null, parked?: bool|null} $changes
     * @return array{pinned_at: string|null, snoozed_until: string|null, parked_at: string|null}
     * @throws TaskAccessDenied When the task is not one they may see.
     * @throws TaskRuleViolation When a new pin would be the thirteenth live one,
     *         or a snooze does not end after the reader's today (it would hide
     *         nothing and still clear the pin).
     */
    public function set(int $userId, Task $task, array $changes): array
    {
        TenantContext::actIn((int) $task->tenant_id);

        if (!$this->access->canViewTask($task, $userId)) {
            throw new TaskAccessDenied('No access to this task.', (int) $task->space_id, $userId, false);
        }

        $until = $changes['snoozed_until'] ?? null;

        if ($until !== null && $until !== ''
            && (string) $until <= app(HostClock::class)->nowFor($userId)->toDateString()) {
            throw TaskRuleViolation::snoozeNotAhead();
        }

        // The live-pin count and the write under one per-person lock, so two
        // devices flushing a 12th and a 13th pin at once cannot both pass.
        return DB::transaction(function () use ($userId, $task, $changes): array {
            DB::statement('SELECT pg_advisory_xact_lock(?, ?)', [self::LOCK_SPACE, $userId]);

            return $this->write($userId, $task, $changes);
        });
    }

    /**
     * @param array<string, mixed> $changes
     * @return array{pinned_at: string|null, snoozed_until: string|null, parked_at: string|null}
     */
    private function write(int $userId, Task $task, array $changes): array
    {

        $row = DB::table('mine_flags')
            ->where('user_id', $userId)
            ->where('task_id', $task->id)
            ->first(['pinned_at', 'snoozed_until', 'parked_at']);

        $state = [
            'pinned_at' => $row?->pinned_at,
            'snoozed_until' => $row?->snoozed_until,
            'parked_at' => $row?->parked_at,
        ];
        $now = now();

        foreach (['pinned' => 'pinned_at', 'snoozed_until' => 'snoozed_until', 'parked' => 'parked_at'] as $key => $column) {
            if (!array_key_exists($key, $changes)) {
                continue;
            }

            $value = $changes[$key];

            $on = $column === 'snoozed_until'
                ? ($value !== null && $value !== '')
                : filter_var($value, FILTER_VALIDATE_BOOLEAN);

            if (!$on) {
                $state[$column] = null;
                continue;
            }

            // Already in this state: keep its stamp, so a replay or a second
            // press does not move a pin to the top of the band.
            $wanted = $column === 'snoozed_until' ? (string) $value : ($state[$column] ?? $now);
            $state = ['pinned_at' => null, 'snoozed_until' => null, 'parked_at' => null];
            $state[$column] = $wanted;
        }

        if ($state['pinned_at'] !== null && $row?->pinned_at === null
            && $this->livePins($userId, (int) $task->id) >= self::PIN_LIMIT) {
            throw TaskRuleViolation::pinLimitReached(self::PIN_LIMIT);
        }

        if ($state['pinned_at'] === null && $state['snoozed_until'] === null && $state['parked_at'] === null) {
            DB::table('mine_flags')->where('user_id', $userId)->where('task_id', $task->id)->delete();
        } else {
            DB::table('mine_flags')->upsert(
                [['user_id' => $userId, 'task_id' => (int) $task->id, ...$state, 'created_at' => $now, 'updated_at' => $now]],
                ['user_id', 'task_id'],
                ['pinned_at', 'snoozed_until', 'parked_at', 'updated_at']
            );
        }

        return $this->of($userId, (int) $task->id);
    }

    /**
     * The stored state, read back as the wire carries it.
     *
     * @return array{pinned_at: string|null, snoozed_until: string|null, parked_at: string|null}
     */
    public function of(int $userId, int $taskId): array
    {
        $row = DB::table('mine_flags')
            ->where('user_id', $userId)
            ->where('task_id', $taskId)
            ->first(['pinned_at', 'snoozed_until', 'parked_at']);

        $stamp = static fn ($value): ?string => $value === null ? null : \Carbon\CarbonImmutable::parse($value)->toIso8601String();

        return [
            'pinned_at' => $stamp($row?->pinned_at),
            'snoozed_until' => $row?->snoozed_until === null ? null : substr((string) $row->snoozed_until, 0, 10),
            'parked_at' => $stamp($row?->parked_at),
        ];
    }

    /**
     * Each held task's coming-back day (`Y-m-d`), or null for someday — the
     * held list's chip. Same test as {@see Task::scopeHeldBy()}.
     *
     * @return array<int, string|null> task id => day
     */
    public static function heldDays(int $userId, string $today): array
    {
        $days = [];

        foreach (DB::table('mine_flags')->where('user_id', $userId)
            ->where(fn ($held) => $held->whereNotNull('parked_at')->orWhere('snoozed_until', '>', $today))
            ->get(['task_id', 'parked_at', 'snoozed_until']) as $row) {
            $days[(int) $row->task_id] = $row->parked_at !== null ? null : substr((string) $row->snoozed_until, 0, 10);
        }

        return $days;
    }

    /**
     * Every task the reader has pinned or holds back, and their today — the
     * shared `mineFlags` page prop the web row menu reads on any screen. A
     * pin is listed live or not: Unpin is the right word either way.
     *
     * @return array{pinned: list<int>, held: list<int>, today: string}
     */
    public static function readerProp(int $userId): array
    {
        $today = app(HostClock::class)->nowFor($userId)->toDateString();
        $rows = DB::table('mine_flags')->where('user_id', $userId)->get(['task_id', 'pinned_at', 'parked_at', 'snoozed_until']);

        return [
            'pinned' => $rows->whereNotNull('pinned_at')->pluck('task_id')->map(fn ($id): int => (int) $id)->values()->all(),
            'held' => $rows->filter(fn ($row): bool => $row->parked_at !== null
                || ($row->snoozed_until !== null && substr((string) $row->snoozed_until, 0, 10) > $today))
                ->pluck('task_id')->map(fn ($id): int => (int) $id)->values()->all(),
            'today' => $today,
        ];
    }

    /**
     * Pins that count against the limit (D4): on open, unbinned work the
     * reader can still see. A pin on anything else is inert.
     */
    private function livePins(int $userId, int $exceptTaskId): int
    {
        return Task::visibleTo($userId)
            ->whereNull('tasks.completed_at')
            ->where('tasks.id', '!=', $exceptTaskId)
            ->whereExists(fn ($pin) => $pin->from('mine_flags')
                ->whereColumn('mine_flags.task_id', 'tasks.id')
                ->where('mine_flags.user_id', $userId)
                ->whereNotNull('mine_flags.pinned_at'))
            ->count();
    }
}
