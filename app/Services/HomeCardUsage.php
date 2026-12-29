<?php

namespace App\Services;

use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;
use Throwable;

/**
 * The counters behind /system's "Home cards" table.
 *
 * ⚠️ A NUMBER PER (DAY, CARD, ACTION) AND NOTHING ELSE — no tenant, no person.
 * `space:13` is counted as `space`: a board id would name a workspace's work.
 * A write that cannot land is swallowed; a counter must never break Home.
 */
final class HomeCardUsage
{
    public const ACTIONS = ['hide', 'restore', 'fold', 'unfold', 'open'];

    /** The days /system shows. */
    public const DAYS = 30;

    /** `space1`, `space:13` -> `space`; every other card is its own name. */
    public static function normalise(string $card): string
    {
        return (string) preg_replace('/^space[:\d]*$/', 'space', $card);
    }

    /** @return array<int, string> Every card a counter may name. */
    public static function cards(): array
    {
        return array_merge(array_merge(...HomeCardPreference::DEFAULT_LAYOUT), ['space']);
    }

    public static function record(string $card, string $action): void
    {
        $card = self::normalise($card);

        if (!in_array($action, self::ACTIONS, true) || !in_array($card, self::cards(), true)) {
            return;
        }

        try {
            DB::statement(
                'INSERT INTO home_card_usage (day, card, action, count) VALUES (?, ?, ?, 1) '
                . 'ON CONFLICT (day, card, action) DO UPDATE SET count = home_card_usage.count + 1',
                [now()->toDateString(), $card, $action]
            );
        } catch (Throwable $e) {
            Log::warning('home card usage: could not record ' . $card . '/' . $action . ': ' . $e::class);
        }
    }

    /**
     * @param array<int, string> $before Hidden card names before a save.
     * @param array<int, string> $after Hidden card names after it.
     */
    public static function recordDiff(array $before, array $after): void
    {
        foreach (array_diff($after, $before) as $card) {
            self::record($card, 'hide');
        }

        foreach (array_diff($before, $after) as $card) {
            self::record($card, 'restore');
        }
    }

    /**
     * Totals per card over the last {@see DAYS} days, busiest first.
     *
     * @return array<int, array{card: string, counts: array<string, int>, total: int}>
     */
    public static function lastDays(): array
    {
        try {
            $rows = DB::table('home_card_usage')
                ->where('day', '>', now()->subDays(self::DAYS)->toDateString())
                ->selectRaw('card, action, sum(count) as n')
                ->groupBy('card', 'action')
                ->get();
        } catch (Throwable $e) {
            return [];
        }

        $byCard = [];

        foreach ($rows as $row) {
            $byCard[$row->card]['card'] = $row->card;
            $byCard[$row->card]['counts'][$row->action] = (int) $row->n;
            $byCard[$row->card]['total'] = ($byCard[$row->card]['total'] ?? 0) + (int) $row->n;
        }

        usort($byCard, static fn (array $a, array $b): int => [$b['total'], $a['card']] <=> [$a['total'], $b['card']]);

        return $byCard;
    }
}
