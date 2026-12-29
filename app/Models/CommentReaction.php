<?php

/**
 * Task Comment Reaction Model
 *
 * One person's nod at one comment. Readable exactly when that comment is —
 * there is no access rule of its own, and any query that reaches reactions must
 * already have passed the task's space through
 * `App\Services\TaskAccessService`.
 *
 * @package App\Models
 */

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/**
 * @property int $id
 * @property int $comment_id
 * @property int $user_id
 * @property string $emoji
 * @property \Illuminate\Support\Carbon|null $created_at
 *
 * Eloquent's magic static API, which plain PHPStan cannot resolve.
 * @method static CommentReaction create(array $attributes)
 * @method static \Illuminate\Database\Eloquent\Builder where(mixed ...$args)
 * @method static \Illuminate\Database\Eloquent\Builder query()
 */
class CommentReaction extends Model
{
    protected $table = 'comment_reactions';
    protected $guarded = ['id'];

    /**
     * A reaction is posted and withdrawn, never edited: there is nothing on the
     * row an update could change that is not simply a different row.
     */
    public const UPDATED_AT = null;

    protected $casts = [
        'created_at' => 'datetime',
    ];

    /**
     * The comment being reacted to.
     *
     * @return BelongsTo
     */
    public function comment(): BelongsTo
    {
        return $this->belongsTo(Comment::class, 'comment_id');
    }

    /**
     * Who reacted.
     *
     * ⚠️ NOT NULLABLE, unlike a comment's author. What was SAID outlives the
     * account that said it — it is a record of how a decision was reached — but
     * a nod from nobody is a count with no meaning, so the row goes with the
     * account. See the cascade in the migration.
     *
     * @return BelongsTo
     */
    public function admin(): BelongsTo
    {
        return $this->belongsTo(User::class, 'user_id');
    }
}
