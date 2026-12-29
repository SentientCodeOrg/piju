<?php

namespace App\Services;

/**
 * What somebody has earned, worked out from what they have finished.
 *
 * ⚠️ DERIVED, NEVER STORED, and that is the whole design. There is no
 * `task_badges` table and no write on the completion path: a badge is a
 * SENTENCE ABOUT THE HISTORY — "you have finished a hundred tasks", "you have
 * met your daily goal thirty days running" — and the history is already in
 * `task_events`. A stored copy would be a second answer to a question that
 * already has one, free to drift from it the first time a threshold moves, a
 * task is restored from the bin, or a write is lost.
 *
 * ⚠️ SO A THRESHOLD MAY BE CHANGED. Raising one un-earns a badge, lowering one
 * earns it retroactively, and both are correct: the badge means what the list
 * below says it means, today, for everybody. The alternative — rows earned
 * under a rule nobody can read any more — is how a leaderboard stops being
 * believed.
 *
 * ⚠️ AND THE COST OF THAT IS ONE THING: there is no "earned on" date and no
 * first-time celebration. Both would need the moment recorded, which is the
 * table this class exists not to have.
 *
 * ⚠️ PURE. No container, no clock, no database — it is handed the six numbers
 * {@see TaskStatsReport} has already counted and answers with comparisons. The
 * labels are translation KEYS, resolved by the view, for the same reason
 * {@see TasksNavigation} keeps them: this class is unit-tested with no
 * application booted, where `__()` throws.
 *
 * @package App\Services
 */
final class TaskBadges
{
    /**
     * Every badge there is: family => thresholds, ascending.
     *
     * ⚠️ SIX FAMILIES, AND THEY ARE SIX DIFFERENT KINDS OF GOOD. `total` is
     * how much work has gone through; `streak` and `weeks` are showing up, at
     * two scales; `goal_days` is hitting the number the reader set themselves;
     * `closes` and `week_closes` are ending the day, and the week, deliberately
     * rather than letting them stop — the same two scales again, and the same
     * pairing. A single family would make the page a progress bar with six
     * marks on it — whoever is furthest along has nothing left to reach, and
     * whoever is new has nothing to show.
     *
     * ⚠️ THE TWO RITUAL FAMILIES WEAR THE LADDERS OF THE RUNS THEY SHARE A UNIT
     * WITH, NOT NEW ONES, and deliberately: `closes` counts CONSECUTIVE DAYS
     * like `streak`, `week_closes` counts CONSECUTIVE WEEKS like `weeks`, and a
     * second ladder in either unit would be two answers to "how long is a long
     * run of days" — or of weeks — on the same page. It is the difference that
     * would be invisible that makes this worth stating: a `week_closes` ladder
     * whose fourth rung is THIRTEEN — a quarter counted in real weeks — is
     * defensible on its own and indefensible beside `weeks`' twelfth, where
     * nothing on the page would explain why one quarter is a rung longer than
     * the other. Each pair ties at every threshold, which {@see earned()}'s key
     * tie-break already handles.
     *
     * ⚠️ THE THRESHOLDS ARE ASCENDING AND MUST STAY SO. `next()` returns the
     * first unearned entry of a family and stops, which is only the nearest one
     * if the list is sorted.
     */
    public const TIERS = [
        'total' => [10, 50, 100, 500, 1000, 5000],
        'streak' => [3, 7, 14, 30, 60, 100],
        'weeks' => [2, 4, 8, 12, 26, 52],
        'goal_days' => [5, 25, 50, 100, 250, 500],
        'closes' => [3, 7, 14, 30, 60, 100],
        'week_closes' => [2, 4, 8, 12, 26, 52],
    ];

    /** The glyph each family wears. Font Awesome 6, as everywhere else here. */
    public const GLYPHS = [
        'total' => 'fas fa-circle-check',
        'streak' => 'fas fa-fire',
        'weeks' => 'fas fa-calendar-check',
        'goal_days' => 'fas fa-bullseye',
        // The shutdown ritual's own dusk glyph — the same one the planner's
        // button and the drawer's head wear, so the badge and the act it is
        // about are recognisably one thing.
        'closes' => 'fas fa-moon',
        // ⚠️ AND THE WEEKLY BOOKEND CANNOT HAVE THAT ONE, though its "Close the
        // week" button wears it too. Two families drawn with the same glyph
        // would read as one family drawn twice — worst on the three-badge strip
        // {@see earned()} builds, where a reader would see two moons and assume
        // a bug. So the kinship moves to the axis the two families actually
        // share: both are a stretch of time brought to a DELIBERATE END, and a
        // week has no dusk of its own — it has a line you get to and stop at.
        //
        // ⚠️ NOT `fa-calendar-week`, WHICH IS THE OBVIOUS PICK AND IS TAKEN. In
        // this product that mark already means "show me the week": the planner's
        // own head band, the filter row, `HomeQuickLinks` and a stock saved view
        // all wear it. A badge wearing it would be the reused-symbol trap.
        // Not `fa-calendar-check` either — that is `weeks`, hitting the weekly
        // number, which is the other thing entirely.
        'week_closes' => 'fas fa-flag-checkered',
    ];

    /**
     * Every badge, said as earned or not, against these six numbers.
     *
     * @param array{total: int, streak: int, weeks: int, goal_days: int, closes: int, week_closes: int} $reached
     *        What this reader has actually got to, per family. `streak`,
     *        `weeks`, `closes` and `week_closes` are the LONGEST runs, not the
     *        current ones — a badge that could be taken away by one quiet week
     *        is a punishment, not an award.
     * @return array<int, array{key: string, family: string, threshold: int, value: int, earned: bool, glyph: string}>
     */
    public static function all(array $reached): array
    {
        $badges = [];

        foreach (self::TIERS as $family => $thresholds) {
            $value = max(0, (int) ($reached[$family] ?? 0));

            foreach ($thresholds as $threshold) {
                $badges[] = [
                    'key' => $family . '_' . $threshold,
                    'family' => $family,
                    'threshold' => $threshold,
                    'value' => $value,
                    'earned' => $value >= $threshold,
                    'glyph' => self::GLYPHS[$family],
                ];
            }
        }

        return $badges;
    }

    /**
     * The earned ones, hardest first.
     *
     * ⚠️ HARDEST FIRST WITHIN A FAMILY, AND FAMILIES INTERLEAVED BY THRESHOLD.
     * A strip that can only draw three has to draw the three worth drawing, and
     * "100 tasks" beside "3-day streak" reads as a summary where the same
     * family three times reads as a list.
     *
     * @param array{total: int, streak: int, weeks: int, goal_days: int, closes: int, week_closes: int} $reached
     * @return array<int, array{key: string, family: string, threshold: int, value: int, earned: bool, glyph: string}>
     */
    public static function earned(array $reached): array
    {
        $earned = array_values(array_filter(
            self::all($reached),
            static fn (array $badge): bool => $badge['earned']
        ));

        // ⚠️ BY THE THRESHOLD ALONE, across families, which is a comparison
        // between numbers that are not the same unit — 5000 tasks against 52
        // weeks — and is meant to be. The only thing the strip needs is a
        // stable order that puts the rarest thing first, and the big numbers
        // ARE the rare ones: a threshold is set at the point it becomes hard.
        // The tie-break is the key, so two families meeting at the same number
        // do not swap places between loads.
        usort($earned, static fn (array $a, array $b): int =>
            [$b['threshold'], $a['key']] <=> [$a['threshold'], $b['key']]);

        return $earned;
    }

    /**
     * The nearest unearned badge in each family, with how far along it is.
     *
     * ⚠️ ONE PER FAMILY, AND A FAMILY THAT IS FINISHED IS ABSENT rather than
     * present with a null. A reader who has every `total` badge has nothing
     * left to reach there, and a locked box saying so would be furniture.
     *
     * @param array{total: int, streak: int, weeks: int, goal_days: int, closes: int, week_closes: int} $reached
     * @return array<int, array{key: string, family: string, threshold: int, value: int, earned: bool, glyph: string, remaining: int}>
     */
    public static function next(array $reached): array
    {
        $next = [];

        foreach (self::TIERS as $family => $thresholds) {
            $value = max(0, (int) ($reached[$family] ?? 0));

            foreach ($thresholds as $threshold) {
                if ($value >= $threshold) {
                    continue;
                }

                $next[] = [
                    'key' => $family . '_' . $threshold,
                    'family' => $family,
                    'threshold' => $threshold,
                    'value' => $value,
                    'earned' => false,
                    'glyph' => self::GLYPHS[$family],
                    'remaining' => $threshold - $value,
                ];

                break;
            }
        }

        return $next;
    }

    /**
     * How many of the whole set are earned, and how many there are.
     *
     * @param array{total: int, streak: int, weeks: int, goal_days: int, closes: int, week_closes: int} $reached
     * @return array{earned: int, total: int}
     */
    public static function tally(array $reached): array
    {
        $all = self::all($reached);

        return [
            'earned' => count(array_filter($all, static fn (array $b): bool => $b['earned'])),
            'total' => count($all),
        ];
    }
}
