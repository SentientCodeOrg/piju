<?php

namespace App\Support;

use App\Services\Ai\TaskPlanPrompts;
use Illuminate\Http\Request;

/**
 * How much material one "Plan with AI" press may carry — the ONE answer.
 *
 * Three numbers, and every one of them has three claimants: the panel's hint,
 * the controller's refusal, and PHP itself. They must agree or the feature
 * lies to somebody.
 *
 * ⚠️ PHP'S OWN LIMITS ARE THE ONES THAT ACTUALLY BITE, and they are lower than
 * a hand-picked constant more often than not. Stock PHP ships
 * `upload_max_filesize=2M` and `post_max_size=8M`; the constants in
 * {@see TaskPlanPrompts} are 5 MB and 12 MB. On such a machine:
 *
 *   - a 3 MB PDF never reaches `droppedFiles()` as a valid upload, so a panel
 *     advertising "5 MB each" refuses a file it had just promised to take;
 *   - a 10 MB drop exceeds `post_max_size`, and PHP DISCARDS THE WHOLE BODY —
 *     `$_POST` and `$_FILES` both arrive empty. The endpoint then sees no text
 *     and no files and answers "There is nothing to read yet" to somebody who
 *     has plainly just dropped ten megabytes, which is the most confusing
 *     sentence available.
 *
 * So the effective cap is the SMALLEST of what the product asked for, what the
 * instance configured, and what PHP will actually carry — and
 * {@see bodyWasDiscarded()} is how the second case is told apart from a genuine
 * empty drop.
 *
 * ⚠️ AND THE BLOCKED-EXTENSION LIST IS THE ATTACHMENTS' OWN. `config/tasks.php`
 * already refuses `exe`, `php`, `js` and the rest on every attachment upload;
 * a second door into the same product that took them because its own allowlist
 * happened to include `.js` would be that list quietly stopping being the
 * answer. Checked against EVERY dot-segment, as the attachment path does.
 *
 * @package App\Support
 */
final class PlanWithAiLimits
{
    /**
     * How many files one press may carry.
     *
     * ⚠️ `max_file_uploads` IS IN HERE TOO. PHP silently drops files past that
     * ini value rather than erroring, so a limit above it would offer a sixth
     * slot whose file vanishes without a word.
     *
     * @return int
     */
    public static function files(): int
    {
        return self::narrow(
            (int) (config('tasks.plan_with_ai_max_files') ?: TaskPlanPrompts::MAX_FILES),
            (int) ini_get('max_file_uploads')
        );
    }

    /**
     * The largest single file, in bytes.
     *
     * @return int
     */
    public static function fileBytes(): int
    {
        $wanted = self::megabytes(
            config('tasks.plan_with_ai_max_file_mb'),
            TaskPlanPrompts::MAX_FILE_BYTES
        );

        return self::narrowedBy($wanted, 'upload_max_filesize');
    }

    /**
     * The largest the whole drop may be, in bytes.
     *
     * ⚠️ MEASURED AGAINST `post_max_size`, WHICH COVERS THE TEXT TOO. The
     * pasted notes travel in the same body, so a drop that only just fits on
     * its own can still be discarded beside 40 000 characters of brief. Both
     * halves are why this is a separate number from {@see fileBytes()}.
     *
     * @return int
     */
    public static function totalBytes(): int
    {
        $wanted = self::megabytes(
            config('tasks.plan_with_ai_max_total_mb'),
            TaskPlanPrompts::MAX_TOTAL_BYTES
        );

        return self::narrowedBy($wanted, 'post_max_size');
    }

    /** The largest single file, in whole megabytes, for the panel's hint. */
    public static function fileMegabytes(): int
    {
        return max(1, (int) floor(self::fileBytes() / (1024 * 1024)));
    }

    /**
     * Whether PHP threw this request's body away for being too big.
     *
     * ⚠️ THE ONLY EVIDENCE LEFT IS `CONTENT_LENGTH`. Past `post_max_size` PHP
     * parses nothing: `$_POST` and `$_FILES` are empty, no exception is raised
     * and no error is recorded anywhere the application can read — the header
     * the client sent is the one thing that survives, and it still says how
     * much was on the wire.
     *
     * ⚠️ ASKED ONLY WHEN EVERYTHING ELSE IS EMPTY. A request whose body parsed
     * fine may legitimately be large, and this must never override a real
     * answer with a size complaint.
     *
     * @param Request $request
     * @param int|null $postMax The ceiling, in bytes. Production omits it.
     * @return bool
     */
    public static function bodyWasDiscarded(Request $request, ?int $postMax = null): bool
    {
        // ⚠️ THE CAP IS AN ARGUMENT SO THIS CAN BE TESTED AT ALL.
        // `post_max_size` is `PHP_INI_PERDIR` — `ini_set()` cannot move it at
        // runtime — so a test that could not name the ceiling could not
        // exercise either side of this decision. Production passes nothing and
        // reads the real one.
        $post = $postMax ?? self::iniBytes('post_max_size');

        if ($post <= 0) {
            return false;
        }

        // ⚠️ THE HEADER BAG FIRST. Symfony fills `content-length` from the
        // server's own `CONTENT_LENGTH` in production, and it is the one place
        // a test can put a figure that says "this much was on the wire" without
        // actually sending it — which is the only way to exercise a case whose
        // whole nature is that the body never arrived.
        $sent = (int) ($request->headers->get('Content-Length') ?? $request->server('CONTENT_LENGTH') ?? 0);

        return $sent > $post;
    }

    /**
     * Whether the attachments' own blocked-extension list refuses this name.
     *
     * ⚠️ EVERY DOT-SEGMENT, NOT THE LAST — `config/tasks.php` states the reason:
     * `photo.pdf.exe` is the shape this catches.
     *
     * @param string $name The client's filename.
     * @return bool
     */
    public static function isBlocked(string $name): bool
    {
        $blocked = (array) config('tasks.attachment_blocked_extensions', []);

        if ($blocked === []) {
            return false;
        }

        $blocked = array_map('strtolower', $blocked);

        foreach (array_slice(explode('.', strtolower($name)), 1) as $segment) {
            if (in_array(trim($segment), $blocked, true)) {
                return true;
            }
        }

        return false;
    }

    /**
     * A configured megabyte figure as bytes, or the default.
     *
     * @param mixed $configured
     * @param int $default In bytes.
     * @return int
     */
    private static function megabytes(mixed $configured, int $default): int
    {
        if (!is_numeric($configured) || (int) $configured <= 0) {
            return $default;
        }

        return (int) $configured * 1024 * 1024;
    }

    /**
     * One wanted figure, narrowed by a PHP ini limit where that limit is real.
     *
     * `0` and `-1` both mean "no limit" in these settings, and neither may be
     * read as "nothing gets through".
     *
     * @param int $wanted
     * @param string $setting
     * @return int
     */
    private static function narrowedBy(int $wanted, string $setting): int
    {
        return self::narrow($wanted, self::iniBytes($setting));
    }

    /**
     * One wanted figure against one PHP ceiling: the smaller, or the wanted one
     * where PHP has no ceiling at all.
     *
     * ⚠️ PURE AND PUBLIC because the ini settings it exists to fold cannot be
     * moved at runtime — `upload_max_filesize`, `post_max_size` and
     * `max_file_uploads` are all `PHP_INI_PERDIR`, so the RULE can only be
     * tested apart from the reading.
     *
     * @param int $wanted
     * @param int $php Zero where there is no limit.
     * @return int
     */
    public static function narrow(int $wanted, int $php): int
    {
        return $php > 0 ? min($wanted, $php) : $wanted;
    }

    /**
     * One ini shorthand — `2M`, `512K`, `1G`, `8388608` — as bytes.
     *
     * @param string $setting
     * @return int Zero where the setting is unlimited or unreadable.
     */
    public static function iniBytes(string $setting): int
    {
        return self::bytesOf((string) ini_get($setting));
    }

    /**
     * One ini shorthand — `2M`, `512K`, `1G`, `8388608` — as bytes.
     *
     * ⚠️ TAKES THE STRING RATHER THAN THE SETTING NAME, for {@see narrow()}'s
     * reason: the settings this parses cannot be moved at runtime, so a parser
     * that read them itself could not be tested on the shapes that matter.
     *
     * @param string $shorthand
     * @return int Zero where the value is unlimited or unreadable.
     */
    public static function bytesOf(string $shorthand): int
    {
        $raw = trim($shorthand);

        if ($raw === '' || $raw === '-1' || $raw === '0') {
            return 0;
        }

        $unit = strtolower(substr($raw, -1));
        $number = (int) $raw;

        return match ($unit) {
            'g' => $number * 1024 * 1024 * 1024,
            'm' => $number * 1024 * 1024,
            'k' => $number * 1024,
            default => $number,
        };
    }
}
