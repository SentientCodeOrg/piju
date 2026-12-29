<?php

/**
 * NoteLink Model
 *
 * One reference from a piece of prose to another thing, resolved and written
 * down so the other direction can be asked. See the migration's header for why
 * the alternative — searching every body for `/notes/12/open` on every page
 * load — is not one.
 *
 * ⚠️ DERIVED, NEVER AUTHORED. {@see \App\Services\NoteLinkIndex} deletes a
 * source's rows and writes them again whenever its body is saved; a row that
 * disagrees with the prose is a bug in that class, not a fact. Nothing else
 * writes this model, and a `NoteLink::create()` anywhere else is an index that
 * has stopped being one.
 *
 * ⚠️ THE SHAPE IS CHECKED BY THE DATABASE, not here: exactly one of
 * `from_note_id` / `from_task_id`, and exactly one of `to_note_id` /
 * `to_task_id` / `to_title`. Two check constraints say so, so a bug in the
 * rebuild fails loudly rather than drawing the wrong page in a panel.
 *
 * ⚠️ AND IT CARRIES NO RELATIONS, WHICH IS A DECISION AND NOT AN OMISSION.
 * `fromNote()`, `fromTask()`, `toNote()` and `toTask()` stood here with no
 * caller anywhere, tests included, and they read as the sanctioned way to get
 * at the other end of a row — beside the raw `DB::table('note_links')` queries
 * in {@see \App\Services\NoteLinkIndex}, which look like the shortcut. They are
 * the other way round: a `belongsTo` follows a bare id and carries no
 * `visibleTo()`, so the first person to reach for one would have handed a
 * reader the title of a note on a board they cannot open. Every read of the far
 * end goes through {@see \App\Services\NoteLinkIndex::backlinksFor()}, where the
 * ids are a sub-select inside a scoped query and the scope cannot be forgotten.
 *
 * @package App\Models
 */

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

/**
 * @property int $id
 * @property int $tenant_id
 * @property int $space_id
 * @property int|null $from_note_id
 * @property int|null $from_task_id
 * @property int|null $to_note_id
 * @property int|null $to_task_id
 * @property string|null $to_title The unresolved half of a `[[Wiki-style]]` link
 * @property string|null $wiki_title The title as typed, kept even when resolved
 * @property \Illuminate\Support\Carbon|null $created_at
 * @property \Illuminate\Support\Carbon|null $updated_at
 *
 * Eloquent's magic static API, which plain PHPStan cannot resolve.
 * @method static NoteLink create(array $attributes)
 * @method static \Illuminate\Database\Eloquent\Builder where(mixed ...$args)
 * @method static \Illuminate\Database\Eloquent\Builder query()
 */
class NoteLink extends Model
{
    /** @var string */
    protected $table = 'note_links';

    /** @var array<int, string> */
    protected $fillable = [
        'tenant_id',
        'space_id',
        'from_note_id',
        'from_task_id',
        'to_note_id',
        'to_task_id',
        'to_title',
        'wiki_title',
    ];

    /** @var array<string, string> */
    protected $casts = [
        'tenant_id' => 'integer',
        'space_id' => 'integer',
        'from_note_id' => 'integer',
        'from_task_id' => 'integer',
        'to_note_id' => 'integer',
        'to_task_id' => 'integer',
        'created_at' => 'datetime',
        'updated_at' => 'datetime',
    ];

    /**
     * Whether this row is a `[[Title]]` naming a note that does not exist yet.
     *
     * ⚠️ NOT "the link is broken". Somebody writing `[[Cash-up]]` before that
     * note exists is describing what they mean to write next, and the panel
     * that lists it is the only thing that will ever remind them.
     *
     * @return bool
     */
    public function isUnresolved(): bool
    {
        return $this->to_title !== null;
    }
}
