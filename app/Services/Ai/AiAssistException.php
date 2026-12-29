<?php

namespace App\Services\Ai;

use RuntimeException;

/**
 * Single failure type across the AI assist stack. errorCode is a stable,
 * translatable slug: disabled | cap_reached | auth | rate_limit | overloaded
 * | timeout | invalid | truncated | unknown. The raw provider error is never
 * carried here.
 *
 * A surface may raise codes of its own beside those — the template translator
 * adds empty_source | source_too_long | placeholders_changed | links_changed |
 * images_changed | length_changed — in which case it owns their messages too,
 * since `ai.error_<code>` will not exist.
 *
 * ⚠️ SOME FAILURES ARRIVE WITH A BILL ATTACHED. A 'truncated' response is a
 * completed, fully billed API call whose text happens to be unusable — the
 * tokens are spent exactly as if it had succeeded. The exception carries that
 * spend so the caller, which is the only layer that knows the module, surface
 * and admin to charge, can still log it: see {@see AiUsage::recordFailure()}.
 * A failure with nothing spent leaves both counts at 0.
 */
final class AiAssistException extends RuntimeException
{
    /**
     * @param string $errorCode Stable, translatable slug identifying the failure reason.
     * @param int $inputTokens Prompt tokens billed before the failure, 0 when none were.
     * @param int $outputTokens Completion tokens billed before the failure, 0 when none were.
     */
    public function __construct(
        public readonly string $errorCode,
        public readonly int $inputTokens = 0,
        public readonly int $outputTokens = 0,
    ) {
        parent::__construct($errorCode);
    }

    /** True when this failure still cost money. */
    public function wasBilled(): bool
    {
        return $this->inputTokens > 0 || $this->outputTokens > 0;
    }
}
