<?php

namespace Tests\Tasks;

use Illuminate\Support\Facades\DB;

/**
 * What a store refuses whoever is in the room (security audit 2026-11): words typed by somebody who
 * may no longer edit, and a body or a state past the room's limits.
 *
 * Run with:
 *   PIJU_TEST_SUFFIX=collablimits php vendor/bin/phpunit tests/Tasks/CollabStoreLimitsTest.php
 */
class CollabStoreLimitsTest extends CollabTestCase
{
    public function test_a_store_holding_the_words_of_a_typist_who_may_no_longer_edit_is_signed_by_nobody(): void
    {
        $v = (int) $this->viewer->id; // typed on a ticket that outlived their role
        $e = (int) $this->editor->id; // in the room, may edit

        foreach (['note', 'task'] as $doc) {
            $col = $this->column($doc);

            $this->store([$v, $e], $col . 'x', sha1($col), ['typists' => [$v]], $doc)->assertForbidden()->assertExactJson(['reason' => 'forbidden']);
            $this->store([$e, $v], $col . 'x', sha1($col), ['typists' => [$v, $e]], $doc)->assertForbidden();
            $this->store([$e], $col . 'x', sha1($col), ['typists' => [(int) $this->outsider->id, $e]], $doc)->assertForbidden();
            $this->assertSame($col, $this->column($doc));
        }

        $this->assertSame(0, DB::table('collab_docs')->count());
        $this->assertSame((int) $this->owner->id, (int) $this->facts()['updated_by']);

        // An echo signs nothing; and with only people who may edit among the typists, the newest of them writes.
        $col = $this->column();
        $this->store([$v, $e], $col, sha1($col), ['typists' => [$v]])->assertOk();
        $this->store([$v, $e], $col . 'y', sha1($col), ['typists' => [$e]])->assertOk();
        $this->assertSame($e, (int) $this->facts()['updated_by']);
    }

    public function test_head_says_on_request_whether_the_actor_may_still_edit(): void
    {
        foreach (['note', 'task'] as $doc) {
            $ask = fn ($who) => $this->internal('head', ['doc' => $doc, 'id' => $this->idOf($doc), 'actor' => (int) $who->id, 'rights' => true]);

            $ask($this->editor)->assertOk()->assertJsonPath('can_edit', true);
            $ask($this->viewer)->assertOk()->assertJsonPath('can_edit', false); // sees it: Node lets them in read-only
            $ask($this->outsider)->assertNotFound();
            $this->poll($this->editor, null, $doc)->assertOk()->assertJsonMissingPath('can_edit'); // the 5 s poll does not pay for it
        }
    }

    public function test_a_body_or_a_state_past_the_room_limits_is_refused_too_large(): void
    {
        $col = $this->column();
        config(['collab.max_bytes' => mb_strlen($col) + 2]);

        $this->store([$this->editor->id], $col . 'ééé', sha1($col))->assertStatus(413)->assertExactJson(['reason' => 'too_large']);
        $this->assertSame($col, $this->column());

        // Four state bytes (CollabTestCase::store), eight in base64.
        config(['collab.max_state_bytes' => 3]);
        $this->store([$this->editor->id], null, sha1($col), ['seed' => true])->assertStatus(413);
        $this->store([$this->editor->id], $col . 'é', sha1($col))->assertStatus(413);
        $this->assertSame(0, DB::table('collab_docs')->count());

        config(['collab.max_state_bytes' => 4]);
        $this->store([$this->editor->id], $col . 'éé', sha1($col))->assertOk();
        $this->assertSame($col . 'éé', $this->column());
    }
}
