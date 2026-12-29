<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\HasMany;

/**
 * A personal habit the reader checks into — Category C, orgless.
 *
 * @property int $id
 * @property int $user_id
 * @property string $title
 * @property string $frequency
 * @property array $schedule
 * @property string $goal_kind
 * @property int|null $goal_target
 * @property string|null $goal_unit_name
 * @property string $check_mode
 * @property string $duration_kind
 * @property int|null $duration_days
 * @property \Illuminate\Support\Carbon|null $ends_on
 * @property \Illuminate\Support\Carbon|null $starts_on
 * @property \Illuminate\Support\Carbon|null $paused_until
 * @property array $reminders
 * @property string|null $color
 * @property int $position
 * @property bool $reward_enabled
 * @property int $reward_unit
 * @property string|null $reward_aim
 * @property int|null $reward_target
 * @property \Illuminate\Support\Carbon|null $reward_started_on
 * @property \Illuminate\Support\Carbon|null $archived_at
 * @property \Illuminate\Support\Carbon|null $created_at
 * @property \Illuminate\Support\Carbon|null $updated_at
 *
 * @package App\Models
 */
class Habit extends Model
{
    public const FREQUENCY_DAILY = 'daily';
    public const FREQUENCY_WEEKLY = 'weekly';
    public const FREQUENCY_INTERVAL = 'interval';

    public const GOAL_BINARY = 'binary';
    public const GOAL_COUNT = 'count';

    public const CHECK_AUTO = 'auto';
    public const CHECK_MANUAL = 'manual';
    public const CHECK_COMPLETE_ALL = 'complete_all';

    public const DURATION_FOREVER = 'forever';
    public const DURATION_DAYS = 'days';
    public const DURATION_CUSTOM = 'custom';

    protected $table = 'habits';

    protected $guarded = ['id'];

    protected $casts = [
        'user_id' => 'integer',
        'schedule' => 'array',
        'goal_target' => 'integer',
        'duration_days' => 'integer',
        'starts_on' => 'date:Y-m-d',
        'ends_on' => 'date:Y-m-d',
        'paused_until' => 'date:Y-m-d',
        'reminders' => 'array',
        'position' => 'integer',
        'reward_enabled' => 'boolean',
        'reward_unit' => 'integer',
        'reward_target' => 'integer',
        'reward_started_on' => 'date:Y-m-d',
        'archived_at' => 'datetime',
    ];

    /**
     * @return HasMany<HabitCheckin, $this>
     */
    public function checkins(): HasMany
    {
        return $this->hasMany(HabitCheckin::class, 'habit_id');
    }

    /**
     * @return HasMany<HabitRewardEntry, $this>
     */
    public function rewardEntries(): HasMany
    {
        return $this->hasMany(HabitRewardEntry::class, 'habit_id');
    }

    /**
     * @return HasMany<HabitQuote, $this>
     */
    public function quotes(): HasMany
    {
        return $this->hasMany(HabitQuote::class, 'habit_id');
    }
}
