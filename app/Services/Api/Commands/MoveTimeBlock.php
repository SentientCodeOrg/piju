<?php

namespace App\Services\Api\Commands;

use App\Services\Api\CommandFailed;
use App\Services\Api\TaskCommand;
use App\Services\CalendarChip;
use App\Services\TaskTimeBlockService;
use Illuminate\Database\Eloquent\ModelNotFoundException;
use InvalidArgumentException;

/**
 * `block.move` — drag a planned block to a different day and time, its
 * length unchanged.
 *
 * ⚠️ ABSOLUTE, SO SAFE UNDER REPLAY BY CONSTRUCTION — unlike `task.move`
 * immediately above it in the registry, which the offline plan could not
 * hold until it stopped saying "put this at position 3" and started saying
 * "between these two cards" instead. `block_date`/`start_time` never had
 * that problem: a block has exactly one owner and no neighbours to disagree
 * about, so "9am on the 12th" means the same thing on the first application
 * and the fifth. A second write of the same pair either lands on a row
 * already sitting there (`TaskTimeBlockService::move()` writes the two
 * columns unconditionally, so this is a no-op UPDATE, not a second event)
 * or, if the reader dragged it three times while offline, converges on
 * wherever they left it — the queue holding the LAST position rather than
 * replaying every intermediate one is exactly why `offline-commands.js`
 * marks this entry `collapse: true`. The series side effect
 * ({@see TaskTimeBlockService::detachFromSeries()}) rides along safely for
 * the same reason: it is idempotent by its own construction (a block already
 * detached, or one whose `recurrence_id` a same-day move already found null
 * a second time, both make it a no-op), and that proof belongs to the
 * service, not restated here.
 *
 * ⚠️ NEITHER `block_id` NOR ANY OTHER ARGUMENT IS REFERABLE. `taskRefs()`
 * stays the base class's default (empty) for two independent reasons rather
 * than one: `block_id`/`block_date`/`start_time` name no task at all, and
 * even if one of them did, this protocol's `TempIdMap` only ever binds a
 * task's id — there is no mechanism anywhere in this batch format for a
 * later command to name a BLOCK a `block.create` earlier in the same batch
 * just made, because {@see CreateTimeBlock} does not (cannot) mint one. A
 * `block.move` can therefore only ever name a block that already existed
 * before this batch was built, which is exactly what the agenda's own drag
 * gesture does: it moves a row already on screen, never one it is still
 * waiting on a server id for.
 *
 * ⚠️ NOT A TASK-SHAPED ACCESS MODEL — see {@see CreateTimeBlock}'s docblock
 * for the fuller argument. A block is `user_id`-scoped and Category D in
 * {@see \App\Support\Tenancy\Rls}'s table, never RLS-protected, so there is
 * no `visibleTo()` and no tenant to move into for this write; `handle()`
 * below hands `block_id` straight to the service rather than resolving it
 * through {@see TaskCommand::task()}, which answers a different question on
 * a different table.
 *
 * ⚠️ A BLOCK GONE UNDERNEATH THE QUEUE IS A PLAIN 404, TRANSLATED HERE
 * RATHER THAN LEFT TO ESCAPE. `TaskTimeBlockService::ownBlockOrFail()` throws
 * `ModelNotFoundException` for an id that is no longer this admin's own —
 * deleted, most commonly, but answered identically for a foreign block, the
 * same 404-never-403 rule the rest of the product keeps. Over the web's own
 * session route that exception reaches `TimeBlockController` uncaught and
 * becomes a bare framework 404, which `offline-outbox.js`'s `classify()`
 * already reads as `'drop'` — terminal, never retried, because there is no
 * path anywhere that could resurrect a row the reader deleted. This command
 * runs through a different door: {@see \App\Http\Controllers\Api\TaskCommandController::store()}
 * catches exactly four exception types and its own docblock says anything
 * else "is left to become an ordinary 500" — a raw `ModelNotFoundException`
 * escaping this handler would not become that command's `results` entry at
 * all, it would replace the WHOLE BATCH's 200 envelope with a bare framework
 * 404 and strand every sibling command's outcome with it. Catching it and
 * raising {@see CommandFailed::notFound()} keeps the same terminal 404 this
 * table has always given a missing row, inside the envelope every other
 * by-id command already answers from, so the guarantee holds through this
 * route in its own native shape rather than the web route's.
 *
 * ⚠️ AND THE SERVICE'S OWN VALIDATION IS TRANSLATED THE SAME WAY.
 * `assertBlockDate()`/`assertStartTime()`/`assertFitsInDay()` throw plain
 * `InvalidArgumentException` — built for `TimeBlockController::refused()`,
 * whose own docblock states the two must be indistinguishable to a caller —
 * so `handle()` reports it as `CommandFailed(422, 'rule_violation', ...)`,
 * the same code {@see \App\Http\Controllers\Api\TaskCommandController::store()}
 * already gives a `TaskRuleViolation`.
 *
 * @package App\Services\Api\Commands
 */
final class MoveTimeBlock extends TaskCommand
{
    /**
     * @return array<string, mixed>
     */
    public function rules(): array
    {
        return [
            'block_id' => ['required', 'integer'],
            'block_date' => ['required', 'date'],
            'start_time' => ['required', 'date_format:H:i'],
        ];
    }

    /**
     * @param array<string, mixed> $args
     * @param int $actorId
     * @return array<string, mixed>
     * @throws CommandFailed 404 `not_found` when `block_id` is not one of
     *         this actor's own blocks — gone, or never theirs; 422
     *         `rule_violation` for a placement the service refuses (a date
     *         that fails to round-trip, an off-step time, a move that would
     *         run past midnight).
     */
    public function handle(array $args, int $actorId): array
    {
        try {
            $block = app(TaskTimeBlockService::class)->move(
                $actorId,
                (int) $args['block_id'],
                (string) $args['block_date'],
                (string) $args['start_time']
            );
        } catch (ModelNotFoundException $e) {
            throw CommandFailed::notFound();
        } catch (InvalidArgumentException $e) {
            throw new CommandFailed(422, 'rule_violation', $e->getMessage());
        }

        return [
            'block_id' => (int) $block->id,
            'block_date' => $block->block_date->format('Y-m-d'),
            // H:i, not the raw H:i:s the column stores — CreateTimeBlock's
            // own docblock names the trap this avoids.
            'start_time' => CalendarChip::clockTime($block->start_time),
        ];
    }
}
