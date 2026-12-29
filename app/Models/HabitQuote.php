<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/**
 * A stock or custom quote shown on a habit — Category C.
 *
 * @property int $id
 * @property int $habit_id
 * @property int $user_id
 * @property string $source
 * @property string|null $stock_key
 * @property string $body
 * @property bool $enabled
 * @property int $position
 * @property \Illuminate\Support\Carbon|null $created_at
 * @property \Illuminate\Support\Carbon|null $updated_at
 *
 * @package App\Models
 */
class HabitQuote extends Model
{
    public const SOURCE_STOCK = 'stock';
    public const SOURCE_CUSTOM = 'custom';

    protected $table = 'habit_quotes';

    protected $guarded = ['id'];

    protected $casts = [
        'habit_id' => 'integer',
        'user_id' => 'integer',
        'enabled' => 'boolean',
        'position' => 'integer',
    ];

    /**
     * @return BelongsTo<Habit, $this>
     */
    public function habit(): BelongsTo
    {
        return $this->belongsTo(Habit::class, 'habit_id');
    }
}
