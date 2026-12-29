<?php

namespace App\Services\System;

/**
 * The tail of a Laravel log, as entries.
 *
 * ⚠️ THE TAIL, NEVER THE FILE. The production log is a single file that is
 * never rotated and is hundreds of megabytes; reading it whole to show the
 * last hundred entries would be a page that takes the site down. This seeks
 * to the last `$window` bytes, drops the partial entry that lands at the cut,
 * and parses what is left.
 *
 * ⚠️ PARSED BY THE HEADER LINE ONLY. A Laravel entry starts
 * `[YYYY-MM-DD HH:MM:SS] env.LEVEL: message`, and everything up to the next
 * such line — the JSON context, the stack trace — is that entry's detail. No
 * other line shape is assumed, so a line the application wrote by hand (or a
 * PHP fatal from before the framework booted) rides along as detail of
 * whatever entry came before it, which is where a reader would look for it.
 */
final class LogTail
{
    public const LEVELS = ['emergency', 'alert', 'critical', 'error', 'warning', 'notice', 'info', 'debug'];

    /** Bytes read from the end of the file. */
    public const WINDOW = 2 * 1024 * 1024;

    /**
     * @param string $path
     * @param int $window
     * @return array{entries: array<int, array{at: string, level: string, message: string, detail: string}>, size: int, read: int, truncated: bool}
     */
    public static function read(string $path, int $window = self::WINDOW): array
    {
        if (!is_file($path) || !is_readable($path)) {
            return ['entries' => [], 'size' => 0, 'read' => 0, 'truncated' => false];
        }

        $size = (int) filesize($path);
        $start = max(0, $size - $window);
        $handle = fopen($path, 'rb');

        if ($handle === false) {
            return ['entries' => [], 'size' => $size, 'read' => 0, 'truncated' => false];
        }

        try {
            if ($start > 0) {
                fseek($handle, $start);
            }

            $text = (string) stream_get_contents($handle);
        } finally {
            fclose($handle);
        }

        return [
            'entries' => array_reverse(self::parse($text)),
            'size' => $size,
            'read' => strlen($text),
            'truncated' => $start > 0,
        ];
    }

    /**
     * @return array<int, array{at: string, level: string, message: string, detail: string}>
     */
    private static function parse(string $text): array
    {
        $pattern = '/^\[(\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2})\] \w+\.([A-Z]+): /m';
        $entries = [];
        $matches = [];

        preg_match_all($pattern, $text, $matches, PREG_OFFSET_CAPTURE | PREG_SET_ORDER);

        foreach ($matches as $i => $m) {
            $headStart = $m[0][1];
            $bodyStart = $headStart + strlen($m[0][0]);
            $end = isset($matches[$i + 1]) ? $matches[$i + 1][0][1] : strlen($text);
            $body = rtrim(substr($text, $bodyStart, $end - $bodyStart), "\n");

            // The message is the first line; the JSON context Laravel appends
            // on that same line is detail, so the summary stays one sentence.
            $newline = strpos($body, "\n");
            $firstLine = $newline === false ? $body : substr($body, 0, $newline);
            $brace = strpos($firstLine, ' {"');
            $message = $brace === false ? $firstLine : substr($firstLine, 0, $brace);
            $detail = trim(substr($body, strlen($message)));

            $entries[] = [
                'at' => $m[1][0],
                'level' => strtolower($m[2][0]),
                'message' => $message,
                'detail' => $detail,
            ];
        }

        // The bytes before the first header are the tail of an entry that
        // began before the window; there is nothing to say about them.
        return $entries;
    }

    /** What a class name may look like, after JSON-unescaping. */
    private const CLASS_NAME = '/^[A-Za-z_][A-Za-z0-9_]*(\\\\[A-Za-z_][A-Za-z0-9_]*)*$/';

    /** What an origin may look like once made relative. */
    private const ORIGIN = '/^[A-Za-z0-9_.\/-]+\.php:\d+$/';

    /**
     * The exception class and the file:line it came from, and nothing else.
     *
     * ⚠️ THE OUTPUT VALIDATORS ARE WHAT MAKE "CANNOT LEAK" TRUE, not the parse:
     * a log entry carries bound parameters, addresses and task text, so every
     * answer is either a string that passed a strict pattern or null. The
     * message is never emitted. Read from the detail (the JSON context and the
     * trace, which the application's own handler wrote), never the message,
     * which can contain anything.
     *
     * @param string $detail an entry's `detail`
     * @return array{exception: ?string, origin: ?string}
     */
    public static function exceptionOf(string $detail): array
    {
        $class = null;

        // Laravel writes the class JSON-escaped (two backslashes per separator).
        // ⚠️ THE LAST MATCH, AND ONLY A REAL THROWABLE: the handler appends its
        // context AFTER the message, while the message can hold a fake of its
        // own (a bound task title in a QueryException). A name the application
        // cannot load as a Throwable is attacker text, so it is dropped.
        if (preg_match_all('/"exception":"\[object\] \(([^\s(]+)\(/', $detail, $found) > 0) {
            $candidate = str_replace('\\\\', '\\', end($found[1]));

            if (preg_match(self::CLASS_NAME, $candidate) === 1 && class_exists($candidate) && is_subclass_of($candidate, \Throwable::class)) {
                $class = $candidate;
            }
        }

        // Candidates in order of trust: the trace's first frames, then every
        // ` at file:line)` from the LAST (a message precedes the real location
        // and can hold fakes of its own, including a raw newline and a fake
        // `[stacktrace]`). The first that names a real file under base_path()
        // wins; a fake pointing anywhere else is skipped, not believed.
        preg_match_all('/^\[stacktrace\]\R#0 (\/\S+?)\((\d+)\)/m', $detail, $frames, PREG_SET_ORDER);
        preg_match_all('/ at (\/\S+\.php):(\d+)\)/', $detail, $ats, PREG_SET_ORDER);

        $origin = null;

        foreach (array_merge($frames, array_reverse($ats)) as $candidate) {
            if (($origin = self::relative($candidate[1], $candidate[2])) !== null) {
                break;
            }
        }

        return ['exception' => $class, 'origin' => $origin];
    }

    private static function relative(string $path, string $line): ?string
    {
        $real = realpath($path);
        $base = rtrim(base_path(), '/') . '/';

        if ($real === false || !is_file($real) || !str_starts_with($real, $base)) {
            return null;
        }

        $origin = substr($real, strlen($base)) . ':' . $line;

        return preg_match(self::ORIGIN, $origin) === 1 ? $origin : null;
    }
}
