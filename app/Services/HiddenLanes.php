<?php

namespace App\Services;

use Illuminate\Support\Facades\DB;
use Throwable;

/**
 * The board columns one reader has put away, on one board.
 *
 * ⚠️ "COLUMN" MEANS TWO THINGS AND THIS IS THE OTHER ONE.
 * {@see ColumnPreference} is the LIST's table columns — which cells a row
 * shows, and in what order. This is the BOARD's lanes: the vertical stacks of
 * cards. They share `column_preferences` because they answer the same question
 * about the same pair of things ("how has THIS reader arranged THIS board"),
 * and the table already carries a tenant, a unique key on that pair, a purge
 * map entry and account erasure. The word `lanes` is used throughout this file
 * so that nothing here can be misread as the other meaning.
 *
 * ⚠️ KEYED BY GROUPING. `?group=` redraws a board's columns as buckets — per
 * assignee, per deadline window, per field choice — so "put Ada away" must not
 * put a SECTION away when the reader groups by section again. Stored as a JSON
 * object of grouping key to lane keys.
 *
 * ⚠️ AND THE LANE KEY IS NOT ALWAYS AN ID. A section lane is its section id, the
 * unsectioned bucket is the empty string (the same answer it posts as a drop
 * target), and a derived bucket is the bucket's own key — which is a person id,
 * a window name like `today`, or a field choice. Whatever it is, it is opaque
 * here: this service never resolves one, it only remembers it.
 *
 * ⚠️ THIS READER'S OWN VIEW, NEVER THE BOARD'S. Nobody else's board changes.
 * That is why it sits beside the reader's other view preferences rather than
 * beside the section's own settings, and why nothing here asks about an edit
 * right: putting a column away is not a change to the board.
 *
 * @package App\Services
 */
class HiddenLanes
{
    /**
     * The most groupings one reader may keep a list for on one board.
     *
     * ⚠️ A BOUND ON WHAT A CLIENT CAN STORE, not an opinion about how anybody
     * works. The grouping key can be `field.<id>`, so the set of possible
     * groupings on a board grows with its custom fields — without a ceiling a
     * loop posting invented keys grows one `text` column without limit.
     */
    public const MAX_GROUPINGS = 40;

    /**
     * The most lanes one grouping may hide.
     *
     * A board with more columns than this hidden has nothing left to read.
     */
    public const MAX_LANES = 200;

    /**
     * What this reader has put away on this board.
     *
     * @param int $adminId
     * @param int $spaceId
     * @return array<string, string[]> Grouping key to lane keys.
     */
    public function resolve(int $adminId, int $spaceId): array
    {
        try {
            return $this->read($adminId, $spaceId);
        } catch (Throwable $e) {
            // ⚠️ AN EMPTY LIST, NOT A FAILURE, AND ONLY WHEN DRAWING. A board
            // that will not draw because a preference table is unreachable is
            // worse than a board drawing every column, which is the state it
            // has always had.
            return [];
        }
    }

    /**
     * The same read, and it is allowed to fail.
     *
     * ⚠️ THE WRITE PATH MUST NOT USE THE FORGIVING ONE, and the reason is that
     * `remember()` writes the WHOLE object back. Answering a failed read with
     * an empty list there does not degrade the write, it makes it destructive:
     * every OTHER grouping the reader had arranged is encoded away by the very
     * next statement, silently, from a control that was only meant to hide one
     * column. A refused SELECT (42501), a dropped connection or a statement
     * timeout has to reach the caller so that nothing is written at all.
     *
     * @param int $adminId
     * @param int $spaceId
     * @return array<string, string[]>
     */
    private function read(int $adminId, int $spaceId): array
    {
        if ($adminId <= 0) {
            return [];
        }

        $row = DB::table('column_preferences')
            ->where('user_id', $adminId)
            ->where('space_id', $spaceId)
            ->value('hidden');

        return self::decode(is_string($row) ? $row : '');
    }

    /**
     * The lanes one reader has put away under one grouping.
     *
     * @param int $adminId
     * @param int $spaceId
     * @param string $grouping
     * @return string[]
     */
    public function forGrouping(int $adminId, int $spaceId, string $grouping): array
    {
        $all = $this->resolve($adminId, $spaceId);

        return $all[$grouping] ?? [];
    }

    /**
     * Remember the WHOLE list for one grouping.
     *
     * ⚠️ THE WHOLE LIST, NOT THE MOVE — the rule {@see ColumnPreference::remember()}
     * and `reorderSections()` both follow. A client that posts "hide this one"
     * and a client that posts "here is everything hidden" disagree the moment
     * two tabs are open, and only the second can be replayed.
     *
     * ⚠️ AND IT LEAVES EVERY OTHER GROUPING ALONE. Hiding a column while grouped
     * by assignee must not forget which sections the reader had put away.
     *
     * @param int $adminId
     * @param int $spaceId
     * @param string $grouping
     * @param string[] $lanes
     * @return void
     */
    public function remember(int $adminId, int $spaceId, string $grouping, array $lanes): void
    {
        if ($adminId <= 0 || $grouping === '') {
            return;
        }

        // ⚠️ THE READ THAT THROWS, never `resolve()` — see {@see read()}. What
        // is about to be written is the whole object, so a read that answered
        // "nothing" because it FAILED would take every other grouping with it.
        $all = $this->read($adminId, $spaceId);
        $kept = self::clean($lanes);

        if ($kept === []) {
            unset($all[$grouping]);
        } else {
            // ⚠️ THE OLDEST GO, NOT THIS ONE. `cap()` used to be applied by
            // `encode()` alone, taking the FIRST MAX_GROUPINGS in insertion
            // order — so on the fortieth-and-first grouping the entry that had
            // just been added, at the end, was the one dropped. The column
            // vanished on screen, the POST answered 200, and it was back on the
            // next load. Evicting from the front keeps the write that was asked
            // for and forgets a board arrangement nobody has opened in a while.
            $all[$grouping] = $kept;
            $all = self::cap($all);
        }

        // ⚠️ NOT `updateOrInsert()`, AND THE REASON IS A 500 THE TESTS MISSED.
        // That helper applies ONE set of values to both paths, and this table's
        // `columns` is `text NOT NULL` with no default — so the very first write
        // for a board, on a reader who had never arranged its list, inserted a
        // row without it and died on a not-null violation. Every later write
        // took the UPDATE path and worked, which is exactly the shape of bug
        // that passes a suite and fails the first person to use the feature.
        //
        // ⚠️ AND THE UPDATE MUST NOT NAME `columns`. A row may already exist for
        // the LIST's own arrangement; writing an empty string over it here would
        // throw away what the reader arranged on the other view, silently, from
        // a control on the board.
        //
        // access-checked: the caller has established this reader may VIEW the
        // board; a view preference needs no more than that, and the row is this
        // reader's own by its key.
        $encoded = self::encode($all);

        $row = DB::table('column_preferences')
            ->where('user_id', $adminId)
            ->where('space_id', $spaceId);

        if ($row->exists()) {
            $row->update(['hidden' => $encoded, 'updated_at' => now()]);

            return;
        }

        // ⚠️ `insertOrIgnore`, AND THE UPDATE ONLY IF IT LOST. Two tabs putting
        // a column away at the same moment both find nothing and both insert;
        // only the database can break that tie, and the loser must not turn a
        // view preference into a 500 — so it follows up with the write it meant
        // to make. It is the RACE that needs the second statement, not the
        // ordinary first hide, which is every one of these that will ever
        // happen on a board: `insertOrIgnore` already carried the right
        // `hidden` and answers 1 when it landed.
        //
        // `tenant_id` is left to the column DEFAULT, which follows the active
        // workspace — the rule every write in this application follows.
        $inserted = DB::table('column_preferences')->insertOrIgnore([
            'user_id' => $adminId,
            'space_id' => $spaceId,
            'columns' => '',
            'hidden' => $encoded,
            'updated_at' => now(),
        ]);

        if ($inserted === 0) {
            $row->update(['hidden' => $encoded, 'updated_at' => now()]);
        }
    }

    /**
     * @param string $raw
     * @return array<string, string[]>
     */
    public static function decode(string $raw): array
    {
        if (trim($raw) === '') {
            return [];
        }

        $decoded = json_decode($raw, true);

        if (!is_array($decoded)) {
            return [];
        }

        $out = [];

        foreach ($decoded as $grouping => $lanes) {
            if (!is_string($grouping) || !is_array($lanes)) {
                continue;
            }

            $kept = self::clean($lanes);

            if ($kept !== []) {
                $out[$grouping] = $kept;
            }
        }

        return self::cap($out);
    }

    /**
     * At most {@see MAX_GROUPINGS} of them, and it is the OLDEST that go.
     *
     * ⚠️ FROM THE FRONT, WHICH IS THE WHOLE POINT. Trimming from the end drops
     * whatever was just added — `remember()` appends — so the write the reader
     * actually asked for is the one that never survives.
     *
     * @param array<string, string[]> $all
     * @return array<string, string[]>
     */
    private static function cap(array $all): array
    {
        if (count($all) <= self::MAX_GROUPINGS) {
            return $all;
        }

        return array_slice($all, -self::MAX_GROUPINGS, null, true);
    }

    /**
     * @param array<string, string[]> $all
     * @return string
     */
    public static function encode(array $all): string
    {
        $capped = self::cap($all);

        return $capped === [] ? '' : (string) json_encode($capped);
    }

    /**
     * Lane keys a board could actually draw.
     *
     * ⚠️ THE EMPTY STRING SURVIVES, and it is the one value a naive filter
     * drops: it is the unsectioned bucket's real key — the same answer it posts
     * as a drop target — so `array_filter()` on truthiness would make "No
     * section" the one column nobody can put away.
     *
     * @param array<int, mixed> $lanes
     * @return string[]
     */
    private static function clean(array $lanes): array
    {
        $out = [];

        foreach ($lanes as $lane) {
            if (!is_string($lane) && !is_int($lane)) {
                continue;
            }

            $key = (string) $lane;

            if (mb_strlen($key) > 191 || in_array($key, $out, true)) {
                continue;
            }

            $out[] = $key;
        }

        return array_slice($out, 0, self::MAX_LANES);
    }
}
