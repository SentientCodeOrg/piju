<?php

/**
 * Task Space Model
 *
 * The container tasks live in, and the thing access is decided on.
 *
 * ⚠️ Access is a property of the SPACE, never of an individual task. Resolve it
 * only through `App\Services\TaskAccessService` — a second implementation
 * of the rule is how a private space leaks.
 *
 * Called a space and not a board or a project because both words are taken:
 * `OrgBoard`/`BoardService` is the board of directors, and a `Project` is a
 * funded project with a budget.
 *
 * @package App\Models
 */

namespace App\Models;

use App\Services\TaskAccessService;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Database\Eloquent\SoftDeletes;

/**
 * Column annotations, so the product's own code can read a space's attributes
 * without PHPStan treating every one of them as an undefined property. Eloquent
 * resolves these through __get; plain PHPStan cannot see that on its own, and
 * the baseline already carries 1781 findings of exactly this shape.
 *
 * @property int $id
 * @property string $name
 * @property string|null $description
 * @property string|null $color
 * @property string|null $icon
 * @property int|null $project_id
 * @property int|null $owner_user_id
 * ⚠️ Set only on an admin's own personal space, and unique — see
 * {@see \App\Services\TaskSpaceService::personalFor()}. A personal
 * space is an ORDINARY space in every other respect, which is what keeps
 * `tasks.space_id` NOT NULL and "access is a property of the space" true.
 * @property int|null $personal_user_id
 * ⚠️ Set only on the demo board seeded for that admin the first time they
 * open the product — see {@see \App\Services\TaskDemoSpaceService}.
 * It marks WHERE THE BOARD CAME FROM and nothing else: the space is an
 * ordinary one, renamable, emptiable and deletable, and the column exists
 * so the seeder can recognise its own work and the deadlines bell can leave
 * practice tasks out of somebody's inbox.
 * @property int|null $demo_user_id
 * @property string $visibility
 * @property \Illuminate\Support\Carbon|null $archived_at
 * @property \Illuminate\Support\Carbon|null $created_at
 * @property int|null $created_by
 * @property \Illuminate\Support\Carbon|null $updated_at
 * @property int|null $updated_by
 * @property \Illuminate\Support\Carbon|null $deleted_at
 * @property int|null $deleted_by
 *
 * @method static \Illuminate\Database\Eloquent\Builder visibleTo(int $adminId)
 * @method static \Illuminate\Database\Eloquent\Builder active()
 *
 * Eloquent's magic static API, which plain PHPStan cannot resolve.
 * @method static Space create(array $attributes)
 * @method static Space|null find(mixed $id)
 * @method static \Illuminate\Database\Eloquent\Builder where(mixed ...$args)
 * @method static \Illuminate\Database\Eloquent\Builder query()
 * @method static \Illuminate\Database\Eloquent\Builder withTrashed()
 */
class Space extends Model
{
    use SoftDeletes;

    protected $table = 'spaces';
    protected $guarded = ['id'];

    /**
     * Members only. The UI leads with the people picker.
     */
    public const VISIBILITY_PRIVATE = 'private';

    /**
     * Members only, resolved identically to private. The UI leads with the team
     * picker. Kept as a separate value because collapsing the two later is an
     * enum edit, while splitting them later is a data migration.
     */
    public const VISIBILITY_TEAM = 'team';

    /**
     * Every admin who can view the Tasks module.
     */
    // ⚠️ THE VALUE IS `tenant`, THE CONSTANT IS STILL NAMED _MODULE.
    // There is no module gate in this product — the whole application is the
    // module — so the third visibility means "everyone in the tenant", and the
    // baseline migration's CHECK constraint says so. The constant keeps its old
    // name only because ~15 call sites and 9 test files reference it; renaming
    // the symbol is a separate, safe edit. What must not drift again is the
    // VALUE, which is what the database enforces.
    public const VISIBILITY_MODULE = 'tenant';

    protected $casts = [
        'created_at' => 'datetime',
        'updated_at' => 'datetime',
        'archived_at' => 'datetime',
        'deleted_at' => 'datetime',
    ];

    /**
     * Whether this space is one admin's own.
     *
     * ⚠️ THE ONE PLACE THAT ANSWERS IT. A personal space is an ordinary space
     * in every respect except that it may not be shared — no members, no team
     * grant, no visibility other than private — and every refusal that enforces
     * that reads this. `personal_user_id` is unique, so the column is the
     * whole answer; nothing else needs to be consulted.
     *
     * @return bool
     */
    public function isPersonal(): bool
    {
        return $this->personal_user_id !== null;
    }

    /**
     * Whether this is a personal space AND it is THIS reader's own.
     *
     * ⚠️ COMPARED BY ID, NOT MERELY {@see self::isPersonal()} — the same
     * distinction `chrome-side.blade.php` argues for the rail: "'mine' naming
     * a board that is not is the kind of thing that survives until the access
     * rule around it changes." Somebody else's personal board is unreachable
     * by the ordinary visibility scope today, which is exactly why it would be
     * easy to skip this comparison and answer from `isPersonal()` alone — and
     * exactly the answer that stops being safe the day that scope changes.
     *
     * @param int|null $readerId The signed-in reader, never a value taken off
     *        a header, a query parameter or a request body.
     * @return bool
     */
    public function isPersonalMineTo(?int $readerId): bool
    {
        return $this->personal_user_id !== null
            && $readerId !== null
            && (int) $this->personal_user_id === $readerId;
    }

    /**
     * Whether this board is the one the product seeded for somebody to learn on.
     *
     * ⚠️ IT GRANTS AND REFUSES NOTHING. A demo board is an ordinary private
     * space: its owner may rename it, share it, fill it with real work or throw
     * it away, and no write anywhere consults this. It answers two questions
     * only — "has this admin been seeded already" (so a deleted board is never
     * rebuilt) and "may these tasks reach an inbox" (they may not; see
     * `TaskDeadlineService`).
     *
     * @return bool
     */
    public function isDemo(): bool
    {
        return $this->demo_user_id !== null;
    }

    /**
     * What to call this board where a task names the one it came off.
     *
     * ⚠️ ONE ANSWER FOR FOUR SCREENS — a board card, a calendar chip, the
     * Overview row and the drawer under a task's title. Each working it out for
     * itself is how the same task comes to say "My tasks" in one place and
     * "Personal task" in the next.
     *
     * ⚠️ THE PERSONAL BOARD IS NOT NAMED, it is described. Its name is "My
     * tasks", which under a task title reads as a heading rather than as an
     * answer to "whose board is this on".
     *
     * ⚠️ Answered against THE READER, not merely against the column. Another
     * admin's personal board is unreadable by construction, so the two agree
     * today — and if that ever stops being true, "Personal task" must not be
     * said about a board that is somebody else's.
     *
     * ⚠️ AND ONLY FOR A BOARD THE READER CAN SEE. A task reached through a
     * board it was linked onto may be homed on a private one, so a caller asks
     * {@see Task::shownSpace()} for the board — and this says nothing, rather
     * than a name, about one outside `$visibleSpaceIds` all the same.
     *
     * @param int|null $readerId The admin looking at it.
     * @param array<int, int> $visibleSpaceIds The reader's
     *        {@see \App\Services\TaskAccessService::visibleSpaceIds()}.
     * @return string
     */
    public function contextLabel(?int $readerId, array $visibleSpaceIds): string
    {
        if (!in_array((int) $this->id, $visibleSpaceIds)) {
            return '';
        }

        return $readerId !== null
            && $this->personal_user_id !== null
            && (int) $this->personal_user_id === $readerId
                ? __('app.personal_task')
                : (string) $this->name;
    }

    /**
     * What to call this space's audience on screen.
     *
     * ⚠️ ONE ANSWER FOR THREE SCREENS — the spaces list, the board header and
     * the settings masthead all print this, and each working it out for itself
     * is how they come to disagree. A personal space is stored as `private`,
     * which is true and reads wrong: "chosen people only" describes a space
     * somebody could be added to, and this is the one that refuses.
     *
     * @return string
     */
    public function visibilityLabel(): string
    {
        return $this->isPersonal()
            ? __('app.visibility_personal')
            : __('app.visibility_' . $this->visibility);
    }

    /**
     * The same answer in one word, for a header that has no room for the rest.
     *
     * ⚠️ NOT A `str_contains($label, '—')` SPLIT, which is what this nearly
     * was. Three of the four sentences happen to carry an em dash in English
     * and none of them promises to in Italian — "Tutti con il modulo Task" has
     * no dash at all — so a header parsing the label for its own first half
     * would print the whole sentence in one language and a word in another.
     * Four keys, stated.
     *
     * @return string
     */
    public function visibilityWord(): string
    {
        return $this->isPersonal()
            ? __('app.visibility_short_personal')
            : __('app.visibility_short_' . $this->visibility);
    }

    /**
     * Admins granted a role on this space directly.
     *
     * @return HasMany
     */
    public function members(): HasMany
    {
        return $this->hasMany(SpaceMember::class, 'space_id');
    }

    /**
     * Teams granted a role on this space.
     *
     * @return HasMany
     */
    public function teamGrants(): HasMany
    {
        return $this->hasMany(SpaceTeam::class, 'space_id');
    }

    // ⚠️ NO project() RELATION HERE, AND THE COLUMN IT READ IS VESTIGIAL.
    // `spaces.project_id` survives, nullable and unread, because dropping a
    // column is the one migration this extraction did not need to risk -- see
    // the note at the head of the schema migration. The relation is gone
    // because App\Models\Project belongs to Sentient OS's Projects module, and
    // that link is the whole coupling this application was extracted out of. It
    // was measured before the extraction and held ZERO rows on all three
    // production instances.

    /**
     * The admin who owns the space.
     *
     * @return BelongsTo
     */
    public function owner(): BelongsTo
    {
        return $this->belongsTo(User::class, 'owner_user_id');
    }

    /**
     * Who created the space.
     *
     * @return BelongsTo
     */
    public function creator(): BelongsTo
    {
        return $this->belongsTo(User::class, 'created_by');
    }

    /**
     * Who last updated the space.
     *
     * @return BelongsTo
     */
    public function updater(): BelongsTo
    {
        return $this->belongsTo(User::class, 'updated_by');
    }

    /**
     * Only spaces this admin may read.
     *
     * @param \Illuminate\Database\Eloquent\Builder $query
     * @param int $adminId
     * @return \Illuminate\Database\Eloquent\Builder
     */
    public function scopeVisibleTo($query, int $adminId)
    {
        return $query->whereIn('id', app(TaskAccessService::class)->visibleSpaceIds($adminId));
    }

    /**
     * Spaces still in use.
     *
     * @param \Illuminate\Database\Eloquent\Builder $query
     * @return \Illuminate\Database\Eloquent\Builder
     */
    public function scopeActive($query)
    {
        return $query->whereNull('archived_at');
    }

    /**
     * Whether this space is readable by anyone holding the module.
     *
     * Convenience for display only — it is NOT an access check. Ask
     * TaskAccessService.
     *
     * @return bool
     */
    public function isModuleWide(): bool
    {
        return $this->visibility === self::VISIBILITY_MODULE;
    }
}
