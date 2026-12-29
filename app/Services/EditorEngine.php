<?php

namespace App\Services;

use App\Models\User;
use App\Support\SystemSettings;

/**
 * Which editor a reader gets, and whether they edit together — the two
 * product-wide switches of the collaborative-editing plan (D8, §6).
 *
 * `editor.engine` ∈ {`rich`, `prose:superadmins`, `prose`} and `editor.collab`
 * ∈ {`off`, `superadmins`, `on`} live in `SystemSettings`, set only by
 * `php artisan piju:editor`, which records each change in `SystemAudit`.
 * Unset, they are `rich` and `off`: the old editor everywhere.
 *
 * ⚠️ RESOLVED PER READER, DECIDED ONCE PER DOCUMENT. The web reads
 * {@see meta()} from `<meta name="piju-editor">` in the layout; the desktop
 * reads the same string from `GET /api/v1/live`'s `editor` field. A switch
 * reaches an open Inertia tab through {@see stamp()}, which is folded into
 * `HandleInertiaRequests::version()`, so its next visit reloads.
 *
 * ⚠️ `collab` IS ONLY EVER `on` FOR A READER ON `prose`: the old editor cannot
 * join a room. A per-document grant beyond the cohort (§5.8) is the ticket's
 * business (P4), not this switch's.
 */
final class EditorEngine
{
    public const ENGINE_KEY = 'editor.engine';

    public const COLLAB_KEY = 'editor.collab';

    public const PHONE_KEY = 'editor.phone';

    /** @var list<string> */
    public const ENGINES = ['rich', 'prose:superadmins', 'prose'];

    /** @var list<string> */
    public const COLLABS = ['off', 'superadmins', 'on'];

    /** @var list<string> */
    public const PHONES = ['off', 'superadmins', 'on'];

    /** The engine setting as stored, `rich` when unset or unknown. */
    public static function engine(): string
    {
        $value = (string) SystemSettings::get(self::ENGINE_KEY, 'rich');

        return in_array($value, self::ENGINES, true) ? $value : 'rich';
    }

    /** The collab setting as stored, `off` when unset or unknown. */
    public static function collab(): string
    {
        $value = (string) SystemSettings::get(self::COLLAB_KEY, 'off');

        return in_array($value, self::COLLABS, true) ? $value : 'off';
    }

    /** The phone setting as stored, `off` when unset or unknown. */
    public static function phoneSetting(): string
    {
        $value = (string) SystemSettings::get(self::PHONE_KEY, 'off');

        return in_array($value, self::PHONES, true) ? $value : 'off';
    }

    /**
     * What the phone runs for this reader (phone live-editing plan M6): {@see meta()}
     * when `editor.phone` grants them, else `rich off`, the old page.
     *
     * ⚠️ NOT PART OF {@see stamp()}: a phone is not an Inertia tab, and the web's
     * version must not move when this switch does.
     */
    public static function phone(?User $user): string
    {
        $granted = match (self::phoneSetting()) {
            'on' => true,
            'superadmins' => $user !== null && (bool) $user->is_superadmin,
            default => false,
        };

        return $granted ? self::meta($user) : 'rich off';
    }

    /**
     * What this reader's document runs: `"{engine} {collab}"`, `engine` one of
     * `rich`/`prose` and `collab` one of `off`/`on`.
     *
     * ⚠️ `collab` IS "MAY A TICKET BE GRANTED", NOT "IN THE COHORT": `on` for every
     * prose reader unless the switch is `off`. Under `superadmins` a reader outside
     * the cohort still joins a room stored in the last three minutes (§5.8), and the
     * ticket decides that per document; `off` is the one word a client may skip
     * asking on (P5 review 5: no ticket, no read-only wait).
     */
    public static function meta(?User $user): string
    {
        $superadmin = $user !== null && (bool) $user->is_superadmin;
        $engine = self::engine();
        $prose = $engine === 'prose' || ($engine === 'prose:superadmins' && $superadmin);
        $collab = self::collab();
        $live = $prose && $collab !== 'off';

        return ($prose ? 'prose' : 'rich') . ' ' . ($live ? 'on' : 'off');
    }

    /** Both settings, for the Inertia version: any switch changes it. */
    public static function stamp(): string
    {
        return self::engine() . ',' . self::collab();
    }
}
