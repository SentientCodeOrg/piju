<?php

namespace SentientOS\Tests\Tasks;

use App\Models\Space;
use App\Models\SpaceMember;
use App\Services\TaskAccessService;
use App\Services\TaskUsageReport;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Tests\TestCase;

/**
 * The superadmin usage page's numbers — GET /tasks/system/usage.
 *
 * ⚠️ THE TWO RULES THIS FILE EXISTS FOR PULL IN OPPOSITE DIRECTIONS, and both
 * of them are the point of the page.
 *
 * It must COUNT what its reader cannot read. A private space is closed to
 * superadmins like everybody else, so a report that resolved
 * {@see TaskAccessService} first would answer "nothing is happening here" on an
 * instance where a great deal is. Every count below is arranged so that the
 * space it comes from is invisible to the person asking.
 *
 * And it must DISCLOSE ALMOST NOTHING. Counts, dates and the names of
 * colleagues — never a space name, never a task title, never a comment, never
 * an id that could be pasted into a URL. The disclosure test walks the whole
 * payload and fails on any string that came out of the content tables, so a
 * metric added to the report without being thought about fails the build rather
 * than shipping.
 *
 * ⚠️ WITH ONE EXCEPTION THAT IS DELIBERATE AND IS TESTED AS SUCH: since
 * 2026-08-26 `heaviestFiles()` NAMES the ten heaviest files. A file name is
 * content — the tests below assert that it comes out, so that removing it is
 * as loud a change as adding it was, and that nothing ELSE about the file
 * comes out with it.
 *
 * Run with:
 *   docker exec -e DB_CONNECTION=sqlite -e DB_DATABASE=:memory: sentient-os-app \
 *     php vendor/bin/phpunit tests/Tasks/TaskUsageReportTest.php
 */
final class TaskUsageReportTest extends TestCase
{
    private const MIGRATIONS = [
        '2026_08_17_153236_create_task_teams_and_spaces',
        '2026_08_17_155804_create_task_sections_and_tasks',
        '2026_08_23_120000_create_task_space_links',
        '2026_08_23_150000_drop_section_and_position_from_tasks',
        '2026_08_18_210000_add_project_activity_to_tasks',
        '2026_08_18_165746_add_type_and_approval_to_tasks',
        '2026_08_18_165747_create_task_custom_field_tables',
        '2026_08_17_172540_create_task_collaboration_tables',
        '2026_08_31_120000_add_space_id_to_task_events',
        '2026_08_31_140000_allow_board_rows_in_task_events',
        // The personal board is a space like any other, and the totals count
        // how many of them exist — so the column has to be here.
        '2026_08_18_203900_add_personal_admin_to_task_spaces',
        '2026_08_23_170000_create_task_notes',
        '2026_08_23_183000_add_folders_and_pins_to_task_notes',
        '2026_08_23_210000_add_order_to_task_notes',
        // Turns every `user_id` above into `user_id`. Its POSITION here does
        // not matter — buildSchema() runs it last whatever the order.
        '2026_09_01_092000_rename_task_admin_columns_to_user',
    ];

    /**
     * Text that must never leave the report.
     *
     * ⚠️ THE FILE NAME IS NOT IN HERE ANY MORE, AND THAT IS THE DECISION.
     * `heaviestFiles()` names the ten heaviest on purpose — see the class
     * docblock — so the name below is asserted PRESENT by
     * `test_the_heaviest_files_are_named` and absent from everything else by
     * `test_only_the_heaviest_list_carries_a_file_name`.
     */
    private const SECRETS = [
        'Board nobody may read',
        'Reorganise the whole department',
        'A comment about it',
        'A note about it',
    ];

    /** The name the heaviest list is allowed — and required — to disclose. */
    private const HEAVY_FILE = 'Contract with the supplier.pdf';

    private TaskUsageReport $report;

    /** @var array<string, int> */
    private array $admin = [];

    /** @var array<string, int> */
    private array $space = [];

    protected function setUp(): void
    {
        parent::setUp();

        $this->buildAdminTables();
        $this->buildModuleTables();
        $this->seedFixtures();

        app(TaskAccessService::class)->flush();
        $this->report = app(TaskUsageReport::class);
    }

    // ------------------------------------------------------ counting it all

    public function test_the_totals_count_a_space_no_superadmin_can_open(): void
    {
        // The arrangement's private board is reachable by one person. It is
        // still one of the three spaces on this instance.
        $this->assertFalse(
            app(TaskAccessService::class)->canView($this->space['secret'], $this->admin['root']),
            'The arrangement is wrong if the superadmin can already read it.'
        );

        $totals = $this->report->totals();

        $this->assertSame(3, $totals['spaces']);
        $this->assertSame(2, $totals['spaces_private']);
        $this->assertSame(0, $totals['spaces_team']);
        $this->assertSame(1, $totals['spaces_module']);
        $this->assertSame(1, $totals['spaces_personal']);
        $this->assertSame(1, $totals['spaces_archived']);
    }

    public function test_the_totals_count_the_work_on_it(): void
    {
        $totals = $this->report->totals();

        // Three tasks: the secret one, the completed one, and the open one on
        // the module board.
        $this->assertSame(3, $totals['tasks']);
        $this->assertSame(2, $totals['tasks_open']);
        $this->assertSame(1, $totals['tasks_completed']);
        $this->assertSame(1, $totals['tasks_overdue']);
        $this->assertSame(1, $totals['comments']);
        $this->assertSame(1, $totals['notes']);
        $this->assertSame(1, $totals['teams']);
    }

    /**
     * ⚠️ THE ONE FIGURE ON THE PAGE THAT IS NOT ABOUT BEHAVIOUR. A file is the
     * only thing Tasks stores outside the database, so this is the product's
     * disk footprint — and it is the DATABASE's opinion of it: what was
     * uploaded, not what a `du` would report.
     */
    public function test_the_totals_weigh_the_files(): void
    {
        $totals = $this->report->totals();

        $this->assertSame(2, $totals['files']);
        $this->assertSame(1500 + 2500, $totals['files_bytes']);
    }

    /**
     * ⚠️ A FILE'S LIVENESS IS ITS TASK'S. `task_attachments` has no
     * `deleted_at` of its own, so nothing but the task scope keeps a binned
     * task's files out of the instance's disk figure.
     */
    public function test_a_binned_tasks_files_are_weighed_nowhere(): void
    {
        DB::table('tasks')->where('title', 'Reorganise the whole department')->update([
            'deleted_at' => '2026-08-20 09:00:00',
        ]);

        $totals = app(TaskUsageReport::class)->totals();

        $this->assertSame(1, $totals['files']);
        $this->assertSame(2500, $totals['files_bytes']);

        $row = $this->rowFor('owner', app(TaskUsageReport::class));
        $this->assertSame(0, $row['files']);
        $this->assertSame(0, $row['files_bytes']);
    }

    /**
     * ⚠️ AND SO IS A FILE ON A DELETED BOARD'S WORK, which is the same rule one
     * step out: deleting a space touches the `task_spaces` row alone, so
     * without the live() scope the page would go on charging the instance for
     * disk no screen in the product can reach.
     */
    public function test_files_on_a_deleted_space_are_weighed_nowhere(): void
    {
        DB::table('spaces')->where('id', $this->space['secret'])->update([
            'deleted_at' => '2026-08-22 09:00:00',
        ]);
        app(TaskAccessService::class)->flush();

        $totals = app(TaskUsageReport::class)->totals();

        $this->assertSame(1, $totals['files']);
        $this->assertSame(2500, $totals['files_bytes']);
    }

    /**
     * ⚠️ THE COLUMN AND THE CARD ADD UP. Somebody whose only trace in the
     * product is a file they attached has to get a row, or the instance total
     * is bigger than the column beneath it with nothing to explain where the
     * difference went.
     */
    public function test_a_person_whose_only_trace_is_a_file_is_listed_and_weighed(): void
    {
        $row = $this->rowFor('uploader');

        // ⚠️ `has_the_module` IS TRUE FOR EVERY MEMBER NOW, so asserting it
        // false said nothing about this person — it only held while the
        // fixture's empty permission list quietly left them in no workspace.
        // The flag is directory membership, and the row it decorates is drawn
        // either way; what this test is about is the FILE, which is a trace
        // like a comment is and has to be weighed even though its uploader has
        // created nothing.
        $this->assertTrue($row['has_the_module']);
        $this->assertSame(0, $row['tasks_created']);
        $this->assertSame(1, $row['files']);
        $this->assertSame(2500, $row['files_bytes']);

        $rows = app(TaskUsageReport::class)->rows();
        $totals = app(TaskUsageReport::class)->totals();

        $this->assertSame(
            $totals['files_bytes'],
            array_sum(array_column($rows, 'files_bytes')) + $totals['files_bytes_unattributed'],
            'The per-person weights plus the unattributed weight must add up to the instance total.'
        );
    }

    /**
     * ⚠️ THE INVARIANT ABOVE USED TO BE ASSERTED WITHOUT THE THIRD TERM, and it
     * passed only because every fixture file had an uploader. `fk_task_
     * attachments_uploader` is ON DELETE SET NULL, so deleting one admin puts
     * production in the state below — and countBy()/sumBy() group by
     * `uploaded_by`, so those files land in nobody's row. The card read 12
     * files / 2.2 MB over a Files column summing to 11 / 1.6 MB.
     *
     * The fix is not to hide them: they are on the disk. It is to give them a
     * figure of their own, so the page adds up and says what the remainder is.
     */
    public function test_a_file_whose_uploader_was_deleted_is_still_accounted_for(): void
    {
        DB::table('attachments')
            ->where('original_name', self::HEAVY_FILE)
            ->update(['uploaded_by' => null]);

        $report = app(TaskUsageReport::class);
        $totals = $report->totals();
        $rows = $report->rows();

        // Still on the disk, and still in the instance's two figures.
        $this->assertSame(2, $totals['files']);
        $this->assertSame(1500 + 2500, $totals['files_bytes']);

        // In nobody's row — which is why it needs a figure of its own.
        $this->assertSame(1, $totals['files_unattributed']);
        $this->assertSame(1500, $totals['files_bytes_unattributed']);
        $this->assertSame(2500, array_sum(array_column($rows, 'files_bytes')));

        // And with the third term the page adds up again.
        $this->assertSame(
            $totals['files'],
            array_sum(array_column($rows, 'files')) + $totals['files_unattributed']
        );
        $this->assertSame(
            $totals['files_bytes'],
            array_sum(array_column($rows, 'files_bytes')) + $totals['files_bytes_unattributed']
        );
    }

    /**
     * ⚠️ AND THE TWO EXTRA FIGURES ARE ZERO WHEN NOTHING IS LOOSE, so the view
     * can decide whether to draw the cards at all on that alone.
     */
    public function test_nothing_is_unattributed_while_every_file_has_an_uploader(): void
    {
        $totals = $this->report->totals();

        $this->assertSame(0, $totals['files_unattributed']);
        $this->assertSame(0, $totals['files_bytes_unattributed']);
    }

    /**
     * ⚠️ THE WEIGHT SORTS AS BYTES, NOT AS ITS LABEL. The row carries the raw
     * number precisely so "900 KB" cannot outrank "1.4 MB" on its first digit.
     */
    public function test_the_rows_sort_by_file_weight(): void
    {
        $weights = array_column($this->report->rows('files_bytes', 'desc'), 'files_bytes');

        $this->assertSame(2500, $weights[0]);
    }

    public function test_a_deleted_task_is_counted_nowhere(): void
    {
        DB::table('tasks')->where('title', 'Reorganise the whole department')->update([
            'deleted_at' => '2026-08-20 09:00:00',
        ]);

        $totals = $this->report->totals();

        $this->assertSame(2, $totals['tasks']);
        $this->assertSame(1, $totals['tasks_open']);
        $this->assertSame(0, $totals['tasks_overdue']);

        $row = $this->rowFor('owner');
        $this->assertSame(0, $row['tasks_assigned_open']);
        $this->assertSame(0, $row['tasks_assigned_overdue']);
    }

    /**
     * ⚠️ DELETING A SPACE DOES NOT DELETE ITS TASKS. `TaskSpaceService::delete()`
     * soft-deletes the `task_spaces` row and nothing else, so a report that
     * only checked `tasks.deleted_at` went on counting every task, comment and
     * note on a space no screen in the product can open — and said so on the
     * same page that had just stopped counting the space.
     */
    public function test_work_on_a_deleted_space_is_counted_nowhere(): void
    {
        DB::table('spaces')->where('id', $this->space['secret'])->update([
            'deleted_at' => '2026-08-22 09:00:00',
        ]);
        app(TaskAccessService::class)->flush();
        $report = app(TaskUsageReport::class);

        $totals = $report->totals();

        $this->assertSame(2, $totals['spaces']);
        // The secret board's one task, its comment and its note go with it.
        $this->assertSame(2, $totals['tasks']);
        $this->assertSame(0, $totals['tasks_overdue']);
        $this->assertSame(0, $totals['comments']);
        $this->assertSame(0, $totals['notes']);

        $row = $this->rowFor('owner', $report);
        $this->assertSame(0, $row['tasks_created']);
        $this->assertSame(0, $row['tasks_assigned_open']);
        $this->assertSame(0, $row['comments']);
        $this->assertSame(0, $row['notes']);
        // The membership row outlives the space; it must not be counted either.
        $this->assertSame(1, $row['spaces_member']);
    }

    /**
     * ⚠️ AND NEITHER IS THE DATE BESIDE THOSE ZEROES. `last_active_at` was the
     * one read in the class that went straight to `DB::table('activity')`
     * rather than through live(), so it answered from events on tasks every
     * other figure on the row had just excluded. The row then read "has done
     * nothing, was active on Friday" — ten zeroes and a date, contradicting each
     * other on one line.
     *
     * The events are not deleted with the space and should not be. They are
     * simply not evidence of use that still exists.
     */
    public function test_a_date_is_not_kept_alive_by_work_on_a_deleted_space(): void
    {
        // `idle` holds the module and has done nothing — so one event on the
        // secret board is their whole history, and losing the board loses it.
        $secret = (int) DB::table('tasks')->where('space_id', $this->space['secret'])->value('id');

        DB::table('activity')->insert([
            'task_id' => $secret,
            'user_id' => $this->admin['idle'],
            'event_type' => 'commented',
            'created_at' => '2026-08-21 11:00:00',
        ]);

        $before = $this->rowFor('idle', app(TaskUsageReport::class));
        $this->assertNotNull($before['last_active_at'], 'the premise failed: no activity to lose');

        DB::table('spaces')->where('id', $this->space['secret'])->update([
            'deleted_at' => '2026-08-22 09:00:00',
        ]);
        app(TaskAccessService::class)->flush();

        $after = $this->rowFor('idle', app(TaskUsageReport::class));

        $this->assertNull($after['last_active_at']);
        // And the counts beside it agree, which is the point — the row used to
        // read "has done nothing, was active on Friday".
        $this->assertSame(0, $after['tasks_created']);
    }

    /**
     * ⚠️ THE CARD AND THE TABLE COUNT THE SAME PEOPLE. A membership row outlives
     * the space it names, so somebody whose only trace was a seat on a deleted
     * space used to be counted in "Have used it" and then drawn as a row of ten
     * zeroes — or, with no module grant, not drawn at all, leaving the card one
     * ahead of the table with nothing to explain the difference.
     */
    public function test_a_seat_on_a_deleted_space_does_not_make_somebody_active(): void
    {
        $ghost = $this->admin('ghost', false, []);

        DB::table('space_members')->insert([
            'space_id' => $this->space['secret'],
            'user_id' => $ghost,
            'role' => SpaceMember::ROLE_VIEWER,
        ]);
        DB::table('spaces')->where('id', $this->space['secret'])->update([
            'deleted_at' => '2026-08-22 09:00:00',
        ]);
        app(TaskAccessService::class)->flush();

        $report = app(TaskUsageReport::class);
        $rows = $report->rows();

        // ⚠️ THEY DO GET A ROW, AND THAT IS NOT WHAT THIS TEST IS ABOUT. Every
        // person in the workspace gets one — `rows()` merges the directory
        // with the people who have left a trace — so the ghost appears with ten
        // zeroes beside their name, which is the honest answer to "what has
        // this person done here". The assertion used to be that they were
        // absent entirely, which only held while the fixture's "no permissions"
        // quietly meant "in no workspace".
        $ghostRow = array_values(array_filter(
            $rows,
            static fn (array $row): bool => (int) $row['user_id'] === $ghost
        ));

        $this->assertCount(1, $ghostRow);
        $this->assertSame(0, $ghostRow[0]['spaces_member'], 'a seat on a deleted board was counted');

        // ⚠️ AND ACTIVE IS THE WORD THAT MATTERS. `root`, who created the
        // module board, `owner`, who still has the personal board, and
        // `uploader`, whose file is on a board that is still there — but not
        // the ghost, whose only seat was on the board just deleted.
        $this->assertSame(3, $report->totals()['people_active']);
    }

    public function test_a_persons_row_counts_the_private_space_they_are_alone_on(): void
    {
        $row = $this->rowFor('owner');

        $this->assertSame(2, $row['spaces_created']);
        $this->assertSame(2, $row['spaces_member']);
        $this->assertSame(2, $row['spaces_owner']);
        $this->assertSame(1, $row['tasks_created']);
        $this->assertSame(1, $row['tasks_assigned_open']);
        $this->assertSame(1, $row['tasks_assigned_overdue']);
        $this->assertSame(1, $row['comments']);
        $this->assertSame(1, $row['notes']);
        // ⚠️ PARSED, NOT COMPARED AS A STRING. The column is `timestamptz` —
        // mandatory in this product, which spans time zones by definition — and
        // Postgres hands it back with its offset (`+00`), where the fixture
        // wrote a naive literal. Comparing the instants says what this
        // assertion means; comparing the text asserts the driver's formatting.
        $this->assertTrue(
            \Carbon\Carbon::parse($row['last_active_at'])
                ->equalTo(\Carbon\Carbon::parse('2026-08-21 08:00:00')),
            'last_active_at was ' . $row['last_active_at']
        );
    }

    /**
     * ⚠️ THE TWO COLUMNS OVERLAP AND THE THIRD IS THEIR UNION. Somebody named
     * directly on a space their team also holds is on ONE space; a page that
     * added the columns up would say two.
     */
    public function test_a_space_held_both_directly_and_through_a_team_is_counted_once(): void
    {
        DB::table('space_teams')->insert([
            'space_id' => $this->space['open'],
            'team_id' => $this->teamId,
            'role' => SpaceMember::ROLE_EDITOR,
        ]);
        DB::table('space_members')->insert([
            'space_id' => $this->space['open'],
            'user_id' => $this->admin['teamer'],
            'role' => SpaceMember::ROLE_VIEWER,
        ]);

        $row = $this->rowFor('teamer');

        $this->assertSame(1, $row['spaces_member']);
        $this->assertSame(1, $row['spaces_via_teams']);
        $this->assertSame(1, $row['spaces_reachable']);
    }

    public function test_somebody_who_left_the_workspace_but_still_owns_work_is_listed(): void
    {
        // ⚠️ MEMBERSHIP, WHERE THIS USED TO DELETE A MODULE PERMISSION. Sentient
        // OS answered "has the module" by reading `admin_permissions`; here the
        // whole application is the module, so leaving the tenant is what takes
        // it away, and the row they built stays put — a usage report is exactly
        // the place a dangling owner must still turn up.
        DB::table('tenant_users')->where('user_id', $this->admin['owner'])->delete();
        app(TaskAccessService::class)->flush();

        $row = $this->rowFor('owner');

        $this->assertFalse($row['has_the_module']);
        $this->assertSame(2, $row['spaces_created']);
    }

    public function test_somebody_who_holds_the_module_and_has_never_used_it_is_listed(): void
    {
        $row = $this->rowFor('idle');

        $this->assertTrue($row['has_the_module']);
        $this->assertSame(0, $row['spaces_created']);
        $this->assertSame(0, $row['spaces_member']);
        $this->assertSame(0, $row['tasks_created']);
        $this->assertNull($row['last_active_at']);
    }

    // ---------------------------------------------------------- the ordering

    public function test_the_rows_sort_by_the_column_asked_for(): void
    {
        $descending = array_column($this->report->rows('tasks_created', 'desc'), 'tasks_created');
        $ascending = array_column($this->report->rows('tasks_created', 'asc'), 'tasks_created');

        $this->assertSame($descending, array_reverse($ascending));
        $this->assertSame(max($descending), $descending[0]);
    }

    public function test_an_unknown_sort_falls_back_rather_than_raising(): void
    {
        // A bookmark to a column that has since been renamed should still draw
        // the page.
        $this->assertSame(
            array_column($this->report->rows(TaskUsageReport::DEFAULT_SORT, 'desc'), 'user_id'),
            array_column($this->report->rows('; DROP TABLE tasks', 'desc'), 'user_id')
        );
    }

    /**
     * ⚠️ "Never" is not the top of "most recently active".
     */
    public function test_a_person_who_has_never_acted_sorts_last_either_way(): void
    {
        foreach (['desc', 'asc'] as $direction) {
            $rows = $this->report->rows('last_active_at', $direction);
            $last = end($rows);

            $this->assertNull($last['last_active_at'], 'Sorted ' . $direction);
        }
    }

    // ------------------------------------------------------- and disclosing

    /**
     * ⚠️ THE CONTRACT OF THE WHOLE CLASS, walked rather than spot-checked. Any
     * string anywhere in the payload that came out of a content table fails,
     * so a metric added without thinking about it cannot ship quietly.
     */
    public function test_the_report_returns_no_space_name_task_title_comment_or_note(): void
    {
        // ⚠️ heaviestFiles() IS IN THE WALK. It is the one method that returns
        // content, so it is the one most able to bring the rest out with it —
        // the task a file is on is a title, and the board it is on is a name.
        $payload = json_encode([
            $this->report->totals(),
            $this->report->rows(),
            $this->report->heaviestFiles(),
        ]);

        foreach (self::SECRETS as $secret) {
            $this->assertStringNotContainsString($secret, (string) $payload);
        }
    }

    // ------------------------------------------------- the ten heaviest files

    /**
     * ⚠️ THE ONE DELIBERATE DISCLOSURE, ASSERTED AS A REQUIREMENT. A list of
     * ten weights nobody can match to a file is a page that says the product is
     * costing you disk and then refuses to say which disk — so the name has to
     * come out, and losing it has to fail the build the same way adding it
     * would have.
     */
    public function test_the_heaviest_files_are_named(): void
    {
        $heaviest = $this->report->heaviestFiles();

        $this->assertCount(2, $heaviest);
        // Biggest first: the 2500-byte one on the open board, then the
        // 1500-byte one on the board no superadmin may open — which is the
        // point, since the whole page counts across spaces its reader cannot
        // read.
        $this->assertSame('Agenda.pdf', $heaviest[0]['name']);
        $this->assertSame(2500, $heaviest[0]['size_bytes']);
        $this->assertSame('Uploader', $heaviest[0]['uploader']);

        $this->assertSame(self::HEAVY_FILE, $heaviest[1]['name']);
        $this->assertSame(1500, $heaviest[1]['size_bytes']);
        $this->assertSame('Owner', $heaviest[1]['uploader']);
    }

    /**
     * ⚠️ AND THE NAME IS ALL THAT COMES OUT. The task the file is on, the board
     * it is on and its own id are exactly what would turn this list from a name
     * to go and look for into a way into a private board.
     */
    public function test_a_heaviest_row_carries_no_task_board_or_id(): void
    {
        foreach ($this->report->heaviestFiles() as $file) {
            $this->assertSame(
                ['name', 'size_bytes', 'uploader', 'uploaded_at'],
                array_keys($file),
                'A field was added to the heaviest-files row. This list is the report\'s ONE disclosure and '
                . 'its bound is that it names the file and nothing around it.'
            );
        }
    }

    /**
     * ⚠️ AND NOTHING ELSE ON THE PAGE LEARNED THE NAME. The per-person columns
     * count files; a name reaching them would put content on a row that is
     * drawn for every colleague rather than ten times in all.
     */
    public function test_only_the_heaviest_list_carries_a_file_name(): void
    {
        $elsewhere = (string) json_encode([$this->report->totals(), $this->report->rows()]);

        $this->assertStringNotContainsString(self::HEAVY_FILE, $elsewhere);
        $this->assertStringContainsString(
            self::HEAVY_FILE,
            (string) json_encode($this->report->heaviestFiles()),
            'The premise failed: the heaviest list is meant to name it.'
        );
    }

    /**
     * ⚠️ THE SAME LIVENESS AS EVERY OTHER FIGURE. A file on a deleted board is
     * disk nobody can reach; naming it at the top of this list would be the
     * page's one disclosure spent on something that is not even there.
     */
    public function test_a_file_on_a_deleted_space_is_never_named(): void
    {
        DB::table('spaces')->where('id', $this->space['secret'])->update([
            'deleted_at' => '2026-08-22 09:00:00',
        ]);
        app(TaskAccessService::class)->flush();

        $heaviest = app(TaskUsageReport::class)->heaviestFiles();

        $this->assertCount(1, $heaviest);
        $this->assertSame('Agenda.pdf', $heaviest[0]['name']);
    }

    /**
     * ⚠️ THE LENGTH IS THE BOUND ON THE DISCLOSURE, so it is a constant and the
     * method takes no argument at all. A limit a caller could raise — a console
     * command, a future query string — is the bound sitting somewhere it can be
     * argued with, which is how ten names become a way to enumerate a private
     * board's whole cabinet.
     */
    public function test_the_list_is_never_longer_than_the_ceiling(): void
    {
        $open = (int) DB::table('tasks')->where('title', 'Still open')->value('id');

        for ($i = 0; $i < 15; $i++) {
            $this->attachment($open, 'filler-' . $i . '.bin', 100 + $i, $this->admin['root']);
        }

        $this->assertCount(TaskUsageReport::HEAVIEST, app(TaskUsageReport::class)->heaviestFiles());

        $this->assertSame(
            [],
            (new \ReflectionMethod(TaskUsageReport::class, 'heaviestFiles'))->getParameters(),
            'heaviestFiles() must take no argument: the cap IS the disclosure bound.'
        );
    }

    /**
     * ⚠️ A DELETED UPLOADER LEAVES THE FILE. The join has to be a LEFT one, or
     * the heaviest file in the product drops off the list that exists to name
     * it because of who put it there.
     */
    public function test_a_file_whose_uploader_is_gone_is_still_named(): void
    {
        DB::table('attachments')->update(['uploaded_by' => null]);

        $heaviest = app(TaskUsageReport::class)->heaviestFiles();

        $this->assertCount(2, $heaviest);
        // ⚠️ null, NOT A WORDED ABSENCE. Every other field this class returns
        // is data for the view to word, and a `__()` in the service would bake
        // the request's locale into a report whose argument for taking no actor
        // is that a console command can reach the same numbers.
        $this->assertNull($heaviest[0]['uploader']);
    }

    /**
     * ⚠️ THE BINNED-TASK PATH, ON THE ONE METHOD THAT RETURNS CONTENT. It holds
     * today only because heaviestFiles() shares liveAttachments() with every
     * count on the page — so a change that gave it a query of its own, to add a
     * join or to stop paying for the correlated subquery, would start naming
     * files from binned work with every other test still green.
     */
    public function test_a_binned_tasks_file_is_never_named(): void
    {
        DB::table('tasks')->where('title', 'Reorganise the whole department')->update([
            'deleted_at' => '2026-08-20 09:00:00',
        ]);

        $heaviest = app(TaskUsageReport::class)->heaviestFiles();

        $this->assertCount(1, $heaviest);
        $this->assertSame('Agenda.pdf', $heaviest[0]['name']);
        $this->assertNotContains(self::HEAVY_FILE, array_column($heaviest, 'name'));
    }

    /**
     * ⚠️ AND NO IDS EITHER, beyond the admin's own. A space id is the one thing
     * on this page that could be pasted into a URL, and the report handles them
     * internally to make the membership union exact.
     */
    public function test_a_row_carries_no_space_or_task_id(): void
    {
        $allowed = [
            'user_id', 'name', 'username', 'avatar_path', 'is_active', 'is_superadmin',
            'has_the_module', 'spaces_created', 'spaces_member', 'spaces_owner',
            'spaces_via_teams', 'spaces_reachable', 'tasks_created', 'tasks_assigned_open',
            'tasks_assigned_overdue', 'tasks_completed', 'comments', 'notes', 'files',
            'files_bytes', 'last_active_at',
        ];

        foreach ($this->report->rows() as $row) {
            $this->assertSame(
                $allowed,
                array_keys($row),
                'A field was added to the usage row. If it can carry content or an id, it must not be there; '
                . 'if it cannot, add it to this list and to SECRETS above.'
            );
        }
    }

    // ----------------------------------------------------------- arrangement

    private int $teamId = 0;

    /**
     * ⚠️ TAKES A REPORT, because `activeAdminIds()` is memoised per instance —
     * a test that mutates rows and then asks the setUp instance would get the
     * admin set from before the change.
     *
     * @param string $who
     * @param TaskUsageReport|null $report
     * @return array<string, mixed>
     */
    private function rowFor(string $who, ?TaskUsageReport $report = null): array
    {
        foreach (($report ?? $this->report)->rows() as $row) {
            if ($row['user_id'] === $this->admin[$who]) {
                return $row;
            }
        }

        $this->fail('No usage row for ' . $who);
    }

    private function seedFixtures(): void
    {
        $this->admin = [
            'root' => $this->admin('root', true, []),
            'owner' => $this->admin('owner', false, ['module_tasks_view', 'module_tasks_edit']),
            'teamer' => $this->admin('teamer', false, ['module_tasks_view', 'module_tasks_edit']),
            'idle' => $this->admin('idle', false, ['module_tasks_view']),
            // ⚠️ NO GRANT AND NO OTHER TRACE. Their whole mark on the
            // product is one file, which is what makes them the case the
            // disk figure has to add up over — see the test named for them.
            'uploader' => $this->admin('uploader', false, []),
        ];

        $this->teamId = (int) DB::table('teams')->insertGetId(['name' => 'Programme']);
        DB::table('team_members')->insert(['team_id' => $this->teamId, 'user_id' => $this->admin['teamer']]);

        // A private board with one member — invisible to the superadmin asking
        // for this report, which is the whole point of counting it.
        $this->space['secret'] = $this->space('Board nobody may read', Space::VISIBILITY_PRIVATE, $this->admin['owner']);
        DB::table('space_members')->insert([
            'space_id' => $this->space['secret'],
            'user_id' => $this->admin['owner'],
            'role' => SpaceMember::ROLE_OWNER,
        ]);

        // Somebody's personal board, archived, and owned by the same person.
        $this->space['personal'] = $this->space('My tasks', Space::VISIBILITY_PRIVATE, $this->admin['owner']);
        DB::table('spaces')->where('id', $this->space['personal'])->update([
            'personal_user_id' => $this->admin['owner'],
            'archived_at' => '2026-08-19 09:00:00',
        ]);
        DB::table('space_members')->insert([
            'space_id' => $this->space['personal'],
            'user_id' => $this->admin['owner'],
            'role' => SpaceMember::ROLE_OWNER,
        ]);

        $this->space['open'] = $this->space('Everyone', Space::VISIBILITY_MODULE, $this->admin['root']);

        $secret = $this->task('Reorganise the whole department', $this->space['secret'], [
            'created_by' => $this->admin['owner'],
            'assigned_to' => $this->admin['owner'],
            'due_date' => '2026-08-01',
        ]);
        $this->task('Already done', $this->space['open'], [
            'created_by' => $this->admin['root'],
            'completed_by' => $this->admin['root'],
            'completed_at' => '2026-08-20 10:00:00',
        ]);
        $open = $this->task('Still open', $this->space['open'], ['created_by' => $this->admin['root']]);

        // One file on the board no superadmin may open, one on the board
        // everybody can — so the disk figure is counting across the same
        // invisible space every other number here does.
        $this->attachment($secret, self::HEAVY_FILE, 1500, $this->admin['owner']);
        $this->attachment($open, 'Agenda.pdf', 2500, $this->admin['uploader']);

        DB::table('comments')->insert([
            'task_id' => $secret,
            'user_id' => $this->admin['owner'],
            'body' => 'A comment about it',
            'created_at' => '2026-08-20 08:00:00',
        ]);

        DB::table('notes')->insert([
            'space_id' => $this->space['secret'],
            'title' => 'A note about it',
            'body' => 'A note about it',
            'created_by' => $this->admin['owner'],
            'created_at' => '2026-08-20 08:30:00',
        ]);

        DB::table('activity')->insert([
            'task_id' => $secret,
            'user_id' => $this->admin['owner'],
            'event_type' => 'created',
            'created_at' => '2026-08-21 08:00:00',
        ]);
    }

    /**
     * @param int $taskId
     * @param string $name
     * @param int $bytes
     * @param int $uploadedBy
     * @return int
     */
    private function attachment(int $taskId, string $name, int $bytes, int $uploadedBy): int
    {
        return (int) DB::table('attachments')->insertGetId([
            'task_id' => $taskId,
            'filename' => 'stored-' . $taskId . '.pdf',
            'original_name' => $name,
            'mime_type' => 'application/pdf',
            'size_bytes' => $bytes,
            'storage_path' => 'tasks/' . $taskId . '/stored-' . $taskId . '.pdf',
            'uploaded_by' => $uploadedBy,
            'created_at' => '2026-08-20 09:30:00',
        ]);
    }

    /**
     * @param string $title
     * @param int $spaceId
     * @param array<string, mixed> $attributes
     * @return int
     */
    private function task(string $title, int $spaceId, array $attributes = []): int
    {
        $id = (int) DB::table('tasks')->insertGetId(array_merge([
            'space_id' => $spaceId,
            'title' => $title,
        ], $attributes));

        DB::table('space_links')->insert([
            'task_id' => $id,
            'space_id' => $spaceId,
            'is_home' => true,
            'is_listed' => true,
        ]);

        return $id;
    }

    /**
     * @param string $name
     * @param string $visibility
     * @param int $createdBy
     * @return int
     */
    private function space(string $name, string $visibility, int $createdBy): int
    {
        return (int) DB::table('spaces')->insertGetId([
            'name' => $name,
            'visibility' => $visibility,
            'owner_user_id' => $createdBy,
            'created_by' => $createdBy,
        ]);
    }

    /**
     * @param string $name
     * @param bool $superadmin
     * @param string[] $permissions
     * @return int
     */
    private function admin(string $name, bool $superadmin, array $permissions): int
    {
        $id = (int) DB::table('users')->insertGetId([
            'username' => $name,
            'email' => $name . '@example.test',
            'full_name' => ucfirst($name),
            'is_superadmin' => $superadmin,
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

        return $id;
    }

    private function buildAdminTables(): void
    {




        \App\Support\Settings::clearCache();
    }

    private function buildModuleTables(): void
    {

        // ⚠️ THE RENAME RUNS LAST BY CONSTRUCTION, not by where it sits in the
        // array. Every migration above creates its person column as `user_id`
        // and this is what turns it into `user_id`; a new migration appended to
        // the list — which is where every previous one went — would otherwise
        // land after it and build a column the fixture never renames.
        foreach (self::MIGRATIONS as $migration) {
            if ($migration === '2026_09_01_092000_rename_task_admin_columns_to_user') {
                continue;
            }

        }

    }
}
