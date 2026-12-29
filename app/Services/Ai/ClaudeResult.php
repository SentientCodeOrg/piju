<?php

namespace App\Services\Ai;

/** Immutable result of one Claude Messages API call. */
final class ClaudeResult
{
    /**
     * @param string $text The concatenated text content of the response.
     * @param int $inputTokens Prompt tokens billed for the request.
     * @param int $outputTokens Completion tokens billed for the response.
     */
    public function __construct(
        public readonly string $text,
        public readonly int $inputTokens,
        public readonly int $outputTokens,
    ) {
    }
}
