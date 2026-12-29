<?php

namespace App\Services\Ai;

/**
 * Parses raw model text into structured results. Deterministic and total —
 * unparseable output yields an empty array, never an exception.
 */
final class AiOutputParser
{
    private const MAX_SUBJECTS = 5;

    /** @return array<int,array{subject:string, preheader:string}> */
    public static function subjectLines(string $raw): array
    {
        $raw = trim($raw);
        // Strip ``` / ```json fences the model sometimes wraps JSON in.
        $raw = trim(preg_replace('/^```(?:json)?|```$/mi', '', $raw) ?? $raw);

        $decoded = json_decode($raw, true);
        if (!is_array($decoded)) {
            return [];
        }

        $out = [];
        foreach ($decoded as $item) {
            if (!is_array($item)) {
                continue;
            }
            $subject = isset($item['subject']) && is_scalar($item['subject']) ? trim((string) $item['subject']) : '';
            $preheader = isset($item['preheader']) && is_scalar($item['preheader']) ? trim((string) $item['preheader']) : '';
            if ($subject === '') {
                continue;
            }
            $out[] = ['subject' => $subject, 'preheader' => $preheader];
            if (count($out) >= self::MAX_SUBJECTS) {
                break;
            }
        }

        return $out;
    }

    public static function plainText(string $raw): string
    {
        return trim($raw);
    }

    /**
     * Decodes a JSON object from raw model text, tolerating ``` / ```json
     * fences and prose around the object. Returns null when the output holds
     * no JSON object.
     *
     * ⚠️ PROSE AROUND THE OBJECT IS NORMAL, NOT MALFORMED. 4l1's first live
     * auto-plan day: the model opened with one Italian sentence ("Guardo i
     * due gap disponibili…") and then emitted a perfectly valid
     * `{"blocks": […]}` — twice, 550 and 740 output tokens — and the strict
     * whole-string decode threw both plans away as 'invalid'. Every caller
     * treats null as failure, so extracting the embedded object only turns
     * some failures into parses; it cannot change the meaning of an answer
     * that already decoded.
     *
     * @param string $raw
     * @return array<string,mixed>|null
     */
    public static function jsonObject(string $raw): ?array
    {
        $raw = trim($raw);
        $raw = trim(preg_replace('/^```(?:json)?|```$/mi', '', $raw) ?? $raw);

        $decoded = json_decode($raw, true);

        if (is_array($decoded) && !array_is_list($decoded)) {
            return $decoded;
        }

        return self::embeddedObject($raw);
    }

    /**
     * The first balanced `{…}` in the text that decodes to a JSON object.
     * Brace-counting is string-aware, so `{` and `}` inside JSON strings do
     * not end the scan; a candidate that fails to decode (a stray `{` in the
     * surrounding prose) moves the scan past it and tries again.
     *
     * @param string $raw
     * @return array<string,mixed>|null
     */
    private static function embeddedObject(string $raw): ?array
    {
        $offset = 0;

        while (($start = strpos($raw, '{', $offset)) !== false) {
            $depth = 0;
            $inString = false;
            $escaped = false;
            $length = strlen($raw);

            for ($i = $start; $i < $length; $i++) {
                $char = $raw[$i];

                if ($inString) {
                    if ($escaped) {
                        $escaped = false;
                    } elseif ($char === '\\') {
                        $escaped = true;
                    } elseif ($char === '"') {
                        $inString = false;
                    }

                    continue;
                }

                if ($char === '"') {
                    $inString = true;
                } elseif ($char === '{') {
                    $depth++;
                } elseif ($char === '}') {
                    $depth--;

                    if ($depth === 0) {
                        $decoded = json_decode(substr($raw, $start, $i - $start + 1), true);

                        if (is_array($decoded) && !array_is_list($decoded)) {
                            return $decoded;
                        }

                        break;
                    }
                }
            }

            $offset = $start + 1;
        }

        return null;
    }

    /**
     * Strips ``` fences the model sometimes wraps output in despite
     * instructions. Shared by every module whose surfaces return HTML.
     *
     * @param string $raw Raw model output.
     * @return string The output with leading/trailing fences removed.
     */
    public static function stripFences(string $raw): string
    {
        $raw = trim($raw);

        return trim(preg_replace('/^```[a-z]*|```$/mi', '', $raw) ?? $raw);
    }
}
