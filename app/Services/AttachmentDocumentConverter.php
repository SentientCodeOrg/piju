<?php

namespace App\Services;

use App\Models\Attachment;
use Illuminate\Support\Facades\Process;
use Illuminate\Support\Facades\Storage;
use Throwable;

/**
 * Turning a document or a spreadsheet into a PDF, so it can be looked at.
 *
 * A .docx and an .xlsx are the two attachments staff exchange most and the two
 * the browser cannot draw. LibreOffice, headless, converts them to PDF once and
 * the result is cached beside the original; from there they reuse the PDF
 * lightbox exactly as a real PDF does.
 *
 * ⚠️ THIS IS NOT A SECURITY BOUNDARY, and must not be treated as one.
 * {@see AttachmentPreview} decides what may be shown at all; this only produces
 * the bytes for the kinds it already allowed. What matters here is the
 * opposite: LibreOffice is a large, complicated parser being pointed at a file
 * an attacker chose, so everything below is about limiting what a bad file can
 * do to the SERVER — a timeout, a size cap, a throwaway profile seeded with
 * LibreOffice's own lockdown settings (no macros, no link updates, no linked
 * graphics, no network via a dead proxy), an import filter pinned to the
 * extension, an emptied environment, and an output directory nothing else
 * writes to.
 *
 * ⚠️ ALL OF THAT IS LIBREOFFICE CONFIGURATION, NOT CONFINEMENT. The process
 * still runs as the web user with its file access and the container's network;
 * the real boundary would be a network-less sandbox around the converter.
 *
 * ⚠️ ABSENCE IS NORMAL. The deploy hook does not rebuild the Docker image, so
 * an instance that has not been rebuilt has no `soffice` at all.
 * {@see self::isAvailable()} is what callers ask before promising a preview,
 * and every path here degrades to "no preview, still a download".
 *
 * @package App\Services
 */
class AttachmentDocumentConverter
{
    /**
     * Where converted PDFs live, relative to the task's own directory.
     *
     * ⚠️ THE LEADING DOT IS WHAT MAKES THIS SAFE. `UploadedFileStore::
     * sanitizeFilename()` does `ltrim($base, '.')`, so no stored attachment can
     * ever be named `.previews` — the directory cannot collide with a file.
     * Inside the task's directory rather than beside it, because
     * {@see TaskPurgeService} reclaims a purged task by removing `tasks/{id}`
     * whole, and a cache anywhere else would outlive the task it describes.
     */
    private const CACHE_DIR = '.previews';

    /**
     * Whether {@see self::isAvailable()} found the binary, memoised per request.
     *
     * @var bool|null
     */
    private ?bool $available = null;

    /**
     * Is there a converter on this instance at all?
     *
     * ⚠️ ASK THIS BEFORE OFFERING A PREVIEW. An instance whose image predates
     * LibreOffice answers false, and a drawer that skipped the question would
     * draw a tile whose every click 404s.
     *
     * @return bool
     */
    public function isAvailable(): bool
    {
        if ($this->available !== null) {
            return $this->available;
        }

        $binary = $this->binary();

        // A path is checked directly; a bare name is looked up the way a shell
        // would.
        //
        // ⚠️ RESOLVED IN PHP, NOT BY RUNNING ANYTHING. The obvious probe —
        // `command -v soffice` — cannot work here: `command` is a SHELL
        // BUILTIN, and Process::run() with an argv array executes the binary
        // directly with no shell to provide it. That probe answered "no
        // converter" on a machine that had one, and the only symptom was
        // documents quietly staying downloads.
        if (str_contains($binary, '/')) {
            return $this->available = is_executable($binary);
        }

        foreach ($this->searchPath() as $directory) {
            if (is_executable(rtrim($directory, '/') . '/' . $binary)) {
                return $this->available = true;
            }
        }

        return $this->available = false;
    }

    /**
     * The directories a bare binary name is looked for in.
     *
     * ⚠️ THE FALLBACK IS NOT DECORATION. A PHP-FPM pool or an Apache started
     * from a unit file can have an empty or minimal PATH, and resolving to
     * "nothing" there would disable the feature on a machine that has
     * LibreOffice installed. These two directories are where every Debian
     * package puts it, and checking them costs two `stat` calls.
     *
     * @return array<int, string>
     */
    private function searchPath(): array
    {
        $path = (string) getenv('PATH');
        $directories = $path === '' ? [] : explode(PATH_SEPARATOR, $path);

        return array_values(array_filter(
            array_unique(array_merge($directories, ['/usr/bin', '/usr/local/bin'])),
            static fn (string $directory): bool => $directory !== ''
        ));
    }

    /**
     * The PDF for this attachment, converting it if it has not been converted.
     *
     * ⚠️ RETURNS NULL RATHER THAN THROWING for every ordinary failure — no
     * converter, source gone, file too big, LibreOffice refused it. The caller
     * is a preview route whose answer to all of those is the same 404, and an
     * exception would turn a document this application simply cannot draw into
     * a 500 in the reader's face.
     *
     * @param Attachment $attachment
     * @return string|null Absolute path to a readable PDF, or null.
     */
    public function pdfFor(Attachment $attachment): ?string
    {
        if (!AttachmentPreview::needsConversion((string) $attachment->filename)) {
            return null;
        }

        $disk = Storage::disk('local');
        $source = $disk->path((string) $attachment->storage_path);

        if (!is_file($source)) {
            return null;
        }

        $cached = $disk->path($this->cachePath($attachment));

        // ⚠️ THE MTIME COMPARISON, not merely `is_file()`. `duplicateTo()`
        // writes a new file into a task directory, and a purge-and-restore or a
        // manual repair can put different bytes under a name that already has a
        // cache entry. A PDF older than its source is stale by definition.
        if (is_file($cached) && filemtime($cached) >= filemtime($source)) {
            return $cached;
        }

        if (!$this->isAvailable() || !$this->withinSizeCap($source)) {
            return null;
        }

        return $this->convert($source, $cached, (string) $attachment->filename);
    }

    /**
     * Remove the cached PDF for an attachment, if there is one.
     *
     * Called when the attachment itself is deleted: the cache is derived from
     * bytes that are about to stop existing, and leaving it behind is a file
     * nothing points at.
     *
     * @param Attachment $attachment
     * @return void
     */
    public function forget(Attachment $attachment): void
    {
        Storage::disk('local')->delete($this->cachePath($attachment));
    }

    /**
     * Where this attachment's converted PDF belongs, relative to the disk.
     *
     * ⚠️ KEYED ON THE STORED NAME, which storage has already made unique within
     * the task and reduced to `[A-Za-z0-9._-]`. The original name is
     * client-supplied and would put an attacker in charge of a path.
     *
     * @param Attachment $attachment
     * @return string
     */
    public function cachePath(Attachment $attachment): string
    {
        return sprintf(
            '%s/%s/%s.pdf',
            // ⚠️ THE FILE'S OWN DIRECTORY, not `task_id`: a note-owned file has none,
            // and `tasks/0/…` would be one cache shared by every note in every
            // workspace. Byte-identical to the old path for every task file.
            dirname((string) $attachment->storage_path),
            self::CACHE_DIR,
            basename((string) $attachment->filename)
        );
    }

    /**
     * Run LibreOffice over one file and put the result where it belongs.
     *
     * @param string $source Absolute path to the stored attachment.
     * @param string $cached Absolute path the PDF should end up at.
     * @param string $storedName The stored filename, for choosing the filter.
     * @return string|null The cached path, or null when nothing usable came out.
     */
    private function convert(string $source, string $cached, string $storedName): ?string
    {
        $workspace = $this->makeWorkspace();

        if ($workspace === null) {
            return null;
        }

        try {
            // ⚠️ NO PROFILE, NO RUN. Without these settings LibreOffice starts
            // on its defaults, which is exactly the unconfined parser this
            // method exists to avoid — so a profile that could not be written
            // is "no preview", never "convert anyway".
            if (!$this->writeProfile($workspace)) {
                return null;
            }

            $result = Process::timeout($this->timeout())
                ->env($this->environment($workspace))
                ->run($this->command($source, $storedName, $workspace));

            if (!$result->successful()) {
                return null;
            }

            $produced = $workspace . '/' . $this->pdfName($source);

            if (!is_file($produced) || filesize($produced) === 0) {
                return null;
            }

            return $this->publish($produced, $cached);
        } catch (Throwable $e) {
            // A timeout arrives here. Nothing to say that the caller's 404 does
            // not already say, and a crafted document must not be able to fill
            // the log by being uploaded repeatedly.
            return null;
        } finally {
            $this->removeDirectory($workspace);
        }
    }

    /**
     * The argv LibreOffice is run with.
     *
     * Every flag earns its place:
     *  - `--headless --invisible --norestore --nodefault --nofirststartwizard`
     *    together mean "convert and exit": no window, no recovery prompt after
     *    a killed run, no start-centre document, no first-run dialogue. Miss one
     *    and the process can sit waiting for a click that will never come until
     *    the timeout kills it.
     *  - `--nolockcheck` because a killed run leaves a lock file behind and the
     *    next conversion of the same document would refuse it.
     *  - `-env:UserInstallation` is the one that is genuinely load-bearing.
     *    Without it every conversion shares one profile under $HOME, two
     *    concurrent requests corrupt it, and the corruption is permanent —
     *    every later conversion fails until someone deletes a directory. A
     *    throwaway profile per conversion also means a document cannot leave
     *    anything behind for the next one.
     *  - `--infilter` pins the import filter; see the comment on it below.
     *  - The export filter is named rather than left to `pdf` alone, so a
     *    spreadsheet is not handed to the Writer filter on a machine whose
     *    filter order differs.
     *
     * @param string $source
     * @param string $storedName
     * @param string $workspace Both the output directory and the throwaway profile.
     * @return array<int, string>
     */
    private function command(string $source, string $storedName, string $workspace): array
    {
        $filter = AttachmentPreview::kind($storedName) === AttachmentPreview::SHEET
            ? 'pdf:calc_pdf_Export'
            : 'pdf:writer_pdf_Export';

        $extension = strtolower((string) pathinfo($storedName, PATHINFO_EXTENSION));

        return [
            $this->binary(),
            '--headless',
            '--invisible',
            '--norestore',
            '--nodefault',
            '--nofirststartwizard',
            '--nolockcheck',
            '-env:UserInstallation=file://' . $workspace . '/profile',
            // ⚠️ THE IMPORT FILTER IS FORCED FROM THE STORED EXTENSION. Left to
            // itself LibreOffice detects the type from the bytes, so a `.docx`
            // holding HTML would be read by the HTML filter — the one that
            // fetches every `<img src>` it meets. A file whose bytes do not
            // match its name now fails to convert and stays a download.
            '--infilter=' . self::IMPORT_FILTERS[$extension],
            '--convert-to',
            $filter,
            '--outdir',
            $workspace,
            $source,
        ];
    }

    /**
     * The import filter each convertible extension is read with.
     *
     * Names are LibreOffice's internal filter names, from
     * `filter/source/config/fragments/filters/`. The keys must match
     * {@see AttachmentPreview}'s DOC and SHEET extensions; a missing one is an
     * undefined index, caught by convert() as "no preview".
     */
    private const IMPORT_FILTERS = [
        'doc' => 'MS Word 97',
        'docx' => 'MS Word 2007 XML',
        'odt' => 'writer8',
        'rtf' => 'Rich Text Format',
        'xls' => 'MS Excel 97',
        'xlsx' => 'Calc MS Excel 2007 XML',
        'ods' => 'calc8',
    ];

    /**
     * Configuration written into the throwaway profile before LibreOffice
     * starts, as `registry path => [property => value]`.
     *
     * Every key is a property of LibreOffice's own configuration schema
     * (`officecfg/registry/schema/…/*.xcs`); a name it does not know is
     * ignored silently, so these must be checked against the installed build.
     *
     *  - Common.xcs `Security/Scripting`: `MacroSecurityLevel` 3 is "very
     *    high" (only signed macros from trusted locations, and there are
     *    none), `DisableMacrosExecution` refuses macros outright, and
     *    `BlockUntrustedRefererLinks` stops a document loaded from an
     *    untrusted location — every upload — from loading linked graphics
     *    and other referer-checked links.
     *  - Writer.xcs `Content/Update/Link` 0 = never update links (sw
     *    linkenum: NEVER 0, MANUAL 1, AUTOMATIC 2). This is what stops a
     *    linked section or an INCLUDETEXT field pulling in `file:///…`.
     *  - Calc.xcs `Content/Update/Link` 1 = never (ScLkUpdMode: LM_ALWAYS 0,
     *    LM_NEVER 1, LM_ON_DEMAND 2) — external references and DDE links.
     *  - Inet.xcs `Settings`: a manual proxy on 127.0.0.1:9 (discard, nothing
     *    listens) for HTTP, HTTPS and FTP, so a remote fetch that slips past
     *    the rest is refused at connect time instead of reaching the network.
     *
     * `UpdateDocMode` is not here because it is not a configuration key: it is
     * a load argument (css.document.UpdateDocMode) `--convert-to` cannot pass.
     */
    private const PROFILE_SETTINGS = [
        '/org.openoffice.Office.Common/Security/Scripting' => [
            'MacroSecurityLevel' => 3,
            'DisableMacrosExecution' => true,
            'BlockUntrustedRefererLinks' => true,
        ],
        '/org.openoffice.Office.Writer/Content/Update' => [
            'Link' => 0,
        ],
        '/org.openoffice.Office.Calc/Content/Update' => [
            'Link' => 1,
        ],
        '/org.openoffice.Inet/Settings' => [
            'ooInetProxyType' => 2,
            'ooInetHTTPProxyName' => '127.0.0.1',
            'ooInetHTTPProxyPort' => 9,
            'ooInetHTTPSProxyName' => '127.0.0.1',
            'ooInetHTTPSProxyPort' => 9,
            'ooInetFTPProxyName' => '127.0.0.1',
            'ooInetFTPProxyPort' => 9,
            'ooInetNoProxy' => '',
        ],
    ];

    /**
     * Seed the throwaway profile with {@see self::PROFILE_SETTINGS}.
     *
     * `user/registrymodifications.xcu` is the file LibreOffice itself keeps a
     * profile's changed settings in; one that exists before first start is
     * read rather than replaced.
     *
     * @param string $workspace
     * @return bool Whether the file is in place.
     */
    private function writeProfile(string $workspace): bool
    {
        $directory = $workspace . '/profile/user';

        if (!is_dir($directory) && !@mkdir($directory, 0700, true)) {
            return false;
        }

        $items = '';

        foreach (self::PROFILE_SETTINGS as $path => $properties) {
            foreach ($properties as $name => $value) {
                $text = is_bool($value) ? ($value ? 'true' : 'false') : (string) $value;
                $items .= sprintf(
                    '<item oor:path="%s"><prop oor:name="%s" oor:op="fuse"><value>%s</value></prop></item>' . "\n",
                    $path,
                    $name,
                    htmlspecialchars($text, ENT_XML1)
                );
            }
        }

        $xml = '<?xml version="1.0" encoding="UTF-8"?>' . "\n"
            . '<oor:items xmlns:oor="http://openoffice.org/2001/registry"'
            . ' xmlns:xs="http://www.w3.org/2001/XMLSchema"'
            . ' xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">' . "\n"
            . $items
            . '</oor:items>' . "\n";

        return @file_put_contents($directory . '/registrymodifications.xcu', $xml) !== false;
    }

    /**
     * The environment LibreOffice runs in: nothing inherited but PATH and the
     * locale.
     *
     * ⚠️ EVERY OTHER VARIABLE IS UNSET, and Symfony's Process inherits them all
     * unless told otherwise (a variable given as `false` is dropped). The app
     * container's environment holds the database password, APP_KEY and every
     * service token; a document parser has no use for any of them, nor for a
     * proxy variable that would route its requests somewhere with credentials.
     *
     * ⚠️ NO `no_proxy`. The profile points LibreOffice at a dead proxy so a
     * document cannot fetch anything; `no_proxy=*` would tell libcurl to skip
     * that proxy and dial direct, cancelling the layer.
     *
     * ⚠️ HOME IS SET, and not as a courtesy. Apache runs as www-data, whose
     * home is /var/www — not writable by it in this image. LibreOffice with
     * nowhere to write falls over in a way that looks like "the file is
     * broken", so it gets the throwaway workspace as a home, and as TMPDIR.
     *
     * @param string $workspace
     * @return array<string, string|false>
     */
    private function environment(string $workspace): array
    {
        $environment = array_fill_keys(array_keys(getenv() + $_ENV), false);

        foreach (['PATH', 'LANG', 'LC_ALL'] as $kept) {
            if (is_string(getenv($kept)) && getenv($kept) !== '') {
                $environment[$kept] = getenv($kept);
            }
        }

        return array_merge($environment, [
            'HOME' => $workspace,
            'TMPDIR' => $workspace,
        ]);
    }

    /**
     * Move the produced PDF into the cache.
     *
     * ⚠️ WRITTEN BESIDE THE TARGET AND RENAMED, never streamed into place. Two
     * requests for the same uncached document convert at the same time, and a
     * reader must never be served a PDF that is still being written. `rename()`
     * within one filesystem is atomic, so the loser of that race simply
     * replaces identical bytes.
     *
     * @param string $produced
     * @param string $cached
     * @return string|null
     */
    private function publish(string $produced, string $cached): ?string
    {
        $directory = dirname($cached);

        if (!is_dir($directory) && !@mkdir($directory, 0775, true) && !is_dir($directory)) {
            return null;
        }

        $staging = $cached . '.' . bin2hex(random_bytes(6)) . '.part';

        if (!@copy($produced, $staging)) {
            @unlink($staging);

            return null;
        }

        if (!@rename($staging, $cached)) {
            @unlink($staging);

            return null;
        }

        return $cached;
    }

    /**
     * What LibreOffice will call its output.
     *
     * It replaces the extension and drops the directory, so `report.docx`
     * becomes `report.pdf` in the output directory. Derived rather than
     * globbed, so a workspace holding anything unexpected is not picked up.
     *
     * @param string $source
     * @return string
     */
    private function pdfName(string $source): string
    {
        $base = basename($source);
        $dot = strrpos($base, '.');

        return ($dot === false ? $base : substr($base, 0, $dot)) . '.pdf';
    }

    /**
     * A private directory for one conversion: its output and its profile.
     *
     * @return string|null Absolute path, or null when it could not be made.
     */
    private function makeWorkspace(): ?string
    {
        $path = sys_get_temp_dir() . '/tasks-convert-' . bin2hex(random_bytes(8));

        if (!@mkdir($path, 0700) && !is_dir($path)) {
            return null;
        }

        return $path;
    }

    /**
     * Remove a workspace and everything LibreOffice left in it.
     *
     * @param string $path
     * @return void
     */
    private function removeDirectory(string $path): void
    {
        if (!is_dir($path)) {
            return;
        }

        $entries = @scandir($path) ?: [];

        foreach ($entries as $entry) {
            if ($entry === '.' || $entry === '..') {
                continue;
            }

            $full = $path . '/' . $entry;

            is_dir($full) ? $this->removeDirectory($full) : @unlink($full);
        }

        @rmdir($path);
    }

    /**
     * Is this file small enough to be worth converting?
     *
     * @param string $source
     * @return bool
     */
    private function withinSizeCap(string $source): bool
    {
        $maxMb = (int) config('tasks.attachment_convert_max_mb', 10);

        return filesize($source) <= $maxMb * 1024 * 1024;
    }

    /**
     * @return string
     */
    private function binary(): string
    {
        return (string) config('tasks.attachment_convert_binary', 'soffice');
    }

    /**
     * @return int
     */
    private function timeout(): int
    {
        return max(5, (int) config('tasks.attachment_convert_timeout', 45));
    }
}
