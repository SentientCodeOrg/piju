<?php

/**
 * PublishedNote Model
 *
 * One note — or one folder of them — readable by anybody holding its address.
 * {@see PublishedSpace} is the same row one screen back, and every rule it
 * states holds here: the token is a bearer credential, the passphrase is a
 * digest, `user_id` is who the page is rendered AS rather than a record of who
 * pressed publish, and the row is read before any tenant context exists.
 *
 * ⚠️ EXACTLY ONE SUBJECT, checked by the database. A row with a `note_id` is
 * one page; a row with a `folder_id` is a SET, and its membership is whatever
 * is in the folder at the moment somebody opens the link. Moving a note into a
 * published folder publishes it — which is the useful behaviour and the
 * dangerous one at once, and why the notes screen has to say a folder is
 * public where somebody dropping a note on it can see.
 *
 * @package App\Models
 */

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/**
 * @property int $id
 * @property int $space_id
 * @property int|null $note_id
 * @property int|null $folder_id
 * @property int $user_id
 * @property string $token
 * @property string|null $title
 * @property string|null $passphrase_hash
 * @property bool $show_authors
 * @property bool $follow_links
 * @property \Illuminate\Support\Carbon|null $last_viewed_at
 * @property \Illuminate\Support\Carbon|null $created_at
 * @property \Illuminate\Support\Carbon|null $updated_at
 *
 * Eloquent's magic static API, which plain PHPStan cannot resolve.
 * @method static PublishedNote create(array $attributes)
 * @method static \Illuminate\Database\Eloquent\Builder where(mixed ...$args)
 * @method static \Illuminate\Database\Eloquent\Builder query()
 */
class PublishedNote extends Model
{
    /**
     * Shortest passphrase the product will store, matching a board's.
     */
    public const PASSPHRASE_MIN = 6;

    /**
     * Hex characters in an address, matching a board's. The route's own
     * pattern says the same number, and the column is `char(64)`.
     */
    public const TOKEN_LENGTH = 64;

    /** @var string */
    protected $table = 'published_notes';

    /** @var array<int, string> */
    protected $fillable = [
        'space_id',
        'note_id',
        'folder_id',
        'user_id',
        'token',
        'title',
        'passphrase_hash',
        'show_authors',
        'follow_links',
    ];

    /** @var array<string, string> */
    protected $casts = [
        'space_id' => 'integer',
        'note_id' => 'integer',
        'folder_id' => 'integer',
        'user_id' => 'integer',
        'show_authors' => 'boolean',
        'follow_links' => 'boolean',
        'last_viewed_at' => 'datetime',
        'created_at' => 'datetime',
        'updated_at' => 'datetime',
    ];

    /**
     * ⚠️ HIDDEN FROM ARRAY AND JSON, the rule {@see PublishedSpace} states.
     * The token is a bearer credential and the digest is a secret; this model
     * reaches a settings pane that also renders a list, and the address is
     * assembled deliberately by {@see publicPath()}.
     *
     * @var array<int, string>
     */
    protected $hidden = ['token', 'passphrase_hash'];

    /**
     * The note this address publishes, when it publishes one.
     *
     * @return BelongsTo
     */
    public function note(): BelongsTo
    {
        return $this->belongsTo(Note::class, 'note_id');
    }

    /**
     * The folder this address publishes, when it publishes one.
     *
     * @return BelongsTo
     */
    public function folder(): BelongsTo
    {
        return $this->belongsTo(NoteFolder::class, 'folder_id');
    }

    /**
     * The board the published prose lives on.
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
     * ⚠️ `/n/`, BESIDE `/p/` AND NOT UNDER IT. A prefix means one access rule;
     * `/p/{token}` resolves a board publication and a note's token is not one,
     * so sharing the prefix would mean one route asking two tables which
     * answer it — and the 404 for a revoked board link would depend on which
     * table was consulted first. See AGENTS.md, "A board's address".
     *
     * @return string
     */
    public function publicPath(): string
    {
        return '/n/' . $this->token;
    }

    /**
     * Whether this address publishes a folder rather than a single note.
     *
     * @return bool
     */
    public function isFolder(): bool
    {
        return $this->folder_id !== null;
    }

    /**
     * Whether a visitor must type a passphrase before the prose is drawn.
     *
     * @return bool
     */
    public function isLocked(): bool
    {
        return is_string($this->passphrase_hash) && $this->passphrase_hash !== '';
    }
}
