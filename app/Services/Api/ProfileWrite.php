<?php

namespace App\Services\Api;

use App\Contracts\HostDirectory;
use App\Models\User;
use App\Services\RailLayout;
use App\Services\RegionPreference;
use App\Services\SuggestionsPreference;
use App\Services\TaskReminders;
use App\Services\TimezonePreference;
use DateTimeZone;
use Throwable;

/**
 * The write behind `PATCH /api/v1/profile` and the `profile.preferences`
 * command — one body, so the two doors cannot drift apart.
 *
 * ⚠️ ABSENT AND NULL ARE DIFFERENT CLAIMS, exactly as they are in a command's
 * `base` map. `$validated` is what a validator answered, which holds exactly the
 * keys the body carried, nulls included: an absent `timezone` leaves whatever is
 * set; an explicit null is "follow the instance's own", a choice a reader can
 * make and cannot express any other way. That is why every read below is
 * `array_key_exists()` and never `isset()` or `??`.
 *
 * ⚠️ AND ONE OF THE FIELDS IS NOT A COLUMN. `timezone_auto` is the standing
 * "follow my device" preference ({@see TimezonePreference}), a row in
 * `preferences` rather than anything on `users`, so it is written beside
 * `$wanted` instead of inside it — and so is the week start / clock pair
 * ({@see RegionPreference}).
 *
 * @package App\Services\Api
 */
final class ProfileWrite
{
    /**
     * @param int $userId
     * @param array<string, mixed> $validated Only keys the caller sent.
     * @return void
     */
    public static function apply(int $userId, array $validated): void
    {
        $user = User::findOrFail($userId);

        // ⚠️ READ BEFORE THE WRITE, for the reason the web save reads its whole
        // row before one: what a column WAS is unreadable the moment the model
        // is filled, and a zone that moved is the thing this has to notice.
        // See {@see rearmReminders()}.
        $zoneBefore = (string) ($user->timezone ?? '');
        $wanted = [];

        if (array_key_exists('name', $validated)) {
            // ⚠️ THE WIRE SAYS `name` AND THE COLUMN SAYS `full_name`, and the
            // translation is deliberate rather than sloppy. Every other person
            // this API sends carries `name` — see `WorkspacePeople` — because
            // that is the resolved display name, which falls back to the login
            // handle for somebody who never set one. A client should write the
            // field it reads.
            $wanted['full_name'] = (string) $validated['name'];
        }

        if (array_key_exists('timezone', $validated)) {
            $wanted['timezone'] = $validated['timezone'] ?: null;
        }

        if (array_key_exists('username', $validated)) {
            $wanted['username'] = $validated['username'] ?: null;
        }

        if (array_key_exists('language', $validated)) {
            // Same translation as `name`: the wire says what a reader would,
            // the column says what the web has always called it.
            $wanted['language_preference'] = $validated['language'] ?: null;
        }

        // ⚠️ NOT A COLUMN, SO NOT IN `$wanted` — it is a `preferences` row
        // ({@see TimezonePreference}), written here so that a phone setting the
        // zone can set the switch that keeps it in step too.
        //
        // ⚠️ `filter_var`, NOT A CAST: a queued command carries whatever JSON
        // the client wrote, and `(bool) "0"` is false while `(bool) "false"` is
        // true. The `boolean` rule lets "0" through, and it must store off.
        if (array_key_exists('timezone_auto', $validated)) {
            app(TimezonePreference::class)->remember(
                $userId,
                filter_var($validated['timezone_auto'], FILTER_VALIDATE_BOOLEAN)
            );
        }

        // On by default, so only a body that NAMES it writes the row.
        if (array_key_exists('quick_add_suggestions', $validated)) {
            app(SuggestionsPreference::class)->remember(
                $userId,
                filter_var($validated['quick_add_suggestions'], FILTER_VALIDATE_BOOLEAN)
            );
        }

        // The rail's arrangement: a `preferences` row, normalised on the way in
        // and forgotten by a null ({@see RailLayout::remember()}).
        if (array_key_exists('rail_layout', $validated)) {
            RailLayout::remember($userId, $validated['rail_layout']);
        }

        // ⚠️ NOT A COLUMN ON `users` EITHER — the same `preferences` row the
        // web's own save writes. `remember()` takes both together, so a body
        // naming only one reads the other off what is already stored first —
        // see `ProfileController::update()`'s own copy of this reasoning.
        if (array_key_exists('week_start', $validated) || array_key_exists('time_format', $validated)) {
            $region = app(RegionPreference::class);
            $current = $region->forUser($userId);

            $region->remember(
                $userId,
                array_key_exists('week_start', $validated)
                    ? ((string) $validated['week_start'] ?: RegionPreference::WEEK_MONDAY)
                    : $current['week_start'],
                array_key_exists('time_format', $validated)
                    ? ((string) $validated['time_format'] ?: RegionPreference::FORMAT_AUTO)
                    : $current['time_format']
            );
        }

        if ($wanted === []) {
            return;
        }

        $user->forceFill($wanted)->save();

        // ⚠️ THE DIRECTORY MEMOISES ROSTERS AND MUST BE TOLD. Without this the
        // same request would answer with the name it read before the write —
        // see `HostDirectory::flush()`.
        app(HostDirectory::class)->flush();

        // ⚠️ AND A ZONE IS NOT ONLY A DISPLAY PREFERENCE. This is the third door
        // onto `users.timezone` — the web form and `POST /account/timezone` are
        // the other two, and both sweep — so a reader moving to another country
        // has to correct their armed reminders here too, or every one of them
        // stays an instant computed in the zone they have left. A replay finds
        // the zone already stored, so it re-arms nothing.
        if (array_key_exists('timezone', $wanted)
            && $zoneBefore !== (string) ($wanted['timezone'] ?? '')
        ) {
            self::rearmReminders(
                $userId,
                (string) ($wanted['timezone'] ?? '') ?: (string) config('piju.timezone', 'UTC')
            );
        }
    }

    /**
     * Recompute this reader's armed reminders in the zone they have just moved
     * to — {@see \App\Http\Controllers\ProfileController::rearmReminders()} is
     * the same method for the same reason: a display preference must never turn
     * a save into an error, and the sweep runs on the request because `tasks` is
     * behind row-level security and a queue worker has no tenant context to see
     * the rows with.
     *
     * @param int $userId
     * @param string $zone The identifier the row now answers with.
     * @return void
     */
    private static function rearmReminders(int $userId, string $zone): void
    {
        try {
            app(TaskReminders::class)->recomputeRemindersForReader($userId, new DateTimeZone($zone));
        } catch (Throwable) {
            // Never at the reader's expense.
        }
    }
}
