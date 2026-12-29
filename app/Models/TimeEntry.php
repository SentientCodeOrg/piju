<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\SoftDeletes;

/**
 * Time somebody logged against a task.
 *
 * @property int $id
 * @property int $task_id
 * @property int|null $user_id Null once the person who logged it has been erased — "Former member".
 * @property int $minutes
 * @property \Illuminate\Support\Carbon $entry_date
 * @property string|null $note
 * @property string|null $client_token
 *
 * @method static \Illuminate\Database\Eloquent\Builder where(mixed ...$args)
 * @method static \Illuminate\Database\Eloquent\Builder query()
 * @method static TimeEntry|null find(mixed $id)
 */
class TimeEntry extends Model
{
    use SoftDeletes;

    protected $table = 'time_entries';
    protected $guarded = ['id'];

    /**
     * ⚠️ `date:Y-m-d`, for the reason Task's own date casts give: a bare `date`
     * cast serialises to UTC and hands every JSON consumer the day before under
     * any timezone east of it. A day of work logged on the wrong day is the one
     * error this table cannot afford.
     */
    protected $casts = [
        'entry_date' => 'date:Y-m-d',
        'minutes' => 'integer',
        'created_at' => 'datetime',
        'updated_at' => 'datetime',
        'deleted_at' => 'datetime',
    ];

    /**
     * The task these minutes were spent on.
     *
     * @return BelongsTo
     */
    public function task(): BelongsTo
    {
        return $this->belongsTo(Task::class, 'task_id');
    }

    /**
     * Whose minutes these are — not necessarily who typed them in, which is
     * `created_by`.
     *
     * @return BelongsTo
     */
    public function admin(): BelongsTo
    {
        return $this->belongsTo(User::class, 'user_id');
    }
}
