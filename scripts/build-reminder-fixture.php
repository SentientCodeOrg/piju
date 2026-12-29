<?php

/**
 * Writes tests/fixtures/task-reminder-cases.json from the PHP
 * `App\Services\TaskReminder`, so `packages/core/when/reminder.ts` can prove it
 * arms the same instant and the same tag. Read back by
 * `tests/Unit/Tasks/TaskReminderFixtureTest.php` (PHP) and
 * `packages/core/when/__tests__/reminder.test.ts` (TS).
 *
 * Run: php scripts/build-reminder-fixture.php — the output is deterministic;
 * commit what it writes. See dev-docs/2026-09-25-phone-local-reminders.md.
 */

require __DIR__ . '/../vendor/autoload.php';

use App\Services\TaskReminder;

$trigger = [
    // [dueDate, dueTime, offset, allDayHour, zone]
    ['2026-09-25', '10:00', 0, 9, 'UTC'],
    ['2026-09-25', '10:00', 30, 9, 'Europe/Rome'],
    ['2026-09-25', '10:00:00', 5, 9, 'Europe/Rome'],
    ['2026-09-25 00:00:00', '10:00', 60, 9, 'America/New_York'],
    ['2026-09-25', '00:10', 30, 9, 'Asia/Tokyo'],
    ['2026-09-25', '09:15', 10080, 9, 'Asia/Kolkata'],
    ['2026-09-25', '12:00', 2880, 9, 'Australia/Lord_Howe'],
    // Rome, spring Sunday: 02:00-02:59 never happens.
    ['2026-03-29', '02:30', 0, 9, 'Europe/Rome'],
    ['2026-03-29', '03:30', 60, 9, 'Europe/Rome'],
    ['2026-03-29', '03:00', 0, 9, 'Europe/Rome'],
    // Rome, autumn Sunday: 02:00-02:59 happens twice.
    ['2026-10-25', '02:30', 0, 9, 'Europe/Rome'],
    ['2026-10-25', '03:30', 60, 9, 'Europe/Rome'],
    ['2026-10-25', '02:00', 0, 9, 'Europe/Rome'],
    // New York's two Sundays.
    ['2026-03-08', '02:30', 0, 9, 'America/New_York'],
    ['2026-11-01', '01:30', 0, 9, 'America/New_York'],
    // Lord Howe moves by half an hour.
    ['2026-10-04', '02:15', 0, 9, 'Australia/Lord_Howe'],
    ['2026-04-05', '01:45', 0, 9, 'Australia/Lord_Howe'],
    // A day's notice across a DST change.
    ['2026-03-30', '09:00', 1440, 9, 'Europe/Rome'],
    ['2026-10-26', '09:00', 1440, 9, 'Europe/Rome'],
    ['2026-03-09', '08:00', 1440, 9, 'America/New_York'],
    // All-day: the instance's hour, and the default for a nonsense one.
    ['2026-09-25', null, 0, 9, 'Europe/Rome'],
    ['2026-09-25', null, 60, 7, 'America/New_York'],
    ['2026-09-25', null, 1440, 0, 'Asia/Tokyo'],
    ['2026-09-25', null, 0, 23, 'Asia/Kolkata'],
    ['2026-09-25', null, 30, 24, 'Europe/Rome'],
    ['2026-09-25', null, 0, -1, 'UTC'],
    ['2026-09-25', '', 0, 9, 'UTC'],
    ['2026-09-25', '25:00', 0, 9, 'UTC'],
    ['2026-03-29', null, 0, 2, 'Europe/Rome'],
    // No reminder.
    ['2026-02-31', '10:00', 0, 9, 'UTC'],
    ['nonsense', '10:00', 0, 9, 'UTC'],
    [null, '10:00', 0, 9, 'UTC'],
    ['2026-09-25', '10:00', null, 9, 'UTC'],
    // A negative offset is clamped to on time.
    ['2026-09-25', '10:00', -30, 9, 'Europe/Rome'],
    ['2028-02-29', '10:00', 0, 9, 'UTC'],
];

$identifier = [
    // [clientToken, id, epochSeconds]
    ['0123456789abcdef0123456789abcdef', 42, 1790000000],
    ['0123456789ABCDEF0123456789ABCDEF', 42, 1790000000],
    ['550e8400-e29b-41d4-a716-446655440000', 43, 1790000000],
    ['ai-3f2a9c', 44, 1790000000],
    [str_repeat('a', 64), 45, 1790000000],
    ['plan-at-2026-09-25', 46, 1790000000],
    [null, 47, 1790000000],
];

$out = [
    'triggerAt' => array_map(static function (array $case): array {
        [$date, $time, $offset, $hour, $zone] = $case;
        $utc = TaskReminder::triggerAt($date, $time, $offset, $hour, new DateTimeZone($zone));

        return [
            'dueDate' => $date,
            'dueTime' => $time,
            'offset' => $offset,
            'allDayHour' => $hour,
            'zone' => $zone,
            'utc' => $utc,
            'epoch' => $utc === null ? null : (new DateTimeImmutable($utc, new DateTimeZone('UTC')))->getTimestamp(),
        ];
    }, $trigger),
    'identifier' => array_map(static fn (array $case): array => [
        'clientToken' => $case[0],
        'id' => $case[1],
        'epoch' => $case[2],
        'tag' => TaskReminder::identifier($case[0], $case[1], $case[2]),
    ], $identifier),
];

file_put_contents(
    __DIR__ . '/../tests/fixtures/task-reminder-cases.json',
    json_encode($out, JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES) . "\n",
);
