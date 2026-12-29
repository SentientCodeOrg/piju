<?php

/**
 * Workspace Picker
 *
 * @package App\Services
 */

namespace App\Services;

use App\Support\Tenancy\Plans;
use App\Support\Tenancy\Reporting;
use Illuminate\Database\Query\Builder;
use Illuminate\Support\Facades\DB;

/**
 * Which workspace a system page is looking at, and how it is found.
 *
 * ⚠️ THIS EXISTS BECAUSE THE PICKER USED TO BE `SELECT name FROM tenants` WITH
 * NO BOUND, drawn as one `<option>` per row. That is fine while every tenant is
 * a workspace somebody signed up on purpose, and it stops being fine on the
 * day the product succeeds: **every registration creates a tenant** — its
 * personal one, {@see \App\Services\TenantProvisioner::personalTenantFor()} —
 * so the list is one row per USER, not one per customer. Ten thousand accounts
 * is a ten thousand option select rendered into every load of the page, and the
 * one workspace the reader wanted is somewhere in it.
 *
 * ⚠️ SO THE LIST IS FILTERED, SEARCHED AND CAPPED, and the cap is stated on the
 * page rather than hidden. {@see LIMIT} rows, ordered by name.
 *
 * ⚠️ AND THE TIER IS DERIVED FROM `personal_for_user_id`, NOT FROM `plan`, and
 * the two questions are genuinely different. `plan` is what the tenant is
 * BILLED at — free, team, workspace — and a personal tenant that upgrades is
 * still one person's own. `personal_for_user_id` is what it WAS created as: non
 * null means signup made it for exactly one human, null means somebody created
 * a workspace. "Single user or workspace" is the second question, so
 * this filters on the second column and shows the plan beside the answer.
 * There is deliberately still no `kind` column — see AGENTS.md's tenancy model.
 *
 * ⚠️ OVER THE REPORTING ROLE, like everything else in the system section. The
 * reader's own connection would offer the workspaces they happen to belong
 * to and call that the product.
 */
final class WorkspacePicker
{
    /**
     * How many workspaces the picker offers at once.
     *
     * ⚠️ A CAP, NOT A PAGE — AND THIS IS THE ONE PLACE THAT ARGUMENT SURVIVED.
     * It is a typeahead: a `<select>` narrowed by what somebody types, whose
     * caller re-asks as they type, and a Next button inside one is not a thing
     * any reader would look for. Somebody arriving here knows which workspace
     * they came to read about, so the answer to a long list is the box that is
     * already attached to it.
     *
     * ⚠️ FOUR OTHER LISTS USED TO CITE THIS DOCBLOCK AND SHOULD NOT HAVE.
     * /system/users, the two orphan lists and the AI spend table are TABLES,
     * not pickers, and the reason given here — that paging would be a second
     * way to walk every customer's name — does not hold for a reader who can
     * already search the same table by name, address or id. All four are paged
     * now; see {@see \App\Services\System\Pager}, which carries the reasoning.
     */
    public const LIMIT = 50;

    /** Every tenant, whatever plan it is on. */
    public const TIER_ALL = 'all';

    /**
     * The filter's values: every plan, and "all".
     *
     * ⚠️ IT FILTERS BY PLAN NOW, AND IT USED TO FILTER BY SHAPE — workspace,
     * personal, all. The shape is `personal_for_user_id`, which says how a
     * tenant was CREATED and nothing about what it is: this product's whole
     * tenancy model is that individual, team and workspace are the same
     * shape at three plan limits, so upgrading is a plan change rather than a
     * data migration. A personal tenant on Max is a company; the old filter
     * called it personal for ever, on the strength of how its owner
     * registered.
     *
     * ⚠️ AND THE PLAN IS WHAT THE PAGE IS ABOUT. It is the billing subject —
     * what the account pays, what its ceilings are — so "how many are on Plus"
     * is a question this screen exists to answer and the old filter could not.
     */
    public static function tiers(): array
    {
        return [self::TIER_ALL, ...Plans::keys()];
    }

    /**
     * ⚠️ EVERY TENANT, WHICH THE DEFAULT DELIBERATELY WAS NOT. It was
     * `workspace` — one of two shapes — so the page opened on a filtered
     * view without saying it was filtered, and a superadmin looking for a
     * customer who had signed up personally was told, correctly and uselessly,
     * that there were none. With counts beside every filter there is nothing
     * to hide behind: "all" names the total and each plan names its share.
     */
    public const DEFAULT_TIER = self::TIER_ALL;

    /**
     * The filter asked for, or the default.
     *
     * ⚠️ WHITELISTED, AND NOT CAST. `?tier[]=x` hands `query()` an array, and
     * `(string)` on one is the literal "Array" plus a warning — the same guard
     * the sort column has in {@see \App\Http\Controllers\UsageController}.
     *
     * ⚠️ AND IT ANSWERS FOR THE OLD VALUES TOO. `?tier=workspace` is in
     * bookmarks and in every link this page has ever produced; it is not a
     * plan, so it falls through the whitelist to the default rather than
     * erroring — which is the same thing an unknown sort column does.
     *
     * @param mixed $asked
     * @return string
     */
    public static function tier(mixed $asked): string
    {
        return is_string($asked) && in_array($asked, self::tiers(), true)
            ? $asked
            : self::DEFAULT_TIER;
    }

    /**
     * How many tenants each filter would offer, for the search in hand.
     *
     * ⚠️ COUNTED AGAINST THE SEARCH, NOT AGAINST THE WHOLE TABLE. A count that
     * ignored the search box says "Plus 40" beside a list of two, and the
     * reader cannot tell whether the filter or the search is hiding the rest.
     *
     * ⚠️ ONE QUERY, GROUPED. Four counts is four round trips over the
     * reporting connection for a number drawn in a pill.
     *
     * @param string $search What {@see search()} answered.
     * @return array<string, int> Keyed by filter value, every key present.
     */
    public function counts(string $search): array
    {
        $rows = $this->matching(self::TIER_ALL, $search)
            ->select('t.plan', DB::raw('count(*) as tally'))
            ->groupBy('t.plan')
            ->get();

        $counts = [self::TIER_ALL => 0];

        foreach (Plans::keys() as $plan) {
            $counts[$plan] = 0;
        }

        foreach ($rows as $row) {
            $plan = (string) $row->plan;

            // ⚠️ "ALL" IS COUNTED FROM EVERY ROW, INCLUDING A PLAN THIS BUILD
            // HAS NEVER HEARD OF — a renamed one, mid deploy. Summing only the
            // known plans would hide those tenants inside a total that agrees
            // with nothing on screen. {@see Plans::RENAMED_FROM}.
            $counts[self::TIER_ALL] += (int) $row->tally;

            if (array_key_exists($plan, $counts)) {
                $counts[$plan] = (int) $row->tally;
            }
        }

        return $counts;
    }

    /**
     * The search term, trimmed and bounded.
     *
     * @param mixed $asked
     * @return string
     */
    public static function search(mixed $asked): string
    {
        return is_string($asked) ? mb_substr(trim($asked), 0, 80) : '';
    }

    /**
     * What the picker offers, and how much it is leaving out.
     *
     * @param string $tier   One of {@see TIERS}.
     * @param string $search Part of a name, an owner's address, or an id.
     * @return array{
     *   rows: array<int, array{id: int, name: string, plan: string, is_personal: bool, owner_email: string|null}>,
     *   matched: int,
     *   capped: bool
     * }
     */
    public function offer(string $tier, string $search): array
    {
        $matched = (int) $this->matching($tier, $search)->count();

        $rows = $this->matching($tier, $search)
            ->orderBy('t.name')
            ->orderBy('t.id')
            ->limit(self::LIMIT)
            ->get()
            ->map(static fn (object $row): array => self::row($row))
            ->all();

        return [
            'rows' => $rows,
            'matched' => $matched,
            'capped' => $matched > count($rows),
        ];
    }

    /**
     * One workspace by id, whether or not the current filter offers it.
     *
     * ⚠️ THIS IS WHAT KEEPS THE CAP HONEST. The page's selected workspace
     * has to be drawable even when the search or the tier excludes it —
     * otherwise the select shows a DIFFERENT workspace as chosen and the
     * next submit silently switches the report to it.
     *
     * @param int $id
     * @return array{id: int, name: string, plan: string, is_personal: bool, owner_email: string|null, members: int}|null
     */
    public function find(int $id): ?array
    {
        if ($id <= 0) {
            return null;
        }

        $row = $this->select()->where('t.id', $id)->first();

        if ($row === null) {
            return null;
        }

        return [
            ...self::row($row),
            'members' => (int) DB::connection(Reporting::CONNECTION)
                ->table('tenant_users')->where('tenant_id', $id)->count(),
        ];
    }

    /**
     * The rows a tier and a search match, unordered and uncapped.
     *
     * @param string $tier
     * @param string $search
     * @return Builder
     */
    private function matching(string $tier, string $search): Builder
    {
        $query = $this->select();

        self::constrain($query, $tier, $search);

        return $query;
    }

    /**
     * Narrow ANY query over `tenants` to a tier and a search.
     *
     * ⚠️ THE SEAM EXISTS SO A SECOND PAGE DOES NOT RESTATE THIS. The AI spend
     * table ({@see \App\Services\Ai\AiSpendByWorkspace}) has the same
     * problem — a row per registration — and needs the same tier and the same
     * search, but its own SELECT: it aggregates `ai_usage` and orders by the
     * bill rather than by the name, so it cannot be {@see offer()}. What it
     * must NOT have is a second answer to "what counts as personal" or a
     * second escaping of `%`.
     *
     * ⚠️ THE ALIASES ARE ARGUMENTS BECAUSE THE CALLER'S ARE NOT OURS. `u` is
     * the owner here and `ai_usage` there; a hard-coded alias would join the
     * wrong table and still run.
     *
     * @param Builder $query   A query over `tenants`, with the owner joined.
     * @param string  $tier    One of {@see TIERS}.
     * @param string  $search  What {@see search()} answered.
     * @param string  $tenants How `tenants` is aliased in that query.
     * @param string  $owner   How the owner's `users` row is aliased in it.
     * @return void
     */
    public static function constrain(
        Builder $query,
        string $tier,
        string $search,
        string $tenants = 't',
        string $owner = 'u',
    ): void {
        // ⚠️ ANYTHING THAT IS NOT "ALL" IS A PLAN, and `tier()` is what makes
        // that safe: the value reaching here has already been matched against
        // {@see tiers()}, so this never puts an unchecked string in a WHERE.
        if ($tier !== self::TIER_ALL) {
            $query->where($tenants . '.plan', $tier);
        }

        if ($search === '') {
            return;
        }

        // ⚠️ THE WILDCARDS ARE ESCAPED. A term of "%" is otherwise every row
        // and a term of "_" is every two-letter name — not a security hole
        // behind a superadmin gate, but a search box that answers a question
        // nobody asked. Postgres reads `\` as LIKE's escape by default.
        $term = '%' . addcslashes($search, '%_\\') . '%';

        $query->where(function (Builder $match) use ($term, $search, $tenants, $owner): void {
            // ⚠️ AND THE OWNER'S ADDRESS IS SEARCHABLE, which is the only way
            // to find ONE person among many: a personal tenant is named after
            // its human, and two people share a name far sooner than they
            // share an address.
            $match->where($tenants . '.name', 'ilike', $term)
                ->orWhere($owner . '.email', 'ilike', $term);

            if (ctype_digit($search)) {
                $match->orWhere($tenants . '.id', (int) $search);
            }
        });
    }

    /**
     * The picker's columns, over the reporting role.
     *
     * @return Builder
     */
    private function select(): Builder
    {
        return DB::connection(Reporting::CONNECTION)
            ->table('tenants as t')
            // A LEFT join: `personal_for_user_id` carries no foreign key, so a
            // deleted account leaves a personal tenant pointing at nothing —
            // an inner join would drop exactly the rows worth noticing.
            ->leftJoin('users as u', 'u.id', '=', 't.personal_for_user_id')
            ->select('t.id', 't.name', 't.plan', 't.personal_for_user_id', 'u.email as owner_email');
    }

    /**
     * @param object $row
     * @return array{id: int, name: string, plan: string, is_personal: bool, owner_email: string|null}
     */
    private static function row(object $row): array
    {
        return [
            'id' => (int) $row->id,
            'name' => (string) $row->name,
            'plan' => (string) $row->plan,
            'is_personal' => $row->personal_for_user_id !== null,
            'owner_email' => $row->owner_email === null ? null : (string) $row->owner_email,
        ];
    }
}
