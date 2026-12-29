<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

/**
 * Person-level habits settings — Category C, orgless.
 *
 * No row means the tracker is enabled and the play-money currency is EUR.
 *
 * @property int $id
 * @property int $user_id
 * @property bool $enabled
 * @property string $reward_currency
 * @property bool $reminders_respect_quiet_hours
 * @property \Illuminate\Support\Carbon|null $created_at
 * @property \Illuminate\Support\Carbon|null $updated_at
 *
 * @package App\Models
 */
class HabitPreference extends Model
{
    protected $table = 'habit_preferences';

    protected $guarded = ['id'];

    protected $casts = [
        'user_id' => 'integer',
        'enabled' => 'boolean',
        'reminders_respect_quiet_hours' => 'boolean',
    ];
}
