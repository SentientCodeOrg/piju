<?php

namespace App\Services;

/**
 * Play-money arithmetic for Reward mode.
 *
 * ⚠️ PURE. Kept day credits `unit`; settled miss debits `2 × unit`.
 * Balance may go negative — the double penalty must still hurt at zero.
 *
 * @package App\Services
 */
final class HabitReward
{
    /** @var array<string, string> */
    private const SYMBOLS = [
        'EUR' => '€',
        'USD' => '$',
        'GBP' => '£',
        'CHF' => 'CHF ',
        'JPY' => '¥',
        'CAD' => 'C$',
        'AUD' => 'A$',
    ];

    /** @return list<int> */
    public static function milestones(): array
    {
        return [7, 30, 100];
    }

    public static function creditAmount(int $unit): int
    {
        return max(0, $unit);
    }

    public static function debitAmount(int $unit): int
    {
        return self::creditAmount($unit) * 2;
    }

    public static function streakBonusAmount(int $unit): int
    {
        return self::creditAmount($unit) * 5;
    }

    /** 1.5× unit, rounded down. */
    public static function comebackAmount(int $unit): int
    {
        return (int) floor(self::creditAmount($unit) * 1.5);
    }

    public static function noteAmount(): int
    {
        return 1;
    }

    public static function perfectWeekAmount(int $unit): int
    {
        return self::creditAmount($unit);
    }

    /**
     * @param list<array{kind: string, amount: int}> $entries
     */
    public static function balance(array $entries): int
    {
        $sum = 0;

        foreach ($entries as $entry) {
            $amount = (int) ($entry['amount'] ?? 0);
            if (($entry['kind'] ?? '') === 'debit') {
                $sum -= $amount;
            } else {
                $sum += $amount;
            }
        }

        return $sum;
    }

    /**
     * Display a stash balance as play bucks (not real currency).
     */
    public static function format(int $balance, string $currency = HabitPreferences::DEFAULT_CURRENCY): string
    {
        $code = HabitPreferences::normaliseCurrency($currency);
        $symbol = self::SYMBOLS[$code] ?? '€';
        $sign = $balance < 0 ? '-' : '';

        return $sign . $symbol . number_format(abs($balance), 0, '.', ',');
    }
}
