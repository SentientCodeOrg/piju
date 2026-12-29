<?php

namespace SentientOS\Tests\Unit\Tasks;

use App\Models\Note;
use App\Models\User;
use App\Services\Markdown\ProseContext;
use App\Services\NoteWikiLinks;
use App\Services\TaskAccessService;
use App\Services\TaskEventRecorder;
use App\Services\TaskNoteService;
use App\Services\TaskNotifier;
use App\Services\TaskService;
use App\Services\TaskSpaceService;
use Illuminate\Support\Facades\DB;
use Tests\TestCase;

/**
 * The facts sent beside a Markdown body so the browser can draw it.
 *
 * ⚠️ `people` IS NEVER A DIRECTORY: a stranger's id, and an id nobody answers
 * to, are absent — the filter is `MentionNames`' and runs before the lookup.
 *
 * Run with:
 *   PIJU_TEST_SUFFIX=md2 php vendor/bin/phpunit tests/Unit/Tasks/ProseContextTest.php
 */
final class ProseContextTest extends TestCase
{
    use \Tests\Concerns\BuildsTaskSchema;

    private TaskAccessService $access;
    private TaskNoteService $notes;
    private User $owner;
    private User $mate;
    private User $stranger;
    private int $spaceId = 0;

    protected function setUp(): void
    {
        parent::setUp();

        $this->buildSchema();

        $this->access = app(TaskAccessService::class);
        $this->access->flush();

        $notifier = new TaskNotifier($this->access);
        $tasks = new TaskService($this->access, new TaskEventRecorder(), $notifier);
        $spaces = new TaskSpaceService($this->access, $notifier);
        $this->notes = new TaskNoteService($this->access, $notifier, new TaskEventRecorder(), $tasks);

        $this->owner = $this->admin('owner');
        $this->mate = $this->admin('mate');
        // Shares no workspace: no `tenant_users` row.
        $this->stranger = User::findOrFail((int) DB::table('users')->insertGetId([
            'username' => 'rival',
            'email' => 'rival@example.test',
            'full_name' => 'Rival Stranger',
        ]));
        $this->access->flush();

        $this->spaceId = (int) $spaces->create(['name' => 'Ops', 'visibility' => 'private'], (int) $this->owner->id)->id;
        $this->access->flush();
    }

    private function note(string $title): Note
    {
        return $this->notes->create($this->spaceId, ['title' => $title, 'body' => ''], (int) $this->owner->id);
    }

    private function as(User $reader): void
    {
        $this->actingAs($reader);
        $this->access->flush();
        app()->forgetInstance(\App\Services\MentionNames::class);
    }

    public function test_a_coworker_is_named_and_a_stranger_and_an_unknown_id_are_not(): void
    {
        $this->as($this->owner);

        $wire = ProseContext::for(["Hi <@{$this->mate->id}>, <@{$this->stranger->id}>, <@999999>"], null);

        $this->assertSame([(string) $this->mate->id => 'Mate'], (array) $wire['people']);
        $this->assertSame(__('app.mention_unknown'), $wire['unknown']);
    }

    public function test_a_mention_inside_a_code_span_still_resolves(): void
    {
        $this->as($this->owner);

        $wire = ProseContext::for(["`<@{$this->mate->id}>`"], null);

        $this->assertSame('Mate', ((array) $wire['people'])[(string) $this->mate->id]);
    }

    public function test_people_cover_every_body_and_wiki_only_the_wiki_bodies(): void
    {
        $this->as($this->owner);
        $rota = $this->note('Rota');
        $resolver = new NoteWikiLinks($this->spaceId, (int) $this->owner->id);

        $wire = ProseContext::for(['[[Rota]]', "comment <@{$this->mate->id}> [[Rota]]"], $resolver, ['[[Rota]]']);

        $this->assertSame(['rota' => (int) $rota->id], (array) $wire['wiki']);
        $this->assertArrayHasKey((string) $this->mate->id, (array) $wire['people']);

        $commentOnly = ProseContext::for(['no links', '[[Rota]]'], $resolver, ['no links']);
        $this->assertSame('{}', json_encode($commentOnly['wiki']));
    }

    public function test_a_note_the_reader_cannot_open_is_absent_from_wiki(): void
    {
        $this->note('Rota');
        $this->as($this->stranger);

        $wire = ProseContext::for(['[[Rota]]'], new NoteWikiLinks($this->spaceId, (int) $this->stranger->id));

        $this->assertSame('{}', json_encode($wire['wiki']));
    }

    public function test_a_notes_own_title_resolves_to_its_namesake_under_exclude(): void
    {
        $this->as($this->owner);
        $first = $this->note('Plan');
        $second = $this->note('Plan');

        $wire = ProseContext::for(['[[Plan]]'], new NoteWikiLinks($this->spaceId, (int) $this->owner->id, (int) $first->id));

        $this->assertSame(['plan' => (int) $second->id], (array) $wire['wiki']);
    }

    public function test_no_board_means_wiki_is_null(): void
    {
        $this->as($this->owner);

        $this->assertNull(ProseContext::for(['[[Rota]]'], null)['wiki']);
    }

    public function test_n_bodies_cost_one_directory_query_and_empty_maps_encode_as_objects(): void
    {
        $this->as($this->owner);
        $seen = [];
        DB::listen(static function ($q) use (&$seen): void {
            $seen[] = (string) $q->sql;
        });

        $wire = ProseContext::for(["<@{$this->mate->id}>", "<@{$this->mate->id}>", "<@{$this->owner->id}>"], null);

        $this->assertCount(1, array_filter($seen, static fn (string $s): bool => str_contains($s, 'from "users"')));
        $this->assertCount(2, (array) $wire['people']);

        $empty = ProseContext::for([], new NoteWikiLinks($this->spaceId, (int) $this->owner->id));
        $this->assertSame('{"people":{},"wiki":{},"unknown":"' . __('app.mention_unknown') . '"}', json_encode($empty));
    }
}
