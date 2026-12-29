<?php

namespace App\Mcp\Tools;

use App\Services\Api\TaskCommandRunner;
use App\Services\TaskAccessDenied;
use App\Services\TaskRuleViolation;
use Closure;
use Illuminate\Contracts\JsonSchema\JsonSchema;
use Illuminate\Database\QueryException;
use Illuminate\Support\Arr;
use Laravel\Mcp\Request;
use Laravel\Mcp\Response;
use Laravel\Mcp\ResponseFactory;
use Laravel\Mcp\Server\Tool;

/**
 * The part every tool shares: who is asking, the runner, and how a refusal
 * reads.
 *
 * ⚠️ THE PACKAGE ANSWERS ANY THROWABLE INSIDE A TOOL AS "An internal server
 * error occurred." So an EXPECTED refusal is never thrown: it is returned as
 * `Response::error()` with the sentence the phone would get. The one throw
 * mapped here is SQLSTATE 42501, as `bootstrap/app.php` maps it for the phone.
 *
 * ⚠️ WRITES GO THROUGH {@see command()} where the phone has a command — the
 * runner, and so the command's own validation, `TenantContext::actIn()`,
 * history and broadcasts. Where it has none (labels, spaces, note folders), a
 * tool resolves the row through a `visibleTo()` seam, calls
 * `TenantContext::actIn()` itself, and runs the service inside
 * {@see serviceCall()}. Reads go through the `visibleTo()` seams, never a hand-written scope.
 *
 * @package App\Mcp\Tools
 */
abstract class PijuTool extends Tool
{
    /** The longest list any tool returns. */
    protected const MAX_ROWS = 100;

    /**
     * ⚠️ AN ADMIN TOKEN SEES THE SYSTEM TOOLS AND NOTHING ELSE — no write, no URL
     * fetch beside text strangers control. {@see \App\Mcp\Tools\System\SystemTool}.
     */
    public function shouldRegister(): bool
    {
        return !\App\Mcp\Tools\System\SystemTool::adminToken(request()->user());
    }

    /**
     * @return Response|ResponseFactory
     */
    final public function handle(Request $request): Response|ResponseFactory
    {
        try {
            return $this->run($request, (int) $request->user()->getAuthIdentifier());
        } catch (QueryException $e) {
            if (($e->errorInfo[0] ?? null) !== '42501') {
                throw $e;
            }

            return Response::error(__('app.tenant_write_refused'));
        }
    }

    abstract protected function run(Request $request, int $actor): Response|ResponseFactory;

    /**
     * ⚠️ THE WEB FORM'S `ConvertEmptyStringsToNull`, WHICH THE RAW MCP BODY NEVER MEETS. An
     * empty string skips a `nullable|regex` rule and lands in the column as `''`, and
     * `TaskSpaceService::update()` reads `icon: ''` as a new face that uncovers (and deletes)
     * the picture. Call it before `validate()` on the nullable string keys a tool takes.
     *
     * @param array<int, string> $keys
     */
    protected static function blankToNull(Request $request, array $keys): void
    {
        $all = $request->all();

        foreach ($keys as $key) {
            if (($all[$key] ?? null) === '') {
                $request->merge([$key => null]);
            }
        }
    }

    /**
     * @param array<string, mixed> $data Never empty: structured content refuses `[]`.
     */
    protected function ok(array $data): ResponseFactory
    {
        return Response::structured($data);
    }

    /**
     * @param array<string, mixed> $args
     * @return array{status: string, data?: array<string, mixed>, error?: array<string, mixed>}
     */
    protected function runCommand(string $type, array $args, int $actor): array
    {
        return app(TaskCommandRunner::class)->run($type, $args, $actor);
    }

    /**
     * The command's data, or the refusal as a tool error.
     *
     * @param array<string, mixed> $args
     * @return array<string, mixed>|Response
     */
    protected function command(string $type, array $args, int $actor): array|Response
    {
        $out = $this->runCommand($type, $args, $actor);

        return $out['status'] === 'ok' ? $out['data'] : Response::error(self::refusal($out['error']));
    }

    /**
     * The runner's sentence, and for `invalid_args` the field messages after it.
     *
     * @param array<string, mixed> $error
     */
    protected static function refusal(array $error): string
    {
        return trim($error['message'] . ' ' . implode(' ', Arr::flatten($error['errors'] ?? [])));
    }

    /**
     * Runs a service call and answers its refusals as tool errors, as the phone
     * would hear them: the closure's own result when it passes.
     *
     * ⚠️ A role-less refusal in a real space reads "not found", never "no access":
     * the sentence must not confirm that a space the person cannot see exists.
     * With `spaceId` 0 (a new space, a shared label) there is nothing to hide.
     *
     * @return mixed A {@see Response} on refusal.
     */
    protected function serviceCall(Closure $call): mixed
    {
        try {
            return $call();
        } catch (TaskAccessDenied $denied) {
            return Response::error($denied->hadAnyRole || $denied->spaceId === 0 ? $denied->getMessage() : __('api.command_target_missing'));
        } catch (TaskRuleViolation $violation) {
            return Response::error($violation->getMessage());
        }
    }

    /**
     * Rows up to {@see MAX_ROWS}, and whether there were more. Pass one over.
     *
     * @param iterable<mixed> $rows
     * @return array{0: array<int, mixed>, 1: bool}
     */
    protected static function capped(iterable $rows, int $limit = self::MAX_ROWS): array
    {
        $rows = is_array($rows) ? $rows : iterator_to_array($rows, false);

        return [array_slice($rows, 0, $limit), count($rows) > $limit];
    }

    /**
     * The refusals `task.repeat` and `task.reminders` leave to their services,
     * asked before anything is written, or null.
     *
     * ⚠️ A `repeat` WITHOUT `frequency` IS REFUSED, not passed on: `task.repeat`
     * reads a missing frequency as "stop repeating".
     *
     * @param array<string, mixed> $all The tool's arguments.
     */
    protected function repeatOrRemindersRefusal(array $all): ?Response
    {
        if (is_array($all['repeat'] ?? null) && blank($all['repeat']['frequency'] ?? null)) {
            return Response::error(TaskRuleViolation::unknownFrequency()->getMessage());
        }

        if (!is_array($all['reminders'] ?? null)) {
            return null;
        }

        $checked = $this->serviceCall(fn () => app(\App\Services\TaskReminders::class)->normalise($all['reminders']));

        return $checked instanceof Response ? $checked : null;
    }

    /**
     * The schema both task writers share. The command still validates.
     *
     * @return array<string, mixed>
     */
    protected function taskFields(JsonSchema $schema): array
    {
        // Nullable throughout: on update an explicit null clears the field.
        return [
            'description' => $schema->string()->nullable()->description('Markdown.'),
            'priority' => $schema->string()->nullable()->enum(['low', 'medium', 'high', 'urgent']),
            'start_date' => $schema->string()->nullable()->description('YYYY-MM-DD'),
            'due_date' => $schema->string()->nullable()->description('YYYY-MM-DD'),
            'due_time' => $schema->string()->nullable()->description('HH:MM, needs due_date'),
            'duration_minutes' => $schema->integer()->nullable()->min(5)->max(1440),
            'assigned_to' => $schema->integer()->nullable()->description('A person id from get_space.'),
            'section_id' => $schema->integer()->nullable()->description('A section id from get_space.'),
            'reminders' => $schema->array()->max(5)->items($schema->object([
                'offset' => $schema->integer()->enum(\App\Services\TaskReminder::OFFSETS)->description('Minutes before the due time.'),
                'at' => $schema->string()->description('An ISO-8601 instant with its offset, e.g. 2026-10-06T09:00:00+02:00.'),
            ]))->description("The person's OWN reminders on this task, the whole set: each is {offset} or {at}, never both. [] clears them."),
            'repeat' => $schema->object([
                'frequency' => $schema->string()->enum(\App\Services\RecurrenceRule::FREQUENCIES)->required(),
                'interval' => $schema->integer()->min(1)->max(\App\Services\RecurrenceRule::MAX_INTERVAL)->description('Every N of them. Default 1.'),
                'weekdays' => $schema->string()->description('Weekly only: ISO days, "1,4" is Monday and Thursday.'),
                'mode' => $schema->string()->enum(\App\Services\RecurrenceRule::MODES)->description('on_schedule: the next appears on its date; after_completion (default): when this one is done.'),
                'ends_on' => $schema->string()->description('YYYY-MM-DD'),
                'max_occurrences' => $schema->integer()->min(1)->max(999),
            ])->nullable()->description('How the task repeats; null stops it repeating.'),
        ];
    }
}
