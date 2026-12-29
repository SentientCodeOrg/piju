<?php

namespace App\Services;

use App\Models\Task;
use App\Models\Attachment;
use App\Models\FieldDefinition;
use App\Models\Label;
use App\Models\Section;
use App\Models\Space;
use App\Services\Ordering\Rank;
use App\Services\Ordering\RankOrder;
use App\Services\Ordering\TextFold;
use App\Models\SpaceMember;
use Illuminate\Support\Carbon;
use Illuminate\Database\QueryException;
use Illuminate\Support\Facades\DB;

/**
 * Copying a section — and, if the reader asks for them, the tasks in it.
 *
 * ⚠️ A CLASS OF ITS OWN, not a method on TaskSpaceService. Creating a section
 * is one insert; copying one is a walk over a tree, eight optional details, a
 * per-detail rule for what survives a move to ANOTHER board, and a file copy on
 * disk. None of that belongs beside `renameSection()`.
 *
 * ⚠️ WHAT IS ALWAYS COPIED is what the task IS: its name, its kind, its dates
 * and length, its reminder offset and its priority. Everything a reader might
 * reasonably not want brought along is a flag — see {@see DETAILS}.
 *
 * ⚠️ WHAT IS NEVER COPIED, whatever is asked:
 *
 *  - **completion.** A duplicate is work to be done. Copying `completed_at`
 *    would file a brand-new task under "Done" with somebody else's name against
 *    it and a date before it existed.
 *  - **history and conversation.** `task_events` and `task_comments` are the
 *    record of what happened to THAT task. A copy has had nothing happen to it.
 *  - **time logged.** Hours are worked once.
 *  - **the repeat.** A recurrence is a promise to make more tasks; duplicating
 *    one would quietly double a schedule nobody asked to double.
 *  - **a dependency pointing OUT of the section.** What travels is the shape of
 *    the plan INSIDE what was copied; a link to a task that was not copied would
 *    have to point at the original.
 *  - **`client_token`.** It is the mint mark of one create attempt, and a
 *    second row wearing it would make a retry of that attempt look like this
 *    copy.
 *
 * ⚠️ ACROSS BOARDS, A DETAIL SURVIVES ONLY IF IT EXISTS THERE. Labels and
 * custom fields belong to a space; an assignee or a follower who cannot see the
 * target space is not one. Each is matched, and what cannot be matched is
 * dropped rather than invented — the alternative is a copy that quietly grants
 * somebody access, or a board that grows labels nobody defined on it.
 *
 * ⚠️ EXCEPT ON A BOARD THIS CALL JUST MADE, where matching has nothing to match
 * against. {@see duplicateIntoNewSpace()} creates the labels and the field
 * definitions the copied work refers to, because the rule above is about not
 * editing SOMEBODY ELSE'S vocabulary — and a board one second old has no
 * vocabulary and nobody but its author. Without it "copy into a new space"
 * would be the one copy that silently arrives untagged and with every custom
 * column blank. Access is untouched either way: an assignee or a follower who
 * cannot see the new board is still dropped, since granting a role is not
 * something a copy may do.
 *
 * ⚠️ SUPERSEDED FOR THE QUEUED COPY (`section.duplicate`, batch 3c): a copy
 * handed a `client_token` writes it on its SECTION row, and {@see run()} asks
 * for it before the transaction, so a retry answers with the copy that landed
 * and makes no second board; the unique index settles two retries at once.
 * The objections below assumed the lookup ran inside the transaction. The web
 * route sends no token and copies exactly as before.
 *
 * THE COPY ITSELF TAKES NO `client_token` OF ITS OWN, EITHER — a question
 * Phase 2c of dev-docs/proposals/2026-08-31-tasks-full-offline-plan.md asks
 * explicitly rather than leaving unsaid: `task_sections` gets its idempotent
 * create through {@see TaskSpaceService::createSection()}, the one place a
 * reader TYPES a name and gets back exactly that row. This class's output is
 * not that. What identifies "this duplicate" is a whole tree — the section,
 * every copied task under it, their labels, fields and attachments — and the
 * section row {@see emptySection()} writes is a SERVER-DERIVED artifact of
 * that walk, not a value the client minted. Two problems follow from trying
 * to token it anyway:
 *
 *  - {@see duplicateIntoNewSpace()} makes the target board WITHIN the copy's
 *    own transaction (see {@see run()}), and `task_spaces` carries no
 *    `client_token` in this phase (`TaskSpaceService::create()`'s own
 *    docblock argues the same gap for its owner-membership insert). A retry
 *    would still mint a second board before any section-level lookup could
 *    run, so tokening only the section would not stop the expensive part —
 *    the very thing worth preventing on a multi-thousand-row copy — and
 *    the honest scope for such a lookup (the actor alone, since there is no
 *    stable target space to key it to before the retry runs) is weaker than
 *    the space-plus-actor scope every other lookup in this product keeps to.
 *  - Running twice is not silently destructive the way a plain double-POST
 *    is: the result of two runs is two ordinary, independently editable
 *    sections, each internally correct, not an orphaned write or a corrupted
 *    one. The failure mode this phase's tokens close — a request that died
 *    in transport reappearing as somebody else's row, or as data nobody can
 *    find — does not apply here in the same way; the cost of a doubled
 *    duplicate is a cleanup click, not a silent loss.
 *
 * Tokening this properly is future work gated on `task_spaces` gaining its
 * own `client_token`, tracked the same way as the gap `create()` documents.
 *
 * @package App\Services
 */
class SectionDuplicator
{
    /**
     * The details the caller may ask for, and the only keys read off its array.
     *
     * ⚠️ AN ALLOWLIST, not documentation. It is what the request validates
     * against and what {@see flags()} filters by, so a key nobody here knows
     * about cannot reach the copy.
     */
    public const DETAILS = [
        'description',
        'assignee',
        'labels',
        'followers',
        'fields',
        'subtasks',
        'attachments',
        'dependencies',
    ];

    /**
     * The target board's own labels, `name => id`, once this copy has asked.
     *
     * ⚠️ READ CACHES, AND THAT IS WHY THEY MAY BE FIELDS where `$pending`
     * deliberately may not. What they hold is a fact about the TARGET BOARD
     * that cannot change while one duplicate runs, so nothing here can survive
     * a rollback into the next call the way a list of written rows would — and
     * they are cleared at the top of duplicate() regardless, so two copies in
     * one request never share an answer.
     *
     * ⚠️ WHAT THEY REPLACE IS A QUERY PER TASK. copyLabels() asked the target
     * for its labels once per row and copyFields() asked it for a definition
     * once per ANSWER per row — inside the one transaction, so a 2,000-task
     * cross-board copy held its locks through ten thousand round trips to read
     * two small fixed sets. Every other walk in this class is one query per
     * level; these were the exception.
     *
     * @var array<string, int>|null
     */
    private ?array $targetLabels = null;

    /**
     * The target board's field definitions, keyed by name and type.
     *
     * @var array<string, FieldDefinition>|null
     */
    private ?array $targetFields = null;

    /**
     * Field definitions this copy DEFINED on a board it made, as
     * `made id => the position it had on the source board`.
     *
     * Read once, by {@see reseatSeededFields()}, and emptied there. Only the
     * seeding path ever fills it — a copy onto an existing board defines
     * nothing.
     *
     * @var array<int, int>
     */
    private array $seededOrder = [];

    /**
     * Who may see the target board, once asked. See {@see self::$targetLabels}.
     *
     * @var array<int, bool>
     */
    private array $canSeeTarget = [];

    /**
     * Whether the target board was made by this very call, and may therefore be
     * given the labels and fields the copy needs.
     *
     * ⚠️ A FIELD FOR THE REASON THE CACHES ABOVE ARE. It is read at the bottom
     * of the walk — per label, per answer, per task — and threading a boolean
     * through six signatures to say something that is true of the whole copy
     * would be noise at every level in between. Set at the top of {@see run()},
     * like the caches, so no call can inherit the last one's answer.
     */
    private bool $seeding = false;

    /**
     * @param TaskAccessService $access
     * @param TaskService $tasks Makes the copied tasks.
     * @param TaskAttachmentService $attachments
     * @param TaskSpaceService $spaces Makes the new board, and its labels.
     * @param TaskFieldService $fields Defines a field on the new board — through
     *                                 the service, so the per-board limit and
     *                                 the name rules are the same ones the
     *                                 settings screen obeys.
     * @param SpaceStructureCopier $structure Shared label/field define path with
     *        space duplicate and templates.
     */
    public function __construct(
        private readonly TaskAccessService $access,
        private readonly TaskService $tasks,
        private readonly TaskAttachmentService $attachments,
        private readonly TaskDependencyService $dependencies,
        private readonly TaskSpaceService $spaces,
        private readonly TaskFieldService $fields,
        private readonly SpaceStructureCopier $structure
    ) {
    }

    /**
     * Copy a section into a board.
     *
     * @param Section $section The section being copied.
     * @param Space $target Where the copy goes — may be $section's own space.
     * @param string $name The copy's name.
     * @param bool $withTasks Whether the tasks come along at all.
     * @param array<string, bool> $details Which of {@see DETAILS} come with them.
     * @param string|null $shiftTo `Y-m-d` the copies should START on, or null to
     *        keep the dates the originals have. See {@see shiftDays()}.
     * @param int $actorId
     * @return Section
     * @throws TaskAccessDenied When the actor may not edit either board.
     */
    public function duplicate(
        Section $section,
        Space $target,
        string $name,
        bool $withTasks,
        array $details,
        ?string $shiftTo,
        int $actorId,
        ?string $clientToken = null
    ): Section {
        // ⚠️ BOTH BOARDS, and the source one first. Reading a section is
        // reading its board; writing the copy is writing another. A reader with
        // edit rights on the target and none on the source would otherwise be
        // able to lift a private board's contents out of it one section at a
        // time.
        $this->assertCanEdit((int) $section->space_id, $actorId);
        $this->assertCanEdit((int) $target->id, $actorId);

        // ⚠️ AND THE SAME WORKSPACE. A reader in two can edit boards in both,
        // so neither check above refuses B — and copyLabels() carries a shared
        // label by id, linking B's tasks to A's label. The picker offers only
        // the section's own workspace (SpaceController::writableSpaces()); a
        // board anywhere else is, to this copy, one that does not exist.
        // Asked of the source BOARD: a Section just made carries no tenant_id
        // until it is re-read, since the column is filled by the database.
        if ((int) $target->tenant_id !== (int) Space::whereKey($section->space_id)->value('tenant_id')) {
            throw TaskAccessDenied::invisible((int) $target->id, $actorId);
        }

        return $this->run($section, fn (): Space => $target, false, $name, $withTasks, $details, $shiftTo, $actorId, $clientToken);
    }

    /**
     * Copy a section into a board that does not exist yet.
     *
     * The board is made private, owned by the actor, carrying nothing but its
     * name — {@see TaskSpaceService::create()} is the one path that writes the
     * owner row, and without that row a private board is reachable by nobody at
     * all. Everything else about it is edited afterwards in space settings,
     * which is where the rest of a board's settings already live.
     *
     * ⚠️ THE BOARD IS MADE INSIDE THE COPY'S OWN TRANSACTION, not before it. A
     * copy that failed on its ninth task would otherwise leave an empty board
     * behind with the reader's chosen name on it, and the second attempt would
     * either make a duplicate or refuse. Made where it is, it rolls back with
     * everything else and the reader's next press starts from nothing again.
     *
     * ⚠️ AND THIS IS THE ONLY CALL THAT SEEDS. See the class docblock: the copy
     * defines the labels and the fields it needs on a board that has none,
     * because there is nobody else's vocabulary to disturb.
     *
     * @param Section $section The section being copied.
     * @param string $spaceName What the new board is called.
     * @param string $name The copy's name.
     * @param bool $withTasks Whether the tasks come along at all.
     * @param array<string, bool> $details Which of {@see DETAILS} come with them.
     * @param string|null $shiftTo `Y-m-d` the copies should START on, or null.
     * @param int $actorId
     * @return Section
     * @throws TaskAccessDenied When the actor may not read the source board, or
     *                          may not create a board at all.
     * @throws TaskRuleViolation When the board has no name to be called by.
     */
    public function duplicateIntoNewSpace(
        Section $section,
        string $spaceName,
        string $name,
        bool $withTasks,
        array $details,
        ?string $shiftTo,
        int $actorId,
        ?string $clientToken = null
    ): Section {
        // ⚠️ CHECKED HERE, NOT ONLY IN THE CONTROLLER. TaskSpaceService::create()
        // assigns the name straight through with no trim and no emptiness check,
        // so a caller that is not the endpoint — a job, a command, a bulk act —
        // could write a board called "   ": a blank row in the rail and in every
        // picker, unnameable from anywhere but its own settings. Every other
        // rule this class enforces lives in the service, and so does this one.
        $spaceName = trim($spaceName);

        if ($spaceName === '') {
            throw TaskRuleViolation::spaceNeedsAName();
        }

        // The source board, and only it: the other one is about to be made by
        // this actor, so there is no existing role to check on it.
        $this->assertCanEdit((int) $section->space_id, $actorId);

        return $this->run(
            $section,
            function () use ($spaceName, $actorId): Space {
                $made = $this->spaces->create([
                    'name' => $spaceName,
                    'visibility' => Space::VISIBILITY_PRIVATE,
                ], $actorId);

                // Belt and braces, and cheap: create() has just written the
                // owner row, so this passes — but every other write in this
                // class is preceded by the same assertion, and a target board
                // nobody checked would be the one exception to look at last.
                $this->assertCanEdit((int) $made->id, $actorId);

                return $made;
            },
            true,
            $name,
            $withTasks,
            $details,
            $shiftTo,
            $actorId,
            $clientToken
        );
    }

    /**
     * The copy itself, once the caller has said where it is going.
     *
     * @param Section $section
     * @param \Closure(): Space $target Resolved INSIDE the transaction, so a
     *        board this copy has to make is unmade again when the copy fails.
     * @param bool $seeding See {@see self::$seeding}.
     * @param string $name
     * @param bool $withTasks
     * @param array<string, bool> $details
     * @param string|null $shiftTo
     * @param int $actorId
     * @return Section
     */
    private function run(
        Section $section,
        \Closure $target,
        bool $seeding,
        string $name,
        bool $withTasks,
        array $details,
        ?string $shiftTo,
        int $actorId,
        ?string $clientToken = null
    ): Section {
        // Cleared for this copy — see the fields' own comment. They answer for
        // ONE target board and this call is the only thing that says which.
        $this->targetLabels = null;
        $this->targetFields = null;
        $this->canSeeTarget = [];
        $this->seededOrder = [];
        $this->seeding = $seeding;

        $wants = $this->flags($details);
        // ⚠️ A LOCAL, NEVER A FIELD ON THIS OBJECT. The list is built inside a
        // transaction and drained after it commits, so an instance that kept it
        // would carry rolled-back pairs into the NEXT call — files written
        // against task ids that no longer exist. It is threaded through the
        // walk by reference instead.
        $pending = [];

        // ⚠️ WORKED OUT BEFORE THE FIRST WRITE, not applied afterwards. The
        // dates decide `remind_at`, and insert() derives it as each row is
        // written — so a schedule shifted after the fact would leave every copy
        // reminding on the day the ORIGINAL was due. See shiftDays().
        $shift = $withTasks ? $this->shiftDays($section, $shiftTo, $wants['subtasks']) : 0;

        // ⚠️ A RETRY OF A COPY THAT LANDED ANSWERS WITH THAT COPY — asked BEFORE
        // the transaction, so a board it would make is not made twice. Two
        // retries at the same moment are settled by the unique index on the
        // section's token: the loser's whole copy, board included, rolls back.
        if ($clientToken !== null && ($landed = $this->copyForToken($clientToken, $actorId)) !== null) {
            return $landed;
        }

        try {
            $copy = DB::transaction(function () use (
            $section,
            $target,
            $name,
            $withTasks,
            $wants,
            $shift,
            $actorId,
            $clientToken,
            &$pending
        ) {
            $to = $target();
            $made = $this->emptySection($section, $to, $name, $actorId, $clientToken);

            if ($withTasks) {
                $pending = $this->copyTasks($section, $to, $made, $wants, $shift, $actorId);
            }

            // ⚠️ AFTER THE WALK, because only now does the copy know every
            // column it had to define. Inside the transaction, because it is a
            // write to the board this copy made — and if the copy is rolled
            // back there is no board to have an order.
            $this->reseatSeededFields($to, $actorId);

            return $made;
            });
        } catch (QueryException $e) {
            $landed = $clientToken === null ? null : $this->copyForToken($clientToken, $actorId);

            if ($landed === null) {
                throw $e;
            }

            return $landed;
        }

        // ⚠️ OUTSIDE THE TRANSACTION, and this is the reason attachments are
        // the last thing done: a file copy is not a database write and cannot
        // be rolled back. A failure here leaves the section and its tasks —
        // which is the right half to keep — rather than tearing down a copy the
        // reader can see because one file could not be read.
        $this->copyAttachments($pending, $actorId);

        return $copy;
    }

    /**
     * The copy an earlier attempt with this token made — the actor's own, the
     * bin included, because the unique index counts binned rows too.
     *
     * @param string $token
     * @param int $actorId
     * @return Section|null
     */
    private function copyForToken(string $token, int $actorId): ?Section
    {
        // access-checked: keyed by a token this actor's client minted, narrowed to rows this actor created.
        return Section::withTrashed()->where('client_token', $token)->where('created_by', $actorId)->first();
    }

    /**
     * The section itself, placed straight after the one it copies when it lands
     * on the same board and last when it does not.
     *
     * @param Section $section
     * @param Space $target
     * @param string $name
     * @param int $actorId
     * @return Section
     */
    private function emptySection(
        Section $section,
        Space $target,
        string $name,
        int $actorId,
        ?string $clientToken = null
    ): Section {
        $sameBoard = (int) $section->space_id === (int) $target->id;

        if ($sameBoard) {
            // ⚠️ EVERYTHING AFTER IT SHIFTS DOWN FIRST. A copy belongs beside
            // its original — that is what "duplicate" means on screen — and
            // `position` is a plain integer, so the room has to be made before
            // the row is written or two sections share a number and the order
            // between them is whatever the database felt like.
            //
            // access-checked: the actor's edit right on this board was asserted
            // by the caller, and this is scoped to that same board.
        }

        return Section::create(array_filter(['client_token' => $clientToken]) + [
            'space_id' => $target->id,
            'name' => $name,
            // ⚠️ AND THIS ONE DOES COME ALONG, which is the whole difference
            // from the done flag below. A description is a LABEL — what this
            // column stands for — and a copy of a column stands for the same
            // thing; the flag is a RULE about what happens to work dropped in
            // it, and the two cannot be reasoned about the same way. The name
            // is copied for exactly this reason and the sentence under it is
            // half of that name.
            'description' => $section->description,
            // ⚠️ AND THE COLOUR, by the same argument: how a column is
            // recognised travels with a copy of it. The done flag below is the
            // only property that stays behind, because it is the only one that
            // is a rule rather than a label.
            'color' => $section->color,
            // ⚠️ A RANK, AND UNTIL NOW THERE WAS NONE AT ALL. This method wrote
            // a `position` and no `rank`, which was invisible while reads were
            // ordered by the index and became a live bug the moment stage 4
            // flipped them: a duplicated section carried the column default and
            // drew at the TOP of its board rather than beside its source.
            //
            // Between the source and whatever follows it on the same board;
            // after everything on a different one, which is where the old
            // `lastPosition() + 1` put it.
            'rank' => $this->rankForCopy($target, $sameBoard ? $section : null),
            // ⚠️ THE DONE FLAG DOES NOT COME ALONG, and this is the one
            // property of the section that deliberately stays behind.
            //
            // A done section is a RULE, not a label: TaskService::insert()
            // completes anything created in one, so a copy that inherited the
            // flag would arrive with every task ticked, `completed_by` set to
            // whoever pressed Duplicate, and one "X completed Y" notification
            // per row — for work nobody did. "A duplicate is work to be done"
            // and "dropping here finishes it" cannot both hold in the same
            // section, and the first is what Duplicate means.
            //
            // The reader can make the copy a done section in board settings,
            // which is where that rule is set for every other section.
            'is_done_section' => false,
            'created_by' => $actorId,
            'created_at' => now(),
            'updated_by' => $actorId,
            'updated_at' => now(),
        ]);
    }


    /**
     * Where a copied section is ranked on the board it lands on.
     *
     * @param Space $target The board receiving the copy.
     * @param Section|null $after The section it must follow, when the copy is
     *        staying on the same board; null to append.
     * @return string
     */
    private function rankForCopy(Space $target, ?Section $after): string
    {
        // Ordered by the column the board is actually drawn by, so "the one
        // after the source" is the next row of this list and not a search.
        $rows = DB::table('sections')
            ->where('space_id', $target->id)
            ->whereNull('deleted_at')
            ->orderBy('rank')
            ->orderBy('id')
            ->get(['id', 'rank']);

        $ranked = [];

        foreach ($rows as $row) {
            $ranked[] = ['id' => (int) $row->id, 'rank' => (string) ($row->rank ?? '')];
        }

        $real = array_values(array_filter($ranked, static fn (array $r): bool => $r['rank'] !== ''));

        if ($after === null) {
            // Appending: after everything the board already has.
            return Rank::between($real === [] ? null : $real[count($real) - 1]['rank'], null);
        }

        $before = null;
        $above = null;

        foreach ($real as $index => $row) {
            if ($row['id'] !== (int) $after->id) {
                continue;
            }

            $before = $row['rank'];
            $above = $real[$index + 1]['rank'] ?? null;
            break;
        }

        // ⚠️ A SOURCE WITH NO RANK OF ITS OWN CANNOT BE FOLLOWED, so the copy
        // appends rather than guessing a slot beside a row the board does not
        // order by. That is the state a board is in before anything has ranked
        // it, and appending is where the old `lastPosition() + 1` put a
        // cross-board copy anyway.
        if ($before === null) {
            return Rank::between($real === [] ? null : $real[count($real) - 1]['rank'], null);
        }

        return Rank::between($before, $above);
    }

    /**
     * Which details were asked for, with every key present.
     *
     * ⚠️ Defaulted to FALSE rather than to true. A caller that forgot a key
     * gets a plainer copy, never a copy carrying something nobody ticked.
     *
     * @param array<string, mixed> $details
     * @return array<string, bool>
     */
    private function flags(array $details): array
    {
        $wants = [];

        foreach (self::DETAILS as $key) {
            $wants[$key] = (bool) ($details[$key] ?? false);
        }

        return $wants;
    }

    /**
     * Every top-level task in the section, and — if asked — the tree under each.
     *
     * ⚠️ ITERATIVE, WITH A QUEUE AND A CAP, exactly as
     * TaskService::copyDescendants() walks one task's subtree — and for the
     * same reason it gives: "a duplicate is one click; without a bound it is
     * one click that can write an unbounded number of rows". A section holds
     * more of them than a task does, so the bound matters MORE here, and a
     * recursive walk over an arbitrary forest inside one transaction is the
     * shape that turns a mis-click on a 4,000-row board into a stalled
     * database.
     *
     * ⚠️ THE CAP IS SHARED ACROSS THE WHOLE SECTION, not per branch: what is
     * being bounded is the number of rows one press can write.
     *
     * @param Section $section
     * @param Space $target
     * @param Section $into
     * @param array<string, bool> $wants
     * @param int $shift Days every date moves by. 0 keeps the originals'.
     * @param int $actorId
     * @return array<int, array{0: Task, 1: Task}> Source/copy pairs whose files
     *         are still to be copied — empty unless attachments were asked for.
     */
    private function copyTasks(
        Section $section,
        Space $target,
        Section $into,
        array $wants,
        int $shift,
        int $actorId
    ): array {
        // ⚠️ TOP-LEVEL ONLY, and the tree is walked from each of them. A
        // sub-task is filed under no section, so asking for one returns only
        // the parents — but a task whose parent lives in ANOTHER section would
        // otherwise be copied twice: once as a child and once as a row of this
        // list.
        //
        // ⚠️ THE SECTION IS ASKED OF THE MEMBERSHIP, on the board the section
        // belongs to. A section exists on exactly one board, so naming that
        // board here is not a narrowing — it is what makes the question
        // answerable now that the same task can be filed differently on each.
        //
        // access-checked: the actor's edit right on the source board was
        // asserted in duplicate(), and this is scoped to one of its sections.
        $roots = Task::inSpace((int) $section->space_id)
            ->where('space_links.section_id', $section->id)
            ->whereNull('tasks.parent_task_id')
            ->whereNull('tasks.deleted_at')
            ->orderBy('link_rank')
            ->orderBy('tasks.id')
            ->get();

        $pending = [];
        // ⚠️ SOURCE ID => COPY ID, built as the walk goes. The links are copied
        // at the END rather than per task, because a link points at a task that
        // may not have been copied yet when its other end is written.
        $map = [];
        $made = 0;
        $queue = [];

        foreach ($roots as $task) {
            if ($made >= TaskTree::MAX_NODES) {
                break;
            }

            $copy = $this->copyOne($task, $target, (int) $into->id, null, $wants, $shift, $actorId, $pending);
            $map[(int) $task->id] = (int) $copy->id;
            $made++;

            if ($wants['subtasks']) {
                $queue[] = [$task, $copy];
            }
        }

        while ($queue !== []) {
            [$source, $copy] = array_shift($queue);

            // access-checked: as above — the source board's edit right is the
            // caller's, and this reads children of a task on it.
            $children = Task::query()
                ->where('parent_task_id', $source->id)
                ->whereNull('deleted_at')
                ->inSiblingOrder()
                ->get();

            foreach ($children as $child) {
                if ($made >= TaskTree::MAX_NODES) {
                    // ⚠️ THE LINKS SO FAR ARE STILL COPIED. Stopping at the cap
                    // leaves a partial section either way; leaving its shape out
                    // as well would make the half that DID land read as a plan
                    // with no order in it.
                    $this->copyLinks($wants, $map, $actorId);

                    return $pending;
                }

                // ⚠️ NO SECTION on a child: TaskService clears it on anything
                // with a parent, and a sub-task claiming one is a row counted
                // by a heading it is never drawn under.
                $childCopy = $this->copyOne($child, $target, null, (int) $copy->id, $wants, $shift, $actorId, $pending);
                $map[(int) $child->id] = (int) $childCopy->id;
                $made++;

                $queue[] = [$child, $childCopy];
            }
        }

        $this->copyLinks($wants, $map, $actorId);

        return $pending;
    }

    /**
     * The dependencies among what was just copied.
     *
     * ⚠️ AMONG, and that is the whole rule — see
     * TaskDependencyService::copyWithin(). A link out of the copied set would
     * have to point at the ORIGINAL task, so a duplicated section would arrive
     * blocked by live work nobody asked it to wait for; onto another board it
     * could not point anywhere at all.
     *
     * @param array<string, bool> $wants
     * @param array<int, int> $map Source task id => copy task id.
     * @param int $actorId
     * @return void
     */
    private function copyLinks(array $wants, array $map, int $actorId): void
    {
        if (!$wants['dependencies']) {
            return;
        }

        $this->dependencies->copyWithin($map, $actorId);
    }

    /**
     * One task's own row, and the details hanging off it.
     *
     * ⚠️ THROUGH TaskService, NOT `Task::create()`. Creating a task is not an
     * insert: `insert()` materialises `remind_at` from the dates (the reminder
     * scan is an indexed range over that column, so a row that skipped it can
     * never fire), applies the kind rules that clear a milestone's start date,
     * orders the two dates, allocates `position` under a lock, adds the actor
     * as a follower and records the `created` event. A second hand-rolled
     * create is a second set of those rules, and it got three of them wrong.
     *
     * ⚠️ `notify: false`. Copying a section is ONE act; one "you have been
     * assigned" per row is the product teaching people to ignore it — the same
     * call TaskService::copyDescendants() makes for the same reason.
     *
     * @param Task $source
     * @param Space $target
     * @param int|null $sectionId
     * @param int|null $parentId
     * @param array<string, bool> $wants
     * @param int $shift Days every date moves by.
     * @param int $actorId
     * @param array<int, array{0: Task, 1: Task}> $pending Appended to, by reference.
     * @return Task
     */
    private function copyOne(
        Task $source,
        Space $target,
        ?int $sectionId,
        ?int $parentId,
        array $wants,
        int $shift,
        int $actorId,
        array &$pending
    ): Task {
        $copy = $this->tasks->createForSystem(
            (int) $target->id,
            [
                'title' => $source->title,
                'description' => $wants['description'] ? $source->description : null,
                'type' => $source->kind(),
                'section_id' => $sectionId,
                'parent_task_id' => $parentId,
                'assigned_to' => $wants['assignee'] ? $this->assigneeFor($source, $target) : null,
                // ⚠️ BOTH DATES MOVE BY THE SAME NUMBER OF DAYS, and the TIME
                // and the LENGTH do not move at all. A plan shifted a fortnight
                // is the same plan a fortnight later: a 09:30 stand-up is still
                // at 09:30, and an hour-long review is still an hour.
                'start_date' => $this->shifted($source->start_date, $shift),
                'due_date' => $this->shifted($source->due_date, $shift),
                'due_time' => $source->due_time,
                'duration_minutes' => $source->duration_minutes,
                // ⚠️ NO `reminder_offset_minutes` HERE, since R1 of
                // dev-docs/2026-09-25-multiple-task-reminders.md. The
                // `TaskReminders::copy()` call below (actor-only, per
                // "Decided by default" §3) copies the row and resyncs the
                // legacy mirror; filling this key too would seed a second,
                // colliding row when the actor is also the copy's legacy
                // recipient.
                'priority' => $source->priority,
            ],
            $actorId,
            false
        );

        if ($wants['labels']) {
            $this->copyLabels($source, $copy, $target, $actorId);
        }

        // ⚠️ ONLY THE ACTOR'S OWN REMINDERS — "Decided by default" §3 of
        // dev-docs/2026-09-25-multiple-task-reminders.md: duplicating a
        // section or space never copies somebody else's reminders. `$shift`
        // is the same whole-day shift the dates above just moved by.
        app(TaskReminders::class)->copy($source, $copy, $shift, $actorId);

        if ($wants['followers']) {
            $this->copyFollowers($source, $copy, $target);
        }

        if ($wants['fields']) {
            $this->copyFields($source, $copy, $target, $actorId);
        }

        if ($wants['attachments']) {
            $pending[] = [$source, $copy];
        }

        return $copy;
    }

    /**
     * How many days every copied date moves.
     *
     * ⚠️ THE WHOLE PLAN MOVES BY ONE NUMBER, which is the only shift that keeps
     * a plan a plan. Re-dating each task individually — "everything due on the
     * 12th" — collapses three weeks of sequencing into one day; moving each by
     * its own amount is not a shift at all. So the EARLIEST date in the section
     * is put on the day the reader named, and everything else keeps its distance
     * from it.
     *
     * ⚠️ EARLIEST OF EITHER DATE. A plan begins when its first task begins, and
     * that is a `start_date` on some boards and a `due_date` on others; anchoring
     * on due dates alone would start a plan whose first task runs 1–5 March on
     * the 5th.
     *
     * ⚠️ NOTHING TO ANCHOR ON IS NOT AN ERROR. A section where no task has a date
     * cannot be shifted — there is no "first day" to move — so the answer is 0
     * and the copies arrive undated, exactly as their originals are. The dialog
     * says so rather than leaving the reader to wonder.
     *
     * @param Section $section
     * @param string|null $shiftTo `Y-m-d`, or null for "keep the dates".
     * @param bool $withSubtasks Whether the sub-tasks are being copied, and so
     *        whether their dates count towards the earliest.
     * @return int Days, positive to move later. 0 leaves every date alone.
     */
    private function shiftDays(Section $section, ?string $shiftTo, bool $withSubtasks): int
    {
        if ($shiftTo === null || $shiftTo === '') {
            return 0;
        }

        $earliest = $this->earliestDate($section, $withSubtasks);

        if ($earliest === null) {
            return 0;
        }

        return (int) Carbon::parse($earliest)->startOfDay()
            ->diffInDays(Carbon::parse($shiftTo)->startOfDay(), false);
    }

    /**
     * The first day anything in the section happens on.
     *
     * ⚠️ ONE QUERY PER LEVEL, never one per task. The sub-tasks are found with
     * the same frontier walk TaskTree uses — a section of 200 tasks five deep
     * costs six queries, not two hundred — and the walk is bounded by
     * MAX_DEPTH, so a cycle in data cannot hang it.
     *
     * @param Section $section
     * @param bool $withSubtasks
     * @return string|null `Y-m-d`, or null when nothing in it has a date.
     */
    private function earliestDate(Section $section, bool $withSubtasks): ?string
    {
        // access-checked: the actor's edit right on the source board was
        // asserted in duplicate(), and this is scoped to one of its sections.
        $ids = Task::inSpace((int) $section->space_id)
            ->where('space_links.section_id', $section->id)
            ->whereNull('tasks.parent_task_id')
            ->whereNull('tasks.deleted_at')
            ->pluck('tasks.id')
            ->map(fn ($id): int => (int) $id)
            ->all();

        $all = $ids;
        $depth = 0;

        while ($withSubtasks && $ids !== [] && $depth < TaskTree::MAX_DEPTH) {
            // access-checked: as above — children of tasks on the same board.
            $ids = Task::query()
                ->whereIn('parent_task_id', $ids)
                ->whereNull('deleted_at')
                ->pluck('id')
                ->map(fn ($id): int => (int) $id)
                ->all();

            $all = array_merge($all, $ids);
            $depth++;
        }

        if ($all === []) {
            return null;
        }

        // access-checked: as above — the ids were read from that same board.
        $row = Task::query()
            ->whereIn('id', $all)
            ->selectRaw('MIN(start_date) as first_start, MIN(due_date) as first_due')
            ->first();

        $dates = array_values(array_filter([
            $row?->first_start,
            $row?->first_due,
        ], fn ($date): bool => $date !== null && $date !== ''));

        if ($dates === []) {
            return null;
        }

        sort($dates);

        return substr((string) $dates[0], 0, 10);
    }

    /**
     * One date, moved.
     *
     * @param \Illuminate\Support\Carbon|null $date
     * @param int $shift
     * @return string|null `Y-m-d`, as insert() wants it.
     */
    private function shifted($date, int $shift): ?string
    {
        if ($date === null) {
            return null;
        }

        return $shift === 0
            ? $date->format('Y-m-d')
            : $date->copy()->addDays($shift)->format('Y-m-d');
    }

    /**
     * The assignee, if they can see where the task is going.
     *
     * ⚠️ THE RULE THE ASSIGN ENDPOINT ENFORCES, applied silently here. Handing
     * a task to somebody who cannot open the board it is on is the refusal
     * `AssigneeHasNoAccess` exists for — but nobody NAMED this person in this
     * act, so a copy drops them rather than failing the whole duplicate over
     * one row's assignee.
     *
     * @param Task $source
     * @param Space $target
     * @return int|null
     */
    private function assigneeFor(Task $source, Space $target): ?int
    {
        if ($source->assigned_to === null) {
            return null;
        }

        return $this->canSee($target, (int) $source->assigned_to)
            ? (int) $source->assigned_to
            : null;
    }

    /**
     * The labels, as far as they exist where the copy is going.
     *
     * ⚠️ AN ORG-WIDE LABEL TRAVELS AS ITSELF. `task_labels.space_id IS NULL` is
     * the product's "every board may use this" — SpaceController::show loads
     * exactly those alongside the board's own — so matching by name against the
     * TARGET's labels dropped them: a task tagged "Urgent" arrived on the other
     * board untagged, even though attaching the very same row would have been
     * legal. They are carried by id, and only a label OWNED by the source board
     * needs matching at all.
     *
     * ⚠️ AND A BOARD-OWNED LABEL IS MATCHED BY NAME, never copied as a row.
     * Copying the row would grow the target a vocabulary nobody defined on it;
     * copying the id would attach a task to a label of a board it is not on.
     *
     * ⚠️ UNLESS THIS COPY MADE THE BOARD, in which case an unmatched name is
     * DEFINED there rather than dropped — see {@see seedLabel()} and the class
     * docblock.
     *
     * @param Task $source
     * @param Task $copy
     * @param Space $target
     * @param int $actorId
     * @return void
     */
    private function copyLabels(Task $source, Task $copy, Space $target, int $actorId): void
    {
        // ⚠️ ONE QUERY, carrying both halves of the answer: the id, for the
        // labels that travel as themselves, and the name for the ones that have
        // to be matched. It used to read the pivot twice on the commonest path.
        //
        // access-checked: both boards' edit rights were asserted in duplicate().
        $held = DB::table('label_task')
            ->join('labels', 'labels.id', '=', 'label_task.label_id')
            ->where('label_task.task_id', $source->id)
            ->get(['labels.id', 'labels.name', 'labels.space_id', 'labels.color']);

        if ($held->isEmpty()) {
            return;
        }

        $sameBoard = (int) $source->space_id === (int) $target->id;
        $ids = [];
        $toMatch = [];

        foreach ($held as $label) {
            // An org-wide label, or a board label the copy is not leaving:
            // either way the row itself is legal where the copy lands.
            if ($sameBoard || $label->space_id === null) {
                $ids[] = (int) $label->id;

                continue;
            }

            // ⚠️ THE WHOLE ROW, not the name alone: seeding needs the colour
            // the label is drawn in, and a label re-defined in grey on the new
            // board is a vocabulary that only looks like the one it came from.
            $toMatch[] = $label;
        }

        if ($toMatch !== []) {
            // ⚠️ THE FIELD, NOT A LOCAL COPY OF IT. seedLabel() writes what it
            // learns back into the cache, and a snapshot taken here would not
            // see it — the second task carrying a name the first one defined
            // would try to define it again, be refused as a duplicate, and
            // arrive untagged.
            $this->targetLabels($target);

            foreach ($toMatch as $label) {
                $name = (string) $label->name;

                if (isset($this->targetLabels[$name])) {
                    $ids[] = $this->targetLabels[$name];

                    continue;
                }

                $seeded = $this->seedLabel($target, $label, $actorId);

                if ($seeded !== null) {
                    $ids[] = $seeded;
                }
            }
        }

        if ($ids === []) {
            return;
        }

        $copy->labels()->sync(array_unique($ids));
    }

    /**
     * Define one of the source board's labels on a board this copy just made.
     *
     * ⚠️ NULL UNLESS THIS COPY MADE THE BOARD. On any other target an unmatched
     * label is dropped, which is the rule the class docblock states.
     *
     * ⚠️ MATCHED CASE-INSENSITIVELY BEFORE DEFINING, because that is the rule
     * TaskSpaceService::createLabel() enforces on the way in: a board that has
     * "Urgent" refuses "urgent". Without this check a source board carrying both
     * would seed the first and have the second REFUSED — and a refusal thrown
     * from here would abandon the whole copy over one tag. The scan is linear
     * over one board's labels and only runs on an exact-match miss.
     *
     * ⚠️ AND A REFUSAL IS SWALLOWED, not raised. The per-board rules are the
     * settings screen's, they are checked against a board this copy is still
     * building, and the class's standing answer to "this one detail will not
     * fit" is to drop the detail rather than lose the section. Same stance as
     * the stale select choice in {@see copyFields()}.
     *
     * @param Space $target
     * @param object $label The source label row: name, color.
     * @param int $actorId
     * @return int|null The label id to attach, or null to drop the tag.
     */
    private function seedLabel(Space $target, object $label, int $actorId): ?int
    {
        if (!$this->seeding) {
            return null;
        }

        $name = (string) $label->name;
        // ⚠️ {@see TextFold}, NOT `mb_strtolower()`, FOR THE SAME REASON THIS
        // SCAN EXISTS AT ALL. It is here to keep a name the target board
        // already has from reaching {@see TaskSpaceService::createLabel()},
        // whose duplicate guard asks `lower(name)` — and `mb_strtolower()`
        // answers a different string for `İstanbul` than `lower()` answers for
        // an ASCII `Istanbul`, so the scan missed the match, `createLabel()`
        // refused, and the refusal is SWALLOWED below: the tag was silently
        // dropped from every copied task instead of being seeded.
        $lower = TextFold::fold($name);

        foreach ($this->targetLabels ?? [] as $known => $id) {
            if (TextFold::fold((string) $known) === $lower) {
                // ⚠️ CACHED UNDER THE NAME THAT WAS ASKED FOR, not only the one
                // that answered. Without this the scan is the only thing that
                // can resolve "urgent" against a board holding "Urgent", so it
                // runs again for every remaining task that carries the variant.
                $this->targetLabels[$name] = (int) $id;

                return (int) $id;
            }
        }

        $made = $this->structure->defineLabel(
            $target,
            $name,
            $label->color === null ? null : (string) $label->color,
            $actorId
        );

        if ($made === null) {
            return null;
        }

        $this->targetLabels[$name] = (int) $made->id;

        return (int) $made->id;
    }

    /**
     * The followers who can see the target board.
     *
     * @param Task $source
     * @param Task $copy
     * @param Space $target
     * @return void
     */
    private function copyFollowers(Task $source, Task $copy, Space $target): void
    {
        // access-checked: as copyLabels().
        $admins = DB::table('followers')
            ->where('task_id', $source->id)
            ->pluck('user_id')
            ->all();

        $allowed = array_values(array_filter(
            array_map('intval', $admins),
            fn (int $adminId): bool => $this->canSee($target, $adminId)
        ));

        if ($allowed === []) {
            return;
        }

        $copy->followers()->sync($allowed);
    }

    /**
     * The custom-field answers, for fields the target board also defines.
     *
     * ⚠️ MATCHED ON NAME **AND** TYPE. A `select` called "Stage" and a `text`
     * called "Stage" are two different questions, and writing one's answer into
     * the other is a value no control on the target board can draw.
     *
     * ⚠️ UNLESS THIS COPY MADE THE BOARD, in which case an unmatched field is
     * DEFINED there rather than dropped — see {@see seedField()}. Its choices
     * come with it, so the select-choice check below normally passes by
     * construction rather than by luck.
     *
     * ⚠️ NORMALLY, NOT ALWAYS. The seed round-trips the choices through
     * TaskFieldService::encodeChoices(), which trims each label and cuts it to
     * 60 characters — so a source field whose choices were written around that
     * service (a legacy row, a fixture) can arrive offering a TRUNCATED label
     * that the untouched stored answer no longer matches, and the answer is
     * dropped on a board this very call defined. Every field the settings
     * screen made is already within those limits, which is why this is the
     * exception and not the rule.
     *
     * @param Task $source
     * @param Task $copy
     * @param Space $target
     * @param int $actorId
     * @return void
     */
    private function copyFields(Task $source, Task $copy, Space $target, int $actorId): void
    {
        // access-checked: as copyLabels().
        $answers = DB::table('field_values')
            ->join('field_definitions', 'field_definitions.id', '=', 'field_values.field_id')
            ->where('field_values.task_id', $source->id)
            ->select([
                'field_values.value',
                'field_definitions.id as field_id',
                'field_definitions.name',
                'field_definitions.type',
            ])
            ->get();

        if ($answers->isEmpty()) {
            return;
        }

        $sameBoard = (int) $source->space_id === (int) $target->id;
        $rows = [];

        foreach ($answers as $answer) {
            if ($sameBoard) {
                $rows[] = $this->answerRow($copy, (int) $answer->field_id, $answer->value, $actorId);

                continue;
            }

            $field = $this->matchingField($target, (string) $answer->name, (string) $answer->type)
                ?? $this->seedField($target, $answer, $actorId);

            if ($field === null) {
                continue;
            }

            // ⚠️ AND A CHOICE THE TARGET DOES NOT OFFER IS NOT AN ANSWER. Two
            // boards can both define a select called "Stage" and mean different
            // things by it — [Draft, Review] against [New, Done] — and the
            // name-and-type match above cannot tell them apart. Writing "Review"
            // into the second is exactly the value no control there can draw:
            // the cell renders blank and the next save silently replaces it.
            // TaskFieldService refuses the same string on the way in; this is
            // the same rule, in the answering form, because a whole section
            // must not fail to copy over one stale choice.
            if ($field->type === FieldDefinition::TYPE_SELECT
                && !in_array(trim((string) $answer->value), $field->choices(), true)) {
                continue;
            }

            $rows[] = $this->answerRow($copy, (int) $field->id, $answer->value, $actorId);
        }

        if ($rows !== []) {
            DB::table('field_values')->insert($rows);
        }
    }

    /**
     * One `task_field_values` row, as the insert wants it.
     *
     * @param Task $copy
     * @param int $fieldId
     * @param mixed $value
     * @param int $actorId
     * @return array<string, mixed>
     */
    private function answerRow(Task $copy, int $fieldId, $value, int $actorId): array
    {
        return [
            'task_id' => $copy->id,
            'field_id' => $fieldId,
            'value' => $value,
            'updated_by' => $actorId,
            'updated_at' => now(),
        ];
    }

    /**
     * The target board's field of the same name and type, if it has one.
     *
     * ⚠️ THE MODEL, not the id: the caller has to ask a `select` what it
     * actually offers before writing an answer into it. See copyFields().
     *
     * @param Space $target
     * @param string $name
     * @param string $type
     * @return FieldDefinition|null
     */
    private function matchingField(Space $target, string $name, string $type): ?FieldDefinition
    {
        return $this->targetFields($target)[$name . "\0" . $type] ?? null;
    }

    /**
     * Define one of the source board's fields on a board this copy just made.
     *
     * ⚠️ THROUGH TaskFieldService, never a raw insert. The per-board limit, the
     * name rules, the type allowlist and the choice encoding are that service's,
     * and a definition written around it would be one the settings screen cannot
     * edit. The `template_key` travels for the same reason it exists: My Tasks
     * recognises two boards' "Status" as one question by it, and a copied board
     * that lost it would be a board My Tasks cannot group.
     *
     * ⚠️ THE DEFINITION IS RE-READ HERE rather than joined into copyFields()'s
     * query. That query runs for every task on every copy; this runs once per
     * field per copy, and only on the one path that seeds. Widening the common
     * query to carry two columns the common path never reads would also make it
     * name every column of a table whose shape the test fixtures only partly
     * build — a coupling paid for by every caller, for one caller's benefit.
     *
     * ⚠️ THE CHOICES COME FROM THE MODEL, not from the stored string. `options`
     * is this product's own encoding and TaskFieldService::create() expects the
     * decoded pairs — given the raw JSON it would split it on newlines and store
     * the punctuation as choices.
     *
     * ⚠️ AND THE SOURCE BOARD'S COLUMN ORDER IS RESTORED AFTERWARDS.
     * TaskFieldService::create() positions a new field last, which here is the
     * order the WALK met the answers — first task's first answer first. A board
     * whose columns read Stage, Owner, Budget would come back Budget, Stage,
     * Owner because that is the order the work happened to be answered in.
     * Copying the source's own `position` puts them back; gaps are harmless,
     * since definitionsFor() orders by `position` then `id`.
     *
     * ⚠️ AND A REFUSAL IS SWALLOWED. See {@see seedLabel()}: a section with more
     * distinct fields than a board may hold loses the overflow column, not the
     * copy.
     *
     * @param Space $target
     * @param object $answer The joined row: field_id, name, type.
     * @param int $actorId
     * @return FieldDefinition|null The definition to answer, or null to drop.
     */
    private function seedField(Space $target, object $answer, int $actorId): ?FieldDefinition
    {
        if (!$this->seeding) {
            return null;
        }

        $name = (string) $answer->name;
        $type = (string) $answer->type;

        // access-checked: the source board's edit rights were asserted in
        // duplicate(), and this row is the definition behind an answer on a
        // task of it.
        $source = FieldDefinition::find((int) $answer->field_id);

        if ($source === null) {
            return null;
        }

        $made = $this->structure->defineField($target, $source, $actorId);

        if ($made === null) {
            return null;
        }

        // ⚠️ REMEMBERED, NOT WRITTEN. The source's own RANK decides the ORDER
        // the seeded columns end up in — see {@see reseatSeededFields()}, which
        // applies it once the copy knows all of them — but writing it straight
        // onto the row would put the copy's columns among the target board's
        // own, in an order neither board asked for. The reorder at the end
        // spreads a fresh sequence over just these, which is what a rank makes
        // cheap and what the old index could not do without renumbering the
        // whole board.
        $this->seededOrder[(int) $made->id] = (string) ($source->rank ?? '');

        $this->targetFields[$name . "\0" . $type] = $made;

        return $made;
    }

    /**
     * Put the seeded columns into the order the source board reads in, and
     * number them 0..n-1 so the board is a normal board afterwards.
     *
     * ⚠️ THE WALK'S ORDER IS NOT THE BOARD'S. Fields are seeded as the copy
     * meets ANSWERS — first task's first answer first — so a source board whose
     * columns read Stage, Owner, Budget comes back Budget, Stage, Owner purely
     * because of which task happened to be answered first.
     *
     * ⚠️ AND ONLY THE ANSWERED ONES ARE HERE, so the source's numbers are a
     * SUBSET with holes in it. Sorting by them and renumbering from zero keeps
     * the reading order without inheriting the holes, which is what leaves
     * `TaskFieldService::create()`'s row-count placement correct for every field
     * added afterwards.
     *
     * @param Space $target
     * @param int $actorId
     * @return void
     */
    private function reseatSeededFields(Space $target, int $actorId): void
    {
        if ($this->seededOrder === []) {
            return;
        }

        $order = $this->seededOrder;

        // ⚠️ `strcmp()`, NEVER `asort()`. These are RANKS, and PHP compares two
        // numeric strings NUMERICALLY: `'9' <=> '11'` is -1 here and +1 in the
        // database, so `asort()` would restore an order the source board does
        // not have. {@see \App\Services\Ordering\RankOrder::compare()} is the
        // product's one answer to this and carries the argument.
        //
        // ksort first so a tie on the source rank falls back to the order the
        // fields were made in; PHP's sorts are stable, so uasort keeps it.
        ksort($order);
        uasort($order, static fn (string $a, string $b): int => RankOrder::compare($a, $b));

        // Through the service that owns the rule, like every other step here:
        // reorder() renumbers 0..n-1 and announces the change, where a hand
        // -written UPDATE would be a second set of invariants to keep in step.
        $this->fields->reorder($target, array_keys($order), $actorId);

        $this->seededOrder = [];
    }

    /**
     * The target board's field definitions, keyed by name and type.
     *
     * ⚠️ ONE QUERY FOR THE WHOLE COPY. Asked per answer per task, this was the
     * heaviest thing in the transaction — see {@see self::$targetFields}.
     *
     * ⚠️ NO `deleted_at` HERE, and that is not an omission: a field definition
     * has no such column. It is deleted outright, with its answers — see
     * 2026_08_18_165747_create_task_custom_field_tables.
     *
     * ⚠️ A NUL IN THE KEY, so a field called "Stage" of type `text` and one
     * called "Stage\0text" — which nothing can type — cannot collide.
     *
     * @param Space $target
     * @return array<string, FieldDefinition>
     */
    private function targetFields(Space $target): array
    {
        if ($this->targetFields !== null) {
            return $this->targetFields;
        }

        $this->targetFields = [];

        // access-checked: the actor's edit right on the target board was
        // asserted in duplicate(), and this is scoped to it.
        foreach (FieldDefinition::query()->where('space_id', $target->id)->get() as $field) {
            $this->targetFields[(string) $field->name . "\0" . (string) $field->type] = $field;
        }

        return $this->targetFields;
    }

    /**
     * The target board's own labels, `name => id`.
     *
     * ⚠️ THE FIRST OF A REPEATED NAME WINS, which is the same answer the query
     * this replaces gave: `whereIn('name', …)` returned every match and
     * `sync()` deduplicated. Nothing stops two labels on one board sharing a
     * name, and either is as legal to attach as the other.
     *
     * @param Space $target
     * @return array<string, int>
     */
    private function targetLabels(Space $target): array
    {
        if ($this->targetLabels !== null) {
            return $this->targetLabels;
        }

        $this->targetLabels = [];

        // access-checked: as targetFields().
        foreach (Label::query()->where('space_id', $target->id)->get(['id', 'name']) as $label) {
            $this->targetLabels[(string) $label->name] ??= (int) $label->id;
        }

        return $this->targetLabels;
    }

    /**
     * Whether an admin may see the board the copy is going to.
     *
     * ⚠️ MEMOISED FOR THE COPY. A board's followers are largely the same people
     * on every task in it, so asked per follower per row this was the same
     * handful of answers fetched hundreds of times.
     *
     * @param Space $target
     * @param int $adminId
     * @return bool
     */
    private function canSee(Space $target, int $adminId): bool
    {
        return $this->canSeeTarget[$adminId]
            ??= $this->access->canView((int) $target->id, $adminId);
    }

    /**
     * The files, once every row is committed.
     *
     * ⚠️ A FILE PER ROW, never a second row pointing at the same path. Deleting
     * an attachment deletes the file it names, so two rows sharing one would
     * make removing a file from the copy remove it from the original.
     *
     * ⚠️ AND A FILE THAT CANNOT BE COPIED IS SKIPPED, not fatal. The rows are
     * already committed; throwing here would leave the reader with a section
     * they can see and an error saying it did not happen.
     *
     * @param array<int, array{0: Task, 1: Task}> $pending
     * @param int $actorId
     * @return void
     */
    private function copyAttachments(array $pending, int $actorId): void
    {
        if ($pending === []) {
            return;
        }

        // ⚠️ ONE QUERY FOR EVERY SOURCE TASK, not one per pair. The file copies
        // themselves are unavoidably per file; reading which files there are is
        // not, and a 2,000-task section asked that question 2,000 times to find
        // that most of them had none.
        //
        // access-checked: every $source is a task of the board whose edit right
        // duplicate() asserted, and this reads only their own files.
        $byTask = Attachment::query()
            ->whereIn('task_id', array_map(fn (array $pair): int => (int) $pair[0]->id, $pending))
            ->get()
            ->groupBy(fn (Attachment $file): int => (int) $file->task_id);

        foreach ($pending as [$source, $copy]) {
            foreach ($byTask->get((int) $source->id, []) as $file) {
                $this->attachments->duplicateTo($file, $copy, $actorId);
            }
        }
    }

    /**
     * @param int $spaceId
     * @param int $actorId
     * @return void
     * @throws TaskAccessDenied
     */
    private function assertCanEdit(int $spaceId, int $actorId): void
    {
        // ⚠️ THE TWO REFUSALS, in this order, exactly as TaskSpaceService
        // spells them. An admin with no role at all must be told the space does
        // not exist — a 403 confirms that it does, which is the one thing a
        // private board may not do.
        if (!$this->access->canView($spaceId, $actorId)) {
            throw TaskAccessDenied::invisible($spaceId, $actorId);
        }

        if (!$this->access->canEdit($spaceId, $actorId)) {
            throw TaskAccessDenied::needsRole($spaceId, $actorId, SpaceMember::ROLE_EDITOR);
        }
    }
}
