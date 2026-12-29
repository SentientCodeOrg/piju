<?php

namespace App\Http\Requests;

use App\Http\Requests\FormRequest;
use App\Services\TaskService;
use Illuminate\Validation\Rule;

/**
 * Indenting a task under another, or promoting it back to the top.
 *
 * `parent_task_id` is `present` and nullable: an explicit null is how a task is
 * promoted, so the field being ABSENT and the field being null have to be
 * different things. Without `present`, a payload that forgot the key would be
 * read as "promote this to top level" — which is a destructive answer to a
 * question nobody asked.
 *
 * `section_id` is `sometimes` and only means anything on a promotion, and the
 * rule has to stay `sometimes` because ABSENT and null are different answers.
 * Dragging a sub-task out of its parent and into a section's group NAMES a
 * section — and names null when the group is the unsectioned bucket — so the
 * task lands where it was dropped. The indent and outdent BUTTONS name none,
 * and a promotion that names none inherits the FORMER PARENT's section: a task
 * outdented out of one in "In progress" becomes its sibling, and a sibling of a
 * task in "In progress" belongs there rather than at the top of the board in
 * the unsectioned bucket. A `nullable` rule with no `sometimes` would collapse
 * both cases into one null and take that distinction away.
 *
 * `position` is `sometimes` for the same shape of reason: a DRAG has a slot in
 * mind — the reader dropped the row between two particular siblings — and the
 * indent/outdent buttons have none, so absent means "append to the new group",
 * which is what those buttons have always meant. There is no meaningful null
 * here (a drag always knows its index), but a null that does arrive is read as
 * absent rather than refused, because the two say the same thing: no slot
 * named. The service clamps an index past the end, so no upper bound is
 * enforced here.
 *
 * `after_id` and `before_id` are the stage 5 wire — the siblings the row now
 * sits between in the group it is ARRIVING in. A list drag can reparent and
 * reorder in one gesture, so `list-dnd.js` posts them here as well as to
 * `/move`. They are `nullable` and never required: a null `after_id` means the
 * head of that group and a null `before_id` its tail, and a client running
 * JavaScript a service worker cached before this deploy sends neither and is
 * still answered by `position`. See MoveTaskRequest for why that has to keep
 * working.
 *
 * Everything else is the service's job. It refuses a parent in another space,
 * a parent that is the task itself or one of its descendants, a section
 * belonging to another space, and a move that would nest deeper than
 * TaskTree::MAX_DEPTH — none of which a validation rule can see.
 *
 * @package App\Http\Requests
 */
class ReparentRequest extends FormRequest
{
    /**
     * @return array<string, mixed>
     */
    public function rules(): array
    {
        return [
            'parent_task_id' => ['present', 'nullable', 'integer'],
            'section_id' => ['sometimes', 'nullable', 'integer'],
            // Numbers here and nothing more; whether either is a sibling of the
            // group the row is landing in is the service's answer. See
            // MoveTaskRequest.
            'after_id' => ['sometimes', 'nullable', 'integer'],
            'before_id' => ['sometimes', 'nullable', 'integer'],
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
            // Which board the indent or outdent happened on. See
            // MoveTaskRequest for why it is only a number here.
            'space_id' => ['sometimes', 'nullable', 'integer'],
        ];
    }
}
