<?php

namespace App\Mcp\Tools;

use App\Mcp\Wire;
use App\Services\HabitPreferences;
use App\Services\HabitService;
use Illuminate\Contracts\JsonSchema\JsonSchema;
use Laravel\Mcp\Request;
use Laravel\Mcp\Response;
use Laravel\Mcp\ResponseFactory;
use Laravel\Mcp\Server\Tools\Annotations\IsOpenWorld;
use Laravel\Mcp\Server\Tools\Annotations\IsReadOnly;

/**
 * ⚠️ WRITES NOTHING: `forScreen($settle = false)` skips the reward ledger's
 * settling and the archiving of ended habits, and an ended habit is dropped here.
 */
#[IsReadOnly]
#[IsOpenWorld(false)]
class ListHabits extends PijuTool
{
    protected string $name = 'list_habits';

    protected string $title = 'List habits';

    protected string $description = "The person's own habits: streaks and today's state, in their own day. If the person has switched Habits off in PiJu, mention it (enabled is false).";

    public function schema(JsonSchema $schema): array
    {
        return [];
    }

    /**
     * @return array{today: string, enabled: bool, habits: array<int, array<string, mixed>>}
     */
    public static function snapshot(int $actor): array
    {
        $screen = app(HabitService::class)->forScreen($actor, false);
        $habits = array_values(array_filter($screen['habits'], static fn (array $row): bool => $row['endsOn'] === null || $row['endsOn'] >= $screen['today']));

        return [
            'today' => $screen['today'],
            'enabled' => app(HabitPreferences::class)->enabled($actor),
            'habits' => array_map(Wire::habit(...), $habits),
        ];
    }

    protected function run(Request $request, int $actor): Response|ResponseFactory
    {
        return $this->ok(self::snapshot($actor));
    }
}
