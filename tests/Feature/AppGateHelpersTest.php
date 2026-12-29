<?php

namespace Tests\Feature;

use App\Services\TaskAccessService;
use Illuminate\Support\Facades\DB;
use Tests\Concerns\BuildsTaskSchema;
use Tests\TestCase;

/**
 * The three globals the Blade layer gates every edit affordance on.
 *
 * ⚠️ WRITTEN BECAUSE THEIR ABSENCE WAS SILENT. Each call site reads
 * `function_exists('canEditApp') && canEditApp(...)`, a guard that lets a
 * partial render outside the host application — so when the extraction left
 * these behind, the answer was not an error but a permanent, unlogged `false`.
 * The quick-add button never drew; the personal space was missing from the
 * sidebar, the mobile bar and the settings modal. Every page still returned
 * 200, so the suite was as green over the broken state as over the fixed one.
 *
 * That is why the first test asserts they EXIST. It reads like a tautology and
 * is the only assertion here that would have failed before: a helper called
 * behind function_exists() has no other symptom.
 *
 * ⚠️ AND WHY THE REST ASSERT THE TRUE CASE. "A stranger is refused" passes just
 * as well when the function is missing, when it always says no, and when it is
 * right. Only the affirmative separates them.
 */
class AppGateHelpersTest extends TestCase
{
    use BuildsTaskSchema;

    /** THE ONE THAT WAS RED. Every other assertion here passed while broken. */
    public function test_the_gate_helpers_are_defined_at_all(): void
    {
        foreach (['canEditApp', 'canViewApp', 'isSuperadminUser'] as $fn) {
            $this->assertTrue(
                function_exists($fn),
                "{$fn}() is called behind a function_exists() guard, so its absence is a "
                . 'silent no rather than an error. Nothing else in this suite notices.'
            );
        }
    }

    // --------------------------------------------------------- the true case

    public function test_an_editor_may_edit(): void
    {
        $editor = $this->admin('editor');
        $this->actingAs($editor);
        app(TaskAccessService::class)->flush();

        $this->assertTrue(
            canEditApp(),
            'The quick-add button, the personal space and the mobile edit bar all hang off this.'
        );
        $this->assertTrue(canViewApp());
    }

    // -------------------------------------------------------- the false case

    // ⚠️ THERE USED TO BE A SECOND ONE HERE, and its disappearance is the
    // point of this change rather than a gap in it: "a key naming a module
    // this application does not have is refused" could only be written while
    // these helpers took a key. They take none now, so there is nothing left
    // to misname.

    public function test_nobody_signed_in_may_do_nothing(): void
    {
        $this->assertFalse(canEditApp());
        $this->assertFalse(canViewApp());
        $this->assertFalse(isSuperadminUser());
    }

    // ------------------------------------------------------------ superadmin

    /**
     * ⚠️ PLATFORM STAFF, NOT THE TENANT ROLE. It has to answer exactly what
     * EnsureSuperadmin reads, or a nav entry appears whose destination then
     * 403s — which is worse than never offering it.
     */
    public function test_superadmin_is_the_platform_flag_the_middleware_reads(): void
    {
        $ordinary = $this->admin('ordinary');
        $this->actingAs($ordinary);
        $this->assertFalse(isSuperadminUser(), 'a tenant member is not platform staff');

        $staff = $this->admin('staff');
        DB::table('users')->where('id', $staff->id)->update(['is_superadmin' => true]);
        $this->actingAs($staff->fresh());

        $this->assertTrue(isSuperadminUser());
    }
}
