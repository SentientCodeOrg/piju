<?php

namespace App\Support\Tenancy;

/**
 * The three plans a workspace can be on, and what each one allows.
 *
 * ⚠️ THE CATALOGUE IS HERE AND THE LIMITS ARE ON THE ROW, and both statements
 * are true on purpose. `tenants.max_teams` and `tenants.max_admins` are what
 * every check reads — one row, one answer, no join — and this class is what
 * writes them, at signup and again whenever the plan changes. A limit is
 * therefore editable per workspace by a superadmin with a shell without
 * inventing a fourth plan, and a plan change is still one decision rather than
 * three numbers somebody has to remember to keep in step.
 *
 * ⚠️ THREE PLANS, ONE SHAPE. AGENTS.md's tenancy model states it: individual,
 * team and workspace are the same rows at three sets of limits, so moving
 * between them is an UPDATE and never a migration.
 *
 * ⚠️ `null` MEANS UNLIMITED, AND `0` MEANS NONE. Two different facts that an
 * `int` column with no null could not tell apart — the old catalogue said 50
 * teams and 20 seats where it meant "as many as you like", which is a cap
 * somebody eventually hits for no reason anybody can explain. Every reader has
 * to branch: {@see roomFor()} is that branch, written once, and a bare
 * `$used >= $max` against a null reads as `>= 0` and refuses everything.
 *
 * ⚠️ SEATS ARE UNCAPPED ON BOTH PAID PLANS BECAUSE THE PRICE IS PER PERSON.
 * A per-seat price and a seat limit are two ways of charging for the same
 * thing, and having both means a workspace that is willing to pay is told
 * no. The free plan's `1` is not a cap either, in practice: it allows no teams,
 * and a seat is a person on a team.
 *
 * ⚠️ THE PRICES ARE PRINTED AND CHARGED BY NOTHING. There is no payment
 * integration in this product — no Stripe, no card on file — so every plan is
 * free today and the screens say so in those words. {@see CHARGING} is the one
 * switch that changes that sentence; until something actually bills, a screen
 * quoting a price without it would be describing a charge that never arrives.
 */
final class Plans
{
    /** One person, their own board, no teams. Every personal workspace. */
    public const INDIVIDUAL = 'individual';

    /** A small group: up to three teams, as many people as they like. */
    public const PLUS = 'plus';

    /** Teams without a ceiling. */
    public const MAX = 'max';

    /**
     * Whether anything actually bills yet. It does not.
     *
     * ⚠️ ONE CONSTANT RATHER THAN A CONDITION SPREAD OVER THREE SCREENS. The
     * plan picker, the plan summary and the payments note all have to say the
     * same thing about whether money changes hands, and the day one of them
     * disagrees is the day somebody believes the wrong one.
     */
    public const CHARGING = false;

    /**
     * The month billing begins. Until then every plan is free and every screen
     * that quotes a price says so, naming this month.
     *
     * ⚠️ ONE DATE, READ BY THE LANDING PAGE, THE PLAN PICKER AND THE PAYMENTS
     * TAB. The owner's word on 2026-09-03: a free public beta now, billing from
     * January 2027. Three screens each carrying their own "January 2027" is
     * three screens to forget when the month moves; {@see billingMonth()} is
     * how each of them prints it. `PlansBillingTest` refuses a date in the past
     * while {@see CHARGING} is still false, and a date in the future once it is
     * true — the two facts have to agree, and the day one of them is edited
     * without the other is the day a screen describes a charge that never
     * arrives, or a free beta that has already ended.
     */
    public const BILLING_FROM = '2027-01-01';

    /**
     * ⚠️ `max_teams` AND `max_admins` ARE THE COLUMN NAMES, kept even though the
     * second has not meant "admins" since a seat was defined as a person on a
     * team. Renaming the columns would be a migration across every check that
     * reads them for a word; the mismatch is recorded here instead.
     *
     * @var array<string, array{max_teams: int|null, max_admins: int|null, price: int}>
     */
    private const LIMITS = [
        self::INDIVIDUAL => ['max_teams' => 0, 'max_admins' => 1, 'price' => 0],
        self::PLUS => ['max_teams' => 3, 'max_admins' => null, 'price' => 1],
        self::MAX => ['max_teams' => null, 'max_admins' => null, 'price' => 2],
    ];

    /**
     * What the plans used to be called, and what each became.
     *
     * ⚠️ KEPT SO THE MIGRATION CAN BE READ WITHOUT IT. `free`, `team` and
     * `workspace` are in production rows, in fixtures and in anything anybody
     * exported; the data migration rewrites the rows, and this is the record of
     * what it decided.
     *
     * @var array<string, string>
     */
    public const RENAMED_FROM = [
        'free' => self::INDIVIDUAL,
        'team' => self::PLUS,
        'workspace' => self::MAX,
    ];

    /**
     * Every plan, cheapest first — which is also the order they are offered.
     *
     * @return array<int, string>
     */
    public static function keys(): array
    {
        return array_keys(self::LIMITS);
    }

    /**
     * Is this a plan we sell?
     *
     * ⚠️ ASKED BY THE VALIDATION RULE rather than left to the column, which is
     * a plain `varchar` with no CHECK on it: an unknown string would store
     * perfectly and then match no branch anywhere, leaving a workspace whose
     * plan has no limits and no name on any screen.
     *
     * @param string $plan
     * @return bool
     */
    public static function exists(string $plan): bool
    {
        return isset(self::LIMITS[$plan]);
    }

    /**
     * What a plan allows, as the two columns it is written into.
     *
     * @param string $plan
     * @return array{max_teams: int|null, max_admins: int|null, price: int}
     *         The individual plan's, for anything unknown.
     */
    public static function limits(string $plan): array
    {
        return self::LIMITS[$plan] ?? self::LIMITS[self::INDIVIDUAL];
    }

    /**
     * How many teams this plan allows. `null` is unlimited.
     *
     * @param string $plan
     * @return int|null
     */
    public static function maxTeams(string $plan): ?int
    {
        return self::limits($plan)['max_teams'];
    }

    /**
     * How many seats this plan allows. `null` is unlimited.
     *
     * A seat is a distinct person on at least one of the workspace's teams —
     * AGENTS.md's definition, and the reason an admin who is in no team costs
     * nothing: the tenant role grants settings and billing and no board access
     * at all, so somebody holding it alone is not using the product.
     *
     * @param string $plan
     * @return int|null
     */
    public static function maxAdmins(string $plan): ?int
    {
        return self::limits($plan)['max_admins'];
    }

    /**
     * What a plan costs per person per month, in whole euros.
     *
     * @param string $plan
     * @return int
     */
    public static function price(string $plan): int
    {
        return self::limits($plan)['price'];
    }

    /**
     * The first day of billing, as a date.
     *
     * @return \Carbon\CarbonImmutable
     */
    public static function billingFrom(): \Carbon\CarbonImmutable
    {
        return \Carbon\CarbonImmutable::parse(self::BILLING_FROM, 'UTC')->startOfDay();
    }

    /**
     * The month billing begins, written for a reader — "January 2027",
     * "gennaio 2027", "enero de 2027".
     *
     * ⚠️ THE LOCALE IS PASSED IN, not read from the container: this class is
     * reached from places with no container, and Carbon's own locale is not
     * moved by `app()->setLocale()` on its own. `isoFormat` is the one
     * formatter that writes a month NAME in a language, and `MMMM YYYY` is
     * the shape each of the three locales uses for a month on its own.
     *
     * @param string $locale
     * @return string
     */
    public static function billingMonth(string $locale): string
    {
        return self::billingFrom()->locale($locale)->isoFormat('MMMM YYYY');
    }

    /**
     * Whether a plan permits teams at all.
     *
     * The individual plan does not, and that is the one thing about it somebody
     * meets before they meet anything else — the Teams page has nothing to show
     * them and says why rather than drawing an empty list with a New team button
     * that would be refused.
     *
     * @param string $plan
     * @return bool
     */
    public static function allowsTeams(string $plan): bool
    {
        return self::maxTeams($plan) !== 0;
    }

    /**
     * Is there room for one more, under a limit that may be unlimited?
     *
     * ⚠️ THE ONE PLACE THE NULL IS INTERPRETED. `$used >= $max` against a null
     * is `$used >= 0`, which is true for every workspace on earth — so every
     * unlimited plan would refuse every create, and the message would name a
     * limit of nought. Written once, called by both checks and by the screen.
     *
     * @param int|null $max  `null` for unlimited.
     * @param int $used
     * @return bool
     */
    public static function roomFor(?int $max, int $used): bool
    {
        return $max === null || $used < $max;
    }

    /**
     * The best of several plans — the one a person in more than one is on.
     *
     * ⚠️ THE ORDER IS `LIMITS`' OWN, NOT AN ALPHABET AND NOT A PRICE. `keys()`
     * already returns the three cheapest-first, which is how they are offered;
     * "best" is the last of them, so a plan added to the catalogue in the right
     * place is ranked without a second list to keep in step. Ranking by
     * {@see price()} would put two plans that cost the same in an order nobody
     * chose, and the prices are charged by nothing yet.
     *
     * ⚠️ A PLAN IS AN WORKSPACE'S AND NEVER A PERSON'S. This answers "what
     * is the most this account reaches", for the one screen that lists accounts
     * rather tha workspaces — not "what does this person pay".
     *
     * @param array<int, string> $plans Anything unknown is ignored.
     * @return string|null `null` when there is nothing to rank.
     */
    public static function best(array $plans): ?string
    {
        $order = array_flip(self::keys());
        $best = null;

        foreach ($plans as $plan) {
            if (!self::exists($plan)) {
                continue;
            }

            if ($best === null || $order[$plan] > $order[$best]) {
                $best = $plan;
            }
        }

        return $best;
    }

    /**
     * The translation key naming a plan on screen.
     *
     * ⚠️ A KEY, NOT A WORD. This class is reached from places with no container
     * — the same rule {@see \App\Services\TasksNavigation} states — and the
     * three names are read by three locales.
     *
     * @param string $plan
     * @return string
     */
    public static function label(string $plan): string
    {
        return 'app.plan_' . (self::exists($plan) ? $plan : self::INDIVIDUAL);
    }

    /**
     * The sentence under a plan's name in the picker: what it is for, and what
     * it allows.
     *
     * ⚠️ IT IS NOT THE LIMITS RESTATED. "3 teams, unlimited seats" is beside the
     * name already; what somebody choosing needs is which of the three they are,
     * which is a different sentence and the one a list of numbers cannot make.
     *
     * @param string $plan
     * @return string
     */
    public static function description(string $plan): string
    {
        return 'app.plan_' . (self::exists($plan) ? $plan : self::INDIVIDUAL) . '_desc';
    }
}
