<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

/**
 * One day the reader kept (or progressed) a habit — Category C.
 *
 * ⚠️ `day` IS `date:Y-m-d` — same reasoning as {@see DayClose}: a bare `date`
 * cast would serialise to UTC for JSON and hand east-of-UTC readers yesterday.
 *
 * @property int $id
 * @property int $habit_id
 * @property int $user_id
 * @property \Illuminate\Support\Carbon $day
 * @property int $amount
 * @property string|null $note
 * @property bool $skipped
 * @property \Illuminate\Support\Carbon|null $created_at
 *
 * @package App\Models
 */
class HabitCheckin extends Model
{
    protected $table = 'habit_checkins';

    protected $guarded = ['id'];

    public $timestamps = false;

    protected $casts = [
        'habit_id' => 'integer',
        'user_id' => 'integer',
        'day' => 'date:Y-m-d',
        'amount' => 'integer',
        'skipped' => 'boolean',
        'created_at' => 'datetime',
    ];
}
