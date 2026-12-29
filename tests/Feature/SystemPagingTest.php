<?php

namespace Tests\Feature;

use App\Models\User;
use App\Services\OrphanedWorkspaces;
use App\Services\System\Pager;
use App\Services\TenantProvisioner;
use App\Support\Tenancy\TenantContext;
use Illuminate\Support\Facades\DB;
use Illuminate\Testing\TestResponse;
use Inertia\Testing\AssertableInertia;
use Tests\TestCase;

/**
 * The system section's lists are pages now, not caps.
 *
 * ⚠️ FOUR LISTS CITED A RULE THAT WAS TRUE OF A FIFTH. `WorkspacePicker::LIMIT`
 * says "a cap, not a page: the search box beside it is the answer to a list
 * that is too long, and paging would be a second way to walk every customer's
 * address one screen at a time" — which holds for a typeahead and holds for
 * nothing else: a superadmin who can search this data can already reach every
 * row of it, so the cap withheld nothing and merely made the fifty-first
 * account, board, workspace and failed job unreachable through the product.
 *
 * ⚠️ AND THE ORDER HAD TO BECOME TOTAL BEFORE ANY OF IT WAS SAFE. An ORDER BY
 * that does not uniquely determine the sequence is harmless on one capped
 * screen and, once paged, is how a row appears twice while another never
 * appears at all — so the tie-breaks these tests pin are load-bearing.
 */
class SystemPagingTest extends TestCase
{
    protected function setUp(): void
    {
        parent::setUp();

        DB::connection('pgsql_provisioning')->table('users')->insert([
            ['id' => 971, 'name' => 'Root', 'email' => 'root@paging.test', 'password' => 'x', 'is_superadmin' => true, 'full_name' => 'Root'],
        ]);
    }

    /** The arithmetic, before any page draws it. */
    public function test_the_pager_answers_which_rows_it_is_showing(): void
    {
        $first = Pager::from('1', 340);

        $this->assertSame(0, $first->offset());
        $this->assertSame(1, $first->first());
        $this->assertSame(50, $first->last());
        $this->assertFalse($first->hasPrevious());
        $this->assertTrue($first->hasNext());

        $third = Pager::from('3', 340);

        $this->assertSame(100, $third->offset());
        $this->assertSame(101, $third->first());
        $this->assertSame(150, $third->last());
        $this->assertTrue($third->hasPrevious());
        $this->assertTrue($third->hasNext());

        $last = Pager::from('7', 340);

        $this->assertSame(301, $last->first());
        $this->assertSame(340, $last->last(), 'the last page is short and says so');
        $this->assertFalse($last->hasNext());
    }

    /**
     * ⚠️ GUARDED RATHER THAN CAST. `?page[]=` hands `query()` an array, and
     * `(int)` on one is 1 plus a warning — which would serve page one for ever
     * while looking like it had honoured the request.
     */
    public function test_a_page_that_is_not_a_number_is_the_first_one(): void
    {
        foreach ([['2'], 'two', '', null, '-4', '2.5'] as $asked) {
            $this->assertSame(1, Pager::from($asked, 100)->page, var_export($asked, true));
        }
    }

    /**
     * ⚠️ AN OUT-OF-RANGE PAGE IS AN EMPTY PAGE YOU CAN WALK BACK FROM. Two of
     * these lists learn their total from a window function computed WITH the
     * rows, so the page cannot be clamped before the query runs; silently
     * redirecting to page one would lose a bookmark the moment a row was
     * deleted.
     */
    public function test_a_page_past_the_end_can_still_be_walked_back_from(): void
    {
        $past = Pager::from('99', 60);

        $this->assertTrue($past->hasPrevious());
        $this->assertFalse($past->hasNext());
    }

    /** A list that fits on one page draws no control at all. */
    public function test_one_page_needs_no_pager(): void
    {
        $this->assertFalse(Pager::from('1', 12)->needed());
        $this->assertTrue(Pager::from('1', 51)->needed());
    }

    /**
     * ⚠️ THE FILTERS TRAVEL WITH THE PAGE, AND THE ADDRESS DOES NOT COME FROM
     * THE REQUEST. The path is the view's own literal — these pages carry
     * buttons that erase accounts and wind up companies, and a destination read
     * out of a query string is the open redirect this section states the rule
     * about twice already.
     */
    public function test_a_link_carries_the_search_and_drops_the_empties(): void
    {
        $pager = Pager::from('2', 300);

        $this->assertSame(
            '/system/users?q=acme&page=3',
            $pager->url('/system/users', ['q' => 'acme'], 3)
        );

        $this->assertSame(
            '/system/users?q=acme',
            $pager->url('/system/users', ['q' => 'acme', 'tier' => null], 1),
            'page one is the bare address, and an empty filter is not carried'
        );
    }

    /**
     * The `/system/users` page's `people` emails, in order, and its `pager`
     * prop — read once instead of twice, the way both tests below need it.
     *
     * ⚠️ THE PAGE IS REACT NOW, SO `assertSee` PROVES NOTHING HERE. An Inertia
     * response is a root `<div>` carrying the props as escaped JSON, and an
     * address or an email that used to be an `assertSee` target keeps
     * appearing there whether the list draws it or not — worse, a row cut by
     * paging is simply absent from the prop, which `assertDontSee` cannot
     * distinguish from "drawn, just not matched by this string". Reading the
     * props is the only assertion that means what the old ones meant. See
     * dev-docs/2026-09-05-pijuapp-react-frontend.md §7 and
     * tests/Tasks/TaskTrashTest.php's own `listed()`/`prop()` helpers.
     *
     * @return array{0: array<int, string>, 1: array<string, mixed>}
     */
    private function usersPage(TestResponse $response): array
    {
        $emails = [];
        $pager = [];

        $response->assertInertia(function (AssertableInertia $page) use (&$emails, &$pager): void {
            $page->component('System/Users');

            foreach ((array) $page->toArray()['props']['people'] as $row) {
                $emails[] = (string) $row['email'];
            }

            $pager = (array) $page->toArray()['props']['pager'];
        });

        return [$emails, $pager];
    }

    /**
     * The users list, end to end: two pages, no overlap, and the second one
     * reachable from the first.
     */
    public function test_the_users_page_walks_past_the_first_fifty(): void
    {
        $rows = [];

        foreach (range(1, Pager::PER_PAGE + 10) as $n) {
            $rows[] = [
                'id' => 3000 + $n,
                'name' => 'Person ' . $n,
                'email' => sprintf('p%03d@paging.test', $n),
                'password' => 'x',
                'is_superadmin' => false,
                'full_name' => 'Person ' . $n,
            ];
        }

        DB::connection('pgsql_provisioning')->table('users')->insert($rows);

        [$firstEmails, $firstPager] = $this->usersPage(
            $this->actingAs(User::find(971))->get('/system/users')->assertOk()
        );

        $this->assertTrue($firstPager['hasNext']);
        $this->assertSame('/system/users?page=2', $firstPager['nextUrl']);

        [$secondEmails] = $this->usersPage(
            $this->actingAs(User::find(971))->get('/system/users?page=2')->assertOk()
        );

        // ⚠️ NO OVERLAP AND NOTHING MISSED. The list is ordered by id, and the
        // superadmin doing the reading has the lowest one — so page one is
        // them plus p001..p049, and p050 is the first row of page two.
        $this->assertContains('p001@paging.test', $firstEmails);
        $this->assertNotContains('p050@paging.test', $firstEmails);

        $this->assertContains('p050@paging.test', $secondEmails);
        $this->assertContains('p060@paging.test', $secondEmails);
        $this->assertNotContains('p001@paging.test', $secondEmails);
    }

    /** And the search travels with the page rather than being dropped by it. */
    public function test_a_search_survives_the_walk(): void
    {
        [$emails] = $this->usersPage(
            $this->actingAs(User::find(971))->get('/system/users?q=root')->assertOk()
        );

        $this->assertContains('root@paging.test', $emails);
    }

    /**
     * ⚠️ THE ORPHAN LISTS COUNT AND FETCH IN ONE STATEMENT, so their pager is
     * built before the query and completed after it. This is the path that
     * would silently show page one for ever if that second half were dropped.
     */
    public function test_the_orphaned_workspaces_list_pages(): void
    {
        $provisioner = new TenantProvisioner();

        foreach (range(1, Pager::PER_PAGE + 5) as $n) {
            $tenant = $provisioner->workspace(sprintf('Ghost %03d', $n), ownerId: 971);
            $this->emptyIt($tenant);
        }

        $all = app(OrphanedWorkspaces::class);

        $page1 = $all->all('', 0);
        $page2 = $all->all('', Pager::PER_PAGE);

        // ⚠️ MEASURED, NOT ASSUMED. The fixture makes 55 empty workspaces and
        // the suite's own seed may leave others behind; what this test is about
        // is that the two pages together are the whole list exactly once.
        $matched = $page1['matched'];

        $this->assertGreaterThanOrEqual(Pager::PER_PAGE + 5, $matched);
        $this->assertCount(Pager::PER_PAGE, $page1['rows']);
        $this->assertCount(min(Pager::PER_PAGE, $matched - Pager::PER_PAGE), $page2['rows']);

        $ids = array_merge(array_column($page1['rows'], 'id'), array_column($page2['rows'], 'id'));

        $this->assertSame($ids, array_unique($ids), 'a paged list may not repeat a row');
        $this->assertCount(min($matched, 2 * Pager::PER_PAGE), $ids, 'nor skip one');

        $this->actingAs(User::find(971))
            ->get('/system/workspaces?page=2')
            ->assertOk()
            ->assertInertia(fn (AssertableInertia $page) => $page
                ->component('System/Workspaces')
                ->where('pager.hasPrevious', true));
    }

    /**
     * Take everybody out of a workspace, on the application connection — the
     * provisioning role holds no DELETE on `tenant_users`.
     *
     * @param int $tenantId
     * @return void
     */
    private function emptyIt(int $tenantId): void
    {
        TenantContext::apply([$tenantId], $tenantId);
        DB::table('tenant_users')->where('tenant_id', $tenantId)->delete();
        TenantContext::clear();
    }
}
