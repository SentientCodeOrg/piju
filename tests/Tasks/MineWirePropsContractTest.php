<?php

namespace Tests\Tasks;

use App\Models\FieldDefinition;
use App\Models\Space;
use App\Models\Task;
use App\Models\User;
use App\Services\CalendarChip;
use App\Services\CalendarPreference;
use App\Services\MineWire;
use App\Services\MyTaskQuery;
use App\Services\RecurrenceRule;
use App\Services\TaskAccessService;
use App\Services\TaskSavedViewService;
use App\Services\TaskService;
use App\Services\TaskSpaceService;
use App\Services\TenantProvisioner;
use App\Support\Tenancy\TenantContext;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Tests\TestCase;

/**
 * `resources/js/web/app/mine/props.ts` says what a `/mine` response carries.
 * This says whether it is telling the truth.
 *
 * ⚠️ IT EXISTS BECAUSE NOTHING ELSE COULD SEE THE DRIFT. That file is stage
 * 0c's declaration of the wire format `App\Services\MineWire` produces, and
 * nothing imports it yet — stage 1's container is what will. So `vite build`
 * never reaches it, and `npm run test:web` is vitest, which does not typecheck.
 * A rename, a slimmed shape or a whole new key on the PHP side left it wrong
 * and every suite green: `MineByArea` went on saying `Record<string,
 * TaskRowTask[]>` for a full stage after {@see \App\Services\Mine\MineArea}
 * replaced those rows with `{ids, total}`, and the first draft of the file
 * typed the CONTROLLER's 64-key Blade array rather than the wire's own
 * per-view sets at all.
 *
 * ⚠️ SO THE TEST READS BOTH SOURCES AND COMPARES THEM, rather than asserting a
 * literal key list of its own — the shape {@see \Tests\Unit\Tasks\AssignablePayloadKeyTest}
 * already uses for the same class of bug (one side's word for the same thing).
 * Renaming a prop in PHP is allowed; renaming it on one side alone is not.
 * There is no third list here to forget to update.
 *
 * WHAT IS CHECKED
 *
 *   - the TOP-LEVEL key set of a real `MineWire::forView()` response, JSON-
 *     encoded, against `MineListProps` / `MineBoardProps` / `MineCalendarProps`
 *     / `MineTimelineProps` (each of which extends `MineCommonProps`), BOTH
 *     DIRECTIONS: a key the wire sends and the file does not declare fails, and
 *     so does a key the file declares and the wire never sends;
 *   - the NESTED shapes, wherever a response actually reaches one — every task
 *     row against `MineTaskRow`, every chip against `MineCalendarChip` (or
 *     `MineAgendaTimedChip` inside an agenda's lanes), every lane, section,
 *     person, saved view, field definition and so on. A nested key set can only
 *     be checked one way round: {@see \App\Services\Mine\TaskWireRow::toArray()}
 *     and {@see MineWire::slimCalendarChip()} both OMIT a key on its ordinary
 *     value, so absence is meaningful and only the REQUIRED (non-`?`) names can
 *     be demanded. Extra keys are always a failure.
 *
 * ⚠️ AND WHICH ANCHORS WERE REACHED IS ITSELF ASSERTED. A fixture that quietly
 * stopped producing sub-tasks, bars or a saved view would leave the nested half
 * of this test checking nothing while still passing, which is the failure mode
 * of every "assert if present" test ever written. {@see self::MUST_REACH} is
 * the list that must be non-empty by the end of the run.
 *
 * ⚠️ THE FOUR VIEWS ARE FETCHED THE WAY A CONTAINER FETCHES THEM — A REAL
 * `/mine` REQUEST, NOT A SECOND, HAND-BUILT CALL TO `forView()`. `/mine`
 * answers Inertia for every view now (the Blade page and `tasks.react_mine`
 * are both gone — see {@see \App\Services\MineWire}'s own class docblock),
 * so `MyTasksController::mine()` already calls `app(MineWire::class)->forView()`
 * itself, windowed exactly as a `list`/`board` container's own first fetch
 * is (`calendar`/`timeline` are never handed one — their "more" is a date
 * window, not a page). A second call from inside this test would be asking
 * `forView()` a question no request asks, over `$data` this test would have
 * to reconstruct by hand with no live source left to read it off — see
 * {@see self::wireFor()}'s own docblock for what used to supply it and why
 * that source is gone.
 */
final class MineWirePropsContractTest extends TestCase
{
    /** Where the declaration lives. */
    private const PROPS_FILE = 'resources/js/web/app/mine/props.ts';

    /** Which interface types each view's whole response. */
    private const PROPS_INTERFACE = [
        'list' => 'MineListProps',
        'board' => 'MineBoardProps',
        'calendar' => 'MineCalendarProps',
        'timeline' => 'MineTimelineProps',
        'matrix' => 'MineMatrixProps',
    ];

    /**
     * Nested anchors this fixture must actually reach, or the nested half of
     * this test is checking nothing. Every other anchor is checked wherever it
     * turns up and is allowed to be absent.
     */
    private const MUST_REACH = [
        // The page and its vocabularies.
        'MineSort',
        'MineGrouping',
        'MineFilters',
        'MineSpaceRef',
        'MineSpaceListItem',
        'MineLabelOption',
        'MineSavedView',
        'MineFieldDefinition',
        'MineColourMapEntry',
        'MineAssignableOption',
        'MineArmSummary',
        'MineAssignedSummary',
        // Rows and lanes.
        'MineTaskRow',
        'MinePerson',
        'MineSection',
        'MineListGroup',
        'MineColumnOrderItem',
        'MineLane',
        'MineDependencyLink',
        'MineTimelineWindow',
        // Calendar, which needs all four of this fixture's windows: `agenda`,
        // `daysAgenda` and `year` are each null on every window but their own.
        'MineCalendarWindow',
        'MineCalendarChip',
        'MineChipRef',
        'MineDayAgenda',
        'MineDaysAgenda',
        'MineDaysAgendaColumn',
        'MineAgendaHour',
        'MineAgendaTimedChip',
        // ⚠️ STAGE 4b — a `TimeBlock`'s own recurrence, reached only through
        // the one seeded block this fixture ties to a rule. Before this, the
        // fixture never produced a `type: 'time_block'` chip at all, so a
        // green run here was never evidence that MineCalendarChip's block
        // fields (block_id, open_url, focus_url, block_task*, recurrence)
        // agreed with the wire — see seedTimeBlocks().
        'MineBlockRecurrence',
        'MineYear',
        'MineYearMonth',
        'MineYearCell',
    ];

    private User $reader;
    private User $colleague;
    private int $workspaceA = 0;
    private int $workspaceB = 0;
    private int $personalSpaceId = 0;
    private int $colleagueBoardId = 0;
    private int $statusFieldId = 0;

    /** @var array<int, int> */
    private array $sectionIds = [];

    /** @var array<int, int> */
    private array $labelIds = [];

    /** Which nested interfaces this run actually looked at. @var array<string, int> */
    private array $reached = [];

    /**
     * Which TOP-LEVEL keys each interface was actually sent, unioned across
     * every window a test drove — see {@see assertEveryOptionalKeyWasSentSomewhere}.
     *
     * @var array<string, string[]>
     */
    private array $sent = [];

    /** props.ts with its comments stripped, read once. */
    private ?string $propsSource = null;

    protected function setUp(): void
    {
        parent::setUp();

        // A mid-month Wednesday noon, so every seed relative to today — the
        // "Late" task five days back above all — lands inside the visible
        // month grid whatever day the suite runs on.
        $this->travelTo(Carbon::parse('2026-06-17 12:00:00'));

        $this->withoutMiddleware(\App\Http\Middleware\SeedTasksDemoSpace::class);

        $readerId = (int) DB::connection('pgsql_provisioning')->table('users')->insertGetId([
            'username' => 'contract_reader',
            'email' => 'contract.reader@example.test',
            'full_name' => 'Contract Reader',
            'created_at' => now(),
            'updated_at' => now(),
        ]);
        $colleagueId = (int) DB::connection('pgsql_provisioning')->table('users')->insertGetId([
            'username' => 'contract_colleague',
            'email' => 'contract.colleague@example.test',
            'full_name' => 'Contract Colleague',
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        $provisioner = new TenantProvisioner();

        $this->workspaceA = $provisioner->workspace('Contract Org A', ownerId: $readerId);
        $this->workspaceB = $provisioner->workspace('Contract Org B', ownerId: $colleagueId);
        $provisioner->addMember($this->workspaceB, $readerId);

        $this->reader = User::findOrFail($readerId);
        $this->colleague = User::findOrFail($colleagueId);

        TenantContext::apply([$this->workspaceA, $this->workspaceB], $this->workspaceA);

        $this->personalSpaceId = (int) app(TaskSpaceService::class)->personalFor($readerId)->id;

        $this->seedVocabulary();
        $this->seedOwnWork();
        $this->seedAssignedWork();
        $this->seedSavedView();
        $this->seedTimeBlocks();

        app(TaskAccessService::class)->flush();
    }

    public function test_the_list_response_carries_exactly_what_props_ts_declares(): void
    {
        $this->assertViewAgrees('list');
        $this->assertEveryOptionalKeyWasSentSomewhere(self::PROPS_INTERFACE['list']);
    }

    public function test_board_ancestry_keeps_hidden_intermediate_parents_for_queued_deletion(): void
    {
        TenantContext::actIn($this->workspaceB);
        $tasks = app(TaskService::class);
        $actor = (int) $this->colleague->id;
        $root = $tasks->create($this->colleagueBoardId, ['title' => 'Ancestor', 'assigned_to' => $this->reader->id], $actor);
        $middle = $tasks->create($this->colleagueBoardId, ['title' => 'Hidden middle', 'parent_task_id' => $root->id], $actor);
        $leaf = $tasks->create($this->colleagueBoardId, ['title' => 'Visible leaf', 'parent_task_id' => $middle->id, 'assigned_to' => $this->reader->id], $actor);
        $wire = $this->wireFor('board', '');
        $rows = collect($wire['assignedGroup']['tasks'])->keyBy('id');
        $this->assertFalse($rows->has($middle->id));
        $this->assertArrayNotHasKey('deletionAncestorIds', $rows[$root->id]);
        $this->assertSame([(int) $middle->id, (int) $root->id], $rows[$leaf->id]['deletionAncestorIds']);

        TenantContext::actIn($this->workspaceB);
        $independentBoard = DB::table('spaces')->insertGetId([
            'name' => 'Independent branch', 'visibility' => Space::VISIBILITY_MODULE,
            'owner_user_id' => $actor, 'created_by' => $actor, 'updated_by' => $actor,
            'created_at' => now(), 'updated_at' => now(),
        ]);
        $link = (array) DB::table('space_links')->where('task_id', $middle->id)->first();
        unset($link['id']);
        $link['space_id'] = $independentBoard;
        $link['is_listed'] = true;
        DB::table('space_links')->insert($link);
        $wire = $this->wireFor('board', '');
        $rows = collect($wire['assignedGroup']['tasks'])->keyBy('id');
        $this->assertSame([(int) $middle->id], $rows[$leaf->id]['deletionAncestorIds'],
            'A listed intermediate parent preserves its whole branch from an ancestor deletion.');
    }

    public function test_the_board_response_carries_exactly_what_props_ts_declares(): void
    {
        $this->assertViewAgrees('board');
        $this->assertEveryOptionalKeyWasSentSomewhere(self::PROPS_INTERFACE['board']);
    }

    /**
     * `laneOrder` — dev-docs/2026-09-09-pijuapp-my-tasks.md §6 stage 3's own
     * fix — must preserve `TaskGrouping`'s deliberate bucket order, which
     * `array_keys($wire['byArea'])` does in PHP but which `Object.keys()`
     * cannot be trusted to reproduce once this crosses into JavaScript: the
     * ECMAScript spec enumerates a plain object's canonical-integer-looking
     * own keys first, ascending numerically, ahead of every other string key
     * in insertion order — reshuffling PHP's own deliberate arrangement the
     * moment a lane's key happens to look like a bare number. A CHECKBOX
     * field is the clearest case with a visible "right" and "wrong" answer:
     * `TaskGrouping::byField()` sorts its two buckets checked ('1') before
     * unchecked ('0') on purpose ("Checked first: 'is it done' is what a
     * checkbox column is read for", `TaskGrouping.php:769-781`) — the
     * opposite of ascending numeric order — so this is the test that would
     * have caught the defect: `laneOrder` has to keep that order intact onto
     * the wire, in full, regardless of what a naive enumeration of `byArea`
     * would answer downstream.
     *
     * ⚠️ A SELF-CONTAINED FIELD, NOT {@see self::$statusFieldId} — that one
     * ({@see self::seedVocabulary()}) is a SELECT field, and `byField()`
     * only special-cases {@see \App\Models\FieldDefinition::TYPE_CHECKBOX}.
     * Templated (a real `template_key`), because `/mine` only ever offers a
     * `?group=field.<id>` grouping for a CANONICAL field —
     * `MyTasksController::mine()`'s own `$canonicalFields` filter
     * (`->filter(fn ($field) => $field->isTemplated())`) feeds both
     * `TaskGrouping::withFields()`'s own `$allowed` list and
     * `TaskGrouping::from()`'s validation against it; an untemplated field's
     * own `field.<id>` key would fail that check and the grouping would
     * silently fall back to SECTION instead, which is not what this test is
     * about.
     *
     * ⚠️ IDENTIFIED BY THEIR OWN RAW `key`, NEVER BY POSITION OR BY THE MAP
     * KEY STRING. `MineArea::fromBuckets()` keys the wire map by
     * `nameKey ?? key`, and for a checkbox bucket `nameKey` is ALWAYS set
     * (`app.field_yes`/`app.field_no`) — so the map key a real response
     * carries is a lang KEY, not the raw `'1'`/`'0'` answer, and this test
     * does not assume otherwise. It finds each lane by its own `key` field
     * instead (which `MineArea::fromBuckets()` always carries verbatim) and
     * then asks only where THAT lane sits in `laneOrder` — a check that
     * holds regardless of what the map's own key strings turn out to be, and
     * regardless of how many OTHER lanes (this fixture's own six
     * `seedOwnWork()` tasks, which answer nothing for this brand new field
     * and so land in a third, "no answer" bucket) sit alongside the two
     * this test cares about.
     */
    public function test_lane_order_preserves_the_checked_first_order_for_a_checkbox_grouping(): void
    {
        TenantContext::actIn($this->workspaceA);

        $fieldId = (int) DB::table('field_definitions')->insertGetId([
            'space_id' => $this->personalSpaceId,
            'name' => 'Reviewed',
            'client_token' => sprintf('contract-field-checkbox-%s', uniqid('', true)),
            'type' => FieldDefinition::TYPE_CHECKBOX,
            'template_key' => 'reviewed_' . uniqid('', true),
            'rank' => 'f00002',
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        $readerId = (int) $this->reader->id;
        $tasks = app(TaskService::class);

        $checked = $tasks->create($this->personalSpaceId, ['title' => 'Reviewed already'], $readerId);
        $unchecked = $tasks->create($this->personalSpaceId, ['title' => 'Not reviewed yet'], $readerId);

        DB::table('field_values')->insert([
            ['task_id' => $checked->id, 'field_id' => $fieldId, 'value' => '1', 'updated_at' => now()],
            ['task_id' => $unchecked->id, 'field_id' => $fieldId, 'value' => '0', 'updated_at' => now()],
        ]);

        app(TaskAccessService::class)->flush();

        $wire = $this->wireFor('board', '&group=field.' . $fieldId);

        $this->assertArrayHasKey('laneOrder', $wire, 'MineWire::boardProps() must ship laneOrder.');
        $this->assertSame(
            array_map('strval', array_keys($wire['byArea'])),
            $wire['laneOrder'],
            'under a DERIVED grouping (this fixture\'s own field) laneOrder must match byArea\'s own '
            . 'keys, compared as STRINGS — never a bare array_keys(byArea), which PHP casts to int for '
            . 'any numeric-looking key and which MineWire::laneOrder() always guards against with '
            . '(string). This is not a claim about every grouping: under SECTION grouping laneOrder\'s '
            . 'arm never reads byArea at all (MineWire::laneOrder()\'s own docblock).'
        );

        $checkedLaneKey = null;
        $uncheckedLaneKey = null;

        foreach ($wire['byArea'] as $laneKey => $lane) {
            if (($lane['key'] ?? null) === '1') {
                $checkedLaneKey = $laneKey;
            } elseif (($lane['key'] ?? null) === '0') {
                $uncheckedLaneKey = $laneKey;
            }
        }

        $this->assertNotNull($checkedLaneKey, 'no lane in byArea carries the checked ("1") answer — the fixture\'s checkbox task did not reach the board.');
        $this->assertNotNull($uncheckedLaneKey, 'no lane in byArea carries the unchecked ("0") answer.');

        $checkedPosition = array_search($checkedLaneKey, $wire['laneOrder'], true);
        $uncheckedPosition = array_search($uncheckedLaneKey, $wire['laneOrder'], true);

        $this->assertNotFalse($checkedPosition, 'the checked lane key is missing from laneOrder entirely.');
        $this->assertNotFalse($uncheckedPosition, 'the unchecked lane key is missing from laneOrder entirely.');

        $this->assertLessThan(
            $uncheckedPosition,
            $checkedPosition,
            "laneOrder is {$checkedPosition} (checked), {$uncheckedPosition} (unchecked) — must keep "
            . 'TaskGrouping::byField()\'s deliberate checked-first order (TaskGrouping.php:769-781): '
            . 'a naive Object.keys(byArea) in JavaScript reorders integer-like keys ahead of others, '
            . 'which is exactly the defect laneOrder exists to prevent downstream.'
        );
    }

    /**
     * L1 — stage 3's fix round, the assertions the lead's own fix never had.
     * `MineWire::laneOrder()` is fixed and verified live (`?view=board&group=`
     * answers `["", "25", "26", "27"]`, every element a string) but nothing
     * PHP-side ever pinned the element TYPE — which is exactly how it shipped
     * as `[25, 26, 27]` the first time: `array_keys()` on a PHP array whose
     * keys are numeric strings answers INTEGERS, PHP casts a numeric-string
     * key to `int` on insertion.
     *
     * ⚠️ AND `test_lane_order_preserves_the_checked_first_order_for_a_checkbox_grouping()`
     * ABOVE COULD NOT HAVE CAUGHT IT. That test's own lanes are keyed by a
     * CHECKBOX bucket's `nameKey` (`app.field_yes`/`app.field_no` — always
     * set, per `TaskGrouping.php:790`), and a non-numeric-looking string never
     * triggers PHP's int-cast in the first place — `array_keys()` over
     * `{'app.field_yes': …}` answers strings whether `laneOrder` itself was
     * built correctly or not. Only a SECTION id — a numeric-looking string —
     * ever exercises the cast, which is the one case this test adds.
     *
     * ⚠️ COMPLETENESS IS THE SAME CALL'S OTHER HALF (L2), TESTED TOGETHER
     * because both live in the one `laneOrder()` return this fixture reads
     * once: `MineArea::fromSections()` emits a lane only for a section that
     * has a card in it; `board.blade.php:150-166` draws the unsectioned
     * column unconditionally and then walks EVERY row in `sections`,
     * regardless. `$this->sectionIds` (`seedVocabulary()`) are all non-empty
     * by `seedOwnWork()`'s own design, so this test seeds a FOURTH section
     * with no task at all — the one case that proves `laneOrder` names a
     * column `byArea` itself has no key for.
     */
    public function test_lane_order_is_complete_and_string_typed_under_section_grouping(): void
    {
        TenantContext::actIn($this->workspaceA);

        $emptySectionId = (int) DB::table('sections')->insertGetId([
            'space_id' => $this->personalSpaceId,
            'name' => 'Someday maybe',
            'client_token' => sprintf('contract-section-empty-%s', uniqid('', true)),
            'rank' => 's99999',
            'is_done_section' => false,
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        // A real hide, through the real service — never a hand-written
        // `column_preferences` row — so a future change to HiddenLanes' own
        // encoding breaks THIS test rather than leaving it trusting a shape
        // that no longer exists. Hides the "In progress" section (index 1).
        app(\App\Services\HiddenLanes::class)->remember(
            (int) $this->reader->id,
            $this->personalSpaceId,
            \App\Services\TaskGrouping::SECTION,
            [(string) $this->sectionIds[1]]
        );

        $wire = $this->wireFor('board', '');

        $this->assertSame(
            [
                '',
                (string) $this->sectionIds[0],
                (string) $this->sectionIds[1],
                (string) $this->sectionIds[2],
                (string) $emptySectionId,
            ],
            $wire['laneOrder'],
            "laneOrder under section grouping must be '' followed by every section in `sections`' own "
            . 'order, whether or not it holds a card — MineArea::fromSections() only ever emits a key '
            . 'for a section it saw a task in, and the fourth section here never did.'
        );

        // The explicit type check L1 asks for, over and above what
        // assertSame's own element-by-element comparison already implies —
        // this is the assertion that would have failed loudly, by itself,
        // against the shipped `[25, 26, 27]`.
        foreach ($wire['laneOrder'] as $position => $key) {
            $this->assertIsString(
                $key,
                "laneOrder[{$position}] is not a string — array_keys() on a PHP array casts a "
                . 'numeric-string key (a real section id) to int on insertion, which is exactly how '
                . 'this shipped as [25, 26, 27] instead of ["25", "26", "27"].'
            );
        }

        // ⚠️ `===`-COMPARABLE WITH `hiddenLanes` — the wire field a board
        // ACTUALLY compares laneOrder against (`board-lanes.js`'s own
        // `laneOrder[i] === hideKey`). A loose `in_array()` (or PHPUnit's own
        // `assertContains`, which does not guarantee `===`) would pass even
        // if one side were still an int — the exact blind spot this test
        // exists to close, so the comparison is spelled out with `true` as
        // the third argument rather than left to a helper's default.
        $this->assertArrayHasKey('hiddenLanes', $wire);
        $this->assertNotEmpty($wire['hiddenLanes'], 'the seeded hide never reached the wire.');

        foreach ($wire['hiddenLanes'] as $hiddenKey) {
            $this->assertTrue(
                in_array($hiddenKey, $wire['laneOrder'], true),
                "hiddenLanes entry '{$hiddenKey}' (" . gettype($hiddenKey) . ') has no STRICTLY-EQUAL '
                . 'match in laneOrder — a board comparing laneOrder[i] === hideKey would fail to hide '
                . 'this column even though the server says it should be hidden.'
            );
        }
    }

    /**
     * R9 — the second adversarial review, stage 3's fix round. NEITHER lane-
     * order test above could have caught this.
     *
     * The checkbox test's own two lanes are keyed by `nameKey`
     * (`app.field_yes`/`app.field_no`, always set for a checkbox bucket —
     * `TaskGrouping.php:790`), and a non-numeric-looking string never
     * triggers PHP's array-key int-cast in the first place: its
     * `array_keys($wire['byArea'])` answers strings whether
     * `MineWire::laneOrder()`'s own `(string)` cast is doing any work or not.
     * `test_lane_order_is_complete_and_string_typed_under_section_grouping()`
     * above DOES exercise the cast on a numeric-looking key (a section id),
     * but only on the SECTION branch of `laneOrder()`
     * (`(string) (int) $section->id`) — a DERIVED grouping never runs that
     * line. The other branch —
     * `array_map(static fn ($key): string => (string) $key, array_keys($lanes))`
     * — had never been exercised against a numeric-looking key by any test in
     * this class, which is exactly what would let it regress silently:
     * delete the `(string)` there and every test above this one stays green.
     *
     * ⚠️ A LABEL, NOT A BOARD — {@see \App\Services\TaskGrouping::byName()}'s
     * own documented case, `TaskGrouping.php:845`: "a label or a board called
     * '2026' is an INTEGER key by the time array_keys() answers." Either
     * grouping goes through `byName()` and either would do; a label is the
     * cheaper fixture — no second `Space` row, no membership to seed.
     * `mb_strtolower('2026')` is `'2026'` (digits fold to themselves), so the
     * bucket's own `key`, the wire map key {@see \App\Services\Mine\MineArea::fromBuckets()}
     * builds from it (`nameKey` is null for a real label — only the
     * unlabelled fallback sets one — so the map key IS the raw key), and the
     * PHP array-key coercion this test exists to catch all land on the exact
     * same value.
     *
     * ⚠️ AND `$laneKey` READ BACK OFF THE DECODED WIRE IS ITSELF NOT TRUSTED.
     * The same coercion that makes `laneOrder()` need `(string)` in the first
     * place also fires on `json_decode(..., true)`: a JSON object key
     * `"2026"` decodes to a PHP array carrying the INT key 2026, every time,
     * regardless of what shipped it — so a naive
     * `array_keys($wire['byArea'])` inside THIS TEST would independently
     * reproduce the same int, whether or not `laneOrder()` itself was fixed.
     * That is why this test never reads `byArea`'s own outer key as the
     * answer to "where is the 2026 lane" (the checkbox test's own "IDENTIFIED
     * BY THEIR OWN RAW `key`" discipline, for the identical reason), and why
     * the comparison below casts BOTH sides to string rather than trusting
     * either one to already be the right type.
     */
    public function test_lane_order_is_string_typed_under_a_digit_named_label_grouping(): void
    {
        TenantContext::actIn($this->workspaceA);

        $digitLabelId = (int) DB::table('labels')->insertGetId([
            'name' => '2026',
            'color' => '#16a34a',
            'created_at' => now(),
        ]);

        $readerId = (int) $this->reader->id;
        $tasks = app(TaskService::class);

        $digitTask = $tasks->create($this->personalSpaceId, ['title' => 'Filed under the year'], $readerId);

        DB::table('label_task')->insert([
            'task_id' => $digitTask->id,
            'label_id' => $digitLabelId,
            'created_at' => now(),
        ]);

        app(TaskAccessService::class)->flush();

        $wire = $this->wireFor('board', '&group=label');

        $this->assertArrayHasKey('laneOrder', $wire, 'MineWire::boardProps() must ship laneOrder.');

        // Proven by the lane's own `key` field, never by byArea's outer map
        // key — see the docblock above for why that key cannot be trusted to
        // still say "2026" once PHP (and, on the way here, json_decode) has
        // had a chance to coerce it.
        $digitLaneReached = false;

        foreach ($wire['byArea'] as $lane) {
            if (($lane['key'] ?? null) === '2026') {
                $digitLaneReached = true;

                break;
            }
        }

        $this->assertTrue(
            $digitLaneReached,
            "no lane in byArea carries the digit label's own key ('2026') — the fixture's task did not "
            . 'reach the board, which would make every assertion below pass without ever exercising the '
            . 'numeric-key cast this test is for.'
        );

        $this->assertSame(
            array_map('strval', array_keys($wire['byArea'])),
            $wire['laneOrder'],
            "laneOrder must match byArea's own keys, compared as STRINGS, under this DERIVED (label) "
            . 'grouping too — not only under the checkbox fixture above, whose two lanes are keyed by a '
            . "lang string and so never exercise PHP's numeric-key cast at all."
        );

        // The explicit type check, over and above what assertSame's own
        // element-by-element comparison already implies — L1's own reasoning
        // for the section branch, applied to the derived one.
        foreach ($wire['laneOrder'] as $position => $key) {
            $this->assertIsString(
                $key,
                "laneOrder[{$position}] is not a string — a label named '2026' folds to the array key "
                . "int(2026) the moment MineArea::fromBuckets() builds byArea, exactly "
                . "TaskGrouping::byName()'s own documented trap (TaskGrouping.php:845), and "
                . 'MineWire::laneOrder()\'s (string) cast on its DERIVED-grouping branch is the only '
                . 'thing standing between that and a repeat of the [25, 26, 27] regression L1 fixed on '
                . 'the SECTION branch.'
            );
        }
    }

    /**
     * N2 ⛔ — the headline defect, stage 3's fix round. Confirmed on the
     * running app before this fix, `dev@piju.test`, `GET
     * /mine?view=board&group=due`: every derived lane in `byArea` carried
     * `"name": null, "nameKey": "app.window_overdue"` (and its three
     * siblings), which is what put the raw key on screen —
     * `lang/store.js`'s translator only ever holds the BARE `js` group, and
     * `nameKey` here is a FULL key (`app.window_overdue`) in a group
     * (`app.js`) that key does not even belong to.
     *
     * ⚠️ `MineArea::fromBuckets()` ITSELF IS UNTOUCHED — deliberately not
     * asserted here a second time; {@see \Tests\Tasks\MineWirePropsContractTest}
     * tests the WIRE, and `MineArea` stays translator-free, unit-tested with
     * no container, exactly as its own class docblock says it must.
     */
    public function test_derived_lane_names_are_resolved_server_side_not_raw_translation_keys(): void
    {
        $wire = $this->wireFor('board', '&group=due');

        $this->assertNotEmpty($wire['byArea'], 'the due-grouping fixture produced no lanes at all — seedOwnWork() may have changed.');

        $sawResolved = false;

        foreach ($wire['byArea'] as $laneKey => $lane) {
            $this->assertArrayHasKey('name', $lane);
            $this->assertArrayHasKey('nameKey', $lane);
            $this->assertNotNull(
                $lane['name'],
                "lane '{$laneKey}' has a null name — the browser would have to call translate(nameKey) "
                . 'itself, exactly the N2 defect this response must not ship.'
            );

            if ($lane['nameKey'] !== null) {
                $sawResolved = true;

                // Not merely non-null: not the raw key EITHER. A "fix" that
                // just copied nameKey into name verbatim would pass a bare
                // assertNotNull and still show "app.window_overdue" on
                // screen.
                $this->assertNotSame(
                    $lane['nameKey'],
                    $lane['name'],
                    "lane '{$laneKey}' resolved name equals its own raw nameKey — never translated."
                );
                $this->assertSame(
                    __($lane['nameKey']),
                    $lane['name'],
                    "lane '{$laneKey}' resolved name disagrees with __({$lane['nameKey']})."
                );
                // ⚠️ `nameKey` STAYS ON THE WIRE, ALREADY CHECKED ABOVE
                // (`assertArrayHasKey('nameKey', $lane)`) — a decision, not an
                // oversight: BoardHost.tsx's own column-colour lookup is
                // gated on `lane.nameKey === null` (MineArea::fromBuckets()'s
                // own discriminator for "is this a real, data-driven
                // choice"). Dropping it once resolved would silently zero
                // every derived column's colour along with fixing its
                // heading — see this method's own docblock.
            }
        }

        $this->assertTrue(
            $sawResolved,
            'no lane in this fixture carried a nameKey at all — the fixture is not exercising the N2 defect.'
        );
    }

    /**
     * N11/L20 ⛔ — a card on the reader's OWN board said nothing where Blade
     * says "Personal task". Confirmed on the running app before this fix,
     * `dev@piju.test`: task 526, "Testing", the reader's own card, carried no
     * `context` key at all. `board.blade.php:88-95`'s own comment is why this
     * is unconditional on both arms, never just the assigned column: *"a
     * board where some cards are labelled and some are not reads as 'these
     * came from somewhere, those came from nowhere'."*
     */
    public function test_board_rows_carry_the_resolved_context_label_on_both_arms(): void
    {
        $wire = $this->wireFor('board', '');

        $this->assertNotEmpty($wire['tasks'], 'no own-arm rows reached the board.');
        $this->assertNotEmpty($wire['assignedGroup']['tasks'], 'no assigned-arm rows reached the board.');

        foreach ($wire['tasks'] as $row) {
            $this->assertSame(
                __('app.personal_task'),
                $row['context'] ?? null,
                "own-board row '{$row['title']}' did not carry the resolved personal-task context label."
            );
        }

        foreach ($wire['assignedGroup']['tasks'] as $row) {
            $this->assertSame(
                'Colleague board',
                $row['context'] ?? null,
                "assigned row '{$row['title']}' did not carry its own board's name as context."
            );
        }
    }

    /**
     * N11/L20's other half — BOARD ONLY, on purpose, see
     * {@see \App\Services\MineWire::rowsFor()}'s own `$withContext` docblock
     * for the byte-budget reason (list clears its 163 kB budget by 24.72% at
     * 1,000 cards, the tightest margin of any view — see
     * {@see \App\Services\MineWire::PAGE_SIZE}'s own docblock). A regression
     * here would silently spend that margin on a string `list-row.blade.php`'s
     * own port has no use for at all.
     */
    public function test_context_is_not_shipped_on_list_or_timeline_rows(): void
    {
        foreach (['list', 'timeline'] as $view) {
            $wire = $this->wireFor($view, '');

            $this->assertNotEmpty($wire['tasks'], "no own-arm rows reached {$view}.");

            foreach ($wire['tasks'] as $row) {
                $this->assertArrayNotHasKey(
                    'context',
                    $row,
                    "{$view}'s own rows must not carry `context` — board-only, see MineWire::rowsFor()."
                );
            }
        }
    }

    /**
     * The reader's OWN labels, beside the board's and never instead of them —
     * dev-docs/2026-09-13-pijuapp-my-tasks-belongs-to-the-person.md §8.
     *
     * ⚠️ TWO PROPS, AND THEY ARE THE `labels`/`labelIds` PAIR AGAIN.
     * `mineLabels` is the vocabulary (the `labels` rows on the reader's own
     * personal board, which is the set `MineVocabulary::syncLabels()`
     * validates a write against) and a row's `mineLabelIds` are which of them
     * it wears, out of `mine_label_task`.
     *
     * ⚠️ SPARSE, LIKE EVERY OTHER ROW FIELD. A task with no personal label
     * carries no key at all rather than an empty array — the wire's own
     * omit-on-the-ordinary-value rule, and the thing a regression here would
     * quietly spend the list view's byte budget on.
     */
    public function test_the_readers_own_labels_ride_beside_the_boards_and_only_on_the_rows_wearing_one(): void
    {
        TenantContext::actIn($this->workspaceA);

        $personalLabelId = (int) DB::table('labels')->insertGetId([
            'space_id' => $this->personalSpaceId,
            'name' => 'Errands',
            'color' => '#7c5cff',
            'created_at' => now(),
        ]);

        $before = $this->wireFor('list', '');
        $this->assertGreaterThan(1, count($before['tasks']), 'the fixture needs two rows to tell sparse from empty.');

        $wearing = (int) $before['tasks'][0]['id'];
        $bare = (int) $before['tasks'][1]['id'];

        DB::table('mine_label_task')->insert([
            'user_id' => (int) $this->reader->id,
            'task_id' => $wearing,
            'mine_label_id' => $personalLabelId,
            'created_at' => now(),
        ]);

        $wire = $this->wireFor('list', '');

        $this->assertContains(
            $personalLabelId,
            array_map(static fn (array $label): int => (int) $label['id'], $wire['mineLabels']),
            'the reader’s own personal-label vocabulary did not reach the wire.'
        );

        $rows = [];

        foreach ($wire['tasks'] as $row) {
            $rows[(int) $row['id']] = $row;
        }

        $this->assertSame([$personalLabelId], $rows[$wearing]['mineLabelIds'] ?? null);
        $this->assertArrayNotHasKey('mineLabelIds', $rows[$bare]);

        // And the BOARD set is untouched — this is additive, never a swap.
        $this->assertNotEmpty($wire['labels']);
    }

    /**
     * ⚠️ FOUR WINDOWS, NOT ONE. `agenda`, `daysAgenda` and `year` are each null
     * on every calendar window but their own, so a month-only run would send
     * three typed keys as `null` and never look at their shapes — and the
     * agenda is where a chip grows `startMinutes`/`lane`, the one place
     * `MineAgendaTimedChip` rather than `MineCalendarChip` is the right answer.
     */
    public function test_calendar_fields_have_stable_ids_and_include_uncoloured_answers(): void
    {
        DB::table('field_definitions')->where('id', $this->statusFieldId)->update(['options' => json_encode([])]);
        $wire = $this->wireFor('calendar', '');
        $answer = ['id' => $this->statusFieldId, 'name' => 'Status', 'value' => 'Doing', 'color' => null];
        $this->assertStringContainsString(json_encode($answer), json_encode($wire));
    }

    /**
     * The Arrange panel's own filter (E, plan §4) — a reader who has never
     * ticked "Overdue" pays nothing for it, and one who has sees the late,
     * open work and nothing else.
     *
     * ⚠️ NOT `seedOwnWork()`'s OWN "Late" TASK — five days back is ALWAYS on
     * the currently visible grid (its own month, or the grid's leading
     * padding days at worst), so it is already drawn as a `byDate` chip, and
     * §7 O's own dedup ("an overdue task on a visible day is not listed
     * twice") means it must NOT also appear here — see
     * {@see self::test_an_overdue_task_already_on_the_grid_is_not_listed_twice()}
     * for that half. This seeds one 60 days back instead, which no month
     * grid's own padding ever reaches.
     */
    public function test_overdue_is_absent_unless_chosen_and_then_lists_only_what_is_late(): void
    {
        $wire = $this->wireFor('calendar', '');
        $this->assertArrayNotHasKey(
            'overdue',
            $wire,
            'overdue must be ABSENT — not null, not [] — until Arrange asks for it.'
        );

        TenantContext::actIn($this->workspaceA);
        $tasks = app(TaskService::class);
        $readerId = (int) $this->reader->id;
        $today = now();

        $doneAndOverdue = $tasks->create($this->personalSpaceId, [
            'title' => 'Late but finished',
            'due_date' => $today->copy()->subDays(62)->toDateString(),
            'section_id' => $this->sectionIds[0],
        ], $readerId);
        $doneAndOverdue->forceFill(['completed_at' => $today->copy()->subHour()])->save();

        $tasks->create($this->personalSpaceId, [
            'title' => 'Due next week',
            'due_date' => $today->copy()->addWeek()->toDateString(),
            'section_id' => $this->sectionIds[0],
        ], $readerId);

        $tasks->create($this->personalSpaceId, [
            'title' => 'Long overdue',
            'due_date' => $today->copy()->subDays(60)->toDateString(),
            'section_id' => $this->sectionIds[0],
        ], $readerId);

        app(CalendarPreference::class)->rememberArrange($readerId, ['due' => ['overdue']]);

        $wire = $this->wireFor('calendar', '');
        $this->assertArrayHasKey('overdue', $wire);

        $titles = array_column($wire['overdue'], 'title');
        $this->assertContains('Long overdue', $titles, 'an open task overdue well past the visible grid must be listed.');
        $this->assertNotContains('Late but finished', $titles, 'A done task has nothing left to be late about.');
        $this->assertNotContains('Due next week', $titles, 'A task due in the future is not overdue.');
    }

    /**
     * §7 O's own dedup — "an overdue task on a visible day is not listed
     * twice". `seedOwnWork()`'s own "Late" task (5 days back, inside the
     * visible month grid because setUp() pins the clock mid-month) must be drawn as a `byDate` chip and
     * must NOT also appear under `overdue`, even with Arrange asking for it.
     */
    public function test_an_overdue_task_already_on_the_grid_is_not_listed_twice(): void
    {
        app(CalendarPreference::class)->rememberArrange((int) $this->reader->id, ['due' => ['overdue']]);

        $wire = $this->wireFor('calendar', '');

        $onGrid = [];
        foreach ($this->mapOf($wire['byDate'] ?? null) as $chips) {
            foreach ((is_array($chips) ? $chips : []) as $chip) {
                $onGrid[] = $chip['title'] ?? null;
            }
        }
        $this->assertContains('Late', $onGrid, 'the in-grid overdue task must still be drawn as a byDate chip.');

        $overdueTitles = array_column($wire['overdue'] ?? [], 'title');
        $this->assertNotContains(
            'Late',
            $overdueTitles,
            'a task already drawn on the grid must not ALSO be listed under overdue.'
        );
    }

    /**
     * `parentId` (E, plan §4) — the Arrange panel's hierarchy flatten reads
     * it; a top-level task's own chip must not carry it.
     *
     * ⚠️ A UNIT CHECK ON {@see \App\Services\CalendarChip::forPanel()}, NOT AN
     * END-TO-END ONE — NOT because a real request could never hand this a
     * chip that has a parent. `SpaceController::show()`'s own `topLevel()`
     * fetches `whereNull('parent_task_id')`, so its calendar genuinely never
     * sees one; but `MyTaskQuery::tasks()`'s `whereNull('parent_task_id')` sits
     * only on the "own board" arm of the union — the "assigned to me" arm
     * (`assigned_to = $adminId`, no such restriction) can and does hand `/mine`
     * a sub-task assigned straight to the reader, parent and all. Checked here
     * anyway: `forPanel()` is pure — no container, no database — and a
     * from-scratch `Task` model states the fact in one line rather than by
     * seeding an assigned sub-task and reading it back off a live response.
     */
    public function test_parent_id_is_carried_on_a_panel_chip_and_omitted_on_a_top_level_one(): void
    {
        $topLevel = new Task(['title' => 'No parent']);
        $this->assertArrayNotHasKey('parentId', CalendarChip::forPanel(['title' => 'No parent'], $topLevel));

        $child = (new Task(['title' => 'Has a parent']))->forceFill(['parent_task_id' => 42]);
        $this->assertSame(42, CalendarChip::forPanel(['title' => 'Has a parent'], $child)['parentId'] ?? null);
    }

    /**
     * The other half — a grid (`byDate`) chip must never carry the key at
     * all, even where `MineWire::slimCalendarChip()` is free to add whatever
     * `taskFactsById()` knows. `CalendarChip::forPanel()` is called at the
     * two panel-builder call sites only, so a real response never reaches it
     * for `byDate`/`spanRows`/`spanChips`/`barChips`/`agenda`/`daysAgenda`.
     */
    public function test_a_grid_chip_never_carries_parent_id(): void
    {
        $wire = $this->wireFor('calendar', '');

        foreach ($this->mapOf($wire['byDate'] ?? null) as $chips) {
            foreach ((is_array($chips) ? $chips : []) as $chip) {
                $this->assertArrayNotHasKey('parentId', $chip);
            }
        }
    }

    public function test_the_calendar_response_carries_exactly_what_props_ts_declares(): void
    {
        // ⚠️ TURNED ON HERE, ONLY FOR THIS TEST — `overdue` is a declared
        // optional key that no window carries unless this reader's Arrange
        // asks for it, and `seedOwnWork()`'s own "Late" task is already open
        // and five days overdue on any clock.
        app(CalendarPreference::class)->rememberArrange((int) $this->reader->id, ['due' => ['none', 'overdue']]);

        foreach ([null, 'day', 'days', 'year', 'schedule'] as $mode) {
            $this->assertViewAgrees('calendar', $mode === null ? '' : '&cal=' . $mode);
        }

        $this->assertEveryOptionalKeyWasSentSomewhere(self::PROPS_INTERFACE['calendar']);
    }

    /**
     * `scheduleByDate` is the Agenda list's and nobody else's: present on
     * `cal=schedule`, absent (zero bytes, not null) on the other five.
     */
    public function test_schedule_by_date_rides_the_agenda_list_alone(): void
    {
        $this->assertArrayHasKey('scheduleByDate', $this->wireFor('calendar', '&cal=schedule'));

        foreach (['', '&cal=year', '&cal=month', '&cal=week', '&cal=days', '&cal=day'] as $extra) {
            $this->assertArrayNotHasKey('scheduleByDate', $this->wireFor('calendar', $extra), "cal{$extra}");
        }
    }

    public function test_the_matrix_response_carries_exactly_what_props_ts_declares(): void
    {
        $this->assertViewAgrees('matrix');
        $this->assertEveryOptionalKeyWasSentSomewhere(self::PROPS_INTERFACE['matrix']);
    }

    public function test_the_timeline_response_carries_exactly_what_props_ts_declares(): void
    {
        $this->assertViewAgrees('timeline');
        $this->assertEveryOptionalKeyWasSentSomewhere(self::PROPS_INTERFACE['timeline']);
    }

    /**
     * The nested half of the contract, and the guard on the fixture that feeds
     * it. Runs the four views once more through the same walk and then asserts
     * that every anchor in {@see self::MUST_REACH} was really visited — an
     * "assert if present" check over a fixture that stopped producing bars,
     * sub-tasks or a saved view would otherwise pass while checking nothing.
     */
    public function test_every_nested_shape_this_fixture_reaches_is_declared(): void
    {
        $this->assertViewAgrees('list');
        $this->assertViewAgrees('board');
        $this->assertViewAgrees('timeline');
        $this->assertViewAgrees('matrix');

        foreach (['', '&cal=day', '&cal=days', '&cal=year', '&cal=schedule'] as $extra) {
            $this->assertViewAgrees('calendar', $extra);
        }

        $missed = array_values(array_diff(self::MUST_REACH, array_keys($this->reached)));

        $this->assertSame(
            [],
            $missed,
            "this fixture never produced a value for: " . implode(', ', $missed)
            . ".\nThose shapes went unchecked. Either the fixture stopped seeding what reaches"
            . " them (fix the fixture — do NOT shorten MUST_REACH to go green), or the wire"
            . " genuinely stopped carrying them, in which case props.ts has a type nothing sends."
        );
    }

    // ─────────────────────────────────────────────────────────────────────
    // The comparison.
    // ─────────────────────────────────────────────────────────────────────

    /**
     * One view: fetch it the way a container would, encode it, and hold both
     * halves of the contract against it.
     */
    private function assertViewAgrees(string $view, string $extraQuery = ''): void
    {
        $wire = $this->wireFor($view, $extraQuery);
        $where = '/mine?view=' . $view . $extraQuery;

        $interface = self::PROPS_INTERFACE[$view];
        $declared = $this->declared($interface);
        $known = array_merge($declared['required'], $declared['optional']);

        $actual = array_keys($wire);
        sort($actual);

        $this->sent[$interface] = array_unique(array_merge($this->sent[$interface] ?? [], $actual));

        $undeclared = array_values(array_diff($actual, $known));
        $missing = array_values(array_diff($declared['required'], $actual));

        $this->assertSame(
            [],
            $undeclared,
            "{$where} carries " . implode(', ', $undeclared) . ", which `{$interface}` in "
            . self::PROPS_FILE . " does not declare.\n"
            . '  MineWire::COMMON_KEYS and MineWire::PROPS_BY_VIEW[\'' . $view . '\'] are the source of truth.'
        );

        $this->assertSame(
            [],
            $missing,
            "{$where} is missing " . implode(', ', $missing) . ", which `{$interface}` in "
            . self::PROPS_FILE . ' declares as REQUIRED (no `?`). Either the wire stopped'
            . ' sending it, or props.ts should mark it optional because it is omitted on'
            . " some window.\n"
            . '  MineWire::COMMON_KEYS and MineWire::PROPS_BY_VIEW[\'' . $view . '\'] are the source of truth.'
        );

        $this->walk($wire, $view, $where);
    }

    /**
     * The half {@see assertViewAgrees} gives up by letting a declared-optional
     * key be absent: across every window this test drove, each optional key
     * must have been sent by at least ONE of them.
     *
     * ⚠️ WHY THE TOP-LEVEL CHECK IS NO LONGER AN IDENTITY. It used to demand
     * that a response carry every declared key, required or not — which made
     * `?:` mean nothing at the top level while {@see shape()} had always read
     * it correctly one level down. Stage 4b is what forced the inconsistency
     * into the open: `byDate`, `spanRows`, `spanChips` and `barChips` are the
     * GRID's, only `CalendarHost` reads them, and `Mine.tsx` renders that host
     * for `year|month|week` only — so `cal=day` and `cal=days` were paying
     * 64 kB at `span=14` for four objects nothing on the page opens
     * (`MyTasksScaleTest`'s budget is what noticed). Omitting them is the fix;
     * this method is what stops the omission from spreading unwatched.
     */
    private function assertEveryOptionalKeyWasSentSomewhere(string $interface): void
    {
        $declared = $this->declared($interface);
        $never = array_values(array_diff($declared['optional'], $this->sent[$interface] ?? []));

        $this->assertSame(
            [],
            $never,
            '`' . $interface . '` in ' . self::PROPS_FILE . ' declares ' . implode(', ', $never)
            . ' and no window this test drove sent it. An optional key may be absent from A'
            . ' window; a key absent from EVERY window is a type nothing answers.'
        );
    }

    /**
     * ⚠️ THE CRITICAL ONE. `overdue` is the single fact this row FINISHES
     * rather than shipping ingredients for (see {@see \App\Services\Mine\TaskWireRow}'s
     * own docblock) — precisely so no client ever asks its own browser clock —
     * and it was answered wrongly for half the planet. The row restated
     * `Task::isOverdue()`'s three-part test with `$readerToday` in place of
     * `Carbon::today()` and kept `lt()`: an INSTANT comparison, with a
     * zone-CARRYING reader midnight ({@see \App\Services\MineWire::rowContext()},
     * `$readerNow->copy()->startOfDay()`) against a zone-NAIVE `date:Y-m-d`
     * cast. West of UTC the reader's midnight is the LATER instant, so
     * `overdue` came out true for every task due TODAY. Measured before the
     * fix: UTC false, Europe/Rome false, Pacific/Auckland false,
     * America/New_York TRUE, America/Los_Angeles TRUE.
     *
     * ⚠️ THE WIRE SHIPS NO WORD, SO THE AGREEMENT IS EXPRESSED AS A DATE.
     * `MineCard.tsx:919-927` paints `tasks-chip--overdue` around chip text
     * that `web/dueLabel.ts` derives from `dueDate` — so "the word and the red
     * agree" IS "a row whose `dueDate` is the reader's own day carries no
     * `overdue`". Both halves are asserted here rather than the flag alone.
     *
     * ⚠️ AND IT NEEDS A ZONE-CARRYING CLOCK TO SEE ANY OF IT. `phpunit.xml`
     * pins `PIJU_TIMEZONE=UTC` and no fixture sets `users.timezone`, so a
     * fake answering UTC for everybody reproduces the one input under which
     * the broken comparison was right — {@see \Tests\Tasks\ReaderDayRequiredTest}'s
     * docblock records that being shipped once already.
     */
    public function test_a_row_due_on_the_readers_own_day_is_never_wired_overdue(): void
    {
        TenantContext::actIn($this->workspaceA);

        // bindReaderZone() reads '09:00' IN each zone below, so every reader
        // is on 2026-09-15 locally however far their UTC date has drifted.
        app(TaskService::class)->create($this->personalSpaceId, [
            'title' => 'Due on the readers own day',
            'due_date' => '2026-09-15',
        ], (int) $this->reader->id);

        foreach (['America/Los_Angeles', 'America/New_York', 'Europe/Rome', 'Pacific/Auckland'] as $zone) {
            $this->bindReaderZone($zone, '2026-09-15 09:00:00');

            foreach (['list', 'board'] as $view) {
                $row = $this->wiredRow($view, 'Due on the readers own day');

                $this->assertSame(
                    '2026-09-15',
                    $row['dueDate'] ?? null,
                    "the $view row's dueDate was not the reader's own day for a $zone reader."
                );

                // ⚠️ ABSENT, NOT `false` — TaskWireRow omits a field on its
                // ordinary value, which is what `props.ts` declares.
                $this->assertArrayNotHasKey(
                    'overdue',
                    $row,
                    "a $zone reader's $view row was wired overdue for work due on their own day —"
                        . ' a red chip under text reading "Today".'
                );
            }
        }
    }

    /**
     * ⚠️ AND WORK THE READER IS GENUINELY BEHIND ON IS STILL WIRED LATE, so
     * the fix cannot have been "omit the flag". The day before the reader's
     * own is overdue in every zone, west and east.
     */
    public function test_a_row_due_before_the_readers_own_day_is_still_wired_overdue(): void
    {
        TenantContext::actIn($this->workspaceA);

        app(TaskService::class)->create($this->personalSpaceId, [
            'title' => 'Behind on the readers own day',
            'due_date' => '2026-09-14',
        ], (int) $this->reader->id);

        foreach (['America/Los_Angeles', 'Europe/Rome', 'Pacific/Auckland'] as $zone) {
            $this->bindReaderZone($zone, '2026-09-15 09:00:00');

            $row = $this->wiredRow('list', 'Behind on the readers own day');

            $this->assertTrue(
                $row['overdue'] ?? false,
                "a $zone reader's row was not wired overdue for their own yesterday."
            );
        }
    }

    /**
     * One wired row by title, off a real `/mine` render.
     *
     * @return array<string, mixed>
     */
    private function wiredRow(string $view, string $title): array
    {
        $wire = $this->wireFor($view, '');

        $rows = array_merge(
            $wire['tasks'] ?? [],
            $wire['assignedGroup']['tasks'] ?? []
        );

        foreach ($rows as $row) {
            if (($row['title'] ?? null) === $title) {
                return $row;
            }
        }

        $this->fail("no $view row titled \"$title\" was on the wire.");
    }

    /**
     * A clock that puts every reader in one real zone, at one moment of it —
     * {@see \Tests\Tasks\ReaderDayRequiredTest::bindClock()}'s single-reader
     * shape. The ZONE is the part that matters; see this file's own
     * {@see self::test_a_row_due_on_the_readers_own_day_is_never_wired_overdue()}.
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
     * Keys the response carries that `MineWire::forView()` never put there —
     * everything added AFTER it returns, on the way from
     * `MyTasksController::mine()` to the HTTP response. `/mine` answers
     * Inertia now, so there is no `View::getData()` left to read a pre-wire
     * `$data` off and call `forView()` a second time over, the way this test
     * used to (see the class docblock) — a live response is the only way
     * left to see what `forView()` actually returned, and these are the
     * three, and only three, places anything else joins it before it ships:
     *
     *   - {@see \App\Http\Middleware\HandleInertiaRequests::share()} — every
     *     Inertia response on this product carries these, `/mine` included;
     *   - {@see \App\Http\Controllers\Concerns\RendersAppScreen::appScreen()} —
     *     `$props + [...]`, so `bodyClass` (already one of
     *     {@see MineWire::COMMON_KEYS}) wins the union and is never
     *     re-added; the other four are;
     *   - {@see \App\Services\Mine\MineScreen::chrome()} — its own `@return`
     *     annotation names this exact, fixed set, merged in with
     *     `$payload += ...` (`MyTasksController.php`'s own comment: "the
     *     wire's own keys win on any collision").
     *
     * A key MineWire starts sending that is not declared in `props.ts` AND
     * not one of these still fails the "undeclared" half of
     * {@see self::assertViewAgrees()} exactly as before; a key added to one
     * of the three lists above without a matching update here would instead
     * misreport as "undeclared", which points straight back at this
     * constant rather than at `MineWire` — the safe direction for this list
     * to be wrong in.
     *
     * @var string[]
     */
    private const NON_WIRE_KEYS = [
        // HandleInertiaRequests::share()
        'errors', 'reader', 'locale', 'chrome', 'settings', 'live', 'mineFlags',
        // RendersAppScreen::appScreen() — bodyClass excluded, see above.
        'title', 'url', 'flash', 'appShell',
        // MineScreen::chrome()
        'mast', 'tabs', 'notices', 'columns', 'columnsChrome', 'emptyText',
        'truncatedNote', 'lensNote', 'schedule', 'boardChrome', 'calendarChrome',
        'timelineChrome', 'toolbarChrome', 'duplicateSpaces',
    ];

    /**
     * `MineWire::forView()`'s own output, off a real `/mine` render — the
     * response's Inertia props, minus {@see self::NON_WIRE_KEYS}.
     *
     * ⚠️ NO SECOND `forView()` CALL, AND NO WINDOW BUILT BY HAND — REVISED.
     * `MyTasksController::mine()` already calls it, windowed exactly as
     * production windows a `list`/`board` container's first fetch
     * (`MineWire::PAGE_SIZE`, no cursor); reading it off the real response
     * is both simpler and more faithful than reconstructing the call here
     * ever was.
     *
     * @return array<string, mixed> The JSON the container would receive.
     */
    private function wireFor(string $view, string $extraQuery): array
    {
        $response = $this->actingAs($this->reader)->get('/mine?view=' . $view . $extraQuery);
        $response->assertOk();

        $props = $response->inertiaProps();

        // The request really resolved to the view being asked about — a saved
        // view or a stored preference could land it elsewhere, and typing the
        // wrong view's response would be a green test asserting nothing.
        $this->assertSame($view, $props['view'] ?? null, "GET /mine?view={$view} resolved elsewhere.");

        return array_diff_key($props, array_flip(self::NON_WIRE_KEYS));
    }

    // ─────────────────────────────────────────────────────────────────────
    // The nested walk. One entry per prop that carries a declared shape.
    // ─────────────────────────────────────────────────────────────────────

    /**
     * @param array<string, mixed> $wire
     */
    private function walk(array $wire, string $view, string $where): void
    {
        $this->shape($wire['space'] ?? null, 'MineSpaceRef', "{$where} space");
        $this->shape($wire['ownSummary'] ?? null, 'MineArmSummary', "{$where} ownSummary");
        $this->shape($wire['assignedSummary'] ?? null, 'MineAssignedSummary', "{$where} assignedSummary");
        $this->each($wire['spaces'] ?? null, 'MineSpaceListItem', "{$where} spaces");
        $this->each($wire['labels'] ?? null, 'MineLabelOption', "{$where} labels");
        // ⚠️ THE SAME SHAPE AS `labels`, A DIFFERENT VOCABULARY. These are the
        // `labels` rows on the READER'S personal board — what a row's
        // `mineLabelIds` resolve against — and they ride beside the board set
        // rather than replacing it:
        // dev-docs/2026-09-13-pijuapp-my-tasks-belongs-to-the-person.md §8.
        $this->each($wire['mineLabels'] ?? null, 'MineLabelOption', "{$where} mineLabels");
        $this->each($wire['savedViews'] ?? null, 'MineSavedView', "{$where} savedViews");
        $this->shape($wire['savedViewCurrent'] ?? null, 'MineSavedView', "{$where} savedViewCurrent");
        $this->shape($wire['sort'] ?? null, 'MineSort', "{$where} sort");
        $this->shape($wire['grouping'] ?? null, 'MineGrouping', "{$where} grouping");
        $this->shape($wire['filters'] ?? null, 'MineFilters', "{$where} filters");

        $this->each($wire['tasks'] ?? null, 'MineTaskRow', "{$where} tasks");
        $this->each($wire['assignedGroup']['tasks'] ?? null, 'MineTaskRow', "{$where} assignedGroup.tasks");
        $this->each($wire['subtasks'] ?? null, 'MineTaskRow', "{$where} subtasks");
        $this->each($wire['people'] ?? null, 'MinePerson', "{$where} people");
        $this->each($wire['sections'] ?? null, 'MineSection', "{$where} sections");
        // ⚠️ WALKED, NOT JUST NAMED AT THE TOP LEVEL. `listGroups` is an ordered
        // LIST of headings rather than a map, so without this line the key's
        // presence would be checked and every field inside it would not — the
        // exact gap that let `MineDayAgenda.nowMinutes` sit typed `number | null`
        // against a PHP method that sets it unconditionally.
        $this->each($wire['listGroups'] ?? null, 'MineListGroup', "{$where} listGroups");
        $this->each($wire['columnOrder'] ?? null, 'MineColumnOrderItem', "{$where} columnOrder");
        $this->each($wire['fields'] ?? null, 'MineFieldDefinition', "{$where} fields");
        $this->each($wire['colourMap'] ?? null, 'MineColourMapEntry', "{$where} colourMap");
        $this->each($wire['assignable'] ?? null, 'MineAssignableOption', "{$where} assignable");
        $this->each($wire['promotedParents'] ?? null, 'MinePromotedParent', "{$where} promotedParents");
        $this->each($wire['byArea'] ?? null, 'MineLane', "{$where} byArea");
        $this->each($wire['dependencyLinks'] ?? null, 'MineDependencyLink', "{$where} dependencyLinks");

        $this->shape($wire['calendar'] ?? null, 'MineCalendarWindow', "{$where} calendar");
        $this->shape($wire['window'] ?? null, 'MineTimelineWindow', "{$where} window");
        $this->shape($wire['openRun'] ?? null, 'MineOpenRun', "{$where} openRun");
        $this->shape($wire['year'] ?? null, 'MineYear', "{$where} year");

        $this->each($wire['undated'] ?? null, 'MineCalendarChip', "{$where} undated");
        // Absent unless this reader's Arrange asks for it — each() over null
        // walks nothing, which is the correct answer for every window but the
        // one test_the_calendar_response_carries_exactly_what_props_ts_declares()
        // turns it on for.
        $this->each($wire['overdue'] ?? null, 'MineCalendarChip', "{$where} overdue");
        $this->shape($wire['arrange'] ?? null, 'MineArrangeState', "{$where} arrange");
        $this->each($wire['barChips'] ?? null, 'MineCalendarChip', "{$where} barChips");

        foreach ($this->mapOf($wire['byDate'] ?? null) as $date => $chips) {
            $this->each($chips, 'MineCalendarChip', "{$where} byDate[{$date}]");
        }

        // The Agenda list's days: the same chip, keyed by day. Absent on the
        // other five windows, present (an empty month as `[]`) on `schedule`.
        foreach ($this->mapOf($wire['scheduleByDate'] ?? null) as $date => $chips) {
            $this->each($chips, 'MineCalendarChip', "{$where} scheduleByDate[{$date}]");
        }

        // ⚠️ A `spanChips` ENTRY IS A REFERENCE OR AN EVENT, and `id` is what
        // tells them apart — see MineChipRef's own comment. Checking both
        // against the chip type would let a reference grow keys unnoticed.
        foreach ($this->mapOf($wire['spanChips'] ?? null) as $date => $entries) {
            foreach ((is_array($entries) ? $entries : []) as $entry) {
                $this->shape(
                    $entry,
                    (is_array($entry) && ($entry['id'] ?? null) !== null) ? 'MineChipRef' : 'MineCalendarChip',
                    "{$where} spanChips[{$date}]"
                );
            }
        }

        // A lane wrapper is the geometry (or the `continues` flag) plus EITHER
        // an `id` reference or an inline event `chip`; a `null` lane is a gap
        // kept in place so the bars below it do not move up.
        foreach ($this->mapOf($wire['spanRows'] ?? null) as $date => $lanes) {
            foreach ((is_array($lanes) ? $lanes : []) as $lane) {
                if ($lane === null) {
                    continue;
                }

                $this->assertIsArray($lane, "{$where} spanRows[{$date}] holds a non-array lane.");
                $this->shape($lane['chip'] ?? null, 'MineCalendarChip', "{$where} spanRows[{$date}].chip");

                $geometry = array_diff(array_keys($lane), ['chip', 'id']);
                $known = ['cells', 'starts', 'ends', 'continues'];
                $this->assertSame(
                    [],
                    array_values(array_diff($geometry, $known)),
                    "{$where} spanRows[{$date}] carries a lane key props.ts does not declare"
                    . ' — see MineSpanLane / MineSpanGeometry.'
                );
            }
        }

        $this->agenda($wire['agenda'] ?? null, 'MineDayAgenda', "{$where} agenda");

        $days = $wire['daysAgenda'] ?? null;

        if (is_array($days)) {
            $this->shape($days, 'MineDaysAgenda', "{$where} daysAgenda");
            $this->each($days['hours'] ?? null, 'MineAgendaHour', "{$where} daysAgenda.hours");

            foreach ($this->mapOf($days['days'] ?? null) as $index => $column) {
                $this->shape($column, 'MineDaysAgendaColumn', "{$where} daysAgenda.days[{$index}]");
                $this->each($column['allDay'] ?? null, 'MineCalendarChip', "{$where} daysAgenda.days[{$index}].allDay");
                $this->each(
                    $column['timed'] ?? null,
                    'MineAgendaTimedChip',
                    "{$where} daysAgenda.days[{$index}].timed"
                );
            }
        }

        $year = $wire['year'] ?? null;

        if (is_array($year)) {
            foreach ($this->mapOf($year['months'] ?? null) as $index => $month) {
                $this->shape($month, 'MineYearMonth', "{$where} year.months[{$index}]");

                foreach ($this->mapOf($month['cells'] ?? null) as $cellIndex => $cell) {
                    if ($cell === null) {
                        continue;
                    }

                    $this->shape($cell, 'MineYearCell', "{$where} year.months[{$index}].cells[{$cellIndex}]");
                }
            }
        }
    }

    /**
     * @param mixed $agenda
     */
    private function agenda($agenda, string $interface, string $where): void
    {
        if (!is_array($agenda)) {
            return;
        }

        $this->shape($agenda, $interface, $where);
        $this->each($agenda['hours'] ?? null, 'MineAgendaHour', "{$where}.hours");
        $this->each($agenda['allDay'] ?? null, 'MineCalendarChip', "{$where}.allDay");
        $this->each($agenda['timed'] ?? null, 'MineAgendaTimedChip', "{$where}.timed");
    }

    /**
     * Every entry of a list OR of a "map that ships as `[]` when empty" —
     * `people`, `byArea`, `subtasks` and the rest are keyed by an id and reach
     * PHP's array-vs-object rule, so both are walked the same way.
     *
     * @param mixed $value
     */
    private function each($value, string $interface, string $where): void
    {
        foreach ($this->mapOf($value) as $key => $entry) {
            $this->shape($entry, $interface, "{$where}[{$key}]");
        }
    }

    /**
     * One object against one interface. Extra keys always fail; a MISSING key
     * fails only when props.ts declares it without a `?`, because the wire
     * omits a key on its ordinary value by design.
     *
     * @param mixed $value
     */
    private function shape($value, string $interface, string $where): void
    {
        if ($value === null) {
            return;
        }

        $this->assertIsArray($value, "{$where} should be an object typed by `{$interface}`.");

        $declared = $this->declared($interface);
        $known = array_merge($declared['required'], $declared['optional']);
        $keys = array_keys($value);

        $extra = array_values(array_diff($keys, $known));
        $missing = array_values(array_diff($declared['required'], $keys));

        $this->assertSame(
            [],
            $extra,
            "{$where} carries " . implode(', ', $extra) . ", which `{$interface}` in "
            . self::PROPS_FILE . " does not declare."
        );

        $this->assertSame(
            [],
            $missing,
            "{$where} is missing " . implode(', ', $missing) . ", which `{$interface}` in "
            . self::PROPS_FILE . " declares as REQUIRED (no `?`). Either the wire stopped"
            . ' sending it, or props.ts should mark it optional because it is omitted on'
            . ' its ordinary value.'
        );

        $this->reached[$interface] = ($this->reached[$interface] ?? 0) + 1;

        // ⚠️ STAGE 4b — A CHIP'S `recurrence` IS A NESTED SHAPE TOO, and
        // nothing above walks into it: `$interface` here is whichever of
        // `MineCalendarChip`/`MineAgendaTimedChip` the caller already knew to
        // ask for, and a block chip can turn up under either. Checked here,
        // once, rather than at every call site that walks a chip, because
        // `recurrence` means the same thing wherever it appears and no OTHER
        // interface this file ever checks carries that key at all.
        if (array_key_exists('recurrence', $value) && $value['recurrence'] !== null) {
            $this->shape($value['recurrence'], 'MineBlockRecurrence', "{$where}.recurrence");
        }
    }

    /**
     * A value that is either a list, an id-keyed map, or PHP's `[]` for an
     * empty one — as an iterable of entries, and nothing at all otherwise.
     *
     * @param mixed $value
     * @return array<array-key, mixed>
     */
    private function mapOf($value): array
    {
        return is_array($value) ? $value : [];
    }

    // ─────────────────────────────────────────────────────────────────────
    // Reading props.ts.
    //
    // ⚠️ NOT A TYPESCRIPT PARSER, and it does not need to be: it reads the
    // property NAMES of one interface, in a file this repository writes. It
    // fails loudly rather than silently returning nothing when it cannot find
    // what it was asked for — a shape check against an empty declaration would
    // pass everything.
    // ─────────────────────────────────────────────────────────────────────

    /**
     * @return array{required: string[], optional: string[]}
     */
    private function declared(string $interface): array
    {
        $source = $this->propsSource();

        $found = preg_match(
            '/\bexport\s+interface\s+' . preg_quote($interface, '/') . '\s*(extends\s+([A-Za-z0-9_]+)\s*)?\{/',
            $source,
            $match,
            PREG_OFFSET_CAPTURE
        );

        $this->assertSame(
            1,
            $found,
            "`export interface {$interface}` is not in " . self::PROPS_FILE . '. This test names it,'
            . ' so either it was renamed there and not here, or it was deleted while the wire still'
            . ' carries the shape.'
        );

        $open = $match[0][1] + strlen($match[0][0]) - 1;
        $body = $this->braced($source, $open, $interface);

        $required = [];
        $optional = [];

        foreach ($this->topLevelSegments($body) as $segment) {
            if (preg_match('/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*(\?)?\s*:/', $segment, $property) !== 1) {
                continue;
            }

            if (($property[2] ?? '') === '?') {
                $optional[] = $property[1];
            } else {
                $required[] = $property[1];
            }
        }

        // `MineListProps extends MineCommonProps` — the base's keys are the
        // response's keys too, and a narrowed re-declaration (`view: 'list'`)
        // must not count twice.
        if (($match[2][0] ?? '') !== '') {
            $base = $this->declared($match[2][0]);
            $required = array_merge($required, $base['required']);
            $optional = array_merge($optional, $base['optional']);
        }

        $required = array_values(array_unique($required));
        $optional = array_values(array_diff(array_unique($optional), $required));

        $this->assertNotSame(
            [],
            array_merge($required, $optional),
            "`{$interface}` in " . self::PROPS_FILE . ' parsed to no properties at all, which would'
            . ' make every check against it pass for the wrong reason.'
        );

        return ['required' => $required, 'optional' => $optional];
    }

    /**
     * The text between `$open`'s `{` and its matching `}`.
     */
    private function braced(string $source, int $open, string $interface): string
    {
        $depth = 0;
        $length = strlen($source);

        for ($i = $open; $i < $length; $i++) {
            if ($source[$i] === '{') {
                $depth++;
            } elseif ($source[$i] === '}') {
                $depth--;

                if ($depth === 0) {
                    return substr($source, $open + 1, $i - $open - 1);
                }
            }
        }

        $this->fail("`{$interface}` in " . self::PROPS_FILE . ' has an unbalanced body.');
    }

    /**
     * An interface body split on the `;` that end its own properties — never
     * one inside a nested object type (`fields?: Array<{ name: string; … }>`).
     *
     * @return string[]
     */
    private function topLevelSegments(string $body): array
    {
        $segments = [];
        $buffer = '';
        $depth = 0;
        $length = strlen($body);

        for ($i = 0; $i < $length; $i++) {
            $char = $body[$i];

            if ($char === '{' || $char === '(' || $char === '[') {
                $depth++;
            } elseif ($char === '}' || $char === ')' || $char === ']') {
                $depth--;
            } elseif ($char === ';' && $depth === 0) {
                $segments[] = $buffer;
                $buffer = '';

                continue;
            }

            $buffer .= $char;
        }

        $segments[] = $buffer;

        return $segments;
    }

    /**
     * props.ts with every comment removed — a docblock naming a key
     * (`⚠️ … `assignedTo` …`) must not be read as declaring one.
     */
    private function propsSource(): string
    {
        if ($this->propsSource !== null) {
            return $this->propsSource;
        }

        $path = base_path(self::PROPS_FILE);
        $this->assertFileExists($path, self::PROPS_FILE . ' is what this test compares the wire against.');

        $source = (string) file_get_contents($path);
        $source = (string) preg_replace('#/\*.*?\*/#s', '', $source);
        $source = (string) preg_replace('#//[^\n]*#', '', $source);

        return $this->propsSource = $source;
    }

    // ─────────────────────────────────────────────────────────────────────
    // The fixture. Small, and deliberately WIDE: every prop that carries a
    // declared shape has to be reachable, or self::MUST_REACH fails.
    // ─────────────────────────────────────────────────────────────────────

    private function seedVocabulary(): void
    {
        TenantContext::actIn($this->workspaceA);

        foreach (['Backlog', 'In progress', 'Done'] as $index => $name) {
            $this->sectionIds[] = (int) DB::table('sections')->insertGetId([
                'space_id' => $this->personalSpaceId,
                'name' => $name,
                'description' => $name === 'Backlog' ? 'Not started yet' : null,
                'client_token' => sprintf('contract-section-%d-%s', $index, uniqid('', true)),
                'rank' => sprintf('s%05d', $index),
                'is_done_section' => $name === 'Done',
                'created_at' => now(),
                'updated_at' => now(),
            ]);
        }

        foreach (['Urgent thing' => '#e11d48', 'Later' => '#2563eb'] as $name => $color) {
            DB::table('labels')->insert(['name' => $name, 'color' => $color, 'created_at' => now()]);
        }

        $this->labelIds = DB::table('labels')
            ->whereIn('name', ['Urgent thing', 'Later'])
            ->pluck('id')
            ->map(fn ($id): int => (int) $id)
            ->all();

        // A TEMPLATED field, which is the only kind this page carries — it is
        // what puts `fields`, `fieldValues` and `colourMap` on the wire at all.
        $this->statusFieldId = (int) DB::table('field_definitions')->insertGetId([
            'space_id' => $this->personalSpaceId,
            'name' => 'Status',
            'client_token' => sprintf('contract-field-status-%s', uniqid('', true)),
            'type' => 'select',
            'template_key' => 'status',
            'options' => json_encode([
                ['label' => 'To do', 'color' => '#94a3b8'],
                ['label' => 'Doing', 'color' => '#667eea'],
            ]),
            'rank' => 'f00001',
            'created_at' => now(),
            'updated_at' => now(),
        ]);
    }

    private function seedOwnWork(): void
    {
        TenantContext::actIn($this->workspaceA);

        $readerId = (int) $this->reader->id;
        $tasks = app(TaskService::class);
        $today = now();

        // A bar: start and due days apart, so CalendarSpans plans lanes and
        // MineWire has something to put in `spanRows`/`spanChips`/`barChips`.
        $bar = $tasks->create($this->personalSpaceId, [
            'title' => 'Spans several days',
            'start_date' => $today->copy()->subDay()->toDateString(),
            'due_date' => $today->copy()->addDays(3)->toDateString(),
            'priority' => Task::PRIORITY_HIGH,
            'section_id' => $this->sectionIds[0],
            'assigned_to' => $readerId,
        ], $readerId);

        // A timed chip, so the day and multi-day agendas lay one into a lane
        // and `MineAgendaTimedChip` is reached.
        $timed = $tasks->create($this->personalSpaceId, [
            'title' => 'Due at eleven',
            'due_date' => $today->copy()->toDateString(),
            'due_time' => '11:00',
            'section_id' => $this->sectionIds[1],
        ], $readerId);

        // No dates at all — the `undated` list under the grid.
        $tasks->create($this->personalSpaceId, [
            'title' => 'Someday',
            'section_id' => $this->sectionIds[0],
        ], $readerId);

        // A parent with a child, for `subtasks` / `subtasksByParent`.
        $parent = $tasks->create($this->personalSpaceId, [
            'title' => 'Has a step',
            'due_date' => $today->copy()->addDay()->toDateString(),
            'section_id' => $this->sectionIds[1],
        ], $readerId);

        $child = $tasks->create($this->personalSpaceId, [
            'title' => 'The step',
            'parent_task_id' => $parent->id,
            'due_date' => $today->copy()->addDays(2)->toDateString(),
        ], $readerId);

        // Done, so a row reaches `done`/`completedAt` and the done section is
        // not an empty lane.
        $done = $tasks->create($this->personalSpaceId, [
            'title' => 'Finished',
            'section_id' => $this->sectionIds[2],
        ], $readerId);
        $done->forceFill(['completed_at' => $today->copy()->subHour()])->save();

        // Overdue on any clock, so the row's own `overdue` is exercised.
        $tasks->create($this->personalSpaceId, [
            'title' => 'Late',
            'due_date' => $today->copy()->subDays(5)->toDateString(),
            'section_id' => $this->sectionIds[0],
        ], $readerId);

        DB::table('label_task')->insert([
            ['task_id' => $bar->id, 'label_id' => $this->labelIds[0], 'created_at' => now()],
            ['task_id' => $timed->id, 'label_id' => $this->labelIds[1], 'created_at' => now()],
        ]);

        DB::table('field_values')->insert([
            ['task_id' => $bar->id, 'field_id' => $this->statusFieldId, 'value' => 'Doing', 'updated_at' => now()],
            ['task_id' => $child->id, 'field_id' => $this->statusFieldId, 'value' => 'To do', 'updated_at' => now()],
        ]);

        // One dependency, so `dependencyLinks` is not empty on the timeline.
        DB::table('dependencies')->insert([
            'blocker_task_id' => $bar->id,
            'blocked_task_id' => $timed->id,
            'client_token' => sprintf('contract-dep-%s', uniqid('', true)),
            'created_at' => now(),
        ]);
    }

    /**
     * The other arm: a board the reader is a member of but does not arrange
     * from here, with one task assigned to them. Without it `assignedGroup`,
     * `assignedSummary.count` and the second workspace's name are all zero.
     */
    private function seedAssignedWork(): void
    {
        TenantContext::actIn($this->workspaceB);

        $colleagueId = (int) $this->colleague->id;
        $readerId = (int) $this->reader->id;

        $this->colleagueBoardId = (int) DB::table('spaces')->insertGetId([
            'name' => 'Colleague board',
            'visibility' => Space::VISIBILITY_MODULE,
            'owner_user_id' => $colleagueId,
            'created_by' => $colleagueId,
            'updated_by' => $colleagueId,
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        DB::table('space_members')->insert([
            'space_id' => $this->colleagueBoardId,
            'user_id' => $colleagueId,
            'role' => 'owner',
            'created_by' => $colleagueId,
            'created_at' => now(),
        ]);

        app(TaskAccessService::class)->flush();

        app(TaskService::class)->create($this->colleagueBoardId, [
            'title' => 'On somebody else’s board',
            'due_date' => now()->addDays(2)->toDateString(),
            'assigned_to' => $readerId,
        ], $colleagueId);

        TenantContext::actIn($this->workspaceA);
    }

    /**
     * One saved view, so `savedViews` and `savedViewCurrent` are more than an
     * empty list — `MineWire` passes both through as whole Eloquent models,
     * which is exactly the kind of shape that drifts unnoticed.
     */
    private function seedSavedView(): void
    {
        TenantContext::actIn($this->workspaceA);

        app(TaskSavedViewService::class)->create(
            $this->personalSpaceId,
            (int) $this->reader->id,
            'Everything',
            'list',
            [],
            false,
            MyTaskQuery::SCOPE_ALL
        );
    }

    /**
     * Two time blocks, so `cal=day`/`cal=days` carry a real
     * `type: 'time_block'` chip — this fixture never has, so a green run of
     * this file has never been evidence that `MineCalendarChip`'s block
     * fields (`block_id`, `open_url`, `focus_url`, `block_task`,
     * `block_task_do`, `block_task_time`, `recurrence`) actually agree with
     * what `TimeBlockChip::from()` puts on the wire. That gap is exactly
     * what stage 4b's own explorer named as the single biggest one.
     *
     * ⚠️ `time_blocks`/`time_block_recurrences` CARRY NO `tenant_id` AND ARE
     * NOT RLS-PROTECTED — Category D, `WHERE user_id = ?` throughout (see
     * {@see \App\Support\Tenancy\Rls::UNPROTECTED}) — so this seeds straight
     * into both tables rather than acting inside a workspace the way every
     * other `seed*()` here does.
     *
     * ⚠️ DATED OFF `now()`, LIKE {@see self::seedOwnWork()}'S OWN TASKS, not
     * a fixed calendar date. `test_the_calendar_response_carries_exactly_what_props_ts_declares()`
     * and `test_every_nested_shape_this_fixture_reaches_is_declared()` both
     * call `cal=day`/`cal=days` with no `day=` of their own, so
     * `CalendarWindow::from()` resolves both to a window that starts TODAY
     * — a hardcoded date would only ever land inside it on the day this was
     * written.
     *
     * ⚠️ ONE BARE, ONE TASK-LINKED AND RECURRING — the two shapes
     * `TimeBlockChip::from()` draws differently. The bare block's
     * `block_task`/`open_url`/`focus_url` are null and `recurrence` is
     * present-and-null (repeats nothing); the other is still ATTACHED to its
     * rule (`detached` stays false), so `recurrence` is a real
     * {@see MineBlockRecurrence} and `repeats` survives `slimCalendarChip()`
     * — the one path that reaches that interface at all, hence
     * {@see self::MUST_REACH}'s own new entry.
     */
    private function seedTimeBlocks(): void
    {
        TenantContext::actIn($this->workspaceA);

        $readerId = (int) $this->reader->id;
        $today = now();

        // A bare block — no task, so `block_task`, `block_task_do`,
        // `block_task_time`, `open_url` and `focus_url` all take their
        // "nobody" answer and `recurrence` ships present-and-null.
        DB::table('time_blocks')->insert([
            'user_id' => $readerId,
            'task_id' => null,
            'recurrence_id' => null,
            'detached' => false,
            'title' => 'Deep work block',
            'client_token' => sprintf('contract-block-bare-%s', uniqid('', true)),
            'block_date' => $today->toDateString(),
            'start_time' => '09:00:00',
            'duration_minutes' => 45,
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        // The task a recurring block plans an hour against — open, and on
        // the reader's own personal space, so `block_task_do`/
        // `block_task_time` both have a real task to answer about and
        // `open_url`/`focus_url` are real routes rather than the null
        // "lost sight of it" answer.
        $blockTask = app(TaskService::class)->create($this->personalSpaceId, [
            'title' => 'Plan against a block',
        ], $readerId);

        $recurrenceId = (int) DB::table('time_block_recurrences')->insertGetId([
            'user_id' => $readerId,
            'task_id' => (int) $blockTask->id,
            'title' => null,
            'start_time' => '14:00:00',
            'duration_minutes' => 60,
            'frequency' => RecurrenceRule::DAILY,
            'interval' => 1,
            'weekdays' => null,
            'anchor_date' => $today->toDateString(),
            'spawned_until' => null,
            'ends_on' => null,
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        // The occurrence itself — `recurrence_id` set AND `detached` false,
        // so {@see \App\Services\TaskTimeBlockRecurrenceService::attachedRuleIdOf()}
        // answers the rule's id and the chip's `recurrence` is the real
        // {@see MineBlockRecurrence}, not the "detached" null.
        DB::table('time_blocks')->insert([
            'user_id' => $readerId,
            'task_id' => (int) $blockTask->id,
            'recurrence_id' => $recurrenceId,
            'detached' => false,
            'title' => null,
            'client_token' => sprintf('contract-block-recurring-%s', uniqid('', true)),
            'block_date' => $today->toDateString(),
            'start_time' => '14:00:00',
            'duration_minutes' => 60,
            'created_at' => now(),
            'updated_at' => now(),
        ]);
    }
}
