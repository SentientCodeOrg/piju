<?php

namespace SentientOS\Tests\Tasks;

use App\Models\User;
use App\Models\Task;
use App\Models\Comment;
use App\Models\Space;
use App\Models\SpaceMember;
use App\Services\TaskAccessService;
use App\Services\TaskCommentService;
use App\Services\TaskEventRecorder;
use App\Services\TaskNotifier;
use App\Services\TaskService;
use App\Services\TaskSpaceService;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Tests\TestCase;

/**
 * What naming somebody does — in a comment, and in a description.
 *
 * ⚠️ TWO RULES, AND THEY PULL AGAINST EACH OTHER. Naming somebody should put
 * them on the task, or the notification is a single ping about work they then
 * hear nothing more about. And a description is saved on every pause, so
 * telling everybody named on each save would notify the same three people once
 * a sentence — which is how a feature becomes a reason to mute the product.
 * Only the DIFFERENCE is news.
 *
 * ⚠️ AND THE OLD RULE HOLDS THROUGHOUT: a mention of somebody who cannot read
 * the task reaches nobody and grants nothing. Naming a person is not a way to
 * let them in.
 *
 * Run with:
 *   docker exec -e DB_CONNECTION=sqlite -e DB_DATABASE=:memory: sentient-os-app \
 *     php vendor/bin/phpunit tests/Tasks/TaskMentionReachTest.php
 */
final class TaskMentionReachTest extends TestCase
{
    private const MIGRATIONS = [
        '2026_08_17_153236_create_task_teams_and_spaces',
        '2026_08_17_155804_create_task_sections_and_tasks',
        '2026_08_23_120000_create_task_space_links',
        '2026_08_23_150000_drop_section_and_position_from_tasks',
        '2026_08_18_210000_add_project_activity_to_tasks',
        '2026_08_18_214500_create_task_time_entries',
        '2026_08_18_165746_add_type_and_approval_to_tasks',
        '2026_08_18_165747_create_task_custom_field_tables',
        '2026_08_18_203900_add_personal_admin_to_task_spaces',
        '2026_08_17_172540_create_task_collaboration_tables',
        '2026_08_31_120000_add_space_id_to_task_events',
        '2026_08_31_140000_allow_board_rows_in_task_events',
        // A file can arrive with a comment, so `task_attachments` carries the
        // comment that brought it — the drawer payload eager-loads that
        // relation on every open.
        '2026_08_24_082314_add_comment_id_to_task_attachments',
        '2026_08_18_103730_create_task_notifications_table',
        // Turns every `user_id` above into `user_id`. Its POSITION here does
        // not matter — buildSchema() runs it last whatever the order.
        '2026_09_01_092000_rename_task_admin_columns_to_user',
    ];

    private TaskAccessService $access;
    private TaskSpaceService $spaces;
    private TaskService $tasks;
    private TaskCommentService $comments;

    private User $owner;
    private User $mate;
    private User $outsider;
    private int $spaceId = 0;
    private int $taskId = 0;

    protected function setUp(): void
    {
        parent::setUp();


        $this->buildSchema();

        $this->access = app(TaskAccessService::class);
        $this->access->flush();
        $this->spaces = new TaskSpaceService($this->access, new TaskNotifier($this->access));
        $this->tasks = new TaskService($this->access, new TaskEventRecorder(), new TaskNotifier($this->access));
        $this->comments = app(TaskCommentService::class);

        $this->owner = $this->admin('owner');
        $this->mate = $this->admin('mate');
        $this->outsider = $this->admin('outsider');
        $this->access->flush();

        $this->spaceId = (int) $this->spaces->create(['name' => 'Ops'], (int) $this->owner->id)->id;
        $this->spaces->addMember(
            Space::find($this->spaceId),
            (int) $this->mate->id,
            SpaceMember::ROLE_EDITOR,
            (int) $this->owner->id
        );
        $this->access->flush();

        $this->taskId = (int) $this->tasks->create($this->spaceId, ['title' => 'Books'], (int) $this->owner->id)->id;
    }

    // ------------------------------------------------------------- comments

    public function test_naming_somebody_in_a_comment_puts_them_on_the_task(): void
    {
        $this->comments->create($this->task(), "Can you look, {$this->tag($this->mate)}?", (int) $this->owner->id);

        $this->assertTrue($this->follows($this->mate));
        $this->assertSame(1, $this->mentions($this->mate));
    }

    /**
     * ⚠️ Naming a person is not a way to let them in. An outsider resolves to
     * nobody, so there is nothing to follow and nothing to tell.
     */
    public function test_naming_somebody_who_cannot_read_it_does_nothing_at_all(): void
    {
        $this->comments->create($this->task(), "Hello {$this->tag($this->outsider)}", (int) $this->owner->id);

        $this->assertFalse($this->follows($this->outsider));
        $this->assertSame(0, $this->mentions($this->outsider));
    }

    /**
     * ⚠️ THE COMMONEST WAY TO PULL SOMEBODY IN — remembering them one line
     * later — reached nobody at all before this: the notify was on create only.
     */
    public function test_a_mention_added_while_editing_reaches_them(): void
    {
        $comment = $this->comments->create($this->task(), 'Looking at this', (int) $this->owner->id);

        $this->assertSame(0, $this->mentions($this->mate));

        $this->comments->edit(
            Comment::find($comment->id),
            "Looking at this — {$this->tag($this->mate)} can you check?",
            (int) $this->owner->id
        );

        $this->assertTrue($this->follows($this->mate));
        $this->assertSame(1, $this->mentions($this->mate));
    }

    /**
     * ⚠️ AND A TYPO FIX IS NOT A SECOND MENTION. Re-notifying a name that has
     * been in the sentence since it was posted is how a mention comes to mean
     * nothing.
     */
    public function test_editing_around_a_mention_does_not_repeat_it(): void
    {
        $comment = $this->comments->create($this->task(), "Hey {$this->tag($this->mate)}", (int) $this->owner->id);

        $this->assertSame(1, $this->mentions($this->mate));

        $this->comments->edit(Comment::find($comment->id), "Hi {$this->tag($this->mate)}", (int) $this->owner->id);

        $this->assertSame(1, $this->mentions($this->mate), 'told twice about one mention');
    }

    /**
     * ⚠️ THE PRODUCT IS IN BETA: `@mate` TYPED BY HAND IS NOW JUST PROSE. There
     * is no `@handle` layer left to fall back to — a mention is `<@id>` or it
     * is not a mention at all, and the picker is the only thing that still
     * writes one.
     */
    public function test_a_plain_at_word_is_not_a_mention(): void
    {
        $this->comments->create($this->task(), 'Can you look, @mate?', (int) $this->owner->id);

        $this->assertFalse($this->follows($this->mate));
        $this->assertSame(0, $this->mentions($this->mate));
    }

    /**
     * ⚠️ AN ID IS TYPED, SO NOTHING GUARANTEES IT NAMES AN ACCOUNT AT ALL.
     * The handle version got that for free — `idsForUsernames()` could only
     * ever answer with ids it had found in `users` — but `<@999999>` reaches
     * the access predicate with nothing having checked that any such account
     * exists. It is refused today only because the role lookup finds no
     * membership row; `allowed()` now narrows to `appViewerIds()` first, the
     * same base set the renderer draws from, so a predicate that ever answered
     * true without a membership row could not write a notification row
     * pointing at nobody.
     */
    public function test_an_id_that_names_no_account_reaches_nobody(): void
    {
        $this->comments->create($this->task(), 'Ping <@999999> please.', (int) $this->owner->id);

        $this->assertSame(
            0,
            DB::table('alerts')->where('task_id', $this->taskId)->where('event', 'mentioned')->count()
        );
    }

    /**
     * And the same rule where the id IS an account, but one this workspace
     * cannot see — the outsider case, asserted through the id path rather than
     * through a handle nobody types any more.
     */
    public function test_an_id_in_a_code_span_reaches_nobody(): void
    {
        $this->comments->create(
            $this->task(),
            'the syntax is `<@' . (int) $this->mate->id . '>` if you need it',
            (int) $this->owner->id
        );

        $this->assertSame(0, $this->mentions($this->mate));
        $this->assertFalse($this->follows($this->mate));
    }

    // ---------------------------------------------------------- descriptions

    /**
     * ⚠️ AN ID IN A DESCRIPTION USED TO NOTIFY NOBODY, which is why the @
     * picker was switched off in that box.
     */
    public function test_naming_somebody_in_a_description_reaches_them(): void
    {
        $this->tasks->update(
            $this->task(),
            ['description' => "Ask {$this->tag($this->mate)} for the receipts."],
            (int) $this->owner->id
        );

        $this->assertTrue($this->follows($this->mate));
        $this->assertSame(1, $this->mentions($this->mate));
    }

    /**
     * ⚠️ THE ONE THAT MAKES IT BEARABLE. The drawer saves prose on every pause.
     */
    public function test_saving_the_same_description_again_tells_nobody_twice(): void
    {
        $body = "Ask {$this->tag($this->mate)} for the receipts.";

        $this->tasks->update($this->task(), ['description' => $body], (int) $this->owner->id);
        $this->tasks->update($this->task(), ['description' => $body . ' Thanks.'], (int) $this->owner->id);
        $this->tasks->update($this->task(), ['description' => $body . ' Thanks!'], (int) $this->owner->id);

        $this->assertSame(1, $this->mentions($this->mate));
    }

    public function test_taking_a_mention_out_tells_nobody(): void
    {
        $this->tasks->update($this->task(), ['description' => "Ask {$this->tag($this->mate)}"], (int) $this->owner->id);
        $this->tasks->update($this->task(), ['description' => 'Ask somebody'], (int) $this->owner->id);

        $this->assertSame(1, $this->mentions($this->mate), 'the removal was announced');
    }

    /**
     * A payload with no `description` key must not be read as an empty one —
     * the drawer posts one field at a time, and every other save would
     * otherwise look like the description losing all its mentions.
     */
    public function test_a_save_that_does_not_touch_the_prose_is_not_a_mention_change(): void
    {
        $tag = $this->tag($this->mate);

        $this->tasks->update($this->task(), ['description' => "Ask {$tag}"], (int) $this->owner->id);
        $this->tasks->update($this->task(), ['priority' => 'high'], (int) $this->owner->id);

        $this->assertSame("Ask {$tag}", (string) $this->task()->description);
        $this->assertSame(1, $this->mentions($this->mate));
    }

    public function test_a_description_naming_an_outsider_does_nothing(): void
    {
        $this->tasks->update($this->task(), ['description' => "Ask {$this->tag($this->outsider)}"], (int) $this->owner->id);

        $this->assertFalse($this->follows($this->outsider));
        $this->assertSame(0, $this->mentions($this->outsider));
    }

    // ------------------------------------------------------------- the parser

    /**
     * ⚠️ ONE PARSER, THREE CALLERS. The regex and the access rule were written
     * twice before a description needed them; this pins that the comment
     * service still answers through the shared one.
     */
    public function test_the_comment_service_answers_through_the_shared_parser(): void
    {
        $named = $this->comments->mentionedAdminIds(
            "{$this->tag($this->mate)} and {$this->tag($this->outsider)}",
            $this->task()
        );

        $this->assertSame([(int) $this->mate->id], $named);
    }

    /**
     * A run of digits with no closing bracket, however it got there, is not
     * somebody being called.
     */
    public function test_an_id_with_no_closing_bracket_is_not_a_mention(): void
    {
        $this->assertSame(
            [],
            $this->comments->mentionedAdminIds("write to mate@example.test, ref <@{$this->mate->id}", $this->task())
        );
    }

    /**
     * ⚠️ A LONGER ID IS NOT A MENTION OF A SHORTER ONE. Unlike a handle,
     * `<@18>` has no ambiguous prefix to guard against — the closing `>`
     * pins the boundary — but this pins that a run of digits which merely
     * CONTAINS this admin's id, without the brackets around exactly it, does
     * not resolve to them.
     */
    public function test_a_longer_id_is_not_a_mention_of_a_shorter_one(): void
    {
        $longer = (int) ($this->mate->id . '9');

        $named = $this->comments->mentionedAdminIds("ref <@{$longer}>", $this->task());

        $this->assertSame([], $named);
    }

    /**
     * @return Task
     */
    private function task(): Task
    {
        return Task::findOrFail($this->taskId);
    }

    /**
     * The token that names this admin in stored prose.
     *
     * @param User $admin
     * @return string
     */
    private function tag(User $admin): string
    {
        return '<@' . (int) $admin->id . '>';
    }

    /**
     * How many times this admin has been told they were named.
     *
     * @param User $admin
     * @return int
     */
    private function mentions(User $admin): int
    {
        return DB::table('alerts')
            ->where('task_id', $this->taskId)
            ->where('user_id', (int) $admin->id)
            ->where('event', 'mentioned')
            ->count();
    }

    /**
     * @param User $admin
     * @return bool
     */
    private function follows(User $admin): bool
    {
        return DB::table('followers')
            ->where('task_id', $this->taskId)
            ->where('user_id', (int) $admin->id)
            ->exists();
    }

    private function buildSchema(): void
    {
        // Nothing to build: the baseline migration owns the schema, and
        // Tests\TestCase runs it once per suite. This method used to
        // assemble the tables by requiring migration files by name.
        \App\Support\Settings::clearCache();
    }

    /**
     * @param string $name
     * @return User
     */
    private function admin(string $name): User
    {
        $id = (int) DB::table('users')->insertGetId([
            'username' => $name,
            'email' => $name . '@example.test',
            'full_name' => ucfirst($name),
        ]);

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
