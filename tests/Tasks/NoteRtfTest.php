<?php

namespace SentientOS\Tests\Tasks;

use App\Models\User;
use App\Services\Api\DeviceTokens;
use App\Services\Markdown\RtfWriter;
use App\Services\TaskAccessService;
use App\Services\TaskEventRecorder;
use App\Services\TaskNoteService;
use App\Services\TaskNotifier;
use App\Services\TaskService;
use App\Services\TaskSpaceService;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;
use Illuminate\Testing\TestResponse;
use Tests\Concerns\BuildsTaskSchema;
use Tests\TestCase;

/**
 * A note downloaded as RTF (`?format=rtf`), beside D7's `.md`.
 */
final class NoteRtfTest extends TestCase
{
    use BuildsTaskSchema;

    private TaskAccessService $access;
    private TaskNoteService $notes;
    private TaskService $tasks;
    private User $owner;
    private User $outsider;
    private int $spaceId = 0;
    private int $hiddenSpaceId = 0;

    protected function setUp(): void
    {
        parent::setUp();

        $this->buildSchema();
        Storage::fake('local');
        config(['piju.hosts.app' => 'app.piju.test']);

        $this->access = app(TaskAccessService::class);
        $this->access->flush();
        $notifier = new TaskNotifier($this->access);
        $spaces = new TaskSpaceService($this->access, $notifier);
        $this->tasks = new TaskService($this->access, new TaskEventRecorder(), $notifier);
        $this->notes = new TaskNoteService($this->access, $notifier, new TaskEventRecorder(), $this->tasks);

        $this->owner = $this->admin('owner');
        $this->outsider = $this->admin('outsider');
        $this->access->flush();

        $this->spaceId = (int) $spaces->create(['name' => 'Ops', 'visibility' => 'private'], (int) $this->owner->id)->id;
        $this->hiddenSpaceId = (int) $spaces->create(['name' => 'Secret', 'visibility' => 'private'], (int) $this->outsider->id)->id;
        $this->access->flush();
    }

    /** A real 3×2 PNG, so `getimagesize` reads it. */
    private function png(): string
    {
        $image = imagecreatetruecolor(3, 2);
        ob_start();
        imagepng($image);

        return (string) ob_get_clean();
    }

    private function attachment(int $spaceId, int $actorId, string $name, string $bytes, string $mime = 'image/png'): int
    {
        $taskId = (int) $this->tasks->create($spaceId, ['title' => 'Holder ' . $name], $actorId)->id;
        Storage::disk('local')->put('attachments/' . $name, $bytes);

        return (int) DB::table('attachments')->insertGetId([
            'tenant_id' => self::TENANT,
            'task_id' => $taskId,
            'filename' => $name,
            'original_name' => $name,
            'mime_type' => $mime,
            'size_bytes' => strlen($bytes),
            'storage_path' => 'attachments/' . $name,
            'uploaded_by' => $actorId,
            'created_at' => now(),
        ]);
    }

    private function rtf(User $as, int $noteId): TestResponse
    {
        $this->app['auth']->forgetGuards();
        $this->access->flush();

        return $this->actingAs($as)->get('/notes/' . $noteId . '/download?format=rtf');
    }

    private function bytes(TestResponse $response): string
    {
        return (string) file_get_contents($response->baseResponse->getFile()->getPathname());
    }

    private function assertWellFormed(string $rtf): void
    {
        $this->assertStringStartsWith('{\rtf1', $rtf);
        $this->assertStringEndsWith('}', $rtf);
        $this->assertSame(1, preg_match('/^[\x09\x0A\x0D\x20-\x7E]*$/', $rtf), 'RTF is 7-bit');

        // Every unescaped brace balances, and the outer group closes last.
        $depth = 0;
        $unescaped = (string) preg_replace('/\\\\[\\\\{}]/', '', $rtf);
        foreach (str_split($unescaped) as $i => $ch) {
            $depth += $ch === '{' ? 1 : ($ch === '}' ? -1 : 0);
            $this->assertTrue($depth > 0 || $i === strlen($unescaped) - 1, 'a group closed early at ' . $i);
        }
        $this->assertSame(0, $depth);
    }

    private function body(string $markdown): string
    {
        return (new RtfWriter('https://app.piju.test', static fn (int $id): ?array => null))->document('T', $markdown);
    }

    public function test_each_construct_the_editor_writes_has_its_control_words(): void
    {
        $cases = [
            '# One' => '\b\fs36 One\par',
            '## Two' => '\b\fs30 Two\par',
            '### Three' => '\b\fs26 Three\par',
            '**bold**' => '{\b bold}',
            '*italic*' => '{\i italic}',
            '++under++' => '{\ul under}',
            '~~gone~~' => '{\strike gone}',
            '==lit==' => '{\highlight1 lit}',
            '`a{b}`' => '{\f1 a\{b\}}',
            "```\nx\\y\nz\n```" => '\f1\fs20 x\\\\y\line z\par',
            "- a\n  - b" => '\li720\fi-360\tx720\sa60 \u9702\\\'3f\tab b\par',
            "3. c\n4. d" => '4.\tab d\par',
            "- [ ] open\n- [x] done" => '\u9745\\\'3f\tab done\par',
            '> quoted' => '\li720\brdrl\brdrs\brdrw30\brsp160\cf3\sa160 quoted\par',
            '---' => '\brdrb\brdrs',
            '[site](https://example.test/a"b)' => '{\field{\*\fldinst{HYPERLINK "https://example.test/a%22b"}}{\fldrslt{\ul\cf2 site}}}',
            '[task](/items/4/open)' => 'HYPERLINK "https://app.piju.test/items/4/open"',
            '[[Shift plan]]' => '[[Shift plan]]',
            "a  \nb" => 'a\line b',
            'café 🚀' => 'caf\u233\\\'3f \u-10179\\\'3f\u-8576\\\'3f',
            'x <b>raw</b> y' => 'x raw y',
        ];

        foreach ($cases as $markdown => $expected) {
            $rtf = $this->body($markdown);
            $this->assertWellFormed($rtf);
            $this->assertStringContainsString($expected, $rtf, $markdown);
        }

        $this->assertStringNotContainsString('HYPERLINK', $this->body('[x](javascript:alert(1))'));
    }

    public function test_a_table_is_rows_of_bordered_cells_with_a_bold_header_and_alignment(): void
    {
        $rtf = $this->body("| A | B |\n|:-|-:|\n| 1 | *2* |");

        $this->assertWellFormed($rtf);
        $this->assertSame(2, substr_count($rtf, '\trowd'));
        $this->assertSame(2, substr_count($rtf, '\row'));
        $this->assertSame(4, substr_count($rtf, '\cell' . "\n"));
        $this->assertStringContainsString('\cellx4500', $rtf);
        $this->assertStringContainsString('\pard\intbl\ql{\b A}\cell', $rtf);
        $this->assertStringContainsString('\pard\intbl\qr{{\i 2}}\cell', $rtf);
    }

    public function test_the_download_names_mentions_and_embeds_only_a_visible_picture(): void
    {
        $png = $this->png();
        $seen = $this->attachment($this->spaceId, (int) $this->owner->id, 'shot.png', $png);
        $hidden = $this->attachment($this->hiddenSpaceId, (int) $this->outsider->id, 'secret.png', $png);
        $pdf = $this->attachment($this->spaceId, (int) $this->owner->id, 'doc.pdf', '%PDF-1.4', 'application/pdf');
        $note = $this->notes->create($this->spaceId, [
            'title' => 'Floor: plan/2',
            'body' => "Ask <@{$this->owner->id}>.\n\n![a](/attachments/{$seen}/preview)\n\n![b](/attachments/{$hidden}/preview)\n\n[doc](/attachments/{$pdf}/preview)",
        ], (int) $this->owner->id);

        $response = $this->rtf($this->owner, (int) $note->id)->assertOk();
        $rtf = $this->bytes($response);

        $this->assertSame('application/rtf', $response->headers->get('Content-Type'));
        $this->assertStringContainsString('Floor plan2.rtf', (string) $response->headers->get('Content-Disposition'));
        $this->assertWellFormed($rtf);
        $this->assertStringContainsString('{\pard\sa240\b\fs44 Floor: plan/2\par}', $rtf);
        $this->assertStringContainsString('Ask @Owner.', $rtf);
        $this->assertStringContainsString('{\pict\pngblip\picw3\pich2\picwgoal45\pichgoal30' . bin2hex($png) . '}', str_replace("\n", '', $rtf));
        $this->assertSame(1, substr_count($rtf, '\pict'));
        $this->assertStringContainsString('HYPERLINK "https://app.piju.test/attachments/' . $hidden . '/preview"', $rtf);
        $this->assertStringContainsString('HYPERLINK "https://app.piju.test/attachments/' . $pdf . '/preview"', $rtf);

        // The bearer twin the desktop calls embeds the same picture.
        $this->app['auth']->forgetGuards();
        $this->access->flush();
        $bearer = ['Authorization' => 'Bearer ' . $this->owner->createToken('desktop', [DeviceTokens::READ])->plainTextToken];
        $api = $this->bytes($this->get('/api/v1/notes/' . $note->id . '/download?format=rtf', $bearer)->assertOk());
        $this->assertStringContainsString('{\pict\pngblip\picw3\pich2', $api);
        $this->assertStringContainsString(bin2hex($png), $api);

        if (is_executable('/usr/bin/textutil')) {
            $path = (string) tempnam(sys_get_temp_dir(), 'piju-rtf-') . '.rtf';
            file_put_contents($path, $rtf);
            $text = (string) shell_exec('/usr/bin/textutil -convert txt -stdout ' . escapeshellarg($path));
            unlink($path);
            $this->assertStringContainsString("Floor: plan/2\nAsk @Owner.", $text);
        }
    }

    public function test_the_format_query_leaves_the_markdown_download_alone(): void
    {
        $note = $this->notes->create($this->spaceId, ['title' => 'Plain', 'body' => 'x'], (int) $this->owner->id);

        $this->app['auth']->forgetGuards();
        $this->access->flush();
        $this->assertStringStartsWith('text/markdown', (string) $this->actingAs($this->owner)->get('/notes/' . $note->id . '/download')->headers->get('Content-Type'));
    }

    public function test_a_reader_without_view_gets_a_404_on_the_web_and_the_api(): void
    {
        $note = $this->notes->create($this->spaceId, ['title' => 'Private', 'body' => 'x'], (int) $this->owner->id);

        $this->rtf($this->outsider, (int) $note->id)->assertNotFound();

        $this->app['auth']->forgetGuards();
        $this->access->flush();
        $outsider = ['Authorization' => 'Bearer ' . $this->outsider->createToken('desktop', [DeviceTokens::READ])->plainTextToken];
        $this->get('/api/v1/notes/' . $note->id . '/download?format=rtf', $outsider)->assertNotFound();

        $this->app['auth']->forgetGuards();
        $this->access->flush();
        $owner = ['Authorization' => 'Bearer ' . $this->owner->createToken('desktop', [DeviceTokens::READ])->plainTextToken];
        $response = $this->get('/api/v1/notes/' . $note->id . '/download?format=rtf', $owner)->assertOk();
        $this->assertSame('application/rtf', $response->headers->get('Content-Type'));
        $this->assertStringStartsWith('{\rtf1', $this->bytes($response));
    }

    /** A real PNG header padded to `$bytes`: getimagesize reads the header, the caps read the size. */
    private function paddedPng(int $bytes): string
    {
        $png = $this->png();

        return $png . str_repeat("\0", max(0, $bytes - strlen($png)));
    }

    private function file(string $bytes): string
    {
        $path = (string) tempnam(sys_get_temp_dir(), 'piju-rtf-pic-');
        file_put_contents($path, $bytes);

        return $path;
    }

    public function test_a_picture_claiming_an_absurd_height_is_narrowed_to_a_page(): void
    {
        $ihdr = pack('N', 1) . pack('N', 1000000000) . "\x08\x02\x00\x00\x00";
        $path = $this->file("\x89PNG\r\n\x1a\n" . pack('N', 13) . 'IHDR' . $ihdr . pack('N', crc32('IHDR' . $ihdr)));
        $rtf = (new RtfWriter('https://app.piju.test', static fn (int $id): ?string => $path))->document('T', '![p](/attachments/1/preview)');
        unlink($path);

        $this->assertStringContainsString('\pichgoal13680', $rtf);
    }

    public function test_a_repeated_picture_embeds_once_and_the_budget_leaves_the_rest_as_links(): void
    {
        $big = $this->file($this->paddedPng((int) (4.9 * 1024 * 1024)));
        $writer = new RtfWriter('https://app.piju.test', static fn (int $id): ?string => $big);
        $refs = implode("\n\n", array_map(static fn (int $id): string => "![p{$id}](/attachments/{$id}/preview)", [1, 1, 1, 2, 3, 4, 5, 6]));

        $rtf = $writer->document('T', $refs);
        unlink($big);

        $this->assertWellFormed((string) preg_replace('/[0-9a-f]{256,}/', '', $rtf)); // the hex, too long to walk byte by byte
        // 1 once (its repeats link), 2–4 fit under 20 MB with it; 5 and 6 would not.
        $this->assertSame(4, substr_count($rtf, '\pict'));
        $this->assertSame(2, substr_count($rtf, 'HYPERLINK "https://app.piju.test/attachments/1/preview"'));
        $this->assertStringContainsString('HYPERLINK "https://app.piju.test/attachments/5/preview"', $rtf);
        $this->assertStringContainsString('HYPERLINK "https://app.piju.test/attachments/6/preview"', $rtf);
    }

    public function test_twelve_references_to_a_large_picture_keep_memory_bounded(): void
    {
        $big = $this->file($this->paddedPng((int) (4.9 * 1024 * 1024)));
        $writer = new RtfWriter('https://app.piju.test', static fn (int $id): ?string => $big);
        $markdown = str_repeat("![p](/attachments/7/preview)\n\n", 12);

        gc_collect_cycles();
        memory_reset_peak_usage();
        $before = memory_get_usage();
        $rtf = $writer->document('T', $markdown);
        $peak = memory_get_peak_usage() - $before;
        unlink($big);

        $this->assertSame(1, substr_count($rtf, '\pict'));
        // One picture: its bytes, its hex and the document holding it — not twelve of each.
        $this->assertLessThan(48 * 1024 * 1024, $peak, 'peak ' . $peak);
    }

    public function test_the_picture_type_is_read_from_the_bytes_not_the_label(): void
    {
        $image = imagecreatetruecolor(4, 2);
        ob_start();
        imagejpeg($image);
        $jpeg = (string) ob_get_clean();
        $liar = $this->attachment($this->spaceId, (int) $this->owner->id, 'shot.png', $jpeg, 'image/png');
        $text = $this->attachment($this->spaceId, (int) $this->owner->id, 'fake.png', 'not a picture', 'image/png');
        $note = $this->notes->create($this->spaceId, [
            'title' => 'Typed',
            'body' => "![a](/attachments/{$liar}/preview)\n\n![b](/attachments/{$text}/preview)",
        ], (int) $this->owner->id);

        $rtf = $this->bytes($this->rtf($this->owner, (int) $note->id)->assertOk());

        $this->assertWellFormed($rtf);
        $this->assertStringContainsString('{\pict\jpegblip\picw4\pich2', $rtf);
        $this->assertStringNotContainsString('\pngblip', $rtf);
        $this->assertStringContainsString('HYPERLINK "https://app.piju.test/attachments/' . $text . '/preview"', $rtf);
    }

    public function test_deep_nesting_keeps_cells_and_pictures_a_positive_width(): void
    {
        $png = $this->file($this->png());
        $image = imagecreatetruecolor(1000, 10);
        ob_start();
        imagepng($image);
        file_put_contents($png, (string) ob_get_clean());
        $deep = str_repeat('> ', 14);
        $rtf = (new RtfWriter('https://app.piju.test', static fn (int $id): ?string => $png))
            ->document('T', "{$deep}| A | B |\n{$deep}|-|-|\n{$deep}| 1 | 2 |\n\n{$deep}![p](/attachments/1/preview)");
        unlink($png);

        $this->assertWellFormed($rtf);
        preg_match_all('/\\\\trleft(\d+)((?:\\\\[a-z]+\d*)*)/', $rtf, $rows, PREG_SET_ORDER);
        $this->assertNotEmpty($rows);
        foreach ($rows as [, $left, $cells]) {
            preg_match_all('/\\\\cellx(-?\d+)/', $cells, $x);
            $this->assertCount(2, $x[1]);
            $this->assertGreaterThan((int) $left, (int) $x[1][0]);
            $this->assertGreaterThan((int) $x[1][0], (int) $x[1][1]);
        }
        $this->assertSame(1, preg_match('/\\\\li(\d+)[^{]*\{\\\\pict\\\\pngblip\\\\picw1000\\\\pich10\\\\picwgoal(\d+)\\\\pichgoal(\d+)/', $rtf, $m));
        $this->assertSame(720, (int) $m[2]);
        $this->assertGreaterThan(0, (int) $m[3]);
    }
}
