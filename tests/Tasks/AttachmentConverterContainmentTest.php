<?php

namespace SentientOS\Tests\Tasks;

use App\Models\Attachment;
use App\Services\AttachmentDocumentConverter;
use Illuminate\Process\PendingProcess;
use Illuminate\Support\Facades\Process;
use Illuminate\Support\Facades\Storage;
use Tests\TestCase;

/**
 * What LibreOffice is started with when it parses a member's document.
 *
 * soffice is never run: Process::fake() captures the argv, the environment and
 * the profile file as they are at launch, which is everything this side of the
 * binary controls. Whether the installed LibreOffice honours the settings is a
 * fact about the image, not something a test here can prove.
 */
final class AttachmentConverterContainmentTest extends TestCase
{
    /** @var array{command: array<int, string>, env: array<string, mixed>, profile: string|false}|null */
    private ?array $launch = null;

    protected function setUp(): void
    {
        parent::setUp();

        Storage::fake('local');
        // A real executable so isAvailable() says yes; the fake means it never runs.
        config(['tasks.attachment_convert_binary' => PHP_BINARY]);

        Process::fake(function (PendingProcess $process) {
            $profile = null;
            foreach ($process->command as $argument) {
                if (str_starts_with($argument, '-env:UserInstallation=file://')) {
                    $profile = substr($argument, strlen('-env:UserInstallation=file://'));
                }
            }

            $this->launch = [
                'command' => $process->command,
                'env' => $process->environment,
                'profile' => $profile === null ? false : @file_get_contents($profile . '/user/registrymodifications.xcu'),
            ];

            return Process::result();
        });
    }

    private function convert(string $stored): void
    {
        $path = 'tasks/7/' . $stored;
        Storage::disk('local')->put($path, 'x');

        (new AttachmentDocumentConverter())->pdfFor(new Attachment([
            'task_id' => 7,
            'filename' => $stored,
            'storage_path' => $path,
        ]));

        $this->assertNotNull($this->launch, 'the converter was not launched');
    }

    public function test_the_profile_locks_down_macros_links_and_the_network_before_launch(): void
    {
        $this->convert('minutes.docx');

        $xml = simplexml_load_string((string) $this->launch['profile']);
        $this->assertNotFalse($xml, 'registrymodifications.xcu must exist and parse at launch');

        $settings = [];
        foreach ($xml->item as $item) {
            $path = (string) $item->attributes('oor', true)->path;
            $name = (string) $item->prop->attributes('oor', true)->name;
            $settings[$path . '/' . $name] = (string) $item->prop->value;
        }

        $this->assertSame([
            '/org.openoffice.Office.Common/Security/Scripting/MacroSecurityLevel' => '3',
            '/org.openoffice.Office.Common/Security/Scripting/DisableMacrosExecution' => 'true',
            '/org.openoffice.Office.Common/Security/Scripting/BlockUntrustedRefererLinks' => 'true',
            '/org.openoffice.Office.Writer/Content/Update/Link' => '0',
            '/org.openoffice.Office.Calc/Content/Update/Link' => '1',
            '/org.openoffice.Inet/Settings/ooInetProxyType' => '2',
            '/org.openoffice.Inet/Settings/ooInetHTTPProxyName' => '127.0.0.1',
            '/org.openoffice.Inet/Settings/ooInetHTTPProxyPort' => '9',
            '/org.openoffice.Inet/Settings/ooInetHTTPSProxyName' => '127.0.0.1',
            '/org.openoffice.Inet/Settings/ooInetHTTPSProxyPort' => '9',
            '/org.openoffice.Inet/Settings/ooInetFTPProxyName' => '127.0.0.1',
            '/org.openoffice.Inet/Settings/ooInetFTPProxyPort' => '9',
            '/org.openoffice.Inet/Settings/ooInetNoProxy' => '',
        ], $settings);
    }

    public function test_the_argv_keeps_the_headless_flags_and_pins_the_import_filter(): void
    {
        $this->convert('budget.xlsx');

        $command = $this->launch['command'];

        foreach (['--headless', '--invisible', '--norestore', '--nodefault', '--nofirststartwizard', '--nolockcheck'] as $flag) {
            $this->assertContains($flag, $command);
        }
        $this->assertContains('--infilter=Calc MS Excel 2007 XML', $command);
        $this->assertContains('pdf:calc_pdf_Export', $command);
    }

    public function test_every_convertible_extension_has_a_pinned_import_filter(): void
    {
        $expected = [
            'doc' => 'MS Word 97',
            'docx' => 'MS Word 2007 XML',
            'odt' => 'writer8',
            'rtf' => 'Rich Text Format',
            'xls' => 'MS Excel 97',
            'xlsx' => 'Calc MS Excel 2007 XML',
            'ods' => 'calc8',
        ];

        foreach ($expected as $extension => $filter) {
            $this->launch = null;
            $this->convert('file.' . $extension);
            $this->assertContains('--infilter=' . $filter, $this->launch['command'], $extension);
        }
    }

    public function test_the_environment_inherits_no_secrets_or_proxies(): void
    {
        putenv('PIJU_CONVERTER_SECRET=hunter2');
        putenv('http_proxy=http://user:pass@proxy.internal:3128');

        try {
            $this->convert('minutes.docx');
        } finally {
            putenv('PIJU_CONVERTER_SECRET');
            putenv('http_proxy');
        }

        $env = $this->launch['env'];

        // Symfony's Process drops a variable given as false; anything else inherits.
        $this->assertFalse($env['PIJU_CONVERTER_SECRET'] ?? null);
        $this->assertFalse($env['http_proxy'] ?? null);
        foreach ($env as $name => $value) {
            if ($value !== false) {
                $this->assertContains($name, ['PATH', 'LANG', 'LC_ALL', 'HOME', 'TMPDIR'], "$name leaks into LibreOffice");
            }
        }
        // no_proxy would make libcurl bypass the profile's dead proxy.
        $this->assertFalse(is_string($env['no_proxy'] ?? null), 'no_proxy is set');
        $this->assertFalse(is_string($env['NO_PROXY'] ?? null), 'NO_PROXY is set');
        $this->assertStringStartsWith(sys_get_temp_dir() . '/tasks-convert-', $env['HOME']);
    }
}
