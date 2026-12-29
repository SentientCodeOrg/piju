<?php

namespace App\Services\Api\Commands;

use App\Http\Requests\Api\ProfileUpdateRequest;
use App\Models\User;
use App\Services\Api\ProfileWrite;
use App\Services\Api\TaskCommand;
use App\Services\RegionPreference;
use App\Support\Locales;
use App\Support\Tenancy\DefaultWorkspace;

/**
 * `profile.preferences` — language, week start, time format and time zone (with
 * its "follow my device" switch), queued by a desktop that was offline when the
 * reader chose them.
 *
 * ⚠️ THE SAME WRITE AS `PATCH /api/v1/profile`, NOT A COPY OF IT —
 * {@see ProfileWrite::apply()} is the one body both call, and
 * {@see ProfileUpdateRequest::preferenceRules()} the one rule list. Name and
 * username stay out: their rules read the request's user, and they are identity
 * rather than preference.
 *
 * ⚠️ A SUBSET, NOT A WHOLE STATE, UNLIKE {@see SetFocusPreferences}. Every field
 * is `sometimes`, so a body names only what the reader changed and an absent key
 * leaves the stored value standing; empty `args` is a valid no-op. A replay
 * rewrites the same values, and the reminder sweep fires only when the zone
 * differs from the stored one, so a second application re-arms nothing.
 *
 * ⚠️ PERSON-SCOPED LIKE `focus.*`. `users` and `preferences` rows are keyed by
 * user, so `handle()` resolves nothing through {@see TaskCommand::task()} and
 * moves no tenant; the actor's own id is the whole scope.
 *
 * ⚠️ IT ANSWERS THE RESOLVED LOCALE AND THE REGION, which the client ignores —
 * it re-learns from `GET /api/v1/profile` — so this stays as small as
 * `drawn()`'s own `locale` and region keys.
 *
 * @package App\Services\Api\Commands
 */
final class SetProfilePreferences extends TaskCommand
{
    /**
     * @return array<string, mixed>
     */
    public function rules(): array
    {
        return ProfileUpdateRequest::preferenceRules();
    }

    /**
     * @param array<string, mixed> $args
     * @param int $actorId
     * @return array<string, mixed>
     */
    public function handle(array $args, int $actorId): array
    {
        ProfileWrite::apply($actorId, $args);

        return [
            'locale' => Locales::forPerson(
                User::query()->whereKey($actorId)->value('language_preference'),
                DefaultWorkspace::for($actorId)
            ),
        ] + app(RegionPreference::class)->forUser($actorId);
    }
}
