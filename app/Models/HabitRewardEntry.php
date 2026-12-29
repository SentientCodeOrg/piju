<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

/**
 * One credit or debit against a habit's play-money stash — Category C.
 *
 * @property int $id
 * @property int $habit_id
 * @property int $user_id
 * @property \Illuminate\Support\Carbon $day
 * @property string $kind
 * @property int $amount
 * @property string $reason
 * @property \Illuminate\Support\Carbon|null $created_at
 *
 * @package App\Models
 */
class HabitRewardEntry extends Model
{
    public const KIND_CREDIT = 'credit';
    public const KIND_DEBIT = 'debit';

    public const REASON_KEPT = 'kept';
    public const REASON_MISS = 'miss';
    public const REASON_STREAK_7 = 'streak_7';
    public const REASON_STREAK_30 = 'streak_30';
    public const REASON_STREAK_100 = 'streak_100';
    public const REASON_PERFECT_WEEK = 'perfect_week';
    public const REASON_COMEBACK = 'comeback';
    public const REASON_NOTE = 'note';

    /** Reasons removed when today's check-in is undone. */
    public const TODAY_REVERSIBLE = [
        self::REASON_KEPT,
        self::REASON_COMEBACK,
        self::REASON_NOTE,
    ];

    protected $table = 'habit_reward_entries';

    protected $guarded = ['id'];

    public $timestamps = false;

    protected $casts = [
        'habit_id' => 'integer',
        'user_id' => 'integer',
        'day' => 'date:Y-m-d',
        'amount' => 'integer',
        'created_at' => 'datetime',
    ];

    public static function streakReason(int $milestone): string
    {
        return 'streak_' . $milestone;
    }
}
