<?php

namespace Tests\Tasks;

use App\Models\Comment;
use Illuminate\Support\Facades\DB;

/**
 * D13: a description fold Node could not place keeps the outside text as a task comment,
 * by its writer, once. It is written straight to comments (no TaskCommentService), so no mention or follow notifies anyone. The room's text is stored regardless.
 */
final class CollabFoldKeepTest extends CollabTestCase
{
    public function test_the_displaced_column_is_kept_as_one_comment_by_its_writer(): void
    {
        DB::table('tasks')->where('id', $this->task->id)->update(['description' => 'outside @' . $this->owner->name . ' text', 'updated_by' => $this->editor->id]);
        $col = $this->column('task');

        $this->store([$this->owner->id], 'the room wrote this', sha1($col), ['fork_column' => true], 'task')->assertOk();
        // The retry of a store whose answer was lost: same base, still not an echo.
        DB::table('tasks')->where('id', $this->task->id)->update(['description' => $col]);
        $this->store([$this->owner->id], 'the room wrote this', sha1($col), ['fork_column' => true], 'task')->assertOk();

        $this->assertSame('the room wrote this', $this->column('task'));
        $kept = Comment::where('task_id', $this->task->id)->get();
        $this->assertCount(1, $kept, 'a retry never duplicates it');
        $this->assertSame((int) $this->editor->id, (int) $kept[0]->user_id);
        $this->assertSame('fold-' . sha1($this->task->id . "\0" . sha1($col)), $kept[0]->client_token);
        $this->assertSame(__('app.collab_description_kept') . "\n\n" . $col, $kept[0]->body);
    }

    /** Editor review: a box bound to the room skips a `live_doc` message, so the kept comment must come in an ordinary one. */
    public function test_the_store_that_keeps_a_comment_tells_the_space_without_live_doc(): void
    {
        $sent = $this->broadcasts();
        $col = $this->column('task');

        $this->store([$this->editor->id], 'the room wrote this', sha1($col), [], 'task')->assertOk();
        DB::table('tasks')->where('id', $this->task->id)->update(['description' => 'outside text', 'updated_by' => $this->editor->id]);
        $this->store([$this->editor->id], 'the room wrote that', sha1('outside text'), ['fork_column' => true], 'task')->assertOk();

        $this->assertSame([true, false], array_map(fn (array $m): bool => $m['live_doc'] ?? false, $sent->getArrayCopy()));
        $this->assertSame(1, Comment::where('task_id', $this->task->id)->count());
    }

    public function test_a_retried_fold_does_not_collide_with_a_kept_comment_that_was_deleted(): void
    {
        DB::table('tasks')->where('id', $this->task->id)->update(['description' => 'outside text', 'updated_by' => $this->editor->id]);
        $col = $this->column('task');

        $this->store([$this->owner->id], 'the room wrote this', sha1($col), ['fork_column' => true], 'task')->assertOk();
        Comment::where('task_id', $this->task->id)->firstOrFail()->delete();
        DB::table('tasks')->where('id', $this->task->id)->update(['description' => $col]);
        $this->store([$this->owner->id], 'the room wrote this', sha1($col), ['fork_column' => true], 'task')->assertOk();

        $this->assertSame(0, Comment::where('task_id', $this->task->id)->count());
    }

    public function test_an_echo_or_an_unflagged_store_keeps_nothing(): void
    {
        $col = $this->column('task');

        $this->store([$this->owner->id], 'the room wrote this', sha1($col), [], 'task')->assertOk();
        $this->store([$this->owner->id], 'the room wrote this', sha1('the room wrote this'), ['fork_column' => true], 'task')->assertOk();

        $this->assertSame(0, Comment::where('task_id', $this->task->id)->count());
    }
}
