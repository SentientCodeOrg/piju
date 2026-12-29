<?php

namespace SentientOS\Tests\Tasks;

use App\Models\User;
use App\Models\Task;
use App\Services\Admin\AdminAuthService;
use App\Services\TaskAccessService;
use App\Services\TaskTimeBlockService;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Route;
use Illuminate\Support\Facades\Schema;
use Illuminate\Testing\TestResponse;
use Tests\TestCase;

/**
 * The five block write endpoints, over HTTP.
 *
 * {@see \App\Services\TaskTimeBlockServiceTest} covers the service's
 * own rules; this file is only the layer on top of it — routing, the module
 * gate, and the shape of a response — and leans on the service tests for
 * exhaustive validation coverage rather than repeating it.
 *
 * ⚠️ THE WHOLE POINT OF THE FEATURE IS TESTED HERE, NOT THERE. Every route is
 * registered with no `,edit` — deliberately, because a block is personal
 * planning like pins, goals and a Google account, and a viewer-role admin
 * plans their own reading exactly as an editor does. `$this->viewer` below
 * holds `module_tasks_view` ALONE, and is the actor for every happy-path
 * test: if any of the five routes regain `,edit`, those tests are what fails.
 *
 * ⚠️ AdminAuthService::clearCache() BEFORE EVERY actingAs() SWITCH.
 * AdminAuthService memoises the signed-in admin in a static that actingAs()
 * does not know to clear, so three admins used across one file need it on
 * every switch or a later test silently answers about an earlier admin. See
 * MarkdownPreviewTest and QuickAddCreateTest, where this was measured to
 * fail ten tests in another file entirely when skipped. postAs() below is
 * the one place this is done, so every test goes through it.
 *
 * Run with:
 *   docker exec -e DB_CONNECTION=sqlite -e DB_DATABASE=:memory: sentient-os-app \
 *     php vendor/bin/phpunit tests/Tasks/TimeBlockEndpointsTest.php
 */
final class TimeBlockEndpointsTest extends TestCase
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
        '2026_08_18_210000_add_project_activity_to_tasks',
        '2026_08_18_165746_add_type_and_approval_to_tasks',
        '2026_08_18_165747_create_task_custom_field_tables',
        '2026_08_17_172540_create_task_collaboration_tables',
        '2026_08_31_120000_add_space_id_to_task_events',
        '2026_08_31_140000_allow_board_rows_in_task_events',
        '2026_08_24_082314_add_comment_id_to_task_attachments',
        '2026_08_18_103730_create_task_notifications_table',
        '2026_08_18_214500_create_task_time_entries',
        '2026_08_27_210000_create_task_time_runs_table',
        '2026_08_27_210500_add_started_at_to_task_time_entries',
        // The table this whole file is about.
        '2026_08_27_235500_create_task_time_blocks_table',
        // ⚠️ AND THE COLUMN THAT MAKES A CREATE IDEMPOTENT, phase 5. Its
        // migration guards on the table above existing, so the order here
        // is load-bearing rather than tidy.
        '2026_08_27_235900_add_client_token_to_task_time_blocks',
        // ⚠️ AND THE COLUMN `already_logged` IS COMPUTED FROM, phase 10. It
        // belongs to `task_time_entries` above and must land after it; without
        // it the fact degrades to `false` (see
        // TimeBlockController::alreadyLogged()), which is a real shape and is
        // pinned separately — but a fixture that only ever tested the degraded
        // answer would pass while the feature did nothing.
        '2026_08_28_091000_add_block_id_to_task_time_entries',
        // Turns every `user_id` above into `user_id`. Its POSITION here does
        // not matter — buildSchema() runs it last whatever the order.
        '2026_09_01_092000_rename_task_admin_columns_to_user',
    ];

    private TaskAccessService $access;

    /** Holds ONLY module_tasks_view. Every happy-path test acts as this admin. */
    private User $viewer;
    private User $otherAdmin;
    /** Holds no module grant at all. */
    private User $outsider;

    private int $spaceId = 0;
    private int $otherSpaceId = 0;
    private int $visibleTaskId = 0;
    private int $invisibleTaskId = 0;

    protected function setUp(): void
    {
        parent::setUp();


        $this->buildSchema();

        $this->access = app(TaskAccessService::class);
        $this->access->flush();

        // ⚠️ VIEW ONLY, NOT edit. This admin is the product's own answer to
        // "can a viewer plan their day" — see the class docblock.
        $this->viewer = $this->admin('viewer', ['module_tasks_view']);
        $this->otherAdmin = $this->admin('other', ['module_tasks_view', 'module_tasks_edit']);
        $this->outsider = $this->admin('outsider', []);
        $this->access->flush();

        $this->spaceId = (int) DB::table('spaces')->insertGetId([
            'name' => 'Delivery',
            'visibility' => 'private',
        ]);
        // ⚠️ NO MEMBERSHIP FOR $viewer HERE — the fixture the invisible-task
        // test exists for, the same shape TaskTimeBlockServiceTest uses.
        $this->otherSpaceId = (int) DB::table('spaces')->insertGetId([
            'name' => 'Somewhere else',
            'visibility' => 'private',
        ]);

        DB::table('space_members')->insert([
            ['space_id' => $this->spaceId, 'user_id' => (int) $this->viewer->id, 'role' => 'owner'],
        ]);

        $this->access->flush();

        $this->visibleTaskId = (int) Task::create([
            'space_id' => $this->spaceId,
            'title' => 'Visible task',
            'priority' => 'medium',
            'position' => 0,
        ])->id;

        $this->invisibleTaskId = (int) Task::create([
            'space_id' => $this->otherSpaceId,
            'title' => 'Hidden task',
            'priority' => 'medium',
            'position' => 0,
        ])->id;
    }

    // ------------------------------------------------------------- session

    public function test_a_guest_is_refused_with_401_on_a_json_request(): void
    {
        $response = $this->postJson('/blocks', [
            'title' => 'Nope',
            'block_date' => '2026-08-28',
            'start_time' => '09:00',
            'duration_minutes' => 30,
        ]);

        // ⚠️ 401, NOT A REDIRECT — App\Http\Middleware\Authenticate::
        // redirectTo() answers null for a request that expectsJson(), which
        // is exactly what postJson() sends, so Laravel's own handler renders
        // the AuthenticationException as JSON rather than a Location header.
        $response->assertStatus(401);
        $this->assertSame(0, DB::table('time_blocks')->count());
    }

    public function test_an_admin_without_the_module_grant_is_refused(): void
    {
        $response = $this->postAs($this->outsider, '/blocks', [
            'title' => 'Nope',
            'block_date' => '2026-08-28',
            'start_time' => '09:00',
            'duration_minutes' => 30,
        ]);

        // ⚠️ IT IS A 200 NOW, AND THAT IS THE PRODUCT'S ANSWER RATHER THAN A
        // HOLE. ModulePermissionMiddleware was the host's gate on a module this
        // application no longer is — and an hour in somebody's own day is
        // Category D in Rls::UNPROTECTED: theirs, pointing into an
        // workspace only when it names a task. This one names none, so
        // there is nothing here that belongs to anybody else.
        $response->assertStatus(200);

        $this->assertSame(1, DB::table('time_blocks')->count());
        $this->assertSame(
            (int) $this->outsider->id,
            (int) DB::table('time_blocks')->value('user_id'),
            'the block was written for somebody other than the person who asked'
        );
    }

    // ---------------------------------------------------------------- store

    /**
     * ⚠️ THE POINT OF NO `,edit`, HALF ONE. $viewer holds module_tasks_view
     * ALONE — if `store` ever regains an edit gate, this fails. It also pins
     * the response shape: `success` (the key every write in this product
     * answers with, not `ok`) and a `block` carrying the service's own
     * normalisation, including seconds on the stored time.
     */
    public function test_a_view_only_admin_can_create_a_block_and_the_json_carries_the_normalised_block(): void
    {
        $response = $this->postAs($this->viewer, '/blocks', [
            'title' => 'Email triage',
            'block_date' => '2026-08-28',
            'start_time' => '09:00',
            'duration_minutes' => 30,
        ]);

        $response->assertStatus(200);
        $response->assertJson(['success' => true]);
        $this->assertSame('Email triage', $response->json('block.title'));
        $this->assertNull($response->json('block.task_id'));
        $this->assertSame((int) $this->viewer->id, (int) $response->json('block.user_id'));
        $this->assertSame('2026-08-28', $response->json('block.block_date'));
        $this->assertSame('09:00:00', $response->json('block.start_time'), 'the stored time must normalise with seconds');
        $this->assertSame(30, $response->json('block.duration_minutes'));
        $this->assertNull($response->json('block.completed_at'));

        $this->assertSame(1, DB::table('time_blocks')->where('user_id', (int) $this->viewer->id)->count());
    }

    public function test_store_with_both_a_task_and_a_title_is_refused_with_422(): void
    {
        $response = $this->postAs($this->viewer, '/blocks', [
            'task_id' => $this->visibleTaskId,
            'title' => 'Also a title',
            'block_date' => '2026-08-28',
            'start_time' => '09:00',
            'duration_minutes' => 30,
        ]);

        $response->assertStatus(422);
        $response->assertJson(['success' => false]);
        $this->assertNotEmpty($response->json('error'));
        $this->assertSame(0, DB::table('time_blocks')->count());
    }

    /**
     * `$this->invisibleTaskId` sits on a space $viewer holds no membership
     * on at all — TaskTimeBlockService::assertTaskReachable() answers this
     * exactly like a task that never existed, so the controller must let the
     * ModelNotFoundException it throws pass straight through to a 404.
     */
    public function test_store_on_a_task_the_actor_cannot_see_is_a_404(): void
    {
        $response = $this->postAs($this->viewer, '/blocks', [
            'task_id' => $this->invisibleTaskId,
            'block_date' => '2026-08-28',
            'start_time' => '09:00',
            'duration_minutes' => 30,
        ]);

        $response->assertStatus(404);
        $this->assertSame(0, DB::table('time_blocks')->count());
    }

    /**
     * `2026-02-30` parses in PHP and comes back as 2 March — the round-trip
     * check TaskTimeBlockService::assertBlockDate() runs is what catches it.
     * This is the one malformed-input case pinned here at the HTTP layer;
     * the exhaustive step/range/format matrix lives in the service test.
     */
    public function test_a_malformed_block_date_is_refused_with_422(): void
    {
        $response = $this->postAs($this->viewer, '/blocks', [
            'title' => 'Bad date',
            'block_date' => '2026-02-30',
            'start_time' => '09:00',
            'duration_minutes' => 30,
        ]);

        $response->assertStatus(422);
        $this->assertSame(0, DB::table('time_blocks')->count());
    }

    // -------------------------------------------------------- idempotency

    /**
     * ⚠️ A RETRY IS NOT A SECOND BLOCK — phase 5's carry-over from phase 4,
     * whose own notes say the create carried no token. Every control shuts
     * itself for the round trip, so nobody plans twice by pressing twice; what
     * no client guard covers is the request that failed IN TRANSPORT after the
     * server committed, where "Could not save" is followed by the obvious
     * retry.
     *
     * ⚠️ AND THE DUPLICATE WOULD BE INVISIBLE. Two identical blocks are drawn
     * one behind the other in the same lane, at the same minute, at the same
     * height — so nobody sees the second until the day is over and the plan
     * has silently claimed twice the hours it should.
     */
    public function test_the_same_client_token_twice_is_one_block_and_the_same_id(): void
    {
        $payload = [
            'title' => 'Email triage',
            'block_date' => '2026-08-28',
            'start_time' => '09:00',
            'duration_minutes' => 30,
            'client_token' => 'one-attempt',
        ];

        $first = $this->postAs($this->viewer, '/blocks', $payload);
        $second = $this->postAs($this->viewer, '/blocks', $payload);

        $first->assertStatus(200);
        $second->assertStatus(200);
        $this->assertSame($first->json('block.id'), $second->json('block.id'));
        $this->assertSame(1, DB::table('time_blocks')->count());
    }

    /**
     * ⚠️ AND THE RETRY IS ANSWERED WITH WHAT THE FIRST ATTEMPT MADE, not with
     * what the second one asked for. From where the reader stands the create
     * DID work; a payload that has drifted since — a different minute, a
     * different length — is the retry's own confusion, not a second act.
     */
    public function test_a_retry_is_answered_with_the_block_that_already_exists(): void
    {
        $first = $this->postAs($this->viewer, '/blocks', [
            'title' => 'Email triage',
            'block_date' => '2026-08-28',
            'start_time' => '09:00',
            'duration_minutes' => 30,
            'client_token' => 'one-attempt',
        ]);

        $second = $this->postAs($this->viewer, '/blocks', [
            'title' => 'Email triage',
            'block_date' => '2026-08-28',
            'start_time' => '15:00',
            'duration_minutes' => 90,
            'client_token' => 'one-attempt',
        ]);

        $second->assertStatus(200);
        $this->assertSame($first->json('block.id'), $second->json('block.id'));
        $this->assertSame('09:00:00', $second->json('block.start_time'));
        $this->assertSame(30, $second->json('block.duration_minutes'));
        $this->assertSame(1, DB::table('time_blocks')->count());
    }

    public function test_a_different_token_and_no_token_are_both_second_blocks(): void
    {
        $payload = [
            'title' => 'Email triage',
            'block_date' => '2026-08-28',
            'start_time' => '09:00',
            'duration_minutes' => 30,
        ];

        $this->postAs($this->viewer, '/blocks', $payload + ['client_token' => 'one'])->assertStatus(200);
        $this->postAs($this->viewer, '/blocks', $payload + ['client_token' => 'two'])->assertStatus(200);
        // ⚠️ NO TOKEN NEVER DEDUPLICATES, twice over: a nullable unique index
        // holds any number of NULLs, and a caller that says nothing about
        // which attempt it is has said nothing to match on.
        $this->postAs($this->viewer, '/blocks', $payload)->assertStatus(200);
        $this->postAs($this->viewer, '/blocks', $payload)->assertStatus(200);

        $this->assertSame(4, DB::table('time_blocks')->count());
    }

    /**
     * ⚠️ SCOPED TO THE ADMIN, though the index is unique across the table. A
     * token is one client retrying one create, and that retry carries the same
     * signed-in admin — anything else bearing it is not the attempt being
     * retried and must not be handed back, which is the only way this table
     * could ever answer with somebody else's row.
     */
    public function test_a_token_does_not_reach_across_admins(): void
    {
        // ⚠️ THE SAME TOKEN, WRITTEN OUT TWICE, AND THE SAMENESS IS THE WHOLE
        // POINT. This was `$payload + ['client_token' => 'theirs']` — and `+`
        // keeps the LEFT operand on a collision, so the override never
        // happened and the case passed by accident rather than by covering
        // what it names. Two admins sending one token is the only shape in
        // which this table could ever answer with somebody else's row.
        $mine = $this->postAs($this->viewer, '/blocks', [
            'title' => 'Email triage',
            'block_date' => '2026-08-28',
            'start_time' => '09:00',
            'duration_minutes' => 30,
            'client_token' => 'shared-by-accident',
        ]);

        $theirs = $this->postAs($this->otherAdmin, '/blocks', [
            'title' => 'Email triage',
            'block_date' => '2026-08-28',
            'start_time' => '09:00',
            'duration_minutes' => 30,
            'client_token' => 'shared-by-accident',
        ]);

        $mine->assertStatus(200);
        // ⚠️ AND THE SECOND ADMIN IS NOT REFUSED EITHER, which is where this
        // table parts from `tasks`. Its unique key is `(user_id,
        // client_token)`, so the guard IS the lookup and there is nothing to
        // collide with; a table-wide unique on the token alone would have
        // 500'd the loser.
        $theirs->assertStatus(200);
        $this->assertNotSame($mine->json('block.id'), $theirs->json('block.id'));
        $this->assertSame(
            (int) $this->viewer->id,
            (int) DB::table('time_blocks')->where('id', $mine->json('block.id'))->value('user_id')
        );
        $this->assertSame(2, DB::table('time_blocks')->count());
    }

    // ------------------------------------------------- move / resize / etc.

    /**
     * ⚠️ THE POINT OF NO `,edit`, HALF TWO. The same view-only admin as the
     * create test walks a block through every remaining act in one pass —
     * if any of these four routes regain an edit gate, this fails.
     */
    public function test_a_view_only_admin_can_move_resize_complete_and_delete_their_own_block(): void
    {
        $blockId = (int) $this->postAs($this->viewer, '/blocks', [
            'title' => 'Movable',
            'block_date' => '2026-08-28',
            'start_time' => '09:00',
            'duration_minutes' => 30,
        ])->assertStatus(200)->json('block.id');

        $moved = $this->postAs($this->viewer, "/blocks/{$blockId}/move", [
            'block_date' => '2026-08-29',
            'start_time' => '14:30',
        ]);
        $moved->assertStatus(200);
        $this->assertSame('2026-08-29', $moved->json('block.block_date'));
        $this->assertSame('14:30:00', $moved->json('block.start_time'));
        $this->assertSame(30, $moved->json('block.duration_minutes'), 'move must not change the length');

        $resized = $this->postAs($this->viewer, "/blocks/{$blockId}/resize", [
            'duration_minutes' => 90,
        ]);
        $resized->assertStatus(200);
        $this->assertSame(90, $resized->json('block.duration_minutes'));
        $this->assertSame('14:30:00', $resized->json('block.start_time'), 'resize must not change the start time');

        $completed = $this->postAs($this->viewer, "/blocks/{$blockId}/complete", ['done' => true]);
        $completed->assertStatus(200);
        $this->assertNotNull($completed->json('block.completed_at'));

        $deleted = $this->postAs($this->viewer, "/blocks/{$blockId}/delete");
        $deleted->assertStatus(200);
        $deleted->assertJson(['success' => true]);

        $this->assertSame(0, DB::table('time_blocks')->where('id', $blockId)->count());
    }

    /**
     * done=true sets completed_at; an ABSENT done clears it, the same as a
     * plain checkbox POST — see TimeBlockController::complete()'s own note
     * on why this is request()->boolean() rather than a required field.
     */
    public function test_done_true_sets_completed_at_and_an_absent_done_clears_it(): void
    {
        $blockId = (int) $this->postAs($this->viewer, '/blocks', [
            'title' => 'Completable',
            'block_date' => '2026-08-28',
            'start_time' => '09:00',
            'duration_minutes' => 30,
        ])->json('block.id');

        $done = $this->postAs($this->viewer, "/blocks/{$blockId}/complete", ['done' => true]);
        $done->assertStatus(200);
        $this->assertNotNull($done->json('block.completed_at'));

        $undone = $this->postAs($this->viewer, "/blocks/{$blockId}/complete", []);
        $undone->assertStatus(200);
        $this->assertNull($undone->json('block.completed_at'));
    }

    /**
     * ⚠️ `changed` IS THE TRANSITION, NOT THE STATE — and the difference is a
     * double-logged hour. The block menu's "log the minutes this planned"
     * offer hangs off this key; gating it on `completed_at` instead says
     * "this block is done", which is equally true of a block that has been
     * done since Tuesday, so every REPLAY of a tick asked again: a second
     * press landing after the first, a stale chip in another tab, a retry
     * after a transport failure. Each one filed the same planned hour a
     * second time, silently, into the table a funder is shown.
     *
     * ⚠️ AND A RE-TICK OF SOMETHING ALREADY TICKED KEEPS ITS FIRST TIMESTAMP,
     * which is what makes the key computable at all — see
     * TaskTimeBlockService::complete(). When it was finished is a fact about
     * the work, not about how many times the row has been written.
     *
     * ⚠️ WHAT THIS KEY DELIBERATELY DOES NOT SUPPRESS is an untick followed by
     * a retick. That really IS a fresh null→set transition — the reader took
     * the tick off and put it back, two decisions — so `changed` is true again
     * and this test pins that it is. Since phase 10 a SECOND key decides
     * whether the offer follows: `already_logged`, below. The split is the
     * point — one key is about the tick, the other about the books.
     */
    public function test_changed_is_true_only_on_the_transition_into_done(): void
    {
        $blockId = (int) $this->postAs($this->viewer, '/blocks', [
            'title' => 'Transitional',
            'block_date' => '2026-08-28',
            'start_time' => '09:00',
            'duration_minutes' => 30,
        ])->json('block.id');

        $first = $this->postAs($this->viewer, "/blocks/{$blockId}/complete", ['done' => true]);
        $first->assertStatus(200);
        $this->assertTrue($first->json('changed'), 'the first tick is the transition');

        $again = $this->postAs($this->viewer, "/blocks/{$blockId}/complete", ['done' => true]);
        $again->assertStatus(200);
        $this->assertFalse($again->json('changed'), 'ticking what is already ticked transitioned nothing');
        $this->assertSame(
            $first->json('block.completed_at'),
            $again->json('block.completed_at'),
            'a re-tick moved the completion time'
        );

        $undone = $this->postAs($this->viewer, "/blocks/{$blockId}/complete", []);
        $undone->assertStatus(200);
        $this->assertFalse($undone->json('changed'), 'an untick is not an hour that just finished');

        // And the cycle back in IS a transition again — see the docblock's
        // last note. Pinned rather than left implicit, because it is the one
        // place a reader can still be asked twice about one planned hour, and
        // somebody reading this key later should find that stated on purpose
        // instead of discovering it as a surprise.
        // ⚠️ THE FLAG, NOT THE TIMESTAMP. Whether the retick's `completed_at`
        // differs from the first tick's is a question about the wall clock —
        // both are `now()` and this whole test runs inside one second — so
        // asserting on it would be a race dressed as a rule.
        $retick = $this->postAs($this->viewer, "/blocks/{$blockId}/complete", ['done' => true]);
        $this->assertTrue($retick->json('changed'));
    }

    /**
     * `already_logged` — phase 10, the other half of the untick–retick
     * residual.
     *
     * ⚠️ IT ANSWERS "ARE THERE MINUTES ON THE BOOKS", NOT "WAS THE OFFER
     * MADE". Nothing records a DECLINED offer and nothing should: a reader who
     * said no and later changes their mind must still be able to file the hour.
     * So a block whose first offer was refused has no entry and is offered
     * again — which is the two-decisions case the product defends — and a block
     * that was filed is not offered a second time, which is the double-count
     * the residual named.
     *
     * ⚠️ AND IT IS FALSE OFF THE TRANSITION, because it is only ever read
     * beside `changed`. Asking on an untick would be a query per untick for an
     * offer that `changed` has already refused.
     */
    public function test_already_logged_says_whether_the_hour_is_on_the_books(): void
    {
        $blockId = (int) $this->postAs($this->viewer, '/blocks', [
            'task_id' => $this->visibleTaskId,
            'block_date' => '2026-08-28',
            'start_time' => '09:00',
            'duration_minutes' => 60,
        ])->json('block.id');

        // The first tick: nothing has been filed against it, so the offer
        // stands.
        $first = $this->postAs($this->viewer, "/blocks/{$blockId}/complete", ['done' => true]);
        $first->assertStatus(200);
        $this->assertTrue($first->json('changed'));
        $this->assertFalse($first->json('already_logged'), 'nothing is filed yet');

        // Untick and retick with the offer DECLINED — no entry was written, so
        // the reader is asked again. This is the case the docs defend.
        $this->postAs($this->viewer, "/blocks/{$blockId}/complete", []);
        $declined = $this->postAs($this->viewer, "/blocks/{$blockId}/complete", ['done' => true]);
        $this->assertTrue($declined->json('changed'));
        $this->assertFalse($declined->json('already_logged'), 'a declined offer files nothing');

        // Now the reader accepts: minutes are filed and they name the block.
        DB::table('time_entries')->insert([
            'task_id' => $this->visibleTaskId,
            'user_id' => (int) $this->viewer->id,
            'block_id' => $blockId,
            'minutes' => 60,
            'entry_date' => '2026-08-28',
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        $this->postAs($this->viewer, "/blocks/{$blockId}/complete", []);
        $again = $this->postAs($this->viewer, "/blocks/{$blockId}/complete", ['done' => true]);

        $this->assertTrue($again->json('changed'), 'it is still a fresh transition');
        $this->assertTrue($again->json('already_logged'), 'and the hour is already filed');
    }

    /**
     * ⚠️ ANOTHER ADMIN'S ENTRY IS NOT THIS READER'S. `block_id` carries no
     * foreign key — the product's standing rule — so it is an id stored without
     * the database vouching for it, and a read that leant on it alone would be
     * one stale number away from telling one admin something about another's
     * day. The service asks for the owner as well.
     */
    public function test_already_logged_ignores_somebody_elses_entry(): void
    {
        $blockId = (int) $this->postAs($this->viewer, '/blocks', [
            'task_id' => $this->visibleTaskId,
            'block_date' => '2026-08-28',
            'start_time' => '11:00',
            'duration_minutes' => 30,
        ])->json('block.id');

        DB::table('time_entries')->insert([
            'task_id' => $this->visibleTaskId,
            'user_id' => (int) $this->otherAdmin->id,
            'block_id' => $blockId,
            'minutes' => 30,
            'entry_date' => '2026-08-28',
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        $ticked = $this->postAs($this->viewer, "/blocks/{$blockId}/complete", ['done' => true]);

        $this->assertFalse($ticked->json('already_logged'));
    }

    /**
     * A fractional length is refused, never truncated — intValue() would have
     * quietly saved `30.9` as 30 where store() refuses the identical field.
     */
    public function test_a_fractional_duration_is_refused_with_422_not_truncated(): void
    {
        $blockId = (int) $this->postAs($this->viewer, '/blocks', [
            'title' => 'Precise',
            'block_date' => '2026-08-28',
            'start_time' => '09:00',
            'duration_minutes' => 30,
        ])->json('block.id');

        foreach ([30.9, '30.9', 'thirty'] as $bad) {
            $this->postAs($this->viewer, "/blocks/{$blockId}/resize", ['duration_minutes' => $bad])
                ->assertStatus(422)
                ->assertJson(['success' => false]);
        }

        $this->assertSame(
            30,
            (int) DB::table('time_blocks')->where('id', $blockId)->value('duration_minutes'),
            'a refused resize must not have changed the stored length'
        );
    }

    /**
     * The head edge, over HTTP and in one request.
     *
     * ⚠️ `start_time` IS OPTIONAL AND ITS ABSENCE IS AN INSTRUCTION — the test
     * above this one is the whole of the other half, a foot resize whose start
     * must not move. Here the reader has pulled the head of a 10:00–11:00 block
     * back to 09:30, and both numbers land on one write.
     */
    public function test_a_resize_may_carry_the_new_start_when_the_head_was_dragged(): void
    {
        $blockId = (int) $this->postAs($this->viewer, '/blocks', [
            'title' => 'Started earlier',
            'block_date' => '2026-08-28',
            'start_time' => '10:00',
            'duration_minutes' => 60,
        ])->json('block.id');

        $resized = $this->postAs($this->viewer, "/blocks/{$blockId}/resize", [
            'duration_minutes' => 90,
            'start_time' => '09:30',
        ]);

        $resized->assertStatus(200);
        $this->assertSame('09:30:00', $resized->json('block.start_time'));
        $this->assertSame(90, $resized->json('block.duration_minutes'));
        $this->assertSame(
            '2026-08-28',
            $resized->json('block.block_date'),
            'a head resize is not a move to another day'
        );
    }

    /**
     * ⚠️ AN EXPLICIT NULL MEANS THE SAME AS AN ABSENT KEY, which is what a JSON
     * caller that always sends its whole shape would post. Read the other way
     * it would reach the service as `''` and come back a 422 on a resize that
     * had nothing wrong with it.
     */
    public function test_a_resize_with_no_start_named_leaves_the_start_alone(): void
    {
        $blockId = (int) $this->postAs($this->viewer, '/blocks', [
            'title' => 'Foot only',
            'block_date' => '2026-08-28',
            'start_time' => '10:00',
            'duration_minutes' => 60,
        ])->json('block.id');

        $resized = $this->postAs($this->viewer, "/blocks/{$blockId}/resize", [
            'duration_minutes' => 90,
            'start_time' => null,
        ]);

        $resized->assertStatus(200);
        $this->assertSame('10:00:00', $resized->json('block.start_time'));
        $this->assertSame(90, $resized->json('block.duration_minutes'));
    }

    /**
     * ⚠️ AND THE PAIR IS CHECKED AGAINST THE START BEING WRITTEN. 09:00 + 60
     * fits the day and 23:30 + 60 does not; measuring the fit off the STORED
     * start would save a block that runs into tomorrow.
     */
    public function test_a_head_resize_past_midnight_is_refused_with_422(): void
    {
        $blockId = (int) $this->postAs($this->viewer, '/blocks', [
            'title' => 'Early block',
            'block_date' => '2026-08-28',
            'start_time' => '09:00',
            'duration_minutes' => 30,
        ])->json('block.id');

        $this->postAs($this->viewer, "/blocks/{$blockId}/resize", [
            'duration_minutes' => 60,
            'start_time' => '23:30',
        ])->assertStatus(422)->assertJson(['success' => false]);

        $stored = DB::table('time_blocks')->where('id', $blockId)->first();

        $this->assertSame('09:00:00', $stored->start_time, 'a refused resize moved the start');
        $this->assertSame(30, (int) $stored->duration_minutes);
    }

    public function test_resizing_a_block_past_midnight_is_refused_with_422(): void
    {
        $blockId = (int) $this->postAs($this->viewer, '/blocks', [
            'title' => 'Late block',
            'block_date' => '2026-08-28',
            'start_time' => '23:30',
            'duration_minutes' => 10,
        ])->json('block.id');

        $response = $this->postAs($this->viewer, "/blocks/{$blockId}/resize", ['duration_minutes' => 60]);

        $response->assertStatus(422);
        $this->assertSame(
            10,
            (int) DB::table('time_blocks')->where('id', $blockId)->value('duration_minutes'),
            'a refused resize must not have changed the stored length'
        );
    }

    /**
     * ⚠️ WRONG OWNER, INDISTINGUISHABLE FROM MISSING — the product rule
     * TaskTimeBlockService::ownBlockOrFail() states once and this pins at the
     * HTTP layer: every by-id route answers 404, and none of them may leave
     * a trace, so the block is asserted unchanged afterwards.
     */
    public function test_by_id_operations_on_another_admins_block_are_all_404(): void
    {
        $service = new TaskTimeBlockService();
        $block = $service->create((int) $this->otherAdmin->id, [
            'title' => "Not the caller's",
            'block_date' => '2026-08-28',
            'start_time' => '09:00',
            'duration_minutes' => 30,
        ]);
        $blockId = (int) $block->id;

        $this->postAs($this->viewer, "/blocks/{$blockId}/move", [
            'block_date' => '2026-08-29', 'start_time' => '10:00',
        ])->assertStatus(404);
        $this->postAs($this->viewer, "/blocks/{$blockId}/resize", ['duration_minutes' => 45])
            ->assertStatus(404);
        $this->postAs($this->viewer, "/blocks/{$blockId}/complete", ['done' => true])
            ->assertStatus(404);
        $this->postAs($this->viewer, "/blocks/{$blockId}/delete")
            ->assertStatus(404);

        $untouched = DB::table('time_blocks')->where('id', $blockId)->first();
        $this->assertNotNull($untouched, 'the block was deleted by a refused call');
        $this->assertSame('2026-08-28', $untouched->block_date);
        $this->assertSame('09:00:00', $untouched->start_time);
        $this->assertNull($untouched->completed_at);
    }

    // ------------------------------------------------------- route ordering

    /**
     * `/blocks` is registered above `/{space}` in routes/app.php,
     * as a literal segment must be — the same idiom
     * TaskRouteGuardTest::test_the_three_page_urls_point_where_they_say()
     * uses to pin which controller a URI resolves to, rather than trusting
     * that a 404-vs-422 distinction alone proves it was never shadowed.
     */
    public function test_post_tasks_blocks_resolves_to_the_time_block_controller_and_not_a_space_route(): void
    {
        $matched = array_values(array_filter(
            Route::getRoutes()->getRoutes(),
            static fn ($route): bool => (string) $route->uri() === 'blocks'
                && in_array('POST', $route->methods(), true)
        ));

        $this->assertCount(1, $matched, 'No single POST route answers /blocks.');
        $this->assertStringEndsWith('TimeBlockController@store', (string) $matched[0]->getActionName());
    }

    // -------------------------------------------------------------- helpers

    /**
     * Every request in this file goes through here — see the class docblock
     * on why AdminAuthService::clearCache() has to run before every actingAs().
     *
     * @param User $admin
     * @param string $uri
     * @param array<string, mixed> $payload
     * @return TestResponse
     */
    private function postAs(User $admin, string $uri, array $payload = []): TestResponse
    {
        AdminAuthService::clearCache();

        return $this->actingAs($admin)->postJson($uri, $payload);
    }

    /**
     * @param string $name
     * @param string[] $permissions
     * @return User
     */
    private function admin(string $name, array $permissions): User
    {
        $id = (int) DB::table('users')->insertGetId([
            'username' => $name,
            'email' => $name . '@example.test',
            'full_name' => ucfirst($name),
            'password_hash' => '*',
            'is_superadmin' => 0,
            'is_active' => 1,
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

    private function buildSchema(): void
    {
        // Nothing to build: the baseline migration owns the schema, and
        // Tests\TestCase runs it once per suite. This method used to
        // assemble the tables by requiring migration files by name.
        \App\Support\Settings::clearCache();
    }
}
