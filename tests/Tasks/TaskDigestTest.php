<?php

namespace SentientOS\Tests\Tasks;

use App\Services\TaskAccessService;
use App\Contracts\HostMailer;
use App\Services\TaskDigestService;
use App\Support\Tenancy\TenantContext;
use Illuminate\Support\Facades\Artisan;
use App\Services\TaskEventRecorder;
use App\Services\TaskNotifier;
use App\Services\TaskService;
use App\Services\TaskSpaceService;
use DateTimeImmutable;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Tests\TestCase;

/**
 * Who gets the daily task digest, containing what.
 *
 * ⚠️ THE DIGEST IS PERSONAL, AND THAT IS THE SECURITY PROPERTY. The Projects
 * digest mails one org-wide list to everybody entitled; a task digest must
 * carry only the recipient's own tasks, in spaces only they can see. One shared
 * collection would mail every admin somebody else's private work, so the tests
 * below check per-admin scoping first and the delivery bookkeeping second.
 *
 * Run with:
 *   docker exec -e DB_CONNECTION=sqlite -e DB_DATABASE=:memory: sentient-os-app \
 *     php vendor/bin/phpunit tests/Tasks
 */
final class TaskDigestTest extends TestCase
{
    private const MIGRATIONS = [
        '2026_08_17_153236_create_task_teams_and_spaces',
        '2026_08_17_155804_create_task_sections_and_tasks',
        // ⚠️ A TASK'S BOARD MEMBERSHIP, written by TaskService::insert() on
        // every create — a task with no row here is invisible to every board
        // query in the product, so this is needed wherever `tasks` is.
        '2026_08_23_120000_create_task_space_links',
        // Where a card sits on a board is the membership's fact and no longer a
        // column on `tasks` — this drops the mirror, so a fixture without it
        // tests a schema that no instance has.
        '2026_08_23_150000_drop_section_and_position_from_tasks',
        // Every task carries the activity it is work on, and TaskService::insert()
        // writes the column on every create — so it is needed wherever `tasks` is.
        '2026_08_18_210000_add_project_activity_to_tasks',
        // The drawer payload reads the time logged on every open, so this is
        // needed wherever a task is read.
        '2026_08_18_214500_create_task_time_entries',
        // Every create goes through TaskService::insert(), which writes the
        // task's kind — so this is needed wherever `tasks` is.
        '2026_08_18_165746_add_type_and_approval_to_tasks',
        // The drawer payload asks a board for its own fields on every open,
        // so the tables have to exist wherever a task is read.
        '2026_08_18_165747_create_task_custom_field_tables',
        '2026_08_17_172540_create_task_collaboration_tables',
        '2026_08_31_120000_add_space_id_to_task_events',
        '2026_08_31_140000_allow_board_rows_in_task_events',
        // A file can arrive with a comment, so `task_attachments` carries the
        // comment that brought it — the drawer payload eager-loads that
        // relation on every open.
        '2026_08_24_082314_add_comment_id_to_task_attachments',
        '2026_08_18_103730_create_task_notifications_table',
        '2026_08_18_104618_create_task_digest_log_table',
        // Turns every `user_id` above into `user_id`. Its POSITION here does
        // not matter — buildSchema() runs it last whatever the order.
        '2026_09_01_092000_rename_task_admin_columns_to_user',
    ];

    private TaskAccessService $access;
    private TaskService $tasks;
    private TaskSpaceService $spaces;

    private int $mine = 0;
    private int $theirs = 0;
    private int $outsider = 0;
    private int $spaceId = 0;

    protected function setUp(): void
    {
        parent::setUp();


        $this->buildSchema();

        $this->access = app(TaskAccessService::class);
        $this->access->flush();
        $notifier = new TaskNotifier($this->access);
        $this->tasks = new TaskService($this->access, new TaskEventRecorder(), $notifier);
        $this->spaces = new TaskSpaceService($this->access, $notifier);

        $this->mine = $this->admin('mine');
        $this->theirs = $this->admin('theirs');
        $this->outsider = $this->admin('outsider');
        $this->access->flush();

        $space = $this->spaces->create(['name' => 'Ops'], $this->mine);
        $this->spaceId = (int) $space->id;
        $this->spaces->addMember($space, $this->theirs, 'editor', $this->mine);
        $this->access->flush();
    }

    // ------------------------------------------------------------- scoping

    public function test_each_admin_is_counted_only_for_their_own_tasks(): void
    {
        $this->dueTask('Mine', $this->mine);
        $this->dueTask('Theirs', $this->theirs);

        $result = $this->digest()->send(true);

        // Two admins, one task each. A shared collection would have reported
        // two items per admin.
        $this->assertSame(2, $result['sent']);
        $this->assertSame(2, $result['items']);
    }

    public function test_an_admin_with_nothing_due_is_not_mailed(): void
    {
        $this->dueTask('Mine', $this->mine);

        $result = $this->digest()->send(true);

        $this->assertSame(1, $result['sent']);
        $this->assertSame(1, $result['items']);
    }

    public function test_somebody_outside_the_space_gets_nothing(): void
    {
        // Assigned to an outsider by direct write: the service would refuse to
        // assign them, so this is the state that only a later revocation
        // produces — and the digest must not be what leaks it.
        $task = $this->dueTask('Secret', $this->mine);
        DB::table('tasks')->where('id', $task)->update(['assigned_to' => $this->outsider]);
        $this->access->flush();

        $result = $this->digest()->send(true);

        $this->assertSame(0, $result['sent']);
        $this->assertSame(0, $result['items']);
    }

    public function test_losing_the_space_empties_the_digest(): void
    {
        $this->dueTask('Theirs', $this->theirs);
        $this->assertSame(1, $this->digest()->send(true)['sent']);

        $this->spaces->removeMember(\App\Models\Space::find($this->spaceId), $this->theirs, $this->mine);
        $this->access->flush();

        $this->assertSame(0, $this->digest()->send(true)['sent']);
    }

    public function test_a_completed_task_is_not_worth_mailing_about(): void
    {
        $taskId = $this->dueTask('Done', $this->mine);
        $this->tasks->complete(\App\Models\Task::find($taskId), $this->mine);

        $this->assertSame(0, $this->digest()->send(true)['sent']);
    }

    // -------------------------------------------------------- bookkeeping

    public function test_todays_digest_is_not_sent_twice(): void
    {
        $this->dueTask('Mine', $this->mine);

        DB::table('digest_log')->insert([
            'user_id' => $this->mine,
            'digest_date' => '2026-08-18',
            'item_count' => 1,
        ]);

        $result = $this->digest()->send(true);

        $this->assertSame(0, $result['sent']);
        // Suppressed, not merely idle: the other two admins had nothing due and
        // are counted separately.
        $this->assertSame(1, $result['skipped']);
        $this->assertSame(2, $result['nothing_due']);
    }

    public function test_force_sends_again_despite_the_log(): void
    {
        $this->dueTask('Mine', $this->mine);

        DB::table('digest_log')->insert([
            'user_id' => $this->mine,
            'digest_date' => '2026-08-18',
            'item_count' => 1,
        ]);

        $this->assertSame(1, $this->digest()->send(true, true)['sent']);
    }

    public function test_the_log_is_keyed_on_the_day_not_just_the_admin(): void
    {
        $this->dueTask('Mine', $this->mine);

        // Yesterday's send must not suppress today's.
        DB::table('digest_log')->insert([
            'user_id' => $this->mine,
            'digest_date' => '2026-08-17',
            'item_count' => 1,
        ]);

        $this->assertSame(1, $this->digest()->send(true)['sent']);
    }

    public function test_opting_out_stops_the_mail(): void
    {
        $this->dueTask('Mine', $this->mine);

        // ⚠️ THE VALUE IS JSON NOW. `task_preferences.value` is a json column
        // and the store encodes on the way in, so a bare `off` written past it
        // would never match what TaskPreferences::usersWith() looks for.
        DB::table('preferences')->insert([
            'user_id' => $this->mine,
            'key' => TaskDigestService::OPT_OUT_SETTING,
            'value' => json_encode('off'),
        ]);

        $this->assertSame(0, $this->digest()->send(true)['sent']);
    }

    public function test_test_mode_records_nothing(): void
    {
        $this->dueTask('Mine', $this->mine);
        $this->digest()->send(true);

        // Otherwise a --test run would suppress the real one an hour later.
        $this->assertSame(0, DB::table('digest_log')->count());
    }

    /**
     * ⚠️ MEMBERSHIP, WHERE THIS USED TO DELETE A MODULE PERMISSION. Sentient OS
     * answered "may this person be mailed" by reading `admin_permissions`,
     * because Tasks was one module of twenty and an instance might not have
     * bought it. There is no such table here and there is no such question: the
     * whole application is the module, so leaving the WORKSPACE is what stops
     * the mail.
     *
     * The assertion is unchanged, and that is the point — it was always about
     * the consequence (no mail) rather than the mechanism (a missing permission
     * row), so the mechanism could be replaced under it.
     */
    public function test_leaving_the_workspace_stops_the_mail(): void
    {
        $this->dueTask('Mine', $this->mine);

        $this->assertSame(1, $this->digest()->send(true)['sent'], 'the premise: they were being mailed');

        DB::table('tenant_users')->where('user_id', $this->mine)->delete();
        $this->access->flush();

        $this->assertSame(0, $this->digest()->send(true)['sent']);
    }

    public function test_a_snoozed_or_parked_task_is_left_out_of_the_digest(): void
    {
        $snoozed = $this->dueTask('Snoozed', $this->mine);
        $parked = $this->dueTask('Parked', $this->mine);
        $this->dueTask('Plain', $this->mine);

        foreach ([
            ['user_id' => $this->mine, 'task_id' => $snoozed, 'snoozed_until' => '2099-01-01', 'created_at' => now(), 'updated_at' => now()],
            ['user_id' => $this->mine, 'task_id' => $parked, 'parked_at' => now(), 'created_at' => now(), 'updated_at' => now()],
            // Somebody else's flag holds nothing for me.
            ['user_id' => $this->theirs, 'task_id' => $this->dueTask('Other', $this->mine), 'parked_at' => now(), 'created_at' => now(), 'updated_at' => now()],
        ] as $flag) {
            DB::table('mine_flags')->insert($flag);
        }

        $this->assertSame(2, $this->digest()->send(true)['items']);
    }

    /** One mail a day is the promise, so it has to carry every workspace: it used to stop at the first. */
    public function test_two_workspaces_make_one_mail_with_both(): void
    {
        $this->dueTask('From the first', $this->mine);

        $second = (int) DB::connection('pgsql_provisioning')->table('tenants')->insertGetId([
            'name' => 'Second Org', 'plan' => 'max', 'max_teams' => 5, 'max_admins' => 5, 'created_at' => now(), 'updated_at' => now(),
        ]);
        TenantContext::apply([$second], $second);
        DB::table('tenant_users')->insert([
            'tenant_id' => $second, 'user_id' => $this->mine, 'role' => 'admin', 'created_at' => now(), 'updated_at' => now(),
        ]);
        $this->access->flush();
        $this->spaceId = (int) $this->spaces->create(['name' => 'Elsewhere'], $this->mine)->id;
        $this->dueTask('From the second', $this->mine);
        TenantContext::apply([self::TENANT], self::TENANT);

        $mailer = new class implements HostMailer {
            /** @var string[] */
            public array $bodies = [];

            public function send(string $to, string $subject, string $htmlBody, ?string $toName = null, ?string $altBody = null, ?string $fromName = null): bool
            {
                $this->bodies[] = $htmlBody;

                return true;
            }
        };
        $this->app->instance(HostMailer::class, $mailer);

        $this->assertSame(0, Artisan::call('tasks:send-digest'));
        $this->assertCount(1, $mailer->bodies);
        $this->assertStringContainsString('From the first', $mailer->bodies[0]);
        $this->assertStringContainsString('From the second', $mailer->bodies[0]);

        Artisan::call('tasks:send-digest');
        $this->assertCount(1, $mailer->bodies, 'and still once a day');
    }

    // ---------------------------------------------------------- arrangement

    private function digest(): TaskDigestService
    {
        return new TaskDigestService(new DateTimeImmutable('2026-08-18'), $this->access);
    }

    /**
     * @param string $title
     * @param int $assignee
     * @return int
     */
    private function dueTask(string $title, int $assignee): int
    {
        return (int) $this->tasks->create(
            $this->spaceId,
            ['title' => $title, 'assigned_to' => $assignee, 'due_date' => '2026-08-19'],
            $this->mine
        )->id;
    }

    /**
     * @param string $name
     * @return int
     */
    private function admin(string $name): int
    {
        $id = (int) DB::table('users')->insertGetId([
            'username' => $name,
            'email' => $name . '@example.test',
            'full_name' => ucfirst($name),
            'language_preference' => 'en',
        ]);

        DB::table('tenant_users')->insertOrIgnore([
            'tenant_id' => self::TENANT,
            'user_id' => $id,
            'role' => 'member',
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        return $id;
    }

    private function buildSchema(): void
    {
        // Nothing to build: the baseline migration owns the schema, and
        // Tests\TestCase runs it once per suite. This method used to
        // assemble the tables by requiring migration files by name.
        \App\Support\Settings::clearCache();
    }
}
