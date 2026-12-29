<?php

namespace App\Services\Google;

use App\Models\GoogleEventHide;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;

/**
 * Which of this reader's meetings the calendar draws faintly.
 *
 * ⚠️ FAINTLY, NOT NOT-AT-ALL. Hiding an event takes it to a third of its
 * opacity and leaves it exactly where it was: the hour is still spoken for, and
 * a calendar that removed the chip would answer "am I free on Tuesday?" with a
 * lie. The word the reader presses says "hide" because that is what it feels
 * like; what it does is stop the meeting shouting.
 *
 * ⚠️ GOOGLE'S EVENT ID, NEVER `google_events.id`. That table is deleted and
 * re-inserted by {@see GoogleCalendarSync} on every run, so a hide keyed to a
 * surrogate would last until the next sync. {@see \App\Models\GoogleEventHide}.
 *
 * ⚠️ ONE PERSON'S ANSWER, AND NO REQUEST CARRIES AN ID. Every method here takes
 * the session's own admin from its caller and every query is `WHERE user_id = ?`
 * — the same posture {@see GoogleCalendarReader} keeps for the events
 * themselves.
 *
 * ⚠️ AND A HIDE IS NOT CHECKED AGAINST THE EVENT EXISTING. There is nothing to
 * leak: the row records a string this reader typed nowhere and saw only because
 * the event was already on their own grid, and an id that names no event is a
 * meeting that has moved out of the cached window — which is exactly the case a
 * foreign key would have thrown the answer away for.
 *
 * @package App\Services\Google
 */
final class GoogleEventHides
{
    /**
     * Which of these ids this reader has hidden.
     *
     * ⚠️ ONE QUERY FOR THE WHOLE WINDOW, and it is asked with the ids the grid
     * is about to draw rather than with "everything this reader ever hid". A
     * month is a hundred chips; the alternative is a hundred queries or an
     * unbounded list.
     *
     * @param int $userId
     * @param array<int, string> $googleEventIds
     * @return array<string, true> Keyed by id, so a chip asks with `isset()`.
     */
    public function among(int $userId, array $googleEventIds): array
    {
        if ($userId <= 0 || $googleEventIds === []) {
            return [];
        }

        // access-checked: `user_id` is the session's own admin, handed in by
        // the reader. There is no other scope this table has.
        $rows = DB::table('google_event_hides')
            ->where('user_id', $userId)
            ->whereIn('google_event_id', array_values(array_unique($googleEventIds)))
            ->pluck('google_event_id');

        $hidden = [];

        foreach ($rows as $id) {
            $hidden[(string) $id] = true;
        }

        return $hidden;
    }

    /**
     * Draw this one faintly from now on.
     *
     * ⚠️ IDEMPOTENT. The menu row is a toggle and a double press is a double
     * post; the unique key on `(user_id, google_event_id)` is what makes the
     * second one a no-op rather than a 500.
     *
     * @param int $userId
     * @param string $googleEventId
     * @return bool The state the event is now in — always true, returned so the
     *         controller answers with a fact rather than with the argument it
     *         was given.
     */
    public function hide(int $userId, string $googleEventId): bool
    {
        if ($userId <= 0 || $googleEventId === '') {
            return false;
        }

        $existing = GoogleEventHide::query()
            ->where('user_id', $userId)
            ->where('google_event_id', $googleEventId)
            ->first();

        if ($existing === null) {
            GoogleEventHide::create([
                'user_id' => $userId,
                'google_event_id' => $googleEventId,
                'created_at' => Carbon::now(),
            ]);
        }

        return true;
    }

    /**
     * Draw this one normally again.
     *
     * @param int $userId
     * @param string $googleEventId
     * @return bool The state the event is now in — always false.
     */
    public function show(int $userId, string $googleEventId): bool
    {
        if ($userId <= 0 || $googleEventId === '') {
            return false;
        }

        // ⚠️ A `DELETE` IS FILTERED BY RLS, per AGENTS.md — which is why this
        // table is deliberately in `Rls::UNPROTECTED`: it holds no tenant data
        // and there is no policy to narrow it. The scope that matters is the
        // `user_id` on the line below, which is the session's own.
        GoogleEventHide::query()
            ->where('user_id', $userId)
            ->where('google_event_id', $googleEventId)
            ->delete();

        return false;
    }
}
