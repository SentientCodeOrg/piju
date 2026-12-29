<?php

namespace App\Services;

/**
 * Whether this person's stored time zone should follow their device.
 *
 * ⚠️ A FACT ABOUT A PERSON, NOT ABOUT A WORKSPACE — and this repository has
 * already gotten that wrong once. `settings.system_timezone` answered a
 * timezone question before `users.timezone` existed, and `settings` is
 * tenant-scoped: one answer per organisation, for a question every member of
 * it asks separately. `dev-docs/2026-09-02-pijuapp-time-zones.md` records
 * that nothing in this codebase ever wrote that column — there was no
 * per-tenant answer that made sense, so nothing tried. `preferences` has no
 * `tenant_id` and a unique on `(user_id, key)` for exactly the opposite
 * reason: it is keyed by the person, which is what this question is about.
 *
 * ⚠️ ONE KEY IN `preferences`, the same home {@see AppearancePreference} and
 * `TaskNotificationPreferences` use and for the same reason theirs give:
 * there is no migration to deploy, and nothing here is queried across people
 * — it is read once per request, for the signed-in reader only.
 *
 * ⚠️ THE DEFAULT IS FALSE, AND STAYS FALSE. {@see \App\Support\BrowserTimezone}'s
 * `remember()` — fill a null, never overwrite — is the standing rule for
 * everybody who has not asked otherwise. This preference is the one way a
 * reader opts INTO the device silently overwriting what is stored; a value
 * that cannot be read back must fall back to "off" rather than throw, the
 * same posture {@see AppearancePreference::normalize()} takes, because a
 * broken row silently flipping somebody onto the consenting write they never
 * chose is a worse failure than losing a preference.
 *
 * @package App\Services
 */
class TimezonePreference
{
    /** Where this lives in `preferences`. */
    public const SETTING_KEY = 'timezone_auto';

    /**
     * Whether this reader has switched their stored zone to follow the
     * device, or false for a reader who has never chosen — including every
     * account that predates this preference.
     *
     * @param int $userId
     * @return bool
     */
    public function isAuto(int $userId): bool
    {
        return self::normalize(app(TaskPreferences::class)->get($userId, self::SETTING_KEY));
    }

    /**
     * Turn it on or off.
     *
     * @param int $userId
     * @param bool $auto
     * @return bool Whether the write landed. A caller that flashes "saved"
     *         without reading this is flashing over a write that never
     *         happened — the same rule {@see TaskPreferences::put()} states.
     */
    public function remember(int $userId, bool $auto): bool
    {
        return app(TaskPreferences::class)->put($userId, self::SETTING_KEY, $auto);
    }

    /**
     * Coerce whatever is stored (or nothing, or rubbish) into one answer.
     *
     * ⚠️ ONLY AN EXACT `true` TURNS IT ON. Every writer of this key goes
     * through {@see remember()}, which only ever hands `put()` a real bool —
     * so anything else read back (`null` for "never set", a decode failure
     * already swallowed by {@see TaskPreferences::get()}, or a row a console
     * put there by hand) is treated as "off" rather than guessed at.
     *
     * @param mixed $stored
     * @return bool
     */
    private static function normalize($stored): bool
    {
        return $stored === true;
    }
}
