<?php

/**
 * The application log — the system section, superadmins only.
 *
 * What just went wrong, without a shell: the last entries of `laravel.log`,
 * newest first, filtered by level and by a word. It reads the tail of the
 * file and nothing more ({@see LogTail}), and it writes nothing.
 *
 * ⚠️ THE LOG IS THE ONE PLACE A SECRET CAN LAND BY ACCIDENT — a bound query
 * parameter, a bearer token in a dumped request — which is why this page is
 * in the system section and not one click further out. Nothing here is a
 * way to download the file; it is the last two megabytes, rendered.
 *
 * ⚠️ AND THAT IS ALSO WHY IT CAN BE EMPTIED. A secret that reached the log is
 * on disk until somebody removes it, and the only remedy was a shell on the
 * production host — so the page that shows the accident had no way to end it.
 * {@see purge()}.
 *
 * @package App\Http\Controllers
 */

namespace App\Http\Controllers;

use App\Http\Controllers\Concerns\RendersSystemScreen;
use App\Services\System\LogTail;
use App\Services\SystemAudit;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Inertia\Response as InertiaResponse;

class SystemLogController extends Controller
{
    use RendersSystemScreen;

    /** Entries drawn at most, after filtering. */
    private const LIMIT = 200;

    public function __construct(private readonly SystemAudit $audit)
    {
    }

    /**
     * GET /system/log
     */
    public function show(Request $request): InertiaResponse
    {
        // ⚠️ THE FILE IS CHOSEN FROM A LIST, NEVER FROM THE QUERY STRING AS A
        // PATH. `file` is a basename matched against what the logs directory
        // actually holds; anything else is the default log.
        $files = $this->files();
        $asked = $request->query('file');
        $file = is_string($asked) && in_array($asked, $files, true) ? $asked : 'laravel.log';

        $level = $request->query('level');
        $level = is_string($level) && in_array($level, LogTail::LEVELS, true) ? $level : '';

        $query = $request->query('q');
        $query = is_string($query) ? trim($query) : '';

        $tail = LogTail::read(storage_path('logs/' . $file));

        $entries = array_values(array_filter($tail['entries'], static function (array $entry) use ($level, $query): bool {
            if ($level !== '' && $entry['level'] !== $level) {
                return false;
            }

            return $query === ''
                || stripos($entry['message'], $query) !== false
                || stripos($entry['detail'], $query) !== false;
        }));

        $shown = array_slice($entries, 0, self::LIMIT);

        // ⚠️ THE SAME `$mb` CLOSURE `system-log-body.blade.php` USED —
        // `number_format` with PHP's own default separators, never
        // `App\Support\Formatter::number()`, which would read the tenant's
        // configured separators for a page that has none.
        $mb = static fn (int $bytes): string => number_format($bytes / 1048576, 1) . ' MB';

        // ⚠️ THE SAME THREE-WAY MAPPING THE BLADE PARTIAL'S OWN `$tone`
        // CLOSURE MADE — this is the one place it is decided; the view only
        // draws the chip it is told to.
        $tone = static fn (string $level): ?string => match ($level) {
            'emergency', 'alert', 'critical', 'error' => 'error',
            'warning', 'notice' => 'warning',
            default => null,
        };

        return $this->systemScreen($request, 'System/Log', __('app.system_log'), [
            'entries' => array_map(static fn (array $entry): array => [
                'at' => $entry['at'],
                'level' => $entry['level'],
                'levelTone' => $tone($entry['level']),
                'message' => $entry['message'],
                'detail' => $entry['detail'],
            ], $shown),
            'files' => $files,
            'file' => $file,
            'levels' => LogTail::LEVELS,
            'level' => $level,
            'query' => $query,
            'dateline' => __('app.log_dateline'),
            'windowNote' => __('app.log_window_note', [
                'file' => $file,
                'size' => $mb($tail['size']),
                'read' => $mb($tail['read']),
            ]),
            'cappedNote' => count($entries) > count($shown)
                ? __('app.log_capped', ['shown' => count($shown), 'matched' => count($entries)])
                : null,
            'labels' => [
                'fileLabel' => __('app.log_file_label'),
                'levelLabel' => __('app.log_level_label'),
                'levelAny' => __('app.log_level_any'),
                'queryPlaceholder' => __('app.log_query_placeholder'),
                'filter' => __('app.log_filter'),
                'purge' => __('app.system_log_purge'),
                'purgeBody' => __('app.system_log_purge_body', ['file' => $file]),
                'purgeNote' => __('app.system_log_purge_note'),
                'cancel' => __('app.js.confirm_cancel'),
                'empty' => __('app.log_empty'),
                'showDetail' => __('app.system_log_show_detail'),
                'hideDetail' => __('app.system_log_hide_detail'),
            ],
        ]);
    }

    /**
     * POST /system/log/purge
     *
     * ⚠️ TRUNCATED, NOT UNLINKED. Monolog holds the file open for the life of
     * the process: deleting it leaves the handle writing to an inode with no
     * name, so every entry after this vanishes and the page reports an empty
     * log that is being written to. `ftruncate` keeps the inode, so the next
     * line lands in the file everybody is reading.
     *
     * ⚠️ THE FILE IS CHOSEN FROM THE LIST, NEVER TAKEN AS A PATH — the same
     * rule {@see show()} states. A basename matched against what the logs
     * directory actually holds; anything else is refused rather than defaulted,
     * because this one writes.
     *
     * ⚠️ NO UNDO, AND NONE IS OFFERED. Keeping a copy to undo from is keeping
     * the secret this exists to remove.
     *
     * @param Request $request
     * @return RedirectResponse
     */
    public function purge(Request $request): RedirectResponse
    {
        $asked = $request->input('file');

        if (!is_string($asked) || !in_array($asked, $this->files(), true)) {
            $this->setFlashMessage(__('app.system_log_unknown_file'), 'error');

            return redirect('/system/log');
        }

        $path = storage_path('logs/' . $asked);

        // ⚠️ MEASURED BEFORE THE TRUNCATE, because afterwards there is nothing
        // left to measure and "how much went" is the only fact about an
        // emptied log that survives it.
        $was = is_file($path) ? (int) @filesize($path) : 0;

        $handle = is_file($path) ? @fopen($path, 'r+') : false;

        if ($handle === false) {
            $this->setFlashMessage(__('app.system_log_empty_failed'), 'error');

            return redirect('/system/log?' . http_build_query(['file' => $asked]));
        }

        // ⚠️ LOCKED, BECAUSE THE QUEUE AND THE WEB PROCESS BOTH WRITE HERE. An
        // unlocked truncate between another process's seek and its write leaves
        // that entry at the old offset, and the file gets a hole of NUL bytes
        // that LogTail reads as one enormous unparsable entry.
        if (flock($handle, LOCK_EX)) {
            ftruncate($handle, 0);
            fflush($handle);
            flock($handle, LOCK_UN);
        }

        fclose($handle);

        // ⚠️ THE ENTRY THAT COULD NOT LIVE IN THE LOG. Emptying it was recorded
        // in the file it had just emptied, which is to say nowhere — the one
        // screen in the product with no undo was also the one whose use left no
        // trace. It goes in a table instead, and the table is never purged.
        $this->audit->product(SystemAudit::LOG_EMPTIED, $asked, ['bytes' => $was]);

        $this->setFlashMessage(__('app.system_log_emptied', ['file' => $asked]), 'success');

        return redirect('/system/log?' . http_build_query(['file' => $asked]));
    }

    /**
     * The log files there are, newest first — one for the single channel,
     * one per day for the daily one.
     *
     * @return array<int, string> Basenames.
     */
    private function files(): array
    {
        $names = array_map('basename', glob(storage_path('logs/*.log')) ?: []);
        rsort($names);

        if (!in_array('laravel.log', $names, true)) {
            array_unshift($names, 'laravel.log');
        }

        return array_values($names);
    }
}
