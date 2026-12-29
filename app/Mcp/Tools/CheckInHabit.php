<?php

namespace App\Mcp\Tools;

use App\Contracts\HostClock;
use App\Models\HabitCheckin;
use App\Services\HabitService;
use Illuminate\Contracts\JsonSchema\JsonSchema;
use Laravel\Mcp\Request;
use Laravel\Mcp\Response;
use Laravel\Mcp\ResponseFactory;
use Laravel\Mcp\Server\Tools\Annotations\IsDestructive;
use Laravel\Mcp\Server\Tools\Annotations\IsOpenWorld;
use Laravel\Mcp\Server\Tools\Annotations\IsReadOnly;

/**
 * ⚠️ ONLY EVER RAISES A DAY. `habit.checkin` with 0 deletes the day's row and its
 * diary note, and lowering deletes reward entries; neither happens here. And the
 * service answers true while writing nothing for a day the habit does not expect,
 * so the row is read back.
 */
#[IsReadOnly(false)]
#[IsDestructive(false)]
#[IsOpenWorld(false)]
class CheckInHabit extends PijuTool
{
    protected string $name = 'check_in_habit';

    protected string $title = 'Check in habit';

    protected string $description = 'Record a habit for today or a past day: the amount for that day, 1 or more (default 1; a count habit defaults to its goal). To undo or lower a check-in, use PiJu.';

    public function schema(JsonSchema $schema): array
    {
        return [
            'habit_id' => $schema->integer()->required()->description('A habit id from list_habits.'),
            'day' => $schema->string()->description("YYYY-MM-DD, today or earlier, in the person's day. Default today."),
            'amount' => $schema->integer()->min(1)->max(1000000),
        ];
    }

    protected function run(Request $request, int $actor): Response|ResponseFactory
    {
        $args = $request->validate([
            'habit_id' => 'required|integer|min:1',
            'day' => 'sometimes|date_format:Y-m-d',
            'amount' => 'sometimes|integer|max:1000000',
        ]);

        $habit = app(HabitService::class)->findOwned($actor, (int) $args['habit_id']);

        if ($habit === null) {
            return Response::error(__('api.command_target_missing'));
        }

        $day = $args['day'] ?? app(HostClock::class)->nowFor($actor)->format('Y-m-d');
        $count = $habit->goal_kind === \App\Models\Habit::GOAL_COUNT;
        $asked = (int) ($args['amount'] ?? ($count ? max(1, (int) $habit->goal_target) : 1));
        // A yes/no habit holds 0 or 1, as setDay() clamps it.
        $amount = $count ? $asked : min(1, $asked);
        $existing = HabitCheckin::query()->where('habit_id', $habit->id)->where('day', $day)->first();

        // ⚠️ A SKIPPED DAY HOLDS THE STREAK; recording over it would turn it into a missed one.
        if ($existing?->skipped) {
            return Response::error(__('api.mcp_habit_skipped'));
        }

        $recorded = $existing?->amount;

        if ($asked < 1 || ($recorded !== null && $amount < (int) $recorded)) {
            return Response::error(__('api.mcp_habit_amount'));
        }

        $data = $this->command('habit.checkin', ['habit_id' => (int) $habit->id, 'day' => $day, 'amount' => $amount], $actor);

        if ($data instanceof Response) {
            return $data;
        }

        $row = HabitCheckin::query()->where('habit_id', $habit->id)->where('day', $day)->first();

        if ($row === null || $row->skipped || (int) $row->amount !== $amount) {
            return Response::error(__('api.mcp_habit_day_not_expected'));
        }

        $snapshot = ListHabits::snapshot($actor);

        return $this->ok([
            'habit_id' => (int) $habit->id,
            'day' => $day,
            'amount' => $amount,
            'habit' => collect($snapshot['habits'])->firstWhere('id', (int) $habit->id),
        ]);
    }
}
