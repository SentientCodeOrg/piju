<?php

namespace Tests\Tasks\Concerns;

use App\Services\TaskLiveBroadcaster;

/**
 * A {@see TaskLiveBroadcaster} that records instead of sending.
 *
 * ⚠️ SWAPPED IN THE CONTAINER, NOT MOCKED AT THE DRIVER. The broadcaster is a
 * singleton, and standing up a broadcast driver to reach the arithmetic above
 * it would be a test of Laravel — the same argument
 * {@see \SentientOS\Tests\Tasks\LiveBroadcastWiringTest} makes.
 *
 * ⚠️ AND BOUND BEFORE ANYTHING RESOLVES THE REAL ONE. TaskCommentService and
 * TaskAttachmentService take it as a CONSTRUCTOR argument, so a swap made after
 * either is resolved leaves the real instance behind it and every assertion
 * here passes on an empty list. Call {@see recordLiveTouches()} first in
 * setUp(), before the services.
 *
 * Only `touch()` is overridden, never `touchTask()` — the board fan-out is the
 * behaviour under test in every one of these files, so it has to run for real.
 */
trait RecordsLiveTouches
{
    /** @var object&TaskLiveBroadcaster */
    protected $live;

    /**
     * Put a recording broadcaster in the container and hold on to it.
     *
     * @return void
     */
    protected function recordLiveTouches(): void
    {
        $this->live = new class () extends TaskLiveBroadcaster {
            /** @var array<int, array{0: int|null, 1: int|null}> */
            public array $touched = [];

            public function touch(?int $spaceId, ?int $taskId = null): void
            {
                $this->touched[] = [$spaceId, $taskId];
            }
        };

        $this->app->instance(TaskLiveBroadcaster::class, $this->live);
    }

    /**
     * Forget everything recorded so far, so an assertion is about the act that
     * follows it and not the fixture that came before.
     *
     * @return void
     */
    protected function forgetLiveTouches(): void
    {
        $this->live->touched = [];
    }

    /**
     * The boards told about, deduplicated.
     *
     * @return int[]
     */
    protected function spacesTold(): array
    {
        return array_values(array_unique(array_map(
            static fn (array $touch): int => (int) $touch[0],
            $this->live->touched
        )));
    }

    /**
     * The tasks named, deduplicated. Only ever a hint — see
     * {@see TaskLiveBroadcaster::touch()} — so assert on it sparingly.
     *
     * @return int[]
     */
    protected function tasksTold(): array
    {
        return array_values(array_unique(array_map(
            static fn (array $touch): int => (int) $touch[1],
            $this->live->touched
        )));
    }
}
