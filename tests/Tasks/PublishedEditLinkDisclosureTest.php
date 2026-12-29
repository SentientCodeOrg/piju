<?php

namespace SentientOS\Tests\Tasks;

use App\Models\User;
use App\Services\NotePublication;
use App\Services\SpacePublication;
use App\Services\TaskAccessService;
use App\Services\TaskEventRecorder;
use App\Services\TaskNoteService;
use App\Services\TaskNotifier;
use App\Services\TaskService;
use App\Services\TaskSpaceService;
use App\Support\PublishEditIntent;
use App\Support\SpacePath;
use App\Support\Tenancy\TenantContext;
use Illuminate\Support\Facades\Auth;
use Tests\Concerns\BuildsTaskSchema;
use Tests\TestCase;

/**
 * The "open board" link on a published page carries the board's real address —
 * a slug of its internal name and its id — so it is drawn only for somebody who
 * can already open that board.
 *
 * ⚠️ A CUSTOM TITLE IS OFFERED TO HIDE THE INTERNAL NAME, and a note page never
 * prints the board's name at all. Anybody signed in to ANY account used to get
 * `/spaces/{id}-{slug}` in the masthead, on the passphrase gate too, and a guest
 * who asked to edit was parked on the same path for after their sign-in.
 *
 * @see \App\Support\PublishEditIntent::forVisitor()
 */
final class PublishedEditLinkDisclosureTest extends TestCase
{
    use BuildsTaskSchema;

    private const SLUG = 'project-falcon-layoffs';

    private TaskAccessService $access;
    private User $owner;
    private int $spaceId = 0;

    protected function setUp(): void
    {
        parent::setUp();

        $this->buildSchema();

        $this->access = app(TaskAccessService::class);
        $this->access->flush();

        $this->owner = $this->admin('owner');
        $this->access->flush();

        $this->spaceId = (int) (new TaskSpaceService($this->access, new TaskNotifier($this->access)))
            ->create(['name' => 'Project Falcon Layoffs', 'visibility' => 'private'], (int) $this->owner->id)->id;
        $this->access->flush();
    }

    private function publishBoard(): string
    {
        return basename(app(SpacePublication::class)->publish($this->spaceId, (int) $this->owner->id, [
            'view' => 'board',
            'title' => 'Roadmap',
            'passphrase' => 'abcdefgh',
        ])->publicPath());
    }

    private function publishNote(): string
    {
        $notifier = new TaskNotifier($this->access);
        $tasks = new TaskService($this->access, new TaskEventRecorder(), $notifier);
        $note = (new TaskNoteService($this->access, $notifier, new TaskEventRecorder(), $tasks))
            ->create($this->spaceId, ['title' => 'Cash-up', 'body' => 'Count the till.'], (int) $this->owner->id);

        return basename(app(NotePublication::class)
            ->publish('note', (int) $note->id, (int) $this->owner->id, [])
            ->publicPath());
    }

    public function test_a_stranger_signed_in_elsewhere_gets_no_board_path_on_the_locked_gate(): void
    {
        $token = $this->publishBoard();

        $this->actingAs($this->memberless('stranger'))
            ->get('/p/' . $token)
            ->assertOk()
            ->assertDontSee(self::SLUG)
            ->assertDontSee('/spaces/', false)
            ->assertDontSee(__('app.publish_open_board'));
    }

    public function test_a_workspace_colleague_outside_a_private_board_gets_no_board_path(): void
    {
        $token = $this->publishBoard();

        $this->actingAs($this->admin('colleague'))
            ->get('/p/' . $token)
            ->assertOk()
            ->assertDontSee(self::SLUG);
    }

    public function test_a_stranger_signed_in_elsewhere_gets_no_board_path_on_a_note_page(): void
    {
        $token = $this->publishNote();

        $this->actingAs($this->memberless('stranger'))
            ->get('/n/' . $token)
            ->assertOk()
            ->assertSee('Count the till.')
            ->assertDontSee(self::SLUG)
            ->assertDontSee('/spaces/', false);
    }

    public function test_a_guest_asking_to_edit_parks_no_board_path(): void
    {
        $token = $this->publishBoard();

        Auth::logout();
        $this->flushSession();

        $this->get('/p/' . $token . '/edit')
            ->assertSessionHas('publish.edit', '/p/' . $token . '/edit');

        $this->assertStringNotContainsString(self::SLUG, (string) session('publish.edit'));
    }

    public function test_a_stranger_asking_to_edit_lands_back_on_the_public_page(): void
    {
        $board = $this->publishBoard();
        $note = $this->publishNote();
        $stranger = $this->memberless('stranger');

        $this->actingAs($stranger)->get('/p/' . $board . '/edit')->assertRedirect('/p/' . $board);
        $this->actingAs($stranger)->get('/n/' . $note . '/edit')->assertRedirect('/n/' . $note);
    }

    public function test_a_member_still_skips_the_gate_into_the_board(): void
    {
        $token = $this->publishBoard();
        $path = SpacePath::for($this->spaceId, 'Project Falcon Layoffs') . '?view=board';

        $this->actingAs($this->owner)
            ->get('/p/' . $token)
            ->assertOk()
            ->assertSee($path, false);

        $this->actingAs($this->owner)
            ->get('/p/' . $token . '/edit')
            ->assertRedirect($path);
    }

    public function test_for_visitor_leaves_the_tenant_context_as_it_found_it(): void
    {
        $published = app(SpacePublication::class)->publish($this->spaceId, (int) $this->owner->id, [
            'view' => 'board',
            'title' => 'Roadmap',
            'passphrase' => 'abcdefgh',
        ]);

        // The publisher's context, as /p/{token} renders under it; the
        // visitor is somebody else entirely.
        $before = TenantContext::snapshot();
        Auth::login($this->memberless('stranger'));

        $this->assertNull(PublishEditIntent::forVisitor($published));
        $this->assertSame($before, TenantContext::snapshot(), 'forVisitor() must put the publisher\'s context back.');
    }
}
