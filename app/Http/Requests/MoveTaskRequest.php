<?php

namespace App\Http\Requests;

use App\Http\Requests\FormRequest;
use App\Services\TaskService;
use Illuminate\Validation\Rule;

/**
 * Dragging a card. Always a POST — a state-changing GET is exempt from CSRF
 * before the except-array is even consulted, so it would be a one-click
 * GET-CSRF whatever that list says.
 *
 * ⚠️ ONE WAY TO SAY WHERE IT LANDED, AND IT IS A CLAIM RATHER THAN AN INDEX.
 * `after_id` and `before_id` name the rows the card now sits between; `at`
 * names an end of the group for a caller with no neighbour to point at. That
 * is the only shape of drop still TRUE when it arrives late — a queued write
 * replayed after somebody else has reordered the list is REFUSED, where an
 * absolute index would have been applied silently over whatever had moved.
 *
 * ⚠️ `position` USED TO BE ACCEPTED HERE AND IS NOT ANY MORE, retired at stage
 * 3.6 of `dev-docs/proposals/2026-08-31-tasks-full-offline-plan.md`. It was
 * kept for a reader on a page `public/sw.js` had cached before a deploy, still
 * running the old JavaScript — a population this product does not have, having
 * never been released. It cost a whole-group renumber and a group lock on every
 * drag to serve nobody, so it went while going was free.
 *
 * @package App\Http\Requests
 */
class MoveTaskRequest extends FormRequest
{
    /**
     * @return array<string, mixed>
     */
    public function rules(): array
    {
        return [
            'section_id' => ['nullable', 'integer'],
            // ⚠️ STILL REQUIRED, BUT ONLY WHEN NOTHING ELSE SAYS WHERE. A
            // cached client sends this and nothing else, so it cannot become
            // optional outright — and a client that sends neighbours has no
            // index to send, so it cannot stay unconditionally required
            // either. `required_without_all` reads an explicit null as absent,
            // which is what a client that means "the head of the group" sends
            // for `after_id`.
            // ⚠️ ACCEPTED, NO LONGER AUTHORITATIVE, AND ON ITS WAY OUT. Nothing
            // reads it to decide where a row landed any more; it is written
            // beside the rank so the column stays truthful until step 4 drops
            // it. A request carrying ONLY this is refused — see `at` below.
            // ⚠️ NULLABLE AND NEVER REQUIRED — null is MEANINGFUL here, and is
            // not the same as absent only in that both are accepted: a null
            // `after_id` is the head of the group and a null `before_id` is its
            // tail. Which is why neither can be `required_with` the other.
            //
            // ⚠️ AND VALIDATED AS A NUMBER AND NOTHING MORE, exactly like
            // `space_id` below. Whether the row is in the group the card is
            // landing in is TaskService::placeBetweenNeighbours()'s answer: a
            // neighbour id is a number anybody can put in a payload, and a
            // rule here can only see its shape.
            'after_id' => ['nullable', 'integer'],
            'before_id' => ['nullable', 'integer'],
            // ⚠️ AN END OF THE GROUP, FOR A DROP THAT HAS NO NEIGHBOUR TO NAME.
            // Two callers mean "append" and cannot see the rows they are
            // appending after — the collapsed-heading promotion and the section
            // picker. They used to say it as an index (`position: count`, or a
            // magic 100000); an absence could not carry it, because in the
            // neighbour contract a null already means "no row on that side" and
            // `{after_id: null, before_id: null}` therefore means an EMPTY
            // group, which wants a different rank from an append.
            //
            // ⚠️ CONSTRAINED TO THE TWO WORDS RATHER THAN ANY STRING, unlike
            // every id above. The ids are numbers a rule can only shape-check
            // because the service has to verify them against the group anyway;
            // an anchor names an end that always exists, so there is nothing
            // downstream to catch a third word and it has to be refused here.
            // ⚠️ REQUIRED UNLESS A NEIGHBOUR IS NAMED, which is what retires the
            // index. `required_without_all` reads an explicit null as ABSENT,
            // and that is exactly the semantics wanted here: `after_id: null`
            // means "nothing above me", so a payload carrying only nulls has
            // named no place at all and must say which end it meant. A bare
            // `position` no longer answers the question — there is nothing left
            // to renumber a group with.
            'at' => ['required_without_all:after_id,before_id', Rule::in([TaskService::AT_START, TaskService::AT_END])],
            // ⚠️ WHICH BOARD THE DROP HAPPENED ON. A task can be on several
            // and sits in a different section, at a different place, on each,
            // so a drag has to say which arrangement it rearranged. Absent
            // means the task's home board, which is what every caller meant
            // before a task could be anywhere else — and what a client that
            // has not been updated still means.
            //
            // ⚠️ VALIDATED AS A NUMBER AND NOTHING MORE. Whether the task is
            // actually on that board, and whether the actor may write there, is
            // TaskService::resolveMoveSpace()'s answer: a `space_id` in a
            // payload is a number anybody can change, so it cannot be trusted
            // by the shape of the request alone.
            'space_id' => ['nullable', 'integer'],
        ];
    }
}
