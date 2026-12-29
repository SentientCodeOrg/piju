<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

/**
 * A reusable snapshot of one board's vocabulary in a workspace.
 *
 * @property int $id
 * @property int $tenant_id
 * @property string $name
 * @property string|null $description
 * @property array $payload
 * @property array $parts
 * @property int|null $source_space_id
 * @property int $created_by
 * @property int|null $updated_by
 * @property \Illuminate\Support\Carbon|null $created_at
 * @property \Illuminate\Support\Carbon|null $updated_at
 *
 * @package App\Models
 */
class SpaceTemplate extends Model
{
    protected $table = 'space_templates';

    protected $guarded = ['id'];

    protected $casts = [
        'payload' => 'array',
        'parts' => 'array',
        'created_at' => 'datetime',
        'updated_at' => 'datetime',
    ];
}
