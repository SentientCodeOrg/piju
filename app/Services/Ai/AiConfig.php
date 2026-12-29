<?php

namespace App\Services\Ai;

/** Resolved AI-assist settings, passed to the orchestrator. */
final class AiConfig
{
    public function __construct(
        public readonly bool $enabled,
        public readonly string $apiKey,
        public readonly string $model,
        public readonly float $monthlyCapUsd,
        /** Module-specific instructions appended to the system prompt. */
        public readonly string $instructions,
    ) {
    }

    /** Returns true if AI assist is enabled and has a configured API key. */
    public function isUsable(): bool
    {
        return $this->enabled && $this->apiKey !== '';
    }
}
