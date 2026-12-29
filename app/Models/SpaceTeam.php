<?php

/**
 * Task Space Team Model
 *
 * A whole team's role on one space.
 *
 * There is no `owner` role here on purpose: ownership carries the right to
 * change membership and delete the space, and that should name a person who can
 * be asked about it, not a group whose roster moves underneath it.
 *
 * @package App\Models
 */

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/**
 * @property int $id
 * @property int $space_id
 * @property int $team_id
 * @property string $role
 * @property int|null $created_by
 * @property \Illuminate\Support\Carbon|null $created_at
 *
 * Eloquent's magic static API, which plain PHPStan cannot resolve.
 * @method static SpaceTeam create(array $attributes)
 * @method static SpaceTeam|null find(mixed $id)
 * @method static \Illuminate\Database\Eloquent\Builder where(mixed ...$args)
 * @method static \Illuminate\Database\Eloquent\Builder query()
 */
class SpaceTeam extends Model
{
    protected $table = 'space_teams';
    protected $guarded = ['id'];

    /**
     * Grants are added, removed, or have their role changed in place; the table
     * carries no updated_at.
     */
    public const UPDATED_AT = null;

    protected $casts = [
        'created_at' => 'datetime',
    ];

    /**
     * The space.
     *
     * @return BelongsTo
     */
    public function space(): BelongsTo
    {
        return $this->belongsTo(Space::class, 'space_id');
    }

    /**
     * The team the role is granted to.
     *
     * @return BelongsTo
     */
    public function team(): BelongsTo
    {
        return $this->belongsTo(Team::class, 'team_id');
    }

    /**
     * Who granted the role.
     *
     * @return BelongsTo
     */
    public function grantedBy(): BelongsTo
    {
        return $this->belongsTo(User::class, 'created_by');
    }
}
