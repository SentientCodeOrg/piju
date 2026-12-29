<?php

namespace App\Mcp\Tools;

use App\Models\Habit;
use Illuminate\Contracts\JsonSchema\JsonSchema;
use Illuminate\Support\Str;
use Laravel\Mcp\Request;
use Laravel\Mcp\Response;
use Laravel\Mcp\ResponseFactory;
use Laravel\Mcp\Server\Tools\Annotations\IsDestructive;
use Laravel\Mcp\Server\Tools\Annotations\IsOpenWorld;
use Laravel\Mcp\Server\Tools\Annotations\IsReadOnly;

#[IsReadOnly(false)]
#[IsDestructive(false)]
#[IsOpenWorld(false)]
class CreateHabit extends PijuTool
{
    protected string $name = 'create_habit';

    protected string $title = 'Create habit';

    protected string $description = 'Create a habit for the person. Daily by default; goal_target makes it a count habit.';

    public function schema(JsonSchema $schema): array
    {
        return [
            'title' => $schema->string()->required()->max(200),
            'frequency' => $schema->string()->enum([Habit::FREQUENCY_DAILY, Habit::FREQUENCY_WEEKLY, Habit::FREQUENCY_INTERVAL]),
            'days' => $schema->array()->items($schema->integer()->min(1)->max(7))->description('Weekdays 1 (Monday) to 7, for a daily habit on chosen days.'),
            'times_per_week' => $schema->integer()->min(1)->max(7)->description('For a weekly habit.'),
            'every' => $schema->integer()->min(1)->max(365)->description('For an interval habit: every N days.'),
            'goal_target' => $schema->integer()->min(1)->max(1000000)->description('Makes it a count habit.'),
            'goal_unit_name' => $schema->string()->max(64),
            'color' => $schema->string()->max(32),
        ];
    }

    protected function run(Request $request, int $actor): Response|ResponseFactory
    {
        $args = $request->all();
        $schedule = array_filter([
            'days' => $args['days'] ?? null,
            'times_per_week' => $args['times_per_week'] ?? null,
            'every' => $args['every'] ?? null,
        ], static fn (mixed $v): bool => $v !== null);
        $fields = array_filter([
            'title' => $args['title'] ?? null,
            'frequency' => $args['frequency'] ?? null,
            'goal_target' => $args['goal_target'] ?? null,
            'goal_unit_name' => $args['goal_unit_name'] ?? null,
            'color' => $args['color'] ?? null,
        ], static fn (mixed $v): bool => $v !== null);

        $data = $this->command('habit.create', $fields + ($schedule === [] ? [] : ['schedule' => $schedule]) + [
            'goal_kind' => isset($fields['goal_target']) ? Habit::GOAL_COUNT : Habit::GOAL_BINARY,
            'client_token' => 'mcp-' . Str::uuid(),
        ], $actor);

        if ($data instanceof Response) {
            return $data;
        }

        return $this->ok($data + ['habit' => collect(ListHabits::snapshot($actor)['habits'])->firstWhere('id', $data['habit_id'])]);
    }
}
