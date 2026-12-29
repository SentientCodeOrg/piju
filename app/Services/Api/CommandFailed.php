<?php

namespace App\Services\Api;

use RuntimeException;

/**
 * A single command's refusal, carrying everything the controller needs to
 * turn it into that command's slot in the batch response.
 *
 * ⚠️ THIS NEVER ABORTS THE REQUEST. It is caught per-command by
 * {@see \App\Http\Controllers\Api\TaskCommandController::store()}, which
 * records the refusal as that command's result and stops dispatching the
 * commands after it — see the controller's own docblock for why the batch
 * still answers 200.
 *
 * @package App\Services\Api
 */
class CommandFailed extends RuntimeException
{
    /**
     * ⚠️ `$code` IS DELIBERATELY NEITHER `readonly` NOR TYPED `string`, UNLIKE
     * ITS SIBLINGS ABOVE AND BELOW. `RuntimeException` inherits `Exception`,
     * which already declares an untyped, non-readonly `$code` property —
     * that is what `getCode()` reads. Promoting a constructor parameter named
     * `code` redeclares that property, and PHP fatally refuses a child
     * redeclaration that adds `readonly` or a type the parent does not have:
     * `Cannot redeclare non-readonly property Exception::$code as readonly
     * App\Services\Api\CommandFailed::$code` (confirmed on the project's PHP
     * 8.5). The three static constructors below are this class's only
     * callers, and all three pass a string literal, so the docblock type is
     * the true contract even though the engine cannot enforce it here — and
     * as a side effect `getCode()` now returns the same slug as `$code`,
     * since they are the same property.
     *
     * @param int                  $status  HTTP status this refusal would have had on its own
     * @param string               $code    stable machine-readable slug for the client
     * @param string               $message human-readable sentence
     * @param array<string, mixed> $extra   anything the client needs beyond the message
     */
    public function __construct(
        public readonly int $status,
        public $code,
        string $message,
        public readonly array $extra = []
    ) {
        parent::__construct($message);
    }

    /**
     * The command's target — a task or space id in `args`, or the command
     * itself for a type that has none — does not resolve through
     * `visibleTo()`. The same answer for "never existed" and "exists but you
     * cannot see it", for the reason {@see \App\Http\Controllers\Concerns\ResolvesTaskAccess}
     * gives a 404 rather than a 403 to that case on the web.
     *
     * @return self
     */
    public static function notFound(): self
    {
        return new self(404, 'not_found', __('api.command_target_missing'));
    }

    /**
     * The handler's service caught its own exception and answered `false` —
     * `FocusTimerPreferences::remember()`/`forget()` do. Refused rather than
     * answered `ok`, or the client is told a save landed that never did.
     *
     * ⚠️ 500, AND NOT A RETRY. Like every per-command refusal, the client
     * buries it in its lost list and never resends it; the status says only
     * that the fault was the server's.
     *
     * @return self
     */
    public static function notSaved(): self
    {
        return new self(500, 'not_saved', __('api.command_not_saved'));
    }

    /**
     * The `type` in a command envelope is not one of {@see TaskCommandRegistry::COMMANDS}.
     *
     * @param string $type The unrecognised type, echoed back so the client
     *                      can tell which of its own commands was refused.
     * @return self
     */
    public static function unknownType(string $type): self
    {
        return new self(400, 'unknown_command', __('api.command_unknown', ['type' => $type]));
    }

    /**
     * A command's `args` failed validation against its handler's `rules()`.
     *
     * @param array<string, mixed> $errors The validator's own error bag, as an array.
     * @return self
     */
    public static function invalidArgs(array $errors): self
    {
        return new self(422, 'invalid_args', __('api.command_invalid_args'), ['errors' => $errors]);
    }

    /**
     * A command referred to a name this batch declares, but declares LATER.
     *
     * ⚠️ THIS IS AN ORDERING FAULT, AND THE MESSAGE HAS TO SAY SO. Since
     * {@see TempIdMap::resolve()} only treats a value as a reference when it
     * matches a declared name, reaching here means the name IS minted in this
     * batch — by a command that has not run yet. "Unknown" would be
     * misleading: the client did not mistype anything, it queued its writes
     * out of order, and the fix is to move the create earlier rather than to
     * check the spelling.
     *
     * ⚠️ 422 AND NOT 404. {@see notFound()} means "there is no such task, or
     * none you can see", which is an answer about the database. This is an
     * answer about the batch, and an outbox must report the two differently:
     * one is somebody else deleting a task, the other is a bug in the order
     * of its own queue.
     *
     * ⚠️ AND IT NAMES THE FIELD. A batch of fifty commands, several of them
     * carrying `after_id` and `before_id` as well as `task_id`, gives a client
     * nothing to go on if it is told only which NAME failed.
     *
     * @param string $field  The arg key that carried the reference.
     * @param string $tempId The name, echoed back so the client can find the
     *                       queue entry that sent it.
     * @return self
     */
    public static function unknownTempId(string $field, string $tempId): self
    {
        return new self(
            422,
            'unknown_temp_id',
            __('api.command_unknown_temp_id', ['field' => $field, 'temp_id' => $tempId]),
            ['field' => $field, 'temp_id' => $tempId]
        );
    }
}
