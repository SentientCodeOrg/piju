<?php

namespace Tests\Tasks;

use App\Services\Collab\CollabTicket;
use Illuminate\Support\Facades\DB;

/**
 * Room tickets (collaborative-editing plan §5.2, §5.8): claims, roles, the grant rule, refusals.
 */
final class CollabTicketTest extends CollabTestCase
{
    public function test_a_ticket_binds_doc_tenant_user_role_and_schema_and_lives_five_minutes(): void
    {
        $r = $this->ticket($this->editor)->assertOk()->assertHeader('Cache-Control', 'no-store, private');
        $claims = CollabTicket::verify($r->json('ticket'));

        $this->assertSame(['collab' => true, 'role' => 'rw', 'doc' => 'note.' . $this->note->id, 'schema' => 1], array_intersect_key($r->json(), array_flip(['collab', 'role', 'doc', 'schema'])));
        $this->assertSame(['u' => (int) $this->editor->id, 't' => self::TENANT, 'd' => 'note.' . $this->note->id, 'r' => 'rw', 's' => 1], array_diff_key($claims, ['e' => 1]));
        $this->assertEqualsWithDelta(time() + 300, $claims['e'], 3);
        // Where Node listens: APP_URL's host under /collab/, unless COLLAB_URL says otherwise.
        $this->assertSame(preg_replace('#^http#', 'ws', rtrim((string) config('app.url'), '/')) . '/collab/ws', $r->json('url'));
        config(['collab.url' => 'ws://127.0.0.1:13720']);
        $this->assertSame('ws://127.0.0.1:13720', $this->ticket($this->editor)->json('url'));

        $task = $this->ticket($this->editor, doc: 'task')->assertOk();
        $this->assertSame('task.' . $this->task->id, CollabTicket::verify($task->json('ticket'))['d']);
        $this->assertSame('task.' . $this->task->id, $this->ticket($this->editor, true, doc: 'task')->assertOk()->json('doc'));
    }

    public function test_the_schema_claim_is_the_clients_prose_schema(): void
    {
        preg_match('/export const PROSE_SCHEMA = (\d+);/', (string) file_get_contents(base_path('resources/js/web/proseEditor/schema.ts')), $m);

        $this->assertSame(CollabTicket::SCHEMA, (int) ($m[1] ?? -1), 'bump CollabTicket::SCHEMA with PROSE_SCHEMA');
    }

    public function test_the_role_is_read_from_the_space_on_web_and_api_and_a_read_only_token_never_writes(): void
    {
        $this->assertSame('ro', $this->ticket($this->viewer)->assertOk()->json('role'));
        $this->assertSame('ro', $this->ticket($this->viewer, true)->assertOk()->json('role'));
        $this->assertSame('ro', $this->ticket($this->viewer, doc: 'task')->assertOk()->json('role'));
        $this->assertSame('rw', $this->ticket($this->owner, true)->assertOk()->json('role'));
        $this->assertSame('ro', $this->ticket($this->owner, true, ['tasks:read'])->assertOk()->json('role'));
        $this->assertSame('ro', $this->ticket($this->owner, true, ['tasks:read'], 'task')->assertOk()->json('role'));
    }

    public function test_somebody_in_another_workspace_gets_no_ticket_for_this_doc_and_nobody_for_theirs(): void
    {
        $this->ticket($this->outsider)->assertNotFound();
        $this->ticket($this->outsider, true)->assertNotFound();
        $this->ticket($this->outsider, doc: 'task')->assertNotFound();
        $this->ticket($this->owner, false, id: (int) $this->foreignNote->id)->assertNotFound();
        $this->app['auth']->forgetGuards();
        $this->json('POST', '/api/v1/notes/' . $this->note->id . '/collab-ticket')->assertUnauthorized();
    }

    public function test_a_ticket_is_refused_when_tampered_forged_with_the_other_key_or_expired(): void
    {
        $good = CollabTicket::mint(1, 1, 'note.1', true)['ticket'];
        [$body, $mac] = explode('.', $good);
        $claims = json_decode(base64_decode(strtr($body, '-_', '+/')), true);
        $flipped = rtrim(strtr(base64_encode(json_encode(['r' => 'rw'] + $claims)), '+/', '-_'), '=') . '.' . $mac;

        $this->assertNotNull(CollabTicket::verify($good));
        $this->assertNull(CollabTicket::verify($flipped));
        $this->assertNull(CollabTicket::verify('garbage'));
        $this->assertNull(CollabTicket::verify(CollabTicket::mint(1, 1, 'note.1', false, -5)['ticket']));

        config(['collab.ticket_secret' => 'the-internal-secret-by-mistake']);
        $this->assertNull(CollabTicket::verify($good));
    }

    public function test_no_ticket_when_off_binned_too_large_or_on_the_old_engine(): void
    {
        $this->switches('prose', 'off');
        $this->ticket($this->editor)->assertOk()->assertExactJson(['collab' => false, 'reason' => 'off']);

        $this->switches('rich', 'on');
        $this->assertSame('cohort', $this->ticket($this->editor)->json('reason'));

        $this->switches('prose', 'on');
        config(['collab.max_bytes' => 10]);
        $this->assertSame('too_large', $this->ticket($this->editor)->json('reason'));
        $this->assertSame('too_large', $this->ticket($this->editor, doc: 'task')->json('reason'));
        config(['collab.max_bytes' => 100000]);

        $this->notes->delete($this->note, (int) $this->owner->id);
        $this->home();
        $this->assertSame('binned', $this->ticket($this->editor)->json('reason'));
    }

    public function test_the_limit_is_the_classic_body_cap_counted_in_characters(): void
    {
        config(['collab.max_bytes' => 10]);
        $this->notes->update($this->note, ['body' => str_repeat('é', 10)], (int) $this->owner->id); // 20 bytes
        $this->home();
        $this->assertTrue($this->ticket($this->editor)->json('collab'), 'exactly at the limit');

        $this->notes->update($this->note->fresh(), ['body' => str_repeat('é', 11)], (int) $this->owner->id);
        $this->home();
        $this->assertSame('too_large', $this->ticket($this->editor)->json('reason'));
        $this->load($this->owner)->assertStatus(413);
    }

    public function test_the_two_secrets_must_differ_or_both_doors_answer_503(): void
    {
        config(['collab.ticket_secret' => self::SECRET]);

        $this->ticket($this->editor)->assertStatus(503);
        $this->load($this->owner)->assertStatus(503);
    }

    public function test_superadmins_grants_a_superadmin_and_anyone_on_prose_joining_a_room_stored_in_the_last_three_minutes(): void
    {
        $this->switches('prose', 'superadmins');
        $this->assertSame('cohort', $this->ticket($this->editor)->json('reason'), 'an idle document pulls nobody in');

        $this->superadmin($this->owner);
        $this->assertTrue($this->ticket($this->owner)->json('collab'));

        $col = $this->column();
        $this->store([$this->owner->id], null, sha1($col), ['seed' => true])->assertOk();
        $this->assertTrue($this->ticket($this->editor)->json('collab'), 'a room stored a moment ago');

        $this->travel(181)->seconds();
        $this->assertSame('cohort', $this->ticket($this->editor)->json('reason'), 'a room last stored over three minutes ago');

        $this->switches('prose:superadmins', 'superadmins');
        $this->store([$this->owner->id], $col, sha1($col))->assertOk(); // an echo store: state only, refreshes the clock
        $this->assertSame('cohort', $this->ticket($this->editor)->json('reason'), 'the old engine never joins');
    }

    public function test_the_ticket_door_is_throttled_per_user(): void
    {
        for ($i = 0; $i < 60; $i++) {
            $this->ticket($this->editor)->assertOk();
        }

        $this->ticket($this->editor)->assertStatus(429);
        $this->ticket($this->owner)->assertOk();
        $this->assertSame(0, DB::table('collab_docs')->count(), 'a ticket writes nothing');
    }
}
