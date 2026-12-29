<?php

namespace App\Support\Habits;

/**
 * Stable stock quote keys and their translated bodies.
 *
 * @package App\Support\Habits
 */
final class StockQuotes
{
    /** @var list<string> */
    private const KEYS = [
        'persist',
        'small_steps',
        'show_up',
        'one_day',
        'quiet_progress',
        'keep_going',
        'start_small',
        'done_is_better',
        'habit_compound',
        'be_kind',
        'consistency',
        'momentum',
        'present',
        'finish_line',
        'drip',
        'practice',
        'return_tomorrow',
        'soft_win',
        'no_zero',
        'breathe',
    ];

    /**
     * @return list<string>
     */
    public static function keys(): array
    {
        return self::KEYS;
    }

    public static function body(string $key, ?string $locale = null): ?string
    {
        if (!in_array($key, self::KEYS, true)) {
            return null;
        }

        $line = __('app.habits_quote_' . $key, locale: $locale);
        if ($line === 'app.habits_quote_' . $key) {
            return null;
        }

        return $line;
    }

    /**
     * @return list<array{key: string, body: string}>
     */
    public static function catalogue(?string $locale = null): array
    {
        $out = [];
        foreach (self::KEYS as $key) {
            $body = self::body($key, $locale);
            if ($body === null || $body === '') {
                continue;
            }
            $out[] = ['key' => $key, 'body' => $body];
        }

        return $out;
    }
}
