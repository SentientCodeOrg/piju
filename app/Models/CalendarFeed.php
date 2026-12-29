<?php

namespace App\Models;

use App\Services\MyTaskQuery;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/**
 * A calendar subscription address, and the question it answers.
 *
 * The row {@see \App\Services\TaskCalendarFeedService} writes. The token
 * is the whole credential — a calendar client cannot log in — so nothing here
 * decides access: the service re-asks {@see \App\Services\TaskAccessService}
 * and reads through `Task::visibleTo()` on every fetch.
 *
 * ⚠️ NOTHING SHOULD `CalendarFeed::find()` AND THEN SAVE IT. Ownership is
 * the service's job, in the shape {@see SavedView} established: every
 * mutation goes through one lookup that matches the owner.
 *
 * @property int $id
 * @property int $user_id
 * @property string $token
 * @property string $kind One of self::KINDS
 * @property string|null $scope A MyTaskQuery scope when kind=mine
 * @property int|null $space_id A space id when kind=space
 * @property string $name
 * @property bool $include_completed
 * @property bool $include_time_blocks
 * @property \Illuminate\Support\Carbon|null $last_used_at
 * @property \Illuminate\Support\Carbon|null $created_at
 * @property \Illuminate\Support\Carbon|null $updated_at
 *
 * Eloquent's magic static API, which plain PHPStan cannot resolve.
 * @method static CalendarFeed create(array $attributes)
 * @method static \Illuminate\Database\Eloquent\Builder where(mixed ...$args)
 * @method static \Illuminate\Database\Eloquent\Builder query()
 *
 * @package App\Models
 */
class CalendarFeed extends Model
{
    /** Everything on the reader's own plate, wherever it lives. */
    public const KIND_MINE = 'mine';

    /** One space, as everybody who can read that space sees it. */
    public const KIND_SPACE = 'space';

    /** @var array<int, string> */
    public const KINDS = [self::KIND_MINE, self::KIND_SPACE];

    /** The longest name the service will store — `name` is varchar(120). */
    public const NAME_MAX = 120;

    /** Hex characters in a token: `random_bytes(32)`, and the route says so. */
    public const TOKEN_LENGTH = 64;

    /**
     * How many feeds one admin may mint.
     *
     * ⚠️ A CEILING ON A MISTAKE, not on a use. Three or four is a real number
     * of calendars to keep; a hundred rows means a script, or somebody clicking
     * "new feed" instead of "copy address", and every one of them is a live
     * credential nobody is watching.
     */
    public const MAX_PER_ADMIN = 20;

    /** @var string */
    protected $table = 'calendar_feeds';

    /** @var array<int, string> */
    protected $fillable = [
        'user_id',
        'token',
        'kind',
        'scope',
        'space_id',
        'name',
        'include_completed',
        // ⚠️ FILLABLE, BUT NOTHING PASSES IT TO `create()`. A feed is minted
        // without blocks and the reader turns them on afterwards — see
        // TaskCalendarFeedService::setIncludeTimeBlocks(), and the note on the
        // migration about why this one is not a default anybody inherits.
        'include_time_blocks',
    ];

    /** @var array<string, string> */
    protected $casts = [
        'user_id' => 'integer',
        'space_id' => 'integer',
        'include_completed' => 'boolean',
        // ⚠️ A CAST FOR A COLUMN AN OLD INSTANCE MAY NOT HAVE, which is safe
        // and is the young-column guard for free: Eloquent casts attributes it
        // actually loaded, so on a database without the column the property is
        // simply absent and reads as null — falsy, which is "no blocks". The
        // feed degrades to what it always answered rather than throwing.
        'include_time_blocks' => 'boolean',
        'last_used_at' => 'datetime',
        'created_at' => 'datetime',
        'updated_at' => 'datetime',
    ];

    /**
     * ⚠️ HIDDEN FROM ARRAY AND JSON. The token is a bearer credential, and this
     * model reaches a Blade view that also renders a list. The address is
     * assembled deliberately, by the one accessor below; nothing should be able
     * to leak it by handing the row to `json_encode()`.
     *
     * @var array<int, string>
     */
    protected $hidden = ['token'];

    /**
     * The space this feed answers about, when it answers about one.
     *
     * @return BelongsTo
     */
    public function space(): BelongsTo
    {
        return $this->belongsTo(Space::class, 'space_id');
    }

    /**
     * The path a calendar client subscribes to, relative to the app root.
     *
     * ⚠️ `.ics` ON THE END, and it is not decoration: Outlook and several
     * smaller clients decide what a subscription is by the extension before
     * they ever read a Content-Type header.
     *
     * @return string
     */
    public function feedPath(): string
    {
        return '/feed/' . $this->token . '.ics';
    }

    /**
     * Whether a stored scope is one My Tasks still understands.
     *
     * Rows outlive constants: a scope dropped from {@see MyTaskQuery} would
     * otherwise reach the query as a string it silently ignores.
     *
     * @param mixed $scope
     * @return bool
     */
    public static function isKnownScope($scope): bool
    {
        return is_string($scope) && in_array($scope, MyTaskQuery::SCOPES, true);
    }
}
