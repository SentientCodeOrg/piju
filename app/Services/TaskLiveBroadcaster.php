<?php

namespace App\Services;

use App\Events\TaskSpaceChanged;
use App\Models\Task;
use App\Services\Broadcasting\ReverbClientConfig;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\Log;
use Throwable;

/**
 * Tells everybody reading a space that it moved.
 *
 * ⚠️ ONE MESSAGE PER SPACE PER UNIT OF WORK, not one per row written. Moving a
 * card between columns renumbers every sibling under it, so a single drag is a
 * dozen `saved` events on `tasks`; a bulk complete is one per task. Each of
 * those is an HTTP POST to Reverb, and each is a redraw at the other end. So
 * touches are COLLECTED and sent once — see flush() for what a unit of work is
 * and why there are two ways to end one.
 *
 * ⚠️ AND SENT AFTER THE WORK, never during it. The client answers a message by
 * re-fetching the page it is on; a message sent from inside an open
 * transaction would be answered with a read of the database as it was BEFORE
 * the commit, which is the one thing worse than not sending it at all.
 *
 * ⚠️ NOTHING HERE MAY FAIL A WRITE. A WebSocket server that is down, a missing
 * broadcast driver, a Reverb host that has moved — none of that is a reason a
 * task cannot be saved. Every failure is logged and swallowed.
 *
 * @package App\Services
 */
class TaskLiveBroadcaster
{
    /**
     * Spaces touched since the last flush, and the last task id seen in each.
     *
     * @var array<int, int|null>
     */
    private array $pending = [];

    /**
     * Who is doing the work, held at the first touch of a unit.
     */
    private ?int $actorId = null;

    /** This unit of work is a live room's store (plan §5.5): readers bound to the room skip it. */
    private bool $liveDoc = false;

    /** It also changed something a bound reader must re-ask for: its message is not `live_doc` ({@see ordinary()}). */
    private bool $ordinary = false;

    /**
     * Note that a space changed.
     *
     * ⚠️ THE ACTOR IS READ HERE AND NOT AT FLUSH. flush() runs on
     * `terminating`, after the response has gone — the session guard is still
     * resolvable there today, but this does not have to depend on that being
     * true, and a queued job has no Auth at either moment.
     *
     * @param int|null $spaceId A task with no space is not a task; null is a
     *        caller that could not resolve one, and is dropped rather than
     *        broadcast to space 0.
     * @param int|null $taskId
     * @return void
     */
    public function touch(?int $spaceId, ?int $taskId = null): void
    {
        if ($spaceId === null || $spaceId <= 0) {
            return;
        }

        if ($this->actorId === null) {
            $this->actorId = Auth::id() === null ? null : (int) Auth::id();
        }

        // ⚠️ THE LAST TASK WINS, and it is only ever a hint. Two tasks changed
        // in one unit of work cannot both be named, and the field's whole job
        // is to let the person who made the change recognise their own echo —
        // which they do by the actor, not by the task. See TaskSpaceChanged.
        $this->pending[$spaceId] = $taskId;
    }

    /**
     * Note that everything hanging off a task changed — its thread, its files,
     * its labels, its followers, its logged minutes.
     *
     * ⚠️ THE ONE PLACE THAT KNOWS A TASK IS ON MORE THAN ONE BOARD. This was a
     * private `announce()` copied into two services and owed to three more, and
     * the copy is how the hole it closes got made in the first place: the live
     * channel is fed by `Task` model events alone, so every table that hangs off
     * a task — `comments`, `comment_reactions`, `attachments`, `time_entries`,
     * `followers`, `task_labels` — is silent unless its writer remembers to say
     * so. A writer that has to remember is a writer that forgets, so the part
     * worth getting right lives here and the writers pass a task.
     *
     * ⚠️ EVERY BOARD, NOT THE HOME ONE. A card shared between two teams is read
     * from either, and live.js subscribes to the boards on the page in front of
     * the reader — so a message sent only to `tasks.space_id` never reaches
     * somebody watching the same task through a link. The drawer used to match
     * on the whole list (`liveConcerns` in `resources/js/app/task-drawer.js`,
     * deleted 2026-09-18, round 5); its successor, `TaskSurface.tsx`'s
     * `tasks:space-changed` listener (`liveFacts.current.concerns()`), makes
     * the same match — this is the sending side of that.
     *
     * ⚠️ `app()` RATHER THAN A CONSTRUCTOR ARGUMENT, which is the opposite of
     * the rule for this class itself. TaskAccessService is a per-request
     * singleton with its own cache, so resolving it is free and correct; giving
     * THIS class a constructor argument would break `new TaskLiveBroadcaster()`
     * in the fixtures that build one by hand — and {@see anybodyCanListen()}
     * already reaches for the container the same way, for the same reason.
     *
     * @param Task $task The task something about which changed.
     * @return void
     */
    public function touchTask(Task $task): void
    {
        $spaceIds = app(TaskAccessService::class)
            ->taskSpaceIds((int) $task->id, (int) $task->space_id);

        foreach ($spaceIds as $spaceId) {
            $this->touch($spaceId, (int) $task->id);
        }
    }

    /**
     * Mark this unit of work as a live room's description store, so its message
     * says `live_doc: true` and a box bound to that room does not refill.
     */
    public function liveDoc(): void
    {
        $this->liveDoc = true;
    }

    /**
     * This unit of work changed more than a live room's text (a D13 comment, a flush inside a save that
     * goes on to write a comment or a title): its message stays an ordinary one, whatever liveDoc() said.
     */
    public function ordinary(): void
    {
        $this->ordinary = true;
    }

    /** A unit of work with no session (the collaboration server's store) names who is writing. */
    public function actor(int $actorId): void
    {
        $this->actorId ??= $actorId;
    }

    /**
     * Send what has been collected, and forget it.
     *
     * ⚠️ CALLED FROM TWO PLACES, because there are two kinds of unit of work.
     * A request ends when the framework terminates it, and a queued job ends
     * when the worker says so — and a worker's container is NEVER terminated
     * between jobs, so a broadcaster that only listened for the first would
     * hold a job's touches until the worker died. Both hooks are registered in
     * AppServiceProvider::registerTaskLiveBroadcaster().
     *
     * @return void
     */
    public function flush(): void
    {
        if ($this->pending !== [] && !$this->anybodyCanListen()) {
            $this->pending = [];
            $this->actorId = null;
            $this->liveDoc = false;
            $this->ordinary = false;

            return;
        }

        $pending = $this->pending;
        $actorId = $this->actorId;
        $liveDoc = $this->liveDoc && !$this->ordinary;

        // Cleared BEFORE the sending, not after: a throw inside the loop must
        // not leave the same touches queued for the next unit of work to send
        // a second time.
        $this->pending = [];
        $this->actorId = null;
        $this->liveDoc = false;
        $this->ordinary = false;

        foreach ($pending as $spaceId => $taskId) {
            $this->send(new TaskSpaceChanged($spaceId, $taskId, $actorId, $liveDoc));
        }
    }

    /**
     * Whether any browser could be on the other end of this.
     *
     * ⚠️ THE QUESTION IS ABOUT THE DRIVER FIRST, and this used to skip that
     * step. It asked {@see ReverbClientConfig} unconditionally — a reader of
     * `reverb_host`, `reverb_port` and `reverb_scheme` and nothing else — so an
     * instance broadcasting through Pusher, which sets none of those, had its
     * task messages silently discarded while its notification bell worked. The
     * config question is Reverb's alone; every other driver answers for itself.
     *
     * ⚠️ AND FOR REVERB THE ANSWER IS THE SAME ONE THE PAGE GETS. That class
     * returns null until a host a BROWSER can reach has been configured — the
     * normal state in development and on an instance that has never set one up.
     * With nobody connected there is nobody to tell, and sending anyway means a
     * refused TCP connection on every task write, logged, forever.
     *
     * `null` is the testing driver and discards everything; `log` writes a line
     * and costs no socket, so it is let through — an operator who has chosen it
     * has chosen to watch these go past.
     *
     * Resolved once per unit of work rather than per space: it reads settings,
     * and a bulk action touching four boards would ask four times.
     *
     * @return bool
     */
    protected function anybodyCanListen(): bool
    {
        try {
            $driver = (string) config('broadcasting.default');

            if ($driver === 'null') {
                return false;
            }

            if ($driver !== 'reverb') {
                return true;
            }

            return app(ReverbClientConfig::class)->forBrowser() !== null;
        } catch (Throwable $error) {
            return false;
        }
    }

    /**
     * ⚠️ ITS OWN METHOD SO A TEST CAN REPLACE IT. Everything above is
     * arithmetic over an array and is worth asserting on; this line is
     * Laravel's, and a test that had to stand up a broadcast driver to reach
     * the arithmetic would be a test of Laravel.
     *
     * @param TaskSpaceChanged $event
     * @return void
     */
    protected function send(TaskSpaceChanged $event): void
    {
        try {
            // ⚠️ toOthers(), AND IT IS THE WHOLE ECHO RULE. The tab that made
            // the change has already repainted; a message back to it would
            // re-fetch the page under the reader for nothing. Laravel excludes
            // by SOCKET, read from the `X-Socket-ID` header the client puts on
            // its writes (see live.js) — so a second tab belonging to the SAME
            // person is a different socket and does get told, which is what an
            // admin-id comparison could never do.
            //
            // No header, no exclusion: a queued job and a `tinker` session both
            // broadcast to everybody, which is right — nobody on a screen is
            // responsible for either.
            broadcast($event)->toOthers();
        } catch (Throwable $error) {
            Log::warning('Task live broadcast failed', [
                'space_id' => $event->spaceId,
                'error' => $error->getMessage(),
            ]);
        }
    }
}
