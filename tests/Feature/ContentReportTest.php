<?php

namespace Tests\Feature;

use App\Models\Comment;
use App\Models\Note;
use App\Models\Space;
use App\Models\SpaceMember;
use App\Models\User;
use App\Notifications\BugReportSubmitted;
use App\Notifications\ContentReported;
use App\Services\TaskAccessService;
use App\Services\TaskCommentService;
use App\Services\TaskService;
use App\Services\TaskSpaceService;
use App\Services\TenantProvisioner;
use App\Support\Tenancy\TenantContext;
use App\Support\Tenancy\WorkspaceAdmins;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Notification;
use Tests\TestCase;

/**
 * "Report" on a comment or a note: who receives it, and who may send one.
 *
 * The rule under test is that a report never lands only with the person it is
 * about — see {@see \App\Services\ContentReports}.
 */
class ContentReportTest extends TestCase
{
    private const ROOT = 9201;
    private const ADMIN = 9202;
    private const SECOND_ADMIN = 9203;
    private const READER = 9204;
    private const WRITER = 9205;
    private const OUTSIDER = 9206;

    private int $workspace;
    private int $space;
    private int $task;

    protected function setUp(): void
    {
        parent::setUp();

        Notification::fake();

        $people = [
            self::ROOT => 'Root', self::ADMIN => 'Ada', self::SECOND_ADMIN => 'Bea',
            self::READER => 'Rita', self::WRITER => 'Walt', self::OUTSIDER => 'Otto',
        ];

        DB::connection('pgsql_provisioning')->table('users')->insert(array_map(
            static fn (int $id, string $name): array => [
                'id' => $id, 'name' => $name, 'full_name' => $name, 'email' => strtolower($name) . '@reports.test',
                'password' => 'x', 'is_superadmin' => $id === self::ROOT, 'is_active' => true,
            ],
            array_keys($people),
            $people
        ));

        $this->workspace = (new TenantProvisioner())->workspace('Reports Co', ownerId: self::ADMIN);
        (new TenantProvisioner())->workspace('Elsewhere', ownerId: self::OUTSIDER);

        $this->join(self::SECOND_ADMIN, 'admin');
        $this->join(self::READER, 'member');
        $this->join(self::WRITER, 'member');

        $this->as(self::READER, function (): void {
            $spaces = app(TaskSpaceService::class);
            $this->space = (int) $spaces->create(['name' => 'Ops', 'tenant_id' => $this->workspace], self::READER)->id;
            $spaces->addMember(Space::find($this->space), self::WRITER, SpaceMember::ROLE_EDITOR, self::READER);
            app(TaskAccessService::class)->flush();
            $this->task = (int) app(TaskService::class)->create($this->space, ['title' => 'Books'], self::READER)->id;
        });
    }

    public function test_a_comment_goes_to_the_admins_with_its_text_and_to_nobody_else(): void
    {
        $this->report('comment', $this->commentBy(self::WRITER, 'Nasty words'), 'admins')
            ->assertOk()->assertJson(['success' => true, 'to' => 'admins']);

        Notification::assertSentTo(
            [User::find(self::ADMIN), User::find(self::SECOND_ADMIN)],
            ContentReported::class,
            function (ContentReported $letter, array $channels, User $admin): bool {
                $mail = $letter->toMail($admin);
                $said = implode("\n", $mail->introLines);

                $this->assertStringContainsString('Nasty words', $said);
                $this->assertStringContainsString('Rita (rita@reports.test)', $said);
                $this->assertStringContainsString('Walt', $said);
                // Neither admin is in the space, so the button does not lead to a 404.
                $this->assertStringEndsWith('/workspace/people?workspace=' . $this->workspace, $mail->actionUrl);
                // No placeholder reaches the reader.
                $this->assertDoesNotMatchRegularExpression('/:[a-z]/', $mail->subject . $mail->actionText . $said);

                return true;
            }
        );
        Notification::assertNotSentTo([User::find(self::WRITER), User::find(self::READER)], ContentReported::class);
        Notification::assertNotSentTo(User::find(self::ROOT), BugReportSubmitted::class);
    }

    public function test_the_reporter_may_choose_the_products_team(): void
    {
        $this->report('comment', $this->commentBy(self::WRITER, 'Nasty words'), 'team')->assertOk()->assertJson(['to' => 'team']);

        $this->assertTeamOnly('Nasty words');
    }

    public function test_what_an_admin_wrote_never_goes_to_the_admins(): void
    {
        $this->as(self::READER, fn () => app(TaskSpaceService::class)
            ->addMember(Space::find($this->space), self::ADMIN, SpaceMember::ROLE_EDITOR, self::READER));

        $this->report('comment', $this->commentBy(self::ADMIN, 'From the top'), 'admins')->assertOk()->assertJson(['to' => 'team']);

        $this->assertTeamOnly('From the top');
    }

    public function test_with_no_reachable_admin_it_goes_to_the_team(): void
    {
        $comment = $this->commentBy(self::WRITER, 'Nasty words');
        DB::connection('pgsql_provisioning')->table('users')->whereIn('id', [self::ADMIN, self::SECOND_ADMIN])->update(['is_active' => false]);

        $this->report('comment', $comment, 'admins')->assertOk()->assertJson(['to' => 'team']);

        $this->assertTeamOnly('Nasty words');
    }

    public function test_a_note_carries_its_title_and_text(): void
    {
        $note = $this->as(self::WRITER, fn (): int => (int) Note::create([
            'tenant_id' => $this->workspace, 'space_id' => $this->space, 'title' => 'Plans', 'body' => 'Bad plans',
            'created_by' => self::WRITER, 'updated_by' => self::WRITER,
        ])->id);

        $this->report('note', $note, 'admins')->assertOk()->assertJson(['to' => 'admins']);

        Notification::assertSentTo(User::find(self::ADMIN), ContentReported::class, static function (ContentReported $letter, array $channels, User $admin): bool {
            $said = $letter->toMail($admin)->introLines;

            return in_array('Plans', $said, true) && in_array('Bad plans', $said, true);
        });
    }

    public function test_a_note_an_admin_had_a_hand_in_never_goes_to_the_admins(): void
    {
        // The reporter's own note, last saved by the reporter: only a kept version says the admin wrote in it.
        $note = $this->as(self::READER, function (): int {
            $id = (int) Note::create([
                'tenant_id' => $this->workspace, 'space_id' => $this->space, 'title' => 'Plans', 'body' => 'Insult',
                'created_by' => self::READER, 'updated_by' => self::READER,
            ])->id;
            DB::table('note_versions')->insert([
                'tenant_id' => $this->workspace, 'note_id' => $id, 'title' => 'Plans', 'body' => 'Insult',
                'written_by' => self::ADMIN, 'written_at' => now(), 'created_at' => now(),
            ]);

            return $id;
        });

        $this->report('note', $note, 'admins')->assertOk()->assertJson(['to' => 'team']);

        $this->assertTeamOnly('Author: Ada');
    }

    public function test_the_letter_keeps_every_character_whole(): void
    {
        $said = (new ContentReported('note', 'W', 'R', 'A', "全部 Ålesund\n\nTwo", 'https://x.test'))->toMail(new User())->introLines;

        $this->assertSame(['全部 Ålesund', 'Two'], array_slice($said, -2));
    }

    public function test_one_letter_that_fails_does_not_stop_the_others(): void
    {
        $sent = [];
        $people = User::query()->whereIn('id', [self::ADMIN, self::SECOND_ADMIN])->orderBy('id')->get()->toBase();
        $letter = static function (User $admin) use (&$sent): ContentReported {
            if ((int) $admin->getKey() === self::ADMIN) {
                throw new \RuntimeException('refused');
            }
            $sent[] = (int) $admin->getKey();

            return new ContentReported('note', 'W', 'R', 'A', 'x', 'https://x.test');
        };

        WorkspaceAdmins::write($this->workspace, $people, $letter);
        $this->assertSame([self::SECOND_ADMIN], $sent);

        $this->expectExceptionMessage('refused');
        WorkspaceAdmins::write($this->workspace, $people->take(1), $letter);
    }

    public function test_somebody_who_cannot_read_it_cannot_report_it(): void
    {
        $comment = $this->commentBy(self::WRITER, 'Nasty words');

        $this->report('comment', $comment, 'admins', self::OUTSIDER)->assertNotFound();
        // In the workspace, not in the space.
        $this->report('comment', $comment, 'team', self::SECOND_ADMIN)->assertNotFound();

        Notification::assertNothingSent();
    }

    public function test_the_phones_token_sends_one_too(): void
    {
        $comment = $this->commentBy(self::WRITER, 'Nasty words');
        $token = User::find(self::READER)->createToken('phone', ['tasks:write'])->plainTextToken;

        $this->postJson('/api/v1/content-reports', ['kind' => 'comment', 'id' => $comment, 'to' => 'admins'], [
            'Authorization' => 'Bearer ' . $token, 'Idempotency-Key' => 'phone-content-report-test',
        ])->assertOk()->assertJson(['to' => 'admins']);

        Notification::assertSentTo(User::find(self::ADMIN), ContentReported::class);
    }

    public function test_it_refuses_a_kind_it_does_not_know(): void
    {
        $this->report('user', 1, 'admins')->assertStatus(422);
    }

    private function assertTeamOnly(string $text): void
    {
        Notification::assertSentTo(User::find(self::ROOT), BugReportSubmitted::class);
        Notification::assertNotSentTo([User::find(self::ADMIN), User::find(self::SECOND_ADMIN)], ContentReported::class);
        $this->assertStringContainsString($text, (string) DB::table('bug_reports')->value('description'));
    }

    private function report(string $kind, int $id, string $to, int $as = self::READER): \Illuminate\Testing\TestResponse
    {
        return $this->actingAs(User::find($as))->postJson('/content-reports', ['kind' => $kind, 'id' => $id, 'to' => $to]);
    }

    private function commentBy(int $userId, string $body): int
    {
        return $this->as($userId, fn (): int => (int) app(TaskCommentService::class)
            ->create(\App\Models\Task::find($this->task), $body, $userId)->id);
    }

    private function join(int $userId, string $role): void
    {
        DB::connection('pgsql_provisioning')->table('tenant_users')->insert([
            'tenant_id' => $this->workspace, 'user_id' => $userId, 'role' => $role,
        ]);
    }

    /** The services, with the workspace a request by this person would have. */
    private function as(int $userId, callable $work): mixed
    {
        TenantContext::apply(TenantContext::membershipsFor($userId), $this->workspace, $userId);
        app(TaskAccessService::class)->flush();

        return $work();
    }
}
