<?php

namespace Tests\Tasks;

use App\Support\Tenancy\TenantContext;
use Illuminate\Support\Facades\DB;

/**
 * The collaboration server's internal door (collaborative-editing plan §5.2): the secret,
 * forwarded headers, the raw body, 503 when unset, and the tenant from the row; and `load`.
 */
final class CollabInternalTest extends CollabTestCase
{
    public function test_the_internal_door_wants_the_secret_and_refuses_anything_a_proxy_stamped(): void
    {
        $body = ['doc' => 'note', 'id' => (int) $this->note->id, 'actor' => (int) $this->owner->id, 'schema' => 1];

        $this->internal('load', $body)->assertOk();
        $this->internal('load', $body, [], false)->assertForbidden();
        $this->internal('load', $body, ['X-Collab-Secret' => 'nope'])->assertForbidden();
        $this->internal('load', $body, ['X-Collab-Secret' => 'ticket-secret'])->assertForbidden();

        foreach (['X-Forwarded-For' => '203.0.113.9', 'X-Real-Ip' => '203.0.113.9', 'Forwarded' => 'for=203.0.113.9', 'X-Forwarded-Host' => 'web.piju.app'] as $h => $v) {
            $this->assertSame(403, $this->internal('load', $body, [$h => $v])->status(), $h);
        }

        foreach (['load', 'store', 'head'] as $verb) {
            $this->assertSame(403, $this->internal($verb, $body, ['X-Forwarded-For' => '10.0.0.1'])->status(), $verb);
        }

        config(['collab.internal_secret' => '']);
        $this->internal('load', $body)->assertStatus(503); // unset means closed, never open
    }

    public function test_the_tenant_comes_from_the_row_through_the_named_actor_never_from_the_request(): void
    {
        $mine = ['doc' => 'note', 'id' => (int) $this->note->id, 'actor' => (int) $this->owner->id, 'schema' => 1];

        $this->internal('load', $mine)->assertOk();
        $this->internal('load', ['actor' => (int) $this->outsider->id] + $mine)->assertNotFound();
        $this->internal('load', ['id' => (int) $this->foreignNote->id] + $mine)->assertNotFound();
        $this->internal('load', ['actor' => 999999] + $mine)->assertNotFound();
        $this->internal('load', ['doc' => 'task', 'id' => (int) $this->task->id, 'actor' => (int) $this->outsider->id] + $mine)->assertNotFound();
        // A tenant parameter is not a thing: an extra one changes nothing.
        $this->internal('load', ['tenant_id' => $this->otherTenant, 'tenant' => $this->otherTenant] + $mine)->assertOk();
        $this->internal('load', ['tenant_id' => self::TENANT, 'id' => (int) $this->foreignNote->id] + $mine)->assertNotFound();

        // And the request's own context is exactly what it was.
        $before = TenantContext::current();
        $this->internal('load', $mine);
        $this->assertSame($before, TenantContext::current());
    }

    public function test_load_answers_the_column_its_sha_and_no_state_before_the_first_store(): void
    {
        $r = $this->load($this->viewer)->assertOk();

        $this->assertSame(['id' => null, 'markdown' => "# Rota\n\nalpha\n", 'sha' => sha1("# Rota\n\nalpha\n"), 'state' => null, 'state_sha' => null], $r->json());
        $this->assertSame("- [ ] one\n- [ ] two", $this->load($this->viewer, 'task')->assertOk()->json('markdown'));
        $this->assertSame(0, DB::table('collab_docs')->count(), 'opening writes no state row by itself');
    }

    public function test_load_answers_the_state_and_deletes_one_of_another_schema(): void
    {
        $col = $this->column();
        $id = $this->store([$this->owner->id], null, sha1($col), ['seed' => true])->assertOk()->json('id');

        $r = $this->load($this->owner)->assertOk();
        $this->assertSame([$id, base64_encode("\x01\x02\x00\x03"), sha1($col)], [$r->json('id'), $r->json('state'), $r->json('state_sha')]);

        $this->assertNull($this->load($this->owner, extra: ['schema' => 2])->assertOk()->json('state'));
        $this->assertSame(0, DB::table('collab_docs')->count(), 'a schema bump breaks the lineage');
    }

    public function test_load_refuses_a_binned_doc_an_oversized_one_and_any_while_switched_off(): void
    {
        config(['collab.max_bytes' => 10]);
        $this->load($this->owner)->assertStatus(413)->assertExactJson(['reason' => 'too_large']);
        config(['collab.max_bytes' => 100000]);

        $this->switches('prose', 'off');
        $this->load($this->owner)->assertStatus(423)->assertExactJson(['reason' => 'off']);
        $this->assertTrue($this->poll($this->owner, sha1($this->column()))->assertOk()->json('off'), 'a poll tells Node to drain');
        $this->switches('prose', 'on');
        $this->assertNull($this->poll($this->owner, sha1($this->column()))->json('off'));

        $this->tasks->delete($this->task, (int) $this->owner->id);
        $this->home();
        $this->load($this->owner, 'task')->assertStatus(410)->assertExactJson(['reason' => 'gone']);
    }

    public function test_the_markdown_reaches_the_compare_and_set_byte_for_byte(): void
    {
        // TrimStrings / ConvertEmptyStringsToNull would turn "x\n\n" into "x" and "" into null.
        $col = $this->column();
        $this->store([$this->owner->id], "tail  \n\n", sha1($col))->assertOk();
        $this->assertSame("tail  \n\n", $this->column());

        $this->store([$this->owner->id], '', sha1("tail  \n\n"))->assertOk();
        $this->assertSame('', $this->column());
    }
}
