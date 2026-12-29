<?php

/**
 * Task Label Model
 *
 * A label, either scoped to one space or shared across all of them.
 *
 * `space_id` NULL means org-wide. There is deliberately no unique key on
 * (space_id, name) in the schema: MySQL treats every NULL as distinct, so a
 * unique index would police per-space names and quietly permit duplicate
 * org-wide ones. `TaskSpaceService` rejects duplicates on write, where both
 * cases can be checked the same way.
 *
 * @package App\Models
 */

namespace App\Models;

use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\BelongsToMany;

/**
 * @property int $id
 * @property int|null $space_id
 * @property string $name
 * @property string|null $color
 * @property \Illuminate\Support\Carbon|null $created_at
 * @property int|null $created_by
 *
 * Eloquent's magic static API, which plain PHPStan cannot resolve.
 * @method static Label create(array $attributes)
 * @method static Label|null find(mixed $id)
 * @method static \Illuminate\Database\Eloquent\Builder where(mixed ...$args)
 * @method static \Illuminate\Database\Eloquent\Builder query()
 */
class Label extends Model
{
    protected $table = 'labels';
    protected $guarded = ['id'];

    /**
     * Labels are created, renamed in place and deleted; the table carries no
     * updated_at.
     */
    public const UPDATED_AT = null;

    protected $casts = [
        'created_at' => 'datetime',
    ];

    /**
     * The space this label belongs to, or null when it is org-wide.
     *
     * @return BelongsTo
     */
    public function space(): BelongsTo
    {
        return $this->belongsTo(Space::class, 'space_id');
    }

    /**
     * Who created it.
     *
     * @return BelongsTo
     */
    public function creator(): BelongsTo
    {
        return $this->belongsTo(User::class, 'created_by');
    }

    /**
     * Tasks carrying this label.
     *
     * ⚠️ Not access-scoped — a label shared across spaces reaches tasks in
     * spaces the reader may not have. Scope through Task::visibleTo().
     *
     * @return BelongsToMany
     */
    public function tasks(): BelongsToMany
    {
        return $this->belongsToMany(Task::class, 'label_task', 'label_id', 'task_id')
            ->withPivot('created_at');
    }

    /**
     * Whether this label is available in every space.
     *
     * @return bool
     */
    public function isGlobal(): bool
    {
        return $this->space_id === null;
    }

    /**
     * The labels these boards may carry: their own, and their workspaces'
     * shared ones.
     *
     * ⚠️ THE WORKSPACE IS PART OF "SHARED". `space_id IS NULL` alone matches
     * the shared labels of EVERY workspace in `app.tenant_ids`, which holds all
     * of the reader's memberships — RLS does not narrow it to the board's own,
     * and `label_task` has nothing that would refuse the pairing.
     *
     * @param Builder $query
     * @param int|array<int, int> $spaceIds One board, or a span.
     * @return Builder
     */
    public function scopeUsableOn(Builder $query, int|array $spaceIds): Builder
    {
        $spaceIds = array_map('intval', (array) $spaceIds);

        return $query->where(function (Builder $q) use ($spaceIds): void {
            $q->whereIn('labels.space_id', $spaceIds)
                ->orWhere(fn (Builder $q) => $q->whereNull('labels.space_id')->whereIn(
                    'labels.tenant_id',
                    Space::withTrashed()->whereIn('id', $spaceIds)->select('tenant_id')
                ));
        });
    }
}
