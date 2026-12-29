<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Model;

/**
 * A named arrangement of one board: which view, filtered and ordered how.
 *
 * The row {@see App\Services\TaskSavedViewService} writes. It is the
 * deliberate half of the pair — {@see App\Services\ViewState} remembers
 * what somebody last had on screen, which is an accident of what they did most
 * recently; this is what they arrived at on purpose and want back by name.
 *
 * ⚠️ OWNERSHIP IS THE SERVICE'S JOB, NOT THIS CLASS'S. Every mutation there
 * goes through one lookup that matches the owner, in the shape
 * {@see App\Services\Admin\SavedViewService} established. Nothing should
 * `SavedView::find()` and then save it.
 *
 * @property int $id
 * @property int $space_id
 * @property int|null $user_id
 * @property int|null $created_by
 * @property string $visibility
 * @property string $name
 * @property string $view
 * @property string|null $scope NULL = a board view; else one of MyTaskQuery::SCOPES — a My Tasks view
 * @property string $state
 * @property bool $is_default
 * @property string|null $mode One of CalendarWindow::MODES; null unless $view is 'calendar'.
 * @property string|null $client_token `view.create`'s replay guard, globally unique; null for a view made on the web.
 *
 * @package App\Models
 */
class SavedView extends Model
{
    /** Owned by one reader, and invisible to everybody else. */
    public const PRIVATE = 'private';

    /**
     * Owned by the board, and offered to everybody who can open it.
     *
     * ⚠️ NOT WRITTEN YET. The column exists so that turning sharing on is not
     * a migration that has to invent an author for every row already saved —
     * see the migration. {@see TaskSavedViewService} refuses to create one.
     */
    public const SHARED = 'space';

    /** @var array<int, string> */
    public const VISIBILITIES = [self::PRIVATE, self::SHARED];

    /** The longest name the service will store. */
    public const NAME_MAX = 120;

    /** @var string */
    protected $table = 'saved_views';

    /** @var array<int, string> */
    protected $fillable = [
        'space_id',
        'user_id',
        'created_by',
        'visibility',
        'name',
        'view',
        'scope',
        'state',
        'is_default',
        'mode',
        'client_token',
    ];

    /**
     * The replay key is the queue's, never a page's — `MineWirePropsContractTest`
     * holds `savedViews` to what props.ts declares.
     *
     * @var array<int, string>
     */
    protected $hidden = ['client_token'];

    /** @var array<string, string> */
    protected $casts = [
        'space_id' => 'integer',
        'user_id' => 'integer',
        'created_by' => 'integer',
        'is_default' => 'boolean',
        'created_at' => 'datetime',
        'updated_at' => 'datetime',
    ];

    /**
     * The views one reader may open on one board.
     *
     * ⚠️ THE BOARD'S OWN VIEWS ARE IN HERE TOO, though nothing writes one yet.
     * Stating it now means the picker, the default resolution and the tests are
     * already written against the shape sharing will have, rather than against
     * a `where('user_id', $id)` that has to be found and widened later.
     *
     * @param Builder $query
     * @param int $spaceId
     * @param int $adminId
     * @return Builder
     */
    public function scopeReadableBy(Builder $query, int $spaceId, int $adminId): Builder
    {
        return $query->where('space_id', $spaceId)
            ->where(static function (Builder $scoped) use ($adminId): void {
                $scoped->where('user_id', $adminId)->orWhereNull('user_id');
            });
    }
}
