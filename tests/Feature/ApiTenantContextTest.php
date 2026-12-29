<?php

namespace Tests\Feature;

use App\Http\Middleware\SetApiTenantContext;
use App\Models\User;
use App\Services\TenantProvisioner;
use App\Support\Tenancy\TenantContext;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Route;
use Tests\TestCase;

/**
 * The API carries a tenant context, and says which one it used.
 *
 * ⚠️ THE BUG THIS PINS ANSWERED 200 WITH AN EMPTY LIST. `SetTenantContext` is
 * appended to the **web** group and reads the session; `routes/api.php` is the
 * stateless `api` group, which has none. So an authenticated token holder
 * reached a controller with no `app.tenant_ids` set, FORCE row-level security
 * filtered every query to nothing, and the response was indistinguishable from
 * a workspace that genuinely has no rows yet. Nothing errored and nothing
 * was logged.
 *
 * ⚠️ SO EVERY ASSERTION HERE IS ABOUT ROWS, NOT ABOUT THE VARIABLE. Checking
 * `current_setting('app.tenant_ids')` would pass against a middleware that set
 * it too late to matter — after route-model binding, or after the controller
 * had already read. The probe routes below read a REAL protected table through
 * the ordinary application connection, which is the only thing that proves the
 * context was in place when it counted.
 */
class ApiTenantContextTest extends TestCase
{
    private int $orgOne;
    private int $orgTwo;
    private int $strangerOrg;
    private User $user;

    protected function setUp(): void
    {
        parent::setUp();

        DB::connection('pgsql_provisioning')->table('users')->insert([
            ['id' => 7, 'name' => 'Member Of Two', 'email' => 'two@example.test', 'password' => 'x'],
            ['id' => 9, 'name' => 'Stranger', 'email' => 'stranger@example.test', 'password' => 'x'],
        ]);

        $provisioner = new TenantProvisioner();
        $this->orgOne = $provisioner->workspace('Org One', ownerId: 7);
        $this->orgTwo = $provisioner->workspace('Org Two', ownerId: 7);
        $this->strangerOrg = $provisioner->workspace('Org Three', ownerId: 9);

        // One label per workspace, so "which rows came back" is the whole
        // answer and needs no counting.
        foreach ([$this->orgOne => 'one', $this->orgTwo => 'two', $this->strangerOrg => 'three'] as $tenant => $name) {
            TenantContext::apply([$tenant], $tenant);
            DB::table('labels')->insert(['tenant_id' => $tenant, 'name' => $name]);
        }

        $this->user = User::findOrFail(7);

        $this->probeRoutes();
    }

    /**
     * Two routes: one in the api group alone, one behind the token guard.
     *
     * ⚠️ THE UNGUARDED ONE IS NOT A SHORTCUT. It is how the guest case can be
     * observed at all — a request with no token on the guarded route is
     * answered 401 by the guard, which proves nothing about whether the
     * connection was left holding the last caller's workspace.
     *
     * @return void
     */
    private function probeRoutes(): void
    {
        Route::middleware('api')->get('/api/_probe/open', fn () => response()->json([
            'labels' => DB::table('labels')->orderBy('name')->pluck('name')->all(),
            'context' => TenantContext::current(),
        ]));

        Route::middleware(['api', 'auth:sanctum'])->get('/api/_probe/guarded', fn () => response()->json([
            'labels' => DB::table('labels')->orderBy('name')->pluck('name')->all(),
        ]));

        // ⚠️ INSERTS WITHOUT NAMING A TENANT, WHICH IS THE POINT. The column
        // defaults to `app.tenant_id` and the INSERT policy refuses anything
        // else, so where the row lands IS the active tenant, read back rather
        // than asserted from the variable.
        Route::middleware('api')->post('/api/_probe/label', function () {
            DB::table('labels')->insert(['name' => 'written']);

            return response()->json([
                'landed_in' => (int) DB::table('labels')->where('name', 'written')->value('tenant_id'),
            ]);
        });
    }

    /**
     * @param string|null $tenantHeader
     * @return \Illuminate\Testing\TestResponse
     */
    private function asToken(?string $tenantHeader = null, string $path = '/api/_probe/open')
    {
        return $this->getJson($path, $this->tokenHeaders($tenantHeader));
    }

    /**
     * @param string|null $tenantHeader
     * @return array<string,string>
     */
    private function tokenHeaders(?string $tenantHeader = null): array
    {
        $headers = ['Authorization' => 'Bearer ' . $this->user->createToken('probe')->plainTextToken];

        if ($tenantHeader !== null) {
            $headers[SetApiTenantContext::HEADER] = $tenantHeader;
        }

        return $headers;
    }

    // --- the bug itself ---

    public function test_a_token_holder_sees_their_workspaces_rather_than_an_empty_database(): void
    {
        // ⚠️ BOTH OF THEIRS, AND THAT IS THE MODEL RATHER THAN A LEAK: reads
        // span every tenant a person belongs to, and only WRITES land in the
        // active one. The SELECT policy is `tenant_id = ANY (ids)`.
        //
        // ⚠️ WHICH MATTERS DIRECTLY TO THE SYNC FEED. Row-level security alone
        // will NOT scope a feed to the workspace the caller named — it hands
        // back the union — so the feed has to narrow by the active tenant
        // itself. Discovered here, by this assertion being wrong first.
        $response = $this->asToken();

        $response->assertOk();
        $this->assertSame(['one', 'two'], $response->json('labels'));
        $this->assertNotContains('three', $response->json('labels'), "the stranger's workspace");
    }

    public function test_the_workspace_that_was_chosen_comes_back_on_the_response(): void
    {
        // A caller that named nothing has no other way to learn which of its
        // workspaces it is holding, and a sync client merging a feed into
        // the wrong local board cannot tell afterwards.
        $response = $this->asToken();

        $response->assertHeader(SetApiTenantContext::HEADER, (string) $this->orgOne);
    }

    public function test_the_guard_still_refuses_a_caller_with_no_token(): void
    {
        // Setting the context first must not have authenticated anybody.
        $this->getJson('/api/_probe/guarded')->assertStatus(401);
    }

    public function test_the_token_guard_and_the_context_compose(): void
    {
        $response = $this->asToken(null, '/api/_probe/guarded');

        $response->assertOk();
        $this->assertSame(['one', 'two'], $response->json('labels'));
    }

    public function test_a_first_party_session_caller_is_resolved_as_well(): void
    {
        // The sanctum guard falls back to the `web` guard, which is what makes
        // one middleware enough for both clients. A middleware written against
        // Auth::user() would pass THIS test and fail every token above.
        $response = $this->actingAs($this->user)->getJson('/api/_probe/open');

        $response->assertOk();
        $this->assertSame(['one', 'two'], $response->json('labels'));
    }

    // --- the choice is the caller's; the list is not ---

    public function test_the_header_chooses_which_workspace_a_write_lands_in(): void
    {
        // ⚠️ A WRITE, BECAUSE A READ CANNOT SHOW THIS. Reads span both of this
        // caller's workspaces whatever the header says, so asserting the
        // header's effect against a SELECT would pass against a middleware that
        // ignored it entirely.
        $response = $this->postJson('/api/_probe/label', [], $this->tokenHeaders((string) $this->orgTwo));

        $response->assertOk();
        $this->assertSame($this->orgTwo, $response->json('landed_in'));
        $response->assertHeader(SetApiTenantContext::HEADER, (string) $this->orgTwo);
    }

    public function test_a_write_with_no_header_lands_in_the_first_membership(): void
    {
        $response = $this->postJson('/api/_probe/label', [], $this->tokenHeaders());

        $response->assertOk();
        $this->assertSame($this->orgOne, $response->json('landed_in'));
    }

    public function test_a_tenant_the_caller_does_not_belong_to_is_refused_rather_than_substituted(): void
    {
        // ⚠️ REFUSED, NOT QUIETLY REPLACED WITH A LEGITIMATE ONE. Falling back
        // is right on the web, where the reader watches the UI switch. An API
        // caller told "here are some rows" would merge another workspace's
        // board into the one it asked for.
        $response = $this->asToken((string) $this->strangerOrg);

        $response->assertStatus(403);
        $this->assertNull($response->json('labels'));
        $this->assertSame(['ids' => [], 'active' => 0], TenantContext::current());
    }

    public function test_a_tenant_that_does_not_exist_gets_the_same_refusal(): void
    {
        // Identical to the previous answer, so the refusal cannot be used to
        // probe which workspace ids are real.
        $this->asToken('999999')->assertStatus(403);
    }

    public function test_a_nonsense_header_is_refused_rather_than_read_as_absent(): void
    {
        // Treating it as "said nothing" would fall back to the first membership
        // and answer with rows under a header the caller never sent.
        $this->asToken('not-a-number')->assertStatus(403);
    }

    public function test_the_refusal_is_a_sentence_and_not_its_own_lang_key(): void
    {
        // A missing __() key returns the key itself, which is truthy and
        // therefore invisible to every fallback.
        $this->assertSame(
            'That workspace is not one of yours.',
            $this->asToken('999999')->json('error')
        );

        foreach (['en', 'it', 'es'] as $locale) {
            $keys = require base_path('lang/' . $locale . '/http.php');
            $this->assertArrayHasKey('tenant_not_yours', $keys, $locale);
        }
    }

    // --- and nothing is inherited from the last caller ---

    public function test_a_guest_gets_an_empty_context_rather_than_the_previous_callers(): void
    {
        // The value is session-scoped on a connection PHP-FPM reuses, so a
        // request that merely skipped this middleware would answer with
        // whoever held the connection last. Left holding the stranger's
        // workspace on purpose.
        TenantContext::apply([$this->strangerOrg], $this->strangerOrg);

        $response = $this->getJson('/api/_probe/open');

        $response->assertOk();
        $this->assertSame([], $response->json('labels'));
        $this->assertSame(['ids' => [], 'active' => 0], TenantContext::current());
    }
}
