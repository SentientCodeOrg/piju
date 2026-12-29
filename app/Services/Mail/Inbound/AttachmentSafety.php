<?php

namespace App\Services\Mail\Inbound;

/**
 * Filename hygiene for files that arrived by email.
 *
 * Pure: string in, string/bool out.
 *
 * ⚠️ The extension check looks at EVERY dot-segment, not just the last one —
 * `photo.pdf.exe` and `invoice.exe.pdf` both trip it. A last-segment-only
 * check is the classic miss.
 *
 * ⚠️ This gates INGESTION only. It is not a substitute for the download side
 * serving `application/octet-stream` with `Content-Disposition: attachment`:
 * the sender's declared MIME type is attacker-controlled and must never be
 * echoed back as a response Content-Type.
 */
class AttachmentSafety
{
    /**
     * @param string[] $blockedExtensions Lower-case, no leading dot.
     */
    public function __construct(private array $blockedExtensions = [])
    {
    }

    /**
     * Whether any dot-segment of the name is a blocked extension.
     */
    public function isBlocked(string $filename): bool
    {
        $blocked = array_map('strtolower', $this->blockedExtensions);
        $segments = explode('.', strtolower($filename));
        array_shift($segments); // the stem is not an extension

        foreach ($segments as $segment) {
            if (in_array(trim($segment), $blocked, true)) {
                return true;
            }
        }

        return false;
    }

    /**
     * Storage-safe filename: ASCII-ish, no path traversal, no leading dots,
     * length-capped. Never returns an empty string.
     */
    public function sanitizeFilename(string $filename): string
    {
        $name = basename(str_replace('\\', '/', $filename));
        $name = preg_replace('/[^A-Za-z0-9._-]/', '_', $name) ?? '';
        $name = ltrim($name, '.');
        $name = mb_substr($name, 0, 200);

        return $name !== '' ? $name : 'attachment';
    }
}
