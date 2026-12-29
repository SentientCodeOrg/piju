<?php

namespace Tests\Feature;

use App\Services\Invitations;
use App\Services\TenantProvisioner;
use App\Support\Tenancy\TenantContext;
use Illuminate\Support\Facades\DB;
use Tests\TestCase;

/**
 * A workspace named `<!--<script` — plan §3.4/§3.9's concrete case for the
 * hole no PHP flag can reach on its own, and §6's own required test.
 *
 * ⚠️ THE SSR-OFF HALF ONLY. `inertia-auth.blade.php`'s hand-written fallback
 * pair carries all four `JSON_HEX_*` flags, and the default test environment
 * runs with SSR switched off (`INERTIA_SSR_ENABLED=false`, `phpunit.xml`,
 * step 0a's own report), so an ordinary `$this->get(...)` here exercises
 * exactly that branch. The SSR-ON half — `ssr.tsx`'s own rewrite of
 * `buildSSRBody`'s script text, replacing `<`/`>`/`&` with the same
 * six-character unicode escapes PHP's flags emit — is a **vitest** test 0a
 * wrote (`resources/js/__tests__/ssr.test.tsx`, per its own report); nothing
 * in this PHPUnit suite can render through Node, so it is named here rather
 * than duplicated.
 *
 * ⚠️ `/join/{token}` IS THE CONCRETE CASE THE PLAN NAMES, NOT AN INVENTED
 * ONE. `old('email')` is only ever echoed back to its own author; a
 * workspace's name on this page is read by a STRANGER, and somebody ELSE —
 * an admin who named their workspace — typed it. §3.9: "a stranger reads it
 * on `/join/{token}` and somebody else typed it."
 *
 * ⚠️ THE CLAIM IS ABOUT THE SERIALISED TEXT, NOT THE DECODED VALUE. `JSON_
 * HEX_TAG` etc. change how `<`/`>`/`&`/`'`/`"` are WRITTEN, never what
 * `json_decode()` reads back — so the test extracts the raw `<script data-
 * page="app" …>…</script>` substring and asserts it carries no literal `<`,
 * then decodes it separately to prove the round trip still reads the exact
 * hostile string. Proving only the decoded value would miss the bug
 * entirely: `json_encode()` with no flags at all decodes back to the same
 * string too.
 */
class TheScriptDataIsEscapedOnBothPathsTest extends TestCase
{
    private const NAME = '<!--<script';

    public function test_a_hostile_workspace_name_carries_no_literal_angle_bracket_in_the_page_json(): void
    {
        $ownerId = DB::connection('pgsql_provisioning')->table('users')->insertGetId([
            'name' => 'Org Owner',
            'full_name' => 'Org Owner',
            'email' => 'owner@piju.test',
            'password_hash' => 'x',
            'is_active' => true,
            'email_verified_at' => now(),
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        $tenant = (new TenantProvisioner())->workspace(self::NAME, ownerId: $ownerId);

        TenantContext::apply([$tenant], $tenant);
        $token = app(Invitations::class)->create($tenant, $ownerId, 'member', 'guest@piju.test');

        $html = (string) $this->get('/join/' . $token)->assertOk()->getContent();

        $matched = preg_match(
            '#<script data-page="app" type="application/json">(.*?)</script>#s',
            $html,
            $found
        );

        $this->assertSame(1, $matched, 'the hand-written page-JSON script tag was not found in the response');

        $json = $found[1];

        // ⚠️ THE WHOLE POINT. `<!--` in script data enters *script data
        // escaped*, and a following `<script` *script data double escaped* —
        // after which the document's own `</script>` closes nothing. No
        // literal `<` anywhere in this substring is what keeps that from
        // ever starting.
        $this->assertStringNotContainsString('<', $json, 'the page JSON must carry no literal < — JSON_HEX_TAG failed to fire');

        $page = json_decode($json, true, flags: JSON_THROW_ON_ERROR);

        $this->assertSame('Auth/Join', $page['component']);
        // The round trip: the decoded sentence still names the hostile
        // workspace, byte for byte — proving the escaping happened on the
        // WRITE side and not by mangling or dropping the name.
        $this->assertStringContainsString(self::NAME, (string) $page['props']['lead']);
    }
}
