<?php

namespace Tests\Unit\Tasks;

use App\Models\Space;
use App\Models\SpaceMember;
use App\Models\Task;
use App\Services\SpaceFilters;
use App\Services\TaskAccessService;
use App\Services\TaskEventRecorder;
use App\Services\TaskGrouping;
use App\Services\TaskNotifier;
use App\Services\TaskService;
use App\Services\TaskSort;
use App\Services\TaskSpaceService;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Tests\Concerns\BuildsTaskSchema;
use Tests\TestCase;

/**
 * Records what the web's sort, grouping and filter answer over one set of
 * tasks, for My tasks' port in `packages/core/view/mine.ts` (mobile
 * web-parity D10) to replay — `CaptureFocusPickFixtureTest`'s arrangement:
 * a port checked against hand-written expectations is checked against what
 * somebody BELIEVED the PHP does.
 *
 * ⚠️ SORT AND GROUP RUN OVER PLAIN OBJECTS, THE FILTER OVER POSTGRES.
 * {@see TaskSort} and {@see TaskGrouping} are pure and unit-tested with
 * `stdClass`; {@see SpaceFilters::apply()} is a query, so the same tasks are
 * written to the database and each filter's surviving ids read back.
 *
 * ⚠️ IT SKIPS UNLESS ASKED, so an ordinary run never writes into the tree.
 *
 * ```bash
 * PIJU_WIRE_FIXTURES=packages/core/view/fixtures \
 *   php vendor/bin/phpunit tests/Unit/Tasks/CaptureMineVocabularyFixtureTest.php
 * ```
 */
final class CaptureMineVocabularyFixtureTest extends TestCase
{
    use BuildsTaskSchema;

    private const TODAY = '2026-09-23';

    /**
     * The tasks, in creation order. Stamps sit at noon UTC so a reader's
     * zone within ±11h reads the same calendar day. `assignee`/`creator` name
     * `me`, `mate` or nobody; label names repeat across case on purpose.
     *
     * @return array<int, array<string, mixed>>
     */
    private function tasks(): array
    {
        $at = static fn (string $day): string => $day . 'T12:00:00+00:00';

        return [
            ['title' => 'alpha', 'priority' => 'urgent', 'due_date' => '2026-09-22', 'assignee' => 'me', 'creator' => 'me',
                'created_at' => $at('2026-09-23'), 'updated_at' => $at('2026-09-23'), 'completed_at' => null,
                'labels' => ['Zeta', 'beta'], 'space' => 'Ops', 'workspace' => 'Acme'],
            ['title' => 'Bravo', 'priority' => 'high', 'due_date' => '2026-09-23', 'assignee' => 'mate', 'creator' => 'mate',
                'created_at' => $at('2026-09-22'), 'updated_at' => $at('2026-09-20'), 'completed_at' => $at('2026-09-22'),
                'labels' => ['Alpha'], 'space' => 'design', 'workspace' => 'beta co'],
            ['title' => 'charlie', 'priority' => 'medium', 'due_date' => '2026-09-30', 'assignee' => null, 'creator' => null,
                'created_at' => $at('2026-09-10'), 'updated_at' => $at('2026-09-01'), 'completed_at' => $at('2026-09-10'),
                'labels' => [], 'space' => 'Ops', 'workspace' => 'Acme'],
            ['title' => 'delta', 'priority' => 'low', 'due_date' => '2026-10-15', 'assignee' => 'me', 'creator' => 'mate',
                'created_at' => $at('2026-08-01'), 'updated_at' => $at('2026-09-23'), 'completed_at' => null,
                'labels' => ['beta'], 'space' => 'Design', 'workspace' => 'beta co'],
            ['title' => 'echo', 'priority' => 'medium', 'due_date' => null, 'assignee' => 'mate', 'creator' => 'me',
                'created_at' => $at('2026-09-23'), 'updated_at' => $at('2026-09-16'), 'completed_at' => $at('2026-08-01'),
                'labels' => [], 'space' => 'ops', 'workspace' => 'Acme'],
            ['title' => 'Foxtrot', 'priority' => 'high', 'due_date' => '2026-09-24', 'assignee' => null, 'creator' => 'me',
                'created_at' => $at('2026-09-17'), 'updated_at' => $at('2026-08-20'), 'completed_at' => $at('2026-09-23'),
                'labels' => ['alpha'], 'space' => 'Ops', 'workspace' => 'Acme'],
        ];
    }

    /** Each a `?sort=` value, read through `TaskSort::from()` over every key. */
    private const SORTS = [
        'title', 'title:desc', 'due', 'due:desc', 'priority', 'priority:desc', 'assignee', 'assignee:desc',
        'creator', 'creator:desc', 'label', 'label:desc', 'created', 'created:desc', 'modified', 'modified:desc',
        'completed', 'completed:desc', 'space', 'space:desc', 'workspace', 'workspace:desc',
        'priority,title:desc', 'creator:desc,created',
    ];

    /** Each a query string `SpaceFilters::from()` reads; `{mate}` is the colleague's id. */
    private const FILTERS = [
        'assignee=me', 'assignee=none', 'assignee={mate}',
        'creator=me', 'creator=none', 'creator={mate}',
        'priority=high', 'label=none', 'label={beta}', 'done=hide',
        'due=overdue', 'due=today', 'due=week', 'due=month', 'due=set', 'due=none',
        'created=today', 'created=week', 'created=month',
        'modified=today', 'modified=week', 'modified=month',
        'completed=today', 'completed=week', 'completed=month', 'completed=set', 'completed=none',
        'creator=me&created=week',
    ];

    public function test_it_records_what_sort_group_and_filter_answer(): void
    {
        $dir = (string) env('PIJU_WIRE_FIXTURES', '');

        if ($dir === '') {
            $this->markTestSkipped('Set PIJU_WIRE_FIXTURES to record the fixture.');
        }

        Carbon::setTestNow(Carbon::parse(self::TODAY . 'T12:00:00Z'));
        $this->buildSchema();

        $access = app(TaskAccessService::class);
        $access->flush();
        $spaces = new TaskSpaceService($access, new TaskNotifier($access));
        $service = new TaskService($access, new TaskEventRecorder(), new TaskNotifier($access));

        $me = $this->admin('reader');
        $mate = $this->admin('mate');
        $access->flush();
        $space = $spaces->create(['name' => 'Ops'], (int) $me->id);
        $spaces->addMember(Space::find($space->id), (int) $mate->id, SpaceMember::ROLE_EDITOR, (int) $me->id);
        $access->flush();

        $people = ['me' => $me, 'mate' => $mate];
        $labelIds = [];
        $tasks = [];

        foreach ($this->tasks() as $spec) {
            $id = (int) $service->create((int) $space->id, [
                'title' => $spec['title'],
                'priority' => $spec['priority'],
                'due_date' => $spec['due_date'],
                'assigned_to' => $spec['assignee'] === null ? null : (int) $people[$spec['assignee']]->id,
            ], (int) $me->id)->id;

            DB::table('tasks')->where('id', $id)->update([
                'created_by' => $spec['creator'] === null ? null : (int) $people[$spec['creator']]->id,
                'created_at' => $spec['created_at'],
                'updated_at' => $spec['updated_at'],
                'completed_at' => $spec['completed_at'],
            ]);

            foreach ($spec['labels'] as $name) {
                $labelIds[$name] ??= (int) DB::table('labels')->insertGetId([
                    'tenant_id' => self::TENANT, 'space_id' => (int) $space->id, 'name' => $name,
                ]);
                DB::table('label_task')->insert(['tenant_id' => self::TENANT, 'task_id' => $id, 'label_id' => $labelIds[$name]]);
            }

            $tasks[] = ['id' => $id] + $spec;
        }

        $ids = array_column($tasks, 'id');
        $objects = array_map(fn (array $t): object => $this->plain($t, $people), $tasks);
        $now = Carbon::parse(self::TODAY . 'T12:00:00Z');

        $sorts = [];
        foreach (self::SORTS as $raw) {
            $sorts[] = [
                'sort' => $raw,
                'ids' => TaskSort::from($raw, TaskSort::KEYS)->sort(collect($objects))->pluck('id')->map(fn ($id): int => (int) $id)->all(),
            ];
        }

        $groups = [];
        foreach (array_diff(TaskGrouping::KEYS, [TaskGrouping::SECTION]) as $key) {
            $groups[] = [
                'group' => $key,
                'buckets' => array_map(static fn (array $bucket): array => [
                    'key' => (string) $bucket['key'],
                    'name' => $bucket['name'],
                    'ids' => array_map(static fn (object $t): int => (int) $t->id, $bucket['tasks']),
                ], TaskGrouping::from($key, TaskGrouping::KEYS)->group($objects, $now)),
            ];
        }

        $filters = [];
        foreach (self::FILTERS as $raw) {
            $query = [];
            parse_str(strtr($raw, ['{mate}' => (string) $mate->id, '{beta}' => (string) $labelIds['beta']]), $query);
            $filters[] = [
                'filter' => $raw,
                'query' => $query,
                'ids' => SpaceFilters::from($query)
                    ->apply(Task::query()->whereIn('tasks.id', $ids)->orderBy('tasks.id'), (int) $me->id)
                    ->pluck('tasks.id')->map(fn ($id): int => (int) $id)->all(),
            ];
        }

        Carbon::setTestNow();

        if (!is_dir($dir)) {
            mkdir($dir, 0755, true);
        }

        $body = json_encode([
            'generated_by' => 'App\\Services\\TaskSort, TaskGrouping, SpaceFilters, piju',
            'regenerate' => 'PIJU_WIRE_FIXTURES=packages/core/view/fixtures '
                . 'php vendor/bin/phpunit tests/Unit/Tasks/CaptureMineVocabularyFixtureTest.php',
            'today' => self::TODAY,
            'sort_keys' => TaskSort::KEYS,
            'group_keys' => TaskGrouping::KEYS,
            'people' => ['me' => ['id' => (int) $me->id, 'name' => (string) $me->full_name], 'mate' => ['id' => (int) $mate->id, 'name' => (string) $mate->full_name]],
            'labels' => $labelIds,
            'tasks' => $tasks,
            'sorts' => $sorts,
            'groups' => $groups,
            'filters' => $filters,
        ], JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES) . "\n";

        $this->assertNotFalse(file_put_contents($dir . '/mine-vocabulary.json', $body));
    }

    /**
     * One task as `TaskSort`/`TaskGrouping` read it: the relations they name,
     * as plain objects.
     *
     * @param array<string, mixed> $task
     * @param array<string, \App\Models\User> $people
     */
    private function plain(array $task, array $people): object
    {
        $person = static fn (?string $who): ?object => $who === null ? null : (object) ['full_name' => $people[$who]->full_name];

        return (object) [
            'id' => $task['id'],
            'title' => $task['title'],
            'priority' => $task['priority'],
            'due_date' => $task['due_date'],
            'assignee' => $person($task['assignee']),
            'creator' => $person($task['creator']),
            'labels' => array_map(static fn (string $name): object => (object) ['name' => $name], $task['labels']),
            'created_at' => $task['created_at'],
            'updated_at' => $task['updated_at'],
            'completed_at' => $task['completed_at'],
            'space' => (object) ['name' => $task['space']],
            'workspace_name' => $task['workspace'],
        ];
    }
}
