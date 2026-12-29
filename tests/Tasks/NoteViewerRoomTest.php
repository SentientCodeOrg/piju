<?php

namespace Tests\Tasks;

/**
 * D9 of the collaborative-editing plan: a note reader who cannot write watches the room. The
 * notes page hands a `read` pane the chrome of a read-only box (`pane.viewer`) exactly where the
 * reader's document runs `prose` with collab; every other combination keeps today's read body.
 *
 * Run with: PIJU_TEST_SUFFIX=p8view php vendor/bin/phpunit tests/Tasks/NoteViewerRoomTest.php
 */
class NoteViewerRoomTest extends CollabTestCase
{
    /** @return array<string, mixed> */
    private function pane(\App\Models\User $who): array
    {
        $this->app['auth']->forgetGuards();
        $props = $this->actingAs($who)->get('/spaces/' . $this->spaceId . '?view=notes&note=' . $this->note->id)->inertiaProps();
        $this->home();

        return $props['pane'];
    }

    public function test_a_viewer_under_collab_gets_the_box_chrome_not_an_editor(): void
    {
        $pane = $this->pane($this->viewer);

        $this->assertSame('read', $pane['kind']);
        $this->assertNull($pane['editor']);
        $this->assertSame('tasks-note-box', $pane['viewer']['boxId']);
        $this->assertSame('tasks-note-body', $pane['viewer']['valueId']);
        $this->assertArrayHasKey('labels', $pane['viewer']);
        $this->assertSame('tasks-note-box', $pane['viewer']['chrome']['box']);
    }

    public function test_a_writer_gets_the_editor_and_no_viewer(): void
    {
        $pane = $this->pane($this->editor);

        $this->assertSame('edit', $pane['kind']);
        $this->assertNotNull($pane['editor']);
        $this->assertNull($pane['viewer']);
    }

    public function test_a_viewer_keeps_the_read_pane_under_collab_off_and_on_the_old_editor(): void
    {
        $this->switches('prose', 'off');
        $this->assertNull($this->pane($this->viewer)['viewer']);

        $this->switches('rich', 'off');
        $this->assertNull($this->pane($this->viewer)['viewer']);
    }
}
