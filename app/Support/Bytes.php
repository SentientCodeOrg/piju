<?php

namespace App\Support;

/**
 * A byte count in the largest unit that leaves a number worth reading.
 *
 * Lifted out of `FormUploadPolicy`, which had the only implementation, once a
 * second caller wanted it: two formatters in one codebase means the next caller
 * picks one at random and the same number renders differently on two screens.
 *
 * ⚠️ TRUNCATED, NEVER ROUNDED UP. The original reason is `FormUploadPolicy`'s:
 * it renders a LIMIT, and "1.1 MB" for a 1.05 MB ceiling promises room the next
 * upload is then refused for. That rule is kept here rather than made an option,
 * because a size that reads slightly small is harmless everywhere and a size
 * that reads slightly large is wrong wherever it is a bound.
 *
 * @package App\Support
 */
class Bytes
{
    /**
     * Units above bytes, largest first.
     *
     * @var array<int, string>
     */
    private const UNITS = [
        1024 * 1024 * 1024 * 1024 => 'TB',
        1024 * 1024 * 1024 => 'GB',
        1024 * 1024 => 'MB',
        1024 => 'KB',
    ];

    /**
     * Format a byte count for a human.
     *
     * @param int $bytes
     * @return string
     */
    public static function human(int $bytes): string
    {
        foreach (self::UNITS as $unit => $suffix) {
            if ($bytes >= $unit) {
                $value = floor($bytes / $unit * 10) / 10;

                return (fmod($value, 1.0) === 0.0 ? (string) (int) $value : number_format($value, 1)) . ' ' . $suffix;
            }
        }

        return $bytes . ' B';
    }
}
