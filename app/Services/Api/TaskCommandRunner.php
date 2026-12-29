<?php

namespace App\Services\Api;

use App\Services\AssigneeHasNoAccess;
use App\Services\AssigneeWouldLoseAccess;
use App\Services\FollowerHasNoAccess;
use App\Services\TaskAccessDenied;
use App\Services\TaskRuleViolation;
use Illuminate\Database\UniqueConstraintViolationException;
use Illuminate\Support\Facades\Validator;

/**
 * Runs ONE registry command as a person: make, resolve temp ids, validate,
 * handle, and turn every expected refusal into an answer instead of a throw.
 *
 * ⚠️ EXTRACTED, NOT REWRITTEN, from the loop body of
 * {@see \App\Http\Controllers\Api\TaskCommandController::store()}, so the
 * offline outbox's endpoint and the MCP tools share one path: validation,
 * `TenantContext::actIn()` (via the command's own `task()/space()/note()`),
 * history and broadcasts are the phone's, byte for byte. The controller keeps
 * the envelope — ids, temp-id binding, stopping the batch.
 *
 * ⚠️ EXCEPTION MAPPING LIVES HERE, NOT IN THE HANDLERS. Only the types caught
 * below are refusals — anything else is a bug or an infrastructure failure and
 * propagates to become an ordinary 500. Catching it here would report a server
 * bug as a considered refusal, and a client that trusts `status: error` as
 * final would drop a write it should have retried.
 *
 * @package App\Services\Api
 */
final class TaskCommandRunner
{
    /**
     * @param TaskCommandRegistry $registry
     */
    public function __construct(private readonly TaskCommandRegistry $registry)
    {
    }

    /**
     * The field errors the command's own rules() would refuse `$args` with,
     * checked without running it. Empty when they pass.
     *
     * @param array<string, mixed> $args
     * @return array<string, array<int, string>>
     */
    public function invalidFields(string $type, array $args): array
    {
        return Validator::make($args, $this->registry->make($type)->rules())->errors()->toArray();
    }

    /**
     * @param string $type A key of {@see TaskCommandRegistry}.
     * @param array<string, mixed> $args
     * @param int $actorId
     * @param TempIdMap|null $tempIds Null when the caller has no batch to refer into.
     * @return array{status: string, data?: array<string, mixed>, error?: array<string, mixed>}
     *         `['status' => 'ok', 'data' => …]` or `['status' => 'error',
     *         'error' => ['code', 'message', 'http_status', …extra]]`.
     */
    public function run(string $type, array $args, int $actorId, ?TempIdMap $tempIds = null): array
    {
        try {
            $handler = $this->registry->make($type);

            // ⚠️ RESOLUTION HAPPENS BEFORE VALIDATION, AND IT HAS TO.
            // Every reference field is declared `integer` by its
            // handler's rules(), so a temp id reaching the validator is
            // a 422 for a perfectly well-formed command. Substituting
            // first means the handler never learns this feature exists:
            // it validates an int, resolves an int through visibleTo(),
            // and is identical whether the id came off the wire or out
            // of the map. That is why every handler needed nothing but a
            // list of their own field names.
            if ($tempIds !== null) {
                $args = $tempIds->resolve($args, $handler->taskRefs());
            }

            $validator = Validator::make($args, $handler->rules());

            if ($validator->fails()) {
                throw CommandFailed::invalidArgs($validator->errors()->toArray());
            }

            return ['status' => 'ok', 'data' => $handler->handle($validator->validated(), $actorId)];
        } catch (CommandFailed $e) {
            return $this->error($e->status, $e->code, $e->getMessage(), $e->extra);
        } catch (TaskAccessDenied $e) {
            // ⚠️ DELIBERATELY NOT THE EXCEPTION'S OWN MESSAGE when there
            // was no role at all. "No access to this space." would
            // confirm the row exists, which is exactly what the web's
            // 404-not-403 split protects — see ResolvesTaskAccess. An
            // actor who has SOME role but not enough is told the truth,
            // because they already know the row is there.
            if (!$e->hadAnyRole) {
                return $this->error(404, 'not_found', __('api.command_target_missing'));
            }

            return $this->error(403, 'forbidden', $e->getMessage());
        } catch (TaskRuleViolation $e) {
            return $this->error(422, 'rule_violation', $e->getMessage());
        } catch (AssigneeHasNoAccess $e) {
            return $this->error(422, 'assignee_no_access', $e->getMessage(), [
                'assignee_id' => $e->assigneeId,
                'space_id' => $e->spaceId,
            ]);
        } catch (FollowerHasNoAccess $e) {
            // `task.followers`: the web's `followerRefused()`, per command.
            return $this->error(422, 'follower_no_access', $e->getMessage(), [
                'admin_id' => $e->adminId,
                'space_id' => $e->spaceId,
            ]);
        } catch (AssigneeWouldLoseAccess $e) {
            // ⚠️ NOT A REFUSAL: a question. The web's `confirmNeeded()`
            // body, per command; the resend carries `confirm: true`.
            return $this->error(409, 'needs_confirm', $e->getMessage(), [
                'assignees_at_risk' => $e->assignees,
                'space_id' => $e->spaceId,
            ]);
        } catch (UniqueConstraintViolationException $e) {
            // ⚠️ A CLIENT-MINTED TOKEN PRESENTED TWICE, AND THIS ENDPOINT
            // IS WHAT MAKES IT REACHABLE. `tasks.client_token` is unique
            // GLOBALLY on purpose — the schema's own comment says so, so
            // that a replay is still caught from a workspace the
            // original is invisible in. TaskService::insert() catches the
            // violation and answers with the existing row, but it looks
            // that row up by `(token, space_id, created_by)`, using the
            // RETRY's actor and space. Same person, same board, it
            // deduplicates. A different person or a different board and
            // the lookup finds nothing and the exception is rethrown.
            //
            // Over the web that combination barely exists: one browser,
            // one session, one board per composer. A command batch makes
            // it ordinary — a token minted on a phone, replayed after an
            // workspace switch, is precisely the case the global index
            // was chosen for.
            //
            // Caught HERE rather than fixed in TaskService because the
            // service's lookup is a shared path with its own callers and
            // its own decision to make. What must not stand either way is
            // the 500: it carries no `results` envelope at all, so the
            // client cannot tell which command failed — strictly worse
            // than the whole-batch 4xx this class is built to avoid.
            return $this->error(409, 'duplicate_token', __('api.command_duplicate_token'));
        }
        // Anything else is not caught here — see the class docblock.
    }

    /**
     * @param array<string, mixed> $extra merged into the `error` object when present
     * @return array{status: string, error: array<string, mixed>}
     */
    private function error(int $status, string $code, string $message, array $extra = []): array
    {
        return [
            'status' => 'error',
            'error' => [
                'code' => $code,
                'message' => $message,
                'http_status' => $status,
            ] + $extra,
        ];
    }
}
