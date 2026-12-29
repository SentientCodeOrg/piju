<?php

namespace App\Mcp;

use App\Services\Links\LinkRefused;
use App\Services\Links\LinkTarget;
use App\Services\Links\OutboundUrlGuard;
use Closure;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\RateLimiter;
use Laravel\Mcp\Request;
use Laravel\Mcp\Response;
use Throwable;

/**
 * "The file's bytes OR a public https link" for the tools that take a file
 * (`import_note`, `attach_file`): one place for the strict base64, the guard,
 * the pinned fetch and the byte cap.
 *
 * ⚠️ ONE FETCH BUDGET PER PERSON, shared by every tool using this: the cost is
 * the server's outbound request, so alternating tools must not double it.
 *
 * ⚠️ THE ORDER IS THE POINT. Name check, then (length check, then decode) or
 * (guard, then fetch): a refused file costs nothing, and nothing larger than
 * `$maxBytes` (+1 to detect it) is ever buffered.
 *
 * @package App\Mcp
 */
trait ReadsFileArgument
{
    /** URL fetches per person per minute. */
    private const FETCHES_PER_MINUTE = 20;

    /** @return array<string, string> The validation rules for the three file arguments. */
    protected function fileRules(): array
    {
        return ['filename' => 'nullable|string|max:255', 'url' => 'nullable|string|max:2048', 'content_base64' => 'nullable|string'];
    }

    /**
     * @param Closure(string): ?string $nameError A refusal sentence for an unacceptable file name, or null.
     * @param string $tooBig The sentence for a file over `$maxBytes`.
     * @param int $timeout Total seconds for a URL fetch.
     * @param bool $toTemp Write the bytes to a temp file as they arrive (decoded or fetched) instead of holding them in memory.
     * @return array{0: string, 1: string}|Response [filename, bytes] — or, with `$toTemp`, [filename, temp path the CALLER must unlink] — or the refusal.
     */
    protected function fileArgument(Request $request, int $actor, int $maxBytes, int $timeout, Closure $nameError, string $tooBig, bool $toTemp = false): array|Response
    {
        $base64 = (string) $request->get('content_base64');

        // Line-wrapped base64 is common; the whitespace is not payload. No copy of a 34 MB string unless there is some.
        if (strpbrk($base64, " \t\r\n\v\f") !== false) {
            $base64 = (string) preg_replace('/\s+/', '', $base64);
        }

        $url = $request->get('url');

        if ((filled($base64) ? 1 : 0) + (filled($url) ? 1 : 0) !== 1) {
            return Response::error(__('api.mcp_import_source'));
        }

        $filename = (string) $request->get('filename', '');

        if (filled($url) && $filename === '') {
            $filename = rawurldecode(basename((string) parse_url($url, PHP_URL_PATH)));
        }

        // Before any fetch or decode: an unsupported file costs nothing.
        if (($error = $nameError($filename)) !== null) {
            return Response::error($error);
        }

        // Before decoding, so a huge string costs a length check and nothing else.
        if (filled($base64) && strlen($base64) > intdiv($maxBytes * 4, 3) + 8) {
            return Response::error($tooBig);
        }

        $path = null;
        $into = null;

        if ($toTemp) {
            $path = tempnam(sys_get_temp_dir(), 'piju-attach');
            $into = $path === false ? false : fopen($path, 'wb');

            if ($into === false) {
                $path === false || @unlink($path);

                return Response::error(__('api.attachment_refused'));
            }
        }

        try {
            $result = filled($url)
                ? $this->fetchFile($url, $actor, $maxBytes, $timeout, $tooBig, $into)
                : $this->decodeFile($base64, $maxBytes, $tooBig, $into);

            if (!$result instanceof Response && $into !== null) {
                // A short write (disk full) must not become a truncated attachment.
                $ok = fflush($into) && (int) fstat($into)['size'] === $result;
                $result = $ok ? $result : Response::error(__('api.attachment_refused'));
            }
        } catch (Throwable $e) {
            $this->discard($into, $path);

            throw $e;
        }

        if ($result instanceof Response) {
            $this->discard($into, $path);

            return $result;
        }

        if ($into === null) {
            return [$filename, $result];
        }

        fclose($into);

        return [$filename, $path];
    }

    /** @param resource|null $into */
    private function discard($into, ?string $path): void
    {
        is_resource($into) && fclose($into);
        $path === null || @unlink($path);
    }

    /**
     * The decoded file: its bytes, or — with `$into` — its LENGTH, the bytes having gone to the file.
     *
     * ⚠️ STRICT BY HAND. `convert.base64-decode` skips bytes it does not know (`QUJD!!` decodes), so the
     * alphabet and the padding are checked first, with `strspn()`, which copies nothing.
     *
     * @param resource|null $into
     */
    private function decodeFile(string $base64, int $maxBytes, string $tooBig, $into): string|int|Response
    {
        $n = strlen($base64);
        $body = strspn($base64, 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/');
        $pad = $n - $body;
        $valid = $pad <= 2 && substr($base64, $body) === str_repeat('=', $pad) && ($pad === 0 ? $n % 4 !== 1 : $n % 4 === 0);

        if (!$valid) {
            return Response::error(__('api.mcp_import_base64'));
        }

        $length = intdiv($n * 3, 4) - $pad;

        if ($length > $maxBytes) {
            return Response::error($tooBig);
        }

        if ($into === null) {
            $bytes = base64_decode($base64, true);

            return $bytes === false ? Response::error(__('api.mcp_import_base64')) : $bytes;
        }

        $filter = stream_filter_append($into, 'convert.base64-decode', STREAM_FILTER_WRITE);

        // 1 MiB, a multiple of 4: the filter holds a few bytes across writes, never the whole string.
        for ($i = 0; $i < $n; $i += 1048576) {
            $chunk = substr($base64, $i, 1048576);

            if (@fwrite($into, $chunk) !== strlen($chunk)) {
                return Response::error(__('api.attachment_refused'));
            }
        }

        // Flushes the last quantum through the filter.
        stream_filter_remove($filter);

        return $length;
    }

    /**
     * The body at `$url` (or, with `$into`, its length once written there), or the refusal. Nothing the guard or the cap refuses is ever fetched.
     *
     * ⚠️ AT MOST TWO FETCHES IN FLIGHT PER PERSON. The minute budget limits starts, not how long each holds an Apache worker.
     *
     * @param resource|null $into
     */
    private function fetchFile(string $url, int $actor, int $maxBytes, int $timeout, string $tooBig, $into = null): string|int|Response
    {
        if (!RateLimiter::attempt('mcp-import-url:' . $actor, self::FETCHES_PER_MINUTE, static fn () => true)) {
            return Response::error(__('api.mcp_import_rate'));
        }

        if (!str_starts_with(strtolower(trim($url)), 'https://')) {
            return Response::error(__('api.mcp_import_url_refused'));
        }

        $lock = null;

        foreach ([0, 1] as $slot) {
            $held = Cache::lock('mcp-fetch:' . $actor . ':' . $slot, $timeout + 10);

            if ($held->get()) {
                $lock = $held;
                break;
            }
        }

        if ($lock === null) {
            return Response::error(__('api.mcp_import_rate'));
        }

        try {
            $target = $this->target($url);
            [$response, $body] = $target->get(
                Http::withHeaders(['User-Agent' => 'PiJu-Import/1'])->connectTimeout(3)->timeout($timeout),
                $maxBytes,
                $into
            );
        } catch (LinkRefused) {
            return Response::error(__('api.mcp_import_url_refused'));
        } catch (Throwable) {
            return Response::error(__('api.mcp_import_fetch_failed'));
        } finally {
            $lock->release();
        }

        if ($response->status() !== 200) {
            return Response::error(__('api.mcp_import_fetch_failed'));
        }

        $size = $into === null ? strlen($body) : (int) fstat($into)['size'];

        return $size > $maxBytes ? Response::error($tooBig) : ($into === null ? $body : $size);
    }

    /** The one seam: tests bind a subclass to reach a local server the guard rightly refuses. */
    protected function target(string $url): LinkTarget
    {
        return app(OutboundUrlGuard::class)->allow($url);
    }
}
