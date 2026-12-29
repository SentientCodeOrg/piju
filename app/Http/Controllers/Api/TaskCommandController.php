<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Services\Api\TaskCommandRegistry;
use App\Services\Api\TaskCommandRunner;
use App\Services\Api\TempIdMap;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;

/**
 * Applies a batch of task commands queued by the offline outbox, one at a time.
 *
 * ⚠️ THE BATCH ANSWERS 200 EVEN WHEN A COMMAND FAILED. The transport
 * succeeded — the request reached the server and was fully handled — and
 * each command carries its own outcome in `results[].status`. A 4xx for the
 * whole batch would tell the client that commands which DID apply had not:
 * the outbox would read a 4xx as "this write was refused" and drop every
 * entry in the batch, including the ones this endpoint already committed.
 *
 * ⚠️ AND THE BATCH IS NOT WRAPPED IN A TRANSACTION. Two reasons, both worth
 * keeping:
 *   1. Rolling the whole batch back on one bad command means the client
 *      retries the identical batch for ever, and the bad command blocks
 *      every write queued behind it — exactly the head-of-line stall the
 *      outbox exists to avoid.
 *   2. On PostgreSQL one failed statement aborts the surrounding transaction
 *      (SQLSTATE 25P02), so every command after the failure would die with
 *      "current transaction is aborted" instead of answering with its own
 *      outcome — which would defeat the point of a per-command result at all.
 * The individual `TaskService` methods still transact internally; that is
 * the level a single write actually needs atomicity at.
 *
 * ⚠️ STOPPING AT THE FIRST FAILURE, RATHER THAN APPLYING THE REST, is the
 * other half of the same design. It is the rule the outbox itself already
 * follows client-side — drain in order, stop at the head — so there is one
 * rule shared by both ends instead of two that could disagree.
 *
 * ⚠️ AND A COMMAND CANNOT YET REFER TO ONE EARLIER IN ITS OWN BATCH. A task's
 * id is minted by the database, so `[task.create, task.complete of that task]`
 * is not expressible here — the second command has nothing to name. The web's
 * outbox does not need it (it drains in order, one request at a time, and has
 * the id before it queues the next write), but a phone building a task and
 * ticking it while offline will: that wants a temp-id map, or `task_id`
 * accepting the `client_token` the create already carries. Recorded rather
 * than half-built, because a client that assumed it worked would silently
 * complete the wrong row.
 *
 * Exception mapping lives in {@see \App\Services\Api\TaskCommandRunner}.
 *
 * @package App\Http\Controllers\Api
 */
class TaskCommandController extends Controller
{
    /**
     * Upper bound on commands per batch.
     *
     * ⚠️ NOT ARBITRARY. It bounds one request to roughly what the outbox
     * queues between sync attempts, keeps a single dispatch loop inside a
     * normal request timeout even when every command in it hits the
     * database, and keeps one client's backlog from starving another
     * request queued behind it on the same worker.
     */
    private const MAX_COMMANDS = 50;

    /**
     * @param TaskCommandRegistry $registry
     * @param TaskCommandRunner $runner
     */
    public function __construct(private readonly TaskCommandRegistry $registry, private readonly TaskCommandRunner $runner)
    {
    }

    /**
     * Validate the envelope, then dispatch each command in order.
     *
     * @param Request $request
     * @return JsonResponse
     */
    public function store(Request $request): JsonResponse
    {
        // A failure here is a 422 for the whole batch — thrown as a
        // ValidationException and rendered by the framework's own handler,
        // which `shouldRenderJsonWhen()` in bootstrap/app.php already turns
        // into JSON for every api/* route. It is a client bug (a malformed
        // envelope, not a malformed command) and no individual command can be
        // identified to blame it on, so there is no per-command result to
        // build here — unlike everything after this line.
        $validated = $request->validate([
            'commands' => ['required', 'array', 'min:1', 'max:' . self::MAX_COMMANDS],
            'commands.*.id' => ['required', 'string', 'max:64'],
            'commands.*.type' => ['required', 'string', 'max:64'],
            'commands.*.args' => ['sometimes', 'array'],
            // ⚠️ THE `not_regex` IS WHAT MAKES A REFERENCE UNAMBIGUOUS, and
            // it is a load-bearing rule rather than tidiness. TempIdMap
            // decides that a numeric value is a real id and any other string
            // is a temp reference. If a client could mint `temp_id: "12"`,
            // then `task_id: "12"` would mean task 12 in one batch and the
            // newly created task in another, and the wrong row would be
            // silently completed. Refusing the digits-only name here is what
            // lets that test be exact instead of a guess.
            // ⚠️ `min:1` IS BELT AND BRACES, AND SAYING SO IS THE POINT.
            // The empty string satisfies every other rule here — it is a
            // string, it is under 64 characters, and /^[0-9]+$/ needs at
            // least one digit so `not_regex` passes it. What actually stops
            // it today is a global middleware this file cannot see:
            // ConvertEmptyStringsToNull turns "" into null before validation
            // runs, and `string` then rejects the null. That is real but
            // remote — skipping that middleware for `api/*` is a common and
            // reasonable thing to do to a JSON API, and the day somebody does
            // it, "" becomes a bindable, referable name whose own refusal
            // renders as a sentence with a hole in it. This rule states the
            // requirement where the requirement lives.
            //
            // Measured, not assumed: removing `min:1` leaves the suite green,
            // because the middleware is doing the work. It is kept anyway,
            // and the comment says which line is load-bearing today.
            'commands.*.temp_id' => ['sometimes', 'string', 'min:1', 'max:64', 'not_regex:' . TempIdMap::REAL_ID],
        ], [
            // Laravel's own default for `max` on an array reads "must not
            // have more than :max items" — accurate but not a translated
            // sentence, and this is the one envelope rule a client is likely
            // to hit in the ordinary course of draining a large backlog
            // rather than by sending a malformed request.
            'commands.max' => __('api.batch_too_many'),
        ]);

        $commands = $validated['commands'];

        // The id is how the client matches a result back to its own queue
        // entry; two commands sharing one make the answer unreadable, so this
        // is checked before anything is dispatched rather than discovered
        // command-by-command.
        $ids = array_column($commands, 'id');
        if (count($ids) !== count(array_unique($ids))) {
            return response()->json([
                'success' => false,
                'error' => __('api.batch_duplicate_id'),
            ], 422);
        }

        // ⚠️ A `temp_id` MUST BE UNIQUE WITHIN THE BATCH FOR THE SAME REASON
        // AN `id` MUST BE. Two creates minting the same name make every later
        // reference to it ambiguous, and TempIdMap would simply keep the last
        // binding — so the commands that named it would act on one of the two
        // new tasks arbitrarily. Checked here, with the envelope, rather than
        // discovered when the second bind silently overwrites the first.
        $declared = array_values(array_filter(array_column($commands, 'temp_id'), 'is_string'));
        if (count($declared) !== count(array_unique($declared))) {
            return response()->json([
                'success' => false,
                'error' => __('api.batch_duplicate_temp_id'),
            ], 422);
        }

        // ⚠️ NAMING A COMMAND FOR LATER REQUIRES THAT COMMAND TO BE STABLE
        // UNDER REPLAY, AND `client_token` IS HOW ONE DECLARES THAT IT IS.
        // This batch is not transactional, so a failure halfway is retried
        // WHOLE by the outbox and every command before the failure runs
        // again. A create carrying a client_token answers the retry with the
        // SAME task (the global unique index on tasks.client_token, see
        // TaskService::insert()), so the temp id binds to the same row both
        // times. A create WITHOUT one makes a second, genuine task on the
        // retry — and the temp id would then bind to the duplicate, so the
        // `task.complete` queued behind it would tick the new row and leave
        // the reader looking at two tasks, one done and one not. That is
        // exactly the "silently complete the wrong row" this feature was
        // deferred rather than half-built to avoid, so it is refused at the
        // envelope where it is loud, not left as a hazard in a docblock.
        foreach ($commands as $command) {
            if (!isset($command['temp_id'])) {
                continue;
            }

            // An unrecognised type is refused per-command by the dispatch
            // loop below, with the type echoed back. Answering it here with a
            // whole-batch 4xx instead would tell the client that the commands
            // around it had failed too — see TaskCommandRegistry::knows().
            if (!$this->registry->knows($command['type'])) {
                continue;
            }

            // ⚠️ ONLY A COMMAND THAT CREATES A TASK MAY BE NAMED. Every
            // `task.*` handler returns a `task_id`, so before this check any
            // of them would bind — and the `client_token` requirement below,
            // whose entire purpose is to make a named command stable under
            // replay, was being satisfied by eight commands that strip
            // `client_token` in their own rules() and never read it. The gate
            // passed while providing nothing. Refusing the name outright is
            // the honest form: there is no reason to name a `task.complete`,
            // because whatever it completed already had a real id.
            if (!$this->registry->mints($command['type'])) {
                return response()->json([
                    'success' => false,
                    'error' => __('api.batch_temp_id_not_minting', [
                        'temp_id' => $command['temp_id'],
                        'type' => $command['type'],
                    ]),
                ], 422);
            }

            $token = $command['args']['client_token'] ?? null;

            if (!is_string($token) || trim($token) === '') {
                return response()->json([
                    'success' => false,
                    'error' => __('api.batch_temp_id_needs_token', ['temp_id' => $command['temp_id']]),
                ], 422);
            }
        }

        $actorId = (int) Auth::id();
        $tempIds = new TempIdMap($declared);
        $results = [];
        $stopped = false;

        foreach ($commands as $command) {
            if ($stopped) {
                $results[] = [
                    'id' => $command['id'],
                    'type' => $command['type'],
                    'status' => 'skipped',
                ];

                continue;
            }

            $outcome = $this->runner->run($command['type'], $command['args'] ?? [], $actorId, $tempIds);

            if ($outcome['status'] === 'error') {
                $results[] = ['id' => $command['id'], 'type' => $command['type']] + $outcome;
                $stopped = true;

                continue;
            }

            $data = $outcome['data'];

            // ⚠️ THE BINDING IS READ FROM THE HANDLER'S RESULT, AND THE
            // REPLAY GUARANTEE IS NOT THIS LINE'S TO KEEP. What makes a
            // retried batch land on the SAME task is the dedup inside
            // TaskService::insert() against the global unique index on
            // `tasks.client_token`; by the time `data['task_id']` exists
            // it is already the original row's id. All this line has to
            // do is not invent an id of its own and not cache one across
            // requests — which is why the map is constructed per request
            // a few lines above and thrown away with it.
            //
            // The envelope has already refused a `temp_id` on any command
            // whose handler does not mint, so reaching here with one set
            // means this was a create.
            if (isset($command['temp_id']) && isset($data['task_id'])) {
                $tempIds->bind((string) $command['temp_id'], (int) $data['task_id']);
            }

            $result = [
                'id' => $command['id'],
                'type' => $command['type'],
                'status' => 'ok',
                'data' => $data,
            ];

            // Echoed back so the binding is legible in the response
            // itself: a client reading its own queue entry sees the name
            // it minted next to the id the server gave it, without
            // having to remember which of its commands carried which.
            if (isset($command['temp_id'])) {
                $result['temp_id'] = $command['temp_id'];
            }

            $results[] = $result;
        }

        return response()->json(['success' => true, 'results' => $results]);
    }
}
