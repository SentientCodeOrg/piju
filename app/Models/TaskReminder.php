<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/**
 * One person's reminder for one task — an offset before the due time, or an
 * exact instant. See {@see \App\Services\TaskReminders} for the rules, and
 * {@see \App\Services\TaskReminder} for the pure arithmetic that turns a spec
 * into `remind_at`.
 *
 * ⚠️ `(offset_minutes IS NULL) <> (at IS NULL)`, enforced by a check
 * constraint — exactly one of the two kinds, never both and never neither.
 *
 * @property int $id
 * @property int $tenant_id
 * @property int $task_id
 * @property int $user_id
 * @property int|null $offset_minutes
 * @property \Illuminate\Support\Carbon|null $at
 * @property \Illuminate\Support\Carbon|null $remind_at
 * @property \Illuminate\Support\Carbon|null $sent_at
 */
class TaskReminder extends Model
{
    protected $table = 'task_reminders';
    protected $guarded = ['id'];

    protected $casts = [
        'at' => 'datetime',
        'remind_at' => 'datetime',
        'sent_at' => 'datetime',
        'created_at' => 'datetime',
        'updated_at' => 'datetime',
    ];

    /** At most this many reminders per person per task. */
    public const MAX_PER_PERSON = 5;

    public function task(): BelongsTo
    {
        return $this->belongsTo(Task::class, 'task_id');
    }

    public function admin(): BelongsTo
    {
        return $this->belongsTo(User::class, 'user_id');
    }

    /**
     * The spec this row carries, in the wire shape `task.reminders` and the
     * feed's `my_reminders` both use: `{"offset": 30}` or `{"at": "…Z"}`.
     *
     * @return array{offset?: int, at?: string}
     */
    public function spec(): array
    {
        return $this->offset_minutes !== null
            ? ['offset' => (int) $this->offset_minutes]
            : ['at' => $this->at?->copy()->setTimezone('UTC')->toIso8601String()];
    }
}
