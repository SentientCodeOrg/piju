<?php

namespace Tests\Tasks;

use App\Models\Note;
use App\Models\SpaceMember;
use App\Models\User;
use App\Services\TaskAccessService;
use App\Services\TaskNoteService;
use App\Services\TaskNotifier;
use App\Services\TaskSpaceService;
use App\Support\Tenancy\TenantContext;
use Illuminate\Support\Facades\DB;
use Illuminate\Testing\TestResponse;
use Tests\Concerns\BuildsTaskSchema;
use Tests\TestCase;

/**
 * Phase C of dev-docs/2026-10-02-notes-bigger-items.md (D5): presence and
 * fresh text — the cache only, view rights, other USERS only.
 *
 * Run with:
 *   PIJU_TEST_SUFFIX=<you> php vendor/bin/phpunit tests/Tasks/NotePresenceTest.php
 */
final class NotePresenceTest extends TestCase
{
    use BuildsTaskSchema;

    private TaskNoteService $notes;
    private User $owner;
    private User $editor;
    private User $viewer;
    private Note $note;

    protected function setUp(): void
    {
        parent::setUp();

        $this->buildSchema();

        $access = app(TaskAccessService::class);
        $access->flush();
        $spaces = new TaskSpaceService($access, new TaskNotifier($access));
        $this->notes = app(TaskNoteService::class);

        $this->owner = $this->admin('owner');
        $this->editor = $this->admin('editor');
        $this->viewer = $this->admin('viewer');
        $access->flush();

        $space = $spaces->create(['name' => 'Ops'], (int) $this->owner->id);
        $spaces->addMember($space, (int) $this->editor->id, SpaceMember::ROLE_EDITOR, (int) $this->owner->id);
        $spaces->addMember($space, (int) $this->viewer->id, SpaceMember::ROLE_VIEWER, (int) $this->owner->id);
        $access->flush();

        $this->note = $this->notes->create((int) $space->id, ['title' => 'Rota', 'body' => 'v0'], (int) $this->owner->id);
    }

    private function ping(User $user, array $data = [], bool $api = false, string $query = ''): TestResponse
    {
        $this->app['auth']->forgetGuards();
        $uri = '/notes/' . $this->note->id . '/presence' . $query;

        $response = $api
            ? $this->json('POST', '/api/v1' . $uri, $data, ['Authorization' => 'Bearer ' . $user->createToken('probe')->plainTextToken])
            : $this->actingAs($user)->json('POST', $uri, $data);

        TenantContext::apply([self::TENANT], self::TENANT);

        return $response;
    }

    private function names(TestResponse $response): array
    {
        return array_column($response->assertOk()->json('editors'), 'name');
    }

    public function test_two_people_see_each_other_on_web_and_api(): void
    {
        $this->ping($this->owner, ['editing' => true]);
        $this->assertSame(['Owner'], $this->names($this->ping($this->editor, ['editing' => true], true)));
        // A viewer may see who is writing; reading puts nobody on the list.
        $this->assertEqualsCanonicalizing(['Owner', 'Editor'], $this->names($this->ping($this->viewer)));
        // Leaving the box takes the caller off at once, not 30 s later.
        $this->assertSame(['Editor'], $this->names($this->ping($this->owner, ['editing' => false])));
        $this->assertSame(['Editor'], $this->names($this->ping($this->viewer)));
    }

    public function test_one_person_on_two_clients_sees_nobody(): void
    {
        $this->ping($this->owner, ['editing' => true]);
        $this->assertSame([], $this->names($this->ping($this->owner, ['editing' => true], true)));
        $this->assertSame([], $this->names($this->ping($this->owner)));
    }

    public function test_an_editor_drops_off_after_thirty_seconds(): void
    {
        $this->ping($this->editor, ['editing' => true]);
        $this->travel(29)->seconds();
        $this->assertSame(['Editor'], $this->names($this->ping($this->owner)));
        $this->travel(2)->seconds();
        $this->assertSame([], $this->names($this->ping($this->owner)));

        // Another writer keeps the key alive: the stale entry still drops out.
        $this->ping($this->editor, ['editing' => true]);
        $this->travel(20)->seconds();
        $this->ping($this->viewer, ['editing' => true]);
        $this->travel(11)->seconds();
        $this->assertSame(['Viewer'], $this->names($this->ping($this->owner)));
    }

    public function test_a_stranger_gets_404_and_is_never_listed(): void
    {
        $stranger = $this->admin('stranger');
        $this->ping($stranger, ['editing' => true])->assertNotFound();
        $this->ping($stranger, ['editing' => true], true)->assertNotFound();
        $this->assertSame([], $this->names($this->ping($this->owner)));
    }

    public function test_the_text_comes_back_only_when_somebody_else_saved_after_since(): void
    {
        $since = $this->ping($this->owner)->json('updated_at');
        $this->assertNotNull($since);

        // Nothing newer: no text.
        $this->ping($this->owner, ['since' => $since])->assertOk()->assertJsonMissingPath('body');

        $this->travel(2)->seconds();
        DB::transaction(fn () => $this->notes->save($this->note->fresh(), ['body' => 'v1 by editor'], null, (int) $this->editor->id));

        foreach ([false, true] as $api) {
            $answer = $this->ping($this->owner, ['since' => $since], $api)->assertOk()
                ->assertJsonPath('body', 'v1 by editor')
                ->assertJsonPath('title', 'Rota')
                ->assertJsonPath('updated_by', (int) $this->editor->id)
                ->assertJsonPath('updated_by_name', 'Editor');
            // The web draws it from `body` + `prose`; a tab that predates `?prose=1` still reads
            // `html` (an open note would empty without it); devices render their own.
            $this->assertSame(!$api, $answer->json('prose') !== null);
            $this->assertSame(!$api, $answer->json('html') !== null);
        }

        $flagged = $this->ping($this->owner, ['since' => $since], false, '?prose=1')->assertOk();
        $this->assertSame('v1 by editor', $flagged->json('body'));
        $this->assertSame(['people', 'wiki', 'unknown'], array_keys($flagged->json('prose')));
        $this->assertNull($flagged->json('html'));

        // No `since` (the first beat) or an up-to-date one: no text.
        $this->ping($this->owner)->assertJsonMissingPath('body');
        $latest = $this->ping($this->owner)->json('updated_at');
        $this->ping($this->owner, ['since' => $latest])->assertJsonMissingPath('body');

        // The same person's OTHER session, still on the old text, gets it too (it adopts, or refreshes).
        $this->ping($this->editor, ['since' => $since], true)->assertOk()->assertJsonPath('body', 'v1 by editor')
            ->assertJsonPath('updated_at', $latest);
    }

    public function test_a_ping_moves_nothing_on_the_note(): void
    {
        $before = DB::table('notes')->where('id', $this->note->id)->value('updated_at');
        $this->ping($this->editor, ['editing' => true]);
        $this->assertSame($before, DB::table('notes')->where('id', $this->note->id)->value('updated_at'));
    }
}
