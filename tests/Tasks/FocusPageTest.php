<?php

namespace SentientOS\Tests\Tasks;

use App\Models\User;
use App\Models\Task;
use App\Models\Space;
use App\Models\SpaceMember;
use App\Services\FocusPick;
use App\Services\FocusTimerPreferences;
use App\Services\TaskAccessService;
use App\Services\TaskDependencyService;
use App\Services\TaskEventRecorder;
use App\Services\TaskNotifier;
use App\Services\TaskService;
use App\Services\TaskSpaceService;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Illuminate\Testing\TestResponse;
use Inertia\Testing\AssertableInertia;
use Tests\Tasks\Concerns\BuildsTaskFieldSchema;
use Tests\TestCase;

/**
 * Focus: the one page in the product that shows a single task.
 *
 * ⚠️ WHAT IS PINNED HERE IS MOSTLY WHAT THE PAGE DOES **NOT** DRAW. The feature
 * is the absence — a reader arrives because choosing between eleven things is
 * the expensive step — so a change that quietly added a second task, a count or
 * a queue would break nothing a conventional test asserts. Several of these
 * assert on what is missing for that reason.
 *
 * ⚠️ THE PAGE IS REACT NOW (work surfaces page 3), SO READING THE RESPONSE
 * BODY AS HTML PROVES NOTHING HERE. `assertInertia()`/`inertiaProps()` read
 * the props instead — see dev-docs/2026-09-06-pijuapp-work-surfaces.md §4.3
 * and §6, and `tests/Tasks/ActivityPageTest.php`, which this file's idiom is
 * copied from.
 *
 * Run with:
 *   PIJU_TEST_SUFFIX=<you> php vendor/bin/phpunit tests/Tasks/FocusPageTest.php
 */
final class FocusPageTest extends TestCase
{
    use BuildsTaskFieldSchema;

    private const MIGRATIONS = [
        '2026_08_17_153236_create_task_teams_and_spaces',
        '2026_08_18_203900_add_personal_admin_to_task_spaces',
        '2026_08_17_155804_create_task_sections_and_tasks',
        '2026_08_23_120000_create_task_space_links',
        '2026_08_23_150000_drop_section_and_position_from_tasks',
        '2026_08_18_210000_add_project_activity_to_tasks',
        '2026_08_18_214500_create_task_time_entries',
        '2026_08_18_165746_add_type_and_approval_to_tasks',
        ...self::FIELD_MIGRATIONS,
        '2026_08_17_172540_create_task_collaboration_tables',
        '2026_08_31_120000_add_space_id_to_task_events',
        '2026_08_31_140000_allow_board_rows_in_task_events',
        '2026_08_24_082314_add_comment_id_to_task_attachments',
        '2026_08_18_103730_create_task_notifications_table',
        // ⚠️ THE PAGE REFUSES TO HAND OUT BLOCKED WORK, so the table it asks
        // has to exist. TaskDependencyService answers "nothing is blocked" when
        // it is missing, which would make the blocked-task case below pass
        // vacuously rather than fail.
        '2026_08_23_065133_create_task_dependencies',
        // The card carries this reader's timer settings, read on every render.
        '2026_08_27_140000_create_task_focus_preferences_table',
        // Turns every `user_id` above into `user_id`. Its POSITION here does
        // not matter — buildSchema() runs it last whatever the order.
        '2026_09_01_092000_rename_task_admin_columns_to_user',
    ];

    private TaskAccessService $access;
    private TaskService $tasks;
    private TaskSpaceService $spaces;

    private User $reader;
    private User $boss;
    private int $sharedId = 0;
    private int $personalId = 0;

    protected function setUp(): void
    {
        parent::setUp();


        $this->buildSchema();

        $this->access = app(TaskAccessService::class);
        $this->access->flush();
        $this->spaces = new TaskSpaceService($this->access, new TaskNotifier($this->access));
        $this->tasks = new TaskService($this->access, new TaskEventRecorder(), new TaskNotifier($this->access));

        $this->reader = $this->admin('reader', ['module_tasks_view', 'module_tasks_edit']);
        $this->boss = $this->admin('boss', ['module_tasks_view', 'module_tasks_edit']);
        $this->access->flush();

        $this->sharedId = (int) $this->spaces->create(['name' => 'Demo board'], (int) $this->boss->id)->id;
        $this->spaces->addMember(
            Space::find($this->sharedId),
            (int) $this->reader->id,
            SpaceMember::ROLE_EDITOR,
            (int) $this->boss->id
        );
        $this->access->flush();

        $this->personalId = (int) $this->spaces->personalFor((int) $this->reader->id)->id;

        // ⚠️ NO DEMO BOARD, AND WITHOUT THIS EVERY ASSERTION BELOW IS ABOUT ONE.
        // SeedTasksDemoSpace gives a reader who has never been here a private
        // board of example tasks on their first page view — and one of those
        // examples is deliberately overdue ("This one is late, and says so"),
        // so Focus, which offers the single most pressing thing, offered it
        // instead of the fixture's. The tests here are about how Focus CHOOSES,
        // which is a question about this reader's own work.
        $this->withoutMiddleware(\App\Http\Middleware\SeedTasksDemoSpace::class);
    }

    /**
     * ⚠️ THE WHOLE POINT: the late one, and not the other three.
     */
    public function test_it_shows_the_most_pressing_task_and_only_the_next_card_preview(): void
    {
        $this->make('Late already', '-3 days');
        $next = $this->make('Due today', 'today');
        $next->update(['description' => 'Next **brief**']);
        $this->tasks->create($this->personalId, ['title' => 'Preview step', 'parent_task_id' => (int) $next->id], (int) $this->reader->id);
        $this->make('Due next month', '+30 days');

        $response = $this->focusResponse();

        $response->assertInertia(fn (AssertableInertia $page) => $page
            ->component('App/Focus')
            ->where('task.title', 'Late already')
            ->etc());

        // ⚠️ A BOOLEAN, NEVER A COUNT — the controller's own rule. The moment
        // `more` grows into a number this assertion is the one that catches it.
        $this->assertIsBool($response->inertiaProps()['more']);

        $payload = (string) json_encode($response->inertiaProps());
        $this->assertSame('Due today', $response->inertiaProps()['nextTitle']);
        $this->assertSame('Due today', $response->inertiaProps()['nextPreview']['title']);
        $this->assertSame('Next **brief**', $response->inertiaProps()['nextPreview']['description']);
        $this->assertArrayHasKey('prose', $response->inertiaProps()['nextPreview']);
        $this->assertSame('Preview step', $response->inertiaProps()['nextPreview']['steps'][0]['title']);
        $this->assertStringNotContainsString('Due next month', $payload);
    }

    /**
     * ⚠️ A LIST IS A RECORD; ONE TASK ON A SCREEN IS AN INSTRUCTION. "Do this,
     * it is already done" is not one.
     */
    public function test_a_finished_task_is_never_the_one_it_offers(): void
    {
        $done = $this->make('Already finished', '-9 days');
        $this->tasks->complete($done, (int) $this->reader->id);

        $this->make('Still open', '-1 day');

        $response = $this->focusResponse();

        $response->assertInertia(fn (AssertableInertia $page) => $page
            ->where('task.title', 'Still open')
            ->etc());
        $this->assertStringNotContainsString('Already finished', (string) json_encode($response->inertiaProps()));
    }

    /**
     * ⚠️ THE FILTER THAT WOULD BE EASIEST TO LEAVE OUT. A task waiting on
     * somebody else's is precisely a wall — the reader cannot start it, however
     * late it is — and handing them one is this page failing at its only job.
     */
    public function test_it_never_offers_work_that_is_blocked(): void
    {
        $blocked = $this->tasks->create($this->sharedId, [
            'title' => 'Blocked on the boss',
            'assigned_to' => (int) $this->reader->id,
            'due_date' => Carbon::today()->subDays(20)->format('Y-m-d'),
        ], (int) $this->boss->id);
        $blocker = $this->tasks->create($this->sharedId, ['title' => 'The bosss bit'], (int) $this->boss->id);

        // The reader is an editor on this board, which is what link() asserts.
        app(TaskDependencyService::class)->link($blocked, $blocker, (int) $this->reader->id);

        $this->make('Actually startable', '-1 day');

        $response = $this->focusResponse();

        $response->assertInertia(fn (AssertableInertia $page) => $page
            ->where('task.title', 'Actually startable')
            ->etc());
        $this->assertStringNotContainsString('Blocked on the boss', (string) json_encode($response->inertiaProps()));
    }

    /**
     * ⚠️ THE DOOR IN THE WALL. Drawing a parent while hiding its open sub-tasks
     * would recreate on this page the exact problem it exists to solve.
     */
    public function test_the_chosen_tasks_open_steps_are_drawn_under_it(): void
    {
        $parent = $this->make('Write the annual report', '-2 days');

        $this->tasks->create($this->personalId, [
            'title' => 'Pull last years figures',
            'parent_task_id' => (int) $parent->id,
        ], (int) $this->reader->id);

        $shut = $this->tasks->create($this->personalId, [
            'title' => 'Book the meeting room',
            'parent_task_id' => (int) $parent->id,
        ], (int) $this->reader->id);
        $this->tasks->complete($shut, (int) $this->reader->id);

        $response = $this->focusResponse();

        $response->assertInertia(fn (AssertableInertia $page) => $page
            ->has('steps', 1)
            ->where('steps.0.title', 'Pull last years figures')
            ->etc());

        // A finished step is a record, and this screen is an instruction.
        $this->assertStringNotContainsString('Book the meeting room', (string) json_encode($response->inertiaProps()));
    }

    /**
     * ⚠️ THE BRIEF IS WHAT THE TITLE LEFT OUT. A reader handed "Write the
     * annual report" and nothing else has to leave for the task page to find
     * out what it means, and leaving is the move this screen exists to save
     * them.
     */
    public function test_the_chosen_tasks_description_is_drawn_under_its_title(): void
    {
        $task = $this->make('Write the annual report', '-2 days');
        $task->description = 'The figures from last year are in the shared drive.';
        $task->save();

        $this->assertSame(
            'The figures from last year are in the shared drive.',
            $this->focusProps()['description']
        );
    }

    /**
     * ⚠️ MARKDOWN AND THE FACTS TO DRAW IT, NEVER FINISHED HTML. The browser
     * draws it with `toHtml()` — the one parse that also picks the line a
     * tick flips — so a server-rendered copy would be a second renderer
     * counting boxes of its own. Escaping is `html.ts`'s, pinned by the
     * fixture's `xss` cases.
     */
    public function test_the_description_ships_as_markdown_with_its_prose(): void
    {
        $task = $this->make('Write the annual report', '-2 days');
        $task->description = "## Where to start\n\n- The figures <@{$this->boss->id}>\n- <@999999>";
        $task->save();

        $props = $this->focusProps();

        $this->assertSame($task->description, $props['description']);
        $this->assertArrayNotHasKey('descriptionHtml', $props);
        // ⚠️ `people` IS NEVER A DIRECTORY: only ids the body names, only
        // people this reader shares a workspace with.
        $this->assertSame([(string) $this->boss->id], array_map('strval', array_keys((array) $props['prose']['people'])));
        $this->assertArrayHasKey('unknown', $props['prose']);
    }

    /**
     * ⚠️ NOTHING IS DRAWN FOR A TASK THAT HAS NO BRIEF. An empty block would be
     * a heading over nothing and a control offering to open it. `description`
     * is null, and `toHtml()` draws it as nothing at all.
     */
    public function test_a_task_with_no_description_draws_no_block_for_one(): void
    {
        $this->make('Write the annual report', '-2 days');

        $this->assertNull($this->focusProps()['description']);
    }

    /**
     * ⚠️ THE WHOLE OF IT, CLIPPED IN THE STYLESHEET AND NOT ON THE SERVER. The
     * control that opens it has nothing to hand the reader if the text it was
     * about never reached the document — and a truncation of Markdown cuts
     * mid-tag on prose that is a list.
     */
    public function test_a_long_description_reaches_the_page_whole(): void
    {
        $task = $this->make('Write the annual report', '-2 days');
        $task->description = implode("\n\n", array_map(
            static fn (int $line): string => "Paragraph number {$line} of the brief.",
            range(1, 12)
        ));
        $task->save();

        $html = $this->focusProps()['description'];

        $this->assertStringContainsString('Paragraph number 1 of the brief.', $html);
        $this->assertStringContainsString('Paragraph number 12 of the brief.', $html);
    }

    /**
     * ⚠️ A CHECKLIST IN THE BRIEF IS TICKABLE HERE, and it is the one thing on
     * this card drawn by the renderer and edited in place. `descriptionCanTick`
     * is the whole of the permission now: the container frees the boxes only
     * when it is true, and writes the description with that one box flipped
     * through the update route, with `base`. The strikethrough is `.tasks-markdown`'s own rule and needs
     * nothing drawn here.
     */
    public function test_a_reader_who_may_edit_is_given_live_checkboxes(): void
    {
        $task = $this->make('Write the annual report', '-2 days');
        $task->description = "- [ ] the figures\n- [x] the photos";
        $task->save();

        $props = $this->focusProps();

        $this->assertTrue($props['descriptionCanTick']);
        $this->assertSame("- [ ] the figures\n- [x] the photos", $props['description']);
        $this->assertSame(route('app.items.update', $task->id), $props['task']['writes']['update']);
        $this->assertArrayNotHasKey('box', $props['task']['writes']);
    }

    /**
     * ⚠️ AND A READER WHO MAY NOT EDIT IS GIVEN A PICTURE OF ONE.
     * `descriptionCanTick` is false, so nothing on the client ever frees the
     * boxes `toHtml()` writes `disabled` — a viewer is never offered a control
     * the server would refuse.
     */
    public function test_a_reader_who_may_only_look_is_given_dead_checkboxes(): void
    {
        $watched = (int) $this->spaces->create(['name' => 'Theirs'], (int) $this->boss->id)->id;
        $this->spaces->addMember(
            Space::find($watched),
            (int) $this->reader->id,
            SpaceMember::ROLE_VIEWER,
            (int) $this->boss->id
        );
        $this->access->flush();

        $task = $this->tasks->create($watched, [
            'title' => 'Read the minutes',
            'description' => '- [ ] the figures',
        ], (int) $this->boss->id);

        $response = $this->focusResponse(['task' => (string) $task->id]);

        $response->assertInertia(fn (AssertableInertia $page) => $page
            ->where('task.title', 'Read the minutes')
            ->etc());
        $this->assertFalse($response->inertiaProps()['descriptionCanTick']);
    }

    /**
     * Pressing past one hands over the next.
     */
    public function test_skipping_moves_on_to_the_next_candidate(): void
    {
        $first = $this->make('The late one', '-4 days');
        $this->make('The one after it', 'today');

        $response = $this->focusResponse(['skip' => (string) $first->id]);
        $this->assertSame($first->title, $response->inertiaProps()['nextTitle']);

        $response->assertInertia(fn (AssertableInertia $page) => $page
            ->where('task.title', 'The one after it')
            ->etc());
        $this->assertNotSame($first->id, $response->inertiaProps()['task']['id']);
    }

    /**
     * ⚠️ THE READER CAME HERE BECAUSE THEY COULD NOT CHOOSE. "You have skipped
     * everything" would be a dead end at exactly the wrong moment, so the list
     * wraps — and the page says so rather than serving the first one again in
     * silence, which would read as the button having failed.
     */
    public function test_skipping_past_everything_wraps_and_says_so(): void
    {
        $one = $this->make('First', '-4 days');
        $two = $this->make('Second', 'today');

        $this->focusResponse(['skip' => $one->id . ',' . $two->id])
            ->assertInertia(fn (AssertableInertia $page) => $page
                ->where('task.title', 'First')
                ->where('wrapped', true)
                ->where('labels.wrapped', __('app.focus_wrapped'))
                ->etc());
    }

    /**
     * And an ordinary skip is not announced as a wrap.
     */
    public function test_an_ordinary_skip_says_nothing_about_wrapping(): void
    {
        $one = $this->make('First', '-4 days');
        $this->make('Second', 'today');

        $this->focusResponse(['skip' => (string) $one->id])
            ->assertInertia(fn (AssertableInertia $page) => $page->where('wrapped', false)->etc());
    }

    /** Only the next card is previewed, never the full candidate queue. */
    public function test_a_deck_is_drawn_when_there_is_another_task_under_this_one(): void
    {
        $this->make('The late one', '-4 days');
        $this->make('The one after it', 'today');

        $response = $this->focusResponse();

        $response->assertInertia(fn (AssertableInertia $page) => $page->where('more', true)->etc());
        $this->assertSame('The one after it', $response->inertiaProps()['nextTitle']);
    }

    /**
     * ⚠️ AND NOT UNDER THE LAST ONE. A deck there would be this page telling
     * the reader their day is longer than it is, on the one screen whose whole
     * claim is that it is not doing that.
     */
    public function test_the_last_task_is_drawn_with_nothing_under_it(): void
    {
        $this->make('The only one', '-4 days');

        $this->focusResponse()->assertInertia(fn (AssertableInertia $page) => $page->where('more', false)->etc());
    }

    /**
     * ⚠️ BLOCKED WORK IS NOT WORK, AND SO IT IS NOT DEPTH EITHER. The page
     * would never hand this reader the other task — `openBlockersFor()` has
     * already rejected it — so an edge under the card promising one would be
     * offering something the button cannot deliver.
     */
    public function test_a_blocked_second_task_puts_nothing_under_the_card(): void
    {
        $this->make('The one to do', '-4 days');

        $waiting = $this->tasks->create($this->sharedId, [
            'title' => 'Waiting on somebody',
            'assigned_to' => (int) $this->reader->id,
            'due_date' => Carbon::today()->format('Y-m-d'),
        ], (int) $this->boss->id);
        $blocker = $this->tasks->create($this->sharedId, ['title' => 'The bosss bit'], (int) $this->boss->id);

        app(TaskDependencyService::class)->link($waiting, $blocker, (int) $this->reader->id);

        $this->focusResponse()->assertInertia(fn (AssertableInertia $page) => $page->where('more', false)->etc());
    }

    /**
     * ⚠️ AN EMPTY PLATE IS THE BEST POSSIBLE RESULT HERE, so it reads as an
     * answer rather than as a dead end.
     */
    public function test_an_empty_plate_is_a_real_answer(): void
    {
        $this->focusResponse()->assertInertia(fn (AssertableInertia $page) => $page
            ->where('task', null)
            ->where('empty.title', __('app.focus_none'))
            ->etc());
    }

    /**
     * ⚠️ A BOARD THE READER CAN OPEN IS NOT A BOARD WHOSE EVERY TASK IS THEIRS.
     * The page draws from the same set My tasks does, and this is the rule that
     * set exists to keep. Checked across the WHOLE payload, not one prop — a
     * title reaching the wire anywhere is the same leak.
     */
    public function test_it_never_offers_somebody_elses_work(): void
    {
        $this->tasks->create($this->sharedId, [
            'title' => 'The bosss own job',
            'assigned_to' => (int) $this->boss->id,
            'due_date' => Carbon::today()->subMonth()->format('Y-m-d'),
        ], (int) $this->boss->id);

        $response = $this->focusResponse();

        $response->assertInertia(fn (AssertableInertia $page) => $page
            ->where('task', null)
            ->where('empty.title', __('app.focus_none'))
            ->etc());

        $this->assertStringNotContainsString('The bosss own job', (string) json_encode($response->inertiaProps()));
    }

    /**
     * ⚠️ `?skip=` ARRIVES FROM A URL BAR. A page that 500s on its own query
     * string is worse than one that ignores it.
     */
    public function test_a_nonsense_skip_list_is_ignored_rather_than_fatal(): void
    {
        $this->make('Still here', '-1 day');

        $this->focusResponse(['skip' => 'nonsense,-4,0'])
            ->assertInertia(fn (AssertableInertia $page) => $page->where('task.title', 'Still here')->etc());
        $this->focusResponse(['skip' => str_repeat('9,', 400)])
            ->assertInertia(fn (AssertableInertia $page) => $page->where('task.title', 'Still here')->etc());
    }

    /**
     * ⚠️ THE PAGE MUST NOT CREATE THE PERSONAL BOARD. /tasks/mine and
     * /tasks/mine/settings take the product's documented exemption for a GET
     * that writes, and both say a third route should not.
     */
    public function test_opening_it_never_makes_a_personal_space(): void
    {
        $fresh = $this->admin('newcomer', ['module_tasks_view', 'module_tasks_edit']);
        $this->access->flush();

        $before = (int) Space::query()->whereNotNull('personal_user_id')->count();

        $this->actingAs($fresh)->get('/focus')->assertStatus(200);

        $this->assertSame(
            $before,
            (int) Space::query()->whereNotNull('personal_user_id')->count()
        );
    }

    /**
     * ⚠️ AND THE SKIP LIST IS CAPPED IN THE URL IT WRITES, not merely in the
     * one it reads — an uncapped "Show me another" grows its own href on every
     * press until the request line is refused.
     */
    public function test_the_link_it_writes_carries_a_capped_skip_list(): void
    {
        $task = $this->make('The only one', '-1 day');

        $skipHref = $this->focusProps(['skip' => implode(',', range(100, 100 + FocusPick::MAX_SKIPPED + 10))])['skipHref'];

        $this->assertNotNull($skipHref, 'The page built no "show me another" link.');
        // ⚠️ `/focus`, NOT `/tasks/focus`. The page is at the root of the
        // application host here — `route:list` says so.
        $this->assertStringStartsWith('/focus?', $skipHref);

        parse_str((string) parse_url($skipHref, PHP_URL_QUERY), $parsed);
        $ids = explode(',', (string) ($parsed['skip'] ?? ''));

        $this->assertLessThanOrEqual(FocusPick::MAX_SKIPPED, count($ids));
        $this->assertContains((string) $task->id, $ids);
    }

    /**
     * ⚠️ A TASK THE READER NAMED BEATS THE RANKING. That is the whole point of
     * the right-click menu's "Open in focus": they are looking at the thing
     * they want to sit down with, and the page's opinion about what is most
     * pressing is not being asked for.
     */
    public function test_a_named_task_is_shown_instead_of_the_ranked_pick(): void
    {
        $this->make('The one the ranking would pick', '-30 days');
        $wanted = $this->make('The one I actually want', '+90 days');

        $response = $this->focusResponse(['task' => (string) $wanted->id]);

        $response->assertInertia(fn (AssertableInertia $page) => $page
            ->where('task.title', 'The one I actually want')
            ->etc());
        $this->assertSame('The one the ranking would pick', $response->inertiaProps()['nextTitle']);
    }

    /**
     * ⚠️ AND A NAMED TASK IS SHOWN EVEN WHEN IT IS BLOCKED. The blocked filter
     * is about what this page PICKS — handing somebody a wall they did not
     * choose is the failure it prevents. A reader who right-clicked a blocked
     * task and asked for it has already made that judgement.
     */
    public function test_a_named_task_is_shown_even_when_it_is_blocked(): void
    {
        $blocked = $this->tasks->create($this->sharedId, [
            'title' => 'Blocked but asked for',
            'assigned_to' => (int) $this->reader->id,
        ], (int) $this->boss->id);
        $blocker = $this->tasks->create($this->sharedId, ['title' => 'The bosss bit'], (int) $this->boss->id);

        app(TaskDependencyService::class)->link($blocked, $blocker, (int) $this->reader->id);

        $this->focusResponse(['task' => (string) $blocked->id])
            ->assertInertia(fn (AssertableInertia $page) => $page
                ->where('task.title', 'Blocked but asked for')
                ->etc());
    }

    /**
     * ⚠️ 404 WHEN IT IS NOT THEIRS TO SEE, rather than quietly showing another.
     * A named id is an explicit request for one resource — the posture
     * `/tasks/t/{id}` takes, through the same scope — and substituting a
     * different task would be the page answering a question nobody asked.
     */
    public function test_naming_a_task_the_reader_cannot_see_is_a_404(): void
    {
        $theirs = $this->tasks->create($this->sharedId, [
            'title' => 'The bosss own job',
            'assigned_to' => (int) $this->boss->id,
        ], (int) $this->boss->id);

        $this->spaces->removeMember(
            Space::find($this->sharedId),
            (int) $this->reader->id,
            (int) $this->boss->id
        );
        $this->access->flush();
        \App\Services\Admin\AdminAuthService::clearCache();

        $this->actingAs($this->reader)
            ->get('/focus?task=' . $theirs->id)
            ->assertStatus(404);
    }

    /**
     * ⚠️ THE COMMONEST WAY A NAMED TASK IS GONE IS THAT THE READER JUST
     * FINISHED IT. Done reloads this page and the reload carries the same
     * `?task=`, so a 404 there would answer a successful completion with an
     * error. It falls back to the ranking and says why.
     */
    public function test_finishing_the_named_task_falls_back_rather_than_erroring(): void
    {
        $done = $this->make('The one I just finished', '-2 days');
        $this->make('What is next', '-1 day');

        $this->tasks->complete($done, (int) $this->reader->id);

        $this->focusResponse(['task' => (string) $done->id])
            ->assertInertia(fn (AssertableInertia $page) => $page
                ->where('task.title', 'What is next')
                ->where('askedIsDone', true)
                ->where('labels.askedDone', __('app.focus_asked_done'))
                ->etc());
    }

    /**
     * ⚠️ AND "Show me another" DROPS THE NAMED TASK. Carrying it forward would
     * make the one control that changes the task the one control that could
     * not.
     */
    public function test_show_me_another_does_not_carry_the_named_task(): void
    {
        $wanted = $this->make('The one I asked for', '-2 days');

        $skipHref = $this->focusProps(['task' => (string) $wanted->id])['skipHref'];

        $this->assertStringStartsWith('/focus?skip=', $skipHref);
        $this->assertStringNotContainsString('task=' . $wanted->id, $skipHref);
    }

    /**
     * ⚠️ A NONSENSE `?task=` IS IGNORED, not fatal — it arrives from a URL bar
     * like `?skip=` does. A well-formed id naming nothing is the case that
     * 404s; a word is not an id at all.
     */
    public function test_a_nonsense_task_parameter_is_ignored(): void
    {
        $this->make('Still here', '-1 day');

        foreach (['nonsense', '0', '-5'] as $value) {
            $this->focusResponse(['task' => $value])
                ->assertInertia(fn (AssertableInertia $page) => $page
                    ->where('task.title', 'Still here')
                    ->etc());
        }
    }

    /**
     * ⚠️ THE ONE PROPERTY OF THE TIMER WORTH A FEATURE TEST. `timer.logTime`
     * is the only thing that authorises a time entry, and it must be off for a
     * reader who has never opened Settings › Focus — because what it authorises
     * is a countdown writing into `task_time_entries`, which is what the
     * workspace reports hours from. A default of on would make that decision
     * for every instance without anybody taking it.
     */
    public function test_the_timer_is_not_allowed_to_log_until_it_is_turned_on(): void
    {
        $this->make('Something to sit at', '-1 day');

        $this->focusResponse()->assertInertia(fn (AssertableInertia $page) => $page
            ->where('timer.logTime', false)
            ->etc());
    }

    /**
     * And it turns on when the reader says so, not before.
     */
    public function test_turning_logging_on_is_what_authorises_the_entry(): void
    {
        $this->make('Something to sit at', '-1 day');

        app(FocusTimerPreferences::class)->remember((int) $this->reader->id, 15, 3, true);

        $this->focusResponse()->assertInertia(fn (AssertableInertia $page) => $page
            ->where('timer.logTime', true)
            // And the reader's own length reaches the button, not the default 25.
            ->where('timer.minutes', 15)
            ->etc());
    }

    /**
     * ⚠️ THE ENTRY IS DATED WITH THE SERVER'S DAY, not the browser's. A reader
     * an hour the other side of midnight would otherwise file the afternoon's
     * work against yesterday.
     */
    public function test_the_card_carries_the_servers_today_for_the_entry(): void
    {
        $this->make('Something to sit at', '-1 day');

        $this->focusResponse()->assertInertia(fn (AssertableInertia $page) => $page
            ->where('timer.today', Carbon::today()->format('Y-m-d'))
            ->etc());
    }

    /**
     * ⚠️ SEEDED WITH A REAL BRIEF AND A REAL SET OF STEPS, NOT ON THE DEV
     * DEFAULTS. dev-docs/2026-09-06-pijuapp-work-surfaces.md §3.6 names the
     * trap by name: a payload measured on a one-line title and no steps goes
     * green and ships an unbounded description or step list unmeasured.
     */
    public function test_the_props_are_small_enough_to_ship(): void
    {
        $task = $this->make('A task with plenty going on', '-1 day');
        $task->description = implode("\n\n", array_map(
            static fn (int $line): string => "Paragraph number {$line} of a considerably longer brief than "
                . 'the usual fixture, written to see what the props payload actually costs once there is '
                . 'real prose on the card and not just a title.',
            range(1, 40)
        ));
        $task->save();

        for ($i = 1; $i <= 6; $i++) {
            $this->tasks->create($this->personalId, [
                'title' => 'Step ' . $i . ' of the plan',
                'parent_task_id' => (int) $task->id,
            ], (int) $this->reader->id);
        }

        $response = $this->focusResponse();
        $bytes = strlen((string) json_encode($response->inertiaProps()));

        // Printed once so the checkpoint in
        // dev-docs/2026-09-06-pijuapp-work-surfaces.md §4.3 can record it
        // without re-running the suite.
        fwrite(STDERR, sprintf("\n[FocusPageTest] props payload: %d bytes\n", $bytes));

        $this->assertLessThan(
            200_000,
            $bytes,
            sprintf('the props payload was %d bytes, over the 200 kB budget', $bytes)
        );
    }

    /**
     * ⚠️ ONE CHIP, ONE CLOCK. `due.label` is {@see \App\Services\DueLabel}'s
     * word and `due.late` is the red beside it, and they were answered on two
     * different clocks: the word on the reader's day (`$readerNow`, resolved
     * at the top of `show()`), the flag on `Task::isOverdue()`'s old
     * `Carbon::today()` — the SERVER's day, the STORAGE zone. A reader whose
     * date is not UTC's therefore got "Today" printed inside a chip painted
     * late, on the one screen in the product that shows a single task.
     *
     * ⚠️ AND IT TAKES A ZONE-CARRYING CLOCK TO SEE THAT. `phpunit.xml` pins
     * `PIJU_TIMEZONE=UTC` and no fixture sets `users.timezone`, so a fake
     * answering UTC for every reader puts both clocks on one day and cannot
     * tell them apart — {@see \Tests\Tasks\ReaderDayRequiredTest}'s own
     * docblock records that mistake being made once already. Four zones, two
     * either side of UTC.
     */
    public function test_the_due_chips_word_and_its_late_flag_agree_on_the_readers_day(): void
    {
        $task = $this->tasks->create($this->personalId, [
            'title' => 'Due on the reader\'s own day',
            // The one date every reader below is on: bindClock() reads
            // '09:00' IN each zone, so all four are on 2026-09-15 locally
            // however far their UTC date has drifted.
            'due_date' => '2026-09-15',
        ], (int) $this->reader->id);

        foreach (['America/Los_Angeles', 'America/New_York', 'Europe/Rome', 'Pacific/Auckland'] as $zone) {
            $this->bindReaderZone($zone, '2026-09-15 09:00:00');

            $props = $this->focusProps(['task' => (string) $task->id]);
            $due = $props['task']['due'];

            $this->assertSame(
                __('app.when_today'),
                $due['label'],
                "a $zone reader was not told a task due on their own day was due today."
            );

            $this->assertFalse(
                $due['late'],
                "a $zone reader saw a task due on their own day flagged late, under a chip"
                    . ' reading "' . $due['label'] . '".'
            );
        }
    }

    /**
     * ⚠️ AND THE FLAG STILL MEANS SOMETHING. The fix cannot have been "call
     * nothing late": the day before the reader's own is late in every zone,
     * and is NAMED yesterday by the word beside it.
     */
    public function test_work_the_reader_is_actually_behind_on_is_still_flagged(): void
    {
        $task = $this->tasks->create($this->personalId, [
            'title' => 'Genuinely behind',
            'due_date' => '2026-09-14',
        ], (int) $this->reader->id);

        foreach (['America/Los_Angeles', 'Europe/Rome', 'Pacific/Auckland'] as $zone) {
            $this->bindReaderZone($zone, '2026-09-15 09:00:00');

            $due = $this->focusProps(['task' => (string) $task->id])['task']['due'];

            $this->assertSame(__('app.when_yesterday'), $due['label'], $zone);
            $this->assertTrue($due['late'], "a $zone reader was not told yesterday's work was late.");
        }
    }

    // --------------------------------------------------------------- helpers

    /**
     * A clock that puts every reader in one real zone, at one moment of it.
     *
     * ⚠️ THE ZONE IS PART OF THE ANSWER. A fake handing back UTC for
     * everybody is a fake of the one reader this product does not have —
     * {@see \Tests\Tasks\ReaderDayRequiredTest::bindClock()} states the whole
     * of it, and this is the single-reader shape of the same thing.
     */
    private function bindReaderZone(string $zone, string $at): void
    {
        $this->app->bind(\App\Contracts\HostClock::class, fn (): \App\Contracts\HostClock => new class ($at, $zone) implements \App\Contracts\HostClock {
            public function __construct(private readonly string $at, private readonly string $zone)
            {
            }

            public function timezoneFor(int $userId): \DateTimeZone
            {
                return new \DateTimeZone($this->zone);
            }

            public function nowFor(int $userId): \Carbon\CarbonImmutable
            {
                return \Carbon\CarbonImmutable::parse($this->at, $this->timezoneFor($userId));
            }
        });
    }

    /**
     * @param array<string, string> $query
     * @param User|null $as
     * @return TestResponse
     */
    private function focusResponse(array $query = [], ?User $as = null): TestResponse
    {
        $url = '/focus' . ($query === [] ? '' : '?' . http_build_query($query));

        return $this->actingAs($as ?? $this->reader)->get($url)->assertStatus(200);
    }

    /**
     * @param array<string, string> $query
     * @param User|null $as
     * @return array<string, mixed>
     */
    private function focusProps(array $query = [], ?User $as = null): array
    {
        return $this->focusResponse($query, $as)->inertiaProps();
    }

    /**
     * One task, on the reader's own board, due relative to today.
     *
     * @param string $title
     * @param string $due A strtotime-able offset, or 'today'.
     * @return Task
     */
    private function make(string $title, string $due): Task
    {
        return $this->tasks->create($this->personalId, [
            'title' => $title,
            'due_date' => Carbon::parse($due === 'today' ? 'today' : $due)->format('Y-m-d'),
        ], (int) $this->reader->id);
    }

    private function buildSchema(): void
    {
        // Nothing to build: the baseline migration owns the schema, and
        // Tests\TestCase runs it once per suite. This method used to
        // assemble the tables by requiring migration files by name.
        \App\Support\Settings::clearCache();
    }

    private function admin(string $name, array $permissions): User
    {
        $id = (int) DB::table('users')->insertGetId([
            'username' => $name,
            'email' => $name . '@example.test',
            'full_name' => ucfirst($name),
        ]);

        // ⚠️ THE MEMBERSHIP IS UNCONDITIONAL, AND THIS LOOPED OVER THE OLD
        // MODULE PERMISSIONS TO WRITE IT. Every entry wrote the same row —
        // `insertOrIgnore`, so two grants meant one membership — and an EMPTY
        // list wrote none at all, which made "an admin with no permissions" a
        // person in no workspace by accident. There is no module gate here
        // (see Tests\Concerns\BuildsTaskSchema::admin(), which says so at
        // length); a fixture that wants somebody outside builds them
        // deliberately.
        DB::table('tenant_users')->insertOrIgnore([
            'tenant_id' => self::TENANT,
            'user_id' => $id,
            'role' => 'member',
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        return User::findOrFail($id);
    }
}
