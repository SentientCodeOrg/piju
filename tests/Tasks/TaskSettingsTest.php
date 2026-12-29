<?php

namespace SentientOS\Tests\Tasks;

use App\Services\TaskReminder;
use App\Services\TaskReminderService;
use App\Services\TaskSettings;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use App\Support\Settings;
use Tests\TestCase;

/**
 * The three instance-wide numbers, and the two ways of reading a blank wrong.
 *
 * ⚠️ WHAT THIS FILE IS REALLY GUARDING is the difference between "nobody said"
 * and "somebody said zero". `(int) ''` is `0`, and `0` means midnight for the
 * all-day hour and no catch-up at all for the scan — so a half-filled `.env`
 * or an emptied settings row must not arrive at either by accident, while an
 * administrator who types the digit must get exactly what they typed.
 *
 * Run with:
 *   docker exec -e DB_CONNECTION=sqlite -e DB_DATABASE=:memory: sentient-os-app \
 *     php vendor/bin/phpunit tests/Tasks/TaskSettingsTest.php
 */
final class TaskSettingsTest extends TestCase
{
    // For dropTableForTest(), which puts the schema back afterwards.
    use \Tests\Concerns\BuildsTaskSchema;

    protected function setUp(): void
    {
        parent::setUp();

        // ⚠️ SQLITE OR NOTHING, and this guard is not a formality. The
        // container exports a real DB_CONNECTION=mysql / DB_DATABASE=sentient_os
        // which beats phpunit.xml's <env> block, so `phpunit
        // tests/Tasks/TaskSettingsTest.php` with no -e flags — the shape
        // anybody types for one file — would run the create and the DROP below
        // against the instance's own database. `DROP TABLE` is DDL: it
        // auto-commits, no transaction wraps these tests, and `settings` holds
        // the org's email, its SMTP, its module gates and its branding. There
        // is no undo. Every schema-mutating test in this directory carries the
        // same guard.


        Settings::clearCache();

        // The environment as a stock instance has it: the config file's own
        // defaults, so a test that means to exercise the fallback is not
        // reading whatever the developer's `.env` happens to hold.
        config([
            'tasks.reminder_all_day_hour' => 9,
            'tasks.reminder_catch_up_minutes' => 120,
            'tasks.due_soon_days' => 7,
        ]);
    }

    protected function tearDown(): void
    {
        Settings::clearCache();

        parent::tearDown();
    }

    /**
     * Nothing stored: the config file answers.
     */
    public function testFallsBackToConfigWhenNothingIsStored(): void
    {
        $this->assertSame(9, TaskSettings::allDayHour());
        $this->assertSame(120, TaskSettings::catchUpMinutes());
        $this->assertSame(7, TaskSettings::dueSoonDays());
    }

    /**
     * A stored row beats the environment — the whole point of the screen.
     */
    public function testStoredValuesBeatTheConfigFile(): void
    {
        $this->store(TaskSettings::KEY_ALL_DAY_HOUR, '8');
        $this->store(TaskSettings::KEY_CATCH_UP_MINUTES, '45');
        $this->store(TaskSettings::KEY_DUE_SOON_DAYS, '14');

        $this->assertSame(8, TaskSettings::allDayHour());
        $this->assertSame(45, TaskSettings::catchUpMinutes());
        $this->assertSame(14, TaskSettings::dueSoonDays());
    }

    /**
     * ⚠️ AN EMPTY ROW IS NOT MIDNIGHT. It is the same nothing an absent row is.
     */
    public function testAnEmptyStoredValueReadsAsNobodyHavingSaid(): void
    {
        $this->store(TaskSettings::KEY_ALL_DAY_HOUR, '');
        $this->store(TaskSettings::KEY_CATCH_UP_MINUTES, '');
        $this->store(TaskSettings::KEY_DUE_SOON_DAYS, '');

        $this->assertSame(9, TaskSettings::allDayHour());
        $this->assertSame(120, TaskSettings::catchUpMinutes());
        $this->assertSame(7, TaskSettings::dueSoonDays());
    }

    /**
     * ⚠️ AND NEITHER IS A BLANK `.env` LINE, which is what `config()` hands
     * back as `''` when the key is present with nothing after the equals.
     */
    public function testAnEmptyConfigValueReadsAsTheModuleDefault(): void
    {
        config([
            'tasks.reminder_all_day_hour' => '',
            'tasks.reminder_catch_up_minutes' => '',
            'tasks.due_soon_days' => '',
        ]);

        $this->assertSame(TaskReminder::DEFAULT_ALL_DAY_HOUR, TaskSettings::allDayHour());
        $this->assertSame(TaskReminderService::DEFAULT_CATCH_UP_MINUTES, TaskSettings::catchUpMinutes());
        $this->assertSame(TaskSettings::DEFAULT_DUE_SOON_DAYS, TaskSettings::dueSoonDays());
    }

    /**
     * ⚠️ A TYPED ZERO IS HONOURED where it means something: midnight for the
     * hour, and no catch-up at all for the scan.
     */
    public function testATypedZeroIsKeptForTheHourAndTheWindow(): void
    {
        $this->store(TaskSettings::KEY_ALL_DAY_HOUR, '0');
        $this->store(TaskSettings::KEY_CATCH_UP_MINUTES, '0');

        $this->assertSame(0, TaskSettings::allDayHour());
        $this->assertSame(0, TaskSettings::catchUpMinutes());
    }

    /**
     * ⚠️ EXCEPT FOR THE DIGEST HORIZON, where zero has always meant "nobody
     * said" — a daily mail with a zero-day window is an empty mail sent every
     * morning, so TaskDigestService's reading is kept.
     */
    public function testAZeroDigestHorizonReadsAsNobodyHavingSaid(): void
    {
        $this->store(TaskSettings::KEY_DUE_SOON_DAYS, '0');

        $this->assertSame(7, TaskSettings::dueSoonDays());
    }

    /**
     * An hour no clock has is a value nothing can use.
     */
    public function testAnHourOutsideTheDayFallsBack(): void
    {
        $this->store(TaskSettings::KEY_ALL_DAY_HOUR, '25');
        $this->assertSame(9, TaskSettings::allDayHour());

        $this->store(TaskSettings::KEY_ALL_DAY_HOUR, '-1');
        Settings::clearCache();
        $this->assertSame(9, TaskSettings::allDayHour());
    }

    /**
     * Words are not numbers, on either side of the precedence.
     */
    public function testNonNumericValuesFallBack(): void
    {
        $this->store(TaskSettings::KEY_CATCH_UP_MINUTES, 'soon');
        config(['tasks.reminder_catch_up_minutes' => 'later']);

        $this->assertSame(TaskReminderService::DEFAULT_CATCH_UP_MINUTES, TaskSettings::catchUpMinutes());
    }

    /**
     * save() writes all three, and they read back as themselves.
     */
    public function testSaveWritesEveryKey(): void
    {
        $this->assertTrue(TaskSettings::save(7, 240, 21));

        $this->assertSame('7', DB::table('settings')
            ->where('setting_key', TaskSettings::KEY_ALL_DAY_HOUR)->value('setting_value'));

        Settings::clearCache();

        $this->assertSame([
            'all_day_hour' => 7,
            'catch_up_minutes' => 240,
            'due_soon_days' => 21,
        ], TaskSettings::all());
    }

    /**
     * ⚠️ SAVING TWICE UPDATES THE ROW rather than failing on the primary key —
     * the settings table is keyed by name, and a screen that could only be
     * saved once would be a screen that appears to work exactly once.
     */
    public function testSavingTwiceKeepsTheLastValue(): void
    {
        TaskSettings::save(7, 240, 21);
        TaskSettings::save(6, 60, 3);

        Settings::clearCache();

        $this->assertSame(6, TaskSettings::allDayHour());
        $this->assertSame(60, TaskSettings::catchUpMinutes());
        $this->assertSame(3, TaskSettings::dueSoonDays());
        $this->assertSame(1, DB::table('settings')
            ->where('setting_key', TaskSettings::KEY_ALL_DAY_HOUR)->count());
    }

    /**
     * ⚠️ A WRITE THAT DID NOT HAPPEN SAYS SO. Settings::set() catches its own
     * exception and answers false rather than throwing, so this boolean is the
     * only thing standing between a failed save and a screen that says "saved"
     * over the old numbers.
     */
    public function testSaveReportsAFailedWrite(): void
    {
        // ⚠️ THE TABLE, TAKEN AWAY UNDERNEATH IT — which is what a half-migrated
        // instance looks like from in here, and what this test had stopped
        // doing: only the cache clear was left, so `save()` wrote happily and
        // reported true.
        $this->dropTableForTest('settings');
        Settings::clearCache();

        $this->assertFalse(TaskSettings::save(7, 240, 21));
    }

    /**
     * @param string $key
     * @param string $value
     * @return void
     */
    private function store(string $key, string $value): void
    {
        DB::table('settings')->updateOrInsert(['setting_key' => $key], ['setting_value' => $value]);

        // ⚠️ The cache is static and survives the write above, which goes
        // round Settings::set() on purpose so that an EMPTY value can be planted
        // — set() would cache it, and the read under test would then never
        // touch the row this test is about.
        Settings::clearCache();
    }
}
