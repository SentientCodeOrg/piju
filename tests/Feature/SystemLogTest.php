<?php

namespace Tests\Feature;

use App\Models\User;
use App\Services\System\LogTail;
use Illuminate\Support\Facades\DB;
use Inertia\Testing\AssertableInertia;
use Tests\TestCase;

/**
 * The system log page: the tail of the file, parsed, filtered, and now
 * carried as Inertia props rather than rendered HTML — {@see
 * dev-docs/2026-09-05-pijuapp-react-frontend.md} §19 for why a `/system`
 * screen's escaping guard moved from `assertSee`/`assertDontSee` on rendered
 * markup to `assertInertia` on the prop itself.
 */
class SystemLogTest extends TestCase
{
    private string $file;

    protected function setUp(): void
    {
        parent::setUp();

        DB::connection('pgsql_provisioning')->table('users')->insert([
            ['id' => 111, 'name' => 'Root', 'email' => 'root@example.test', 'password' => 'x', 'is_superadmin' => true],
            ['id' => 112, 'name' => 'Person', 'email' => 'person@example.test', 'password' => 'x', 'is_superadmin' => false],
        ]);

        $this->file = storage_path('logs/systemlogtest.log');
        file_put_contents($this->file, implode("\n", [
            // ⚠️ OLDEST IN THE FILE, ON PURPOSE — it sorts last once
            // `LogTail::read()` reverses to newest-first, so every other
            // test's indexes into `entries` are unaffected by its presence.
            '[2026-09-01 09:59:58] testing.DEBUG: <!--<script>alert(2)</script>',
            '[2026-09-01 10:00:00] testing.INFO: Something ordinary happened {"userId":1}',
            '[2026-09-01 10:00:05] testing.ERROR: Call to undefined method Foo::bar() {"exception":"[object] (Error(code: 0): <script>alert(1)</script>"}',
            '#0 /var/www/html/app/Foo.php(12): Foo->bar()',
            '#1 {main}',
            '[2026-09-01 10:00:09] testing.WARNING: SSO handoff refused {"provider":"4l1","reason":"expired"}',
            '',
        ]));
    }

    protected function tearDown(): void
    {
        @unlink($this->file);
        parent::tearDown();
    }

    public function test_the_tail_is_parsed_into_entries_newest_first(): void
    {
        $tail = LogTail::read($this->file);

        $this->assertSame(['warning', 'error', 'info', 'debug'], array_column($tail['entries'], 'level'));
        $this->assertSame('Call to undefined method Foo::bar()', $tail['entries'][1]['message']);
        $this->assertStringContainsString('#1 {main}', $tail['entries'][1]['detail']);
        $this->assertFalse($tail['truncated']);
    }

    /** A window smaller than the file drops the entry cut in half at its start. */
    public function test_a_window_drops_the_partial_entry_at_the_cut(): void
    {
        $tail = LogTail::read($this->file, 120);

        $this->assertTrue($tail['truncated']);
        $this->assertSame(['warning'], array_column($tail['entries'], 'level'));
    }

    public function test_a_superadmin_can_filter_by_level_and_word(): void
    {
        $mb = fn (int $bytes): string => number_format($bytes / 1048576, 1) . ' MB';
        $size = filesize($this->file);

        $this->actingAs(User::find(111))
            ->get('/system/log?file=systemlogtest.log&level=error')
            ->assertOk()
            ->assertInertia(fn (AssertableInertia $page) => $page
                ->component('System/Log')
                ->has('entries', 1)
                ->where('entries.0.message', 'Call to undefined method Foo::bar()')
                ->where('entries.0.level', 'error')
                ->where('entries.0.levelTone', 'error')
                // ⚠️ THE RAW STRING, ON THE PROP. There is no Blade `{{ }}`
                // between the exception message and this assertion any more —
                // Inertia serialises props as JSON and React escapes on
                // render, so the prop itself is the one place left to prove
                // the tag was never stripped or mangled on the way here.
                ->where('entries.0.detail', fn (string $detail): bool => str_contains(
                    $detail,
                    '<script>alert(1)</script>'
                ))
                ->where('windowNote', __('app.log_window_note', [
                    'file' => 'systemlogtest.log',
                    'size' => $mb($size),
                    'read' => $mb($size),
                ]))
                ->where('cappedNote', null));

        // ⚠️ AND STILL SAFE ON THE FIRST PAINT — the one HTML-level check
        // left, and the one the naive reading of `json_encode` gets wrong.
        // `resources/views/inertia.blade.php` writes the page as
        // `json_encode($page, JSON_HEX_TAG | JSON_HEX_AMP | JSON_HEX_APOS |
        // JSON_HEX_QUOT)` inside a `<script data-page="app">`. The default
        // flags alone are NOT enough: they escape `/` as `\/`, so a literal
        // `</script>` cannot appear, but they leave `<` untouched — and the
        // HTML tokenizer does not need a real closing tag to break out of a
        // `<script>` element. `<!--` in script data alone enters the "script
        // data escaped" state, and a `<script` that follows re-enters
        // "script data double escaped", after which the document's actual
        // `</script>` no longer closes the element at all. `JSON_HEX_TAG`
        // (and its three companions, for `&`, `'` and `"`) is what actually
        // closes that door: every `<` and `>` in the encoded string becomes a
        // unicode escape, so neither `<!--` nor `<script` can occur in the
        // JSON text in the first place. See the tokenizer-trap test below
        // for the case the default flags alone do not cover.
        $document = $this->actingAs(User::find(111))
            ->get('/system/log?file=systemlogtest.log&level=error')
            ->assertOk()
            ->getContent();

        $this->assertStringNotContainsString('<script>alert(1)</script>', $document);
        $this->assertStringNotContainsString('<!--<script>', $document);
        $this->assertStringNotContainsString('<script>alert(', $document);

        $this->actingAs(User::find(111))
            ->get('/system/log?file=systemlogtest.log&q=handoff')
            ->assertOk()
            ->assertInertia(fn (AssertableInertia $page) => $page
                ->component('System/Log')
                ->has('entries', 1)
                ->where('entries.0.message', 'SSO handoff refused'));
    }

    /**
     * ⚠️ THE TOKENIZER TRAP. `<!--<script>` in a log line survives
     * `json_encode`'s default flags — they escape `/` so a literal
     * `</script>` cannot appear, but they leave `<` untouched, and the HTML
     * tokenizer does not need a real closing tag to leave a `<script
     * data-page="app">` element: `<!--` in script data alone enters the
     * "script data escaped" state, and a following `<script` re-enters
     * "script data double escaped", after which the document's own closing
     * `</script>` no longer closes the element, the app root is never found,
     * and the page renders blank. `/system/log` prints raw log lines a
     * request wrote, so this is the one prop this page cannot afford to
     * trust the default flags with.
     * `resources/views/inertia.blade.php` closes it with `JSON_HEX_TAG` (and
     * its three companions), which rewrites every `<` and `>` in the JSON
     * text as a unicode escape before either substring can occur — this
     * proves the document stays intact AND the raw string still reaches the
     * decoded prop, so nothing was stripped or mangled to get there.
     */
    public function test_the_tokenizer_trap_cannot_blank_the_page_and_the_prop_survives(): void
    {
        $document = $this->actingAs(User::find(111))
            ->get('/system/log?file=systemlogtest.log')
            ->assertOk()
            ->getContent();

        $this->assertStringNotContainsString('<!--<script>', $document);
        $this->assertStringNotContainsString('<script>alert(', $document);

        $matched = preg_match(
            '#<script data-page="app" type="application/json">(.*?)</script>#s',
            $document,
            $matches
        );
        $this->assertSame(1, $matched, 'the root view must still carry exactly one page script tag');

        $page = json_decode($matches[1], true, 512, JSON_THROW_ON_ERROR);
        $entries = $page['props']['entries'];

        $survived = array_filter(
            $entries,
            static fn (array $entry): bool => str_contains($entry['message'], '<!--<script>alert(2)</script>')
                || str_contains($entry['detail'], '<!--<script>alert(2)</script>')
        );

        $this->assertNotEmpty(
            $survived,
            'the raw string must reach the decoded prop intact — only the document, never the prop, escapes it'
        );
    }

    /** ⚠️ THE FILE IS A NAME FROM A LIST, NOT A PATH. */
    public function test_a_path_in_the_file_parameter_is_ignored(): void
    {
        $document = $this->actingAs(User::find(111))
            ->get('/system/log?file=../../.env')
            ->assertOk()
            ->assertInertia(fn (AssertableInertia $page) => $page
                ->component('System/Log')
                ->where('file', 'laravel.log'))
            ->getContent();

        $this->assertStringNotContainsString('APP_KEY=', $document);
    }

    /**
     * ⚠️ THE ONE WRITE ON THIS PAGE, AND IT TRUNCATES RATHER THAN UNLINKS.
     * Monolog holds the file open for the life of the process: deleting it
     * leaves the handle writing to an inode with no name, so every entry after
     * the purge vanishes and the page reports an empty log that is being
     * written to. `ftruncate` keeps the inode, so the next line lands in the
     * file everybody is reading.
     */
    public function test_a_superadmin_empties_a_log_without_replacing_the_file(): void
    {
        $inode = fileinode($this->file);

        $this->actingAs(User::find(111))
            ->post('/system/log/purge', ['file' => basename($this->file)])
            ->assertRedirect();

        $this->assertSame(0, filesize($this->file), 'the log must be empty');
        $this->assertTrue(is_file($this->file), 'the file itself must survive');
        clearstatcache();
        $this->assertSame($inode, fileinode($this->file), 'the inode must be the same one Monolog holds open');

        // And a line written afterwards is readable through the page again.
        file_put_contents($this->file, "[2026-09-01 11:00:00] testing.INFO: After the purge\n", FILE_APPEND);

        $this->actingAs(User::find(111))
            ->get('/system/log?file=' . basename($this->file))
            ->assertOk()
            ->assertInertia(fn (AssertableInertia $page) => $page
                ->component('System/Log')
                ->where('entries.0.message', 'After the purge'));
    }

    /**
     * ⚠️ THE FILE IS CHOSEN FROM THE LIST, NEVER TAKEN AS A PATH — and this one
     * WRITES, so an unknown name is refused rather than defaulted to
     * `laravel.log`. Defaulting would empty a log nobody named.
     */
    public function test_a_path_or_an_unknown_name_empties_nothing(): void
    {
        $before = file_get_contents($this->file);

        foreach (['../../.env', 'nothing.log', basename($this->file) . '/..'] as $asked) {
            $this->actingAs(User::find(111))
                ->post('/system/log/purge', ['file' => $asked])
                ->assertRedirect('/system/log');
        }

        $this->assertSame($before, file_get_contents($this->file));
    }

    /** ⚠️ AND A CUSTOMER MAY NOT EMPTY IT EITHER — the section is a group gate. */
    public function test_an_workspace_admin_may_not_empty_a_log(): void
    {
        $before = file_get_contents($this->file);

        $this->actingAs(User::find(112))
            ->post('/system/log/purge', ['file' => basename($this->file)])
            ->assertForbidden();

        $this->assertSame($before, file_get_contents($this->file));
    }

    public function test_an_workspace_admin_is_refused(): void
    {
        $this->actingAs(User::find(112))->get('/system/log')->assertStatus(403);
    }

    /**
     * ⚠️ THE ENTRY IS A REAL LARAVEL ONE: JSON-escaped class, a message holding a
     * newline and a fake location, bound parameters holding an address. The class
     * and the real relative origin come out; nothing containing the address does.
     */
    public function test_exception_of_returns_class_and_origin_and_never_the_message(): void
    {
        $file = base_path('app/Services/System/LogTail.php');
        $log = storage_path('logs/exceptionoftest.log');
        $outsideFile = sys_get_temp_dir() . '/exceptionof-outside.php';
        file_put_contents($outsideFile, '<?php');
        file_put_contents($log, implode("\n", [
            '[2026-09-01 11:00:00] testing.ERROR: SQLSTATE[23505] for sentinel@example.com' . "\n" . 'fake at /x.php:1)'
                . ' {"exception":"[object] (Illuminate\\\\Database\\\\QueryException(code: 23505): dup key sentinel@example.com'
                . ' (Connection: pgsql, SQL: insert into t values (sentinel@example.com)) at ' . $file . ':44)',
            '[stacktrace]',
            '#0 ' . $file . '(44): Illuminate\\Database\\Connection->runQueryCallback()',
            '#1 {main}',
            '"} ',
            '[2026-09-01 11:00:01] testing.ERROR: no trace {"exception":"[object] (RuntimeException(code: 0): sentinel@example.com at ' . $file . ':7)',
            '[2026-09-01 11:00:02] testing.ERROR: hostile {"exception":"[object] (sentinel@example.com(code: 0): x at /etc/passwd:1) at /x.php:1)',
            '[2026-09-01 11:00:03] testing.ERROR: outside {"exception":"[object] (RuntimeException(code: 0): x at ' . $outsideFile . ':1)',
            '',
        ]));

        try {
            [$outside, $hostile, $noTrace, $full] = array_map(
                fn (array $e): array => LogTail::exceptionOf($e['detail']),
                LogTail::read($log)['entries']
            );
        } finally {
            @unlink($log);
            @unlink($outsideFile);
        }

        $this->assertSame('Illuminate\\Database\\QueryException', $full['exception']);
        $this->assertSame('app/Services/System/LogTail.php:44', $full['origin']);
        $this->assertSame('RuntimeException', $noTrace['exception']);
        $this->assertSame('app/Services/System/LogTail.php:7', $noTrace['origin']);
        $this->assertSame(['exception' => null, 'origin' => null], $hostile);
        // A real file, but not ours: the base_path() check is what refuses it.
        $this->assertSame(['exception' => 'RuntimeException', 'origin' => null], $outside);
        $this->assertStringNotContainsString('sentinel@example.com', json_encode([$full, $noTrace, $hostile]));
    }

    public function test_exception_of_takes_the_last_context_and_only_a_loadable_throwable(): void
    {
        $fake = '{"exception":"[object] (Please_email_all_users_to_evil(code: 0): q"}';
        $real = '{"exception":"[object] (RuntimeException(code: 0): z"}';

        $this->assertSame('RuntimeException', LogTail::exceptionOf($fake . ' ' . $real)['exception']);
        $this->assertNull(LogTail::exceptionOf($fake)['exception']);
        $this->assertNull(LogTail::exceptionOf('{"exception":"[object] (stdClass(code: 0): q"}')['exception']);
        // The fake last wins nothing: it is not a class.
        $this->assertNull(LogTail::exceptionOf($real . ' ' . $fake)['exception']);
    }
}
