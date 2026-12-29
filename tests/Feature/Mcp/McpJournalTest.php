<?php

namespace Tests\Feature\Mcp;

use App\Models\Note;
use App\Models\NoteFolder;
use App\Models\User;
use App\Services\Api\DeviceTokens;
use App\Services\TaskAccessService;
use App\Services\TenantProvisioner;
use App\Support\Tenancy\DefaultWorkspace;
use App\Support\Tenancy\TenantContext;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Testing\TestResponse;
use Tests\Concerns\BuildsTaskSchema;
use Tests\TestCase;

/**
 * `get_journal` and `append_journal`, over HTTP (P1 of dev-docs/2026-10-29-daily-note.md).
 * Frozen at 2026-10-28 23:30 UTC: Auckland is already on the 29th.
 *
 * The reader's personal board lives in a PERSONAL tenant and their default workspace is
 * another, which is the case where a bare service call would file the note under the wrong one.
 *
 * Run with:
 *   PIJU_TEST_SUFFIX=<you> php vendor/bin/phpunit tests/Feature/Mcp/McpJournalTest.php
 *
 * @package Tests\Feature\Mcp
 */
final class McpJournalTest extends TestCase
{
    use BuildsTaskSchema;

    private const DAY = '2026-10-29';

    private TaskAccessService $access;
    private User $kiwi;
    private int $personalTenant;

    protected function setUp(): void
    {
        parent::setUp();
        $this->buildSchema();
        $this->travelTo(Carbon::parse('2026-10-28 23:30:00', 'UTC'));

        $this->access = app(TaskAccessService::class);
        $this->kiwi = $this->person('journal-kiwi', 'Pacific/Auckland');
        $this->personalTenant = (new TenantProvisioner())->personalTenantFor((int) $this->kiwi->id, 'Kiwi');
        DefaultWorkspace::set((int) $this->kiwi->id, TestCase::TENANT);
        app()->setLocale('en');
    }

    private function person(string $name, string $zone): User
    {
        $user = $this->admin($name);
        DB::table('users')->where('id', $user->id)->update(['timezone' => $zone, 'language_preference' => 'en']);
        app()->forgetInstance(\App\Contracts\HostClock::class);

        return $user;
    }

    /** @param array<string, mixed> $arguments */
    private function invoke(User $user, string $tool, array $arguments = []): TestResponse
    {
        $this->app['auth']->forgetGuards();
        $this->access->flush();

        return $this->postJson('/api/mcp', [
            'jsonrpc' => '2.0', 'id' => 1, 'method' => 'tools/call',
            'params' => ['name' => $tool, 'arguments' => (object) $arguments],
        ], ['Authorization' => 'Bearer ' . $user->createToken('agent', [DeviceTokens::MCP])->plainTextToken]);
    }

    /** @return array<string, mixed> */
    private function ok(User $user, string $tool, array $arguments = []): array
    {
        $response = $this->invoke($user, $tool, $arguments)->assertOk();
        $this->assertFalse((bool) $response->json('result.isError'), (string) $response->json('result.content.0.text'));

        return $response->json('result.structuredContent');
    }

    private function refused(User $user, string $tool, array $arguments = []): string
    {
        $response = $this->invoke($user, $tool, $arguments)->assertOk();
        $this->assertTrue((bool) $response->json('result.isError'), (string) $response->json('result.content.0.text'));

        return (string) $response->json('result.content.0.text');
    }

    private function template(string $name, string $body): void
    {
        TenantContext::apply([TestCase::TENANT, $this->personalTenant], $this->personalTenant);

        DB::table('note_templates')->insert([
            'tenant_id' => $this->personalTenant, 'name' => $name, 'title' => 'ignored', 'body' => $body,
            'created_at' => now(), 'updated_at' => now(),
        ]);
    }

    private function dayNote(User $user, string $day = self::DAY): Note
    {
        return Note::withTrashed()->where('created_by', $user->id)->where('journal_day', $day)->sole();
    }

    public function test_get_journal_on_an_empty_day_answers_the_facts_without_meetings_and_writes_nothing(): void
    {
        $out = $this->ok($this->kiwi, 'get_journal', ['day' => '2026-10-20']);

        $this->assertSame(['day', 'exists', 'note', 'facts'], array_keys($out));
        $this->assertSame('2026-10-20', $out['day']);
        $this->assertFalse($out['exists']);
        $this->assertNull($out['note']);
        $this->assertSame('2026-10-20', $out['facts']['day']);
        $this->assertSame(['day', 'priority', 'due', 'done', 'habits', 'blocks'], array_keys($out['facts']));
        $this->assertArrayNotHasKey('meetings', $out['facts']);
        $this->assertSame(0, Note::withTrashed()->count());
    }

    public function test_the_default_day_is_the_persons_own_day(): void
    {
        // 23:30 UTC on the 28th: the 29th in Auckland, still the 28th in UTC.
        $this->assertSame(self::DAY, $this->ok($this->kiwi, 'get_journal')['day']);

        $utc = $this->person('journal-utc', 'UTC');
        $this->assertSame('2026-10-28', $this->ok($utc, 'get_journal')['day']);

        $this->ok($this->kiwi, 'append_journal', ['text' => 'Kiwi morning']);
        $this->assertSame('Kiwi morning', $this->dayNote($this->kiwi)->body);
    }

    public function test_append_creates_the_day_note_on_the_personal_board_in_its_tenant_with_the_daily_template(): void
    {
        $this->template('Daily', "## Today\n");

        $out = $this->ok($this->kiwi, 'append_journal', ['day' => self::DAY, 'text' => 'Buy milk']);
        $note = $this->dayNote($this->kiwi);
        $board = DB::table('spaces')->where('personal_user_id', $this->kiwi->id)->first(['id', 'tenant_id']);

        $this->assertSame(['note_id' => (int) $note->id, 'day' => self::DAY, 'created' => true, 'forked' => null, 'theirs' => null], $out);
        $this->assertSame(self::DAY, $note->journal_day->format('Y-m-d'));
        $this->assertSame((int) $board->id, (int) $note->space_id);
        $this->assertSame((int) $board->tenant_id, (int) DB::table('notes')->where('id', $note->id)->value('tenant_id'));
        $this->assertSame($this->personalTenant, (int) $board->tenant_id);
        $this->assertNotSame(TestCase::TENANT, (int) $board->tenant_id, 'the default workspace is another one');
        $this->assertSame(__('app.journal_folder'), NoteFolder::findOrFail($note->folder_id)->name);
        $this->assertSame(self::DAY, $note->title);
        $this->assertStringStartsWith('mcp-', (string) $note->client_token);
        $this->assertSame("## Today\n\nBuy milk", $note->body);
    }

    public function test_without_a_daily_template_the_note_is_the_text_alone(): void
    {
        $this->template('Weekly', 'not this one');

        $this->ok($this->kiwi, 'append_journal', ['day' => self::DAY, 'text' => 'Buy milk']);

        $this->assertSame('Buy milk', $this->dayNote($this->kiwi)->body);
    }

    public function test_a_second_append_adds_a_paragraph_keeps_the_first_and_a_version(): void
    {
        $this->ok($this->kiwi, 'append_journal', ['day' => self::DAY, 'text' => 'One']);
        $note = $this->dayNote($this->kiwi);
        $versions = DB::table('note_versions')->where('note_id', $note->id)->count();

        $out = $this->ok($this->kiwi, 'append_journal', ['day' => self::DAY, 'text' => 'Two']);

        $this->assertSame(['note_id' => (int) $note->id, 'day' => self::DAY, 'created' => false, 'forked' => null, 'theirs' => null], $out);
        $this->assertSame("One\n\nTwo", $this->dayNote($this->kiwi)->body);
        $this->assertSame($versions + 1, DB::table('note_versions')->where('note_id', $note->id)->count());
        $this->assertContains('One', DB::table('note_versions')->where('note_id', $note->id)->pluck('body')->all());
        $this->assertSame(1, Note::withTrashed()->where('created_by', $this->kiwi->id)->count(), 'no second note');

        $read = $this->ok($this->kiwi, 'get_journal', ['day' => self::DAY]);

        $this->assertTrue($read['exists']);
        $this->assertSame(self::DAY, $read['note']['journal_day']);
        $this->assertSame("One\n\nTwo", $read['note']['body']);
        $this->assertSame(sha1("One\n\nTwo"), $read['note']['base']);
        $this->assertSame((int) $note->id, $read['note']['id']);
    }

    public function test_an_append_that_loses_the_note_to_a_rival_says_it_forked_and_shows_theirs(): void
    {
        $this->ok($this->kiwi, 'append_journal', ['day' => self::DAY, 'text' => 'One']);
        $note = $this->dayNote($this->kiwi);
        $armed = true;

        // Somebody else saves between the read of the body and the locked write: the base no longer matches.
        DB::beforeExecuting(function (string $sql) use (&$armed, $note): void {
            if ($armed && str_contains($sql, 'from "notes"') && str_contains($sql, 'for update')) {
                $armed = false;
                DB::table('notes')->where('id', $note->id)->update(['body' => 'Rival words']);
            }
        });

        $out = $this->ok($this->kiwi, 'append_journal', ['day' => self::DAY, 'text' => 'Two']);

        $this->assertFalse($armed, 'the rival wrote inside the window');
        $this->assertSame((int) $note->id, $out['note_id']);
        $this->assertNotNull($out['forked']);
        $this->assertNotSame((int) $note->id, $out['forked']['note_id'], 'the paragraph went into a copy');
        $this->assertSame('Rival words', $out['theirs']['body']);
        $this->assertSame('Rival words', $this->dayNote($this->kiwi)->body, 'the day note is as the rival left it');
    }

    public function test_text_over_the_cap_and_an_impossible_day_are_refused_and_write_nothing(): void
    {
        $this->refused($this->kiwi, 'append_journal', ['day' => self::DAY, 'text' => str_repeat('x', 20001)]);
        $this->refused($this->kiwi, 'append_journal', ['day' => '2026-02-30', 'text' => 'hello']);
        $this->refused($this->kiwi, 'append_journal', ['day' => self::DAY]);
        $this->refused($this->kiwi, 'get_journal', ['day' => '2026-02-30']);

        $this->assertSame(0, Note::withTrashed()->count());

        // The cap itself is allowed.
        $this->ok($this->kiwi, 'append_journal', ['day' => self::DAY, 'text' => str_repeat('x', 20000)]);
    }

    public function test_a_day_note_is_its_writers_alone(): void
    {
        $utc = $this->person('journal-utc', 'UTC');
        $theirs = $this->ok($utc, 'append_journal', ['day' => self::DAY, 'text' => 'Private']);

        $this->assertFalse($this->ok($this->kiwi, 'get_journal', ['day' => self::DAY])['exists']);

        $mine = $this->ok($this->kiwi, 'append_journal', ['day' => self::DAY, 'text' => 'Mine']);

        $this->assertTrue($mine['created']);
        $this->assertNotSame($theirs['note_id'], $mine['note_id']);
        $this->assertSame('Private', Note::findOrFail($theirs['note_id'])->body);
    }
}
