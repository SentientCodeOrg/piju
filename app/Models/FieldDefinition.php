<?php

/**
 * Task Field Definition Model
 *
 * One field a board defines for itself — a client, a budget line, a stage.
 *
 * ⚠️ THE FIELD BELONGS TO THE SPACE, NOT TO THE PRODUCT. Two boards may both
 * have a "Stage" and mean different things by it, and neither is wrong. That is
 * why there is no org-wide variant here and no uniqueness across spaces: the
 * scope of the name is the board it was defined on.
 *
 * The type lives here and nowhere else. `task_field_values.value` is TEXT for
 * every type, so this row is the only thing that can say what a stored string
 * means — {@see \App\Services\TaskFieldService} validates against it on
 * write, and every reader formats through it.
 *
 * @package App\Models
 */

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;

/**
 * @property int $id
 * @property int $space_id
 * @property string $name
 * @property string $type
 * @property string|null $template_key
 * @property string|null $options
 * @property int $position
 * @property string|null $client_token
 * @property int|null $created_by
 * @property \Illuminate\Support\Carbon|null $created_at
 * @property \Illuminate\Support\Carbon|null $updated_at
 *
 * Eloquent's magic static API, which plain PHPStan cannot resolve.
 * @method static FieldDefinition create(array $attributes)
 * @method static FieldDefinition|null find(mixed $id)
 * @method static \Illuminate\Database\Eloquent\Builder where(mixed ...$args)
 * @method static \Illuminate\Database\Eloquent\Builder whereIn(mixed ...$args)
 * @method static \Illuminate\Database\Eloquent\Builder query()
 */
class FieldDefinition extends Model
{
    protected $table = 'field_definitions';
    protected $guarded = ['id'];

    public const TYPE_TEXT = 'text';
    public const TYPE_NUMBER = 'number';
    public const TYPE_DATE = 'date';
    public const TYPE_SELECT = 'select';
    public const TYPE_CHECKBOX = 'checkbox';

    /**
     * Every type this product knows how to store, validate and draw.
     *
     * ⚠️ Adding one here is not enough: the service has to be able to validate
     * it, the drawer has to be able to draw a control for it, and the list has
     * to be able to print it. A type that only exists in this array is a column
     * of blanks.
     */
    public const TYPES = [
        self::TYPE_TEXT,
        self::TYPE_NUMBER,
        self::TYPE_DATE,
        self::TYPE_SELECT,
        self::TYPE_CHECKBOX,
    ];

    protected $casts = [
        'created_at' => 'datetime',
        'updated_at' => 'datetime',
    ];

    /**
     * The board this field belongs to.
     *
     * @return BelongsTo
     */
    public function space(): BelongsTo
    {
        return $this->belongsTo(Space::class, 'space_id');
    }

    /**
     * Every task's answer to this field.
     *
     * ⚠️ Not access-scoped. Reading values through here reaches every task in
     * the space regardless of the reader — which is fine, because the space is
     * what access is decided on and the caller resolved it. Do not use it to
     * cross into another space's tasks.
     *
     * @return HasMany
     */
    public function values(): HasMany
    {
        return $this->hasMany(FieldValue::class, 'field_id');
    }

    /**
     * The choices, for a select. Empty for every other type.
     *
     * ⚠️ ITS CONTRACT DID NOT CHANGE WHEN COLOURS ARRIVED: a flat list of
     * labels, which is what every reader in the product already asks for. The
     * colour is a separate question with a separate method, so nothing that
     * exists had to learn that choices grew a second half.
     *
     * ⚠️ Defensive: the column is TEXT holding JSON, and a row written before
     * a validation rule existed — or by hand — must produce an empty list
     * rather than an exception on a settings page somebody just opened.
     *
     * @return array<int, string>
     */
    public function choices(): array
    {
        return array_column($this->choicePairs(), 'label');
    }

    /**
     * The colour each choice is drawn in, keyed by its label.
     *
     * Only the choices that have one: a board that never opened the swatch has
     * an empty map here, and every surface then draws the plain text it always
     * did.
     *
     * @return array<string, string> [label => six-digit hex]
     */
    public function choiceColors(): array
    {
        $colors = [];

        foreach ($this->choicePairs() as $pair) {
            if ($pair['color'] !== null) {
                $colors[$pair['label']] = $pair['color'];
            }
        }

        return $colors;
    }

    /**
     * The stored choices, decoded, in the one shape the rest of this class
     * reads them in.
     *
     * ⚠️ TWO STORED SHAPES, ONE READ SHAPE. `["To do", …]` is what every board
     * has today and what is still written back whenever no choice has a colour;
     * `[{"label": "To do", "color": "#94a3b8"}, …]` is what a board that set
     * one gets. Deciding which is which HERE is what keeps that fork out of
     * every caller.
     *
     * ⚠️ THE HEX IS RE-CHECKED, not trusted, because it ends up in a `style`
     * attribute — the same rule `label-chip` follows for a label's colour.
     * Blade escapes the quotes; it does not stop a semicolon from opening a
     * second declaration. A colour that fails the check is dropped and the
     * choice renders plain, which is the harmless half of the fork.
     *
     * @return array<int, array{label: string, color: string|null}>
     */
    public function choicePairs(): array
    {
        if ($this->type !== self::TYPE_SELECT || $this->options === null) {
            return [];
        }

        $decoded = json_decode((string) $this->options, true);

        if (!is_array($decoded)) {
            return [];
        }

        $pairs = [];
        $seen = [];

        foreach ($decoded as $choice) {
            if (is_array($choice)) {
                $label = isset($choice['label']) && is_scalar($choice['label'])
                    ? trim((string) $choice['label'])
                    : '';
                $color = isset($choice['color']) && is_scalar($choice['color'])
                    ? (string) $choice['color']
                    : '';
            } else {
                $label = is_scalar($choice) ? trim((string) $choice) : '';
                $color = '';
            }

            // Blanks dropped, and duplicates with them: two identical entries
            // in a dropdown are indistinguishable to the reader, so the second
            // is not a thing anybody could have meant.
            if ($label === '' || isset($seen[$label])) {
                continue;
            }

            $seen[$label] = true;

            $pairs[] = [
                'label' => $label,
                'color' => preg_match('/^#[0-9a-fA-F]{6}$/', $color) === 1 ? $color : null,
            ];
        }

        return $pairs;
    }

    /**
     * Whether this field was made from one of the product's starting points.
     *
     * @return bool
     */
    public function isTemplated(): bool
    {
        return is_string($this->template_key) && $this->template_key !== '';
    }
}
