<?php

namespace App\Services\Mine;

use App\Models\Task;
use App\Services\TaskAccessService;
use Illuminate\Support\Carbon;

/**
 * One task, weighing what `/mine` actually draws for it — not what
 * `MyTaskQuery::tasks()` eager-loads.
 *
 * dev-docs/2026-09-09-pijuapp-my-tasks.md §2 measured today's row at ~2.4 kB:
 * `MyTaskQuery::tasks()` (app/Services/MyTaskQuery.php:124) eager-loads
 * `space`, `parent`, `labels`, `assignee`, `creator`, and the WHOLE of each is
 * serialised into the Blade payload. §2.1 point 1 is "ship only what a card or
 * a list row actually draws" — read off
 * resources/views/app/partials/card.blade.php,
 * resources/views/app/partials/list-row.blade.php and
 * resources/views/app/partials/board.blade.php, never off the model.
 *
 * ⚠️ ONE CUT BEYOND "FEWER FIELDS", FORCED BY THE BUDGET, NOT TASTE — A
 * SECOND ONE THAT USED TO LIVE HERE (2-3 CHARACTER FIELD NAMES, `t`, `sp`,
 * `lb`…) DOES NOT ANY MORE. dev-docs/2026-09-09-pijuapp-my-tasks.md's stage
 * 0b revision moved the budget's second half onto
 * {@see MineWire::PAGE_SIZE} instead: a stated ceiling on how many rows a
 * response ever carries, the same shape {@see \App\Services\SpaceFileLister}
 * already uses for files. A field name repeats on every row and an
 * abbreviation only ever saved a few bytes per row per key; a ceiling caps
 * the ROW COUNT itself, which is where the real cost was — see
 * `MineWire::PAGE_SIZE`'s own docblock for the measurement. So this row's own
 * keys are the same readable names as its constructor's properties
 * (`title`, `spaceId`, `labelIds`, `assignedTo`, …) — every consumer
 * downstream (React, tests, a person reading a captured payload) reads them
 * without a legend, and there is no abbreviation left for a later "cleanup"
 * to silently undo:
 *
 *   1. THE SPACE, THE LABELS AND THE ASSIGNEE ARE ALL IDS, NOT OBJECTS. §2.1
 *      says "a space name, an assignee disc and label ids" — plural "ids" is
 *      the tell, and the row applies the same rule to the space name that
 *      wording asks for by name: `spaceId` is the only fact the row states
 *      about which board a task is on. A client resolves the NAME from the
 *      common `space` key (the reader's own board — see
 *      {@see MineWire::commonProps()}) when `spaceId` matches it, else from
 *      the common `spaces` catalogue — every board the reader can see,
 *      already shipped for the filter panel, COMPLETED with any board a kept
 *      row names that visibility alone would have missed (the "add this to
 *      my list" flow; {@see MineWire::completeSpaces()}) — the same "ids
 *      into a dictionary already on the wire" trade labels and the assignee
 *      make, applied
 *      once more rather than carved out as its own exception. A task
 *      carries two labels on average here and this page's whole label
 *      catalogue is already shipped once, for the filter panel (`labels`,
 *      common to every view) — repeating {id,name,color} per label per row
 *      would print the same handful of labels hundreds of times. The
 *      assignee gets the same treatment through a small per-payload `people`
 *      dictionary {@see MineWire::peopleFor()}, because a workspace has far
 *      fewer people than tasks assigned to them.
 *   2. FIELDS THAT AGREE WITH THE COMMON CASE ARE LEFT OUT OF THE ROW.
 *      `toArray()` omits a field whenever it equals the value a reader would
 *      assume anyway — `kind` absent means an ordinary task, `priority`
 *      absent means medium, `done` absent means not done, and so on. A client
 *      reads a missing key exactly as it reads the omitted default; see the
 *      per-field comments on `toArray()` for the one exception, `canEdit`,
 *      which is left out on FALSE rather than on true, because a
 *      write-affordance flag must fail closed on a client bug that misses a
 *      key, never fail open.
 *
 * Dates are shipped as plain `Y-m-d`/`H:i` strings, not a pre-rendered
 * "Saturday" — {@see \App\Services\DueLabel} is what the CURRENT card spends
 * to say that, in the SERVER's locale, and a client that re-renders this on
 * the reader's own clock (the same `readerNow` every other surface on this
 * page already reads) should do that formatting itself rather than replay a
 * string PHP already baked.
 *
 * ⚠️ `rank` IS CARRIED, REVISED FROM AN EARLIER DRAFT OF THIS DOCBLOCK THAT
 * SAID THE OPPOSITE. `card.blade.php:107` and `list-row.blade.php:169` both
 * emit `data-rank="{{ $task->rankOnBoard() }}"` UNCONDITIONALLY, as the
 * sort-tie-break `resort.js` reads after a drag — dropping it here was an
 * adversarial review's finding, not a re-measurement that made it safe.
 * `rankOnBoard()` reads an attribute `MyTaskQuery::tasks()` already
 * projects (`Task::scopeInSpace()`'s `link_rank`, the same one Blade already
 * calls this method for), so carrying it costs no second query.
 *
 * ⚠️ AND SO ARE `createdAt`/`updatedAt`/`completedAt`/`createdBy` —
 * {@see \App\Services\TaskSort::MINE_OPTIONS} offers Created, Modified,
 * Completed and Creator orders on top of {@see \App\Services\TaskSort::OPTIONS},
 * and none of the four had a field on this row to re-sort by after a local
 * edit. NOT `TaskSort::facts()`'s whole bundle — that is a resort.js-only
 * optimisation MineWire's own docblock already excludes from a calendar chip
 * for the same reason it does not belong here: a `title-key` and a
 * space/workspace name repeated a second way is bytes a client can compute
 * once for itself from the fields already on the row. Only the four RAW
 * facts nothing else on the wire states: the three timestamps, ISO 8601 (the
 * same format {@see \App\Services\DataExport} and every other wire timestamp
 * in this codebase already uses — plain strings, like every other date here,
 * for a client's own clock to compare or format), and the creator's id,
 * resolved against the SAME `people` dictionary the assignee already
 * resolves against — {@see \App\Services\MineWire::peopleFor()} now walks
 * both relations for exactly this reason.
 *
 * ⚠️ `overdue` IS THE ONE EXCEPTION TO "DATES ARE SHIPPED PLAIN, NOT
 * FINISHED" ABOVE, AND DELIBERATELY SO — dev-docs/2026-09-09-pijuapp-my-tasks.md
 * §2's follow-up. The board card, the list row, the sub-task row, the Gantt
 * cell and the timeline bar all draw `$task->isOverdue()`
 * ({@see \App\Models\Task::isOverdue()}), which compared `due_date` against
 * `Carbon::today()` — the SERVER's day, `APP_TIMEZONE`, the STORAGE zone —
 * until that method was given the reader's day as a required argument.
 * AGENTS.md is explicit that a person's day is asked of
 * {@see \App\Contracts\HostClock}, never read off the process clock, so a
 * client computing "overdue" itself — from `dueDate` and its OWN clock, or
 * worse, the browser's — would be a SECOND, and for a reader outside the
 * server's zone a DIFFERENT, opinion: `TaskController.php`'s own pattern for
 * exactly this shape (`when_label`, `size_label`, `pinned` — "a browser
 * deriving them is a second opinion") is a server-finished answer, never raw
 * ingredients for the client to guess from. So `overdue` here asks the SAME
 * question `Task::isOverdue()` does, of the READER's own "today" instead of
 * the server's — {@see self::fromTask()}'s `$readerToday` parameter, built
 * once per view by {@see \App\Services\MineWire::rowContext()} from
 * `readerNow` (itself `HostClock::nowFor()`, common to every view) — so a
 * task's colour on the wire is the same colour it would be on the SAME
 * reader's Blade page, never the server's. It asks it by CALLING that method
 * rather than by restating it: see {@see self::fromTask()}'s own note on the
 * round where the restatement drifted.
 *
 * ⚠️ `context` IS THE ONE FIELD ON THIS ROW THAT IS A FINISHED SENTENCE, NOT
 * AN ID — stage 3's fix round, N11/L20. Every other cross-reference above
 * (`spaceId`, `labelIds`, `assignedTo`, `createdBy`) is deliberately an id
 * into a dictionary already on the wire, per point 1 of this docblock — and
 * the FIRST draft of this field followed that rule too, shipping `spaceId`
 * alone on the theory a client already has everything it needs (`spaceId ===`
 * the common `space` key's own id) to print the same sentence
 * `Space::contextLabel()` would. **That theory is what shipped the defect.**
 * `board.blade.php:88-95` calls `contextLabel()` unconditionally for every
 * card `/mine` draws — own section, assigned column, no exception — with its
 * own comment on why: *"a board where some cards are labelled and some are
 * not reads as 'these came from somewhere, those came from nowhere', and the
 * eye has to learn the rule before it can trust either."* The React board
 * (`BoardHost.tsx`) read `spaceId` and printed the OTHER board's name when
 * present, nothing when not — which silently drops the label on exactly the
 * reader's OWN cards, the one place `contextLabel()` has anything to say
 * (`__('app.personal_task')`). Confirmed on the running app: card 526,
 * "Testing", on the reader's own board, carried no context at all where
 * Blade prints "Personal task" under its title.
 *
 * ⚠️ NOT REIMPLEMENTED ON THE CLIENT, ON PURPOSE, EVEN THOUGH EVERY OTHER
 * FIELD ON THIS ROW IS. `Space::contextLabel()`'s own docblock is explicit
 * that it is "ONE ANSWER FOR FOUR SCREENS" and answered "AGAINST THE READER,
 * not merely against the column" — {@see \App\Services\MineWire::completeSpaces()}'s
 * own docblock already refused to bake this into the SHARED `spaces`
 * catalogue for exactly this reason, because `list-row.blade.php` wants a
 * THIRD, different answer for the identical board (no badge at all) and a
 * single baked string cannot serve both. That refusal does not extend to a
 * PER-ROW, PER-VIEW field: this one is resolved for the board's own rows
 * only (see the `$withContext` parameter on
 * {@see \App\Services\MineWire::rowsFor()}), so it never contaminates the
 * catalogue list's own, different rule.
 *
 * ⚠️ BOARD ONLY, NOT SHIPPED ON `list`/`timeline` — a deliberate omission, not
 * an oversight, and the reason is the wire budget, not architecture. `list`
 * at 1,000 cards clears {@see \App\Services\MineWire::PAGE_SIZE}'s own 163 kB
 * budget by 24.72% today, the tightest margin of any view
 * ({@see \App\Services\MineWire::PAGE_SIZE}'s own docblock has the full
 * table) — a resolved sentence repeated on every one of 1,000 rows is not a
 * cost this field should spend on a view that would never draw it anyway
 * (`list-row.blade.php`'s own rule is "no badge at all", cited above).
 * `boardProps()` is the only caller that asks for it.
 *
 * @package App\Services\Mine
 */
final class TaskWireRow
{
    private function __construct(
        public readonly int $id,
        public readonly string $title,
        public readonly string $kind,
        public readonly bool $done,
        public readonly bool $overdue,
        public readonly string $priority,
        public readonly ?string $dueDate,
        public readonly ?string $dueTime,
        public readonly ?string $startDate,
        public readonly int $spaceId,
        public readonly ?int $sectionId,
        /** @var array<int, int> */
        public readonly array $labelIds,
        public readonly ?int $assignedTo,
        public readonly int $boardCount,
        /**
         * Board the Task visibility column names when it is NOT `spaceId`
         * (multi-homed onto a shared board while still homed on personal).
         * Null means "use `spaceId`" — the ordinary case.
         */
        public readonly ?int $visibilitySpaceId,
        public readonly int $subtasksCount,
        public readonly int $completedSubtasksCount,
        public readonly ?string $approvalStatus,
        public readonly ?string $sourceLink,
        public readonly bool $canEdit,
        public readonly ?string $workspaceName,
        public readonly ?string $context,
        public readonly ?string $dueDateDisplay,
        public readonly ?string $rank,
        public readonly ?string $createdAt,
        public readonly ?string $updatedAt,
        public readonly ?string $completedAt,
        public readonly ?int $createdBy,
        /** @var array<int, int> */
        public readonly array $collaboratorIds = [],
        /**
         * The reader's OWN labels on this task — `mine_label_task`, resolved
         * against the `mineLabels` vocabulary rather than `labels`.
         *
         * ⚠️ BESIDE `labelIds`, NEVER INSTEAD OF IT. A row wears the union:
         * its board's labels, which every member of that board sees, and the
         * reader's personal ones, which nobody else does. See
         * dev-docs/2026-09-13-pijuapp-my-tasks-belongs-to-the-person.md §8.
         *
         * @var array<int, int>
         */
        public readonly array $mineLabelIds = [],
    ) {
    }

    /**
     * @param Task $task Expects `labels` and `assignee` eager-loaded —
     *        both of which MyTaskQuery::tasks() and MyTasksController's own
     *        descendantsOf() already load for every row this class ever
     *        sees. A lazy touch here is a query per row, which is the
     *        mistake §2 measured this page NOT to be making.
     * @param bool $canEdit Resolved by the caller against `editableSpaceIds`
     *        — one answer per space, not per task; see
     *        MyTasksController::editableSpaces().
     * @param int $adminId Who is reading. Still unused BY THIS METHOD — stage
     *        3's `context` (N11/L20, see the class docblock) is the field
     *        this parameter's own comment used to anticipate, and it does
     *        need `$adminId`, but the CALLER resolves it
     *        (`$task->space?->contextLabel($adminId)`, gated by
     *        `$withContext` — see {@see \App\Services\MineWire::rowFor()})
     *        and hands the finished string down, the same pattern
     *        `$workspaceName` already used rather than this method reaching
     *        into `$task->space` a second, inconsistent way. Kept regardless:
     *        the NEXT fact this row states about the reader rather than the
     *        task may yet be the one that uses it directly.
     * @param string|null $workspaceName Resolved by the caller from the
     *        common `workspaces` map against `$task->tenant_id` — null (and
     *        therefore omitted) whenever `workspaceColumn` is off, i.e. the
     *        reader has only the one workspace to begin with.
     * @param Carbon|null $readerToday The READER's own day, START OF DAY —
     *        {@see \App\Services\MineWire::rowContext()} builds it once from
     *        `readerNow` (`HostClock::nowFor()`), never `Carbon::today()`.
     *        Null fails CLOSED: with no reader day to ask, `overdue` is never
     *        true rather than falling back to guessing from the process
     *        clock — see the class docblock.
     * @param string|null $context `Space::contextLabel($adminId)`'s own
     *        answer, resolved by the caller — null on every call BUT
     *        `MineWire::boardProps()`'s, see the class docblock's own
     *        paragraph on why this is the one row fact deliberately NOT
     *        shipped to every view.
     * @param array<int, int> $mineLabelIds The reader's own personal labels
     *        on this task, resolved by the caller from
     *        {@see \App\Services\Mine\MineVocabulary::personalLabelsFor()}'s
     *        one-query-per-page map — `mine_label_task` has no Eloquent
     *        relation to reach from here, and one per row would be a query
     *        per row.
     * @param bool $collaboratorsIncludeReader Whether the reader's own disc
     *        belongs in the collaborators column of THIS surface. False on
     *        `/mine`, where every row is already the reader's own work and
     *        {@see \App\Services\TaskSort::COLLABORATORS} means "other
     *        people"; true on a board, where a column that hid your own
     *        following of a card would hide the one row you most need to
     *        spot. {@see \App\Services\Board\BoardWireData::for()} is where
     *        the board says so, and the drawer
     *        ({@see \App\Http\Controllers\TaskController::peopleFor()})
     *        has always listed the reader.
     */
    public static function fromTask(
        Task $task,
        bool $canEdit,
        int $adminId,
        ?string $workspaceName,
        ?Carbon $readerToday = null,
        ?string $context = null,
        bool $withDueDateDisplay = false,
        array $mineLabelIds = [],
        bool $collaboratorsIncludeReader = false
    ): self {
        return new self(
            id: (int) $task->id,
            title: (string) $task->title,
            kind: $task->kind(),
            done: $task->completed_at !== null,
            // ⚠️ Task::isOverdue() ITSELF NOW, NOT A COPY OF IT — and the copy
            // is what shipped the defect. This restated the model's three-part
            // test so it could put `$readerToday` where `Carbon::today()` was,
            // and in doing so kept `lt()`: an INSTANT comparison, with a
            // zone-CARRYING reader midnight on one side and a zone-naive
            // `date:Y-m-d` cast on the other. Measured for a task due TODAY —
            // UTC false, Europe/Rome false, Pacific/Auckland false,
            // America/New_York TRUE, America/Los_Angeles TRUE: every task due
            // today shipped `overdue` to every reader west of UTC, and
            // MineCard.tsx painted `tasks-chip--overdue` beside chip text
            // reading "Today". The model compares `'Y-m-d'` strings now
            // ({@see \App\Models\Task::isOverdue()}, and
            // {@see \App\Services\PublishedBoard::factsFor()} before it), so
            // there is ONE implementation of "is this late" again and the
            // React row cannot drift from the Blade page beside it.
            //
            // ⚠️ THE NULL GUARD STAYS, AND IT IS THIS ROW'S OWN. `isOverdue()`
            // requires a day rather than defaulting to one, so with no reader
            // day to ask this row FAILS CLOSED — never true — instead of
            // guessing from the process clock. See `$readerToday`'s note above.
            overdue: $readerToday !== null && $task->isOverdue($readerToday),
            priority: (string) ($task->priority ?? 'medium'),
            dueDate: $task->due_date?->format('Y-m-d'),
            // ⚠️ `d/m/Y`, HARDCODED, BECAUSE `card.blade.php:335` HARDCODES IT.
            // The board's due chip says a weekday — "Tomorrow", "Monday" — and
            // puts the exact date on the title, which `card.blade.php:330-332`
            // calls "where you look when the weekday is not enough". React was
            // putting the raw `Y-m-d` there, so a chip reading "Tomorrow"
            // offered `2026-09-11` where Blade offers `11/09/2026` — a tooltip
            // failing at its one job. Measured on both hosts before this was
            // written.
            //
            // ⚠️ AND IT IS NOT `App\Support\Formatter`, DELIBERATELY. That
            // class formats against the reader's own `system_date_format`, and
            // the Blade card does NOT use it — the partial spells `d/m/Y` out.
            // Reaching for the setting here would be an improvement nobody
            // asked for, on one tooltip, while every other card on the product
            // kept the hardcoded one. Parity first; if that hardcoding is
            // itself wrong it is wrong for Blade and React together, and it is
            // a product decision rather than a port's to take.
            //
            // ⚠️ BOARD ONLY, like `context` beside it. The LIST's due chip is
            // `date-field.blade.php`, not this card, and that partial sets its
            // own title to the raw `Y-m-d` on purpose — checked on both running
            // hosts, where Blade and React agree exactly. A row that draws no
            // such tooltip does not pay for the field.
            dueDateDisplay: $withDueDateDisplay ? $task->due_date?->format('d/m/Y') : null,
            dueTime: $task->due_time ? Carbon::parse($task->due_time)->format('H:i') : null,
            startDate: $task->start_date?->format('Y-m-d'),
            spaceId: $spaceId = self::shownSpaceIdFor($task, $adminId),
            sectionId: $task->link_section_id === null ? null : (int) $task->link_section_id,
            labelIds: $task->labels->map(fn ($label): int => (int) $label->id)->all(),
            assignedTo: $task->assigned_to === null ? null : (int) $task->assigned_to,
            boardCount: (int) ($task->board_count ?? 1),
            // ⚠️ ONLY WHEN IT DIFFERS FROM `spaceId`. {@see Task::visibilitySpace()}
            // — a task homed on personal but also on Marketing must name
            // Marketing in the Task visibility column; shipping that id here
            // lets the client resolve it against `spaces` without a second
            // catalogue. Absent means "ask `spaceId`", the ordinary case.
            visibilitySpaceId: self::visibilitySpaceIdFor($task, $adminId, $spaceId),
            subtasksCount: (int) ($task->subtasks_count ?? 0),
            completedSubtasksCount: (int) ($task->completed_subtasks_count ?? 0),
            approvalStatus: $task->isApproval() ? $task->approval_status : null,
            sourceLink: $task->sourceLink(),
            canEdit: $canEdit,
            workspaceName: $workspaceName === '' ? null : $workspaceName,
            context: $context,
            rank: $task->rankOnBoard(),
            createdAt: $task->created_at?->toIso8601String(),
            updatedAt: $task->updated_at?->toIso8601String(),
            completedAt: $task->completed_at?->toIso8601String(),
            createdBy: $task->created_by === null ? null : (int) $task->created_by,
            collaboratorIds: self::collaboratorIdsFor(
                $task,
                $collaboratorsIncludeReader ? null : $adminId
            ),
            mineLabelIds: array_values(array_map('intval', $mineLabelIds)),
        );
    }

    /**
     * Who ELSE is on this task — the followers, minus the assignee, who has a
     * column of their own.
     *
     * ⚠️ AND MINUS THE READER ON `/mine` ALONE. `$excludeAdminId` is the
     * reader's id on a surface where every row is already their own work, and
     * null on a board, where the column answers "who is on this card" and
     * leaving the reader out would answer it wrongly. See fromTask()'s own
     * `$collaboratorsIncludeReader`.
     *
     * @param Task $task
     * @param int|null $excludeAdminId
     * @return array<int, int>
     */
    private static function collaboratorIdsFor(Task $task, ?int $excludeAdminId): array
    {
        $exclude = array_filter([$task->assigned_to === null ? null : (int) $task->assigned_to, $excludeAdminId]);
        $collaboratorIds = [];

        if ($task->relationLoaded('followers') && $task->followers !== null) {
            foreach ($task->followers as $follower) {
                $fid = (int) $follower->id;
                if (!in_array($fid, $exclude, true)) {
                    $collaboratorIds[] = $fid;
                }
            }
        }

        return array_values(array_unique($collaboratorIds));
    }

    /**
     * The wire shape: readable keys — the same name as the matching
     * constructor property, so there is no legend to keep in step with this
     * method — defaults omitted.
     *
     * ⚠️ NOT SHORTENED. See the class docblock: the row count is what a
     * response is capped on now ({@see MineWire::PAGE_SIZE}), not the field
     * names, so every key below reads on its own.
     *
     * @return array<string, mixed>
     */
    public function toArray(): array
    {
        $out = [
            'id' => $this->id,
            'title' => $this->title,
            'spaceId' => $this->spaceId,
        ];

        // ⚠️ EACH OF THESE IS OMITTED ON THE VALUE A READER ASSUMES ANYWAY —
        // an ordinary, medium-priority, not-yet-done task with no date, no
        // section, no labels, nobody assigned, on one board, no sub-tasks, not
        // an approval and no pasted link. That is most rows on most boards.
        if ($this->kind !== \App\Models\Task::TYPE_TASK) {
            $out['kind'] = $this->kind;
        }
        if ($this->done) {
            $out['done'] = true;
        }
        if ($this->overdue) {
            $out['overdue'] = true;
        }
        if ($this->priority !== 'medium') {
            $out['priority'] = $this->priority;
        }
        if ($this->dueDate !== null) {
            $out['dueDate'] = $this->dueDate;
        }
        if ($this->dueTime !== null) {
            $out['dueTime'] = $this->dueTime;
        }
        if ($this->startDate !== null) {
            $out['startDate'] = $this->startDate;
        }
        if ($this->sectionId !== null) {
            $out['sectionId'] = $this->sectionId;
        }
        if ($this->labelIds !== []) {
            $out['labelIds'] = $this->labelIds;
        }
        if ($this->assignedTo !== null) {
            $out['assignedTo'] = $this->assignedTo;
        }
        if ($this->boardCount !== 1) {
            $out['boardCount'] = $this->boardCount;
        }
        if ($this->visibilitySpaceId !== null) {
            $out['visibilitySpaceId'] = $this->visibilitySpaceId;
        }
        if ($this->subtasksCount !== 0) {
            $out['subtasksCount'] = $this->subtasksCount;
        }
        if ($this->completedSubtasksCount !== 0) {
            $out['completedSubtasksCount'] = $this->completedSubtasksCount;
        }
        if ($this->approvalStatus !== null) {
            $out['approvalStatus'] = $this->approvalStatus;
        }
        if ($this->sourceLink !== null) {
            $out['sourceLink'] = $this->sourceLink;
        }
        // ⚠️ OMITTED ON FALSE, NOT ON TRUE — the one field here that gates a
        // WRITE. Every other omission defaults to "the unremarkable case";
        // this one defaults to "refused", so a client that misreads a
        // stripped key fails closed (no edit control drawn) rather than open
        // (a control drawn for a task the server will 403 on).
        if ($this->canEdit) {
            $out['canEdit'] = true;
        }
        if ($this->workspaceName !== null) {
            $out['workspaceName'] = $this->workspaceName;
        }
        // ⚠️ OMITTED WHEN NULL — both on `list`/`timeline`, where the caller
        // never resolves one at all (see the class docblock's own paragraph
        // on why this is board-only), and on the rare board row whose
        // `$task->space` relation is itself gone (`?->contextLabel()` then
        // never runs) — the same "nothing to say" `null` every optional
        // string field on this row already uses.
        if ($this->context !== null) {
            $out['context'] = $this->context;
        }
        if ($this->dueDateDisplay !== null) {
            $out['dueDateDisplay'] = $this->dueDateDisplay;
        }
        // ⚠️ OMITTED WHEN NULL, LIKE EVERY DATE ABOVE — "no rank yet" is
        // meaningful (this row predates the rank migration, or has never been
        // dragged into an order of its own) and a default would claim one.
        if ($this->rank !== null) {
            $out['rank'] = $this->rank;
        }
        if ($this->createdAt !== null) {
            $out['createdAt'] = $this->createdAt;
        }
        if ($this->updatedAt !== null) {
            $out['updatedAt'] = $this->updatedAt;
        }
        if ($this->completedAt !== null) {
            $out['completedAt'] = $this->completedAt;
        }
        if ($this->createdBy !== null) {
            $out['createdBy'] = $this->createdBy;
        }
        if ($this->collaboratorIds !== []) {
            $out['collaboratorIds'] = $this->collaboratorIds;
        }
        // Absent means the reader has put none of their own labels on this
        // task — the same omit-on-the-ordinary-value rule `labelIds` follows.
        if ($this->mineLabelIds !== []) {
            $out['mineLabelIds'] = $this->mineLabelIds;
        }

        return $out;
    }

    /**
     * The board `spaceId` names: the home when this reader can see it, else
     * {@see Task::shownSpace()} — never a private home's id on a row reached
     * through a board it was linked onto.
     *
     * ⚠️ THE HOME CHECK FIRST, SO THE COMMON ROW TOUCHES NO RELATION; a
     * link-only row reads the eager-loaded `spaces`. `visibleSpaceIds()` is
     * memoised per request.
     *
     * ⚠️ 0 WHEN NO BOARD OF THE READER'S IS LEFT (a row they hold only as its
     * assignee), NEVER THE HOME'S ID: 0 resolves against no catalogue entry,
     * which draws no board name, no people and the org-wide labels alone.
     * Public because a calendar chip's `spaceId` must be this same id
     * ({@see \App\Services\MineWire::taskFactsById()}).
     */
    public static function shownSpaceIdFor(Task $task, int $adminId): int
    {
        $visible = app(TaskAccessService::class)->visibleSpaceIds($adminId);

        if (in_array((int) $task->space_id, $visible, true)) {
            return (int) $task->space_id;
        }

        return (int) ($task->shownSpace($visible)?->id ?? 0);
    }

    /**
     * The id {@see Task::visibilitySpace()} names when it is not `spaceId`.
     *
     * ⚠️ NEVER A BOARD THIS READER CANNOT SEE: that answers null too, so the
     * column names `spaceId` — the board they reached the task through — and
     * the private board's id never reaches them. Null either way also keeps
     * `/mine` (every listed board loaded) and a board page (only the
     * reader's, {@see \App\Services\MineWire::loadShownSpaces()}) agreeing.
     *
     * @return int|null Null when the visibility column should ask `spaceId`
     *         (it is the audience, it is not the reader's, or every listed
     *         board is personal).
     */
    private static function visibilitySpaceIdFor(Task $task, int $adminId, int $spaceId): ?int
    {
        $audience = $task->visibilitySpace();

        if ($audience === null) {
            return null;
        }

        $id = (int) $audience->id;

        return $id === $spaceId || !in_array($id, app(TaskAccessService::class)->visibleSpaceIds($adminId), true)
            ? null
            : $id;
    }
}
