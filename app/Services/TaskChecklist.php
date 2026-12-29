<?php

namespace App\Services;

/**
 * Ticking one box in a description, and nothing else in it.
 *
 * ⚠️ WHY THIS IS NOT THE EDITOR'S PATH. In the drawer and on the task page a
 * description is a contenteditable: a tick flips the input, web/rich/text.ts
 * serialises the WHOLE box back to Markdown and the save stores that. That is
 * right there — the reader is in an editor and everything in it is theirs —
 * and wrong everywhere a description is merely RENDERED. Focus draws
 * {@see TaskMarkdown}'s output, which is not the editor's normalised DOM, so
 * round-tripping it through the serialiser would rewrite bullets, wrapping and
 * emphasis the reader never touched, in prose they only meant to tick one line
 * of.
 *
 * So this flips ONE character of the stored Markdown and leaves every other
 * byte of it alone.
 *
 * ⚠️ AND IT CHECKS ITS OWN WORK, because the index it is given is a fact about
 * the RENDERED HTML — the browser counted inputs on screen — while the edit it
 * makes is to Markdown. The two can disagree: `- [ ]` inside a fenced block is
 * code and draws no box, and an indented code block can hold one too. Three
 * guards close the gap, and every one of them refuses rather than guesses:
 *
 *   - fenced regions are skipped while scanning;
 *   - the scan must find EXACTLY as many markers as the render produced boxes,
 *     or the two are not describing the same list and nothing is written;
 *   - the flipped Markdown is re-rendered, and the states it produces must be
 *     the states we started with, with the one at `index` turned over — so a
 *     scan that picked the wrong line is caught before anything is saved.
 *
 * A refusal is a `null` return, which the caller answers as "that did not
 * save". Ticking the WRONG line silently is the failure this exists to prevent.
 *
 * @package App\Services
 */
final class TaskChecklist
{
    /**
     * One task-list marker, with whatever list and blockquote markers precede
     * it. `> - [ ]` renders a box, so it is matched; the state is group 2.
     * Whitespace or the line's end must follow, as league requires: `- [x]done` draws none.
     */
    private const MARKER = '/^([ \t]*(?:>[ \t]*)*(?:[-*+]|\d+[.)])[ \t]+\[)([ xX])(\])(?=[ \t\x0b\x0c]|$)/';

    /**
     * The ordered state of every checkbox the renderer drew.
     *
     * ⚠️ THIS IS THE GROUND TRUTH, not the Markdown: it is exactly the list the
     * browser counted along to reach the box that was pressed.
     *
     * @param string $html {@see TaskMarkdown::render()}'s output.
     * @return array<int, bool>
     */
    public static function statesInHtml(string $html): array
    {
        $found = [];

        if (preg_match_all('/<input\b[^>]*>/i', $html, $matches) === false) {
            return $found;
        }

        foreach ($matches[0] as $tag) {
            if (!preg_match('/\btype\s*=\s*"checkbox"/i', $tag)) {
                continue;
            }

            $found[] = (bool) preg_match('/\bchecked\b/i', $tag);
        }

        return $found;
    }

    /**
     * How many boxes a description draws.
     *
     * @param string|null $markdown
     * @return int
     */
    public static function count(?string $markdown): int
    {
        return count(self::statesInHtml(TaskMarkdown::render($markdown)));
    }

    /**
     * Turn the box at `$index` over.
     *
     * @param string|null $markdown What is stored.
     * @param int $index Which box, counting the rendered ones from zero.
     * @param bool $to The state the reader is asking for.
     * @return string|null The new Markdown, or null when it cannot be done
     *         safely — no such box, it is already in that state, or the scan
     *         and the render disagree about what the list is.
     */
    public static function flip(?string $markdown, int $index, bool $to): ?string
    {
        $source = (string) $markdown;
        $before = self::statesInHtml(TaskMarkdown::render($source));

        if ($index < 0 || !array_key_exists($index, $before)) {
            return null;
        }

        // ⚠️ THE STATE THE READER SAW IS ASSERTED, not assumed. `$to` is what
        // they asked for, so the box must currently be the other thing; a box
        // that is already ticked means somebody else got there first and the
        // index they counted may no longer describe this list at all.
        if ($before[$index] === $to) {
            return null;
        }

        $lines = preg_split('/\R/', $source);

        if ($lines === false) {
            return null;
        }

        $at = self::markerLines($lines);

        // The scan and the render must be describing the same list.
        if (count($at) !== count($before)) {
            return null;
        }

        $line = $at[$index];
        $lines[$line] = preg_replace_callback(
            self::MARKER,
            static fn (array $m): string => $m[1] . ($to ? 'x' : ' ') . $m[3],
            $lines[$line],
            1
        );

        // ⚠️ THE LINE ENDINGS THE COLUMN HAD. Splitting on `\R` and joining on
        // "\n" would rewrite every CRLF in a description because one box was
        // ticked — a whole-file change dressed as a tick.
        $written = self::rejoin($source, $lines);

        $after = self::statesInHtml(TaskMarkdown::render($written));
        $wanted = $before;
        $wanted[$index] = $to;

        return $after === $wanted ? $written : null;
    }

    /**
     * Which lines carry a task-list marker, fenced code left out.
     *
     * @param array<int, string> $lines
     * @return array<int, int>
     */
    private static function markerLines(array $lines): array
    {
        $at = [];
        $fence = null;

        foreach ($lines as $number => $line) {
            // ⚠️ A FENCE CLOSES ONLY ON ITS OWN CHARACTER, and on at least as
            // many of them as opened it — which is what stops a ``` inside a
            // ~~~ block ending it, and the reverse.
            if (preg_match('/^[ \t]*(`{3,}|~{3,})/', $line, $found) === 1) {
                $mark = $found[1][0];

                if ($fence === null) {
                    $fence = ['char' => $mark, 'length' => strlen($found[1])];

                    continue;
                }

                if ($mark === $fence['char'] && strlen($found[1]) >= $fence['length']) {
                    $fence = null;
                }

                continue;
            }

            if ($fence !== null) {
                continue;
            }

            if (preg_match(self::MARKER, $line) === 1) {
                $at[] = $number;
            }
        }

        return $at;
    }

    /**
     * Put the lines back together with the endings the source used.
     *
     * @param string $source
     * @param array<int, string> $lines
     * @return string
     */
    private static function rejoin(string $source, array $lines): string
    {
        preg_match_all('/\R/', $source, $endings);

        $out = '';

        foreach ($lines as $number => $line) {
            $out .= $line . ($endings[0][$number] ?? '');
        }

        return $out;
    }
}
