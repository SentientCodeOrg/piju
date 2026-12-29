<?php

namespace App\Services\Ai;

/**
 * Canonical rephrase-mode catalogue shared by every module's AI surfaces
 * (newsletter editor, ticketing composer). Keys are stable API values;
 * instructions are the exact model-facing sentences.
 */
final class RephraseModes
{
    /** mode key => model instruction */
    private const MODES = [
        'improve' => 'Improve the clarity and flow of the text without changing its meaning or making it noticeably longer.',
        'shorten' => 'Make the text noticeably shorter while preserving its key message.',
        'grammar' => 'Fix spelling and grammar mistakes only. Change nothing else.',
        'warmer'  => 'Rewrite the text in a warmer, friendlier tone.',
        'urgent'  => 'Rewrite the text in a more urgent, action-driving tone.',
        'formal'  => 'Rewrite the text in a more formal tone.',
        'simpler' => 'Rewrite the text in simpler, plainer language.',
    ];

    /**
     * Returns the ordered list of valid mode keys.
     *
     * @return array<int,string>
     */
    public static function all(): array
    {
        return array_keys(self::MODES);
    }

    /**
     * Returns the model instruction for a mode, falling back to 'improve'.
     *
     * @param string $mode
     * @return string
     */
    public static function instruction(string $mode): string
    {
        return self::MODES[$mode] ?? self::MODES['improve'];
    }
}
