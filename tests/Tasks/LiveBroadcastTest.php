<?php

namespace SentientOS\Tests\Tasks;

use App\Events\TaskSpaceChanged;
use App\Services\TaskLiveBroadcaster;
use Illuminate\Broadcasting\PrivateChannel;
use Tests\TestCase;

/**
 * What a task space tells the people reading it, and what it does not.
 *
 * ⚠️ THE COLLECTING IS THE POINT. Dragging one card renumbers every sibling
 * under it, so a single gesture is a dozen writes to `tasks`; without the
 * collector that is a dozen WebSocket messages and a dozen re-fetches on every
 * other screen showing that board.
 *
 * ⚠️ AND THE PAYLOAD CARRIES NO TASK. The channel is authorised per space, but
 * what a reader may see INSIDE a space still depends on the screen and the
 * filters the server drew it with — so the message says only that something
 * moved, and every listener answers it by re-fetching over its own session.
 * A test that let a title onto the wire would be a test of a leak.
 *
 * Run with:
 *   docker exec -e DB_CONNECTION=sqlite -e DB_DATABASE=:memory: sentient-os-app \
 *     php vendor/bin/phpunit tests/Tasks/LiveBroadcastTest.php
 */
final class LiveBroadcastTest extends TestCase
{
    public function test_the_channel_is_the_one_the_auth_endpoint_authorises(): void
    {
        $channels = (new TaskSpaceChanged(7, 42, 3))->broadcastOn();

        self::assertCount(1, $channels);
        self::assertInstanceOf(PrivateChannel::class, $channels[0]);
        // DashboardController::broadcastingAuth() matches `private-task-space.(\d+)`,
        // and PrivateChannel is what puts the prefix on.
        self::assertSame('private-task-space.7', (string) $channels[0]);
    }

    public function test_nothing_about_the_task_itself_goes_on_the_wire(): void
    {
        $payload = (new TaskSpaceChanged(7, 42, 3))->broadcastWith();

        self::assertSame(['space_id' => 7, 'task_id' => 42, 'by' => 3], $payload);
    }

    public function test_a_dozen_writes_to_one_space_are_one_message(): void
    {
        $live = $this->collector();

        for ($i = 1; $i <= 12; $i++) {
            $live->touch(7, $i);
        }

        $live->flush();

        self::assertCount(1, $live->sent);
        self::assertSame(7, $live->sent[0]->spaceId);
    }

    public function test_a_move_between_two_spaces_tells_both(): void
    {
        $live = $this->collector();

        $live->touch(7, 42);
        $live->touch(9, 42);
        $live->flush();

        self::assertSame([7, 9], array_map(static fn ($event) => $event->spaceId, $live->sent));
    }

    public function test_a_flush_with_nothing_collected_says_nothing(): void
    {
        $live = $this->collector();

        $live->flush();

        self::assertSame([], $live->sent);
    }

    /**
     * ⚠️ THE SECOND UNIT OF WORK MUST NOT REPEAT THE FIRST. A queue worker
     * holds this collector for its whole life, so touches that were sent and
     * not cleared would be re-sent after every job it ever runs.
     */
    public function test_what_has_been_sent_is_forgotten(): void
    {
        $live = $this->collector();

        $live->touch(7, 1);
        $live->flush();
        $live->flush();

        self::assertCount(1, $live->sent);
    }

    public function test_a_caller_that_could_not_resolve_a_space_is_dropped(): void
    {
        $live = $this->collector();

        $live->touch(null, 42);
        $live->touch(0, 42);
        $live->flush();

        self::assertSame([], $live->sent);
    }

    /**
     * ⚠️ NOBODY CONNECTED MEANS NOBODY TO TELL. ReverbClientConfig answers null
     * until a host a browser can reach is configured — the normal state in
     * development — and sending anyway is a refused TCP connection on every
     * task write, logged, forever.
     */
    public function test_nothing_is_sent_when_no_browser_could_be_listening(): void
    {
        $live = $this->collector(false);

        $live->touch(7, 42);
        $live->flush();

        self::assertSame([], $live->sent);
    }

    public function test_a_silenced_flush_still_clears_what_it_dropped(): void
    {
        $live = $this->collector(false);

        $live->touch(7, 42);
        $live->flush();

        $live->listening = true;
        $live->flush();

        self::assertSame([], $live->sent);
    }

    /**
     * The collector with its two outside edges — the broadcast helper and the
     * client config — replaced. Everything else is the real class.
     */
    private function collector(bool $listening = true): TaskLiveBroadcaster
    {
        $fake = new class () extends TaskLiveBroadcaster {
            /** @var array<int, TaskSpaceChanged> */
            public array $sent = [];

            public bool $listening = true;

            protected function send(TaskSpaceChanged $event): void
            {
                $this->sent[] = $event;
            }

            protected function anybodyCanListen(): bool
            {
                return $this->listening;
            }
        };

        $fake->listening = $listening;

        return $fake;
    }
}
