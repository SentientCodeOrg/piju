<?php

namespace App\Services;

use App\Models\Activity;
use Illuminate\Support\Facades\DB;

/**
 * The colleagues this reader has lately put on a task.
 *
 * ⚠️ THIS IS A SHORTLIST, NOT AN ANSWER. The people popover's search offers
 * everybody who can already read the board; typing is how you reach the other
 * forty. What this exists for is the case underneath that — a task needs the
 * same two colleagues that the last six did — where the search box asks a
 * reader to remember and spell a name the product already knows.
 *
 * ⚠️ READ OFF THE TIMELINE, because there is nowhere else it is written.
 * `task_followers` records THAT somebody follows a task and when, and never
 * who put them there; the actor only survives in `task_events`, which
 * TaskEventRecorder writes for exactly the two acts that mean "I put this
 * person on a task": adding a follower, and assigning. Both count here for the
 * same reason the drawer draws both in one row — the assignee is on the task
 * as much as anybody watching it.
 *
 * ⚠️ AND IT IS THE ACTOR'S OWN HISTORY, not the board's. Who *you* work with
 * is the fact that makes a shortlist worth reading; "who was recently added
 * here" is a different list, mostly of people already on the task and
 * therefore already filtered out.
 *
 * Nothing here decides access. The ids are handed to a caller that intersects
 * them with the people who can see the space in question — see
 * {@see \App\Http\Controllers\SpaceController::assignable()} — so a
 * colleague you added on one board never leaks onto the picker of another.
 *
 * @package App\Services
 */
class RecentPeople
{
    /**
     * How far back down this reader's own rows OF ONE TYPE to look.
     *
     * ⚠️ A WINDOW, AND SINCE `idx_task_events_admin_type` A REAL ONE. Each
     * query names an actor and ONE event type, both of which the index leads
     * with, so the rows MySQL reads are the rows it returns: at most this many
     * per type. Before that index the same `LIMIT` capped only the rows
     * returned — the plan was a backward scan of the actor's whole history,
     * measured at 725 rows read for 60 that matched — which is what
     * 2026_08_26_183437_add_actor_type_index_to_task_events is for.
     */
    private const SCAN = 120;

    /**
     * How many names to answer with when the caller does not say.
     *
     * ⚠️ MORE THAN THE PICKER DRAWS, deliberately. The drawer shows five and
     * first drops everybody already on the task — so a list of exactly five
     * would go short precisely on the tasks that already have a few of your
     * usual colleagues on them. This is the headroom for that, not a second
     * opinion about how long the shortlist should be.
     */
    public const SHORTLIST = 12;

    /**
     * Who this reader last put on a task, most recent first.
     *
     * ⚠️ ONE QUERY PER TYPE, MERGED HERE, and that is about the query plan
     * rather than about tidiness. `event_type IN ('follower','assigned')` is a
     * range over two values, so MySQL cannot walk the index in `id` order and
     * falls back to a filesort — or, worse, prefers the older admin-only index
     * and reads the lot. One equality per query keeps both predicates on the
     * index's leading columns, which leaves `ORDER BY id DESC LIMIT` served by
     * a backward scan with no sort at all. Verified with EXPLAIN: `Backward
     * index scan` alone for one type, `Using filesort` for the `IN`.
     *
     * ⚠️ MERGED BY EVENT `id`, NOT `created_at`. The timestamp is nullable and
     * two events recorded in the same second are common — one add is one
     * request — so the auto-increment is the only total order the table has,
     * and it is the only thing that can interleave two result sets correctly.
     *
     * @param int $actorId The reader asking.
     * @param int $limit How many names at most.
     * @return array<int, int> User ids, most recently added first.
     */
    public function forActor(int $actorId, int $limit = self::SHORTLIST): array
    {
        if ($actorId <= 0 || $limit <= 0) {
            return [];
        }

        // `+` keeps the left operand on a duplicate key, which cannot happen:
        // the keys are event ids and one event has one type.
        $byEvent = $this->peoplePerEvent($actorId, Activity::TYPE_FOLLOWER)
            + $this->peoplePerEvent($actorId, Activity::TYPE_ASSIGNED);

        krsort($byEvent, SORT_NUMERIC);

        $found = [];

        foreach ($byEvent as $personId) {
            // ⚠️ YOURSELF IS NOT A SUGGESTION. Assigning a task to yourself is
            // the commonest act these queries see, and it would otherwise put
            // the reader at the head of their own shortlist on every task they
            // are not already on.
            if ($personId === $actorId || isset($found[$personId])) {
                continue;
            }

            $found[$personId] = true;

            if (count($found) >= $limit) {
                break;
            }
        }

        return array_keys($found);
    }

    /**
     * One type's rows for one actor, as event id => the person it is about.
     *
     * @param int $actorId
     * @param string $type A `Activity::TYPE_*` this class knows how to read.
     * @return array<int, int>
     */
    private function peoplePerEvent(int $actorId, string $type): array
    {
        $rows = DB::table('activity')
            ->where('user_id', $actorId)
            ->where('event_type', $type)
            ->orderByDesc('id')
            ->limit(self::SCAN)
            ->get(['id', 'payload']);

        $found = [];

        foreach ($rows as $row) {
            $personId = $this->personIn($type, $this->payload($row));

            if ($personId !== null) {
                $found[(int) $row->id] = $personId;
            }
        }

        return $found;
    }

    /**
     * The person one timeline row is about, or null if it is about nobody.
     *
     * ⚠️ A `follower` ROW CAN BE A REMOVAL. The recorder writes one type for
     * both directions with `added` saying which — see
     * {@see TaskEventRecorder::follower()} — and taking somebody off a task is
     * the opposite of the signal this list is built from.
     *
     * ⚠️ AND AN UNKNOWN TYPE NAMES NOBODY, rather than falling through to
     * whichever payload key the last branch happened to read. This used to end
     * in `return $payload['to']`, so widening the caller by one type would
     * have quietly reinterpreted its rows — `moved` also has a `to`, and it is
     * an array of ids about SPACES.
     *
     * @param string $type
     * @param array<string, mixed>|null $payload
     * @return int|null
     */
    private function personIn(string $type, ?array $payload): ?int
    {
        if ($payload === null) {
            return null;
        }

        if ($type === Activity::TYPE_FOLLOWER) {
            // MySQL's JSON booleans survive the round trip; a `1` written by an
            // older row does too, which is why this is loose rather than `===`.
            if (empty($payload['added'])) {
                return null;
            }

            return $this->id($payload['user_id'] ?? null);
        }

        if ($type === Activity::TYPE_ASSIGNED) {
            return $this->id($payload['to'] ?? null);
        }

        return null;
    }

    /**
     * One row's payload as an array, or null if it is not one.
     *
     * DB::table() answers the raw column, so the model's `array` cast has not
     * run. A row written before the column existed, or hand-edited to
     * something that is not an object, decodes to null and names nobody.
     *
     * @param object $row A `task_events` row carrying `payload`.
     * @return array<string, mixed>|null
     */
    private function payload(object $row): ?array
    {
        $payload = $row->payload ?? null;

        if (is_string($payload)) {
            $payload = json_decode($payload, true);
        }

        return is_array($payload) ? $payload : null;
    }

    /**
     * One payload field as an admin id, or null if it is not one.
     *
     * Every writer of these payloads stores a PHP int — see
     * {@see TaskEventRecorder::follower()} and {@see TaskEventRecorder::assigned()},
     * whose signatures say so — and JSON round-trips it as one, so anything
     * else is a hand-edited row and names nobody.
     *
     * @param mixed $value
     * @return int|null
     */
    private function id(mixed $value): ?int
    {
        return is_int($value) && $value > 0 ? $value : null;
    }
}
