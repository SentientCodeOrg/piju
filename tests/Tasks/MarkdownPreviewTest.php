<?php

namespace SentientOS\Tests\Tasks;

use App\Models\User;
use App\Services\TaskAccessService;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Tests\TestCase;

/**
 * Showing somebody their own Markdown before they save it.
 *
 * ⚠️ RENDERED BY THE SERVER, and that is the point of the whole route. A
 * Markdown parser in the browser would be a SECOND renderer: a second thing to
 * keep in step with TaskMarkdown's `html_input: strip` and
 * `allow_unsafe_links: false`, and a second opinion about what a piece of
 * Markdown means. A preview that disagrees with what gets saved is worse than
 * no preview, because it is believed.
 *
 * So what is worth pinning is that this route IS TaskMarkdown — including the
 * two options that are the security boundary, which the preview would otherwise
 * be a way around: the drawer puts this HTML through innerHTML.
 *
 * Run with:
 *   docker exec -e DB_CONNECTION=sqlite -e DB_DATABASE=:memory: sentient-os-app \
 *     php vendor/bin/phpunit tests/Tasks/MarkdownPreviewTest.php
 */
final class MarkdownPreviewTest extends TestCase
{
    private User $reader;

    protected function setUp(): void
    {
        parent::setUp();


        $this->buildSchema();
        app(TaskAccessService::class)->flush();

        // ⚠️ VIEW only. Previewing one's own sentence is not an edit, and the
        // route reads nothing — so it must work for the role whose whole
        // purpose is writing comments.
        $this->reader = $this->admin('reader', ['module_tasks_view']);
        app(TaskAccessService::class)->flush();
    }

    /**
     * ⚠️ THE STATIC HAS TO GO BACK, and this is not tidiness.
     * `AdminAuthService` memoises the signed-in admin in a static that
     * `actingAs()` does not clear, and it outlives this class: the last thing
     * this file signs in as is an admin with NO permissions, so every later
     * test class whose admin lands on the same id inherits that answer and its
     * writes come back 403.
     *
     * Measured: `tests/Tasks/NestedSubtaskTest` is 18/18 green alone and loses
     * 10 of them when run straight after this file. Sixty-five failures across
     * eleven classes traced back here, all of them invisible to a run scoped to
     * one file.
     *
     * @return void
     */
    public function test_it_renders_the_markdown_the_module_supports(): void
    {
        $html = $this->actingAs($this->reader)
            ->postJson('/markdown/preview', [
                'body' => "## Plan\n\n**bold** and _italic_ and `code`\n\n- one\n- two",
            ])
            ->assertStatus(200)
            ->json('html');

        $this->assertStringContainsString('<h2>Plan</h2>', $html);
        $this->assertStringContainsString('<strong>bold</strong>', $html);
        $this->assertStringContainsString('<em>italic</em>', $html);
        $this->assertStringContainsString('<code>code</code>', $html);
        $this->assertStringContainsString('<li>one</li>', $html);
    }

    /**
     * ⚠️ THE SECURITY BOUNDARY, and the reason this route is not a convenience.
     * Its output reaches innerHTML in the drawer exactly as a saved
     * description's does, so a preview that rendered raw HTML would be an XSS
     * that never had to be saved to fire.
     */
    public function test_raw_html_is_stripped_exactly_as_it_is_on_save(): void
    {
        $html = $this->actingAs($this->reader)
            ->postJson('/markdown/preview', [
                'body' => '<img src=x onerror=alert(1)> <b>bold</b> plain',
            ])
            ->assertStatus(200)
            ->json('html');

        $this->assertStringNotContainsString('onerror', $html);
        $this->assertStringNotContainsString('<img', $html);
        $this->assertStringNotContainsString('<b>', $html);
        $this->assertStringContainsString('plain', $html);
    }

    public function test_an_unsafe_link_keeps_its_words_and_loses_its_href(): void
    {
        $html = $this->actingAs($this->reader)
            ->postJson('/markdown/preview', [
                'body' => '[click](javascript:alert(1)) and [d](data:text/html,x)',
            ])
            ->assertStatus(200)
            ->json('html');

        $this->assertStringNotContainsString('javascript:', $html);
        $this->assertStringNotContainsString('data:', $html);
        $this->assertStringContainsString('click', $html);
    }

    /**
     * ⚠️ THE VOCABULARY THE EDITOR HAS TO SPEAK. The drawer's box holds this
     * HTML and `resources/js/web/rich/text.ts` serialises it back to
     * Markdown on every keystroke — so a tag this renderer emits and that
     * serialiser does not handle is text somebody typed being deleted by the
     * next save.
     *
     * This is the half of that contract PHP can hold: if the renderer starts
     * emitting something new, this fails and web/rich/text.ts needs the other
     * half. The JS side is pinned in resources/js/web/rich/__tests__/text.test.ts.
     */
    public function test_it_emits_only_the_tags_the_editor_can_write_back(): void
    {
        $html = $this->actingAs($this->reader)
            ->postJson('/markdown/preview', [
                'body' => "# One\n\n## Two\n\n### Three\n\nText **bold** _it_ ~~gone~~ `code` [link](https://example.org)\n\n"
                    . "- a\n- b\n  1. c\n\n> quoted\n\n```\nblock\n```\n\n| x | y |\n| --- | --- |\n| 1 | 2 |\n\n---\n\n"
                    . "![alt](https://example.org/i.png)",
            ])
            ->assertStatus(200)
            ->json('html');

        preg_match_all('/<([a-z0-9]+)[\s>\/]/i', $html, $found);

        $known = [
            'h1', 'h2', 'h3', 'h4', 'h5', 'h6',
            'p', 'strong', 'em', 'del', 'code', 'pre', 'a', 'img', 'br', 'hr',
            'ul', 'ol', 'li', 'blockquote',
            'table', 'thead', 'tbody', 'tr', 'th', 'td',
        ];

        $unknown = array_values(array_unique(array_diff(
            array_map('strtolower', $found[1]),
            $known
        )));

        $this->assertSame(
            [],
            $unknown,
            'TaskMarkdown emits ' . implode(', ', $unknown) . ' — web/rich/text.ts does not know how to write that back.'
        );
    }

    /**
     * Clearing the box is a real state: the answer is an empty preview, not a
     * validation error appearing while somebody deletes a sentence.
     */
    public function test_empty_text_is_an_empty_preview_and_not_an_error(): void
    {
        $this->actingAs($this->reader)
            ->postJson('/markdown/preview', ['body' => ''])
            ->assertStatus(200)
            ->assertJson(['success' => true, 'html' => '']);

        $this->actingAs($this->reader)
            ->postJson('/markdown/preview', ['body' => null])
            ->assertStatus(200)
            ->assertJson(['html' => '']);
    }

    /**
     * ⚠️ Without a ceiling this is a route that runs a Markdown parser over
     * whatever anybody posts, as often as they can post it.
     */
    public function test_more_text_than_the_fields_can_hold_is_refused(): void
    {
        $this->actingAs($this->reader)
            ->postJson('/markdown/preview', ['body' => str_repeat('x', 20001)])
            ->assertStatus(422);
    }

    /**
     * ⚠️ IT WAS "SOMEBODY WITHOUT THE MODULE", AND THE MODULE IS THE PRODUCT.
     * `module_tasks_view` was the host application's gate on a section of
     * itself; here there is no section and no host, so what is left in front of
     * this endpoint is `auth` — and that is the whole of it, because this route
     * reads nothing belonging to anybody: it renders what the caller posted.
     *
     * So the refusal worth asserting is the one that still exists, and the
     * person it refuses is a guest.
     */
    public function test_a_guest_cannot_reach_it(): void
    {
        $this->postJson('/markdown/preview', ['body' => 'hello'])->assertStatus(401);
    }

    /**
     * ⚠️ AND SOMEBODY IN NO WORKSPACE IS NOT A GUEST. An account whose last
     * membership was removed is still a signed-in person, and this endpoint has
     * nothing of a workspace's to withhold from them.
     */
    public function test_somebody_in_no_workspace_may_still_reach_it(): void
    {
        $orgless = $this->memberless('orgless');

        \App\Services\Admin\AdminAuthService::clearCache();
        app(TaskAccessService::class)->flush();

        $this->actingAs($orgless)->postJson('/markdown/preview', ['body' => 'hello'])->assertStatus(200);
    }

    /**
     * @return void
     */
    private function buildSchema(): void
    {
        // Nothing to build: the baseline migration owns the schema, and
        // Tests\TestCase runs it once per suite. This method used to
        // assemble the tables by requiring migration files by name.
        \App\Support\Settings::clearCache();
    }

    /**
     * @param string $name
     * @param string[] $permissions
     * @return User
     */
    /**
     * Somebody signed in who belongs to no workspace — the boundary that
     * replaced the module grants. `admin()` below always writes the membership,
     * so a person outside has to be built.
     */
    private function memberless(string $name): User
    {
        return User::findOrFail((int) DB::table('users')->insertGetId([
            'username' => $name,
            'email' => $name . '@example.test',
            'full_name' => ucfirst($name),
        ]));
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
