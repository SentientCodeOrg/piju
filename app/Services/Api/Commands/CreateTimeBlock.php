<?php

namespace App\Services\Api\Commands;

use App\Services\Api\CommandFailed;
use App\Services\Api\TaskCommand;
use App\Services\CalendarChip;
use App\Services\TaskTimeBlockService;
use Illuminate\Database\Eloquent\ModelNotFoundException;
use InvalidArgumentException;

/**
 * `block.create` — plan a new stretch of the caller's own day, against a
 * task or carrying its own words.
 *
 * ⚠️ NOT A TASK-SHAPED ACCESS MODEL, AND THIS HANDLER MUST NOT ASSUME ONE.
 * `time_blocks` is Category D in {@see \App\Support\Tenancy\Rls}'s table —
 * personal, `user_id`-scoped, never RLS-protected — so there is no board, no
 * role, no `visibleTo()` for a block itself. That is why {@see handle()}
 * below never calls {@see TaskCommand::task()} or {@see TaskCommand::space()}:
 * both resolve a row AND move the active tenant with
 * {@see \App\Support\Tenancy\TenantContext::actIn()}, which is a write-side
 * concern for a table that has tenants at all. A block never does — every
 * read and write here stays on the `pgsql` connection's plain
 * `WHERE user_id = ?`, and {@see TaskTimeBlockService::create()} already does
 * its own `Task::visibleTo()` check on `task_id` when one is given (see
 * `assertTaskReachable()`), which runs correctly off the membership list
 * `SetApiTenantContext` already applied for the request — no per-command
 * `actIn()` call changes what that check can see. Calling `$this->task()`
 * here anyway would be a second opinion on a question the service already
 * asks itself, the exact failure mode {@see PinSpace}'s docblock warns
 * against, for a check that would not even change the outcome.
 *
 * ⚠️ IDEMPOTENT THROUGH `client_token`, FOLLOWING {@see CreateTask} RATHER
 * THAN {@see CreateComment}. Both of those commands mint a row and both rely
 * on a unique index to answer a retry with the original; they differ only on
 * whether `rules()` makes the token `required`. `CreateComment` does, because
 * an append-only thread has no OTHER story — a comment created twice cannot
 * be told from two people saying the same thing, so a caller with no token
 * gets no protection at all and the base class already refuses to add a
 * command that cannot be made idempotent one of its two ways. `CreateTask`
 * leaves it `nullable`: a duplicate task is at least visibly a duplicate, and
 * plenty of non-offline callers create a task with no token to lose at all.
 * A time block is the same shape as a task here, not as a comment — a bare
 * block or a second plan against the same task, created twice, is a mistake
 * a reader can see and delete, not an unreadable thread — so this follows
 * `CreateTask` exactly: `client_token` stays `nullable`, and
 * {@see TaskTimeBlockService::create()} does the rest by itself (the
 * token-before-validation lookup, the `uniq_task_time_blocks_admin_token`
 * catch on the race). A caller that omits it gets `CreateTask`'s own bargain:
 * a replayed create with no token makes a genuine second block, because
 * nothing distinguishes it from an unrelated one carrying the same fields.
 * `agendaDrag.ts` mints one on every attempt regardless (see
 * `resources/js/app/offline-commands.js`'s own `block.create` entry), so the
 * hazard is theoretical for today's one caller and real for whichever one
 * arrives next without reading this.
 *
 * ⚠️ `task_id` IS REFERABLE, AND `block.create` MINTS NOTHING. A batch can
 * create a task and, in the same breath, plan time against it before either
 * command has reached the server — a reader typing a new task straight onto
 * today's agenda is the ordinary shape of that gesture, not an edge case —
 * so {@see taskRefs()} names it. The reverse never arises: nothing in this
 * protocol lets a LATER command in the batch name a block by a temp id,
 * because {@see mintsTask()} stays the base class's default (`false`) — this
 * command brings a BLOCK into being, not a task, and `TempIdMap` only ever
 * binds a task's id. A `block.move` queued behind a `block.create` in the
 * same batch has no way to name the row it just made and must wait for a
 * real id, exactly as `MoveTask::taskRefs()` explains `section_id`/`space_id`
 * are left out for naming a space rather than a task.
 *
 * ⚠️ THE SERVICE'S OWN REFUSALS ARE TRANSLATED, NOT REPEATED. Every semantic
 * rule — exactly one of `task_id`/`title`, the five-minute step, the
 * midnight clamp, a date that does not round-trip — lives in
 * {@see TaskTimeBlockService::create()} alone and `rules()` below does not
 * pre-empt any of it, the same posture {@see ScheduleTask} and
 * {@see PinSpace} take toward their own services. But that service was built
 * for {@see \App\Http\Controllers\TimeBlockController}, which catches its
 * plain `InvalidArgumentException`/`ModelNotFoundException` itself; this
 * command's batch is dispatched by
 * {@see \App\Http\Controllers\Api\TaskCommandController::store()}, whose own
 * docblock is explicit that it catches exactly four exception types and
 * "anything else... is left to become an ordinary 500" — neither of the
 * service's two belongs to that list, and letting either escape here would
 * drop the whole batch's `results` envelope for every command around it, not
 * just this one. So `handle()` catches both at the boundary and reports them
 * the way every other by-id command already does: a target that will not
 * resolve is {@see CommandFailed::notFound()}, the same 404-never-403 answer
 * `$this->task()` gives a task nobody may see — `TimeBlockController`'s own
 * docblock draws this exact equivalence for `InvalidArgumentException` and
 * `TaskRuleViolation`, so `rule_violation` is the code that keeps a caller
 * from telling this API's newest table from every older one by the shape of
 * its refusal.
 *
 * @package App\Services\Api\Commands
 */
final class CreateTimeBlock extends TaskCommand
{
    /**
     * @return array<string, mixed>
     */
    public function rules(): array
    {
        return [
            // ⚠️ NEITHER IS `required`, AND NEITHER IS `prohibits`/`required_without`
            // the other. The XOR is `assertExactlyOneOfTaskOrTitle()`'s question to
            // answer, in the service's own words, not a shape this layer can
            // pre-empt without risking a second, slightly different opinion.
            'task_id' => ['nullable', 'integer'],
            'title' => ['nullable', 'string'],
            'block_date' => ['required', 'date'],
            'start_time' => ['required', 'date_format:H:i'],
            // The bounds are TaskTimeBlockService's own published constants
            // rather than a second copy of 5/1440 — coarse gates only; the
            // service still refuses a length that fails to divide by
            // STEP_MINUTES, which no Laravel rule expresses.
            'duration_minutes' => [
                'required',
                'integer',
                'min:' . TaskTimeBlockService::STEP_MINUTES,
                'max:' . TaskTimeBlockService::DAY_MINUTES,
            ],
            'client_token' => ['nullable', 'string', 'max:64'],
        ];
    }

    /**
     * `task_id` is referable: the task this block plans time against may be
     * one this same batch has just created, still known only by its temp id.
     *
     * @return array<int, string>
     */
    public function taskRefs(): array
    {
        return ['task_id'];
    }

    /**
     * @param array<string, mixed> $args
     * @param int $actorId
     * @return array<string, mixed>
     * @throws CommandFailed 404 `not_found` when `task_id` names a task this
     *         actor cannot currently see; 422 `rule_violation` for any of the
     *         service's own refusals (the XOR, the date, the step, midnight).
     */
    public function handle(array $args, int $actorId): array
    {
        try {
            $block = app(TaskTimeBlockService::class)->create($actorId, $args);
        } catch (ModelNotFoundException $e) {
            throw CommandFailed::notFound();
        } catch (InvalidArgumentException $e) {
            throw new CommandFailed(422, 'rule_violation', $e->getMessage());
        }

        return [
            'block_id' => (int) $block->id,
            'task_id' => $block->task_id === null ? null : (int) $block->task_id,
            'title' => $block->title,
            'block_date' => $block->block_date->format('Y-m-d'),
            // ⚠️ THROUGH CalendarChip::clockTime(), NOT THE RAW COLUMN — the
            // trap ScheduleTask's own docblock names: `start_time` is stored
            // `H:i:s` with no cast (see TimeBlock's class docblock), and a
            // client that writes a command's reply straight back into its
            // local row must see the same `H:i` shape the sync feed already
            // draws it in.
            'start_time' => CalendarChip::clockTime($block->start_time),
            'duration_minutes' => (int) $block->duration_minutes,
        ];
    }
}
