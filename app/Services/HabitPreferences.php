<?php

namespace App\Services;

use App\Models\HabitPreference;
use Throwable;

/**
 * Person-level habits tracker settings — on/off and play-money currency.
 *
 * ⚠️ NO ROW MEANS ENABLED + EUR. Turning the tracker off keeps every habit
 * and ledger row; only the rail entry and `/habits` gate care.
 *
 * @package App\Services
 */
final class HabitPreferences
{
    /** @var list<string> */
    public const CURRENCIES = ['EUR', 'USD', 'GBP', 'CHF', 'JPY', 'CAD', 'AUD'];

    public const DEFAULT_CURRENCY = 'EUR';

    /**
     * @return array{enabled: bool, reward_currency: string, reminders_respect_quiet_hours: bool, chosen: bool}
     */
    public function forUser(int $userId): array
    {
        try {
            $row = HabitPreference::query()->where('user_id', $userId)->first();
        } catch (Throwable) {
            return self::defaults() + ['chosen' => false];
        }

        if ($row === null) {
            return self::defaults() + ['chosen' => false];
        }

        return [
            'enabled' => (bool) $row->enabled,
            'reward_currency' => self::normaliseCurrency($row->reward_currency),
            'reminders_respect_quiet_hours' => (bool) ($row->reminders_respect_quiet_hours ?? true),
            'chosen' => true,
        ];
    }

    public function respectsQuietHours(int $userId): bool
    {
        return $this->forUser($userId)['reminders_respect_quiet_hours'];
    }

    public function enabled(int $userId): bool
    {
        return $this->forUser($userId)['enabled'];
    }

    public function currency(int $userId): string
    {
        return $this->forUser($userId)['reward_currency'];
    }

    /**
     * @param array{enabled?: bool, reward_currency?: string, reminders_respect_quiet_hours?: bool} $data
     * @return array{enabled: bool, reward_currency: string, reminders_respect_quiet_hours: bool, chosen: bool}|null
     */
    public function remember(int $userId, array $data): ?array
    {
        $current = $this->forUser($userId);
        $enabled = array_key_exists('enabled', $data)
            ? (bool) $data['enabled']
            : $current['enabled'];
        $currency = array_key_exists('reward_currency', $data)
            ? self::normaliseCurrency($data['reward_currency'])
            : $current['reward_currency'];
        $respectQuiet = array_key_exists('reminders_respect_quiet_hours', $data)
            ? (bool) $data['reminders_respect_quiet_hours']
            : $current['reminders_respect_quiet_hours'];

        try {
            HabitPreference::query()->updateOrCreate(
                ['user_id' => $userId],
                [
                    'enabled' => $enabled,
                    'reward_currency' => $currency,
                    'reminders_respect_quiet_hours' => $respectQuiet,
                ],
            );
        } catch (Throwable) {
            return null;
        }

        return $this->forUser($userId);
    }

    /**
     * @return array{enabled: bool, reward_currency: string, reminders_respect_quiet_hours: bool}
     */
    public static function defaults(): array
    {
        return [
            'enabled' => true,
            'reward_currency' => self::DEFAULT_CURRENCY,
            'reminders_respect_quiet_hours' => true,
        ];
    }

    public static function normaliseCurrency(mixed $code): string
    {
        $upper = strtoupper(trim((string) $code));

        return in_array($upper, self::CURRENCIES, true)
            ? $upper
            : self::DEFAULT_CURRENCY;
    }
}
