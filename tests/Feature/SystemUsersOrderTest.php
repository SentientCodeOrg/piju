<?php

namespace Tests\Feature;

use App\Models\User;
use Illuminate\Support\Facades\DB;
use Illuminate\Testing\TestResponse;
use Inertia\Testing\AssertableInertia;
use Tests\TestCase;

/**
 * System › Users can be ordered by any of its headings.
 *
 * ⚠️ THE LIST HAD ONE ORDER AND NO WAY TO ASK FOR ANOTHER — id, ascending,
 * which is registration order and answers nothing a superadmin opens this page
 * to ask ("who signed up last week", "who has never signed in", "who is
 * suspended"). Search narrowed the list; nothing sorted it.
 *
 * ⚠️ NO SORT IS STILL THE ID ORDER, and that is deliberate: the paging tests
 * next door pin page one against page two on it, and a default that changed
 * under them would be a different bookmark for every reader.
 *
 * ⚠️ WHAT IS ASSERTED IS THE PROPS, NOT THE MARKUP. The page is React: an
 * Inertia response carries every row as escaped JSON in one `<div>`, so
 * `assertSee` on a name passes whether the row is first, last or cut by the
 * pager. See `SystemPagingTest::usersPage()` on the same point.
 */
class SystemUsersOrderTest extends TestCase
{
    protected function setUp(): void
    {
        parent::setUp();

        // ⚠️ THE PROVISIONING CONNECTION, because the request one holds no
        // INSERT on `users` — the rule the signup path states.
        DB::connection('pgsql_provisioning')->table('users')->insert([
            [
                'id' => 981, 'name' => 'Root', 'full_name' => 'Root', 'email' => 'root@order.test',
                'password' => 'x', 'is_superadmin' => true, 'is_active' => true,
                'email_verified_at' => '2026-01-01 09:00:00+00',
                'created_at' => '2026-01-01 09:00:00+00', 'last_login_at' => '2026-09-01 09:00:00+00',
            ],
            [
                'id' => 982, 'name' => 'zoe', 'full_name' => 'Zoe Adams', 'email' => 'aaa@order.test',
                'password' => 'x', 'is_superadmin' => false, 'is_active' => true,
                'email_verified_at' => '2026-03-03 09:00:00+00',
                'created_at' => '2026-03-03 09:00:00+00', 'last_login_at' => null,
            ],
            [
                'id' => 983, 'name' => 'adam', 'full_name' => 'Adam Zephyr', 'email' => 'zzz@order.test',
                'password' => 'x', 'is_superadmin' => false, 'is_active' => false,
                'email_verified_at' => '2026-02-02 09:00:00+00',
                'created_at' => '2026-02-02 09:00:00+00', 'last_login_at' => '2026-08-08 09:00:00+00',
            ],
        ]);
    }

    /**
     * The page's people, in the order it drew them, by email.
     *
     * @param TestResponse $response
     * @return array<int, string>
     */
    private function order(TestResponse $response): array
    {
        $emails = [];

        $response->assertInertia(function (AssertableInertia $page) use (&$emails): void {
            /** @var array<int, array<string, mixed>> $people */
            $people = $page->toArray()['props']['people'];

            foreach ($people as $person) {
                $emails[] = (string) $person['email'];
            }
        });

        return $emails;
    }

    /** @param string $query @return TestResponse */
    private function visit(string $query = ''): TestResponse
    {
        return $this->actingAs(User::find(981))->get('/system/users' . $query)->assertOk();
    }

    /** With nothing asked for, the order is what it always was. */
    public function test_no_sort_is_the_id_order(): void
    {
        $this->assertSame(
            ['root@order.test', 'aaa@order.test', 'zzz@order.test'],
            $this->order($this->visit())
        );
    }

    /** The name column reads the name shown on screen, not the username under it. */
    public function test_the_person_column_sorts_by_the_name_the_row_prints(): void
    {
        $this->assertSame(
            ['zzz@order.test', 'root@order.test', 'aaa@order.test'],
            $this->order($this->visit('?sort=name&dir=asc')),
            'Adam Zephyr, Root, Zoe Adams — full names, not "adam", "Root", "zoe"'
        );

        $this->assertSame(
            ['aaa@order.test', 'root@order.test', 'zzz@order.test'],
            $this->order($this->visit('?sort=name&dir=desc'))
        );
    }

    public function test_the_address_created_and_access_columns_sort_by_their_own_value(): void
    {
        $this->assertSame(
            ['aaa@order.test', 'root@order.test', 'zzz@order.test'],
            $this->order($this->visit('?sort=email&dir=asc'))
        );

        $this->assertSame(
            ['aaa@order.test', 'zzz@order.test', 'root@order.test'],
            $this->order($this->visit('?sort=created&dir=desc')),
            'newest registration first'
        );

        // ⚠️ ASCENDING PUTS THE SUSPENDED ACCOUNT ON TOP — `is_active` false
        // sorts first, and that row is the one somebody is looking for.
        $this->assertSame('zzz@order.test', $this->order($this->visit('?sort=state&dir=asc'))[0]);
    }

    /**
     * ⚠️ POSTGRES PUTS NULL FIRST DESCENDING. Without `nulls last`, "who has
     * signed in most recently" opens with every account that has never signed
     * in at all — which is the exact opposite of the question.
     */
    public function test_an_account_that_never_signed_in_sorts_last_either_way(): void
    {
        $newestFirst = $this->order($this->visit('?sort=last_login&dir=desc'));
        $oldestFirst = $this->order($this->visit('?sort=last_login&dir=asc'));

        $this->assertSame('aaa@order.test', end($newestFirst));
        $this->assertSame('aaa@order.test', end($oldestFirst));
    }

    /**
     * ⚠️ A COLUMN NOBODY NAMED IS NO SORT AT ALL. `?sort=` is looked up in the
     * controller's own map and never interpolated, so neither an unknown word
     * nor an array reaches the query — it stays the id order.
     */
    public function test_a_sort_nobody_offers_is_ignored_rather_than_run(): void
    {
        foreach (['?sort=password', '?sort=u.email;drop+table+users', '?sort[]=email', '?sort=1'] as $query) {
            $this->assertSame(
                ['root@order.test', 'aaa@order.test', 'zzz@order.test'],
                $this->order($this->visit($query)),
                $query
            );
        }
    }

    /** Every heading carries the request that re-sorts by it, and which way it reads now. */
    public function test_the_headings_carry_their_own_sort_urls(): void
    {
        $this->visit('?q=order&sort=created&dir=desc')->assertInertia(
            function (AssertableInertia $page): void {
                /** @var array<int, array<string, mixed>> $columns */
                $columns = $page->toArray()['props']['columns'];
                $by = [];

                foreach ($columns as $column) {
                    $by[(string) $column['key']] = $column;
                }

                $this->assertSame(
                    ['name', 'email', 'created', 'last_login', 'workspaces', 'tier', 'state'],
                    array_keys($by)
                );

                // The column in force says so, and flips on the next press.
                $this->assertSame('desc', $by['created']['sort']);
                $this->assertSame('/system/users?q=order&sort=created&dir=asc', $by['created']['sortUrl']);

                // Every other column is unsorted, and starts the way it reads
                // first — a name alphabetically, a count "who most".
                $this->assertNull($by['name']['sort']);
                $this->assertSame('/system/users?q=order&sort=name&dir=asc', $by['name']['sortUrl']);
                $this->assertSame('/system/users?q=order&sort=workspaces&dir=desc', $by['workspaces']['sortUrl']);

                // ⚠️ AND THE SEARCH TRAVELS. A sort that dropped `q` would
                // redraw the table under a list the reader had narrowed.
                foreach ($by as $column) {
                    $this->assertStringContainsString('q=order', (string) $column['sortUrl']);
                }
            }
        );
    }

    /**
     * ⚠️ THE SORT TRAVELS WITH THE PAGE TOO. Without it, "next" on a list
     * ordered by last sign-in served page two of the id order — the same rows
     * the reader had already been shown, in a different order.
     */
    public function test_the_pager_carries_the_sort(): void
    {
        $rows = [];

        for ($index = 1; $index <= 60; $index++) {
            $rows[] = [
                'id' => 1000 + $index,
                'name' => 'p' . $index,
                'full_name' => 'Person ' . $index,
                'email' => sprintf('p%03d@order.test', $index),
                'password' => 'x',
            ];
        }

        DB::connection('pgsql_provisioning')->table('users')->insert($rows);

        $this->visit('?sort=email&dir=asc')->assertInertia(function (AssertableInertia $page): void {
            $pager = $page->toArray()['props']['pager'];

            $this->assertTrue($pager['hasNext']);
            $this->assertSame('/system/users?sort=email&dir=asc&page=2', $pager['nextUrl']);
        });

        // And with no sort asked for, neither key is carried at all.
        $this->visit()->assertInertia(function (AssertableInertia $page): void {
            $this->assertSame('/system/users?page=2', $page->toArray()['props']['pager']['nextUrl']);
        });
    }

    /**
     * ⚠️ THE TIER IS NOT A COLUMN ON `users` — it is the best plan among every
     * workspace the person is in, which the cell prints from a per-page query
     * and the SORT has to compute in SQL. The two rankings must agree, or the
     * chip would say Max while the row sat among the Individuals: this pins
     * them against each other.
     */
    public function test_the_tier_column_sorts_by_the_best_plan_the_person_holds(): void
    {
        $plans = ['individual', 'plus', 'max'];
        $tenant = 4400;

        foreach ([982 => 'individual', 983 => 'max'] as $user => $plan) {
            $tenant++;

            DB::connection('pgsql_provisioning')->table('tenants')->insert([
                'id' => $tenant,
                'name' => 'Order Co ' . $tenant,
                'plan' => $plan,
                'max_teams' => 5,
                'max_admins' => 5,
                'created_at' => now(),
                'updated_at' => now(),
            ]);

            DB::connection('pgsql_provisioning')->table('tenant_users')->insert([
                'tenant_id' => $tenant,
                'user_id' => $user,
                'role' => 'admin',
                'created_at' => now(),
                'updated_at' => now(),
            ]);
        }

        $this->assertSame($plans, array_values(\App\Support\Tenancy\Plans::keys()), 'the ranking this sort is built on');

        // Highest plan first, and the superadmin — who is in no workspace at
        // all, so has no tier — last either way.
        $this->assertSame(
            ['zzz@order.test', 'aaa@order.test', 'root@order.test'],
            $this->order($this->visit('?sort=tier&dir=desc'))
        );

        $this->assertSame(
            ['aaa@order.test', 'zzz@order.test', 'root@order.test'],
            $this->order($this->visit('?sort=tier&dir=asc'))
        );
    }
}
