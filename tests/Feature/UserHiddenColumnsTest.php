<?php

namespace Tests\Feature;

use App\Models\User;
use Illuminate\Support\Facades\DB;
use Tests\TestCase;

/**
 * `User::$hidden` — braces as well as belt for
 * dev-docs/2026-09-05-react-settings-dialog.md §3.4: no `show()` should ever
 * hand a whole `User` row to `Inertia::render()`/`response()->json()`, and
 * this is what stops one that does from shipping `password`/`remember_token`
 * into `<script data-page>` and `history.state`.
 */
final class UserHiddenColumnsTest extends TestCase
{
    public function test_toArray_carries_none_of_the_three_columns_a_page_prop_must_never_see(): void
    {
        $id = (int) DB::connection('pgsql_provisioning')->table('users')->insertGetId([
            'name' => 'hidden-columns',
            'email' => 'hidden-columns@example.test',
            'password' => 'a-framework-password-hash',
            'password_hash' => 'the-real-password-hash',
            'remember_token' => 'a-remember-token',
            'full_name' => 'Hidden Columns',
        ]);

        $array = User::findOrFail($id)->toArray();

        $this->assertArrayNotHasKey('password', $array);
        $this->assertArrayNotHasKey('remember_token', $array);
        $this->assertArrayNotHasKey('password_hash', $array);
    }
}
