<?php

namespace App\Models;

use App\Casts\EncryptedCredential;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\HasMany;

/**
 * A calendar this reader subscribed to by address.
 *
 * ⚠️ THE URL IS A CREDENTIAL AND MUST NEVER LEAVE THIS OBJECT WHOLE. A
 * published "secret address" is the only thing standing between the internet
 * and somebody's calendar — the same property our own feed tokens have, and
 * `CalendarFeed` hides its token for the same reason. It is `$hidden`, it
 * is not `$fillable`, and the settings screen draws {@see maskedUrl()} rather
 * than the address itself.
 *
 * ⚠️ NOTHING SHOULD `CalendarSubscription::find()` AND THEN SAVE IT.
 * Ownership is the service's job: every mutation goes through one lookup that
 * matches the id AND the owner, the shape {@see CalendarFeed} established.
 *
 * @property int $id
 * @property int $user_id
 * @property string $name
 * @property string|null $url Decrypted on read; null means unreadable
 * @property string|null $color
 * @property bool $is_shown
 * @property string|null $etag
 * @property string|null $last_modified
 * @property \Illuminate\Support\Carbon|null $last_synced_at
 * @property string|null $last_error
 * @property \Illuminate\Support\Carbon|null $last_error_at
 * @property \Illuminate\Support\Carbon|null $created_at
 * @property \Illuminate\Support\Carbon|null $updated_at
 * @property-read \Illuminate\Database\Eloquent\Collection<int, SubscriptionEvent> $events
 *
 * Eloquent's magic static API, which plain PHPStan cannot resolve.
 * @method static CalendarSubscription create(array $attributes)
 * @method static \Illuminate\Database\Eloquent\Builder where(mixed ...$args)
 * @method static \Illuminate\Database\Eloquent\Builder query()
 *
 * @package App\Models
 */
class CalendarSubscription extends Model
{
    /**
     * How many calendars one reader may subscribe to.
     *
     * ⚠️ A CEILING ON A MISTAKE, not on a use. Half a dozen is a real number to
     * keep; a hundred is a script, and every one of them is an outbound fetch
     * this instance makes on a schedule for ever.
     */
    public const MAX_PER_ADMIN = 10;

    /** The longest name the column takes — `name` is varchar(120). */
    public const NAME_MAX = 120;

    /**
     * The colours a subscription may wear.
     *
     * ⚠️ A FIXED LIST, NOT A FREE HEX. The value reaches a `style` attribute,
     * and a closed set is a validation rule that cannot be argued with — see
     * `chipColour()` for the second check that does not trust even this.
     * Chosen to be distinguishable from the priority colours a task chip wears,
     * so a meeting never reads as an urgent deadline.
     *
     * @var array<int, string>
     */
    public const COLOURS = [
        '#4285f4', // blue
        '#0b8043', // green
        '#8e24aa', // purple
        '#e67c73', // salmon
        '#f4b400', // amber
        '#616161', // grey
    ];

    /** What a subscription nobody has coloured wears. */
    public const FALLBACK_COLOUR = 'var(--line-strong)';

    /**
     * What {@see maskedUrl()} answers when the address will not decrypt.
     *
     * ⚠️ A SENTINEL RATHER THAN AN EMPTY STRING, because the screen and the
     * rename fallback both branch on it — an APP_KEY rotation must read as
     * "this needs pasting again", not as a row that lost its name.
     */
    public const UNREADABLE = '?';

    /** @var string */
    protected $table = 'calendar_subscriptions';

    /**
     * ⚠️ `url` IS DELIBERATELY NOT FILLABLE. It is assigned by name, in one
     * place, so a mass-assign from a request payload can never reach it.
     *
     * @var array<int, string>
     */
    protected $fillable = [
        'user_id',
        'name',
        'color',
        'is_shown',
        'etag',
        'last_modified',
        'last_synced_at',
        'last_error',
        'last_error_at',
    ];

    /** @var array<int, string> */
    protected $hidden = ['url'];

    /** @var array<string, string> */
    protected $casts = [
        // EncryptedCredential, not Laravel's `encrypted`: the built-in throws
        // on a value it cannot open, which would turn a rotated APP_KEY into a
        // 500 on the settings page rather than one row saying "unreadable".
        'url' => EncryptedCredential::class,
        'is_shown' => 'boolean',
        'last_synced_at' => 'datetime',
        'last_error_at' => 'datetime',
    ];

    /**
     * The events cached from this subscription.
     *
     * @return HasMany
     */
    public function events(): HasMany
    {
        return $this->hasMany(SubscriptionEvent::class, 'subscription_id');
    }

    /**
     * Whether this subscription can still be fetched.
     *
     * @return bool
     */
    public function isUsable(): bool
    {
        return is_string($this->url) && $this->url !== '';
    }

    /**
     * Enough of the address to recognise it, and not enough to use it.
     *
     * ⚠️ THE HOST AND NOTHING ELSE. The secret in one of these addresses is
     * always in the PATH or the query — `.../basic.ics`, `?token=…` — so the
     * host alone tells the reader which provider a row is for while leaking
     * none of it. Printing the whole URL, even once, puts a live credential in
     * a screenshot and in the browser's page cache.
     *
     * @return string
     */
    public function maskedUrl(): string
    {
        // ⚠️ NULL IS NOT EMPTY, AND THE DIFFERENCE IS WHAT THE READER SEES.
        // EncryptedCredential reports null when the stored ciphertext will not
        // open under the current APP_KEY, and returning '' for that drew a row
        // with a blank host, a name that fell back to the literal "Calendar",
        // and nothing at all to say why. It is a state with a cause and it says
        // so. {@see UNREADABLE}.
        if ($this->url === null) {
            return self::UNREADABLE;
        }

        $url = (string) $this->url;

        if ($url === '') {
            return self::UNREADABLE;
        }

        $host = parse_url($url, PHP_URL_HOST);

        return is_string($host) && $host !== '' ? $host . '/…' : '…';
    }

    /**
     * The colour a chip off this subscription is drawn in.
     *
     * ⚠️ RE-CHECKED AGAINST THE LIST, not merely against a hex shape. The value
     * reaches a `style` attribute; a semicolon inside one opens a second
     * declaration that escaping does not stop, and the closed set makes that
     * unarguable. The same rule the label chip and the field chip follow.
     *
     * @return string
     */
    public function chipColour(): string
    {
        $colour = (string) ($this->color ?? '');

        return in_array($colour, self::COLOURS, true) ? $colour : self::FALLBACK_COLOUR;
    }
}
