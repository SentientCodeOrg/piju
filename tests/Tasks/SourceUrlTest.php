<?php

namespace SentientOS\Tests\Tasks;

use App\Http\Requests\TaskRequest;
use App\Models\Task;
use App\Models\Space;
use App\Services\TaskAccessService;
use App\Services\TaskService;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Tests\TestCase;

/**
 * Where a task made from a link keeps the link.
 *
 * ⚠️ ITS OWN COLUMN, NOT THE PROSE, and the reason is what a title is: plain
 * text on the board card, the list row, the drawer heading, search, the bell,
 * the calendar chip and two emails. An address could never live there, so the
 * first cut of this feature put it in the description — which meant a rename by
 * paste had to MUTATE prose the reader had not opened, the link could not be
 * drawn without opening the drawer, and it round-tripped through the editor's
 * Markdown serialiser on every keystroke.
 *
 * Run with:
 *   docker exec -e DB_CONNECTION=sqlite -e DB_DATABASE=:memory: sentient-os-app \
 *     php vendor/bin/phpunit tests/Tasks/SourceUrlTest.php
 */
final class SourceUrlTest extends TestCase
{
    use \Tests\Concerns\BuildsTaskSchema;

    /** Long enough that `https://example.org/` + this passes the ceiling. */
    private const LONG_TAIL_LENGTH = TaskRequest::SOURCE_URL_MAX_LENGTH;

    private TaskService $service;
    private int $spaceId;
    private int $adminId = 1;

    protected function setUp(): void
    {
        parent::setUp();


        $this->buildSchema();
        $this->seedOwner();
        app(TaskAccessService::class)->flush();

        $this->service = app(TaskService::class);
        $this->spaceId = (int) DB::table('spaces')->insertGetId([
            'name' => 'Ops',
            'visibility' => Space::VISIBILITY_MODULE,
            'created_by' => $this->adminId,
        ]);

        app(TaskAccessService::class)->flush();
    }

    protected function tearDown(): void
    {
        // ⚠️ AdminAuthService MEMOISES THE SIGNED-IN ADMIN in a static that
        // outlives this class, so a file that signs one in and does not clear
        // it makes a LATER class's writes come back 403 for reasons nothing in
        // that file explains.
        \App\Services\Admin\AdminAuthService::clearCache();

        parent::tearDown();
    }

    /**
     * The admin every write in this file is made by.
     *
     * @return \App\Models\User
     */
    private function owner(): \App\Models\User
    {
        return \App\Models\User::findOrFail($this->adminId);
    }

    /**
     * @param string|null $description
     * @return Task
     */
    private function task(?string $description): Task
    {
        $id = (int) DB::table('tasks')->insertGetId([
            'space_id' => $this->spaceId,
            'title' => 'Read the report',
            'description' => $description,
            'type' => 'task',
            'priority' => 'medium',
            'created_by' => $this->adminId,
        ]);

        return Task::findOrFail($id);
    }

    public function test_a_created_task_keeps_the_address_it_was_made_from(): void
    {
        $task = $this->service->create(
            $this->spaceId,
            ['title' => 'Annual report', 'source_url' => 'https://example.org/annual-report'],
            $this->adminId
        );

        $this->assertSame('https://example.org/annual-report', $task->source_url);
        // ⚠️ AND THE PROSE IS UNTOUCHED. The whole point of the column is that
        // storing where a task came from is not an edit to what somebody wrote.
        $this->assertNull($task->description);
    }

    public function test_renaming_by_paste_sets_the_address_and_leaves_the_prose(): void
    {
        $task = $this->service->update(
            $this->task('Ask Mario first.'),
            ['title' => 'Annual report', 'source_url' => 'https://example.org/r'],
            $this->adminId
        );

        $this->assertSame('Annual report', $task->title);
        $this->assertSame('https://example.org/r', $task->source_url);
        $this->assertSame('Ask Mario first.', $task->description);
    }

    /**
     * ⚠️ TAKING A WRONG LINK OFF A TASK IS AN ORDINARY EDIT, so an explicit
     * null clears the column — where an ABSENT key leaves it, which is what
     * every other field in this payload means and what lets the drawer save one
     * field at a time.
     */
    public function test_an_explicit_null_clears_it_and_an_absent_key_leaves_it(): void
    {
        $task = $this->task(null);
        $task->source_url = 'https://example.org/r';
        $task->save();

        $left = $this->service->update($task, ['title' => 'Renamed'], $this->adminId);
        $this->assertSame('https://example.org/r', $left->source_url);

        $cleared = $this->service->update($task, ['source_url' => null], $this->adminId);
        $this->assertNull($cleared->source_url);
    }

    /**
     * ⚠️ A COPY OF A TASK MADE FROM A LINK IS A TASK ABOUT THE SAME PAGE.
     */
    public function test_a_duplicate_carries_the_address(): void
    {
        $task = $this->task(null);
        $task->source_url = 'https://example.org/r';
        $task->save();

        $copy = $this->service->duplicate($task, 'Copy of it', $this->adminId);

        $this->assertSame('https://example.org/r', $copy->source_url);
    }

    /**
     * ⚠️ THROUGH THE ROUTE, NOT AGAINST `rules()`. Asserting that a rule string
     * is present is a statement about configuration: it passes just as happily
     * if the key were dropped from the controller's `validated()` call, or
     * renamed, or emptied by `prepareForValidation()` before the rules ran.
     * What the three scheme checks exist to guarantee is that the endpoint
     * REFUSES these, so that is what is asked.
     *
     * @param string $url
     * @return void
     */
    #[\PHPUnit\Framework\Attributes\DataProvider('addressesThatAreNotWebPages')]
    public function test_the_endpoint_refuses_an_address_it_will_not_draw(string $url): void
    {
        $task = $this->task(null);

        $this->actingAs($this->owner())
            ->postJson('/items/' . $task->id . '/update', ['title' => 'Fine', 'source_url' => $url])
            ->assertStatus(422);

        $this->assertNull($task->fresh()->source_url);
    }

    /**
     * @return array<string, array{0: string}>
     */
    public static function addressesThatAreNotWebPages(): array
    {
        return [
            'javascript' => ['javascript:alert(1)'],
            'data' => ['data:text/html,<script>alert(1)</script>'],
            'file' => ['file:///etc/passwd'],
            'scheme-relative' => ['//example.org/x'],
            'no scheme' => ['example.org/x'],
            // ⚠️ The scheme is right and Blade would escape it, so this is not
            // an XSS — it is a link drawn on a card that goes nowhere.
            'scheme and nothing else' => ['https://'],
            'scheme and a space' => ['https:// <script>'],
            'too long' => ['https://example.org/' . str_repeat('a', self::LONG_TAIL_LENGTH)],
        ];
    }

    /**
     * ⚠️ AND AN EMPTY ONE IS A CLEARED ONE, which is how a reader takes a wrong
     * link off a task — the drawer's × posts exactly this.
     */
    public function test_a_reader_can_take_the_link_off_a_task(): void
    {
        $task = $this->task(null);
        $task->source_url = 'https://example.org/r';
        $task->save();

        $this->actingAs($this->owner())
            ->postJson('/items/' . $task->id . '/update', ['source_url' => null])
            ->assertStatus(200)
            ->assertJson(['success' => true, 'source_url' => null]);

        $this->assertNull($task->fresh()->source_url);

        // The same, sent the way a text box sends it.
        $task->source_url = 'https://example.org/r';
        $task->save();

        $this->actingAs($this->owner())
            ->postJson('/items/' . $task->id . '/update', ['source_url' => '  '])
            ->assertStatus(200);

        $this->assertNull($task->fresh()->source_url);
    }

    /**
     * ⚠️ THE STORED VALUE COMES BACK, which is what lets the drawer draw what
     * was SAVED rather than what it sent.
     */
    public function test_the_update_answers_with_the_stored_address(): void
    {
        $task = $this->task(null);

        $this->actingAs($this->owner())
            ->postJson('/items/' . $task->id . '/update', [
                'title' => 'Fine',
                'source_url' => '  https://example.org/r  ',
            ])
            ->assertStatus(200)
            ->assertJson(['source_url' => 'https://example.org/r']);
    }

    /**
     * ⚠️ A MERGE MOVES THE COMMENTS, THE FILES, THE SUBTREE AND THE HOURS, and
     * used to drop the one fact that said what the absorbed task was ABOUT.
     * Same rule as a custom field: the survivor keeps its own, and the other
     * one fills a gap.
     */
    public function test_a_merge_keeps_a_source_the_survivor_does_not_have(): void
    {
        $survivor = $this->task(null);
        $absorbed = $this->task(null);
        $absorbed->source_url = 'https://example.org/absorbed';
        $absorbed->save();

        app(\App\Services\TaskMergeService::class)->merge($survivor, $absorbed, $this->adminId);

        $this->assertSame('https://example.org/absorbed', $survivor->fresh()->source_url);
    }

    public function test_a_merge_does_not_overwrite_the_survivor_s_own_source(): void
    {
        $survivor = $this->task(null);
        $survivor->source_url = 'https://example.org/survivor';
        $survivor->save();

        $absorbed = $this->task(null);
        $absorbed->source_url = 'https://example.org/absorbed';
        $absorbed->save();

        app(\App\Services\TaskMergeService::class)->merge($survivor, $absorbed, $this->adminId);

        $this->assertSame('https://example.org/survivor', $survivor->fresh()->source_url);
    }

    /**
     * ⚠️ ONE RULE FOR WHETHER A STORED VALUE BECOMES A LINK, and three Blade
     * callers lean on it. The first cut asked the question with a
     * case-SENSITIVE `Str::startsWith`, while the request rule and the drawer
     * both end `/i` — so `HTTPS://` was storable, drawn in the drawer, and
     * invisible on the card and the row.
     */
    public function test_what_may_be_drawn_is_decided_in_one_place(): void
    {
        $task = $this->task(null);

        foreach (['https://example.org/r', 'HTTPS://example.org/r', 'HtTp://example.org/r'] as $url) {
            $task->source_url = $url;
            $this->assertSame($url, $task->sourceLink(), $url . ' would not be drawn');
        }

        foreach (['javascript:alert(1)', 'ftp://example.org', '', null] as $url) {
            $task->source_url = $url;
            $this->assertNull($task->sourceLink(), var_export($url, true) . ' would be drawn');
        }
    }

    /**
     * The admins the trait's schema does not know about.
     *
     * @return void
     */
    private function seedOwner(): void
    {
        DB::table('users')->insert([
            'id' => $this->adminId,
            'username' => 'owner',
            'email' => 'owner@example.test',
            'full_name' => 'Owner',
        ]);

        // Membership, where this used to be two module permission rows. This
        // user is built by hand rather than through BuildsTaskSchema::admin()
        // (the trait's schema does not know about it — see the method name),
        // so it does not pick up that helper's tenant_users row for free.
        DB::table('tenant_users')->insert([
            'tenant_id' => self::TENANT,
            'user_id' => $this->adminId,
            'role' => 'member',
            'created_at' => now(),
            'updated_at' => now(),
        ]);
    }
}
