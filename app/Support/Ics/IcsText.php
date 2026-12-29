<?php

namespace App\Support\Ics;

/**
 * The two rules every iCalendar line obeys: escape it, then fold it.
 *
 * ⚠️ SHARED BECAUSE THERE ARE TWO WRITERS NOW. The newsletter's add-to-calendar
 * block ({@see \App\Services\Newsletter\CalendarLinkService}) had these as
 * private statics for a year; the Tasks module's subscribable feed
 * ({@see \App\Services\TaskIcsCalendar}) needs the identical pair, and a
 * second copy of an escaping rule is the kind of duplicate that stays wrong on
 * one side for years — the failure is not a crash, it is one client somewhere
 * refusing one calendar.
 *
 * @package App\Support\Ics
 */
final class IcsText
{
    /**
     * Octets a content line may occupy before it has to be folded.
     */
    public const LINE_LIMIT = 75;

    /**
     * TEXT escaping per RFC 5545 §3.3.11: backslash, semicolon, comma; real
     * newlines become the literal sequence \n.
     *
     * @param string $value
     * @return string
     */
    public static function escape(string $value): string
    {
        $value = str_replace(["\\", ';', ','], ["\\\\", '\;', '\,'], $value);

        return str_replace(["\r\n", "\r", "\n"], '\n', $value);
    }

    /**
     * Fold a content line at 75 octets (continuations prefixed with a space),
     * never splitting inside a UTF-8 sequence.
     *
     * ⚠️ OCTETS, NOT CHARACTERS, and the difference is the whole method. The
     * limit is a byte count, so a line of accented text folds earlier than its
     * length suggests — and a cut landing between the two bytes of "à" produces
     * a calendar some clients reject outright rather than one with a mojibake
     * character in it.
     *
     * @param string $line
     * @return string
     */
    public static function fold(string $line): string
    {
        if (strlen($line) <= self::LINE_LIMIT) {
            return $line;
        }

        $out = [];
        // First line: 75 octets; continuations lead with a space -> 74 payload.
        $limit = self::LINE_LIMIT;

        while (strlen($line) > $limit) {
            $cut = $limit;
            while ($cut > 0 && (ord($line[$cut]) & 0xC0) === 0x80) {
                $cut--;
            }
            $out[] = substr($line, 0, $cut);
            $line = ' ' . substr($line, $cut);
        }

        $out[] = $line;

        return implode("\r\n", $out);
    }
}
