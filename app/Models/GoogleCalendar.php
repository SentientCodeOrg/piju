<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/**
 * One calendar inside an attached Google account.
 *
 * A reader's account usually holds several: their own, a team's, and however
 * many holiday calendars they once subscribed to and forgot. `is_shown` is
 * which of them this product draws — seeded from Google's own `selected` flag,
 * then the reader's to change.
 *
 * @property int $id
 * @property int $account_id
 * @property string $google_calendar_id
 * @property string $summary
 * @property string|null $color
 * @property bool $is_primary
 * @property bool $is_shown
 * @property \Illuminate\Support\Carbon|null $created_at
 * @property \Illuminate\Support\Carbon|null $updated_at
 * @property-read GoogleAccount|null $account
 *
 * Eloquent's magic static API, which plain PHPStan cannot resolve.
 * @method static GoogleCalendar create(array $attributes)
 * @method static \Illuminate\Database\Eloquent\Builder where(mixed ...$args)
 * @method static \Illuminate\Database\Eloquent\Builder query()
 *
 * @package App\Models
 */
class GoogleCalendar extends Model
{
    /**
     * What a chip wears when Google names no colour.
     *
     * The product's own neutral, not a guess at one of Google's: an invented
     * colour that happens to match another calendar's would be worse than a
     * plainly neutral one.
     */
    public const FALLBACK_COLOUR = 'var(--line-strong)';

    /** @var string */
    protected $table = 'google_calendars';

    /** @var array<int, string> */
    protected $fillable = [
        'account_id',
        'google_calendar_id',
        'summary',
        'color',
        'is_primary',
        'is_shown',
    ];

    /** @var array<string, string> */
    protected $casts = [
        'is_primary' => 'boolean',
        'is_shown' => 'boolean',
    ];

    /**
     * @return BelongsTo
     */
    public function account(): BelongsTo
    {
        return $this->belongsTo(GoogleAccount::class, 'account_id');
    }

    /**
     * The colour a chip off this calendar is drawn in.
     *
     * ⚠️ RE-CHECKED, NOT TRUSTED. The value reaches a `style` attribute, and it
     * arrives from a third party — the same rule the label chip and the field
     * chip follow, and for the same reason: a semicolon inside a style
     * attribute opens a second declaration that escaping does not stop.
     *
     * @return string A six-digit hex, or the product's neutral.
     */
    public function chipColour(): string
    {
        $hex = (string) ($this->color ?? '');

        return preg_match('/^#[0-9a-fA-F]{6}$/', $hex) === 1 ? $hex : self::FALLBACK_COLOUR;
    }
}
