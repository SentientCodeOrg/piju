<?php

namespace App\Services\Demo;

use App\Contracts\HostClock;
use App\Models\Note;
use App\Models\SpaceMember;
use App\Models\Space;
use App\Models\Task;
use App\Services\NoteLinkIndex;
use App\Services\Ordering\Rank;
use App\Services\TaskSpaceLinkService;
use App\Support\Tenancy\TenantContext;
use Carbon\CarbonImmutable;
use Illuminate\Support\Facades\DB;

/**
 * The rich content of the shared demo account, from `database/demo/content.php`.
 *
 * ⚠️ IT NOTIFIES NOBODY. Every row is written straight to its table — the
 * pattern of {@see \App\Services\TaskDemoSpaceService} — because a seed through
 * TaskService, the comment service or the dependency service would mail,
 * push and record a timeline of work that does not exist. The three bell rows
 * are written on purpose, as rows.
 *
 * ⚠️ CALLED WITH THE CONTEXT ALREADY APPLIED, team workspace active. The
 * personal tasks move there with `actIn()` and back, so every row takes its
 * `tenant_id` from the column DEFAULT, as everywhere else.
 *
 * dev-docs/2026-10-08-onboarding-guide-and-demo-account.md §D7
 *
 * @package App\Services\Demo
 */
class DemoContent
{
    private CarbonImmutable $today;

    /** @var array<string, int> */
    private array $people;

    /** @var array<int, string> */
    private array $ranks;

    /** @var array<string, int> */
    private array $count = [];

    /**
     * @param int $demoId
     * @param array<string, int> $people 'demo' and each `Demo::MEMBERS` key => user id.
     * @param int $team
     * @param int $personal
     * @return array<string, int> What was written, by kind.
     */
    public function seed(int $demoId, array $people, int $team, int $personal): array
    {
        $data = require database_path('demo/content.php');

        // ⚠️ THE DEMO'S DAY, NOT THE PROCESS'S — `app.timezone` is the storage
        // zone, UTC, and nobody's day. Step 6 wrote `users.timezone` first.
        $this->today = app(HostClock::class)->nowFor($demoId)->startOfDay();
        $this->people = $people;
        $this->ranks = Rank::sequence(null, null, 32);
        $this->count = [];

        $board = $this->space($data['board']);
        $sections = [];
        foreach (array_values($data['board']['sections']) as $i => [$name, $done]) {
            $sections[array_keys($data['board']['sections'])[$i]] = $this->insert('sections', [
                'space_id' => $board, 'name' => $name, 'rank' => $this->ranks[$i], 'is_done_section' => $done,
                'created_by' => $demoId, 'created_at' => now(), 'updated_at' => now(),
            ]);
        }

        $labels = [];
        foreach ($data['board']['labels'] as $key => [$name, $color]) {
            $labels[$key] = $this->insert('labels', [
                'space_id' => $board, 'name' => $name, 'color' => $color, 'created_by' => $demoId, 'created_at' => now(),
            ]);
        }

        [$fieldName, $options] = $data['board']['effort'];
        $effort = $this->insert('field_definitions', [
            'space_id' => $board, 'name' => $fieldName, 'type' => 'select', 'options' => json_encode($options),
            'created_by' => $demoId, 'created_at' => now(), 'updated_at' => now(),
        ]);

        $tasks = $this->tasks($board, $sections, $data['board']['tasks']);

        foreach ($data['board']['tasks'] as $key => $row) {
            foreach ($row['labels'] ?? [] as $label) {
                $this->insert('label_task', ['task_id' => $tasks[$key], 'label_id' => $labels[$label], 'created_at' => now()]);
            }
            if (isset($row['effort'])) {
                $this->insert('field_values', [
                    'task_id' => $tasks[$key], 'field_id' => $effort, 'value' => $row['effort'],
                    'updated_by' => $demoId, 'updated_at' => now(),
                ]);
            }
        }

        foreach ($data['board']['depends'] as [$blocked, $blocker]) {
            $this->insert('dependencies', [
                'blocked_task_id' => $tasks[$blocked], 'blocker_task_id' => $tasks[$blocker],
                'created_by' => $demoId, 'created_at' => now(),
            ], 'dependencies');
        }

        foreach ($data['board']['comments'] as $i => [$task, $who, $body]) {
            // Oldest first, a few hours apart, so the thread reads in order.
            $at = now()->subHours(count($data['board']['comments']) - $i);
            $this->insert('comments', [
                'task_id' => $tasks[$task], 'user_id' => $people[$who],
                'body' => str_replace('{demo}', '<@' . $demoId . '>', $body),
                'created_at' => $at, 'updated_at' => $at,
            ], 'comments');
        }

        $folder = $this->insert('note_folders', [
            'space_id' => $board, 'name' => $data['board']['folder'], 'rank' => $this->ranks[0],
            'created_by' => $demoId, 'created_at' => now(), 'updated_at' => now(),
        ]);
        $notes = [];
        foreach ($data['board']['notes'] as $i => [$title, $body]) {
            $notes[] = $this->insert('notes', [
                'space_id' => $board, 'folder_id' => $folder, 'title' => $title, 'body' => $body,
                'rank' => $this->ranks[$i], 'created_by' => $demoId, 'created_at' => now(), 'updated_at' => now(),
            ], 'notes');
        }
        // ⚠️ AFTER EVERY NOTE EXISTS, or a `[[Title]]` to a later one indexes as unresolved.
        foreach (Note::query()->whereIn('id', $notes)->get() as $note) {
            app(NoteLinkIndex::class)->forNote($note);
        }

        $calendar = $this->space($data['timeline']);
        $campaigns = $this->insert('sections', [
            'space_id' => $calendar, 'name' => $data['timeline']['section'], 'rank' => $this->ranks[0],
            'created_by' => $demoId, 'created_at' => now(), 'updated_at' => now(),
        ]);
        $this->tasks($calendar, [], $data['timeline']['tasks'], $campaigns);

        TenantContext::actIn($personal);
        try {
            $mine = $this->insert('spaces', [
                'name' => __('app.personal_space'), 'visibility' => Space::VISIBILITY_PRIVATE, 'icon' => 'fas fa-user',
                'owner_user_id' => $demoId, 'personal_user_id' => $demoId,
                'created_by' => $demoId, 'created_at' => now(), 'updated_at' => now(),
            ], 'spaces');
            $this->member($mine, $demoId, SpaceMember::ROLE_OWNER);
            $this->tasks($mine, [], $data['personal']);
        } finally {
            TenantContext::actIn($team);
        }

        foreach ($data['habits'] as $position => [$title, $color, $missed]) {
            $habit = $this->insert('habits', [
                'user_id' => $demoId, 'title' => $title, 'color' => $color, 'position' => $position,
                'schedule' => json_encode(['days' => [1, 2, 3, 4, 5, 6, 7]]), 'frequency' => 'daily',
                'starts_on' => $this->day(-30), 'created_at' => now(), 'updated_at' => now(),
            ], 'habits');

            // The last 14 days, today left for the visitor to tick.
            for ($ago = 14; $ago >= 1; $ago--) {
                if (!in_array($ago, $missed, true)) {
                    $this->insert('habit_checkins', [
                        'habit_id' => $habit, 'user_id' => $demoId, 'day' => $this->day(-$ago),
                        'created_at' => now(),
                    ], 'check-ins');
                }
            }
        }

        foreach ($data['blocks'] as [$day, $start, $minutes, $what]) {
            $this->insert('time_blocks', [
                'user_id' => $demoId, 'task_id' => $tasks[$what] ?? null, 'title' => isset($tasks[$what]) ? null : $what,
                'block_date' => $this->day($day), 'start_time' => $start . ':00', 'duration_minutes' => $minutes,
                'created_at' => now(), 'updated_at' => now(),
            ], 'time blocks');
        }

        foreach ($data['alerts'] as [$event, $task]) {
            $this->insert('alerts', [
                'task_id' => $tasks[$task], 'space_id' => $board, 'user_id' => $demoId, 'event' => $event, 'created_at' => now(),
            ], 'alerts');
        }

        return $this->count;
    }

    /**
     * A team space: everybody in the workspace sees it, the demo owns it, the colleagues edit it.
     *
     * @param array<string, mixed> $row
     */
    private function space(array $row): int
    {
        $id = $this->insert('spaces', [
            'name' => $row['name'], 'description' => $row['description'], 'color' => $row['color'], 'icon' => $row['icon'],
            'owner_user_id' => $this->people['demo'], 'visibility' => Space::VISIBILITY_MODULE,
            'created_by' => $this->people['demo'], 'created_at' => now(), 'updated_at' => now(),
        ], 'spaces');

        foreach ($this->people as $key => $userId) {
            $this->member($id, $userId, $key === 'demo' ? SpaceMember::ROLE_OWNER : SpaceMember::ROLE_EDITOR);
        }

        return $id;
    }

    private function member(int $spaceId, int $userId, string $role): void
    {
        DB::table('space_members')->insert([
            'space_id' => $spaceId, 'user_id' => $userId, 'role' => $role,
            'created_by' => $this->people['demo'], 'created_at' => now(),
        ]);
    }

    /**
     * Tasks in data-file order; a parent is always declared before its children.
     *
     * ⚠️ THROUGH `createHome()`, like the tutorial board: a task with no
     * `space_links` row is on no board, and that row has exactly one writer.
     *
     * @param array<string, int> $sections
     * @param array<array-key, array<array-key, mixed>> $rows
     * @return array<array-key, int> Key => task id.
     */
    private function tasks(int $spaceId, array $sections, array $rows, ?int $section = null): array
    {
        $ids = [];
        $slot = [];

        foreach ($rows as $key => $row) {
            [$title, $in, $who] = $row;
            $by = $this->people[$who];
            $done = $row['done'] ?? false;

            $task = new Task();
            $task->space_id = $spaceId;
            $task->parent_task_id = isset($row['parent']) ? $ids[$row['parent']] : null;
            $task->title = $title;
            $task->description = $row['body'] ?? null;
            $task->type = ($row['milestone'] ?? false) ? Task::TYPE_MILESTONE : Task::TYPE_TASK;
            $task->assigned_to = $by;
            $task->start_date = isset($row['start']) ? $this->day($row['start']) : null;
            $task->due_date = isset($row['due']) ? $this->day($row['due']) : null;
            $task->priority = $row['priority'] ?? Task::PRIORITY_MEDIUM;
            $task->completed_at = $done ? now() : null;
            $task->completed_by = $done ? $by : null;
            $task->created_by = $this->people['demo'];
            $task->updated_by = $this->people['demo'];
            $task->created_at = now();
            $task->updated_at = now();
            $task->save();

            $sectionId = $in !== null ? $sections[$in] : ($task->parent_task_id === null ? $section : null);
            app(TaskSpaceLinkService::class)->createHome($task, $this->people['demo'], $sectionId);

            // One rank sequence per column (or per parent), in data-file order.
            $group = $task->parent_task_id ?? 's' . $sectionId;
            $slot[$group] = ($slot[$group] ?? -1) + 1;
            DB::table('space_links')->where('task_id', (int) $task->id)->where('space_id', $spaceId)
                ->update(['rank' => $this->ranks[$slot[$group]]]);

            $ids[$key] = (int) $task->id;
            $this->count['tasks'] = ($this->count['tasks'] ?? 0) + 1;
        }

        return $ids;
    }

    /** One raw insert, its id back, counted under `$kind` when given. */
    private function insert(string $table, array $row, ?string $kind = null): int
    {
        if ($kind !== null) {
            $this->count[$kind] = ($this->count[$kind] ?? 0) + 1;
        }

        return (int) DB::table($table)->insertGetId($row);
    }

    private function day(int $offset): string
    {
        return $this->today->addDays($offset)->toDateString();
    }
}
