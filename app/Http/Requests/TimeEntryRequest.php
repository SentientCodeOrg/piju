<?php

namespace App\Http\Requests;

use App\Http\Requests\FormRequest;
use App\Services\TaskTimeService;

/**
 * Logging time against a task.
 *
 * ⚠️ `minutes`, NOT HOURS, and an integer. "1.5 hours" and "90 minutes" agree
 * until somebody logs 20 minutes and a decimal column stores 0.33 — after which
 * three of those do not make an hour. The form converts; the wire does not.
 *
 * ⚠️ The ceiling is here AND in the service. This one gives the reader a
 * sentence; the service's is the invariant, and it is the one that holds when
 * the caller is not this form.
 *
 * @package App\Http\Requests
 */
class TimeEntryRequest extends FormRequest
{
    /**
     * @return array<string, mixed>
     */
    public function rules(): array
    {
        return self::fields() + [
            // Absent means "mine". Whether the actor may file for somebody else
            // is the service's decision, not a validation rule — it depends on
            // the space.
            // ⚠️ THE INPUT KEY STAYS `admin_id` WHILE THE COLUMN IS `user_id`,
            // and the asymmetry is deliberate. `web/offline/offline.ts` stores queued request
            // bodies VERBATIM and replays them after the network returns, so a
            // write queued before this rename deployed arrives after it with the
            // old key. The wire name is a contract with a queue that outlives a
            // deploy; only the column moved.
            //
            // ⚠️ AND THE RULE ITSELF HAD BEEN RENAMED TO `user_id` ANYWAY,
            // which is what made the sentence above contradict itself. Every
            // browser file still posts `admin_id` — seven call sites, none
            // sending `user_id` — so the validator rejected, or `validated()`
            // dropped, the one key the request actually carried. Whatever the
            // column is called, THIS name is the one on the wire.
            'admin_id' => ['nullable', 'integer', 'exists:users,id'],
            // ⚠️ NO `exists:` RULE, UNLIKE `admin_id` ABOVE, AND THAT IS THE
            // POINT. Whether the id names one of THIS reader's own blocks is an
            // ownership question, and answering it here would turn a stale chip
            // into a 422 that loses the minutes — {@see TaskTimeService::log()}
            // stores null for a block that is not theirs instead. It would also
            // be a second read of a young table on a validation pass. All this
            // rule says is "a whole number or nothing".
            'block_id' => ['nullable', 'integer'],
            // ⚠️ WHICH CLOCK THE CALLER THOUGHT IT WAS STOPPING, and only
            // `/tasks/timer/stop` reads it. One admin has at most one open run,
            // so the start IS the run's identity — a tab left open on last
            // Tuesday holds that start and a figure computed from it, and
            // without this the stop banks the stale figure against whatever run
            // is open now. {@see TaskTimeService::stopRun()} refuses a mismatch.
            //
            // ⚠️ `string` AND NOT `date`, deliberately. A `date` rule would
            // answer an unparseable value with a validation message about a
            // field the reader never typed; the service compares the INSTANT and
            // refuses in the words this feature already has for a clock that
            // moved. The length cap is only to keep an absurd body out of a
            // Carbon parse.
            //
            // ⚠️ AND `logTime()` READS IT NOWHERE. That endpoint files a figure
            // somebody typed and passes `null` for provenance explicitly, so
            // nothing here lets a caller forge a stopwatch it never ran.
            'started_at' => ['nullable', 'string', 'max:64'],
        ];
    }

    /**
     * The entry's own fields, for `task.log_time`
     * ({@see \App\Services\Api\Commands\LogTaskTime}) to validate the same
     * bounds rather than a second copy of them — `HomeCardsRequest::stackRules()`'s
     * shape.
     *
     * @return array<string, mixed>
     */
    public static function fields(): array
    {
        return [
            'minutes' => ['required', 'integer', 'min:1', 'max:' . TaskTimeService::MAX_MINUTES_PER_ENTRY],
            // The day the work HAPPENED, which is not the day it was typed in:
            // people log Friday on Monday, and a grant claim in the wrong week
            // is wrong in the way that matters.
            'entry_date' => ['required', 'date_format:Y-m-d'],
            'note' => ['nullable', 'string', 'max:255'],
            // The client's idempotency key for ONE log or stop attempt, read by
            // both `logTime()` and `stopTimer()` — a hand-typed entry and a
            // timer stop are the two genuine client-initiated creates
            // TaskTimeService::write() makes; see its docblock. Absent on
            // every caller that existed before this shipped.
            'client_token' => ['nullable', 'string', 'max:64'],
        ];
    }

    /**
     * @return array<string, string>
     */
    public function messages(): array
    {
        return [
            'minutes.min' => __('app.time_must_be_positive'),
            'minutes.max' => __('app.time_too_long'),
            'entry_date.date_format' => __('app.time_needs_a_date'),
        ];
    }
}
