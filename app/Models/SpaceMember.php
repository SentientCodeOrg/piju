<?php

/**
 * Task Space Member Model
 *
 * One admin's role on one space, granted directly rather than through a team.
 *
 * A direct row beats whatever a team grant gives the same admin — the
 * resolution lives in `App\Services\TaskAccessService::roleIn()`, which
 * returns the strongest role by any path. The constants below are the
 * vocabulary; the ordering is that service's business, not this model's.
 *
 * @package App\Models
 */

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/**
 * @property int $id
 * @property int $space_id
 * @property int $user_id
 * @property string $role
 * @property int|null $created_by
 * @property \Illuminate\Support\Carbon|null $created_at
 *
 * Eloquent's magic static API, which plain PHPStan cannot resolve.
 * @method static SpaceMember create(array $attributes)
 * @method static SpaceMember|null find(mixed $id)
 * @method static \Illuminate\Database\Eloquent\Builder where(mixed ...$args)
 * @method static \Illuminate\Database\Eloquent\Builder query()
 */
class SpaceMember extends Model
{
    protected $table = 'space_members';
    protected $guarded = ['id'];

    /**
     * Membership is added, removed, or has its role changed in place; the table
     * carries no updated_at.
     */
    public const UPDATED_AT = null;

    /**
     * Everything an editor can do, plus manage membership and delete the space.
     */
    public const ROLE_OWNER = 'owner';

    /**
     * Create, edit, move, complete, comment, attach.
     */
    public const ROLE_EDITOR = 'editor';

    /**
     * Comment and attach; may complete tasks assigned to them; no create/edit.
     */
    public const ROLE_COMMENTER = 'commenter';

    /**
     * Read only.
     */
    public const ROLE_VIEWER = 'viewer';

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
     * The member.
     *
     * @return BelongsTo
     */
    public function admin(): BelongsTo
    {
        return $this->belongsTo(User::class, 'user_id');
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
