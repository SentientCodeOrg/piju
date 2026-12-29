<?php

namespace App\Events;

use Illuminate\Broadcasting\InteractsWithSockets;
use Illuminate\Broadcasting\PrivateChannel;
use Illuminate\Contracts\Broadcasting\ShouldBroadcastNow;

/**
 * Something in a task space changed, and the people reading it should look
 * again.
 *
 * ⚠️ IT CARRIES NO TASK. Not the title, not the assignee, not the dates —
 * nothing but which space moved, which task it was and who did it. That is the
 * whole security argument for this channel: a space is authorised as a WHOLE
 * (by the authoriser named below, WHICH DOES NOT EXIST HERE YET), but what a
 * reader may see
 * INSIDE one still depends on the screen they are on and on the filters the
 * server applied when it drew it. A payload rich enough to patch a card with
 * would be a second rendering path, with a second set of permission rules to
 * keep in step with the first. Instead the client re-fetches the page it is
 * already on, over its own session — so what arrives is exactly what that
 * reader would have got by pressing reload, and nothing else can be.
 *
 * ⚠️ AND THE TASK ID IS ONLY FOR THE SENDER TO RECOGNISE ITSELF. A reader who
 * has just moved a card has already repainted; re-fetching on the echo of
 * their own write would undo the drag under their hand.
 *
 * ⚠️ ShouldBroadcastNow, NOT ShouldBroadcast. Queued, this would wait on
 * `queue:work --sleep=3` and arrive a second and a half after the change on
 * average — long enough for two people editing the same board to be looking at
 * different boards. Sent inline it is one HTTP POST to Reverb on 127.0.0.1,
 * and {@see \App\Services\TaskLiveBroadcaster} swallows its failures so
 * a WebSocket server that is down cannot fail somebody's save.
 *
 * @package App\Events
 */
class TaskSpaceChanged implements ShouldBroadcastNow
{
    // ⚠️ WITHOUT THIS TRAIT, toOthers() IS A NO-OP. PendingBroadcast::toOthers()
    // only calls dontBroadcastToCurrentUser() when the event HAS that method,
    // and the method — with the `$socket` property the broadcaster reads —
    // comes from here. An event that merely looks like it excludes the sender
    // excludes nobody, silently, and every writer re-fetches its own change.
    use InteractsWithSockets;

    /**
     * @param int $spaceId The space whose readers should look again.
     * @param int|null $taskId The task that moved, where one task did.
     * @param int|null $byAdminId Who did it. Null for the scheduler and the
     *        queue — a change nobody on a screen is responsible for.
     * @param bool $liveDoc A live room stored the task's description: a box
     *        bound to that room skips the refill (collaborative-editing plan §5.6).
     */
    public function __construct(
        public readonly int $spaceId,
        public readonly ?int $taskId = null,
        public readonly ?int $byAdminId = null,
        public readonly bool $liveDoc = false
    ) {
    }

    /**
     * ⚠️ THE AUTHORISER IS routes/channels.php, NOT THE CONTROLLER THESE
     * COMMENTS USED TO NAME. `DashboardController::broadcastingAuth()` was
     * Sentient OS's and never came across; between 2026-09-01 and 2026-09-02
     * this application had the event, the broadcaster and
     * resources/js/app/live.js with no transport and no authoriser at all, so
     * the guarantee described here was one nobody was providing. Restoring it
     * took four things together, and it still needs all four: the
     * `laravel/reverb` package, the channel callback in routes/channels.php
     * (registered by `withBroadcasting()` in bootstrap/app.php), the Reverb
     * program in docker/supervisord.conf, and its Traefik router in
     * docker-compose.prod.yml.
     *
     * `PrivateChannel` prefixes `private-`, so the wire name is
     * `private-task-space.{id}` and any pattern written for it must include
     * that prefix.
     *
     * @return array<int, \Illuminate\Broadcasting\Channel>
     */
    public function broadcastOn(): array
    {
        return [new PrivateChannel('task-space.' . $this->spaceId)];
    }

    /**
     * @return string
     */
    public function broadcastAs(): string
    {
        return 'space.changed';
    }

    /**
     * @return array<string, mixed>
     */
    public function broadcastWith(): array
    {
        return [
            'space_id' => $this->spaceId,
            'task_id' => $this->taskId,
            'by' => $this->byAdminId,
        ] + ($this->liveDoc ? ['live_doc' => true] : []);
    }
}
