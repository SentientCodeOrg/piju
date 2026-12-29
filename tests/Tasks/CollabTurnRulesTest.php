<?php

namespace Tests\Tasks;

use App\Events\TaskSpaceChanged;
use App\Models\Note;
use App\Services\TaskLiveBroadcaster;
use Illuminate\Support\Facades\DB;

/**
 * What a live room's stores leave behind (collaborative-editing plan §5.5, D9, D12):
 * note versions by the clock, description entries coalesced per author, `live_doc`.
 */
final class CollabTurnRulesTest extends CollabTestCase
{
    /** @return array<int, array{int, string}> the task's `described` entries, oldest first: [user, created_at] */
    private function described(): array
    {
        return DB::table('activity')->where('task_id', $this->task->id)->where('event_type', 'described')
            ->orderBy('created_at')->orderBy('id')->get(['user_id', 'created_at'])
            ->map(fn ($r) => [(int) $r->user_id, (string) $r->created_at])->all();
    }

    private function type(int $who, string $word, string $doc = 'note'): void
    {
        $col = $this->column($doc);
        $this->store([$who], $col . $word . "\n", sha1($col), [], $doc)->assertOk();
    }

    public function test_a_live_session_keeps_a_version_by_the_clock_not_by_who_typed_last(): void
    {
        $a = (int) $this->owner->id;
        $b = (int) $this->editor->id;

        // Two people alternating stores: ONE version (the room's first write), not one per hand-over.
        $col = $this->column();
        $this->store([$a], $col . "zero\n", sha1($col), ['first' => true])->assertOk();
        foreach ([[$b, 'one'], [$a, 'two'], [$b, 'three']] as [$who, $word]) {
            $this->type($who, $word);
        }
        $this->assertSame(1, $this->facts()['versions']);

        // The classic path keeps one every time the writer changes — the churn a room avoids.
        $before = $this->facts()['versions'];
        foreach ([$a, $b, $a, $b] as $i => $who) {
            $this->notes->update(Note::findOrFail($this->note->id), ['body' => $this->column() . "c{$i}\n"], $who);
        }
        $this->assertSame($before + 4, $this->facts()['versions']);

        // After the turn (10 minutes) a live store keeps another; within it, none.
        $this->travel(11)->minutes();
        $this->type($a, 'later');
        $this->type($b, 'again');
        $this->assertSame($before + 5, $this->facts()['versions']);
    }

    public function test_description_entries_coalesce_per_author_and_never_credit_the_last_of_several(): void
    {
        $a = (int) $this->owner->id;
        $b = (int) $this->editor->id;

        $this->type($a, 'one', 'task');
        $this->travel(1)->minutes();
        $this->type($a, 'two', 'task');
        $this->assertCount(1, $this->described(), 'one entry while the same person keeps editing');
        $this->assertSame(now()->toDateTimeString(), substr($this->described()[0][1], 0, 19), 'moved to the latest store');

        $this->travel(10)->seconds();
        $this->type($b, 'three', 'task');
        $this->travel(10)->seconds();
        $this->type($a, 'four', 'task');
        $this->assertSame([$a, $b, $a], array_column($this->described(), 0), 'somebody else between starts a new one');

        $this->travel(6)->minutes();
        $this->type($a, 'five', 'task');
        $this->assertSame([$a, $b, $a, $a], array_column($this->described(), 0), 'five minutes without a store starts a new one');

        // The classic drawer save never coalesces.
        $this->tasks->update($this->task->fresh(), ['description' => 'classic'], $a);
        $this->assertCount(5, $this->described());
    }

    public function test_a_live_description_store_tells_the_space_live_doc_and_a_classic_save_does_not(): void
    {
        $fake = new class () extends TaskLiveBroadcaster {
            /** @var array<int, TaskSpaceChanged> */
            public array $sent = [];

            protected function send(TaskSpaceChanged $event): void
            {
                $this->sent[] = $event;
            }

            protected function anybodyCanListen(): bool
            {
                return true;
            }
        };
        $this->app->instance(TaskLiveBroadcaster::class, $fake);

        $this->type((int) $this->editor->id, 'live', 'task');
        $fake->flush();
        $this->tasks->update($this->task->fresh(), ['description' => 'classic'], (int) $this->owner->id);
        $fake->flush();

        $this->assertSame(
            [['space_id' => $this->spaceId, 'task_id' => (int) $this->task->id, 'by' => (int) $this->editor->id, 'live_doc' => true], ['space_id' => $this->spaceId, 'task_id' => (int) $this->task->id, 'by' => null]],
            array_map(fn (TaskSpaceChanged $e): array => $e->broadcastWith(), $fake->sent)
        );
    }

    public function test_everyone_who_typed_in_one_store_window_gets_their_own_entry_and_is_credited_alone(): void
    {
        $a = (int) $this->owner->id;
        $b = (int) $this->editor->id;
        $v = (int) $this->viewer->id; // typed, but may no longer edit: nobody signs a store holding their words

        $col = $this->column('task');
        $this->store([$b, $a], $col . 'x', sha1($col), ['typists' => [$a, $v, $b]], 'task')->assertForbidden();
        $this->store([$b, $a], $col . 'x', sha1($col), ['typists' => [$a, $b]], 'task')->assertOk();
        $this->assertSame([$a, $b], array_column($this->described(), 0), 'oldest first, one each');

        // The same two typing again: co-typists never split each other.
        $col = $this->column('task');
        $this->store([$b, $a], $col . 'y', sha1($col), ['typists' => [$a, $b]], 'task')->assertOk();
        $this->assertSame([$a, $b], array_column($this->described(), 0));

        // One person on their own keeps coalescing.
        $col = $this->column('task');
        $this->store([$b], $col . 'z', sha1($col), ['typists' => [$b]], 'task')->assertOk();
        $this->assertSame([$a, $b], array_column($this->described(), 0));
    }

    public function test_p6r_two_people_typing_together_keep_one_entry_each_and_an_outsider_between_splits(): void
    {
        $a = (int) $this->owner->id;
        $b = (int) $this->editor->id;
        $together = function (array $typists, string $word): void {
            $col = $this->column('task');
            $this->store($typists, $col . $word, sha1($col), ['typists' => $typists], 'task')->assertOk();
        };

        // Two minutes of two people typing together: a store every 10 s naming both, one window where only A typed.
        for ($i = 0; $i < 12; $i++) {
            $together($i === 5 ? [$a] : [$a, $b], " w{$i}");
            $this->travel(10)->seconds();
        }
        $this->assertSame([$a, $b], array_column($this->described(), 0), 'one entry each, never alternating');

        // A classic save by a third person comes between: each typist starts a new entry.
        $carol = $this->admin('carol');
        app(\App\Services\TaskSpaceService::class)->addMember(\App\Models\Space::findOrFail($this->spaceId), (int) $carol->id, \App\Models\SpaceMember::ROLE_EDITOR, $a);
        app(\App\Services\TaskAccessService::class)->flush();
        $this->tasks->update($this->task->fresh(), ['description' => $this->column('task') . ' classic'], (int) $carol->id);
        $this->travel(10)->seconds();
        $together([$a, $b], ' after');
        $this->assertSame([$a, $b, (int) $carol->id, $a, $b], array_column($this->described(), 0));
    }

    public function test_a_legacy_described_row_with_no_date_never_blocks_coalescing(): void
    {
        $a = (int) $this->owner->id;

        DB::table('activity')->insert(['tenant_id' => self::TENANT, 'task_id' => $this->task->id, 'user_id' => $a, 'event_type' => 'described']);
        $this->assertNull(DB::table('activity')->where('event_type', 'described')->value('created_at'));

        $this->type($a, 'one', 'task');
        $this->type($a, 'two', 'task');
        $this->assertSame(2, DB::table('activity')->where('task_id', $this->task->id)->where('event_type', 'described')->count(), 'the dated entry coalesces; the undated one stays out of it');
    }
}
