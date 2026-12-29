<?php

namespace App\Models;

use App\Services\ViewPreference;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/**
 * A board that has been published to the web, and the one screen it shows.
 *
 * The row {@see \App\Services\SpacePublication} writes. The token in the
 * address is the whole credential — a visitor has no account to sign into —
 * so nothing here decides access: the service re-asks
 * {@see \App\Services\TaskAccessService} for the PUBLISHER on every fetch and
 * reads every task through `Task::visibleTo()` as them.
 *
 * ⚠️ NOTHING SHOULD `PublishedSpace::find()` AND THEN SAVE IT. Ownership is
 * the service's job, in the shape {@see SavedView} and {@see CalendarFeed}
 * established: every mutation goes through one lookup that matches the board
 * AND asks whether the caller may manage it.
 *
 * @property int $id
 * @property int $space_id
 * @property int $user_id
 * @property string $token
 * @property string $view One of ViewPreference::VIEWS
 * @property string|null $title
 * @property string|null $passphrase_hash
 * @property bool $show_assignees
 * @property bool $show_completed
 * @property \Illuminate\Support\Carbon|null $last_viewed_at
 * @property \Illuminate\Support\Carbon|null $created_at
 * @property \Illuminate\Support\Carbon|null $updated_at
 *
 * Eloquent's magic static API, which plain PHPStan cannot resolve.
 * @method static PublishedSpace create(array $attributes)
 * @method static \Illuminate\Database\Eloquent\Builder where(mixed ...$args)
 * @method static \Illuminate\Database\Eloquent\Builder query()
 *
 * @package App\Models
 */
class PublishedSpace extends Model
{
    /** Hex characters in a token: `random_bytes(32)`, and the route says so. */
    public const TOKEN_LENGTH = 64;

    /** The longest title the service will store — `title` is varchar(160). */
    public const TITLE_MAX = 160;

    /**
     * The shortest passphrase this product will accept on a public board.
     *
     * ⚠️ NOT THE ACCOUNT RULE. A passphrase here guards one board's cards from
     * somebody who already holds a 64-character token; it is typed once, by
     * people who were sent it beside the link, and a policy that made it look
     * like a password would get it written down next to the address it
     * protects.
     */
    public const PASSPHRASE_MIN = 6;

    /** @var string */
    protected $table = 'published_spaces';

    /** @var array<int, string> */
    protected $fillable = [
        'space_id',
        'user_id',
        'token',
        'view',
        'title',
        'passphrase_hash',
        'show_assignees',
        'show_completed',
    ];

    /** @var array<string, string> */
    protected $casts = [
        'space_id' => 'integer',
        'user_id' => 'integer',
        'show_assignees' => 'boolean',
        'show_completed' => 'boolean',
        'last_viewed_at' => 'datetime',
        'created_at' => 'datetime',
        'updated_at' => 'datetime',
    ];

    /**
     * ⚠️ HIDDEN FROM ARRAY AND JSON, the rule {@see CalendarFeed} states. The
     * token is a bearer credential and the digest is a secret; this model
     * reaches a settings pane that also renders a list, and the address is
     * assembled deliberately by {@see publicPath()}. Nothing should be able to
     * leak either by handing the row to `json_encode()`.
     *
     * @var array<int, string>
     */
    protected $hidden = ['token', 'passphrase_hash'];

    /**
     * The board this address publishes.
     *
     * @return BelongsTo
     */
    public function space(): BelongsTo
    {
        return $this->belongsTo(Space::class, 'space_id');
    }

    /**
     * The path a visitor opens, relative to the application root.
     *
     * ⚠️ `/p/`, WHICH IS NOT UNDER `/spaces`. A published board is not the
     * board — it is one screen of it, rendered for somebody with no account,
     * with none of the board's own endpoints reachable from it. Putting it
     * under the address the application serves would make one prefix mean two
     * different access rules, which is the shape of mistake `/spaces` was
     * introduced to end. See AGENTS.md, "A board's address".
     *
     * @return string
     */
    public function publicPath(): string
    {
        return '/p/' . $this->token;
    }

    /**
     * Whether a stored screen is one the product still draws.
     *
     * Rows outlive constants: a view dropped from {@see ViewPreference} would
     * otherwise reach the renderer as a string it has no template for.
     *
     * @param mixed $view
     * @return bool
     */
    public static function isKnownView($view): bool
    {
        return is_string($view) && in_array($view, ViewPreference::VIEWS, true);
    }

    /**
     * Whether this publication asks for a passphrase before it draws anything.
     *
     * @return bool
     */
    public function isLocked(): bool
    {
        return is_string($this->passphrase_hash) && $this->passphrase_hash !== '';
    }
}
