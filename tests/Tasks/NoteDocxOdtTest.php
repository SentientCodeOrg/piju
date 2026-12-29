<?php

namespace SentientOS\Tests\Tasks;

use App\Models\User;
use App\Services\Api\DeviceTokens;
use App\Services\Markdown\DocxWriter;
use App\Services\Markdown\OdtWriter;
use App\Services\TaskAccessService;
use App\Services\TaskEventRecorder;
use App\Services\TaskNoteService;
use App\Services\TaskNotifier;
use App\Services\TaskService;
use App\Services\TaskSpaceService;
use DOMDocument;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;
use Illuminate\Testing\TestResponse;
use Tests\Concerns\BuildsTaskSchema;
use Tests\TestCase;
use ZipArchive;

/**
 * A note downloaded as Word (`?format=docx`) and OpenDocument (`?format=odt`),
 * beside {@see NoteRtfTest}'s RTF: the zip opened, its XML read back.
 */
final class NoteDocxOdtTest extends TestCase
{
    use BuildsTaskSchema;

    private const DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

    private const ODT = 'application/vnd.oasis.opendocument.text';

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

    private function download(User $as, int $noteId, string $format): TestResponse
    {
        $this->app['auth']->forgetGuards();
        $this->access->flush();

        return $this->actingAs($as)->get('/notes/' . $noteId . '/download?format=' . $format);
    }

    /** @return array<string, string> The zip's entries by name, in order. */
    private function unzip(string $path): array
    {
        $zip = new ZipArchive();
        $this->assertTrue($zip->open($path) === true, 'a zip');
        $parts = [];
        for ($i = 0; $i < $zip->numFiles; $i++) {
            $parts[(string) $zip->getNameIndex($i)] = (string) $zip->getFromIndex($i);
        }
        if (isset($parts['mimetype'])) {
            $this->assertSame('mimetype', $zip->getNameIndex(0), 'mimetype first');
            $this->assertSame(ZipArchive::CM_STORE, $zip->statIndex(0)['comp_method'], 'mimetype stored');
        }
        $zip->close();

        // Every XML part loads.
        foreach ($parts as $name => $xml) {
            if (preg_match('/\.(xml|rels)$/', $name) === 1) {
                $this->assertTrue((new DOMDocument())->loadXML($xml), $name . ' is well-formed');
            }
        }

        return $parts;
    }

    /** @return array<string, string> */
    private function parts(TestResponse $response): array
    {
        return $this->unzip($response->baseResponse->getFile()->getPathname());
    }

    /** @return array<string, string> */
    private function write(string $format, string $markdown, ?string $picture = null): array
    {
        $class = $format === 'docx' ? DocxWriter::class : OdtWriter::class;
        $path = (string) tempnam(sys_get_temp_dir(), 'piju-office-');
        (new $class('https://app.piju.test', static fn (int $id): ?string => $picture))->write($path, 'T', $markdown);
        $parts = $this->unzip($path);
        unlink($path);

        return $parts;
    }

    public function test_each_construct_the_editor_writes_has_its_word_markup(): void
    {
        $cases = [
            '# One' => '<w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t xml:space="preserve">One</w:t>',
            '### Three' => '<w:pStyle w:val="Heading3"/>',
            '**bold**' => '<w:rPr><w:b/></w:rPr><w:t xml:space="preserve">bold</w:t>',
            '*italic*' => '<w:rPr><w:i/></w:rPr>',
            '++under++' => '<w:rPr><w:u w:val="single"/></w:rPr>',
            '~~gone~~' => '<w:rPr><w:strike/></w:rPr>',
            '==lit==' => '<w:rPr><w:highlight w:val="yellow"/></w:rPr>',
            '***both***' => '<w:rPr><w:b/><w:i/></w:rPr>',
            '`a<b>`' => '<w:rStyle w:val="VerbatimChar"/></w:rPr><w:t xml:space="preserve">a&lt;b&gt;</w:t>',
            "```\nx\ny\n```" => '<w:pStyle w:val="SourceCode"/></w:pPr><w:r><w:t xml:space="preserve">x</w:t><w:br/><w:t xml:space="preserve">y</w:t>',
            "- a\n  - b" => '<w:numPr><w:ilvl w:val="1"/><w:numId w:val="2"/></w:numPr><w:tabs><w:tab w:val="left" w:pos="720"/></w:tabs><w:ind w:left="720" w:hanging="360"/>',
            "- [ ] open\n- [x] done" => '<w:t xml:space="preserve">☑</w:t><w:tab/>',
            '> quoted' => '<w:pBdr><w:left w:val="single" w:sz="12" w:space="8" w:color="6E6E6E"/></w:pBdr><w:ind w:left="720"/>',
            '---' => '<w:pStyle w:val="Rule"/>',
            '[site](https://example.test/a)' => '<w:hyperlink r:id="rId3" w:history="1"><w:r><w:rPr><w:rStyle w:val="Hyperlink"/></w:rPr><w:t xml:space="preserve">site</w:t>',
            '[[Shift plan]]' => '[[Shift plan]]',
            "a  \nb" => '<w:r><w:br/></w:r>',
            'café 🚀' => 'café 🚀',
            "x <b>raw</b> \x01y" => '<w:t xml:space="preserve">raw</w:t></w:r><w:r><w:t xml:space="preserve"> y</w:t>',
        ];

        foreach ($cases as $markdown => $expected) {
            $this->assertStringContainsString($expected, $this->write('docx', $markdown)['word/document.xml'], $markdown);
        }

        // Ordered lists restart at their own number.
        $numbering = $this->write('docx', "3. c\n4. d")['word/numbering.xml'];
        $this->assertStringContainsString('<w:num w:numId="1"><w:abstractNumId w:val="1"/><w:lvlOverride w:ilvl="0"><w:startOverride w:val="3"/>', $numbering);
        $this->assertStringContainsString('<w:numFmt w:val="decimal"/><w:lvlText w:val="%1."/>', $numbering);

        $rels = $this->write('docx', '[site](https://example.test/a"b) [task](/items/4/open)')['word/_rels/document.xml.rels'];
        $this->assertStringContainsString('Target="https://example.test/a%22b" TargetMode="External"', $rels);
        $this->assertStringContainsString('Target="https://app.piju.test/items/4/open" TargetMode="External"', $rels);

        $unsafe = $this->write('docx', '[x](javascript:alert(1))');
        $this->assertStringNotContainsString('w:hyperlink', $unsafe['word/document.xml']);
        $this->assertStringNotContainsString('javascript', $unsafe['word/_rels/document.xml.rels']);
    }

    public function test_each_construct_the_editor_writes_has_its_opendocument_markup(): void
    {
        $cases = [
            '# One' => '<text:h text:style-name="Heading_20_1" text:outline-level="1">One</text:h>',
            '**bold**' => '<text:span text:style-name="Tb">bold</text:span>',
            '*italic*' => '<text:span text:style-name="Ti">',
            '++under++' => '<text:span text:style-name="Tu">',
            '~~gone~~' => '<text:span text:style-name="Ts">',
            '==lit==' => '<text:span text:style-name="Tm">lit</text:span>',
            '`a<b>`' => '<text:span text:style-name="Tc">a&lt;b&gt;</text:span>',
            "```\nx\n  y\n```" => '<text:p text:style-name="Preformatted_20_Text">x</text:p><text:p text:style-name="Preformatted_20_Text"><text:s text:c="2"/>y</text:p>',
            "- a\n  - b" => '<text:list text:style-name="LB0"><text:list-item><text:p text:style-name="List_20_Paragraph">a</text:p><text:list text:style-name="LB0"><text:list-item>',
            "3. c\n4. d" => '<text:list text:style-name="LN0S3">',
            "- [ ] open\n- [x] done" => '<text:list-item text:style-override="LC10"><text:p text:style-name="List_20_Paragraph">done</text:p>',
            '> quoted' => 'quoted</text:p>',
            '[site](https://example.test/a"b)' => '<text:a xlink:type="simple" xlink:href="https://example.test/a%22b"><text:span text:style-name="Tl">site</text:span></text:a>',
            '[task](/items/4/open)' => 'xlink:href="https://app.piju.test/items/4/open"',
            "a  \nb" => 'a<text:line-break/>b',
            'a  b' => 'a <text:s text:c="1"/>b',
            "x <b>raw</b> \x01y" => 'x raw y',
        ];

        foreach ($cases as $markdown => $expected) {
            $this->assertStringContainsString($expected, $this->write('odt', $markdown)['content.xml'], $markdown);
        }

        $content = $this->write('odt', "- [ ] a\n\n3. c\n\n> q")['content.xml'];
        $this->assertStringContainsString('<text:list-style style:name="LC00"><text:list-level-style-bullet text:level="1" text:bullet-char="☐">', $content);
        $this->assertStringContainsString('style:num-suffix="." style:num-format="1" text:start-value="3"', $content);
        $this->assertStringContainsString('fo:margin-left="0.5000in" fo:border-left="1.5pt solid #6e6e6e"', $content);
        $this->assertStringNotContainsString('text:a', $this->write('odt', '[x](javascript:alert(1))')['content.xml']);
    }

    public function test_a_table_is_bordered_cells_with_a_bold_header_and_alignment(): void
    {
        $docx = $this->write('docx', "| A | B |\n|:-|-:|\n| 1 | *2* |")['word/document.xml'];
        $this->assertSame(2, substr_count($docx, '<w:tr>'));
        $this->assertSame(4, substr_count($docx, '<w:tc>'));
        $this->assertStringContainsString('<w:tblBorders><w:top w:val="single"', $docx);
        $this->assertStringContainsString('<w:gridCol w:w="4500"/><w:gridCol w:w="4500"/>', $docx);
        $this->assertStringContainsString('<w:tr><w:trPr><w:tblHeader/></w:trPr>', $docx);
        $this->assertStringContainsString('<w:jc w:val="left"/></w:pPr><w:r><w:rPr><w:b/></w:rPr><w:t xml:space="preserve">A</w:t>', $docx);
        $this->assertStringContainsString('<w:jc w:val="right"/></w:pPr><w:r><w:rPr><w:i/></w:rPr><w:t xml:space="preserve">2</w:t>', $docx);
        $this->assertStringEndsWith('</w:tbl><w:p/>', (string) preg_replace('~<w:sectPr>.*$~s', '', $docx));

        $odt = $this->write('odt', "| A | B |\n|:-|-:|\n| 1 | *2* |")['content.xml'];
        $this->assertStringContainsString('<table:table-column table:style-name="Col1" table:number-columns-repeated="2"/><table:table-header-rows><table:table-row>', $odt);
        $this->assertSame(4, substr_count($odt, '<table:table-cell table:style-name="Cell"'));
        $this->assertStringContainsString('fo:border="0.5pt solid #000000"', $odt);
        $this->assertStringContainsString('<text:span text:style-name="Tb">A</text:span>', $odt);
        $this->assertStringContainsString('fo:text-align="end"', $odt);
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

        // Word.
        $response = $this->download($this->owner, (int) $note->id, 'docx')->assertOk();
        $this->assertSame(self::DOCX, $response->headers->get('Content-Type'));
        $this->assertStringContainsString('Floor plan2.docx', (string) $response->headers->get('Content-Disposition'));
        $docx = $this->parts($response);
        $media = array_values(array_filter(array_keys($docx), static fn (string $n): bool => str_starts_with($n, 'word/media/')));
        $this->assertCount(1, $media);
        $this->assertSame($png, $docx[$media[0]]);
        $this->assertStringContainsString('<dc:title>Floor: plan/2</dc:title>', $docx['docProps/core.xml']);
        $this->assertStringContainsString('<w:pStyle w:val="Title"/></w:pPr><w:r><w:t xml:space="preserve">Floor: plan/2</w:t>', $docx['word/document.xml']);
        $this->assertStringContainsString('Ask @Owner.', $docx['word/document.xml']);
        // 3×2 pixels at 15 twips each, 635 EMU a twip.
        $this->assertStringContainsString('<wp:extent cx="28575" cy="19050"/>', $docx['word/document.xml']);
        $this->assertSame(1, substr_count($docx['word/document.xml'], '<a:blip r:embed='));
        $this->assertStringContainsString('Target="media/' . basename($media[0]) . '"', $docx['word/_rels/document.xml.rels']);
        $this->assertStringContainsString('Target="https://app.piju.test/attachments/' . $hidden . '/preview" TargetMode="External"', $docx['word/_rels/document.xml.rels']);
        $this->assertStringContainsString('Target="https://app.piju.test/attachments/' . $pdf . '/preview" TargetMode="External"', $docx['word/_rels/document.xml.rels']);

        // OpenDocument.
        $response = $this->download($this->owner, (int) $note->id, 'odt')->assertOk();
        $this->assertSame(self::ODT, $response->headers->get('Content-Type'));
        $this->assertStringContainsString('Floor plan2.odt', (string) $response->headers->get('Content-Disposition'));
        $odt = $this->parts($response);
        $this->assertSame(self::ODT, $odt['mimetype']);
        $this->assertSame($png, $odt['Pictures/1.png']);
        $this->assertStringContainsString('manifest:full-path="Pictures/1.png" manifest:media-type="image/png"', $odt['META-INF/manifest.xml']);
        $this->assertStringContainsString('<dc:title>Floor: plan/2</dc:title>', $odt['meta.xml']);
        $this->assertStringContainsString('<text:p text:style-name="Title">Floor: plan/2</text:p>', $odt['content.xml']);
        $this->assertStringContainsString('Ask @Owner.', $odt['content.xml']);
        $this->assertSame(1, substr_count($odt['content.xml'], '<draw:image xlink:href="Pictures/1.png"'));
        $this->assertStringContainsString('xlink:href="https://app.piju.test/attachments/' . $hidden . '/preview"', $odt['content.xml']);
        $this->assertStringContainsString('xlink:href="https://app.piju.test/attachments/' . $pdf . '/preview"', $odt['content.xml']);

        // The bearer twin the desktop calls embeds the same picture.
        foreach (['docx' => 'word/document.xml', 'odt' => 'content.xml'] as $format => $main) {
            $this->app['auth']->forgetGuards();
            $this->access->flush();
            $bearer = ['Authorization' => 'Bearer ' . $this->owner->createToken('desktop', [DeviceTokens::READ])->plainTextToken];
            $api = $this->parts($this->get('/api/v1/notes/' . $note->id . '/download?format=' . $format, $bearer)->assertOk());
            $this->assertMatchesRegularExpression('/<a:blip r:embed=|<draw:image /', $api[$main], $format);
        }

        if (is_executable('/usr/bin/textutil')) {
            $path = (string) tempnam(sys_get_temp_dir(), 'piju-docx-') . '.docx';
            copy($this->download($this->owner, (int) $note->id, 'docx')->baseResponse->getFile()->getPathname(), $path);
            $text = (string) shell_exec('/usr/bin/textutil -convert txt -stdout ' . escapeshellarg($path));
            unlink($path);
            $this->assertStringContainsString("Floor: plan/2\nAsk @Owner.", $text);
        }
    }

    public function test_an_unknown_format_leaves_the_markdown_download_alone(): void
    {
        $note = $this->notes->create($this->spaceId, ['title' => 'Plain', 'body' => 'x'], (int) $this->owner->id);

        $this->assertStringStartsWith('text/markdown', (string) $this->download($this->owner, (int) $note->id, 'pdf')->headers->get('Content-Type'));
    }

    public function test_a_reader_without_view_gets_a_404_on_the_web_and_the_api(): void
    {
        $note = $this->notes->create($this->spaceId, ['title' => 'Private', 'body' => 'x'], (int) $this->owner->id);

        foreach (['docx' => self::DOCX, 'odt' => self::ODT] as $format => $type) {
            $this->download($this->outsider, (int) $note->id, $format)->assertNotFound();

            $this->app['auth']->forgetGuards();
            $this->access->flush();
            $outsider = ['Authorization' => 'Bearer ' . $this->outsider->createToken('desktop', [DeviceTokens::READ])->plainTextToken];
            $this->get('/api/v1/notes/' . $note->id . '/download?format=' . $format, $outsider)->assertNotFound();

            $this->app['auth']->forgetGuards();
            $this->access->flush();
            $owner = ['Authorization' => 'Bearer ' . $this->owner->createToken('desktop', [DeviceTokens::READ])->plainTextToken];
            $response = $this->get('/api/v1/notes/' . $note->id . '/download?format=' . $format, $owner)->assertOk();
            $this->assertSame($type, $response->headers->get('Content-Type'));
            $this->assertNotEmpty($this->parts($response));
        }
    }

    public function test_a_repeated_picture_is_stored_once_and_drawn_each_time(): void
    {
        $path = (string) tempnam(sys_get_temp_dir(), 'piju-office-pic-');
        file_put_contents($path, $this->png());
        $refs = "![p](/attachments/1/preview)\n\n![p](/attachments/1/preview)";

        $docx = $this->write('docx', $refs, $path);
        $odt = $this->write('odt', $refs, $path);
        unlink($path);

        $this->assertSame(2, substr_count($docx['word/document.xml'], '<w:drawing>'));
        $this->assertSame(1, count(preg_grep('#^word/media/#', array_keys($docx))));
        $this->assertSame(2, preg_match_all('/<wp:docPr id="(\d+)"/', $docx['word/document.xml'], $ids));
        $this->assertCount(2, array_unique($ids[1]));
        $this->assertStringNotContainsString('TargetMode="External"', $docx['word/_rels/document.xml.rels']);
        $this->assertSame(2, substr_count($odt['content.xml'], '<draw:frame'));
        $this->assertSame(1, count(preg_grep('#^Pictures/#', array_keys($odt))));
        $this->assertSame(2, preg_match_all('/draw:name="(Picture\d+)"/', $odt['content.xml'], $names));
        $this->assertCount(2, array_unique($names[1]));
    }

    public function test_a_picture_claiming_an_absurd_height_is_narrowed_to_a_page(): void
    {
        // A PNG header alone: 1 × 1,000,000,000 px, which `getimagesize` reads and the 5 MB cap passes.
        $ihdr = pack('N', 1) . pack('N', 1000000000) . "\x08\x02\x00\x00\x00";
        $png = "\x89PNG\r\n\x1a\n" . pack('N', 13) . 'IHDR' . $ihdr . pack('N', crc32('IHDR' . $ihdr));
        $path = (string) tempnam(sys_get_temp_dir(), 'piju-office-pic-');
        file_put_contents($path, $png);

        $docx = $this->write('docx', '![p](/attachments/1/preview)', $path);
        $odt = $this->write('odt', '![p](/attachments/1/preview)', $path);
        unlink($path);

        $this->assertSame(1, preg_match('/<wp:extent cx="(\d+)" cy="(\d+)"/', $docx['word/document.xml'], $m));
        $this->assertSame(13680 * 635, (int) $m[2]);
        $this->assertGreaterThan(0, (int) $m[1]);
        $this->assertSame(1, preg_match('/svg:height="([\d.]+)in"/', $odt['content.xml'], $m));
        $this->assertEqualsWithDelta(9.5, (float) $m[1], 0.01);
    }
}
