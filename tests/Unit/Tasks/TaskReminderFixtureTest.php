<?php

namespace Tests\Unit\Tasks;

use App\Services\TaskReminder;
use DateTimeZone;
use PHPUnit\Framework\TestCase;

/**
 * `tests/fixtures/task-reminder-cases.json` read by BOTH implementations —
 * `packages/core/when/__tests__/reminder.test.ts` reads it for TS. The file is
 * written by `scripts/build-reminder-fixture.php`; this proves it is still what
 * the PHP says, so a drift on either side fails a build.
 * See dev-docs/2026-09-25-phone-local-reminders.md.
 */
final class TaskReminderFixtureTest extends TestCase
{
    /** @return array<string, list<array<string, mixed>>> */
    private static function fixture(): array
    {
        $decoded = json_decode((string) file_get_contents(dirname(__DIR__, 3) . '/tests/fixtures/task-reminder-cases.json'), true);

        return is_array($decoded) ? $decoded : [];
    }

    public function test_trigger_at_agrees_with_the_fixture(): void
    {
        $cases = self::fixture()['triggerAt'] ?? [];
        $this->assertGreaterThanOrEqual(30, count($cases));

        foreach ($cases as $case) {
            $this->assertSame(
                $case['utc'],
                TaskReminder::triggerAt($case['dueDate'], $case['dueTime'], $case['offset'], $case['allDayHour'], new DateTimeZone($case['zone'])),
                json_encode($case),
            );
        }
    }

    public function test_identifier_agrees_with_the_fixture(): void
    {
        $cases = self::fixture()['identifier'] ?? [];
        $this->assertNotEmpty($cases);

        foreach ($cases as $case) {
            $this->assertSame($case['tag'], TaskReminder::identifier($case['clientToken'], $case['id'], $case['epoch']));
        }
    }
}
