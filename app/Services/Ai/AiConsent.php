<?php

namespace App\Services\Ai;

use App\Services\TaskPreferences;

/**
 * Whether a person has allowed their text to be sent to Anthropic (App Store
 * guideline 5.1.2(i)).
 *
 * ⚠️ PER PERSON AND ON THE SERVER, not per device or per workspace: a yes given
 * on the phone holds on the web, and `App\Support\Ai::metered()` refuses every
 * send without it, so no client can skip the sheet. A `preferences` row (the
 * stored value is when they said yes), so account erasure already covers it. A
 * read that fails answers "not given" — the safe direction.
 */
final class AiConsent
{
    public const SETTING_KEY = 'ai_consent';

    public static function given(int $userId): bool
    {
        return app(TaskPreferences::class)->get($userId, self::SETTING_KEY) !== null;
    }

    /** @return bool Whether the write landed. */
    public static function give(int $userId): bool
    {
        return app(TaskPreferences::class)->put($userId, self::SETTING_KEY, now()->toIso8601String());
    }

    /**
     * Take the yes back (GDPR Art. 7(3)): the next send is refused again and asks again.
     *
     * @return bool Whether the delete landed.
     */
    public static function withdraw(int $userId): bool
    {
        return app(TaskPreferences::class)->forget($userId, self::SETTING_KEY);
    }
}
