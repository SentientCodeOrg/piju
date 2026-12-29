<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

/**
 * One meeting this reader has told the calendar to draw faintly.
 *
 * ⚠️ NOT A DELETE, AND THE WORD MATTERS. The chip stays on the grid at a third
 * of its opacity — the reader is still busy at that hour, and a calendar that
 * dropped the event would answer "am I free on Tuesday?" with a lie. What is
 * being said is "I know about this one, stop shouting at me", which is a
 * different sentence from "this is not happening".
 *
 * ⚠️ KEYED BY GOOGLE'S OWN EVENT ID, never by `google_events.id`. That table is
 * a cache {@see \App\Services\Google\GoogleCalendarSync} DELETES and re-inserts
 * on every run, so a surrogate key would make every hide last fifteen minutes.
 * With `singleEvents=true` each occurrence of a repeating meeting carries its
 * own id, so hiding one Tuesday hides one Tuesday.
 *
 * ⚠️ AND IT OUTLIVES THE EVENT ROW ON PURPOSE. No foreign key: the row it names
 * is rebuilt from scratch every sync and may be outside the cached window
 * entirely. A hide that vanished when the reader scrolled past six months would
 * come back the moment they scrolled into it again.
 *
 * ⚠️ ONE PERSON'S ANSWER. Every read of this table is `WHERE user_id = ?` and
 * no request carries an id — see {@see \App\Services\Google\GoogleEventHides}.
 *
 * @property int $id
 * @property int $user_id
 * @property string $google_event_id
 * @property \Illuminate\Support\Carbon|null $created_at
 *
 * Eloquent's magic static API, which plain PHPStan cannot resolve.
 * @method static GoogleEventHide create(array $attributes)
 * @method static \Illuminate\Database\Eloquent\Builder where(mixed ...$args)
 * @method static \Illuminate\Database\Eloquent\Builder query()
 *
 * @package App\Models
 */
class GoogleEventHide extends Model
{
    /** @var string */
    protected $table = 'google_event_hides';

    /** ⚠️ There is no `updated_at`: a hide is made once and taken back by a delete. */
    public const UPDATED_AT = null;

    /** @var array<int, string> */
    protected $fillable = [
        'user_id',
        'google_event_id',
    ];
}
