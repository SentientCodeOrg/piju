<?php

namespace SentientOS\Tests\Tasks;

use App\Services\TaskPreferences;
use Illuminate\Support\Facades\DB;
use Tests\TestCase;

/**
 * The per-person key/value store behind `TimezonePreference`,
 * `AppearancePreference`, `LiveUpdatePreference`, `TaskNotificationPreferences`
 * and `Chrome::props()`'s own `chrome.timezone`.
 *
 * ⚠️ TWO THINGS TOGETHER MAKE THE MEMO REAL, AND EITHER ALONE DOES NOTHING.
 * An instance cache on a class nothing binds hands every `app(TaskPreferences::class)`
 * call a fresh, empty object — {@see self::test_the_container_hands_back_one_shared_instance()}
 * is the assertion that would have stayed green with the cache added and the
 * `scoped()` binding left out. `put()`/`forget()` invalidating what they
 * touch is the other half: a write inside one request must not leave a
 * stale answer sitting in the memo for the very next read.
 *
 * Run with:
 *   PIJU_TEST_SUFFIX=<you> php vendor/bin/phpunit tests/Tasks/TaskPreferencesTest.php
 */
final class TaskPreferencesTest extends TestCase
{
    /** No FK on `preferences.user_id` (see the schema migration) — nothing else needs this row to exist. */
    private const USER = 987654321;

    protected function tearDown(): void
    {
        DB::table(TaskPreferences::TABLE)->where('user_id', self::USER)->delete();

        parent::tearDown();
    }

    /**
     * ⚠️ THE WHOLE POINT OF BINDING IT `scoped`. Unbound, this is `false`, and
     * every memo below caches nothing because no two callers ever share one.
     */
    public function test_the_container_hands_back_one_shared_instance(): void
    {
        $this->assertSame(app(TaskPreferences::class), app(TaskPreferences::class));
    }

    /**
     * A key asked for twice costs one query, not two — a MISS included, which
     * is the common answer for most of these seven keys on most accounts:
     * "this reader has never set this key".
     */
    public function test_a_miss_is_read_from_the_database_once(): void
    {
        $preferences = app(TaskPreferences::class);

        DB::flushQueryLog();
        DB::enableQueryLog();

        $first = $preferences->get(self::USER, 'appearance');
        $second = $preferences->get(self::USER, 'appearance');

        $reads = array_filter(
            DB::getQueryLog(),
            static fn (array $query): bool => str_contains($query['query'], TaskPreferences::TABLE)
        );

        DB::disableQueryLog();

        $this->assertNull($first);
        $this->assertNull($second);
        $this->assertCount(1, $reads, 'A miss was asked of the database more than once for the same key.');
    }

    /**
     * Same claim, for a HIT — the ordinary shape once a reader has chosen.
     */
    public function test_a_hit_is_also_read_once(): void
    {
        $preferences = app(TaskPreferences::class);
        $preferences->put(self::USER, 'appearance', ['theme' => 'dark']);

        DB::flushQueryLog();
        DB::enableQueryLog();

        $preferences->get(self::USER, 'appearance');
        $preferences->get(self::USER, 'appearance');

        $reads = array_filter(
            DB::getQueryLog(),
            static fn (array $query): bool => str_contains($query['query'], TaskPreferences::TABLE)
        );

        DB::disableQueryLog();

        $this->assertCount(1, $reads, 'A hit was asked of the database more than once for the same key.');
    }

    /**
     * The cache is about one unit of work, and a write inside it makes a
     * previously-read answer wrong — `ProfileController::update()` saves a
     * preference and the settings dialog re-renders without a fresh request
     * in between.
     */
    public function test_a_write_invalidates_what_was_already_read(): void
    {
        $preferences = app(TaskPreferences::class);

        $this->assertNull($preferences->get(self::USER, 'appearance'), 'the fixture leaked a stored answer.');

        $preferences->put(self::USER, 'appearance', ['theme' => 'dark']);

        $this->assertSame(
            ['theme' => 'dark'],
            $preferences->get(self::USER, 'appearance'),
            'a write was not visible to the very next read in the same request.'
        );
    }

    /**
     * `forget()` is the other write, and must invalidate the same way — a
     * reader who clears a setting must see the default again immediately,
     * not whatever the memo answered before the clear.
     */
    public function test_forgetting_invalidates_what_was_already_read(): void
    {
        $preferences = app(TaskPreferences::class);
        $preferences->put(self::USER, 'appearance', ['theme' => 'dark']);

        $this->assertSame(['theme' => 'dark'], $preferences->get(self::USER, 'appearance'));

        $preferences->forget(self::USER, 'appearance');

        $this->assertNull(
            $preferences->get(self::USER, 'appearance'),
            'forget() left the pre-forget value answering from the memo.'
        );
    }

    /**
     * `has()` answers from its own cache — a THIRD answer (null, for
     * "could not be read") that a decoded `get()` miss cannot represent, so
     * the two must not share one — and is invalidated by a write the same
     * way `get()`'s is.
     */
    public function test_has_is_memoised_and_invalidated_by_a_write(): void
    {
        $preferences = app(TaskPreferences::class);

        $this->assertFalse($preferences->has(self::USER, 'appearance'), 'the fixture leaked a stored answer.');

        $preferences->put(self::USER, 'appearance', ['theme' => 'dark']);

        $this->assertTrue(
            $preferences->has(self::USER, 'appearance'),
            'has() kept answering the pre-write miss after a put().'
        );
    }
}
