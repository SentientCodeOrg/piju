<?php

namespace Tests\Tasks;

use App\Models\User;
use App\Services\CalendarPreference;
use App\Services\CalendarWindow;
use App\Services\TaskAccessService;
use App\Services\TaskSpaceService;
use App\Services\TenantProvisioner;
use App\Support\Tenancy\TenantContext;
use Illuminate\Support\Facades\DB;
use Tests\TestCase;

/**
 * `App\Services\Mine\MineScreen`'s chrome props — `mast`, `tabs`, `notices`,
 * `columns`, `emptyText`, `truncatedNote`, `lensNote` (stage 1's own seven),
 * plus `boardChrome` (stage 3's own ninth — see the class's own `MUST_REACH`
 * below). `schedule` (stage 2) is deliberately NOT one of the shapes this
 * file walks: it has its own dedicated
 * `tests/Tasks/MineScheduleChromeTest.php`, not this batch's file to touch.
 * Every one of these was tied to NOTHING before this file, unlike `MineWire`'s
 * own data props, which {@see \Tests\Tasks\MineWirePropsContractTest} pins
 * against `resources/js/web/app/mine/props.ts`.
 * dev-docs/2026-09-09-pijuapp-my-tasks.md's browser-QA finding 18: the defect
 * that made this page render blank was exactly a PHP↔TS gap of that kind, and
 * the chrome half added alongside it went unguarded.
 *
 * ⚠️ `boardChrome` IS THE ONE EXCEPTION TO "THIS FILE HAS NO LUXURY" BELOW —
 * added stage 3, alongside `resources/js/web/app/mine/props.ts`'s own
 * `MineBoardChrome`/`MineCardDetailChoice`/`MineBoardHint`, three real,
 * named, exported interfaces written FOR this exact wire shape, the same as
 * `MineColumn`/`MineNotice` below. `props.ts` joins this file's own three
 * source files for exactly that reason — see {@see self::PROPS_FILE}.
 * `MineCardDetailEveryone` is the one shape of the four this file does NOT
 * add to `MUST_REACH`: `/mine` guarantees `canSetDefault === false` always
 * ({@see \App\Services\Mine\MineScreen::boardEveryone()}'s own docblock), so
 * no fixture reachable through a real `/mine` request can ever produce a
 * non-null `details.everyone` to check it against — checked ONLY where it
 * happens to turn up, never required to.
 *
 * ⚠️ READ `MineWirePropsContractTest.php` FIRST — this follows its approach
 * rather than restate it: parse the TypeScript, walk a REAL response against
 * what was parsed, fail on either an UNDECLARED key the PHP sends or a
 * DECLARED key nothing sends. That file names ONE source
 * (`props.ts`, written FOR the wire, one interface per view). This one does
 * not have that luxury, and says so rather than pretending otherwise:
 *
 *   - `columns[]` parses cleanly against `MineColumn` (with its own nested
 *     `sort: MineColumnSort | null`) in `MineColumnHead.tsx` — a real,
 *     named, exported interface, written FOR this exact wire shape.
 *   - `mast.personalNote` and `mast.settings` parse cleanly against
 *     `MineMastPersonalNote` / `MineMastSettings` in `MineMast.tsx` — same.
 *   - `notices[]` parses cleanly against `MineNotice` in `Toolbar.tsx` —
 *     same.
 *   - `mast.quickAdd` and `tabs` are typed only as INLINE object literals
 *     nested inside a REACT COMPONENT's own props interface
 *     (`MineMastActionsProps.quickAdd`, `ToolbarProps.tabs`) — not a named,
 *     re-usable interface. This file parses that inline shape too (see
 *     {@see self::inlineObjectKeys()}) rather than settling for less, but it
 *     cannot verify what EITHER inline shape nests a level deeper:
 *     `MastAction` (`quickAdd.add`/`quickAdd.aiAssist`) and `ActivityTab`
 *     (`tabs.items[]`) both live in files this batch's brief does not name
 *     (`../Mast.tsx`, `resources/js/ui/app`) and are read only as opaque
 *     type names here.
 *   - `mast.title`, `emptyText` and `truncatedNote` are typed NOWHERE in the
 *     three files this batch was pointed at.
 *     `packages/ui/components/app/mine/MineMast.tsx`'s own docblock says as much
 *     for `title` explicitly: "the wire's own `mast.title` is therefore
 *     read by `Mine.tsx` alone, never handed down here." These three get
 *     the strongest check available without a declaration to parse — a
 *     `gettype()` assertion — stated as exactly that, not dressed up as a
 *     contract check.
 *   - `lensNote` is THIS BATCH'S OWN NEW FIELD (dev-docs/2026-09-09-pijuapp-my-tasks.md's
 *     finding 10). No `.ts`/`.tsx` file anywhere declares its shape yet —
 *     there is nothing to parse, not "parsing was impractical". Checked
 *     structurally instead, and the TypeScript this batch wants written is
 *     stated in the class docblock's own final paragraph, not left for
 *     someone else to reverse-engineer from this test.
 *
 * ⚠️ SO: TWO KINDS OF ASSERTION IN THIS FILE, AND EACH TEST'S OWN DOCBLOCK
 * SAYS WHICH. A "parses against" test fails the way `MineWirePropsContractTest`'s
 * own tests do — SENT BUT NOT DECLARED / DECLARED BUT NOT SENT / a required
 * property missing. A "no TS to check" test only proves PHP's own type,
 * which is real coverage (a key going missing, or turning into an array
 * where a string was, still fails it) but is not the same claim.
 *
 * ⚠️ THE WANTED TypeScript FOR `lensNote`, so this docblock is the answer
 * rather than a question left for whoever reads `resources/js/web/app/mine/props.ts`
 * next:
 *
 *   export interface MineLensNote {
 *     text: string;
 *     clear: { label: string; href: string };
 *   }
 *
 *   // On whichever interface types MineScreen's own seven chrome props —
 *   // it is not `props.ts`'s own MineListProps/MineCommonProps; MineScreen
 *   // ships these SEPARATELY, merged on afterwards (see that class's own
 *   // docblock) — add:
 *   lensNote: MineLensNote | null;
 *
 * Run with:
 *   PIJU_TEST_SUFFIX=<you> php vendor/bin/phpunit tests/Tasks/MineChromeContractTest.php
 */
final class MineChromeContractTest extends TestCase
{
    private const MAST_FILE = 'packages/ui/components/app/mine/MineMast.tsx';
    private const COLUMN_FILE = 'packages/ui/components/app/mine/MineColumnHead.tsx';
    private const TOOLBAR_FILE = 'resources/js/web/app/mine/Toolbar.tsx';

    /**
     * `boardChrome`'s own source, since stage 3 — the ONE shape in this file
     * typed in `props.ts` rather than a component `.tsx`, because
     * `App\Services\Mine\MineScreen::boardChrome()`'s return rides beside
     * `MineWire`'s own data props on the very same response, and that is
     * where the lead already declared its shape (`MineBoardChrome` and
     * friends) rather than in a fourth component file.
     */
    private const PROPS_FILE = 'resources/js/web/app/mine/props.ts';

    /**
     * Named interfaces this fixture must actually reach — the same guard
     * {@see \Tests\Tasks\MineWirePropsContractTest::MUST_REACH} keeps, over
     * this file's own smaller set: a fixture that quietly stopped producing
     * a sortable column, a quick-add offer, a notice or (since stage 3) a
     * board's own chrome would leave half this test checking nothing while
     * still passing.
     *
     * @var array<int, array{0: string, 1: string}> [file, interface]
     */
    private const MUST_REACH = [
        [self::COLUMN_FILE, 'MineColumn'],
        [self::COLUMN_FILE, 'MineColumnSort'],
        [self::COLUMN_FILE, 'MineColumnGroup'],
        [self::MAST_FILE, 'MineMastPersonalNote'],
        [self::MAST_FILE, 'MineMastSettings'],
        [self::TOOLBAR_FILE, 'MineNotice'],
        [self::PROPS_FILE, 'MineBoardChrome'],
        // FIX ROUND, server review finding 3 — this was the gap: a real,
        // named, exported interface with nobody checking the fixture still
        // reaches it.
        [self::PROPS_FILE, 'MineCalendarChrome'],
        [self::PROPS_FILE, 'MineCardDetailChoice'],
        [self::PROPS_FILE, 'MineBoardHint'],
    ];

    /** Which named/inline shapes this run actually looked at. @var array<string, int> */
    private array $reached = [];

    /** file path => stripped source, read once. @var array<string, string> */
    private array $sources = [];

    private User $reader;
    private int $workspaceA = 0;
    private int $workspaceB = 0;
    private int $personalSpaceId = 0;

    protected function setUp(): void
    {
        parent::setUp();

        // SeedTasksDemoSpace would widen the column plan and the notices
        // with a board this fixture never asked for — MineScreenTest's own
        // reason, restated.
        $this->withoutMiddleware(\App\Http\Middleware\SeedTasksDemoSpace::class);

        $readerId = (int) DB::connection('pgsql_provisioning')->table('users')->insertGetId([
            'username' => 'chrome_contract_reader',
            'email' => 'chrome.contract.reader@example.test',
            'full_name' => 'Chrome Contract Reader',
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        $provisioner = new TenantProvisioner();
        // Two workspaces (both the reader's own) — the `workspace` column
        // only joins MineScreen::columns()'s plan for a reader in more than
        // one, and MineColumn's own shape is otherwise unreached on that
        // column entry.
        $this->workspaceA = $provisioner->workspace('Chrome Contract Org A', ownerId: $readerId);
        $this->workspaceB = $provisioner->workspace('Chrome Contract Org B', ownerId: $readerId);

        $this->reader = User::findOrFail($readerId);

        TenantContext::apply([$this->workspaceA, $this->workspaceB], $this->workspaceA);

        $this->personalSpaceId = (int) app(TaskSpaceService::class)->personalFor($readerId)->id;

        // A templated field, so a `field.<id>` MineColumn entry exists too
        // — a different `class`/`cellClass` pair than every built-in column.
        DB::table('field_definitions')->insert([
            'space_id' => $this->personalSpaceId,
            'name' => 'Effort',
            'client_token' => 'chrome-contract-field-' . uniqid('', true),
            'type' => 'text',
            'template_key' => 'effort_' . uniqid(''),
            'rank' => 'f00001',
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        // One task, due today — reachable through the DUE column's own
        // sort href, and it is what lets `?sort=due` below light up a real,
        // non-null MineColumnSort.current rather than every column's own
        // `sort` staying at its OWN-column-unsorted shape alone.
        $taskId = (int) DB::table('tasks')->insertGetId([
            'space_id' => $this->personalSpaceId,
            'title' => 'Chrome contract fixture task',
            'due_date' => now()->toDateString(),
            'created_by' => $readerId,
            'assigned_to' => $readerId,
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        DB::table('space_links')->insert([
            'task_id' => $taskId,
            'space_id' => $this->personalSpaceId,
            'rank' => 'a00001',
            'is_home' => true,
            'is_listed' => true,
            'linked_at' => now(),
            'linked_by' => $readerId,
        ]);

        app(TaskAccessService::class)->flush();
    }

    // ─────────────────────────────────────────────────────────────────────
    // The nine keys, once, all present and nothing more.
    // ─────────────────────────────────────────────────────────────────────

    /**
     * ⚠️ A SUBSET CHECK, NOT AN EXACT ONE — `$this->chrome()` (see that
     * method's own docblock) decodes the WHOLE Inertia page, `MineWire`'s
     * own ~35 keys, `AppScreenProps`'s four (`title`/`url`/`flash`/`appShell`/`bodyClass`)
     * and Inertia's own `errors` included, because that is genuinely what a
     * real response carries and there is no narrower macro to ask for only
     * `MineScreen::chrome()`'s own share of it. No TS interface anywhere
     * names these nine together either (see the class docblock —
     * `MineScreen` ships them separately from `props.ts`'s own view
     * interfaces, merged on afterwards), so this is a literal list rather
     * than a parse — still real coverage: one of the nine silently missing
     * fails it, and every OTHER test in this file checks its own shape once
     * it is confirmed present.
     *
     * ⚠️ RENAMED FROM "...ALL_SEVEN_KEYS..." TO NINE (stage 3) AND NOW TEN
     * (stage 4a) — `schedule` (stage 2), `boardChrome` (stage 3) and
     * `calendarChrome` (stage 4a) each joined `MineScreen::chrome()`'s own
     * return after this test was first written, and none was ever added to
     * the literal list below at the time, which is exactly the kind of
     * silent gap this whole file exists to refuse everywhere else.
     * `timelineChrome` (stage 5) was the THIRD, and the batch that added it
     * noticed this test would not catch the omission — per-key
     * `assertArrayHasKey` over a literal list passes happily while the list
     * is short — and said so rather than leaving it. Hence the name carries
     * no number any more: a count in a test name goes stale silently, which
     * is the same failure one layer up.
     * `boardChrome`/`calendarChrome` are asserted PRESENT here on a LIST
     * response (where both values are `null`) precisely because that is the
     * one thing this particular test can prove that the view-specific tests
     * below cannot: the KEYS themselves are unconditional, on every view.
     */
    public function test_the_chrome_payload_carries_every_key_mine_screen_promises(): void
    {
        $chrome = $this->chrome();

        foreach (
            [
                'mast', 'tabs', 'notices', 'columns', 'emptyText', 'truncatedNote',
                'lensNote', 'schedule', 'boardChrome', 'calendarChrome', 'timelineChrome',
                'toolbarChrome', 'duplicateSpaces',
            ]
            as $key
        ) {
            $this->assertArrayHasKey(
                $key,
                $chrome,
                "MineScreen::chrome()'s own @return docblock promises `{$key}`, and this response does not carry it."
            );
        }

        $this->assertNull($chrome['boardChrome'], 'boardChrome must be null on a LIST response.');
        $this->assertNull($chrome['calendarChrome'], 'calendarChrome must be null on a LIST response.');
        $this->assertNull($chrome['timelineChrome'], 'timelineChrome must be null on a LIST response.');

        // ⚠️ THE ONE KEY OF THE TWELVE THAT IS NEVER NULL — stage 6's own
        // `toolbarChrome` draws on every view, unlike the three above it.
        // `MineToolbarChromeTest` covers its shape in full; this file's own
        // job stops at "the key exists and is not the null the other three
        // are here".
        $this->assertIsArray($chrome['toolbarChrome'], 'toolbarChrome must be present, and non-null, on every view.');

        // ⚠️ `null`, AND NOT `[]` — the thirteenth key. `/mine` draws no
        // "Duplicate section" dialog at all (`MyTasksController` never
        // computes a writable-board list, so Blade's own
        // `isset($duplicateSpaces)` is false and `list-sections.js` finds no
        // modal to offer the row from). An EMPTY ARRAY would say something
        // different and wrong: "the dialog is drawn and this reader has
        // nowhere to copy to", which still offers "In this space" and "In a
        // new space…". See `MineScreen::duplicateDestinations()`.
        $this->assertNull(
            $chrome['duplicateSpaces'],
            'duplicateSpaces must be null on /mine — an empty array means "the dialog is drawn, with no '
            . 'other board to copy to", which is a board answer and never this page\'s.'
        );
    }

    // ─────────────────────────────────────────────────────────────────────
    // columns — parses against MineColumn / MineColumnSort, MineColumnHead.tsx.
    // ─────────────────────────────────────────────────────────────────────

    public function test_columns_match_mine_column_including_the_nested_sort_menu(): void
    {
        $chrome = $this->chrome('&sort=due');
        $columns = $chrome['columns'];

        $this->assertNotEmpty($columns, 'the fixture must produce at least one column, or nothing below proves anything.');

        $sawSortedColumn = false;

        foreach ($columns as $index => $column) {
            $this->shape($column, self::COLUMN_FILE, 'MineColumn', "columns[{$index}]");

            if (($column['sort'] ?? null) !== null) {
                $this->shape($column['sort'], self::COLUMN_FILE, 'MineColumnSort', "columns[{$index}].sort");

                if (($column['sort']['current'] ?? null) === 'asc') {
                    $sawSortedColumn = true;
                    $this->assertNotNull(
                        $column['sort']['clearHref'],
                        "columns[{$index}] is the currently-sorted column, so MineColumnSort's own rule "
                        . '(clearHref non-null only while current is not null) must hold here.'
                    );
                }
            }

            if (($column['group'] ?? null) !== null) {
                $this->shape($column['group'], self::COLUMN_FILE, 'MineColumnGroup', "columns[{$index}].group");
            }
        }

        $this->assertTrue($sawSortedColumn, 'the fixture asked for ?sort=due; the due column must report current: "asc".');

        // Index 0 is always the locked name column — MineColumn's own
        // docblock, ported rather than re-derived.
        $this->assertSame('title', $columns[0]['key']);
        $this->assertTrue($columns[0]['locked']);

        // The templated field reached its own column, with the field-only
        // classes MineColumn's docblock names.
        $fieldColumns = array_values(array_filter($columns, static fn (array $c): bool => str_starts_with($c['key'], 'field.')));
        $this->assertNotEmpty($fieldColumns, 'the fixture seeded a templated field; a field.<id> column must exist.');
        $this->assertSame('tasks-field-col', $fieldColumns[0]['class']);
        $this->assertSame('tasks-field-cell', $fieldColumns[0]['cellClass']);
    }

    public function test_columns_match_mine_column_when_grouped_by_column(): void
    {
        $chrome = $this->chrome('&group=due');
        $columns = $chrome['columns'];

        $dueColumn = null;
        foreach ($columns as $col) {
            if ($col['key'] === 'due') {
                $dueColumn = $col;
                break;
            }
        }

        $this->assertNotNull($dueColumn, 'due column must exist in columns.');
        $this->assertTrue($dueColumn['groupable']);
        $this->assertNotNull($dueColumn['group']);
        $this->shape($dueColumn['group'], self::COLUMN_FILE, 'MineColumnGroup', 'dueColumn.group');
        $this->assertTrue($dueColumn['group']['isGrouped']);
        $this->assertSame('fas fa-xmark', $dueColumn['group']['icon']);
        $this->assertSame(__('app.clear_grouping'), $dueColumn['group']['label']);
    }

    // ─────────────────────────────────────────────────────────────────────
    // mast — personalNote and settings parse against named interfaces;
    // quickAdd parses against its own INLINE shape; title does not parse at
    // all (see the class docblock).
    // ─────────────────────────────────────────────────────────────────────

    public function test_mast_personal_note_matches_mine_mast_personal_note(): void
    {
        $mast = $this->chrome()['mast'];

        $this->shape($mast['personalNote'], self::MAST_FILE, 'MineMastPersonalNote', 'mast.personalNote');
        $this->assertIsArray($mast['personalNote']['points'], 'MineMastPersonalNote.points is PersonalNotePoint[] — at least an array, even where this file cannot parse that nested type.');
    }

    public function test_mast_settings_matches_mine_mast_settings(): void
    {
        $mast = $this->chrome()['mast'];

        $this->shape($mast['settings'], self::MAST_FILE, 'MineMastSettings', 'mast.settings');
    }

    /**
     * `MineMastActionsProps.quickAdd`'s own inline type —
     * `{ add: MastAction; aiAssist: MastAction | null } | null` — parsed for
     * its OWN two keys. `MastAction` itself is opaque here: it is declared
     * in `../Mast.tsx`, which this batch's brief does not name, so `add`'s
     * and `aiAssist`'s own fields (`glyph`/`label`/`tooltip`, read off
     * `SpaceMast::quickAdd()`) are asserted by TYPE only, not by contract.
     */
    public function test_mast_quick_add_matches_its_inline_shape(): void
    {
        $mast = $this->chrome()['mast'];
        $quickAdd = $mast['quickAdd'];

        $this->assertNotNull($quickAdd, 'the fixture\'s reader owns their own space and must be offered quick add.');

        $inline = $this->inlineObjectKeys(self::MAST_FILE, 'MineMastActionsProps', 'quickAdd');
        $this->assertNotNull(
            $inline,
            'MineMastActionsProps.quickAdd could not be parsed as an inline object type — '
            . 'either the property was renamed/removed in ' . self::MAST_FILE . ', or its type is no '
            . 'longer an inline `{ ... }` literal. Read that file before assuming this test is stale.'
        );

        $keys = array_keys($quickAdd);
        sort($keys);
        $expected = array_merge($inline['required'], $inline['optional']);
        sort($expected);

        $this->assertSame(
            $expected,
            $keys,
            "mast.quickAdd carries " . implode(', ', $keys) . ' — disagrees with the inline shape '
            . 'MineMastActionsProps.quickAdd declares in ' . self::MAST_FILE . '.'
        );

        $this->assertIsArray($quickAdd['add'], 'quickAdd.add should be an object typed by the opaque MastAction (../Mast.tsx, out of this file\'s scope).');
        $this->assertArrayHasKey('glyph', $quickAdd['add']);
        $this->assertArrayHasKey('label', $quickAdd['add']);
        $this->assertArrayHasKey('tooltip', $quickAdd['add']);

        $this->reached['quickAdd inline'] = ($this->reached['quickAdd inline'] ?? 0) + 1;
    }

    /**
     * No TS file in this batch's scope types `mast.title` at all —
     * `MineMast.tsx`'s own docblock says it is read by `Mine.tsx` alone.
     * The strongest available check: PHP's own type, nothing more claimed.
     */
    public function test_mast_title_is_a_non_empty_string_no_ts_declares_it(): void
    {
        $title = $this->chrome()['mast']['title'];

        $this->assertIsString($title);
        $this->assertNotSame('', $title);
        $this->assertSame(__('app.my_tasks'), $title);
    }

    // ─────────────────────────────────────────────────────────────────────
    // tabs — parses against ToolbarProps' own inline `tabs` shape.
    // ─────────────────────────────────────────────────────────────────────

    /**
     * `ToolbarProps.tabs`'s own inline type — `{ label: string; items:
     * ActivityTab[] }`. `ActivityTab` itself lives in `resources/js/ui/app`,
     * outside this batch's three named files, so `items[]`'s own entries
     * are checked by type/shape (the keys `SpaceTabStrip::for()` is known
     * to emit — `MineScreenTest.php` already exercises `key`/`inertia`
     * directly) rather than against a parsed `ActivityTab`.
     */
    public function test_tabs_matches_its_inline_shape_in_toolbar_props(): void
    {
        $tabs = $this->chrome()['tabs'];

        $inline = $this->inlineObjectKeys(self::TOOLBAR_FILE, 'ToolbarProps', 'tabs');
        $this->assertNotNull(
            $inline,
            'ToolbarProps.tabs could not be parsed as an inline object type in ' . self::TOOLBAR_FILE . '.'
        );

        $keys = array_keys($tabs);
        sort($keys);
        $expected = array_merge($inline['required'], $inline['optional']);
        sort($expected);

        $this->assertSame($expected, $keys);

        $this->assertIsString($tabs['label']);
        $this->assertIsArray($tabs['items']);
        $this->assertNotEmpty($tabs['items']);

        foreach ($tabs['items'] as $index => $item) {
            $this->assertArrayHasKey('key', $item, "tabs.items[{$index}] (ActivityTab, opaque here) is expected to carry at least `key`.");
            $this->assertArrayHasKey('inertia', $item, "tabs.items[{$index}] is expected to carry at least `inertia` — MineScreen::tabs()'s own patch.");
        }

        $this->reached['tabs inline'] = ($this->reached['tabs inline'] ?? 0) + 1;
    }

    // ─────────────────────────────────────────────────────────────────────
    // notices — parses against MineNotice, Toolbar.tsx.
    // ─────────────────────────────────────────────────────────────────────

    public function test_notices_match_mine_notice(): void
    {
        // Sorted AND grouped, so both notices exist — MineScreenTest's own
        // fixture for the identical reason.
        $chrome = $this->chrome('&sort=due&group=assignee');
        $notices = $chrome['notices'];

        $this->assertNotEmpty($notices, 'the fixture asked for ?sort=due&group=assignee; both notices must be present.');

        $this->each($notices, self::TOOLBAR_FILE, 'MineNotice', 'notices');
    }

    // ─────────────────────────────────────────────────────────────────────
    // emptyText / truncatedNote — no TS declares either, in this batch's
    // three files or anywhere else this file was pointed at.
    // ─────────────────────────────────────────────────────────────────────

    public function test_empty_text_is_a_string_no_ts_declares_it(): void
    {
        $this->assertSame(__('app.no_tasks'), $this->chrome()['emptyText']);
    }

    public function test_truncated_note_is_null_or_a_string_no_ts_declares_it(): void
    {
        $this->assertNull($this->chrome()['truncatedNote'], 'the fixture is one page, so nothing here is truncated.');
    }

    // ─────────────────────────────────────────────────────────────────────
    // lensNote — this batch's own new field. No TS declares its shape at
    // all yet (not "hard to parse" — there is nothing written to parse), so
    // this is checked structurally and the wanted TypeScript is stated in
    // the class docblock instead of being left for the next reader to guess.
    // ─────────────────────────────────────────────────────────────────────

    public function test_lens_note_is_null_when_nothing_is_narrowed(): void
    {
        $this->assertNull($this->chrome()['lensNote']);
    }

    public function test_lens_note_shape_matches_what_this_batch_wants_ts_to_declare(): void
    {
        $lensNote = $this->chrome('&workspace=' . $this->workspaceB)['lensNote'];

        $this->assertIsArray($lensNote);
        $this->assertIsString($lensNote['text'] ?? null);
        $this->assertIsArray($lensNote['clear'] ?? null);
        $this->assertIsString($lensNote['clear']['label'] ?? null);
        $this->assertIsString($lensNote['clear']['href'] ?? null);

        $keys = array_keys($lensNote);
        sort($keys);
        $this->assertSame(['clear', 'text'], $keys);

        $clearKeys = array_keys($lensNote['clear']);
        sort($clearKeys);
        $this->assertSame(['href', 'label'], $clearKeys);
    }

    // ─────────────────────────────────────────────────────────────────────
    // boardChrome — stage 3's own new field, parses against MineBoardChrome
    // / MineCardDetailChoice / MineBoardHint, all three real, named,
    // exported interfaces in resources/js/web/app/mine/props.ts (see
    // self::PROPS_FILE) — this file's own second source, and the only one
    // of the four not to live in a component .tsx.
    // ─────────────────────────────────────────────────────────────────────

    /**
     * ⚠️ `?view=board`, NOT THIS FILE'S OWN DEFAULT — every other test above
     * calls {@see self::chrome()} with no `$view`, because `?view=list` is
     * where `mast`/`tabs`/`notices`/`columns`/`emptyText`/`truncatedNote`/`lensNote`
     * all live. `boardChrome` is the opposite: null on list (proven by
     * {@see self::test_the_chrome_payload_carries_all_nine_keys_mine_screen_promises()}'s
     * own final assertion) and only ever an object on the board.
     */
    public function test_board_chrome_matches_mine_board_chrome(): void
    {
        $boardChrome = $this->chrome('', 'board')['boardChrome'];

        $this->assertNotNull($boardChrome, 'the fixture rendered ?view=board; boardChrome must not be null there.');

        $this->shape($boardChrome, self::PROPS_FILE, 'MineBoardChrome', 'boardChrome');
    }

    /**
     * `details.choices[]` — one entry per `cardDetailChoices`, which `/mine`
     * always offers a non-empty subset of
     * ({@see \App\Services\BoardPreference::DETAILS_ACROSS_SPACES}, four of
     * five, unconditionally) — no extra fixture state has to be arranged
     * for this to be non-empty.
     */
    public function test_board_chrome_details_choices_match_mine_card_detail_choice(): void
    {
        $choices = $this->chrome('', 'board')['boardChrome']['details']['choices'];

        $this->assertNotEmpty($choices, '/mine always offers at least one card detail switch.');

        $this->each($choices, self::PROPS_FILE, 'MineCardDetailChoice', 'boardChrome.details.choices');
    }

    /**
     * ⚠️ `MineCardDetailEveryone` IS DELIBERATELY NOT IN `MUST_REACH` — see
     * the class docblock. `/mine` guarantees `canSetDefault === false`
     * always, so `details.everyone` is always `null` on any response THIS
     * file's own fixture (a real `/mine` request) can produce, and there is
     * no way to arrange otherwise without calling
     * `MineScreen::boardChrome()` directly — which
     * `tests/Tasks/MineScreenTest.php` already does, with a hand-built
     * payload, for the parallel `canEdit === false` case.
     */
    public function test_board_chrome_details_everyone_is_null_since_can_set_default_is_always_false_on_mine(): void
    {
        $everyone = $this->chrome('', 'board')['boardChrome']['details']['everyone'];

        $this->assertNull($everyone, '/mine guarantees canSetDefault === false; details.everyone must be null.');
    }

    /**
     * `hint` — non-null on the fixture's own untouched arrangement: manual
     * sort, section grouping, a reader editing their own board are
     * `board-hint.blade.php`'s own three reachable conditions
     * ({@see \Tests\Tasks\MineScreenTest}'s own `boardChrome()['hint']`
     * tests cover all four, including the one unreachable through any real
     * request — `canEdit === false` — by calling the method directly), and
     * every one of the three already holds without adding a single query
     * parameter to {@see self::chrome()}'s own default fetch.
     */
    public function test_board_chrome_hint_matches_mine_board_hint(): void
    {
        $hint = $this->chrome('', 'board')['boardChrome']['hint'];

        $this->assertNotNull($hint, "the fixture's own default arrangement (manual sort, section grouping) must draw the hint.");

        $this->shape($hint, self::PROPS_FILE, 'MineBoardHint', 'boardChrome.hint');
    }

    // ─────────────────────────────────────────────────────────────────────
    // calendarChrome — FIX ROUND, server review finding 3. The comment that
    // used to stand here ("NO TS DECLARES ITS SHAPE YET") is stale:
    // `MineCalendarChrome` exists in props.ts now, exported, written for
    // this exact wire shape. It is in MUST_REACH below, and its outer keys
    // (details/nav/grid/plan) are checked by `shape()` the same way
    // `MineBoardChrome` is. `details`/`nav`/`grid`/`plan` THEMSELVES stay
    // inline-object checks — none of the four is its own further named
    // interface, so this file's own `inlineObjectKeys()`/manual-assertion
    // technique (already used for `mast.quickAdd`/`tabs`) is what reaches
    // them, one test each, below.
    // ─────────────────────────────────────────────────────────────────────

    /**
     * ⚠️ `?view=calendar&cal=month`, NOT THIS FILE'S OWN DEFAULT — every
     * test above calls {@see self::chrome()} with no `$view` or `'board'`.
     * `calendarChrome` is the same shape of exception `boardChrome` is: null
     * on list (proven by
     * {@see self::test_the_chrome_payload_carries_every_key_mine_screen_promises()}'s
     * own final assertion) and only ever an object on the calendar, and only
     * while its own window is year/month/week —
     * {@see \Tests\Tasks\MinePageReactTest} is where the day/days Blade
     * fallback is proven; this fixture only ever asks for `cal=month`.
     */
    public function test_calendar_chrome_details_matches_the_shape_this_batch_wants_ts_to_declare(): void
    {
        $calendarChrome = $this->chrome('&cal=month', 'calendar')['calendarChrome'];

        $this->assertNotNull($calendarChrome, 'the fixture rendered ?view=calendar&cal=month; calendarChrome must not be null there.');

        // The outer shape — fixes finding 3: `MineCalendarChrome` now exists
        // and must be in MUST_REACH, checked the same way `MineBoardChrome`
        // is. Dropping or renaming `grid` (or `details`/`nav`/`plan`) fails
        // here first, rather than only crashing the calendar host silently.
        $this->shape($calendarChrome, self::PROPS_FILE, 'MineCalendarChrome', 'calendarChrome');

        $details = $calendarChrome['details'];

        // ⚠️ THE FIXED "Details" WORD NOW, NOT THE CURRENT MODE — toolbar-
        // popovers plan, decision C, step 1: the mode moved to its own
        // segmented control (`MineCalendarModes`), so this trigger only ever
        // opens the detail switches, matching the board's own fixed word.
        $this->assertSame(__('app.calendar_details'), $details['label']);
        $this->assertSame('fas fa-rectangle-list', $details['icon']);
        $this->assertIsString($details['windowTitle']);
        $this->assertIsString($details['title']);
        $this->assertIsArray($details['modes']);
        $this->assertCount(6, $details['modes'], 'all six of CalendarWindow::MODES must be offered, whatever the current one is.');
        $this->assertSame(CalendarWindow::MODES, array_column($details['modes'], 'key'));
        $this->assertArrayNotHasKey('scheduleWords', $calendarChrome, 'the list\'s words ride a schedule page only.');

        foreach ($details['modes'] as $mode) {
            $this->assertIsString($mode['key'] ?? null);
            $this->assertIsString($mode['icon'] ?? null);
            $this->assertIsString($mode['label'] ?? null);
            $this->assertIsString($mode['href'] ?? null);
            $this->assertIsBool($mode['current'] ?? null);
        }

        $this->assertSame(
            1,
            count(array_filter($details['modes'], static fn (array $mode): bool => $mode['current'])),
            'exactly one mode must be marked current.'
        );

        // The SAME shape the board's own choices already parse against —
        // {@see self::MUST_REACH}'s own `MineCardDetailChoice` entry, proven
        // reachable there; reused here rather than declared a second time.
        $this->each($details['choices'], self::PROPS_FILE, 'MineCardDetailChoice', 'calendarChrome.details.choices');

        $keys = array_column($details['choices'], 'key');
        $this->assertSame(
            CalendarPreference::DETAILS_ACROSS_SPACES,
            $keys,
            "/mine's own calendar offers exactly this catalogue, never an assignee switch."
        );

        $this->assertNull($details['everyone'], '/mine guarantees canSetDefault === false; details.everyone must be null.');
    }

    /** The Agenda list's three words are props on a schedule page, and only there. */
    public function test_schedule_words_ride_a_schedule_page_only(): void
    {
        $chrome = $this->chrome('&cal=schedule&month=2026-09', 'calendar')['calendarChrome'];

        // The same shape check as a month page, on the window that adds a key
        // (`scheduleWords?`) and drops one (`grid.year?`): props.ts must say both.
        $this->shape($chrome, self::PROPS_FILE, 'MineCalendarChrome', 'calendarChrome (schedule)');
        $this->assertArrayNotHasKey('year', $chrome['grid']);

        $this->assertSame(
            [
                'empty' => __('app.calendar_schedule_empty'),
                'quiet' => __('app.calendar_schedule_quiet'),
                'allDay' => __('app.all_day'),
            ],
            $chrome['scheduleWords']
        );
        $this->assertNull($chrome['nav']['hint'], 'a list has nothing to drag.');
        $this->assertSame(__('app.next_month'), $chrome['nav']['next']['label']);
        $this->assertSame('cal=schedule&month=2026-10', substr($chrome['nav']['next']['href'], strlen('/mine?view=calendar&')));
    }

    public function test_calendar_chrome_nav_and_plan_match_the_shape_this_batch_wants_ts_to_declare(): void
    {
        $calendarChrome = $this->chrome('&cal=month', 'calendar')['calendarChrome'];

        $nav = $calendarChrome['nav'];
        $this->assertIsString($nav['label']);
        $this->assertIsString($nav['previous']['href'] ?? null);
        $this->assertIsString($nav['previous']['label'] ?? null);
        $this->assertIsString($nav['next']['href'] ?? null);
        $this->assertIsString($nav['next']['label'] ?? null);

        // `today` is always present now (decision D, §7 T) — Apple
        // Calendar's own pill never disappears. `here` is whichever way this
        // fixture's default month happens to land; both states are legitimate
        // here, {@see \Tests\Tasks\MineScreenTest} proves both branches
        // directly against a fixed window.
        $this->assertIsString($nav['today']['href'] ?? null);
        $this->assertSame(__('app.today'), $nav['today']['label']);
        $this->assertIsBool($nav['here']);

        // `hint` — `/mine`'s own `canEdit` is hard-`true` and this fixture
        // asked for `cal=month`, so the one reachable non-null branch must
        // hold without any further arrangement; {@see \Tests\Tasks\MineScreenTest}
        // proves the null branches (year, `canEdit === false`) directly.
        $this->assertSame(
            [
                'text' => __('app.calendar_drag_hint'),
                'show' => __('app.hint_show'),
                'hide' => __('app.hint_hide'),
            ],
            $nav['hint']
        );

        $plan = $calendarChrome['plan'];
        $this->assertSame(route('app.plan'), $plan['href']);
        $this->assertSame(__('app.plan_title'), $plan['label']);
        $this->assertIsString($plan['glyph']);
    }

    /**
     * FIX ROUND, server review finding 3. `grid` is the one sub-object
     * `MineChromeContractTest` never reached at all: `CalendarHost.tsx`
     * reads all five plain strings plus every one of `year`'s four fields
     * with no optional chaining, and none of the twelve was asserted
     * anywhere — the outer `shape()` call in the `details` test above
     * catches `grid` being dropped or renamed wholesale, but not one of
     * its own keys silently going missing or changing type, which is what
     * this proves instead.
     */
    public function test_calendar_chrome_grid_matches_the_shape_this_batch_wants_ts_to_declare(): void
    {
        // `year` rides a year window only ({@see MineScreen::calendarChrome()}),
        // so the full shape is read off `cal=year` and a month page must lack it.
        $this->assertArrayNotHasKey('year', $this->chrome('&cal=month', 'calendar')['calendarChrome']['grid']);
        $calendarChrome = $this->chrome('&cal=year', 'calendar')['calendarChrome'];
        $grid = $calendarChrome['grid'];

        // The six top-level keys, diffed against `MineCalendarChrome.grid`'s
        // own inline type rather than hand-picked — a renamed or missing one
        // fails here even if nobody remembered to assert it individually.
        $inline = $this->inlineObjectKeys(self::PROPS_FILE, 'MineCalendarChrome', 'grid');
        $this->assertNotNull(
            $inline,
            'MineCalendarChrome.grid could not be parsed as an inline object type — either the '
            . 'property was renamed/removed in ' . self::PROPS_FILE . ', or its type is no longer an '
            . 'inline `{ ... }` literal.'
        );

        $keys = array_keys($grid);
        sort($keys);
        $expected = array_merge($inline['required'], $inline['optional']);
        sort($expected);

        $this->assertSame(
            $expected,
            $keys,
            'calendarChrome.grid carries ' . implode(', ', $keys) . ' — disagrees with the inline shape '
            . 'MineCalendarChrome.grid declares in ' . self::PROPS_FILE . '.'
        );

        $this->reached['grid inline'] = ($this->reached['grid inline'] ?? 0) + 1;

        $this->assertSame(__('app.open_day'), $grid['openDay']);
        $this->assertSame(__('app.add_task_on'), $grid['addTaskOn']);
        $this->assertSame(__('app.no_due_date'), $grid['noDueDate']);
        $this->assertSame(__('app.undated_drop_hint'), $grid['undatedDropHint']);
        $this->assertSame(__('app.google_event'), $grid['googleEvent']);

        $year = $grid['year'];
        $yearKeys = array_keys($year);
        sort($yearKeys);
        $this->assertSame(['keys', 'nothing', 'scale', 'steps'], $yearKeys);

        $this->assertSame(__('app.year_keys'), $year['keys']);
        $this->assertSame(__('app.year_scale'), $year['scale']);
        $this->assertSame(__('app.year_nothing'), $year['nothing']);

        $this->assertSame(
            [
                ['level' => 0, 'label' => __('app.year_scale_none')],
                ['level' => 1, 'label' => __('app.year_scale_light')],
                ['level' => 2, 'label' => __('app.year_scale_some')],
                ['level' => 3, 'label' => __('app.year_scale_heavy')],
            ],
            $year['steps'],
            'four bands, level 0..3, in that order — the legend CSS is keyed on the level.'
        );
    }

    /**
     * The nested-shape guard on this file's own fixture — the same role
     * {@see \Tests\Tasks\MineWirePropsContractTest::test_every_nested_shape_this_fixture_reaches_is_declared()}
     * plays there. Runs every test above's own fetch once more and asserts
     * every entry of {@see self::MUST_REACH}, plus the two inline shapes,
     * was actually exercised.
     */
    public function test_every_shape_this_fixture_reaches_was_actually_checked(): void
    {
        $this->test_columns_match_mine_column_including_the_nested_sort_menu();
        $this->test_mast_quick_add_matches_its_inline_shape();
        $this->test_tabs_matches_its_inline_shape_in_toolbar_props();
        $this->test_notices_match_mine_notice();
        $this->test_mast_personal_note_matches_mine_mast_personal_note();
        $this->test_mast_settings_matches_mine_mast_settings();
        $this->test_board_chrome_matches_mine_board_chrome();
        $this->test_board_chrome_details_choices_match_mine_card_detail_choice();
        $this->test_board_chrome_hint_matches_mine_board_hint();
        // FIX ROUND, finding 3 — the two calls that populate `reached` for
        // `MineCalendarChrome` (via the `details` test's own `shape()` call)
        // and for `grid inline` below.
        $this->test_calendar_chrome_details_matches_the_shape_this_batch_wants_ts_to_declare();
        $this->test_calendar_chrome_grid_matches_the_shape_this_batch_wants_ts_to_declare();

        foreach (self::MUST_REACH as [$file, $interface]) {
            $this->assertArrayHasKey(
                $this->reachedKey($file, $interface),
                $this->reached,
                "this fixture never produced a value for {$interface} in {$file}. Either the fixture "
                . 'stopped seeding what reaches it (fix the fixture), or the PHP genuinely stopped '
                . 'carrying that shape, in which case the TS is now typing something nothing sends.'
            );
        }

        $this->assertArrayHasKey('quickAdd inline', $this->reached);
        $this->assertArrayHasKey('tabs inline', $this->reached);
        $this->assertArrayHasKey('grid inline', $this->reached);
    }

    // ─────────────────────────────────────────────────────────────────────
    // Fetching.
    // ─────────────────────────────────────────────────────────────────────

    /**
     * A real `GET /mine?view={$view}`, flag on — the WHOLE Inertia page's
     * props (`MineWire`'s own ~35 keys, `AppScreenProps`'s four, and
     * `MineScreen::chrome()`'s nine merged over the top), decoded off the
     * SAME `data-page` JSON the browser itself reads (Inertia's own test
     * macro — `inertiaProps()` with no argument returns everything), never
     * off a raw PHP array — `assertSee` lies on an Inertia response, and
     * this is the same discipline `MineWirePropsContractTest::wireFor()`
     * and `MineScreenTest.php` both already take. Every test in this file
     * reads only the chrome keys back out of it.
     *
     * ⚠️ `$view` DEFAULTS TO `'list'`, stage 1's own scope — every test
     * written before stage 3 calls this with no argument and must keep
     * reading exactly the response it always has. Stage 3's own
     * `boardChrome` tests are the only callers that pass `'board'`.
     *
     * @param string $extraQuery Its own leading `&`.
     * @param string $view
     * @return array<string, mixed>
     */
    private function chrome(string $extraQuery = '', string $view = 'list'): array
    {
        $response = $this->actingAs($this->reader)->get('/mine?view=' . $view . $extraQuery);
        $response->assertOk();

        return $response->inertiaProps();
    }

    // ─────────────────────────────────────────────────────────────────────
    // The comparison — one object against one NAMED interface.
    // ─────────────────────────────────────────────────────────────────────

    /**
     * @param mixed $value
     */
    private function shape($value, string $file, string $interface, string $where): void
    {
        $this->assertIsArray($value, "{$where} should be an object typed by `{$interface}` ({$file}).");

        $declared = $this->declared($file, $interface);
        $known = array_merge($declared['required'], $declared['optional']);
        $keys = array_keys($value);

        $extra = array_values(array_diff($keys, $known));
        $missing = array_values(array_diff($declared['required'], $keys));

        $this->assertSame(
            [],
            $extra,
            "{$where} carries " . implode(', ', $extra) . ", which `{$interface}` in {$file} does not declare."
        );

        $this->assertSame(
            [],
            $missing,
            "{$where} is missing " . implode(', ', $missing) . ", which `{$interface}` in {$file} declares "
            . 'as REQUIRED (no `?`).'
        );

        $this->reached[$this->reachedKey($file, $interface)] = ($this->reached[$this->reachedKey($file, $interface)] ?? 0) + 1;
    }

    /**
     * @param mixed $value
     */
    private function each($value, string $file, string $interface, string $where): void
    {
        $this->assertIsArray($value);

        foreach ($value as $key => $entry) {
            $this->shape($entry, $file, $interface, "{$where}[{$key}]");
        }
    }

    private function reachedKey(string $file, string $interface): string
    {
        return "{$file}::{$interface}";
    }

    // ─────────────────────────────────────────────────────────────────────
    // Reading the TypeScript.
    //
    // ⚠️ NOT A TYPESCRIPT PARSER — MineWirePropsContractTest.php's own note,
    // restated: this reads property NAMES out of a file this repository
    // writes, and fails loudly rather than silently checking nothing when
    // it cannot find what it was asked for. Extended past that file's own
    // technique in ONE way — {@see self::inlineObjectKeys()} — because two
    // of the seven props this file covers are typed as an inline object
    // literal nested inside a component's OWN props interface rather than a
    // top-level `export interface`.
    // ─────────────────────────────────────────────────────────────────────

    /**
     * @return array{required: string[], optional: string[]}
     */
    private function declared(string $file, string $interface): array
    {
        $source = $this->source($file);

        $found = preg_match(
            '/\bexport\s+interface\s+' . preg_quote($interface, '/') . '\s*(extends\s+([A-Za-z0-9_]+)\s*)?\{/',
            $source,
            $match,
            PREG_OFFSET_CAPTURE
        );

        $this->assertSame(
            1,
            $found,
            "`export interface {$interface}` is not in {$file}. Either it was renamed there and not here, "
            . 'or it was deleted while MineScreen still carries the shape.'
        );

        $open = $match[0][1] + strlen($match[0][0]) - 1;
        $body = $this->braced($source, $open, "{$interface} in {$file}");

        $parsed = $this->propertiesOf($body);

        if (($match[2][0] ?? '') !== '') {
            $base = $this->declared($file, $match[2][0]);
            $parsed['required'] = array_merge($parsed['required'], $base['required']);
            $parsed['optional'] = array_merge($parsed['optional'], $base['optional']);
        }

        $parsed['required'] = array_values(array_unique($parsed['required']));
        $parsed['optional'] = array_values(array_diff(array_unique($parsed['optional']), $parsed['required']));

        $this->assertNotSame(
            [],
            array_merge($parsed['required'], $parsed['optional']),
            "`{$interface}` in {$file} parsed to no properties at all."
        );

        return $parsed;
    }

    /**
     * The inline object type ONE property of a NAMED interface carries —
     * `quickAdd: { add: MastAction; aiAssist: MastAction | null } | null;`
     * inside `MineMastActionsProps`, for instance. Returns null when the
     * property is not found, or its type is not an inline `{ ... }` at all
     * (a bare type reference, a union of scalars, …) — callers fail loudly
     * on null rather than silently checking nothing.
     *
     * @return array{required: string[], optional: string[]}|null
     */
    private function inlineObjectKeys(string $file, string $interface, string $property): ?array
    {
        $source = $this->source($file);

        $found = preg_match(
            '/\bexport\s+interface\s+' . preg_quote($interface, '/') . '\s*\{/',
            $source,
            $match,
            PREG_OFFSET_CAPTURE
        );

        $this->assertSame(1, $found, "`export interface {$interface}` is not in {$file}.");

        $open = $match[0][1] + strlen($match[0][0]) - 1;
        $body = $this->braced($source, $open, "{$interface} in {$file}");

        foreach ($this->topLevelSegments($body) as $segment) {
            if (preg_match('/^\s*' . preg_quote($property, '/') . '\s*\??\s*:(.*)$/s', $segment, $typeMatch) !== 1) {
                continue;
            }

            $typeText = $typeMatch[1];
            $bracePos = strpos($typeText, '{');

            if ($bracePos === false) {
                return null;
            }

            $inner = $this->braced($typeText, $bracePos, "{$interface}.{$property} in {$file}");

            return $this->propertiesOf($inner);
        }

        return null;
    }

    /**
     * @return array{required: string[], optional: string[]}
     */
    private function propertiesOf(string $body): array
    {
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

        return ['required' => $required, 'optional' => $optional];
    }

    /**
     * The text between `$open`'s `{` and its matching `}`.
     */
    private function braced(string $source, int $open, string $label): string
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

        $this->fail("`{$label}` has an unbalanced body.");
    }

    /**
     * An interface (or inline object) body split on the `;` that end its
     * own properties — never one inside a nested object/array type.
     *
     * ⚠️ `{`/`(`/`[` ONLY — NOT `<`/`>`, DELIBERATELY. A generic
     * (`Record<string, X>`) never appears in any body this file parses, and
     * `MineMastActionsProps`'s own `icon: (glyph: string) => React.ReactNode;`
     * does: tracking `>` as a closer without a matching opener on an arrow
     * type's own `=>` sends depth negative and corrupts every segment after
     * it. `MineWirePropsContractTest.php`'s own `topLevelSegments()` — which
     * this is ported from — has the identical three-bracket set for the
     * identical reason.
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
     * `$file` with every comment removed, read once — a docblock naming a
     * key must not be read as declaring one.
     */
    private function source(string $file): string
    {
        if (isset($this->sources[$file])) {
            return $this->sources[$file];
        }

        $path = base_path($file);
        $this->assertFileExists($path, "{$file} is what this test compares MineScreen's chrome against.");

        $source = (string) file_get_contents($path);
        $source = (string) preg_replace('#/\*.*?\*/#s', '', $source);
        $source = (string) preg_replace('#//[^\n]*#', '', $source);

        return $this->sources[$file] = $source;
    }
}
