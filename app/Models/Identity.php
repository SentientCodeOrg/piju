<?php

namespace App\Models;

use App\Services\Auth\Social\SocialProviders;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/**
 * One external sign-in belonging to one person.
 *
 * ⚠️ THE PAIR (provider, subject) IS THE IDENTITY. `email` is carried for
 * display and for the linking screen, and is NEVER read to decide who somebody
 * is: matching an arrival to an existing account by address would mean anybody
 * who can set an email at any one instance can take over the account it
 * matches.
 *
 * @property int $id
 * @property int $user_id
 * @property string $provider
 * @property string $subject
 * @property string|null $email
 * @property string|null $display_name
 * @property \Illuminate\Support\Carbon|null $last_seen_at
 *
 * Eloquent's magic static API, which plain PHPStan cannot resolve.
 * @method static Identity create(array $attributes)
 * @method static \Illuminate\Database\Eloquent\Builder where(mixed ...$args)
 * @method static \Illuminate\Database\Eloquent\Builder query()
 *
 * @package App\Models
 */
class Identity extends Model
{
    protected $table = 'identities';
    protected $guarded = ['id'];

    protected $casts = [
        'last_seen_at' => 'datetime',
    ];

    /**
     * The person this identity belongs to.
     *
     * @return BelongsTo
     */
    public function user(): BelongsTo
    {
        return $this->belongsTo(User::class, 'user_id');
    }

    /**
     * The provider's human label, or its slug when it is not configured —
     * which is every row left by the Sentient OS handoff removed 2026-11-19.
     *
     * @return string
     */
    public function label(): string
    {
        return SocialProviders::label((string) $this->provider);
    }
}
