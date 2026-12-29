<?php

/**
 * Team Model
 *
 * A named group of admins, grantable to a task space in one row.
 *
 * Owned by the Tasks module until a second consumer appears — the table name is
 * deliberately generic because ticket assignment groups and notification
 * audiences are the obvious future callers.
 *
 * @package App\Models
 */

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;

/**
 * @property int $id
 * @property string $name
 * @property string|null $description
 * @property int|null $created_by
 * @property \Illuminate\Support\Carbon|null $created_at
 * @property \Illuminate\Support\Carbon|null $updated_at
 * @property \Illuminate\Support\Carbon|null $archived_at
 *
 * Eloquent's magic static API, which plain PHPStan cannot resolve.
 * @method static Team create(array $attributes)
 * @method static Team|null find(mixed $id)
 * @method static \Illuminate\Database\Eloquent\Builder where(mixed ...$args)
 * @method static \Illuminate\Database\Eloquent\Builder query()
 * @method static \Illuminate\Database\Eloquent\Builder active()
 */
class Team extends Model
{
    protected $table = 'teams';
    protected $guarded = ['id'];

    protected $casts = [
        'created_at' => 'datetime',
        'updated_at' => 'datetime',
        'archived_at' => 'datetime',
    ];

    /**
     * Membership rows for this team.
     *
     * @return HasMany
     */
    public function members(): HasMany
    {
        return $this->hasMany(TeamMember::class, 'team_id');
    }

    /**
     * The admins in this team.
     *
     * @return \Illuminate\Database\Eloquent\Relations\BelongsToMany
     */
    public function admins()
    {
        // ⚠️ `role`, NOT `created_by`. This asked for a column `team_members`
        // does not have — the table carries the manager/member role instead,
        // and Postgres answers a pivot naming a missing column with 42703. It
        // fired only once a team had rows to load, so a workspace with no
        // teams never reached it.
        return $this->belongsToMany(User::class, 'team_members', 'team_id', 'user_id')
            ->withPivot('role', 'created_at');
    }

    /**
     * Spaces this team has been granted a role on.
     *
     * @return HasMany
     */
    public function spaceGrants(): HasMany
    {
        return $this->hasMany(SpaceTeam::class, 'team_id');
    }

    /**
     * Who created the team.
     *
     * @return BelongsTo
     */
    public function creator(): BelongsTo
    {
        return $this->belongsTo(User::class, 'created_by');
    }

    /**
     * Teams still in use — archived ones keep their grants but leave the pickers.
     *
     * @param \Illuminate\Database\Eloquent\Builder $query
     * @return \Illuminate\Database\Eloquent\Builder
     */
    public function scopeActive($query)
    {
        return $query->whereNull('archived_at');
    }
}
