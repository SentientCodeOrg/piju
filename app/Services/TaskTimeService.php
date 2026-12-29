<?php

namespace App\Services;

use App\Support\Tenancy\TenantContext;
use App\Models\Task;
use App\Models\SpaceMember;
use App\Models\TimeBlock;
use App\Models\TimeEntry;
use Illuminate\Database\Eloquent\ModelNotFoundException;
use Illuminate\Database\QueryException;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
// ⚠️ IMPORTED, AND THAT IS NOT A TIDY-UP. Inside a namespace, a bare
// `catch (Throwable $e)` resolves to `App\Services\Throwable` — a class
// that does not exist, so the catch never matches and the exception it was
// written to swallow goes straight up. Every `try` below reads as defensive and
// would have been inert.
use Throwable;

/**
 * Logging, correcting and reading time against tasks.
 *
 * ⚠️ WHO MAY LOG IS A COMMENTER, NOT AN EDITOR. Recording that you spent two
 * hours on something is participating in it, not changing it — and the product
 * already treats completing a task as a commenter-level right for the same
 * reason. Requiring edit would mean somebody assigned work on a board they can
 * only comment in could do the work and not record it.
 *
 * ⚠️ BUT YOU ONLY LOG YOUR OWN, unless you manage the space. Time is a claim
 * about a named person's day, and a claim anybody could file on anybody's
 * behalf is not one a funder should be shown. A space manager may file for
 * somebody else — that is the timesheet case, and `created_by` records who
 * actually typed it.
 *
 * ⚠️ AND CORRECTIONS ARE THE AUTHOR'S OR THE MANAGER'S. Deleting is soft, so a
 * withdrawn claim keeps a record of who withdrew it.
 *
 * ⚠️ A RUNNING CLOCK IS NOT AN ENTRY, and lives in `task_time_runs`. It becomes
 * an entry when it is stopped and disappears when it is thrown away; there is
 * no third state. One per admin, enforced by a unique key rather than by this
 * class alone.
 *
 * ⚠️ AND PAST {@see RUNAWAY_HOURS} THE CLOCK PROPOSES NOTHING. A timer left
 * running overnight is the EXPECTED case, not the edge — forgetting to press
 * stop is the same inattention the feature exists to accommodate — so the one
 * thing this must never do is hand back a plausible number. Nine hours capped
 * to eight is a believable lie that the same inattention accepts with one
 * press, and it lands in the table a funder reads. {@see proposedMinutes()}
 * answers null instead, and the reader types what actually happened.
 *
 * ⚠️ AND SINCE THE TIMER JOINED THE DAY THIS IS ALSO WHAT THE DAY SURFACES
 * ASK. The planner page, `/tasks/plan/head`, the home Today card and the
 * evening's reckoning read one running clock through
 * {@see openRunFacts()} and one day's actuals through
 * {@see loggedMinutesOn()} — both here rather than in a trait, because a second
 * spelling of either would be a second place the `WHERE user_id = ?` rule and
 * the elapsed arithmetic have to be remembered. T1 of
 * dev-docs/proposals/2026-08-28-tasks-timer-in-the-day-design.md.
 *
 * @package App\Services
 */
class TaskTimeService
{
    /**
     * Nobody works more than a full day on one task on one day. Not arithmetic
     * pedantry: the field takes free text, and a mistyped "800" for 8 hours is
     * the error that silently doubles a grant claim.
     */
    public const MAX_MINUTES_PER_ENTRY = 1440;

    /**
     * How long a run may go before the clock stops proposing a figure.
     *
     * ⚠️ SIX, WHICH IS BELOW A WORKING DAY ON PURPOSE. The threshold has to
     * fire before the elapsed number becomes PLAUSIBLE: eight hours reads as a
     * day's work and gets accepted, six-and-a-half reads as odd and gets
     * looked at. A genuinely unbroken six-hour stretch on one task is rare
     * enough that asking costs almost nothing; a timer left running over lunch
     * is common.
     *
     * ⚠️ IT IS NOT A CAP. Nothing is refused at six hours and nothing is
     * truncated — the reader may still claim up to {@see MAX_MINUTES_PER_ENTRY}.
     * All that changes is that the product stops offering a number of its own.
     */
    public const RUNAWAY_HOURS = 6;

    /**
     * @param TaskAccessService $access
     */
    /**
     * @param TaskAccessService $access
     * @param TaskEventRecorder $events Writes the task's timeline.
     *        ⚠️ DEFAULTED, because this class is constructed by hand in test
     *        fixtures as well as resolved from the container; a required second
     *        argument would break the first without the second noticing.
     */
    public function __construct(
        private readonly TaskAccessService $access,
        private readonly TaskEventRecorder $events = new TaskEventRecorder()
    )
    {
    }

    /**
     * The live channel.
     *
     * ⚠️ RESOLVED FROM THE CONTAINER, NOT INJECTED, for the reason `$events` is
     * defaulted above: this class is built by hand in test fixtures, and a
     * required third argument would break them to say something none of them is
     * about. It MUST be the container's and never a `new` one — the broadcaster
     * COLLECTS touches and flushes when the request ends, so a second instance
     * would gather them and be thrown away with them still in it.
     *
     * ⚠️ `time_entries` IS ANOTHER TABLE `Task` MODEL EVENTS CANNOT SEE. The
     * drawer draws the entry list and the total on every open, so without this
     * a colleague logging an hour on the task somebody has open was invisible
     * until a reload — the same hole comments and attachments had.
     *
     * @return TaskLiveBroadcaster
     */
    private function live(): TaskLiveBroadcaster
    {
        return app(TaskLiveBroadcaster::class);
    }

    /**
     * Record minutes against a task.
     *
     * ⚠️ IDEMPOTENT WHERE THE CALLER MINTED A TOKEN — the same failure
     * {@see TaskService::insert()} closes for tasks and
     * {@see TaskTimeBlockService::create()} closes for a planned block, closed
     * here for `task_time_entries`: a hand-typed claim whose response died in
     * transport AFTER the write committed must not become a second entry when
     * the drawer's obvious retry fires. See {@see clientToken()} and
     * {@see entryForToken()} for the two halves of it, and {@see write()} for
     * the race the database itself has to break.
     *
     * @param Task $task
     * @param int $adminId Whose minutes these are.
     * @param int $minutes
     * @param string $entryDate `Y-m-d`, the day the work happened.
     * @param string|null $note
     * @param int $actorId Who is filing it.
     * @param string|null $startedAt When the clock that produced this began.
     *        ⚠️ PROVENANCE, NOT A SECOND CLOCK. Null — the default, and every
     *        call that existed before runs did — means somebody typed the
     *        number. It is what lets a later report tell a measured minute
     *        from a remembered one instead of presenting both as the same.
     * @param int|null $blockId The time block this claim came out of.
     *        ⚠️ PROVENANCE AGAIN, AND IT NEVER REFUSES ANYTHING. See
     *        {@see ownedBlockId()}: an id that is not one of `$adminId`'s own
     *        blocks is stored as null rather than answered with an error,
     *        because losing a reader's minutes over a piece of bookkeeping
     *        they never asked for would be the worse failure by a distance.
     * @param string|null $clientToken The client's idempotency key for one log
     *        attempt, or null for a caller that minted none.
     * @return TimeEntry
     * @throws TaskAccessDenied
     * @throws TaskRuleViolation
     */
    public function log(
        Task $task,
        int $adminId,
        int $minutes,
        string $entryDate,
        ?string $note,
        int $actorId,
        ?string $startedAt = null,
        ?int $blockId = null,
        ?string $clientToken = null
    ): TimeEntry {
        $spaceId = (int) $task->space_id;

        // ⚠️ TWO STEPS, AND THE ORDER IS THE POINT — the shape every other
        // service in this product uses. `invisible()` carries hadAnyRole false
        // and becomes a 404, because saying anything else about a space the
        // caller cannot see confirms it exists; `needsRole()` carries true and
        // becomes a 403 with a sentence, because somebody looking at the task
        // deserves to be told which right is missing rather than that the thing
        // in front of them does not exist.
        if (!$this->access->canViewTask($task, $actorId)) {
            throw TaskAccessDenied::invisible($spaceId, $actorId);
        }

        if (!$this->access->canCommentTask($task, $actorId)) {
            throw TaskAccessDenied::needsRole($spaceId, $actorId, SpaceMember::ROLE_COMMENTER);
        }

        // Filing on somebody else's behalf is a manager's act, and the person
        // it is filed for has to be able to see the task at all.
        if ($adminId !== $actorId) {
            if (!$this->access->canManageTask($task, $actorId)) {
                throw TaskAccessDenied::needsRole($spaceId, $actorId, SpaceMember::ROLE_OWNER);
            }

            if (!$this->access->canViewTask($task, $adminId)) {
                throw new AssigneeHasNoAccess($adminId, $spaceId);
            }
        }

        $token = $this->clientToken($clientToken);

        // ⚠️ AFTER EVERY ACCESS CHECK, so a token nobody minted cannot be used
        // to probe whether an entry exists before the caller has proved they
        // may even see the task — and BEFORE write(), the same "a retry is the
        // same attempt" ordering {@see TaskTimeBlockService::create()} states:
        // whatever assertMinutes()/assertDate() would now say about a figure
        // that already landed is beside the point.
        if ($token !== null) {
            $existing = $this->entryForToken($token, $actorId);

            if ($existing !== null) {
                return $existing;
            }
        }

        return $this->write($task, $adminId, $minutes, $entryDate, $note, $actorId, $startedAt, $blockId, $token);
    }

    /**
     * The entry itself, with no access question asked.
     *
     * ⚠️ PRIVATE, AND THE TWO CALLERS ARE THE TWO ANSWERS TO THAT QUESTION.
     * {@see log()} asks it in full — a hand-typed claim is somebody asserting a
     * fact about a board they must currently be able to see and comment in.
     * {@see stopRun()} does not, and the ⚠️ there says why: a run the reader
     * started themselves IS the authorisation, and the minutes are already
     * theirs by the time the stop arrives.
     *
     * ⚠️ EVERY BOUND ON THE CLAIM ITSELF STILL APPLIES HERE, deliberately.
     * `assertMinutes()`, `assertDate()` and `trimNote()` are about whether the
     * NUMBER is sound, which no authorisation argument can excuse — a stop is
     * still refused for a figure past the ceiling, and the run still survives
     * that refusal.
     *
     * ⚠️ THE TOKEN ARRIVES ALREADY NORMALISED, and this method does no lookup
     * of its own before the write. Both callers ask {@see entryForToken()}
     * themselves, at the point in THEIR OWN control flow where "an entry with
     * this token already exists" has to outrank whatever they would otherwise
     * check next — {@see log()} right before this call, {@see stopRun()}
     * before it even asks whether a clock is running. Duplicating that lookup
     * here would only re-run a query the caller has already run and found
     * empty; what this method still owns is the race the lookup cannot close
     * on its own — see the `catch` below.
     *
     * @param Task $task
     * @param int $adminId Whose minutes these are.
     * @param int $minutes
     * @param string $entryDate `Y-m-d`
     * @param string|null $note
     * @param int $actorId Who is filing it.
     * @param string|null $startedAt Provenance — see {@see log()}.
     * @param int|null $blockId The planned hour, already resolved by the caller
     *        where the caller resolves it; degraded here where it is not.
     * @param string|null $token The caller's already-normalised client token,
     *        or null. See {@see clientToken()}.
     * @return TimeEntry
     * @throws TaskRuleViolation
     */
    private function write(
        Task $task,
        int $adminId,
        int $minutes,
        string $entryDate,
        ?string $note,
        int $actorId,
        ?string $startedAt,
        ?int $blockId,
        ?string $token = null
    ): TimeEntry {
        $entry = new TimeEntry([
            'task_id' => (int) $task->id,
            'user_id' => $adminId,
            'minutes' => $this->assertMinutes($minutes),
            'entry_date' => $this->assertDate($entryDate),
            'note' => $this->trimNote($note),
        ]);

        // ⚠️ SET AFTER CONSTRUCTION, not in the fillable array. An instance
        // that took the code and not the column would otherwise throw on every
        // hand-typed entry too; assigning an attribute the table has not got
        // fails at save() and only for the calls that actually pass one.
        if ($startedAt !== null) {
            $entry->started_at = $startedAt;
        }

        // ⚠️ SET AFTER CONSTRUCTION FOR THE SAME REASON `started_at` IS, and
        // ONLY WHEN THERE IS ONE. An instance that took the code and not the
        // column would otherwise throw on every hand-typed entry too; assigned
        // this way it fails at save() and only for the calls that actually
        // carry a block.
        $ownBlockId = $this->ownedBlockId($adminId, $blockId);

        if ($ownBlockId !== null) {
            $entry->block_id = $ownBlockId;
        }

        // ⚠️ ONLY WHERE THERE IS ONE, for the same reason `started_at` and
        // `block_id` are: an instance that took the code and not the column
        // would throw on every entry, not only the ones carrying a token, if
        // this were assigned unconditionally.
        if ($token !== null) {
            $entry->client_token = $token;
        }

        $entry->created_by = $actorId;
        $entry->updated_by = $actorId;
        $entry->created_at = now();
        $entry->updated_at = now();

        try {
            $entry->save();
        } catch (QueryException $e) {
            // ⚠️ THE INDEX IS THE GUARD, the callers' own lookups are only the
            // polite path. Two retries arriving at the SAME MOMENT both find
            // nothing there and both come here; `uniq_task_time_entries_client_token`
            // breaks the tie, and the loser reads the winner back rather than
            // failing a write that, as far as anybody outside can tell, worked.
            $winner = $token === null ? null : $this->entryForToken($token, $actorId);

            if ($winner === null) {
                throw $e;
            }

            return $winner;
        }

        // ⚠️ HERE AND NOT IN log(), WHICH IS THE POINT OF THIS METHOD BEING THE
        // ONE PLACE MINUTES LAND. A hand-typed claim and the stop of a running
        // timer are the same fact about the task, and recording only the first
        // would leave a timeline that disagreed with the total beside it.
        //
        // ⚠️ THE ACTOR IS WHO FILED IT, not whose minutes they are. Those
        // differ when a manager files on somebody's behalf, and the timeline
        // answers "who did this to the task" everywhere else too.
        // ⚠️ THE FIRST TEN CHARACTERS, because the column is cast to a date and
        // a Carbon stringifies with a time on the end — the payload has to be
        // `Y-m-d` or the sentence reads two ways depending on the cast.
        $this->events->timeLogged(
            $task,
            $actorId,
            (int) $entry->minutes,
            substr((string) $entry->entry_date, 0, 10)
        );

        // ⚠️ HERE FOR THE REASON THE TIMELINE ENTRY IS: this method is the one
        // place minutes land, so a hand-typed claim and the stop of a running
        // timer announce themselves identically. Below the catch above on
        // purpose — an idempotent retry returns the winner without reaching
        // this, because it wrote nothing.
        $this->live()->touchTask($task);

        return $entry;
    }

    /**
     * The client's idempotency key for one create attempt, if it sent one.
     *
     * ⚠️ AN EMPTY STRING IS NOT A TOKEN. It is a perfectly good unique value,
     * so the SECOND tokenless-but-present create would collide with the first
     * and be answered with somebody else's entry. Normalised to null, which
     * the nullable unique index lets any number of rows share.
     *
     * @param string|null $token
     * @return string|null
     */
    private function clientToken(?string $token): ?string
    {
        if ($token === null) {
            return null;
        }

        $token = trim($token);

        // Cut to the column, not refused: a client that mints something longer
        // is still identifying one attempt, and a 500 would be a worse answer
        // than a shorter key.
        return $token === '' ? null : mb_substr($token, 0, 64);
    }

    /**
     * The entry a given create attempt already produced, if it produced one.
     *
     * ⚠️ SCOPED TO THE ACTOR, not to the task — {@see TaskTimeBlockService
     * ::blockForToken()}'s choice for the sibling table, applied here for the
     * same structural reason and one more. `log()` knows its task before it
     * ever checks a token, but {@see stopRun()} does NOT: the run holds the
     * task, and on a retry the run may already be gone —
     * {@see discardRun()} closed it in the very call this is a retry OF. A
     * task-scoped lookup would have nothing to scope by on exactly the
     * request this exists to answer. What identifies "one client retrying one
     * write" is that it carries the same signed-in admin; anything else
     * bearing that token is not the attempt being retried and must not be
     * handed back. Unscoped, a caller who came by somebody else's token would
     * be answered with somebody else's entry.
     *
     * ⚠️ withTrashed(), because the unique index does not care that an entry
     * was withdrawn. Skipping the bin here would miss the winner and turn a
     * collision into a 500 instead of an answer — {@see withdraw()} is a soft
     * delete, so the row a retry is looking for may be sitting in it.
     *
     * @param string $token
     * @param int $actorId
     * @return TimeEntry|null
     */
    private function entryForToken(string $token, int $actorId): ?TimeEntry
    {
        // access-checked: keyed by a token the caller minted, and narrowed to
        // rows this same admin filed — there is no task id to scope by that
        // both callers can supply. See the docblock.
        return TimeEntry::withTrashed()
            ->where('client_token', $token)
            ->where('created_by', $actorId)
            ->first();
    }

    /**
     * A block id worth storing, or null.
     *
     * ⚠️ IT DEGRADES, IT NEVER REFUSES, and that is a deliberate asymmetry with
     * every other check in this class. `minutes`, `entry_date` and the access
     * rules all throw, because each of them decides whether the CLAIM is
     * sound. A block id decides nothing about the claim: it is a note saying
     * which planned hour these minutes came out of. A stale chip in a second
     * tab, a block removed between the tick and the save, a client that has
     * drifted — every one of those would otherwise turn "record forty minutes"
     * into an error, and the reader would lose the minutes over bookkeeping
     * nobody asked them for. So a bad id is simply not a block.
     *
     * ⚠️ CHECKED AGAINST `$adminId`, THE PERSON WHOSE MINUTES THESE ARE, and
     * not against the actor. A manager may file for somebody else; the entry is
     * then a claim about THAT person's day, and joining it to the manager's own
     * plan would let one reader's stats read another's blocks. On the one path
     * that sends a block today — the block menu's own log offer — the two are
     * the same person anyway.
     *
     * ⚠️ AND IT ASKS {@see TaskTimeBlockService}, WHICH IS THE TABLE'S ONE
     * READER. A `DB::table('time_blocks')` here would be a second place
     * the `WHERE user_id = ?` rule has to be remembered — the rule that has no
     * second chance, because it is the whole access model for that table.
     *
     * ⚠️ YOUNG-TABLE GUARDED. `task_time_blocks` and this very column arrive in
     * one wave; inside a deploy's code-before-migrate window a read of either
     * throws, and a time entry must not fail because a note about it could not
     * be looked up.
     *
     * @param int $adminId Whose minutes these are.
     * @param int|null $blockId
     * @return int|null
     */
    private function ownedBlockId(int $adminId, ?int $blockId): ?int
    {
        if ($blockId === null || $blockId <= 0) {
            return null;
        }

        try {
            $block = app(TaskTimeBlockService::class)->ownBlock($adminId, $blockId);
        } catch (Throwable $e) {
            return null;
        }

        return $block === null ? null : (int) $block->id;
    }

    /**
     * Correct an entry.
     *
     * @param TimeEntry $entry
     * @param int $minutes
     * @param string $entryDate
     * @param string|null $note
     * @param int $actorId
     * @return TimeEntry
     * @throws TaskAccessDenied
     * @throws TaskRuleViolation
     */
    public function amend(TimeEntry $entry, int $minutes, string $entryDate, ?string $note, int $actorId): TimeEntry
    {
        $this->assertMayChange($entry, $actorId);

        $entry->minutes = $this->assertMinutes($minutes);
        $entry->entry_date = $this->assertDate($entryDate);
        $entry->note = $this->trimNote($note);
        $entry->updated_by = $actorId;
        $entry->updated_at = now();
        $entry->save();

        $this->live()->touchTask($this->taskOf($entry));

        return $entry;
    }

    /**
     * Withdraw an entry, keeping the record of who withdrew it.
     *
     * @param TimeEntry $entry
     * @param int $actorId
     * @return void
     * @throws TaskAccessDenied
     */
    public function withdraw(TimeEntry $entry, int $actorId): void
    {
        $this->assertMayChange($entry, $actorId);

        $entry->deleted_by = $actorId;
        $entry->updated_by = $actorId;
        $entry->save();
        $entry->delete();

        $this->live()->touchTask($this->taskOf($entry));
    }

    /**
     * Every live entry on one task, newest day first.
     *
     * ⚠️ ACCESS IS THE CALLER'S TO HAVE ASSERTED. The only route in resolves
     * the task through `Task::visibleTo()` first, which is the product's rule
     * everywhere: entries are not separately readable, they hang off a task.
     *
     * @param int $taskId
     * @return \Illuminate\Support\Collection<int, TimeEntry>
     */
    public function forTask(int $taskId)
    {
        return TimeEntry::where('task_id', $taskId)
            ->with('admin')
            ->orderByDesc('entry_date')
            ->orderByDesc('id')
            ->get();
    }

    /**
     * Total live minutes on one task.
     *
     * @param int $taskId
     * @return int
     */
    public function totalForTask(int $taskId): int
    {
        return (int) TimeEntry::where('task_id', $taskId)->sum('minutes');
    }

    // ----------------------------------------------------- the running clock

    /**
     * Start the clock on a task.
     *
     * ⚠️ THE SAME RIGHT AS LOGGING, which is a COMMENTER's. Recording that you
     * spent two hours on something is participating in it, not changing it —
     * and somebody assigned work on a board they can only comment in must be
     * able to time the work they were asked to do.
     *
     * ⚠️ AND ALWAYS FOR YOURSELF. There is no "start a timer for a colleague":
     * a clock is a claim about the next few hours of one named person's day,
     * and nobody else can know when they actually began. Filing FOR somebody is
     * still possible after the fact, through {@see log()}, where a manager is
     * typing a number they were told.
     *
     * @param Task $task
     * @param int $adminId Whose clock this is; also the actor.
     * @return object The stored run.
     * @throws TaskAccessDenied
     * @throws TaskRuleViolation
     */
    public function startRun(Task $task, int $adminId): object
    {
        $spaceId = (int) $task->space_id;

        // Two steps, and the order is the point — the shape every service in
        // this product uses. See log() for why.
        if (!$this->access->canViewTask($task, $adminId)) {
            throw TaskAccessDenied::invisible($spaceId, $adminId);
        }

        if (!$this->access->canCommentTask($task, $adminId)) {
            throw TaskAccessDenied::needsRole($spaceId, $adminId, SpaceMember::ROLE_COMMENTER);
        }

        if ($this->openRun($adminId) !== null) {
            throw TaskRuleViolation::timerAlreadyRunning();
        }

        $startedAt = now();

        try {
            DB::table('time_runs')->insert([
                'user_id' => $adminId,
                'task_id' => (int) $task->id,
                'started_at' => $startedAt,
                'created_at' => $startedAt,
            ]);
        } catch (Throwable $e) {
            // ⚠️ THE UNIQUE KEY IS THE RULE AND THIS IS WHERE IT LANDS. Two
            // presses a moment apart both pass the check above and one of them
            // arrives here; it is the same refusal, said the same way, rather
            // than a 500 that reads as the product being broken.
            throw TaskRuleViolation::timerAlreadyRunning();
        }

        return $this->openRun($adminId) ?? (object) [
            'user_id' => $adminId,
            'task_id' => (int) $task->id,
            'started_at' => (string) $startedAt,
        ];
    }

    /**
     * The clock this admin has running, if any.
     *
     * ⚠️ A MISSING TABLE ANSWERS "NOTHING IS RUNNING" rather than throwing.
     * This is read on the drawer's path for every task anybody opens, and an
     * instance mid-migration must not lose the drawer to protect a timer.
     *
     * @param int $adminId
     * @return object|null
     */
    public function openRun(int $adminId): ?object
    {
        try {
            $row = DB::table('time_runs')->where('user_id', $adminId)->first();
        } catch (Throwable $e) {
            return null;
        }

        return is_object($row) ? $row : null;
    }

    /**
     * Pause the clock, without stopping it.
     *
     * ⚠️ NO `time_entries` ROW, AND THAT IS THE WHOLE POINT. Splitting one
     * session into a stop-then-restart would bank a sliver of minutes for
     * every pause on a task somebody stepped away from and back to — polluting
     * the ledger with fragments nobody would type by hand. A pause instead
     * folds the span already run into `accrued_seconds` and stops the clock's
     * face from advancing; the ONE entry {@see stopRun()} eventually writes is
     * still a single number for the whole session, paused spans excluded.
     *
     * ⚠️ THE SAME TWO CHECKS {@see startRun()} MAKES, in the same order — view,
     * then comment — because pausing is the same kind of write starting is: a
     * claim about this admin's own clock, made while the same access that
     * would let them log the hours directly still holds. `stopRun()` and
     * {@see discardRun()} read differently on purpose (a clock outlives access
     * to CLOSE it out), but a pause is not closing anything — it is the reader
     * saying "still working on this, but not right now", which is exactly what
     * losing the comment right would make untrue.
     *
     * @param int $adminId
     * @return object The stored run, paused.
     * @throws TaskAccessDenied
     * @throws TaskRuleViolation When there is no open run, or it is paused
     *         already.
     */
    public function pauseRun(int $adminId): object
    {
        $run = $this->openRun($adminId);

        if ($run === null) {
            throw TaskRuleViolation::noTimerRunning();
        }

        // access-checked: the run is this admin's OWN, by `WHERE user_id = ?`
        // in openRun() above — there is no id in the call for a caller to point
        // somewhere else.
        $task = Task::query()->findOrFail((int) $run->task_id);
        $spaceId = (int) $task->space_id;

        if (!$this->access->canViewTask($task, $adminId)) {
            throw TaskAccessDenied::invisible($spaceId, $adminId);
        }

        if (!$this->access->canCommentTask($task, $adminId)) {
            throw TaskAccessDenied::needsRole($spaceId, $adminId, SpaceMember::ROLE_COMMENTER);
        }

        // ⚠️ NULL, NOT MISSING. A row this migration has already touched once
        // carries the column with a real value either way, so `!== null` is
        // the whole test — no coalescing, no assuming a young schema here, the
        // same posture {@see runPayload()} takes on the same column.
        if ($run->paused_at !== null) {
            throw TaskRuleViolation::timerAlreadyPaused();
        }

        $now = now();
        $started = Carbon::parse((string) $run->started_at);
        $accrued = (int) $run->accrued_seconds + max(0, $now->getTimestamp() - $started->getTimestamp());

        DB::table('time_runs')->where('user_id', $adminId)->update([
            'accrued_seconds' => $accrued,
            'paused_at' => $now,
        ]);

        return $this->openRun($adminId) ?? (object) [
            'user_id' => $adminId,
            'task_id' => (int) $run->task_id,
            'started_at' => (string) $run->started_at,
            'paused_at' => (string) $now,
            'accrued_seconds' => $accrued,
        ];
    }

    /**
     * Resume a paused clock.
     *
     * ⚠️ `started_at` MOVES TO NOW, AND `accrued_seconds` DOES NOT. The elapsed
     * formula {@see runPayload()} reads is `accrued_seconds + (now - started_at
     * while running)`, so re-basing `started_at` to the moment of resume is
     * what makes the paused span vanish from the reading without touching the
     * banked total the pause already folded in — the same clock, picked back
     * up where it was left rather than a new one started on top of it.
     *
     * @param int $adminId
     * @return object The stored run, running again.
     * @throws TaskAccessDenied
     * @throws TaskRuleViolation When there is no open run, or it is not
     *         paused.
     */
    public function resumeRun(int $adminId): object
    {
        $run = $this->openRun($adminId);

        if ($run === null) {
            throw TaskRuleViolation::noTimerRunning();
        }

        $task = Task::query()->findOrFail((int) $run->task_id);
        $spaceId = (int) $task->space_id;

        if (!$this->access->canViewTask($task, $adminId)) {
            throw TaskAccessDenied::invisible($spaceId, $adminId);
        }

        if (!$this->access->canCommentTask($task, $adminId)) {
            throw TaskAccessDenied::needsRole($spaceId, $adminId, SpaceMember::ROLE_COMMENTER);
        }

        if ($run->paused_at === null) {
            throw TaskRuleViolation::timerNotPaused();
        }

        $now = now();

        DB::table('time_runs')->where('user_id', $adminId)->update([
            'started_at' => $now,
            'paused_at' => null,
        ]);

        return $this->openRun($adminId) ?? (object) [
            'user_id' => $adminId,
            'task_id' => (int) $run->task_id,
            'started_at' => (string) $now,
            'paused_at' => null,
            'accrued_seconds' => (int) $run->accrued_seconds,
        ];
    }

    /**
     * Stop the clock and write what the reader says it was worth.
     *
     * ⚠️ THE MINUTES COME FROM THE CALLER, ALWAYS — even when the clock had a
     * figure to propose. The timer proposes, it does not assert: a run that was
     * really two hours of work and forty minutes of a phone call is a number
     * only the person who lived it can give. Every bound {@see log()} enforces
     * applies unchanged.
     *
     * ⚠️ AND THE CLOCK IS CLEARED ONLY AFTER THE WRITE LANDS. A throw from
     * log() — a figure past the ceiling, a board the reader has since been
     * removed from — leaves the run exactly where it was, so a mistyped number
     * costs one correction rather than the whole afternoon.
     *
     * @param int $adminId
     * @param int $minutes What the reader says it was.
     * @param string $entryDate `Y-m-d`
     * @param string|null $note
     * @param int|null $blockId The planned hour the press came out of.
     *        ⚠️ ABSENT IS THE OLD BEHAVIOUR EXACTLY. Every caller that
     *        existed before the timer joined the day sends nothing, and
     *        nothing is what the entry then carries.
     *        {@see runBlockId()} for why this one REFUSES a bad id where
     *        {@see log()} degrades.
     * @param string|null $startedAt The start the CALLER believes it is
     *        stopping, as the payload handed it.
     *        ⚠️ ABSENT IS ACCEPTED, WHICH IS THE OLD BEHAVIOUR AND NOT AN
     *        OVERSIGHT. Focus and every hand-rolled caller send nothing and
     *        must go on working; this closes the stale-tab hole for the
     *        callers that CAN prove which clock they were looking at.
     *        {@see isSameRun()}.
     * @param string|null $clientToken The client's idempotency key for one
     *        stop attempt, or null for a caller that minted none.
     *        ⚠️ CHECKED BEFORE `openRun()`, NOT AFTER — see the ⚠️ three lines
     *        down. A stop that committed and then died in transport has
     *        already run {@see discardRun()}, so the retry's own `openRun()`
     *        would answer null and the "no timer running" refusal below would
     *        outrank the token before it ever got a look — exactly the bug
     *        {@see TaskTimeBlockService::replayOf()}'s docblock names on a
     *        sibling table ("the network retry of a SUCCESSFUL press was told
     *        422 about the very booking it had just made").
     * @return TimeEntry
     * @throws TaskAccessDenied
     * @throws TaskRuleViolation
     * @throws ModelNotFoundException When `$blockId` names a block that is not
     *         this admin's own, or is not about the work the clock was on.
     */
    public function stopRun(
        int $adminId,
        int $minutes,
        string $entryDate,
        ?string $note,
        ?int $blockId = null,
        ?string $startedAt = null,
        ?string $clientToken = null
    ): TimeEntry {
        $token = $this->clientToken($clientToken);

        // ⚠️ BEFORE THE RUN IS EVEN LOOKED UP. See the ⚠️ on `$clientToken`
        // above: this is the one check in the whole method that has to run
        // ahead of `openRun()`, because a successful stop discards the very
        // run a retry would otherwise need to find. Nothing about the run —
        // whether it exists, which task it is on, whether `$startedAt` still
        // names it — is asked before this, because none of it can refuse a
        // request that, from the caller's side, already worked.
        if ($token !== null) {
            $existing = $this->entryForToken($token, $adminId);

            if ($existing !== null) {
                return $existing;
            }
        }

        $run = $this->openRun($adminId);

        if ($run === null) {
            throw TaskRuleViolation::noTimerRunning();
        }

        // ⚠️ THE CLOCK THE CALLER WAS LOOKING AT, OR NOTHING IS WRITTEN. A tab
        // left open on Tuesday's run holds a `started_at` and a figure computed
        // from it; pressed on Thursday it would bank Tuesday's elapsed against
        // whatever run is open NOW — the wrong task, the wrong length, and no
        // trace that anything was substituted. The client already holds the one
        // fact that identifies a run (there is at most one per admin, so the
        // start IS its identity), so all this asks is that it say which.
        //
        // ⚠️ REFUSED BEFORE ANYTHING IS READ OR WRITTEN, so the run is left
        // exactly where it was — the posture every refusal on this path takes.
        if ($startedAt !== null && !$this->isSameRun($run, $startedAt)) {
            throw TaskRuleViolation::timerMoved();
        }

        // access-checked: the id is the RUN'S OWN, and the run is this admin's
        // by `WHERE user_id = ?` two lines up — there is no task id in the
        // payload for a caller to point somewhere else. `visibleTo()` is
        // deliberately NOT applied: see the ⚠️ on the write below, where the
        // whole argument for that lives. It would re-introduce the bug that
        // argument is about, turning the reader's own afternoon into a 404 the
        // moment they lost the board.
        //
        // ⚠️ NOT `withTrashed()`. A run on a task somebody has since binned has
        // nowhere honest to land — the work was withdrawn — so stopping it
        // answers 404 and the reader throws the clock away instead. That is the
        // one case where "I do not know how long that was" is not even the
        // question.
        //
        // ⚠️ `query()->` RATHER THAN THE STATIC, because the static is Eloquent
        // magic that phpstan cannot resolve at this level and the gate reports
        // it as an undefined method.
        $task = Task::query()->findOrFail((int) $run->task_id);

        // ⚠️ THE ENTRY IS THE TASK'S WORKSPACE'S. A run is the person's
        // (time_runs is orgless) and a stop arrives from wherever they are;
        // the entry it writes belongs with the task, so the workspace moves
        // here — the one write in this service that no controller seam reaches.
        TenantContext::actIn((int) $task->tenant_id);

        // THE RUN IS THE AUTHORISATION, and this is the one write in the product
        // that says so.
        //
        // ⚠️ A CLOCK OUTLIVES ACCESS — {@see openRunFacts()} promises exactly
        // that in as many words, and going through log() made it false. Somebody
        // starts a timer on a board they are a commenter on, is taken off the
        // board at four o'clock, and at five presses stop: log()'s first
        // assertion turns their own afternoon into a 404, the run stays open
        // for ever, and the only way out is to throw the minutes away. The
        // entry is a claim about THIS person's day, on work they were
        // authorised to be doing when the clock started, and nothing about
        // losing a board grant makes those minutes not have happened.
        //
        // ⚠️ THE THREE FACTS THAT MAKE IT SAFE ARE ALL CHECKED ABOVE, and there
        // is no fourth: the run exists, it is `WHERE user_id = ?` so it is this
        // very reader's ({@see openRun()}), and the task is the RUN'S OWN rather
        // than one named by the caller — there is no task id in the payload at
        // all. So this cannot be pointed at another person's clock or at a task
        // the reader never started one on.
        //
        // ⚠️ AND A SOFT-DELETED TASK IS STILL A 404, three lines up. That is a
        // different question — not "may you" but "is there anywhere for this to
        // land" — and the answer there really is no.
        $entry = $this->write(
            $task,
            $adminId,
            $minutes,
            $entryDate,
            $note,
            $adminId,
            (string) $run->started_at,
            // ⚠️ RESOLVED BEFORE THE WRITE RUNS, which is what makes the
            // refusal free. A throw from here happens with nothing written and
            // the run still open, so a stale chip costs one retry rather than
            // an afternoon.
            $this->runBlockId($adminId, $blockId, (int) $task->id),
            $token
        );

        $this->discardRun($adminId);

        return $entry;
    }

    /**
     * Whether a caller's `started_at` names the run that is actually open.
     *
     * ⚠️ THE INSTANT, NOT THE SPELLING. The row holds a database datetime
     * (`2026-08-28 09:00:00`) and the payload published an ISO 8601 string with
     * an offset on it ({@see runPayload()}), so a string comparison would refuse
     * every honest stop in the application. Two Carbons and one timestamp is the
     * comparison that means what the check is for: is this the same moment.
     *
     * ⚠️ AND A SECOND IS THE RESOLUTION ON PURPOSE. `started_at` is stored to
     * the second and a run lasts minutes; nothing this check exists to catch —
     * a tab from another day, another task, another clock — is a second away
     * from the run it is being confused with.
     *
     * ⚠️ AN UNPARSEABLE STRING IS A REFUSAL AND NOT A 500. A caller that cannot
     * be understood has not proved which clock it meant, which is the whole
     * question being asked.
     *
     * @param object $run The row `openRun()` answered.
     * @param string $startedAt What the caller says it is stopping.
     * @return bool
     */
    private function isSameRun(object $run, string $startedAt): bool
    {
        try {
            return Carbon::parse((string) $run->started_at)->getTimestamp()
                === Carbon::parse($startedAt)->getTimestamp();
        } catch (Throwable $e) {
            return false;
        }
    }

    /**
     * The planned hour a stop may be filed against, or null.
     *
     * ⚠️ IT REFUSES, WHERE {@see ownedBlockId()} DEGRADES, AND THE DIFFERENCE IS
     * WHAT HAS ALREADY BEEN TYPED. `log()` is handed minutes somebody wrote out;
     * dropping a bad block id there keeps those minutes, and losing them over a
     * note about which morning they came from would be the worse failure by a
     * distance. Here nothing has been written yet — the entry is created by the
     * very call this feeds — and the run is still open, so refusing costs the
     * reader one press and never a number.
     *
     * ⚠️ AND THE TASK IS CHECKED, NOT ONLY THE OWNER, which is the half
     * `ownedBlockId()` cannot do. A block of this admin's own that plans OTHER
     * work would otherwise attach an afternoon on task A to an hour set aside
     * for task B — a per-block actual that is quietly about the wrong thing,
     * which is worse than no linkage at all.
     *
     * ⚠️ ONE REFUSAL FOR THREE CASES — somebody else's block, a block that was
     * never there, and a block about different work are all
     * {@see ModelNotFoundException}, so a 404 and never a 403: the family's own
     * rule for this table, stated at length on
     * {@see TaskTimeBlockService::ownBlockOrFail()}. Telling the three apart
     * would be telling a caller which ids exist.
     *
     * ⚠️ A NOUGHT IS NOT AN ID. `block_id: 0` is how a client says "no block" —
     * the reading `ownedBlockId()` already gives it — so it is absence rather
     * than a refusal.
     *
     * ⚠️ YOUNG-TABLE GUARDED, AND THAT ONE CASE DEGRADES. Inside a deploy's
     * code-before-migrate window `task_time_blocks` cannot be asked at all, so
     * there is no block to link and no question to refuse — the same silence
     * {@see \App\Http\Controllers\TaskController::blockToOffer()} keeps
     * over the same table.
     *
     * @param int $adminId Whose clock this was.
     * @param int|null $blockId
     * @param int $taskId The task the run was on.
     * @return int|null
     * @throws ModelNotFoundException
     */
    private function runBlockId(int $adminId, ?int $blockId, int $taskId): ?int
    {
        if ($blockId === null || $blockId <= 0) {
            return null;
        }

        try {
            // access-checked: `ownBlock()` is `WHERE user_id = ?`, and it is
            // asked rather than a `DB::table()` here for the reason
            // ownedBlockId() states — that service is the table's one reader.
            $block = app(TaskTimeBlockService::class)->ownBlock($adminId, $blockId);
        } catch (Throwable $e) {
            return null;
        }

        if ($block === null || (int) $block->task_id !== $taskId) {
            throw (new ModelNotFoundException())->setModel(TimeBlock::class, [$blockId]);
        }

        return (int) $block->id;
    }

    /**
     * Throw the clock away, writing nothing.
     *
     * ⚠️ THIS IS THE ESCAPE HATCH AND IT HAS TO EXIST. A run nobody can
     * remember is a run with no honest number, and "I do not know how long that
     * was" is a real answer — without it, one forgotten timer would block the
     * reader's only slot for ever and the only way out would be to invent a
     * figure, which is the whole thing this design refuses.
     *
     * ⚠️ NOT SOFT-DELETED, unlike an entry. An entry is a CLAIM and a withdrawn
     * claim has to record who withdrew it; a run is a clock that was never a
     * claim about anything.
     *
     * @param int $adminId
     * @return bool Whether there was one to throw away.
     */
    public function discardRun(int $adminId): bool
    {
        try {
            return DB::table('time_runs')->where('user_id', $adminId)->delete() > 0;
        } catch (Throwable $e) {
            return false;
        }
    }

    /**
     * Everything a screen needs to draw one running clock.
     *
     * ⚠️ ONE SHAPE, EVERY SURFACE. The drawer, the focus room, the start
     * endpoint's answer and — since the timer joined the day — the planner
     * head, the Today card and the evening's reckoning all read this. A second
     * shape somewhere would be a second place the elapsed rule is written.
     *
     * ⚠️ `elapsed_seconds` IS WORKED TIME, NOT WALL-CLOCK TIME, since the pause
     * migration — `accrued_seconds` plus whatever the clock has added since it
     * last started or resumed, and nothing while it is paused. This is also
     * why a paused run cannot trip {@see RUNAWAY_HOURS}: the figure fed to
     * {@see isUnattended()} and {@see proposedMinutes()} stops advancing the
     * instant the clock is paused and does not move again until it resumes, so
     * a session paused overnight reads exactly as it did at the moment of the
     * pause rather than as eight more hours of implausible work. A run whose
     * WORKED time alone crosses the threshold — several long stretches with
     * pauses between them — still trips it, which is correct: the threshold is
     * about an implausible amount of work, never about how long the clock has
     * existed.
     *
     * @param object $run
     * @param Carbon|null $now
     * @return array{task_id: int, started_at: string, elapsed_seconds: int,
     *         elapsed_minutes: int, unattended: bool, proposed_minutes: ?int,
     *         paused: bool}
     */
    public function runPayload(object $run, ?Carbon $now = null): array
    {
        $now = $now ?? Carbon::now();
        $started = Carbon::parse((string) $run->started_at);
        $paused = isset($run->paused_at) && $run->paused_at !== null;
        $accrued = (int) ($run->accrued_seconds ?? 0);

        // ⚠️ FLOORED AT NOUGHT. A clock started by a machine whose time is a
        // few seconds ahead of the database's would otherwise read as negative,
        // and a negative elapsed is a proposal nobody can explain.
        //
        // ⚠️ AND ADDING NOTHING WHILE PAUSED IS THE WHOLE FEATURE. `started_at`
        // moves to the resume instant every time {@see resumeRun()} runs, so
        // "since it last started" already excludes every earlier paused span —
        // this only has to also stop counting the CURRENT one.
        $elapsed = $paused
            ? $accrued
            : $accrued + max(0, $now->getTimestamp() - $started->getTimestamp());

        return [
            'task_id' => (int) $run->task_id,
            'started_at' => $started->toIso8601String(),
            'elapsed_seconds' => $elapsed,
            // ⚠️ HOW LONG IT HAS BEEN GOING, WHICH IS NOT WHAT IT IS WORTH —
            // and the two must never be read for each other. `proposed_minutes`
            // is a FIGURE OFFERED FOR THE LEDGER and answers null past
            // {@see RUNAWAY_HOURS} precisely so an overnight clock cannot hand
            // back a plausible lie; this is the number on the face of the
            // clock, which stays true for as long as it runs because it claims
            // nothing. FLOORED, not rounded, for the same reason every clock is:
            // 1h20 reads 1h20 until it is 1h21, where `proposedMinutes()`
            // rounds because it is proposing an entry.
            'elapsed_minutes' => intdiv($elapsed, 60),
            'unattended' => self::isUnattended($elapsed),
            'proposed_minutes' => self::proposedMinutes($elapsed),
            // ⚠️ THE NEW KEY. See {@see \App\Services\HomeScreen::openRun()} —
            // named as the wire contract's authority in
            // `resources/js/ui/app/run/RunPresence.tsx`'s own docblock — for
            // where this has to be threaded through in camelCase, and update
            // that docblock's key count in the same change.
            'paused' => $paused,
        ];
    }

    /**
     * The one running clock a day surface draws, with the words for it.
     *
     * The planner page, `/tasks/plan/head`, the home Today card and the
     * evening's reckoning all ask this; T1 of
     * dev-docs/proposals/2026-08-28-tasks-timer-in-the-day-design.md, "the
     * running presence".
     *
     * ⚠️ IT IS {@see runPayload()} PLUS WORDS, never a second shape. The three
     * facts a screen adds to a clock — what it is on, where that opens, how long
     * it reads — are the only things here; everything about the run itself comes
     * out of the one method every other surface already reads.
     *
     * ⚠️ THE TITLE IS VISIBILITY-CHECKED, AND THAT IS NOT DEFENSIVE HABIT. A
     * clock outlives access: somebody starts one, is taken off the board, and
     * the run is still theirs to stop — which {@see stopRun()} makes true rather
     * than merely promising, by banking the reader's own open run without asking
     * the board's permission a second time. Drawing the title then would publish
     * the words of a task they may no longer read, so this degrades exactly the
     * way {@see \App\Services\TimeBlockReader::titleFor()} does — the
     * product's one redaction line, and no link beside it.
     *
     * ⚠️ AND `task_id` SURVIVES THE REDACTION, unlike a block chip's. A chip is
     * drawn from somebody else's plan and its id is a door — the drawer opens on
     * it — so `TimeBlockReader` withholds it. This is the reader's OWN clock,
     * which they started themselves on a task they knew; the id tells them
     * nothing new, and the surfaces need it to know which of today's blocks is
     * the running one. Neither stop nor discard takes an id at all.
     *
     * ⚠️ ONE EXTRA QUERY, AND ONLY WHEN A CLOCK IS RUNNING. No run means
     * {@see openRun()}'s single read and nothing else — the planner head is
     * re-fetched on every drop, and a title lookup on a page with no timer would
     * be a query bought for nothing on nearly every one of them.
     *
     * ⚠️ AND `can_stop` AND `can_discard` ARE WHETHER EACH VERB BESIDE IT MAY BE
     * DRAWN. "A control that always fails teaches people the product is broken"
     * is the posture `can_complete` and `blockLogTime` already take, and these
     * two take it separately because they are not the same question:
     * `stopRun()` writes a time entry AGAINST THE TASK and needs edit on it,
     * while `discardRun()` deletes the caller's own row and needs nothing.
     *
     * ⚠️ EVERY SURFACE READS THEM OFF THIS PAYLOAD NOW. They used to be handed
     * to the Blade surfaces as a page fact (`$runCanPress`), because a presence
     * line is drawn on days with no run and there was no payload to read. The
     * page fact was `canEditApp()`, which upstream meant "not capped at
     * viewer everywhere" and here means "a member" — so it answered yes to
     * everybody who could see the page. A presence with no run needs no verb, so
     * the absent payload was never the problem it looked like: `?? false` on a
     * missing run is the right answer and always was.
     *
     * ⚠️ `paused` RIDES `runPayload()` UNCHANGED — no key added here for it,
     * because there is nothing a screen needs to say about a pause that is not
     * already true of the elapsed figure itself. See that method's own
     * docblock for what the flag means and where it is threaded to the wire.
     *
     * @param int $adminId
     * @param Carbon|null $now The clock, read once by the caller.
     * @return array{task_id: int, started_at: string, elapsed_seconds: int,
     *         elapsed_minutes: int, unattended: bool, proposed_minutes: ?int,
     *         paused: bool, title: string, url: string|null,
     *         elapsed_said: string, can_stop: bool, can_discard: bool}|null
     *         Null when nothing is running — and on an instance whose runs
     *         table is not there yet, which is the same answer.
     */
    public function openRunFacts(int $adminId, ?Carbon $now = null): ?array
    {
        $run = $this->openRun($adminId);

        if ($run === null) {
            return null;
        }

        $taskId = (int) $run->task_id;

        // access-checked: `Task::visibleTo()` is the product's one read scope —
        // the same one TimeBlockReader::taskTitles() applies to a block's task.
        $task = Task::visibleTo($adminId)->where('id', $taskId)->first();

        $payload = $this->runPayload($run, $now);

        return $payload + [
            'title' => $task === null
                ? __('app.time_block_task_unavailable')
                : (string) $task->title,
            // ⚠️ THE ROUTER'S, NAMED, and absent for a task that is not
            // readable — the same pairing TimeBlockReader keeps: the words and
            // the way in are one visibility answer, so losing one loses both.
            'url' => $task === null
                ? null
                : route('app.items.open', ['task' => $taskId]),
            'elapsed_said' => $this->elapsedSaid($payload['elapsed_minutes']),
            // ⚠️ THE TASK'S ANSWER, NOT THE MODULE'S. This was
            // `canEditApp()`, which upstream was a real gate: a module
            // view-only admin was capped at viewer on every board, so the
            // module grant stood in for "may edit this task" everywhere. Here
            // canEditApp() is MEMBERSHIP — true for everyone who can load
            // the page — so it stood in for nothing, and a space VIEWER was
            // drawn a stop whose write the service refuses.
            //
            // ⚠️ AND IT IS canCommentTask, NOT canEditTask, WHICH IS THE HALF I
            // GOT WRONG FIRST. Time is a COMMENTER's: `startRun()` above asks
            // for view then comment, and `log()` — which is what a stop
            // ultimately calls — asks for exactly the same pair. Gating the
            // stop on editability hid the button from somebody the service
            // would have let press it, which is the same defect as offering one
            // it refuses, pointing the other way. The flag has to name the rule
            // the endpoint actually applies.
            //
            // The task is already loaded above for the title and the URL, so
            // this costs nothing: one visibility answer, three uses.
            'can_stop' => $task !== null && $this->access->canCommentTask($task, $adminId),

            // ⚠️ AND DISCARD IS NOT THE SAME QUESTION, which is why it is a
            // second key rather than the same one read twice. `discardRun()`
            // deletes the caller's OWN row and touches the task not at all, so
            // it needs no right on it — where `stopRun()` writes a time entry
            // against the task and does.
            //
            // Splitting them is what stops the fix above trapping somebody: a
            // reader who loses edit on a task mid-run would otherwise be left
            // with a clock they can neither settle nor abandon, running for
            // ever on every screen that draws the presence line.
            'can_discard' => true,
        ];
    }

    /**
     * How long a clock has been going, in the words a person would use.
     *
     * ⚠️ "0m" RATHER THAN NOTHING, which is where this parts company with
     * {@see DurationLabel::short()}'s own contract. That method answers '' for a
     * length there is nothing to say about, which is right for a chip that then
     * draws no label — and wrong for a clock, where a blank face reads as
     * broken. The same substitution `ReadsDayCloseFacts::said()` makes for a
     * header figure, in the unit a fresh run is measured in.
     *
     * @param int $minutes
     * @return string
     */
    private function elapsedSaid(int $minutes): string
    {
        $short = DurationLabel::short($minutes);

        return $short !== '' ? $short : ('0' . __('app.duration_unit_minute'));
    }

    /**
     * How many minutes this admin logged on one day, per task.
     *
     * The evening's actuals — T1 of
     * dev-docs/proposals/2026-08-28-tasks-timer-in-the-day-design.md, "the
     * reckoning learns what things cost".
     *
     * ⚠️ ONE GROUPED QUERY FOR THE WHOLE DAY, and no task filter. The reckoning
     * measures a dozen rows and states the day's own total, and both come out of
     * this one map — asked per row it would be a query per row, and asked twice
     * it would be a total free to disagree with the rows under it. A day's
     * entries for one person are a handful of rows either way.
     *
     * ⚠️ AND THE TOTAL IS HONEST BECAUSE THE QUERY IS UNNARROWED: time logged on
     * something the drawer draws no row for is still an hour of the day, and a
     * "logged" figure that quietly counted only the rows on screen would be the
     * one number in the ritual that could not be checked against the ledger.
     *
     * ⚠️ THE WINDOW IS COMPARED FORGIVINGLY AT BOTH ENDS —
     * {@see TaskStatsReport::loggedFromBlocks()}'s rule, verbatim, and for the
     * same reason. `entry_date` carries a `date:Y-m-d` cast, so MySQL's DATE
     * column hands back `Y-m-d` while SQLite's text column keeps whatever the
     * model wrote, and a row from a fixture or an import can hold
     * `Y-m-d H:i:s`. `>= day` and `<= day 23:59:59` are true of both spellings
     * on both engines; a bare `= day` matches on one and misses on the other,
     * which is a test that is red while production is green.
     *
     * ⚠️ AND NO `whereDate()`. A cast function wrapped around the column
     * diverges between the two engines — the rule this product states wherever it
     * buckets a day.
     *
     * ⚠️ WITHDRAWN CLAIMS DO NOT COUNT. `withdraw()` is a soft delete, so
     * `deleted_at` is what tells a retracted afternoon from a real one.
     *
     * ⚠️ GUARDED, like every read of a young table on a planner path. An
     * instance in a deploy's code-before-migrate window answers "nothing logged"
     * — which is also the true answer there — rather than losing the drawer.
     *
     * @param int $adminId
     * @param string $day `Y-m-d`, the day being reckoned.
     * @return array<int, int> Minutes, keyed by task id. A task with nothing
     *         logged is absent rather than zero.
     */
    public function loggedMinutesOn(int $adminId, string $day): array
    {
        try {
            // access-checked: `user_id = $adminId` IS the scope — every row is
            // a claim about this very admin's day, so there is no other reader
            // to narrow it to.
            $rows = DB::table('time_entries')
                ->where('user_id', $adminId)
                ->whereNull('deleted_at')
                ->where('entry_date', '>=', $day)
                ->where('entry_date', '<=', $day . ' 23:59:59')
                ->groupBy('task_id')
                ->selectRaw('task_id, SUM(minutes) AS logged')
                ->get();
        } catch (Throwable $e) {
            return [];
        }

        $totals = [];

        foreach ($rows as $row) {
            $taskId = (int) $row->task_id;

            if ($taskId <= 0) {
                continue;
            }

            // Summed rather than assigned, for the reason TaskStatsReport gives
            // about the same column: two spellings of one day group as two rows
            // in SQL and are one day here.
            $totals[$taskId] = ($totals[$taskId] ?? 0) + (int) $row->logged;
        }

        return $totals;
    }

    /**
     * How many minutes this admin logged on each day of a stretch.
     *
     * The WEEK's actuals — phase W2 of
     * dev-docs/proposals/2026-08-28-tasks-weekly-bookend-design.md, "the days:
     * planned vs logged minutes per day".
     *
     * ⚠️ ONE GROUPED QUERY FOR SEVEN DAYS, which is the whole reason this
     * exists rather than the week's drawer calling {@see loggedMinutesOn()}
     * seven times. That method groups by TASK because the evening measures a
     * dozen rows; this one groups by DAY because a week's reckoning draws one
     * figure per day and one total under them, and never names a task at all.
     * Seven calls would be seven queries for a figure this answers in one, and
     * the total under them would be a sum of seven answers rather than of one.
     *
     * ⚠️ AND THE TOTAL IS HONEST BECAUSE THE QUERY IS UNNARROWED, the sibling's
     * own rule: time logged against work the week's drawer draws no row for is
     * still an hour of that week.
     *
     * ⚠️ THE WINDOW IS COMPARED FORGIVINGLY AT BOTH ENDS, verbatim from
     * {@see loggedMinutesOn()} and for its reason: `entry_date` carries a
     * `date:Y-m-d` cast, so MySQL hands back `Y-m-d` while a fixture or an
     * import can have stored `Y-m-d H:i:s`. `>= from` and `<= to 23:59:59` are
     * true of both spellings on both engines.
     *
     * ⚠️ NO `whereDate()`, AND THE KEY IS THE FIRST TEN CHARACTERS —
     * {@see \App\Services\TaskStatsReport::loggedFromBlocks()}'s rule, so
     * the two spellings of one day are one bucket here rather than two rows.
     *
     * ⚠️ WITHDRAWN CLAIMS DO NOT COUNT. `withdraw()` is a soft delete.
     *
     * ⚠️ GUARDED, like every read of a young table on a planner path.
     *
     * @param int $adminId
     * @param string $fromYmd `Y-m-d`, inclusive.
     * @param string $toYmd `Y-m-d`, inclusive.
     * @return array<string, int> Minutes, keyed `Y-m-d`. A day with nothing
     *         logged is ABSENT rather than zero — the caller draws the empty
     *         days, because only it knows how many there should be. The same
     *         contract {@see \App\Services\TaskTimeBlockService::plannedByDay()}
     *         states.
     */
    public function loggedMinutesByDay(int $adminId, string $fromYmd, string $toYmd): array
    {
        try {
            // access-checked: `user_id = $adminId` IS the scope — every row is
            // a claim about this very admin's own hours, so there is no other
            // reader to narrow it to. Nothing but dates and minutes comes back:
            // no task id, no title, no board.
            $rows = DB::table('time_entries')
                ->where('user_id', $adminId)
                ->whereNull('deleted_at')
                ->where('entry_date', '>=', $fromYmd)
                ->where('entry_date', '<=', $toYmd . ' 23:59:59')
                ->groupBy('entry_date')
                ->selectRaw('entry_date, SUM(minutes) AS logged')
                ->get();
        } catch (Throwable $e) {
            return [];
        }

        $byDay = [];

        foreach ($rows as $row) {
            $day = substr((string) $row->entry_date, 0, 10);

            if ($day === '') {
                continue;
            }

            // Summed rather than assigned, for the reason above: two spellings
            // of one day group as two rows in SQL and are one day here.
            $byDay[$day] = ($byDay[$day] ?? 0) + (int) $row->logged;
        }

        return $byDay;
    }

    /**
     * What the clock is willing to say this run was worth, or nothing.
     *
     * ⚠️ NULL PAST THE THRESHOLD, AND NULL IS THE WHOLE POINT. The alternative
     * everybody reaches for — cap it and offer the capped figure — produces a
     * PLAUSIBLE number, and the same inattention that left the timer running
     * accepts a plausible number with one press. That number then sits in the
     * table an auditor reads. Refusing to guess is the only answer that neither
     * invents a figure nor throws away the reader's afternoon.
     *
     * ⚠️ AND A RUN UNDER A MINUTE PROPOSES ONE, not nought. A claim of nought
     * minutes is refused by {@see assertMinutes()}, so proposing it would put
     * the reader in front of a box that cannot be saved as offered.
     *
     * @param int $elapsedSeconds
     * @return int|null
     */
    public static function proposedMinutes(int $elapsedSeconds): ?int
    {
        if (self::isUnattended($elapsedSeconds)) {
            return null;
        }

        return max(1, (int) round(max(0, $elapsedSeconds) / 60));
    }

    /**
     * Whether this run has gone on long enough to be a forgotten stop.
     *
     * @param int $elapsedSeconds
     * @return bool
     */
    public static function isUnattended(int $elapsedSeconds): bool
    {
        return $elapsedSeconds > self::RUNAWAY_HOURS * 3600;
    }

    /**
     * Whether the actor may change or withdraw this entry.
     *
     * @param TimeEntry $entry
     * @param int $actorId
     * @return void
     * @throws TaskAccessDenied
     */
    /**
     * The task an entry hangs off.
     *
     * ⚠️ `withTrashed()`, THE SAME AS {@see assertMayChange()}. Minutes can be
     * amended or withdrawn on a task that has since been binned — the entry is
     * a claim about somebody's day and outlives the card — and `findOrFail()`
     * on the live scope would turn that into a 500 after the write had already
     * happened.
     *
     * @param TimeEntry $entry
     * @return Task
     */
    private function taskOf(TimeEntry $entry): Task
    {
        // access-checked: the caller has already been through
        // assertMayChange(), which resolves this very row to decide it.
        return Task::withTrashed()->findOrFail($entry->task_id);
    }

    private function assertMayChange(TimeEntry $entry, int $actorId): void
    {
        // access-checked: reads the entry's own task to find the space its
        // permissions are decided on. Scoping it to the actor would answer the
        // wrong question — whether they may change the entry is what is being
        // determined, not assumed.
        $task = Task::withTrashed()->findOrFail($entry->task_id);
        $spaceId = (int) $task->space_id;

        if ($this->mayChange($entry, $task, $actorId)) {
            return;
        }

        if (!$this->access->canViewTask($task, $actorId)) {
            throw TaskAccessDenied::invisible($spaceId, $actorId);
        }

        // 'author', the same pseudo-role TaskCommentService names when somebody
        // tries to edit a comment that is not theirs: the missing right is not
        // a space role at all, and calling it one would send the reader to ask
        // for a promotion that would not help.
        throw TaskAccessDenied::needsRole($spaceId, $actorId, 'author');
    }

    /**
     * Whether the actor may change or withdraw this entry — the answering form.
     *
     * ⚠️ SHARED WITH THE DRAWER PAYLOAD, deliberately. TaskController::show()
     * asks the same question to decide whether to draw a Delete button, and
     * when the two disagreed the button appeared for an author who had since
     * been narrowed to viewer and the server refused it.
     *
     * ⚠️ THE TASK, NOT A SPACE ID — the rights over a task are the union of
     * every board it is on, and asking about the home alone hid the Delete
     * button from an author working on a shared board.
     *
     * @param TimeEntry $entry
     * @param Task $task
     * @param int $actorId
     * @return bool
     */
    public function mayChange(TimeEntry $entry, Task $task, int $actorId): bool
    {
        if ((int) $entry->user_id === $actorId && $this->access->canCommentTask($task, $actorId)) {
            return true;
        }

        return $this->access->canManageTask($task, $actorId);
    }

    /**
     * @param int $minutes
     * @return int
     * @throws TaskRuleViolation
     */
    private function assertMinutes(int $minutes): int
    {
        if ($minutes <= 0 || $minutes > self::MAX_MINUTES_PER_ENTRY) {
            throw TaskRuleViolation::impossibleTimeEntry(self::MAX_MINUTES_PER_ENTRY);
        }

        return $minutes;
    }

    /**
     * @param string $entryDate
     * @return string
     * @throws TaskRuleViolation
     */
    private function assertDate(string $entryDate): string
    {
        $parsed = \DateTimeImmutable::createFromFormat('!Y-m-d', $entryDate);

        if ($parsed === false || $parsed->format('Y-m-d') !== $entryDate) {
            throw TaskRuleViolation::impossibleTimeEntry(self::MAX_MINUTES_PER_ENTRY);
        }

        return $entryDate;
    }

    /**
     * @param string|null $note
     * @return string|null
     */
    private function trimNote(?string $note): ?string
    {
        $note = trim((string) $note);

        return $note === '' ? null : mb_substr($note, 0, 255);
    }
}
