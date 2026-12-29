<?php

namespace App\Services;

/**
 * Whether quick add offers the person's own finished tasks while they type.
 *
 * ⚠️ ON UNTIL THEY SAY OTHERWISE, which makes it the opposite of
 * {@see TimezonePreference}: an absent `preferences` row is "on" (owner,
 * 2026-10-12), so there is no migration and every account that predates this
 * gets the feature. Only an exact `false` turns it off; a row that cannot be
 * read back falls to the default rather than silently disabling a feature.
 *
 * @package App\Services
 */
class SuggestionsPreference
{
    /** Where this lives in `preferences`. */
    public const SETTING_KEY = 'quick_add_suggestions';

    public function isOn(int $userId): bool
    {
        return app(TaskPreferences::class)->get($userId, self::SETTING_KEY) !== false;
    }

    /**
     * @return bool Whether the write landed.
     */
    public function remember(int $userId, bool $on): bool
    {
        return app(TaskPreferences::class)->put($userId, self::SETTING_KEY, $on);
    }
}
