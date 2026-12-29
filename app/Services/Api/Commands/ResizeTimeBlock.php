<?php

namespace App\Services\Api\Commands;

use App\Services\Api\CommandFailed;
use App\Services\Api\TaskCommand;
use App\Services\CalendarChip;
use App\Services\TaskTimeBlockService;
use Illuminate\Database\Eloquent\ModelNotFoundException;
use InvalidArgumentException;

/**
 * `block.resize` — change a planned block's length, its day unchanged; and,
 * when the HEAD grip was pulled rather than the foot, the block's start
 * moves with it in the same write.
 *
 * ⚠️ ABSOLUTE, SO SAFE UNDER REPLAY BY CONSTRUCTION — {@see MoveTimeBlock}'s
 * own reasoning applies unchanged: `duration_minutes` (and, when the head was
 * dragged, `start_time` beside it) are facts about where the block ends up,
 * not an increment or a toggle, so a second write of the same pair lands
 * exactly where the first one did. `offline-commands.js`'s `block.resize`
 * entry collapses a queue of these to the last one for the identical reason
 * `block.move`'s does: three drags of one foot while offline are one
 * intention, not three lengths to replay in sequence.
 *
 * ⚠️ `start_time` IS OPTIONAL HERE FOR THE SAME REASON IT IS ON THE WEB'S OWN
 * ENDPOINT. `TaskTimeBlockService::resize()`'s own docblock explains why a
 * head-drag is one write and not a `resize()` then a `move()`: a foot drag
 * names only a new length and leaves the start exactly where it was, and a
 * head drag holds the far end still, so both numbers move in the same
 * request. This handler mirrors {@see \App\Http\Controllers\TimeBlockController::resize()}
 * exactly: an absent (or explicit `null`) `start_time` means "leave it", a
 * present one means "the head moved it too" — never coerced or defaulted to
 * the block's old value here, because the service already does that itself
 * (`resize()`'s `$startTime === null` branch reads the model's own current
 * start) and doing it twice would be two places one default could drift.
 *
 * ⚠️ NEITHER `block_id` NOR ANY ARGUMENT IS REFERABLE, for the identical
 * reason given in {@see MoveTimeBlock}'s own docblock: this batch protocol
 * mints temp ids for tasks alone, {@see CreateTimeBlock} mints a block and
 * not a task, and a resize can therefore only ever name a block that already
 * existed before this batch was assembled. `taskRefs()` is left at the base
 * class's default.
 *
 * ⚠️ NOT A TASK-SHAPED ACCESS MODEL — see {@see CreateTimeBlock}'s docblock
 * for the full argument; a block is `user_id`-scoped, Category D, never
 * RLS-protected, and `block_id` is handed straight to the service rather
 * than resolved through {@see TaskCommand::task()}.
 *
 * ⚠️ A BLOCK GONE UNDERNEATH THE QUEUE IS A PLAIN 404, TRANSLATED HERE.
 * `TaskTimeBlockService::ownBlockOrFail()` throws `ModelNotFoundException`
 * for a deleted or foreign id, and {@see MoveTimeBlock}'s docblock lays out
 * in full why that cannot be left to escape this handler: unlike the web's
 * own `/blocks/{id}/resize` route, where it becomes a bare framework 404 that
 * `offline-outbox.js` already reads as terminal, this command is dispatched
 * from inside {@see \App\Http\Controllers\Api\TaskCommandController::store()}'s
 * loop, which catches exactly four exception types and lets anything else
 * fall through and take the WHOLE batch's `results` envelope down with it.
 * Caught here and raised as {@see CommandFailed::notFound()}, it is the same
 * terminal 404 in the shape every other by-id command already answers in.
 *
 * ⚠️ AND THE SERVICE'S OWN VALIDATION IS TRANSLATED THE SAME WAY. A length
 * that does not divide by `TaskTimeBlockService::STEP_MINUTES`, or a pair
 * that would run past midnight, is `InvalidArgumentException` from
 * `assertDuration()`/`assertFitsInDay()` — reported here as
 * `CommandFailed(422, 'rule_violation', ...)`, matching how
 * {@see \App\Http\Controllers\Api\TaskCommandController::store()} already
 * answers a `TaskRuleViolation`, per `TimeBlockController::refused()`'s own
 * documented intent that a caller must not be able to tell the two apart.
 *
 * @package App\Services\Api\Commands
 */
final class ResizeTimeBlock extends TaskCommand
{
    /**
     * @return array<string, mixed>
     */
    public function rules(): array
    {
        return [
            'block_id' => ['required', 'integer'],
            'duration_minutes' => [
                'required',
                'integer',
                'min:' . TaskTimeBlockService::STEP_MINUTES,
                'max:' . TaskTimeBlockService::DAY_MINUTES,
            ],
            // ⚠️ `nullable`, NOT `sometimes`. A foot resize sends no
            // `start_time` at all and a head resize sends one that is never
            // null — but the envelope may carry an explicit JSON `null` for
            // the same reason `TimeBlockController::resize()`'s own docblock
            // gives: absent and null must mean the same thing here, "leave
            // it", so the rule has to accept both shapes rather than reject
            // one of them before handle() ever sees it.
            'start_time' => ['nullable', 'date_format:H:i'],
        ];
    }

    /**
     * @param array<string, mixed> $args
     * @param int $actorId
     * @return array<string, mixed>
     * @throws CommandFailed 404 `not_found` when `block_id` is not one of
     *         this actor's own blocks; 422 `rule_violation` for a length or
     *         placement the service refuses.
     */
    public function handle(array $args, int $actorId): array
    {
        // ⚠️ `??`, NOT a bare `$args['start_time']` — the key may be entirely
        // absent (a foot resize) rather than present-and-null, and indexing
        // a missing key directly would warn before the null check ever ran.
        $rawStartTime = $args['start_time'] ?? null;
        $startTime = $rawStartTime === null ? null : (string) $rawStartTime;

        try {
            $block = app(TaskTimeBlockService::class)->resize(
                $actorId,
                (int) $args['block_id'],
                (int) $args['duration_minutes'],
                $startTime
            );
        } catch (ModelNotFoundException $e) {
            throw CommandFailed::notFound();
        } catch (InvalidArgumentException $e) {
            throw new CommandFailed(422, 'rule_violation', $e->getMessage());
        }

        return [
            'block_id' => (int) $block->id,
            'duration_minutes' => (int) $block->duration_minutes,
            // ⚠️ ALWAYS ECHOED, EVEN ON A FOOT RESIZE THAT NEVER SENT ONE —
            // TaskTimeBlockService::resize()'s own docblock calls this out:
            // on the foot's path the value is unconditionally what the model
            // already held, so there is no "unchanged" case for a caller to
            // special-case here either.
            'start_time' => CalendarChip::clockTime($block->start_time),
        ];
    }
}
