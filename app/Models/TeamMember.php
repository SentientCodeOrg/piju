<?php

/**
 * Team Member Model
 *
 * One admin's membership of one team.
 *
 * The row dies with the account (`user_id` cascades): a membership naming a
 * deleted admin would keep granting space access through every team it is in.
 *
 * @package App\Models
 */

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/**
 * @property int $id
 * @property int $team_id
 * @property int $user_id
 * @property string $role manager | member -- the ROSTER role, never a space rank.
 * @property \Illuminate\Support\Carbon|null $created_at
 *
 * Eloquent's magic static API, which plain PHPStan cannot resolve.
 * @method static TeamMember create(array $attributes)
 * @method static TeamMember|null find(mixed $id)
 * @method static \Illuminate\Database\Eloquent\Builder where(mixed ...$args)
 * @method static \Illuminate\Database\Eloquent\Builder query()
 */
class TeamMember extends Model
{
    protected $table = 'team_members';
    protected $guarded = ['id'];

    /**
     * The table records when the row was written and nothing else — there is
     * no update path for a membership, only add and remove.
     */
    public const UPDATED_AT = null;

    protected $casts = [
        'created_at' => 'datetime',
    ];

    /**
     * The team.
     *
     * @return BelongsTo
     */
    public function team(): BelongsTo
    {
        return $this->belongsTo(Team::class, 'team_id');
    }

    /**
     * The member.
     *
     * @return BelongsTo
     */
    public function admin(): BelongsTo
    {
        return $this->belongsTo(User::class, 'user_id');
    }

    /**
     * Who added them.
     *
     * @return BelongsTo
     */
    public function addedBy(): BelongsTo
    {
        return $this->belongsTo(User::class, 'created_by');
    }
}
