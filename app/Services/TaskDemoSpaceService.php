<?php

namespace App\Services;

use App\Contracts\HostClock;
use App\Models\Task;
use App\Services\Ordering\Rank;
use App\Models\Space;
use App\Models\SpaceMember;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Schema;
use Throwable;

/**
 * The board an admin is given to learn the product on.
 *
 * A new admin's first Tasks page is empty, and an empty board teaches nothing:
 * every control the product has — sub-tasks, drag, filters, sort, the three
 * views, labels, custom fields, repeats, dependencies, files, the schedule chip
 * — needs something on screen to act on. So the first time somebody who may
 * write opens the product, they are given one private board with work already in
 * it, and the work says what to try.
 *
 * ⚠️ AN ORDINARY SPACE, deliberately, exactly as a personal one is. It is
 * private, its owner is the admin it was made for, and `demo_user_id` grants
 * and refuses nothing: they may rename it, share it, fill it with real work or
 * delete it the same afternoon. Two questions read that column and no others —
 * "was this admin seeded already" and "may these tasks reach an inbox".
 *
 * ⚠️ SEEDED ONCE, AND NEVER REBUILT. The record of having seeded is a row in
 * `task_preferences`, not the board itself: deleting the board is the reader
 * saying they are done with it, and a seeder that read the board's absence
 * would put it back on their next page load, for ever.
 *
 * ⚠️ IT NOTIFIES NOBODY. Every row here is written directly rather than through
 * `TaskService`, `TaskDependencyService` and `TaskAttachmentService`, because a
 * seed that went through them would assign a dozen tasks to somebody, mail them
 * a dozen times about work that does not exist, and record a timeline of it.
 * For the same reason the demo board is kept out of the deadlines bell and the
 * daily digest (`TaskDeadlineService`) and out of the reminder scan
 * (`TaskReminderService`) — which is what lets a card here carry a real one.
 *
 * @package App\Services
 */
class TaskDemoSpaceService
{
    /** How many slots the demo composes into any one group. */
    private const DEMO_SLOTS = 16;

    /** @var array<int, string>|null */
    private ?array $demoRanks = null;

    /**
     * The per-admin "already seeded" marker, in the product's own task_preferences store.
     *
     * ⚠️ THE AUTHORITY, not the board. Its value is `1` for a seed that worked,
     * `failed` for one that threw, and `existing` for an admin who was already
     * using the product when this feature landed
     * (`2026_08_22_151500_mark_existing_admins_demo_seeded`). All three mean "do
     * not try again", which is the only thing any caller asks it; the words are
     * there so a row can be told from the next one by whoever reads the table.
     */
    public const SEEDED_SETTING = 'demo_seeded';

    /**
     * @param TaskAccessService $access
     */
    public function __construct(private readonly TaskAccessService $access)
    {
    }

    /**
     * Give this admin their demo board, if they have never had one.
     *
     * ⚠️ NEVER THROWS. This runs on an ordinary page load, so a failure to seed
     * has to cost the reader a demo board and nothing else — never the page
     * they asked for. A throw is logged, the admin is marked seeded, and the
     * product carries on empty, which is what it did before this existed.
     *
     * @param int $adminId
     * @return Space|null The board just made, or null when none was.
     */
    public function ensureFor(int $adminId): ?Space
    {
        if ($adminId <= 0 || !config('tasks.demo_space.enabled', true)) {
            return null;
        }

        // ⚠️ EDIT, not view. A viewer cannot tick a box, drag a card or write a
        // comment, so a board of "try this" would be a board of refusals. They
        // get the module as it is until somebody grants them more.
        if (!$this->access->canEditApp($adminId)) {
            return null;
        }

        if ($this->alreadySeeded($adminId)) {
            return null;
        }

        try {
            $space = DB::transaction(fn (): Space => $this->seed($adminId));
        } catch (Throwable $e) {
            Log::warning('Tasks demo space could not be seeded', [
                'user_id' => $adminId,
                'error' => $e->getMessage(),
            ]);

            // Marked anyway. A page view is not a place to retry a failing
            // write on every load; the log above is where the fault is read.
            $this->markSeeded($adminId, 'failed');

            return null;
        }

        $this->markSeeded($adminId, '1');
        $this->access->flush();

        return $space;
    }

    /**
     * Whether this admin has already been given one.
     *
     * ⚠️ Also true for an admin who already owns a demo board without the
     * marker — the column is checked as a second source so an instance seeded
     * before this setting existed, or one whose marker was cleared by hand, is
     * not seeded twice.
     *
     * @param int $adminId
     * @return bool
     */
    public function alreadySeeded(int $adminId): bool
    {
        // ⚠️ NULL IS "SEEDED", NOT "NOT SEEDED". The store answers null when it
        // cannot be read at all — no table on this instance yet — and a board
        // nobody can record having made is a board that would be made again on
        // every page load.
        $marked = app(TaskPreferences::class)->has($adminId, self::SEEDED_SETTING);

        if ($marked === null) {
            return true;
        }

        if ($marked) {
            return true;
        }

        // access-checked: keyed to the admin asking, and a demo board is theirs
        // by definition — this reads no space anybody else can own. Trashed
        // rows count: the unique key sees them, so a soft-deleted board is
        // still a board that cannot be replaced.
        return Space::withTrashed()->where('demo_user_id', $adminId)->exists();
    }

    /**
     * Record that this admin has had their turn.
     *
     * @param int $adminId
     * @param string $value
     * @return void
     */
    private function markSeeded(int $adminId, string $value): void
    {
        // ⚠️ THE THREE WORDS SURVIVE THE JSON COLUMN. `1`, `failed` and
        // `existing` all mean "do not seed again" and all three are read back
        // below; the store encodes and decodes them, so what goes in comes out.
        if (!app(TaskPreferences::class)->put($adminId, self::SEEDED_SETTING, $value)) {
            Log::warning('Tasks demo seed marker could not be written', [
                'user_id' => $adminId,
            ]);
        }
    }

    /**
     * Build the board and everything on it.
     *
     * @param int $adminId
     * @return Space
     */
    private function seed(int $adminId): Space
    {
        $space = $this->createSpace($adminId);
        $sections = $this->createSections((int) $space->id, $adminId);
        $labels = $this->createLabels((int) $space->id, $adminId);
        $effortField = $this->createEffortField((int) $space->id, $adminId);

        $this->createTasks((int) $space->id, $adminId, $sections, $labels, $effortField);

        return $space;
    }

    /**
     * The board itself, with its owner's membership row.
     *
     * ⚠️ Private, and the membership row is not decoration: a private space
     * with no members is reachable by NOBODY — not even a superadmin — so
     * seeding one without it would hand the reader a board they cannot open.
     *
     * @param int $adminId
     * @return Space
     */
    private function createSpace(int $adminId): Space
    {
        $space = new Space();
        $space->name = __('app.demo.space_name');
        $space->description = __('app.demo.space_description');
        $space->visibility = Space::VISIBILITY_PRIVATE;
        $space->owner_user_id = $adminId;
        $space->demo_user_id = $adminId;
        $space->icon = 'fas fa-star';
        $space->color = '#7c6cf5';
        $space->created_by = $adminId;
        $space->updated_by = $adminId;
        $space->created_at = now();
        $space->updated_at = now();
        $space->save();

        DB::table('space_members')->insert([
            'space_id' => $space->id,
            'user_id' => $adminId,
            'role' => SpaceMember::ROLE_OWNER,
            'created_by' => $adminId,
            'created_at' => now(),
        ]);

        return $space;
    }

    /**
     * The board's three columns.
     *
     * ⚠️ The last one is a done section, which is what makes dragging a card
     * into it complete the task — the one board behaviour that cannot be
     * described in a task's own description without somewhere to try it.
     *
     * @param int $spaceId
     * @param int $adminId
     * @return array<string, int> Key => section id.
     */
    private function createSections(int $spaceId, int $adminId): array
    {
        $rows = [
            'todo' => [__('app.demo.section_todo'), false],
            'doing' => [__('app.demo.section_doing'), false],
            'done' => [__('app.demo.section_done'), true],
        ];

        $ids = [];
        $slot = 0;

        foreach ($rows as $key => [$name, $isDone]) {
            // access-checked: an insert into the board this call just created,
            // which has no reader to scope against and discloses nothing.
            $ids[$key] = (int) DB::table('sections')->insertGetId([
                'space_id' => $spaceId,
                'name' => $name,
                'rank' => $this->demoRank($slot++),
                'is_done_section' => $isDone,
                'created_by' => $adminId,
                'created_at' => now(),
                'updated_by' => $adminId,
                'updated_at' => now(),
            ]);
        }

        return $ids;
    }

    /**
     * Three labels, so the picker and the label filter have a vocabulary.
     *
     * @param int $spaceId
     * @param int $adminId
     * @return array<string, int> Key => label id.
     */
    private function createLabels(int $spaceId, int $adminId): array
    {
        $rows = [
            'start' => [__('app.demo.label_start'), '#2f7d5b'],
            'try' => [__('app.demo.label_try'), '#2a6fb5'],
            'later' => [__('app.demo.label_later'), '#8a6d1f'],
        ];

        $ids = [];

        foreach ($rows as $key => [$name, $color]) {
            // access-checked: an insert into the board this call just created.
            $ids[$key] = (int) DB::table('labels')->insertGetId([
                'space_id' => $spaceId,
                'name' => $name,
                'color' => $color,
                'created_by' => $adminId,
                'created_at' => now(),
            ]);
        }

        return $ids;
    }

    /**
     * One custom field, so the board has a column of its own to sort, group and
     * filter by.
     *
     * @param int $spaceId
     * @param int $adminId
     * @return int|null The field id, or null where custom fields are absent.
     */
    private function createEffortField(int $spaceId, int $adminId): ?int
    {
        try {
            return (int) DB::table('field_definitions')->insertGetId([
                'space_id' => $spaceId,
                'name' => __('app.demo.field_effort'),
                'type' => 'select',
                'options' => json_encode([
                    __('app.demo.effort_small'),
                    __('app.demo.effort_medium'),
                    __('app.demo.effort_large'),
                ]),
                'created_by' => $adminId,
                'created_at' => now(),
                'updated_at' => now(),
            ]);
        } catch (Throwable $e) {
            // A partially-migrated instance has no custom fields yet. The rest
            // of the board is worth having without them.
            return null;
        }
    }

    /**
     * The work on the board, and the sub-tasks under it.
     *
     * ⚠️ THE DATES ARE RELATIVE TO THE SEED, which is what makes the board
     * teach anything: one task overdue, one due tomorrow, one a fortnight out.
     * Absolute dates would have every board seeded after the first month open
     * on nine overdue rows.
     *
     * ⚠️ AND "THE SEED" MEANS THE ADMIN'S DAY, NOT THE PROCESS'S — see the
     * anchor below.
     *
     * ⚠️ A CARD EARNS ITS PLACE BY TEACHING SOMETHING YOU CANNOT FIND BY
     * LOOKING. The board is a lesson, not a changelog: a control that is on
     * screen and says what it does needs no card, and a paragraph on a card
     * that is already here beats a new one. What survives that rule is the
     * grammar of quick add, the arithmetic behind "Start the copies on", what
     * the blocked count is counting, which files can be read without saving
     * them, and the four things the schedule chip holds besides a date. Each
     * of those is below because the screen does not say it anywhere.
     *
     * ⚠️ THE READING ORDER IS THE `position` NUMBERS, not the order of the
     * calls. A card added at the end of this method still has to be given the
     * place in its column where the lesson wants it read.
     *
     * @param int $spaceId
     * @param int $adminId
     * @param array<string, int> $sections
     * @param array<string, int> $labels
     * @param int|null $effortField
     * @return void
     */
    private function createTasks(
        int $spaceId,
        int $adminId,
        array $sections,
        array $labels,
        ?int $effortField
    ): void {
        // ⚠️ THE ANCHOR DAY IS THE ADMIN'S, AND IT WAS THE PROCESS'S. Every
        // date below is `$today` plus or minus a few days, and `Carbon::today()`
        // answers in `app.timezone` — UTC, the STORAGE zone, which is nobody's
        // day. An admin east of UTC was handed a board dated a day behind them:
        // the card that says "in two days" arriving tomorrow, the three-day bar
        // starting the day before yesterday. West of UTC the same slip costs the
        // board its one irreplaceable card — `task_overdue` is anchor MINUS one,
        // so for a reader in Los Angeles after five in the afternoon it landed
        // on their own today, and {@see \App\Models\Task::isOverdue()} is asked
        // of the reader's today: the card whose whole lesson is "a date in the
        // past is drawn in red" was drawn in black, calling itself late while it
        // was not.
        //
        // The same person, on the same clock, as the card's reminder a few
        // methods down ({@see self::reminderInstant()}): this board's admin, who
        // owns it, is named by `assigned_to` on its cards, and is the only
        // reader it will ever have. A board dated on their day is a board that
        // reads the way it is written.
        $today = app(HostClock::class)->nowFor($adminId)->startOfDay();

        // ⚠️ ASKED ONCE, AND IT DECIDES WHETHER TWO CARDS EXIST AT ALL. The
        // dependency pair is the only lesson here whose cards are ABOUT their
        // rows rather than about a control: "This one is waiting for two
        // things" is a false statement on a board where nothing was linked.
        // Every other optional on this board degrades to a card that still
        // reads correctly without it — a repeat rule, an answered field — so
        // those are seeded regardless and merely lose a detail. These two are
        // withheld instead, which leaves a gap in the `position` run: harmless,
        // because the columns order by position and never require it to be
        // dense.
        $canLink = $this->dependenciesAvailable();

        $welcome = $this->task($spaceId, $adminId, [
            'section_id' => $sections['todo'],
            'position' => 0,
            'title' => __('app.demo.task_welcome'),
            'description' => __('app.demo.task_welcome_body'),
            'priority' => Task::PRIORITY_HIGH,
        ]);
        $this->attachLabel((int) $welcome->id, $labels['start']);

        $drag = $this->task($spaceId, $adminId, [
            'section_id' => $sections['todo'],
            'position' => 1,
            'title' => __('app.demo.task_drag'),
            'description' => __('app.demo.task_drag_body'),
            'assigned_to' => $adminId,
            'due_date' => $today->copy()->addDays(2)->toDateString(),
            'priority' => Task::PRIORITY_MEDIUM,
        ]);
        $this->attachLabel((int) $drag->id, $labels['try']);

        $parent = $this->task($spaceId, $adminId, [
            'section_id' => $sections['todo'],
            'position' => 2,
            'title' => __('app.demo.task_subtasks'),
            'description' => __('app.demo.task_subtasks_body'),
            'assigned_to' => $adminId,
            'due_date' => $today->copy()->addDays(4)->toDateString(),
            'priority' => Task::PRIORITY_HIGH,
        ]);

        $this->task($spaceId, $adminId, [
            'parent_task_id' => $parent->id,
            'position' => 0,
            'title' => __('app.demo.subtask_done'),
            'completed_at' => now(),
            'completed_by' => $adminId,
        ]);

        $middle = $this->task($spaceId, $adminId, [
            'parent_task_id' => $parent->id,
            'position' => 1,
            'title' => __('app.demo.subtask_open'),
            'assigned_to' => $adminId,
        ]);

        // Two levels down, so the sub-task count beside a sub-task's name has
        // something to count. The list draws two levels and says so with that
        // badge; the drawer is where the third is read.
        $this->task($spaceId, $adminId, [
            'parent_task_id' => $middle->id,
            'position' => 0,
            'title' => __('app.demo.subtask_nested'),
        ]);

        // ⚠️ ONE HALF OF A PAIR, and the pair is wired together at the foot of
        // this method. A dependency is the one thing on this board that cannot
        // be taught by description: the chip on the row and the strike-through
        // in the panel only exist where real links do, and the rule they carry
        // — that the count is the UNFINISHED blockers and not the links — is
        // readable only on a task that has one of each.
        $blocked = $canLink ? $this->task($spaceId, $adminId, [
            'section_id' => $sections['todo'],
            'position' => 3,
            'title' => __('app.demo.task_blocked'),
            'description' => __('app.demo.task_blocked_body'),
            'assigned_to' => $adminId,
            'due_date' => $today->copy()->addDays(5)->toDateString(),
            'priority' => Task::PRIORITY_HIGH,
        ]) : null;

        if ($blocked !== null) {
            $this->attachLabel((int) $blocked->id, $labels['try']);
        }

        $filters = $this->task($spaceId, $adminId, [
            'section_id' => $sections['todo'],
            'position' => 4,
            'title' => __('app.demo.task_filters'),
            'description' => __('app.demo.task_filters_body'),
            'due_date' => $today->copy()->addDays(10)->toDateString(),
            'priority' => Task::PRIORITY_LOW,
        ]);
        $this->attachLabel((int) $filters->id, $labels['later']);
        $this->setField((int) $filters->id, $effortField, __('app.demo.effort_large'), $adminId);

        // Quick add is a keystroke and a button in the masthead, and its
        // grammar is not guessable: nobody types `>column` at a box that has
        // never told them it takes one.
        $quickAdd = $this->task($spaceId, $adminId, [
            'section_id' => $sections['todo'],
            'position' => 5,
            'title' => __('app.demo.task_quick_add'),
            'description' => __('app.demo.task_quick_add_body', ['app' => config('app.name')]),
            'assigned_to' => $adminId,
            'priority' => Task::PRIORITY_MEDIUM,
        ]);
        $this->attachLabel((int) $quickAdd->id, $labels['try']);

        // ⚠️ THE ONLY CARD WITH A SCHEDULE WORTH OPENING. Its body describes
        // five facts — day, time, reminder, repeat, length — and the chip that
        // holds them draws each one from a column, so a card that described
        // them without carrying them would open on an empty panel.
        $repeatDay = $today->copy()->addDays(7)->toDateString();
        $repeatTime = '10:00:00';

        $repeats = $this->task($spaceId, $adminId, [
            'section_id' => $sections['todo'],
            'position' => 6,
            'title' => __('app.demo.task_repeats'),
            'description' => __('app.demo.task_repeats_body'),
            'assigned_to' => $adminId,
            'due_date' => $repeatDay,
            'due_time' => $repeatTime,
            'priority' => Task::PRIORITY_MEDIUM,
        ]);
        $this->setWeeklyRepeat((int) $repeats->id, $adminId);
        $this->setReminderAndLength((int) $repeats->id, $adminId);

        $this->task($spaceId, $adminId, [
            'section_id' => $sections['doing'],
            'position' => 0,
            'title' => __('app.demo.task_overdue'),
            'description' => __('app.demo.task_overdue_body'),
            'assigned_to' => $adminId,
            'due_date' => $today->copy()->subDay()->toDateString(),
            'priority' => Task::PRIORITY_URGENT,
        ]);

        // The other half of the pair. In `doing` because that is what it is —
        // the thing being worked on that the card above is waiting for.
        $blocker = $canLink ? $this->task($spaceId, $adminId, [
            'section_id' => $sections['doing'],
            'position' => 1,
            'title' => __('app.demo.task_blocker'),
            'description' => __('app.demo.task_blocker_body'),
            'assigned_to' => $adminId,
            'due_date' => $today->copy()->addDays(3)->toDateString(),
            'priority' => Task::PRIORITY_HIGH,
        ]) : null;

        // ⚠️ IT SPANS THREE DAYS ON PURPOSE. A task with one date is a dot on
        // the calendar; only a `start_date` before the due date is drawn as a
        // bar, and the bar is what the card's second paragraph is about — the
        // grips, and the arrow keys behind them.
        $views = $this->task($spaceId, $adminId, [
            'section_id' => $sections['doing'],
            'position' => 2,
            'title' => __('app.demo.task_views'),
            'description' => __('app.demo.task_views_body'),
            'assigned_to' => $adminId,
            'start_date' => $today->copy()->subDay()->toDateString(),
            'due_date' => $today->copy()->addDay()->toDateString(),
            'priority' => Task::PRIORITY_MEDIUM,
        ]);
        $this->attachLabel((int) $views->id, $labels['try']);
        $this->setField((int) $views->id, $effortField, __('app.demo.effort_medium'), $adminId);

        // ⚠️ NO FILE IS SEEDED, and none should be. Attaching one means bytes
        // on the local disk per admin, written inside the transaction this
        // seed runs in and not rolled back with it, and TaskAttachmentService
        // records an event for every store — which is the one thing this
        // seeder must not do. So the lesson is what to TRY, on a card with an
        // empty attachments block already open for it.
        $files = $this->task($spaceId, $adminId, [
            'section_id' => $sections['doing'],
            'position' => 3,
            'title' => __('app.demo.task_files'),
            'description' => __('app.demo.task_files_body'),
            'assigned_to' => $adminId,
            'priority' => Task::PRIORITY_MEDIUM,
        ]);
        $this->attachLabel((int) $files->id, $labels['try']);

        // ⚠️ A CARD ABOUT A COLUMN, which is why it says which view to be in.
        // "Duplicate section" is in the section menu, and the section menu is
        // drawn by app.partials.list and nowhere else — a reader looking for
        // it on the board would not find it.
        $duplicate = $this->task($spaceId, $adminId, [
            'section_id' => $sections['doing'],
            'position' => 4,
            'title' => __('app.demo.task_duplicate'),
            'description' => __('app.demo.task_duplicate_body'),
            'priority' => Task::PRIORITY_LOW,
        ]);
        $this->attachLabel((int) $duplicate->id, $labels['later']);
        $this->setField((int) $duplicate->id, $effortField, __('app.demo.effort_small'), $adminId);

        // ⚠️ ITS BODY GROWS A PARAGRAPH ONLY WHERE THE LINKS DID. Wiring this
        // card in as the finished blocker gives its panel a Dependencies block
        // the original body never mentioned — and on an instance with no
        // links, that same paragraph would describe a section that is not
        // drawn. Same rule as the pair above, one card further on.
        $finishedBody = __('app.demo.task_finished_body');

        if ($canLink) {
            $finishedBody .= "\n\n" . __('app.demo.task_finished_blocking');
        }

        $finished = $this->task($spaceId, $adminId, [
            'section_id' => $sections['done'],
            'position' => 0,
            'title' => __('app.demo.task_finished'),
            'description' => $finishedBody,
            'assigned_to' => $adminId,
            'completed_at' => now(),
            'completed_by' => $adminId,
            'priority' => Task::PRIORITY_LOW,
        ]);

        // ⚠️ ONE OPEN BLOCKER AND ONE FINISHED ONE, and that is the lesson.
        // The chip on the blocked row reads 1 while the panel lists 2, because
        // a blocker that is done is not in the way — it is drawn ticked and
        // struck through and stops counting. Stated nowhere on screen, and
        // unreadable on a task that has only one kind.
        if ($blocked !== null && $blocker !== null) {
            $this->dependsOn((int) $blocked->id, (int) $blocker->id, $adminId);
            $this->dependsOn((int) $blocked->id, (int) $finished->id, $adminId);
        }
    }

    /**
     * One task, written straight to the table.
     *
     * ⚠️ AND ITS MEMBERSHIP, which is not optional. A row in `tasks` with no
     * row in `task_space_links` is invisible to every board query in the
     * product — the demo board would draw nothing at all, which is the one thing
     * a board built to show somebody what a board looks like must not do.
     *
     * ⚠️ THROUGH {@see \App\Services\TaskSpaceLinkService::createHome()},
     * NOT AN INSERT OF ITS OWN. This class writes its `tasks` rows directly
     * rather than through TaskService, which is what left it without a
     * membership in the first place — but the membership shape has exactly one
     * writer, and a second copy of that column list is a second place to miss a
     * rename. The module has already lost every task create on all three
     * instances to precisely that: `linked_at` was renamed and one copy was not
     * told. createHome() is also `updateOrInsert()`, so a re-run cannot collide
     * with `uniq_task_space_link` the way a bare insert would.
     *
     * @param int $spaceId
     * @param int $adminId
     * @param array<string, mixed> $attributes
     * @return Task
     */
    /**
     * An ascending rank for each slot the demo seeds into.
     *
     * ⚠️ THE DEMO WROTE NO RANK AT ALL, which was invisible while reads were
     * ordered by `position` and became wrong the moment stage 4 flipped them:
     * every seeded row carried the column default and the board a new reader
     * first opens drew in id order, not the order the demo composes. This is
     * the same omission {@see SectionDuplicator} had.
     *
     * @param int $slot
     * @return string
     */
    private function demoRank(int $slot): string
    {
        $this->demoRanks ??= Rank::sequence(null, null, self::DEMO_SLOTS);

        return $this->demoRanks[max(0, min($slot, self::DEMO_SLOTS - 1))];
    }

    private function task(int $spaceId, int $adminId, array $attributes): Task
    {
        $task = new Task();
        $task->space_id = $spaceId;
        $task->parent_task_id = $attributes['parent_task_id'] ?? null;
        $task->title = (string) $attributes['title'];
        $task->description = $attributes['description'] ?? null;
        $task->assigned_to = $attributes['assigned_to'] ?? null;
        $task->start_date = $attributes['start_date'] ?? null;
        $task->due_date = $attributes['due_date'] ?? null;
        $task->due_time = $attributes['due_time'] ?? null;
        $task->priority = $attributes['priority'] ?? Task::PRIORITY_MEDIUM;
        $task->completed_at = $attributes['completed_at'] ?? null;
        $task->completed_by = $attributes['completed_by'] ?? null;
        $task->created_by = $adminId;
        $task->updated_by = $adminId;
        $task->created_at = now();
        $task->updated_at = now();
        $task->save();

        app(TaskSpaceLinkService::class)->createHome(
            $task,
            $adminId,
            isset($attributes['section_id']) ? (int) $attributes['section_id'] : null
        );

        // access-checked: the membership was written one line up, by this call,
        // for a board this method just created.
        DB::table('space_links')
            ->where('task_id', (int) $task->id)
            ->where('space_id', $spaceId)
            ->update(['rank' => $this->demoRank((int) ($attributes['position'] ?? 0))]);

        return $task;
    }

    /**
     * Put a label on a task.
     *
     * @param int $taskId
     * @param int|null $labelId
     * @return void
     */
    private function attachLabel(int $taskId, ?int $labelId): void
    {
        if ($labelId === null) {
            return;
        }

        DB::table('label_task')->insert([
            'task_id' => $taskId,
            'label_id' => $labelId,
            'created_at' => now(),
        ]);
    }

    /**
     * Answer this board's custom field for one task.
     *
     * @param int $taskId
     * @param int|null $fieldId
     * @param string $value
     * @param int $adminId
     * @return void
     */
    private function setField(int $taskId, ?int $fieldId, string $value, int $adminId): void
    {
        if ($fieldId === null) {
            return;
        }

        try {
            DB::table('field_values')->insert([
                'task_id' => $taskId,
                'field_id' => $fieldId,
                'value' => $value,
                'updated_by' => $adminId,
                'updated_at' => now(),
            ]);
        } catch (Throwable $e) {
            // Same reason the definition is optional: a board without an
            // answered field is still a board.
        }
    }

    /**
     * The card's length, and its owner's own 30-minute reminder — a
     * `task_reminders` row since R3 of
     * dev-docs/2026-09-25-multiple-task-reminders.md, timed in the owner's
     * zone by {@see TaskReminders::replace()}. Nothing on a demo board is ever
     * delivered (`TaskReminderService` excludes it); the row is there so the
     * card's Reminders cell shows what its body describes.
     *
     * @param int $taskId
     * @param int $ownerId The admin this board is for.
     * @return void
     */
    private function setReminderAndLength(int $taskId, int $ownerId): void
    {
        try {
            // access-checked: keyed to a task this same seed created moments
            // ago on a board it also created — there is no reader to scope
            // against and no row here anybody else can own.
            DB::table('tasks')->where('id', $taskId)->update(['duration_minutes' => 90]);
            app(TaskReminders::class)->replace(Task::query()->findOrFail($taskId), $ownerId, [['offset' => 30]]);
        } catch (Throwable $e) {
            // ⚠️ LOGGED: a board quietly missing its lesson on production with
            // nothing in the log is a fault nobody can attribute.
            Log::warning('Tasks demo schedule card could not be given its reminder', [
                'task_id' => $taskId,
                'error' => $e->getMessage(),
            ]);
        }
    }

    /**
     * Whether this instance can hold a dependency at all.
     *
     * ⚠️ ASKED BEFORE THE CARDS ARE WRITTEN, not after the insert fails. The
     * two dependency cards describe their own rows — "waiting for two things",
     * "finish this and something else is freed" — so seeding them and
     * discovering afterwards that the link could not be written leaves a board
     * making a statement about itself that is not true. Every other optional
     * here is asked the other way round, by attempting the write, because
     * their cards survive the answer being no.
     *
     * `create_task_dependencies` is dated a day after this feature landed, and
     * a deploy checks out code before it migrates: an instance in that window
     * is the case this exists for.
     *
     * @return bool
     */
    private function dependenciesAvailable(): bool
    {
        try {
            return Schema::hasTable('dependencies');
        } catch (Throwable $e) {
            return false;
        }
    }

    /**
     * "This one cannot start until that one is finished."
     *
     * ⚠️ STRAIGHT TO THE TABLE, like everything else here. TaskDependencyService
     * records an event and notifies the assignee of the task that has just been
     * unblocked — correct everywhere else, and on this board it would be a bell
     * row about practice work on the reader's first morning.
     *
     * @param int $blockedId The task that waits.
     * @param int $blockerId The task that must finish first.
     * @param int $adminId
     * @return void
     */
    private function dependsOn(int $blockedId, int $blockerId, int $adminId): void
    {
        try {
            DB::table('dependencies')->insert([
                'blocked_task_id' => $blockedId,
                'blocker_task_id' => $blockerId,
                'created_by' => $adminId,
                'created_at' => now(),
            ]);
        } catch (Throwable $e) {
            // ⚠️ NOT THE MISSING TABLE — createTasks() checked for that before
            // it seeded either card, so anything arriving here is a fault
            // nobody predicted, on a board that now carries two cards claiming
            // a link it does not have. Logged for exactly that reason.
            Log::warning('Tasks demo dependency link could not be written', [
                'blocked_task_id' => $blockedId,
                'blocker_task_id' => $blockerId,
                'error' => $e->getMessage(),
            ]);
        }
    }

    /**
     * Make one task repeat weekly.
     *
     * `after_completion`, so nothing spawns until the reader finishes it —
     * `on_schedule` would have the scheduler produce occurrences of a practice
     * task on a board somebody may never open again.
     *
     * @param int $taskId
     * @param int $adminId
     * @return void
     */
    private function setWeeklyRepeat(int $taskId, int $adminId): void
    {
        try {
            DB::table('recurrences')->insert([
                'task_id' => $taskId,
                'frequency' => RecurrenceRule::WEEKLY,
                'interval' => 1,
                'weekdays' => null,
                'mode' => RecurrenceRule::AFTER_COMPLETION,
                'next_run_on' => null,
                'ends_on' => null,
                'max_occurrences' => null,
                'occurrences' => 0,
                'created_by' => $adminId,
                'created_at' => now(),
                'updated_at' => now(),
            ]);
        } catch (Throwable $e) {
            // A partially-migrated instance has no recurrences table. The task
            // stands on its own without the rule.
        }
    }
}
