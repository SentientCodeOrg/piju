<?php

namespace App\Services;

use Exception;

/**
 * Thrown when a write would break one of the product's own invariants — the
 * rules the schema deliberately does not express.
 *
 * @package App\Services
 */
class TaskRuleViolation extends Exception
{
    /** A board in another workspace: the one edge nothing crosses. */
    public static function acrossWorkspaces(): self
    {
        return new self(__('app.link_other_workspace'));
    }

    /**
     * Sub-tasks nest, but not without end.
     *
     * ⚠️ The limit is not timidity — it is what makes every walk in
     * {@see \App\Services\TaskTree} bounded. Unlimited nesting is not a
     * feature anybody asks for by name; it is what you get by forgetting to
     * choose a number.
     *
     * @return self
     */
    public static function subtaskTooDeep(): self
    {
        return new self(__('app.subtask_too_deep', ['count' => \App\Services\TaskTree::MAX_DEPTH - 1]));
    }

    /**
     * A task cannot be made a child of its own descendant.
     *
     * ⚠️ The refusal reparenting cannot ship without. The result would be a
     * ring with no top-level task in it: invisible on every screen, belonging
     * to no space, and impossible to delete, because deleting its parent is
     * deleting itself.
     *
     * @return self
     */
    public static function parentWouldCycle(): self
    {
        return new self(__('app.parent_would_cycle'));
    }

    /**
     * ⚠️ THE MERGE REFUSALS BELOW ARE TRANSLATED, unlike their neighbours in
     * this file. `ResolvesTaskAccess::ruleBroken()` puts `getMessage()`
     * straight into the 422 the drawer displays, so every one of these is a
     * sentence a reader sees — and AGENTS.md makes `__()` mandatory for new
     * code. The untranslated factories above predate that and are left alone
     * here rather than swept in passing.
     *
     * A merge needs two tasks.
     *
     * ⚠️ Cheap to check and easy to send: the picker offers the task it is open
     * on nowhere, but the endpoint takes an id from a payload and nothing stops
     * a caller repeating the one in the URL. Absorbing yourself would repoint
     * every row to where it already is and then bin the result.
     *
     * @return self
     */
    public static function aTaskCannotAbsorbItself(): self
    {
        return new self(__('app.merge_error_itself'));
    }

    /**
     * Neither end of a merge may already be in the bin.
     *
     * ⚠️ A DELETED TASK IS A DECISION SOMEBODY ALREADY MADE, not a duplicate.
     * Merging into one would move a live thread inside a task no screen draws;
     * merging one in would take its contents back out without restoring it, and
     * leave the bin holding something that no longer matches what was deleted.
     *
     * @return self
     */
    public static function aBinnedTaskCannotBeMerged(): self
    {
        return new self(__('app.merge_error_binned'));
    }

    /**
     * A task cannot absorb its own parent or its own child.
     *
     * ⚠️ Both directions, and both are incoherent rather than merely awkward.
     * Absorbing an ancestor re-parents the survivor onto itself; absorbing a
     * descendant bins a task whose children are being moved onto the survivor
     * in the same breath.
     *
     * @return self
     */
    public static function relatedTasksCannotBeMerged(): self
    {
        return new self(__('app.merge_error_related'));
    }

    /**
     * Sub-tasks cannot follow their parent into a space it does not share.
     *
     * ⚠️ THE ONE CONDITIONAL LIMIT ON A MERGE, and it is the product's own
     * invariant rather than a new one: a sub-task lives in its parent's space,
     * so children cannot be re-parented onto a survivor that lives elsewhere.
     * Everything else about a cross-space merge is sound, so this fires only
     * when the absorbed task actually has children — and it names the move that
     * unblocks it, because "move it there first" is one control away.
     *
     * @return self
     */
    public static function subtasksCannotFollowAcrossSpaces(): self
    {
        return new self(__('app.merge_error_subtasks_across_spaces'));
    }

    /**
     * The absorbed task is filed on a space the actor may not write to.
     *
     * ⚠️ A RULE, NOT AN ACCESS REFUSAL, deliberately. The underlying failure IS
     * a TaskAccessDenied — {@see \App\Services\TaskSpaceLinkService::link()}
     * asserts editor on each space the survivor is about to join — but that
     * exception carries no role at all for a space the reader cannot see, and
     * `ResolvesTaskAccess::denied()` turns exactly that case into a 404. Somebody
     * who has just confirmed a merge would be told the task does not exist.
     *
     * ⚠️ AND IT DOES NOT NAME THE SPACE. The whole reason the reader is refused
     * is that they may not know it is there; saying which one would disclose it.
     *
     * @return self
     */
    public static function mergeNeedsEveryBoard(): self
    {
        return new self(__('app.merge_error_hidden_space'));
    }

    /**
     * The task at the other end of a dependency is no longer there.
     *
     * ⚠️ NOT relatedTasksCannotBeMerged(), which is what this used to borrow.
     * Both are caught by the merge's `redraw()` and counted the same way, so
     * the difference is only visible if one ever escapes — and being told "a
     * task cannot be merged with its own parent" about a task somebody simply
     * deleted sends the reader looking for a sub-task that does not exist.
     *
     * @return self
     */
    public static function aDependencyEndIsGone(): self
    {
        return new self(__('app.merge_error_dependency_gone'));
    }

    /**
     * The assignee is on the task because the task is theirs.
     *
     * ⚠️ Removing their follower row would leave them DRAWN on the task — the
     * people row lists the assignee whether or not that row exists — and
     * silently no longer told about it. The way to take somebody off is to
     * change who it is assigned to.
     *
     * @return self
     */
    public static function assigneeStaysOnTheTask(): self
    {
        return new self(__('app.assignee_stays_on_task'));
    }

    /**
     * A sub-task cannot repeat.
     *
     * A series of orphans hanging under a parent that does not itself repeat is
     * not something any screen could show sensibly, and it is not what anybody
     * means by "repeat this".
     *
     * @return self
     */
    public static function subtaskCannotRepeat(): self
    {
        return new self(__('app.subtask_cannot_repeat'));
    }

    /**
     * The task cannot be brought back out of the trash.
     *
     * ⚠️ One message for "no such task", "not deleted" and "already purged"
     * alike. Which of the three it was is a fact about a space the reader may
     * not be able to see, and saying so would answer a question the trash page
     * deliberately does not answer.
     *
     * @return self
     */
    public static function taskNotRecoverable(): self
    {
        return new self(__('app.task_not_recoverable'));
    }

    /**
     * The task cannot be deleted for good.
     *
     * ⚠️ ITS OWN SENTENCE, not {@see taskNotRecoverable()}. The two paths share
     * every check, so reusing that message was tempting — and it told a reader
     * who had just pressed "Delete permanently" that restoring had failed,
     * which is the opposite act. The refusal a screen shows has to name the
     * thing the reader asked for.
     *
     * ⚠️ Vague for the same reason as its sibling: one message for "no such
     * task", "not in the bin" and "held back" alike, because which of the
     * three it was is a fact about a space the reader may not be able to see.
     *
     * ⚠️ THE KEY LIVES IN THE `js` GROUP, which is where the trash screen reads
     * it from too. One sentence for the refusal and for the screen that shows
     * it, rather than a server copy that drifts from the client's.
     *
     * @return self
     */
    public static function taskNotPurgeable(): self
    {
        return new self(__('app.js.trash_cannot_purge'));
    }

    /**
     * The rule named a frequency this product does not have.
     *
     * @return self
     */
    public static function unknownFrequency(): self
    {
        return new self(__('app.repeat_unknown_frequency'));
    }

    /**
     * A task may only be grouped by a section of its own space.
     *
     * @return self
     */
    public static function sectionBelongsToAnotherSpace(): self
    {
        return new self(__('app.section_other_space'));
    }

    /**
     * A task may only be linked to an activity of the project its space is
     * linked to.
     *
     * ⚠️ The same sentence whether the activity does not exist, is deleted, or
     * belongs to another project. The activity's project may be one the reader
     * cannot open, and telling those cases apart would say so.
     *
     * @return self
     */
    public static function activityBelongsToAnotherProject(): self
    {
        return new self(__('app.activity_other_project'));
    }

    /**
     * A time entry has to be a possible amount of work on a possible day.
     *
     * ⚠️ Refused rather than clamped. A mistyped "800" for eight hours is the
     * error that silently doubles a grant claim, and a value quietly reduced to
     * the ceiling is one nobody notices was wrong.
     *
     * @param int $maxMinutes
     * @return self
     */
    public static function impossibleTimeEntry(int $maxMinutes): self
    {
        return new self(__('app.time_entry_impossible', ['max' => $maxMinutes]));
    }

    /**
     * ⚠️ ONE CLOCK PER PERSON, and the message names the way out. Two running
     * timers are two claims about the same hour of the same person's day —
     * the falsehood {@see \App\Services\TaskTimeService::MAX_MINUTES_PER_ENTRY}
     * exists to prevent at the other end. The database says so too, with a
     * unique key, which is the version a race cannot lose.
     *
     * @return self
     */
    public static function timerAlreadyRunning(): self
    {
        return new self(__('app.timer_already_running'));
    }

    /**
     * @return self
     */
    public static function noTimerRunning(): self
    {
        return new self(__('app.timer_none_running'));
    }

    /**
     * The clock the caller was looking at is not the one that is open.
     *
     * ⚠️ THE STALE-TAB REFUSAL, and it is a REFUSAL rather than a correction on
     * purpose. A tab left open on Tuesday's run holds that run's `started_at`
     * and a figure computed from it; pressed on Thursday, a stop that quietly
     * banked those minutes against whatever clock is open now would file the
     * wrong length on the wrong task and leave no trace that anything had been
     * substituted. Nothing is written and the open run is left exactly where it
     * was, so the cost of being wrong is one press and a reload.
     *
     * ⚠️ TRANSLATED, unlike the two timer refusals above it. Those predate the
     * rule; this is new code, and `ResolvesTaskAccess::ruleBroken()` puts
     * `getMessage()` straight into the 422 a reader is shown.
     *
     * @return self
     */
    public static function timerMoved(): self
    {
        return new self(__('app.run_stop_moved'));
    }

    /**
     * A clock cannot be paused twice.
     *
     * ⚠️ THE SAME SHAPE AS {@see timerAlreadyRunning()}, one state over: a
     * paused clock has already banked its elapsed into `accrued_seconds`, so a
     * second pause would either bank the same span twice or silently do
     * nothing while telling the reader it worked — neither is honest about
     * what the clock now reads. Reachable the same way its sibling is: two
     * presses a moment apart both pass a stale "is it paused" read.
     *
     * ⚠️ TRANSLATED, unlike the two untranslated timer refusals above — this is
     * new code, under the rule {@see timerMoved()} states.
     *
     * @return self
     */
    public static function timerAlreadyPaused(): self
    {
        return new self(__('app.run_pause_already_paused'));
    }

    /**
     * A clock cannot be resumed unless it is paused.
     *
     * ⚠️ THE OTHER HALF OF {@see timerAlreadyPaused()}. Resuming a clock that
     * is already running has no `paused_at` to clear and no accrued span this
     * resume would be continuing — there is nothing for the write to mean.
     *
     * @return self
     */
    public static function timerNotPaused(): self
    {
        return new self(__('app.run_resume_not_paused'));
    }

    /**
     * A parent and its sub-task live in the same space.
     *
     * @return self
     */
    public static function parentBelongsToAnotherSpace(): self
    {
        return new self(__('app.parent_other_space'));
    }

    /**
     * Label names are unique within their scope.
     *
     * The schema cannot express this: MySQL treats every NULL as distinct, so a
     * unique key on (space_id, name) would police per-space names while quietly
     * permitting duplicate org-wide ones.
     *
     * @param string $name
     * @return self
     */
    public static function duplicateLabel(string $name): self
    {
        return new self(__('app.label_name_taken', ['name' => $name]));
    }

    /**
     * A space cannot be left with nobody able to administer it.
     *
     * @return self
     */
    public static function wouldOrphanSpace(): self
    {
        return new self(__('app.space_would_have_no_owner'));
    }

    /**
     * A personal space is one person's, and stays that way.
     *
     * ⚠️ Adding a member, granting a team or widening the visibility would each
     * turn "my tasks" into a shared space WITHOUT RENAMING IT — the reader
     * would go on writing private notes into a space somebody else is reading.
     * Sharing is what an ordinary space is for; this one refuses.
     *
     * @return self
     */
    public static function personalSpaceIsNotShared(): self
    {
        return new self(__('app.personal_space_not_shared'));
    }

    /**
     * A personal space cannot be deleted.
     *
     * ⚠️ NOT TIDINESS — the unique key on `personal_user_id` counts a
     * soft-deleted row, so deleting one leaves the admin unable to have another:
     * every later `personalFor()` finds nothing, inserts, and hits the key. The
     * space is made on first use and answers "add to my tasks" everywhere, so
     * losing it is losing the only destination those acts have.
     *
     * @return self
     */
    public static function personalSpaceCannotBeDeleted(): self
    {
        return new self(__('app.personal_space_cannot_delete'));
    }

    /**
     * The personal space is already in the rail, above the pins.
     *
     * ⚠️ Refused in the service and not merely hidden in the header: a button
     * nobody drew is still an endpoint anybody can post to, and a pin row for
     * the personal space would draw it a second time — once as itself, once as
     * somebody's shortcut.
     *
     * @return self
     */
    public static function personalSpaceIsAlreadyInTheRail(): self
    {
        return new self(__('app.personal_space_already_in_rail'));
    }

    /**
     * The rail is a short list by nature.
     *
     * Past a dozen it is a second spaces page with worse typography, and the
     * thing the pins were meant to shorten is long again.
     *
     * @param int $limit
     * @return self
     */
    public static function railIsFull(int $limit): self
    {
        return new self(__('app.rail_full', ['count' => $limit]));
    }

    /**
     * A thirteenth live pin on My tasks (dev-docs/2026-10-12-simpler-surface-features.md D4).
     *
     * @param int $limit
     * @return self
     */
    public static function pinLimitReached(int $limit): self
    {
        return new self(__('app.pin_limit_reached', ['count' => $limit]));
    }

    /**
     * A snooze must end after the reader's today: one ending today hides
     * nothing and would still clear the task's pin.
     *
     * ponytail: the closest existing sentence; a `snooze_not_ahead` key ("Pick a day after today.") reads better.
     *
     * @return self
     */
    public static function snoozeNotAhead(): self
    {
        return new self(__('app.js.snooze_not_ahead'));
    }

    /**
     * A field belongs to one space, and answers to it belong to that space's
     * tasks.
     *
     * ⚠️ Also the check that stops a field id from another space being answered
     * through a task the actor CAN edit — the one way a stale page or a crafted
     * request could write across the boundary access is decided on.
     *
     * @return self
     */
    public static function fieldBelongsToAnotherSpace(): self
    {
        return new self(__('app.field_other_space'));
    }

    /**
     * A note may only be filed in a folder of its own space.
     *
     * ⚠️ THE SAME SENTENCE the section and field refusals use, and for the same
     * reason: the id in the request came from a picker built out of THIS
     * space's folders, so anything else is a crafted request trying to write
     * across the boundary access is decided on.
     *
     * @return self
     */
    public static function folderBelongsToAnotherSpace(): self
    {
        return new self(__('app.folder_other_space'));
    }

    /**
     * A folder with no name is a heading with nothing on it.
     *
     * @return self
     */
    public static function folderNeedsAName(): self
    {
        return new self(__('app.folder_needs_a_name'));
    }

    /**
     * A space with no name is a blank row in the rail and in every picker,
     * unnameable from anywhere but its own settings.
     *
     * @return self
     */
    public static function spaceNeedsAName(): self
    {
        return new self(__('app.space_needs_a_name'));
    }

    /**
     * Folder names are unique within their space.
     *
     * ⚠️ Two shelves with the same name in one space are two headings a reader
     * cannot tell apart, and a note filed under "the" one of them.
     *
     * @param string $name
     * @return self
     */
    public static function duplicateFolder(string $name): self
    {
        return new self(__('app.folder_name_taken', ['name' => $name]));
    }

    /**
     * Past {@see \App\Models\NoteFolder::MAX_DEPTH} levels, the moved
     * subtree counted (D4 of dev-docs/2026-10-02-notes-bigger-items.md).
     *
     * @return self
     */
    public static function folderTooDeep(): self
    {
        return new self(__('app.js.folder_depth_limit'));
    }

    /**
     * A folder moved into itself or one of its own subfolders.
     *
     * @return self
     */
    public static function folderCycle(): self
    {
        return new self(__('app.folder_move_into_itself'));
    }

    /**
     * Field names are unique within their space.
     *
     * @param string $name
     * @return self
     */
    public static function duplicateField(string $name): self
    {
        return new self(__('app.field_name_taken', ['name' => $name]));
    }

    /**
     * A field with no name is a column with no heading.
     *
     * @return self
     */
    public static function fieldNeedsAName(): self
    {
        return new self(__('app.field_needs_a_name'));
    }

    /**
     * The definition named a type this product cannot store, validate or draw.
     *
     * @return self
     */
    public static function unknownFieldType(): self
    {
        return new self(__('app.field_unknown_type'));
    }

    /**
     * The one-click add named a starting point this product does not offer.
     *
     * Reached only from a stale settings page, so it says what to do rather
     * than what went wrong.
     *
     * @return self
     */
    public static function unknownFieldTemplate(): self
    {
        return new self(__('app.field_template_gone'));
    }

    /**
     * A space may have one field from each starting point.
     *
     * ⚠️ Enforced here rather than as a unique key. "One Status per space" is
     * the rule anybody means; a unique index on (space_id, template_key) would
     * also have to explain why MySQL lets any number of NULLs through, and it
     * would say errno 1062 instead of this sentence.
     *
     * @param string $name What the space already calls it — which may not be
     *        what the template calls it, because it is renameable the moment
     *        it exists.
     * @return self
     */
    public static function templateAlreadyOnBoard(string $name): self
    {
        return new self(__('app.field_template_already', ['name' => $name]));
    }

    /**
     * Applying structure onto a board that already has vocabulary would merge
     * silently — refused rather than half-overwritten.
     *
     * @return self
     */
    public static function spaceAlreadyHasStructure(): self
    {
        return new self(__('app.space_already_structured'));
    }

    /**
     * Personal boards refuse duplicate and "save as template".
     *
     * @return self
     */
    public static function personalSpaceCannotSeedStructure(): self
    {
        return new self(__('app.personal_space_cannot_seed'));
    }

    /**
     * Demo boards refuse duplicate and "save as template".
     *
     * @return self
     */
    public static function demoSpaceCannotSeedStructure(): self
    {
        return new self(__('app.demo_space_cannot_seed'));
    }

    /**
     * A template from another workspace must never seed a board here.
     *
     * @return self
     */
    public static function templateFromAnotherWorkspace(): self
    {
        return new self(__('app.template_other_workspace'));
    }

    /**
     * Rename / delete of a template is creator or workspace admin.
     *
     * @return self
     */
    public static function cannotManageTemplate(): self
    {
        return new self(__('app.template_cannot_manage'));
    }

    /**
     * A workspace keeps at most this many note templates (D3).
     *
     * @param int $limit
     * @return self
     */
    public static function tooManyNoteTemplates(int $limit): self
    {
        return new self(__('app.note_templates_too_many', ['count' => $limit]));
    }

    /**
     * ⚠️ Refused rather than coerced. Storing 0 for "3 apples" invents an
     * answer nobody gave, and every reader downstream believes it.
     *
     * @param string $name
     * @param string $type
     * @return self
     */
    public static function fieldValueWrongType(string $name, string $type): self
    {
        return new self(__('app.js.field_takes_type', [
            'name' => $name,
            // ⚠️ THE `js` GROUP AGAIN, for the type word — the same group
            // the sentence itself lives in, so a miss on either half falls
            // back to its own key rather than to English silently mixed
            // into another locale. {@see TaskFieldService::normalise()}'s
            // callers for the real type ids this is handed.
            'type' => __('app.js.field_type_' . $type),
        ]));
    }

    /**
     * A select may only hold one of the choices it offers.
     *
     * @param string $name
     * @return self
     */
    public static function fieldChoiceNotOffered(string $name): self
    {
        return new self(__('app.js.field_choice_not_offered', ['name' => $name]));
    }

    /**
     * A dropdown with nothing in it is a control that cannot be used.
     *
     * @return self
     */
    public static function selectNeedsChoices(): self
    {
        return new self(__('app.select_needs_choices'));
    }

    /**
     * @param int $limit
     * @return self
     */
    public static function tooManyChoices(int $limit): self
    {
        return new self(__('app.select_too_many_choices', ['count' => $limit]));
    }

    /**
     * Every field is a column in the list and a control in the drawer.
     *
     * @param int $limit
     * @return self
     */
    public static function tooManyFields(int $limit): self
    {
        return new self(__('app.space_too_many_fields', ['count' => $limit]));
    }

    /**
     * The request named a kind of task this product does not have.
     *
     * @return self
     */
    public static function unknownTaskType(): self
    {
        return new self(__('app.task_unknown_type'));
    }

    /**
     * Only an approval is approved.
     *
     * ⚠️ Not a formality: `approval_status` on an ordinary task would show up
     * nowhere — no screen draws it — so it would be a decision recorded where
     * nobody can read it.
     *
     * @return self
     */
    public static function notAnApproval(): self
    {
        return new self(__('app.approval_not_an_approval'));
    }

    /**
     * The request named an outcome an approval cannot have.
     *
     * @return self
     */
    public static function unknownApprovalOutcome(): self
    {
        return new self(__('app.approval_unknown_outcome'));
    }

    /**
     * A bulk call named an act this endpoint does not have.
     *
     * @return self
     */
    public static function unknownBulkAction(): self
    {
        return new self(__('app.bulk_unknown_action'));
    }

    /**
     * More tasks in one call than this endpoint will take.
     *
     * ⚠️ Not timidity: a selection comes from one screen's rows, so this sits
     * above anything a reader can pick by hand. It is here so a crafted payload
     * cannot turn one request into a timeout that leaves half of it applied.
     *
     * @param int $limit
     * @return self
     */
    public static function tooManyAtOnce(int $limit): self
    {
        return new self(__('app.bulk_too_many', ['max' => $limit]));
    }

    /**
     * A task cannot wait for itself.
     *
     * @return self
     */
    public static function dependsOnItself(): self
    {
        return new self(__('app.depend_on_itself'));
    }

    /**
     * Adding this link would make a ring of tasks each waiting for the next.
     *
     * ⚠️ The refusal dependencies cannot ship without, and it is the same
     * failure {@see self::parentWouldCycle()} names one layer down. A ring is
     * work that can never start: every task in it is blocked, none of them can
     * be finished to release the others, and no screen can say why — it would
     * have to draw a chain with no beginning.
     *
     * @return self
     */
    public static function dependencyWouldCycle(): self
    {
        return new self(__('app.depend_would_cycle'));
    }

    /**
     * The two tasks are in different spaces.
     *
     * ⚠️ Same rule as sections, labels and custom fields: a dependency is part
     * of how ONE space plans its work. Across spaces it would be a link the
     * reader can see from one side and not the other — and a blocker on a
     * private space would state, by existing, that a task they cannot open is
     * in their way.
     *
     * @return self
     */
    public static function dependencyCrossesBoards(): self
    {
        return new self(__('app.depend_cross_space'));
    }

    /**
     * More links on one task than this product will keep.
     *
     * ⚠️ Not timidity: every completion walks a task's dependents to see what
     * it releases, and every drawer draws them. It is here so one task cannot
     * become a fan-out nothing can render or traverse.
     *
     * @param int $limit
     * @return self
     */
    public static function tooManyDependencies(int $limit): self
    {
        return new self(__('app.depend_too_many', ['max' => $limit]));
    }

    /**
     * A task has to be in at least one space.
     *
     * ⚠️ Counted over the LISTED memberships only. An inherited row — a
     * sub-task carried along by a parent it was not linked with — is not a home
     * and cannot be the last one standing: removing the parent removes it too,
     * which would leave the sub-task on nothing.
     *
     * ⚠️ This is not tidiness. `tasks.space_id` is NOT NULL and every read in
     * the product is scoped by a space; a task in no space is a row nothing can
     * find, nobody can open and no screen can offer to delete. Removing work is
     * what the bin is for, and it says so.
     *
     * @return self
     */
    public static function aTaskNeedsABoard(): self
    {
        return new self(__('app.task_needs_a_space'));
    }

    /**
     * The home space cannot simply be removed.
     *
     * ⚠️ The home is `tasks.space_id`, which is NOT NULL and is the single
     * answer five other things need — the activity link, the personal space,
     * inline label creation, the restore path and every one-line summary that
     * names "the space". Taking it away without naming a successor would leave
     * that column pointing at a space the task is no longer on.
     *
     * Not a dead end: naming another space as home first is one call, and the
     * drawer's row menu offers it.
     *
     * @return self
     */
    public static function homeBoardNeedsASuccessor(): self
    {
        return new self(__('app.home_needs_successor'));
    }

    /**
     * A task cannot be made home in a space it is not on.
     *
     * @return self
     */
    public static function homeBoardMustBeLinked(): self
    {
        return new self(__('app.home_must_be_linked'));
    }

    /**
     * A new home would carry a sub-task the actor may not edit onto it.
     *
     * ⚠️ A RULE, NOT AN ACCESS REFUSAL, and it names no space — the same
     * reasoning as {@see mergeNeedsEveryBoard()}: the reader may not know the
     * sub-task's board exists.
     *
     * @return self
     */
    public static function subtreeNeedsEveryBoard(): self
    {
        return new self(__('app.home_error_hidden_subtask'));
    }

    /**
     * A saved view with no name is a row in the picker nobody can aim at.
     *
     * @return self
     */
    public static function savedViewNeedsAName(): self
    {
        return new self(__('app.saved_view_needs_a_name'));
    }

    /**
     * The request named a screen a saved arrangement cannot be about.
     *
     * ⚠️ Reached only from a stale page or a crafted payload: the control posts
     * the view the reader is looking at. Refused rather than defaulted to the
     * board, because a saved view that opens a screen somebody did not save is
     * worse than one that was not saved at all.
     *
     * @return self
     */
    public static function savedViewNeedsAScreen(): self
    {
        return new self(__('app.saved_view_needs_a_screen'));
    }

    /**
     * More named views on one board than the picker can usefully draw.
     *
     * ⚠️ The ceiling is here because this is an endpoint any signed-in admin
     * can post to in a loop, not because anybody will reach it by hand.
     *
     * @param int $limit
     * @return self
     */
    public static function tooManySavedViews(int $limit): self
    {
        return new self(__('app.saved_view_too_many', ['count' => $limit]));
    }

    /**
     * A second saved view under a name this reader already uses here.
     *
     * ⚠️ Refused rather than overwritten: the picker sorts by name, so two
     * rows under one name are indistinguishable, and silently replacing the
     * old arrangement would destroy something the reader cannot see from the
     * name box. The row's own Update button is the deliberate way to repoint
     * a name.
     *
     * @param string $name
     * @return self
     */
    public static function savedViewNameTaken(string $name): self
    {
        return new self(__('app.saved_view_name_taken', ['name' => $name]));
    }

    /**
     * A My Tasks view posted without a workload it is about.
     *
     * ⚠️ Reached only from a stale page or a crafted payload — the control
     * posts the scope on screen. Refused rather than defaulted to "all", for
     * the reason an unknown screen is: a saved view that opens a workload
     * nobody chose is worse than one that was not saved at all.
     *
     * @return self
     */
    public static function savedViewNeedsAScope(): self
    {
        return new self(__('app.saved_view_needs_a_scope'));
    }

    /**
     * The dependencies table is not there yet.
     *
     * ⚠️ A REFUSAL, NOT A FATAL AND NOT A SILENCE. The three instances do not
     * run the same migrations at the same moment, so between a deploy and its
     * `migrate` every read of this table degrades to "no links" — the panel
     * simply does not draw. A WRITE cannot degrade the same way: pretending a
     * link was drawn when there is nowhere to put it is the one answer a reader
     * would act on and be wrong about.
     *
     * @return self
     */
    public static function dependenciesUnavailable(): self
    {
        return new self(__('app.dependencies_unavailable'));
    }

    /**
     * A drop named a neighbour that is not in the list it landed in.
     *
     * ⚠️ A REFUSAL, NEVER A FALL BACK TO THE END OF THE LIST. Phase 3 stage 5
     * of `dev-docs/proposals/2026-08-31-tasks-full-offline-plan.md` lets a drag
     * say "after X, before Y" instead of "at index 3", and an `after_id` is a
     * number anybody can put in a payload — so it is checked against the group
     * the row is landing in exactly as a `space_id` is checked against the
     * boards the task draws on. Placing the card somewhere nobody asked for and
     * answering 200 is the failure this whole stage exists to remove.
     *
     * ⚠️ THE SENTENCE SAYS "RELOAD", because the honest reason a real client
     * gets here is a stale page: the neighbour was archived, deleted, moved to
     * another section or dragged away by somebody else between the draw and the
     * drop.
     *
     * @return self
     */
    public static function dropNeighbourIsNotHere(): self
    {
        return new self(__('app.drop_neighbour_not_here'));
    }

    /**
     * A drop named two neighbours that are no longer in that order.
     *
     * ⚠️ SEPARATE FROM {@see dropNeighbourIsNotHere()} BECAUSE THE READER'S FIX
     * IS THE SAME BUT THE CAUSE IS NOT. Both rows are still on the list; the
     * page simply drew them the other way round, which means somebody has
     * reordered the list since. Refused rather than quietly reinterpreted:
     * "after X" and "before Y" contradict each other here, and picking one of
     * them is guessing which half of a stale page to believe.
     *
     * @return self
     */
    public static function dropNeighboursAreOutOfOrder(): self
    {
        return new self(__('app.drop_neighbours_out_of_order'));
    }

    /**
     * A drop named an end of the group AND a neighbour in it.
     *
     * ⚠️ THE TWO ARE CHECKABLE AGAINST DIFFERENT THINGS, which is why this is a
     * refusal rather than a precedence rule. A neighbour is verified against
     * the group's membership and can be found stale; an anchor names an end
     * that always exists and can never be wrong. Honouring one would mean
     * silently discarding a claim the caller made — and if the discarded one
     * was the pair, a stale drop would land unchecked, which is the whole thing
     * neighbours were introduced to prevent.
     *
     * No client sends both, so this can only fire on a bug in one.
     *
     * @return self
     */
    public static function dropSaysTwoThings(): self
    {
        return new self(__('app.drop_says_two_things'));
    }

    /**
     * A drop said nothing at all about where it landed.
     *
     * ⚠️ THIS USED TO BE IMPOSSIBLE RATHER THAN REFUSED, and the difference is
     * stage 3.6. A drop that named no neighbour and no end fell back to an
     * absolute index, so there was always SOMEWHERE to put the row. With the
     * index retired there is not, and the honest answer is to refuse — the
     * alternative is choosing a place the caller did not ask for, which is the
     * silent misplacement the whole neighbour contract exists to end.
     *
     * Unreachable over HTTP: MoveTaskRequest and ReparentRequest both require a
     * pair or an anchor. This is for an internal caller that forgot.
     *
     * @return self
     */
    public static function dropNamesNoPlace(): self
    {
        return new self(__('app.drop_names_no_place'));
    }

    /**
     * A role on a board goes to somebody in the board's own workspace.
     *
     * ⚠️ THE REFUSAL THAT WAS MISSING ENTIRELY. `MemberRequest` validates
     * `admin_id` with `exists:users,id` — every account in the product — and
     * the rules run BEFORE the controller, so before `findSpaceOr404()` has
     * moved the workspace to the board's. Nothing downstream looked either:
     * the membership row lands in the right tenant naming a person from
     * another one, and they can then read the board.
     *
     * @return self
     */
    public static function memberBelongsToAnotherWorkspace(): self
    {
        return new self(__('app.member_other_workspace'));
    }

    /**
     * A team granted on a board is one of that board's own workspace's.
     *
     * ⚠️ WORSE THAN THE ONE ABOVE, because the picker cannot be blamed. Reads
     * span every membership, so `exists:teams,id` is satisfied by a team from
     * the other workspace — and a grant is a roster, not a person: everybody
     * in it reads the board, and everybody added to it later does too.
     *
     * @return self
     */
    public static function teamBelongsToAnotherWorkspace(): self
    {
        return new self(__('app.team_other_workspace'));
    }

    /**
     * A board's face is one emoji, or nothing.
     *
     * ⚠️ THE COLUMN IS 32 BYTES AND THAT IS NOT THE RULE. A ZWJ sequence can
     * spend most of them on one picture, so the rule counts graphemes — see
     * {@see \App\Services\SpaceEmoji}, which is where the check lives.
     *
     * @return self
     */
    public static function notASingleEmoji(): self
    {
        return new self(__('app.emoji_not_one'));
    }

    /**
     * A team's roster is drawn from its own workspace.
     *
     * @return self
     */
    public static function rosterBelongsToAnotherWorkspace(): self
    {
        return new self(__('app.roster_other_workspace'));
    }

    /** Teams need people, and a personal workspace never has any. */
    public static function personalWorkspaceNoTeams(): self
    {
        return new self(__('app.personal_workspace_no_teams'));
    }

    /**
     * The workspace's plan is out of teams.
     *
     * ⚠️ THE LIMIT IS THE PLAN'S, SO THE SENTENCE NAMES IT. A refusal reading
     * only "you cannot do that" sends an admin to look for a permission
     * problem, which is the one thing this is not: the person asking is
     * allowed, the workspace has simply used what it bought — and the
     * remedy is a tab away.
     *
     * ⚠️ `null` NEVER REACHES HERE, and the signature says so. It means the
     * plan has no ceiling — {@see \App\Support\Tenancy\Plans::roomFor()} —
     * so an unlimited workspace never gets this far. A nullable parameter
     * would be inviting a message that names a limit of nothing.
     *
     * ⚠️ AND `0` IS ITS OWN SENTENCE. The individual plan allows no teams at
     * all, which is not "you have used them up" — it is "this plan does not
     * have them", and sending somebody to archive a team they cannot have is
     * the sort of advice that reads as the product being broken.
     *
     * @param int $max Teams the current plan allows. Never null.
     * @return self
     */
    public static function planAllowsNoMoreTeams(int $max): self
    {
        return new self(__(
            $max === 0 ? 'app.plan_teams_none' : 'app.plan_teams_exhausted',
            ['max' => $max]
        ));
    }

    /**
     * The workspace's plan is out of seats.
     *
     * ⚠️ A SEAT IS TAKEN BY JOINING A TEAM, not by joining the workspace —
     * AGENTS.md's definition, and the reason this is thrown from
     * {@see \App\Services\TaskTeamService::addMember()} rather than from the
     * invitation. Somebody may be invited, accept, hold the tenant role and
     * cost nothing until the moment they are put on a roster.
     *
     * ⚠️ `null` NEVER REACHES HERE either: both paid plans have unlimited
     * seats, because the price is per person.
     *
     * @param int $max Seats the current plan allows. Never null.
     * @return self
     */
    public static function planAllowsNoMoreSeats(int $max): self
    {
        return new self(__('app.plan_seats_exhausted', ['max' => $max]));
    }

    public static function cannotTransferWithDependency(string $otherTitle): self
    {
        return new self(__('app.transfer_blocked_by_dependency', ['title' => $otherTitle]));
    }

    public static function transferOnlyFromPersonal(): self
    {
        return new self(__('app.transfer_only_from_personal'));
    }

    public static function transferTargetNotPersonal(): self
    {
        return new self(__('app.transfer_target_not_personal'));
    }

    /**
     * A person may not set more than {@see \App\Models\TaskReminder::MAX_PER_PERSON}
     * reminders of their own on one task — see
     * dev-docs/2026-09-25-multiple-task-reminders.md, "Decided by default" §1.
     *
     * @return self
     */
    public static function tooManyReminders(): self
    {
        return new self(__('app.reminder_too_many', ['max' => \App\Models\TaskReminder::MAX_PER_PERSON]));
    }

    /** Two reminders on the same task asking for the same offset or instant. */
    public static function duplicateReminder(): self
    {
        return new self(__('app.reminder_duplicate'));
    }

    /** An `at` reminder that is not a real ISO-8601 instant, or too far out. */
    public static function badReminderInstant(): self
    {
        return new self(__('app.reminder_bad_instant'));
    }

    /**
     * Files on a personal note: a comment's files are the task's files and
     * would show in everybody's Attachments block.
     *
     * @return self
     */
    public static function aPersonalNoteHasNoFiles(): self
    {
        return new self(__('app.personal_note_no_files'));
    }

    /**
     * A personal note is not part of the thread, so it has no top to be held at.
     *
     * @return self
     */
    public static function aPersonalNoteCannotBePinned(): self
    {
        return new self(__('app.personal_note_no_pin'));
    }

    /**
     * A retry token that already made a note of the other kind: it is a new
     * post, not a retry, and answering it with the old row would leak or lose it.
     *
     * @return self
     */
    public static function aTokenNamesTheOtherKind(): self
    {
        return new self(__('app.personal_note_token_kind'));
    }
}
