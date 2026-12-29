<?php

namespace App\Services\Ai;

/**
 * Token→USD cost for Claude Sonnet 5. Standard pricing per million tokens
 * (claude-api skill, cached 2026-06): input $3.00, output $15.00. Intro
 * pricing through 2026-08-31 is lower ($2/$10), so these standard rates make
 * the monthly cap trip conservatively (earlier), never late.
 */
final class AiPricing
{
    private const INPUT_USD_PER_MTOK = 3.00;
    private const OUTPUT_USD_PER_MTOK = 15.00;

    public static function costUsd(int $inputTokens, int $outputTokens): float
    {
        return round(
            $inputTokens / 1_000_000 * self::INPUT_USD_PER_MTOK
            + $outputTokens / 1_000_000 * self::OUTPUT_USD_PER_MTOK,
            5
        );
    }
}
