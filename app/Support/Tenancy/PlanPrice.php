<?php

namespace App\Support\Tenancy;

use Carbon\CarbonImmutable;
use Carbon\CarbonInterface;

/**
 * What ONE workspace pays per person per month — the catalogue price, or
 * nothing while a waiver is granted.
 *
 * ⚠️ `Plans::price()` STAYS THE CATALOGUE. It answers "what does this plan
 * cost"; this answers "what does this workspace pay", which is the catalogue
 * price unless the row carries a granted, unexpired waiver. The payments tab,
 * the plan picker and — when it arrives — billing all ask here, so a waiver
 * cannot be honoured on one screen and forgotten on another.
 *
 * ⚠️ TWO ROW SHAPES, ONE ANSWER. The controllers' workspace array spells the
 * columns `waiverStatus` / `waiverUntil` and a database row spells them
 * `waiver_status` / `waiver_until`; both are accepted so that no caller has
 * to reshape a row to ask a price.
 */
final class PlanPrice
{
    /**
     * @param array<string, mixed>|object $row A tenants row, or the controllers' workspace array.
     * @param CarbonInterface|null $at Defaults to now.
     * @return int Whole euros per person per month.
     */
    public static function for(array|object $row, ?CarbonInterface $at = null): int
    {
        $row = (array) $row;

        if (self::isWaived($row, $at)) {
            return 0;
        }

        return Plans::price((string) ($row['plan'] ?? Plans::INDIVIDUAL));
    }

    /**
     * Is a waiver granted and still in force on this row?
     *
     * ⚠️ `granted` WITH NO `until` IS NOT A WAIVER. Every grant writes a date
     * (Waivers::MONTHS ahead); a status without one is a half-written row and
     * the safe reading of a half-written row is the catalogue price.
     *
     * @param array<string, mixed>|object $row
     * @param CarbonInterface|null $at
     * @return bool
     */
    public static function isWaived(array|object $row, ?CarbonInterface $at = null): bool
    {
        $row = (array) $row;

        $status = $row['waiverStatus'] ?? $row['waiver_status'] ?? null;
        $until = $row['waiverUntil'] ?? $row['waiver_until'] ?? null;

        if ($status !== Waivers::GRANTED || $until === null) {
            return false;
        }

        $at ??= CarbonImmutable::now('UTC');

        return CarbonImmutable::parse((string) $until)->greaterThan($at);
    }
}
