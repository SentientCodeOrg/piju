<?php

namespace Tests\Feature;

use App\Models\User;
use App\Services\TaskAccessService;
use App\Services\TaskNotifier;
use App\Services\TaskSpacePins;
use App\Services\TaskSpaceService;
use Illuminate\Support\Facades\DB;
use Illuminate\Testing\TestResponse;
use Tests\Concerns\BuildsTaskSchema;
use Tests\Concerns\CallsTheApi;
use Tests\TestCase;

/**
 * `space.reorder_pins` — the rail's drag, queued: `TaskSpacePins::reorder()`
 * through the command endpoint, the pins it was not given staying in their slots.
 */
final class ApiSpaceReorderPinsTest extends TestCase
{
    use BuildsTaskSchema, CallsTheApi;

    private TaskAccessService $access;
    private TaskSpaceService $spaces;
    private User $owner;

    protected function setUp(): void
    {
        parent::setUp();
        $this->buildSchema();

        $this->access = app(TaskAccessService::class);
        $this->access->flush();
        $this->spaces = new TaskSpaceService($this->access, new TaskNotifier($this->access));

        $this->owner = $this->admin('owner');
        $this->access->flush();
    }

    /** @return list<int> Boards made and pinned by this person, in that order. */
    private function pinned(User $who, array $names): array
    {
        $ids = [];

        foreach ($names as $name) {
            $id = (int) $this->spaces->create(['name' => $name], (int) $who->id)->id;
            $this->access->flush();
            app(TaskSpacePins::class)->pin($id, (int) $who->id);
            $ids[] = $id;
        }

        return $ids;
    }

    /** @return list<int> */
    private function rail(User $who): array
    {
        return DB::table('space_pins')->where('user_id', (int) $who->id)
            ->orderBy('rank')->orderBy('id')->pluck('space_id')->map(static fn ($id): int => (int) $id)->all();
    }

    private function reorder(array $spaceIds): TestResponse
    {
        return $this->postJson('/api/v1/tasks/commands', [
            'commands' => [['id' => 'c1', 'type' => 'space.reorder_pins', 'args' => ['space_ids' => $spaceIds]]],
        ], $this->headers());
    }

    public function test_the_named_pins_trade_their_slots_and_the_rest_stay_put(): void
    {
        [$a, $b, $c] = $this->pinned($this->owner, ['A', 'B', 'C']);

        $response = $this->reorder([$c, $a]);

        $response->assertOk();
        $this->assertSame('ok', $response->json('results.0.status'));
        $this->assertSame([$c, $b, $a], $this->rail($this->owner));
    }

    public function test_another_readers_pins_are_untouched_even_when_named(): void
    {
        $stranger = $this->admin('stranger');
        $this->access->flush();
        [$x, $y] = $this->pinned($stranger, ['X', 'Y']);
        [$a, $b] = $this->pinned($this->owner, ['A', 'B']);

        $this->reorder([$y, $x, $b, $a])->assertOk();

        $this->assertSame([$x, $y], $this->rail($stranger));
        $this->assertSame([$b, $a], $this->rail($this->owner));
    }
}
