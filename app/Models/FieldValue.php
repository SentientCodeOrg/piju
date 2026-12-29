<?php

/**
 * Task Field Value Model
 *
 * One task's answer to one of its board's fields.
 *
 * ⚠️ ONE TEXT COLUMN FOR EVERY TYPE. The type is on the DEFINITION, which is
 * the only row that can say what this string means. Five typed columns would be
 * four nulls per row; a JSON blob per task could not be joined or indexed.
 *
 * ⚠️ AN EMPTY ANSWER IS A DELETED ROW, NOT AN EMPTY STRING. "Not filled in" is
 * one state. Storing '' as well would make two of it, and every reader would
 * have to know that they mean the same thing — which is the kind of rule that
 * holds in the service that wrote it and nowhere else.
 *
 * @package App\Models
 */

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/**
 * @property int $id
 * @property int $task_id
 * @property int $field_id
 * @property string|null $value
 * @property int|null $updated_by
 * @property \Illuminate\Support\Carbon|null $updated_at
 *
 * Eloquent's magic static API, which plain PHPStan cannot resolve.
 * @method static FieldValue create(array $attributes)
 * @method static FieldValue|null find(mixed $id)
 * @method static \Illuminate\Database\Eloquent\Builder where(mixed ...$args)
 * @method static \Illuminate\Database\Eloquent\Builder whereIn(mixed ...$args)
 * @method static \Illuminate\Database\Eloquent\Builder query()
 */
class FieldValue extends Model
{
    protected $table = 'field_values';
    protected $guarded = ['id'];

    /**
     * Written once and rewritten in place; there is no "when was this first
     * answered" question anybody asks of a field value.
     */
    public const CREATED_AT = null;

    protected $casts = [
        'updated_at' => 'datetime',
    ];

    /**
     * The task this answers for.
     *
     * @return BelongsTo
     */
    public function task(): BelongsTo
    {
        return $this->belongsTo(Task::class, 'task_id');
    }

    /**
     * The field being answered.
     *
     * @return BelongsTo
     */
    public function definition(): BelongsTo
    {
        return $this->belongsTo(FieldDefinition::class, 'field_id');
    }
}
