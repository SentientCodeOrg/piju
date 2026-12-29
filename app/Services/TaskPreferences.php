<?php

namespace App\Services;

use Illuminate\Support\Facades\DB;
use Throwable;

/**
 * The product's own per-person key/value store.
 *
 * ⚠️ IT EXISTS BECAUSE THE SEVEN KEYS IT HOLDS USED TO LIVE IN THE HOST'S
 * `admin_settings`, and a package cannot take that table with it. Every other
 * preference in this product already has a typed table of its own; these seven
 * were the ones small enough to have been put in the shared store instead.
 *
 * ⚠️ IT DEALS IN DECODED VALUES, NOT IN JSON TEXT. Every call site used to
 * `json_encode()` on the way in and `json_decode()` on the way out, five times
 * over, and two of them stored a bare word instead — which is why the column is
 * `json` and the encoding lives here: a bare `off` is not valid JSON and MySQL
 * would refuse it.
 *
 * ⚠️ A MISSING TABLE IS "NOT SET", NEVER A THROW. This is read on the render
 * path of every board and on the queue's digest sweep, and an instance that has
 * checked the code out but not yet migrated must degrade to defaults rather
 * than to a 500. Every caller relied on that from `admin_settings` and still
 * does.
 *
 * ⚠️ IT IS BOUND `scoped` IN `TasksServiceProvider`, AND MEMOISES ON THE
 * INSTANCE, FOR THAT REASON AND NO OTHER. `AppearancePreference` gives the
 * same reason for its own instance cache: unbound, `app(TaskPreferences::class)`
 * hands back a new object per call, and each would hold its own empty cache —
 * the memo would exist and cache nothing. `scoped` rather than `singleton`
 * because a queue worker must not answer one job with a preference read
 * during another; Laravel resets a scoped instance between requests AND
 * between jobs, which a singleton survives.
 *
 * ⚠️ AND WHAT IT SAVES IS SMALL, MEASURED, AND WORTH STATING PLAINLY — a
 * memo added to a hot-looking class invites a later reader to believe it
 * removed a per-page cost it never removed. Counted per response on
 * 2026-09-15, scoped instances flushed between requests: of nine routes,
 * seven read exactly the same rows with the memo as without, because a key's
 * FIRST read is a real read and most pages ask each key once —
 * `Chrome::props()`'s own `timezone_auto` read included, which this does NOT
 * save. Two pages repeat a key and save one SELECT each: `/account/profile`
 * asked `timezone_auto` twice, `/account/notifications` asked `hold_updates`
 * twice. The lasting value is the shape, not those two rows: a second caller
 * for a key already read in this request now costs nothing, so nobody has to
 * thread an answer through three layers to avoid a round trip.
 *
 * @package App\Services
 */
class TaskPreferences
{
    /** Where these live. */
    public const TABLE = 'preferences';

    /**
     * Decoded answers already read this instance's lifetime, keyed by
     * "$userId:$key".
     *
     * ⚠️ A MISS IS MEMOISED TOO, on purpose — `array_key_exists()`, never
     * `isset()`, is what tells "read and decoded to null" apart from "never
     * asked". "This reader has never set this key" is the common answer for
     * six of these seven keys on most accounts, and asking the database again
     * to hear the same "no row" is exactly the query {@see get()} exists to
     * stop paying twice.
     *
     * @var array<string, mixed>
     */
    private array $memo = [];

    /**
     * Answers already given by {@see has()}, keyed the same way as
     * {@see $memo} but never shared with it: `has()` has a THIRD answer
     * (null, for "could not be read") that a decoded `get()` miss cannot be
     * told apart from if the two caches were one.
     *
     * @var array<string, bool|null>
     */
    private array $hasMemo = [];

    /**
     * One person's setting, decoded, or null when it has never been written.
     *
     * @param int $userId
     * @param string $key
     * @return mixed
     */
    public function get(int $userId, string $key)
    {
        $cacheKey = $userId . ':' . $key;

        if (array_key_exists($cacheKey, $this->memo)) {
            return $this->memo[$cacheKey];
        }

        try {
            $stored = DB::table(self::TABLE)
                ->where('user_id', $userId)
                ->where('key', $key)
                ->value('value');
        } catch (Throwable $e) {
            // ⚠️ MEMOISED LIKE ANY OTHER MISS. The class docblock's own rule —
            // a missing table is "not set", never a throw — means this and a
            // genuine empty row are the SAME answer as far as a caller can
            // tell, and the table stays missing for the rest of the request
            // either way; asking again would only pay for the same answer
            // twice.
            return $this->memo[$cacheKey] = null;
        }

        return $this->memo[$cacheKey] = $stored === null ? null : json_decode((string) $stored, true);
    }

    /**
     * Whether this person has a value for this key at all.
     *
     * ⚠️ THREE ANSWERS, NOT TWO, and the third is what makes this method exist
     * rather than a `get() !== null`. `TaskDemoSpaceService` treats "I cannot
     * tell" as SEEDED, because a marker that cannot be recorded means the demo
     * board is rebuilt on every page load for ever; `get()` collapsing a broken
     * read into `null` would read as "never seeded" and do exactly that.
     *
     * @param int $userId
     * @param string $key
     * @return bool|null Null when the store could not be read.
     */
    public function has(int $userId, string $key): ?bool
    {
        $cacheKey = $userId . ':' . $key;

        if (array_key_exists($cacheKey, $this->hasMemo)) {
            return $this->hasMemo[$cacheKey];
        }

        try {
            return $this->hasMemo[$cacheKey] = DB::table(self::TABLE)
                ->where('user_id', $userId)
                ->where('key', $key)
                ->exists();
        } catch (Throwable $e) {
            return $this->hasMemo[$cacheKey] = null;
        }
    }

    /**
     * Write one person's setting.
     *
     * ⚠️ IT REPORTS FAILURE RATHER THAN SWALLOWING IT, unlike {@see get()}.
     * `AppearancePreference::remember()`'s docblock is explicit about why: a
     * caller that flashes "saved" without reading this is flashing over a write
     * that never happened. A read may degrade to a default; a write may not
     * pretend.
     *
     * ⚠️ AND IT INVALIDATES THE MEMO, or a write inside a request would answer
     * the pre-write value to every read after it in the SAME request —
     * `ProfileController::update()` saves and re-renders the settings dialog
     * without a fresh request in between, and would show the old value back.
     * Invalidated rather than written through, so the next {@see get()}
     * re-decodes exactly what landed rather than this method's own guess at
     * it.
     *
     * @param int $userId
     * @param string $key
     * @param mixed $value Anything json_encode() accepts.
     * @return bool Whether the write landed.
     */
    public function put(int $userId, string $key, $value): bool
    {
        try {
            DB::table(self::TABLE)->updateOrInsert(
                ['user_id' => $userId, 'key' => $key],
                ['value' => json_encode($value), 'updated_at' => now(), 'created_at' => now()]
            );
        } catch (Throwable $e) {
            return false;
        }

        $this->forgetMemo($userId, $key);

        return true;
    }

    /**
     * Forget one person's setting, so the default answers again.
     *
     * ⚠️ AND IT INVALIDATES THE MEMO, for the reason {@see put()} gives.
     *
     * @param int $userId
     * @param string $key
     * @return bool Whether the delete landed.
     */
    public function forget(int $userId, string $key): bool
    {
        try {
            DB::table(self::TABLE)->where('user_id', $userId)->where('key', $key)->delete();
        } catch (Throwable $e) {
            return false;
        }

        $this->forgetMemo($userId, $key);

        return true;
    }

    /**
     * Drop both caches for one key, so the next read is a real one.
     *
     * @param int $userId
     * @param string $key
     * @return void
     */
    private function forgetMemo(int $userId, string $key): void
    {
        $cacheKey = $userId . ':' . $key;

        unset($this->memo[$cacheKey], $this->hasMemo[$cacheKey]);
    }

    /**
     * Which of these people hold exactly this value.
     *
     * ⚠️ COMPARED AS STORED JSON, which is why the needle is encoded rather
     * than the column decoded: `where('value', json_encode('off'))` is an
     * indexed string comparison on both drivers, while decoding in SQL is
     * neither portable nor indexable.
     *
     * @param array<int, int> $userIds
     * @param string $key
     * @param mixed $value
     * @return array<int, int> Ascending.
     */
    public function usersWith(array $userIds, string $key, $value): array
    {
        if ($userIds === []) {
            return [];
        }

        try {
            $ids = DB::table(self::TABLE)
                ->whereIn('user_id', $userIds)
                ->where('key', $key)
                ->where('value', json_encode($value))
                ->pluck('user_id')
                ->map(static fn ($id): int => (int) $id)
                ->all();
        } catch (Throwable $e) {
            return [];
        }

        sort($ids);

        return $ids;
    }
}
