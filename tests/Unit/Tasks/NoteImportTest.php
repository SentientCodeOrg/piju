<?php

namespace Tests\Unit\Tasks;

use App\Http\Controllers\NoteImportController;
use App\Services\NoteImport;
use App\Services\TaskMarkdown;
use Illuminate\Http\UploadedFile;
use Tests\UnitTestCase;

/**
 * A dropped file, as the Markdown a note stores.
 *
 * ⚠️ THE `.docx` FIXTURE IS A REAL ZIP, built by hand at
 * `tests/fixtures/rota.docx`, because the whole risk of that half is in
 * reading a format nobody here controls. A test against a string of XML would
 * pass while `ZipArchive` failed to open anything.
 *
 * ⚠️ AND THE ESCAPING TESTS ARE THE POINT OF THE `.txt` HALF. A text file is
 * what somebody TYPED: promoting a leading `#` to a heading rewrites their
 * words, and doing it silently is the kind of import people stop trusting.
 */
final class NoteImportTest extends UnitTestCase
{
    private function docx(): string
    {
        return (string) file_get_contents(base_path('tests/fixtures/rota.docx'));
    }

    private function import(): NoteImport
    {
        return new NoteImport();
    }

    /**
     * A `.docx` around the body markup given — a REAL zip, written to disk and
     * read back, for the reason in this class's header. `tests/fixtures/rota.docx`
     * stays the committed one because it is the shape of a document Word
     * itself wrote; these are the shapes a case needs and a binary would hide.
     *
     * @param string $body What goes inside `w:body`.
     * @return string
     */
    private function docxOf(string $body): string
    {
        $path = (string) tempnam(sys_get_temp_dir(), 'piju-fixture');
        $zip = new \ZipArchive();
        $zip->open($path, \ZipArchive::OVERWRITE);
        $zip->addFromString(
            'word/document.xml',
            '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
            . '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">'
            . '<w:body>' . $body . '</w:body></w:document>'
        );
        $zip->close();

        $bytes = (string) file_get_contents($path);
        @unlink($path);

        return $bytes;
    }

    /**
     * One `w:p`, with the style Word would have written on it.
     *
     * @param string $text
     * @param string $style `Title`, `Heading1`, `Quote` — or nothing, which is
     *        Word's `Normal` and the case every escaping test is about.
     * @return string
     */
    private function paragraphOf(string $text, string $style = ''): string
    {
        return '<w:p>'
            . ($style === '' ? '' : '<w:pPr><w:pStyle w:val="' . $style . '"/></w:pPr>')
            . '<w:r><w:t xml:space="preserve">' . htmlspecialchars($text, ENT_XML1) . '</w:t></w:r>'
            . '</w:p>';
    }

    /**
     * A `.docx` well under `MAX_BYTES` whose `word/document.xml` inflates to
     * `$megabytes`, with one readable paragraph at the end of it.
     *
     * ⚠️ WRITTEN THROUGH A FILE, NEVER A STRING. `addFromString()` wants the
     * whole part in PHP memory, and this test would then be the thing that
     * allocated the megabytes — the one allocation it exists to prove nobody
     * makes. Whitespace is the filler because deflate takes it to about
     * 1,000:1, which is how tens of megabytes fit inside an upload `MAX_BYTES`
     * is happy to admit.
     *
     * @param int $megabytes
     * @return string
     */
    private function bombOf(int $megabytes): string
    {
        $part = (string) tempnam(sys_get_temp_dir(), 'piju-bomb');

        file_put_contents(
            $part,
            '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
            . '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>'
        );

        for ($written = 0; $written < $megabytes; $written++) {
            file_put_contents($part, str_repeat(' ', 1024 * 1024), FILE_APPEND);
        }

        file_put_contents(
            $part,
            '<w:p><w:r><w:t>Doors at seven.</w:t></w:r></w:p></w:body></w:document>',
            FILE_APPEND
        );

        $path = (string) tempnam(sys_get_temp_dir(), 'piju-bomb-zip');
        $zip = new \ZipArchive();
        $zip->open($path, \ZipArchive::OVERWRITE);
        $zip->addFile($part, 'word/document.xml');
        $zip->close();

        $bytes = (string) file_get_contents($path);
        @unlink($part);
        @unlink($path);

        return $bytes;
    }

    /**
     * ⚠️ THE ONE THAT SHIPPED BROKEN FOR TEN MINUTES. `(.+?)` is lazy, so the
     * shortest match won and `# The rota` gave a title of "T" and a body
     * beginning "he rota".
     */
    public function testALeadingHeadingBecomesTheTitleAndLeavesTheBody(): void
    {
        $read = $this->import()->read('rota.docx', $this->docx());

        $this->assertSame('The rota', $read['title']);
        $this->assertStringStartsWith('Doors at seven', $read['markdown']);
        $this->assertStringNotContainsString('# The rota', $read['markdown']);
    }

    public function testWordFormattingBecomesMarkdown(): void
    {
        $body = $this->import()->read('rota.docx', $this->docx())['markdown'];

        $this->assertStringContainsString('**bar**', $body);
        $this->assertStringContainsString('_eleven_', $body);
        $this->assertStringContainsString('## Who is on', $body);
        $this->assertStringContainsString('> Bring your own mug.', $body);
    }

    /**
     * ⚠️ ONE NEWLINE BETWEEN LIST ITEMS, NOT TWO. A blank line between two
     * `- ` lines is a LOOSE list — every item wrapped in its own paragraph —
     * so a four-line list from Word arrived with the spacing of four
     * paragraphs.
     */
    public function testAListIsTightRatherThanLoose(): void
    {
        $body = $this->import()->read('rota.docx', $this->docx())['markdown'];

        $this->assertStringContainsString("- Ana\n- Milo", $body);
    }

    /**
     * ⚠️ ONLY http, https AND mailto SURVIVE A `.docx`'s RELATIONSHIPS. A
     * document from somebody else's machine can carry a `file://` target, and
     * the words are kept while the link is not.
     */
    public function testOnlyWebLinksSurvive(): void
    {
        $body = $this->import()->read('rota.docx', $this->docx())['markdown'];

        $this->assertStringContainsString('[the venue](https://example.org/venue)', $body);
        $this->assertStringNotContainsString('file://', $body);
        // The words stay: a link that cannot be followed is not a reason to
        // delete somebody's sentence.
        $this->assertStringContainsString('this file', $body);
    }

    /** Characters typed INTO Word are characters, not markup. */
    public function testCharactersTypedInWordAreEscaped(): void
    {
        $body = $this->import()->read('rota.docx', $this->docx())['markdown'];

        $this->assertStringContainsString('\\*', $body);
        $this->assertStringContainsString('\\_', $body);
    }

    public function testPlainTextIsEscapedSoItStaysPlain(): void
    {
        $read = $this->import()->read('shopping list.txt', "# not a heading\n\n* not a bullet\n\n1. not a list");

        $this->assertSame('shopping list', $read['title']);
        $this->assertStringContainsString('\\# not a heading', $read['markdown']);
        $this->assertStringContainsString('\\* not a bullet', $read['markdown']);
        $this->assertStringContainsString('1\\. not a list', $read['markdown']);
    }

    /** Markdown is already what a note stores, so it is taken as it is. */
    public function testMarkdownIsTakenVerbatim(): void
    {
        $read = $this->import()->read('rota.md', "# Rota\n\n- **Ana**\n- _Milo_\n");

        $this->assertSame('Rota', $read['title']);
        $this->assertSame("- **Ana**\n- _Milo_", $read['markdown']);
    }

    /** A filename with underscores is a title with spaces. */
    public function testTheFilenameIsTheFallbackTitle(): void
    {
        $read = $this->import()->read('house_rules.md', 'No shoes.');

        $this->assertSame('house rules', $read['title']);
        $this->assertSame('No shoes.', $read['markdown']);
    }

    /**
     * ⚠️ A FILE THIS CLASS CANNOT READ ANSWERS WITH NOTHING, never an
     * exception. Somebody dropping the wrong thing is not an error condition,
     * and the controller turns an empty body into "there was nothing in it".
     */
    public function testAFileThatIsNotAWordDocumentIsEmptyRatherThanFatal(): void
    {
        $read = $this->import()->read('photo.docx', 'this is not a zip at all');

        $this->assertSame('', $read['markdown']);
    }

    /**
     * ⚠️ AND A HAND-MADE `.docx` CANNOT READ A FILE OFF THE SERVER. The XXE
     * this whole shape is famous for: an external entity in the document part,
     * pointing at something on disk. Entity loading is off, so the entity is
     * simply not expanded.
     */
    public function testAnExternalEntityCannotReachTheFilesystem(): void
    {
        $path = tempnam(sys_get_temp_dir(), 'piju-xxe');
        $zip = new \ZipArchive();
        $zip->open($path, \ZipArchive::OVERWRITE);
        $zip->addFromString(
            'word/document.xml',
            '<?xml version="1.0"?><!DOCTYPE d [<!ENTITY x SYSTEM "file:///etc/passwd">]>'
            . '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">'
            . '<w:body><w:p><w:r><w:t>&x;</w:t></w:r></w:p></w:body></w:document>'
        );
        $zip->close();

        $read = $this->import()->read('evil.docx', (string) file_get_contents($path));
        @unlink($path);

        $this->assertStringNotContainsString('root:', $read['markdown']);
        $this->assertStringNotContainsString('/bin/', $read['markdown']);
    }

    /** Windows line endings and a BOM are not part of anybody's first word. */
    public function testABomAndCarriageReturnsAreTakenOff(): void
    {
        $read = $this->import()->read('notes.md', "\xEF\xBB\xBF# Rota\r\n\r\nDoors at seven.\r\n");

        $this->assertSame('Rota', $read['title']);
        $this->assertSame('Doors at seven.', $read['markdown']);
    }

    /**
     * A `.docx` whose `word/document.xml` is `$megabytes` of real paragraphs —
     * {@see bombOf()}'s honest twin, and the same shape of upload.
     *
     * @param int $megabytes
     * @return string
     */
    private function longDocxOf(int $megabytes): string
    {
        $part = (string) tempnam(sys_get_temp_dir(), 'piju-long');

        file_put_contents(
            $part,
            '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
            . '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>'
        );

        $chunk = str_repeat('<w:p><w:r><w:t>Doors at seven and the bar closes at eleven.</w:t></w:r></w:p>', 200);

        for ($written = 0; $written < (int) ceil($megabytes * 1024 * 1024 / strlen($chunk)); $written++) {
            file_put_contents($part, $chunk, FILE_APPEND);
        }

        file_put_contents($part, '<w:p><w:r><w:t>Last of many.</w:t></w:r></w:p></w:body></w:document>', FILE_APPEND);

        $path = (string) tempnam(sys_get_temp_dir(), 'piju-long-zip');
        $zip = new \ZipArchive();
        $zip->open($path, \ZipArchive::OVERWRITE);
        $zip->addFile($part, 'word/document.xml');
        $zip->close();

        $bytes = (string) file_get_contents($path);
        @unlink($part);
        @unlink($path);

        return $bytes;
    }

    /**
     * A `.docx` whose zip DECLARES `$declared` bytes for a `word/document.xml`
     * really holding `$megabytes` of them.
     *
     * ⚠️ BOTH COPIES OF THE SIZE ARE REWRITTEN. A zip carries it twice — in
     * the local header in front of the bytes and again in the central
     * directory at the end — and libzip will not open an archive whose two
     * copies disagree. The central directory is found through the
     * end-of-central-directory record and the local header through the entry
     * that record points at, never by searching for a signature: a deflate
     * stream is free to contain any four bytes it likes.
     *
     * @param int $megabytes
     * @param int $declared
     * @return string
     */
    private function liarOf(int $megabytes, int $declared): string
    {
        $part = (string) tempnam(sys_get_temp_dir(), 'piju-liar');
        file_put_contents($part, '');

        for ($written = 0; $written < $megabytes; $written++) {
            file_put_contents($part, str_repeat(' ', 1024 * 1024), FILE_APPEND);
        }

        $path = (string) tempnam(sys_get_temp_dir(), 'piju-liar-zip');
        $zip = new \ZipArchive();
        $zip->open($path, \ZipArchive::OVERWRITE);
        $zip->addFile($part, 'word/document.xml');
        $zip->close();

        $bytes = (string) file_get_contents($path);
        @unlink($part);
        @unlink($path);

        $end = (int) strrpos($bytes, "PK\x05\x06");
        $central = (int) unpack('V', substr($bytes, $end + 16, 4))[1];
        $local = (int) unpack('V', substr($bytes, $central + 42, 4))[1];
        $lie = pack('V', $declared);

        return substr_replace(substr_replace($bytes, $lie, $central + 24, 4), $lie, $local + 22, 4);
    }

    /**
     * One `w:tbl` around the rows given.
     *
     * @param string ...$rows
     * @return string
     */
    private function tableOf(string ...$rows): string
    {
        return '<w:tbl>' . implode('', $rows) . '</w:tbl>';
    }

    /**
     * One `w:tr` around the cells given.
     *
     * @param string ...$cells
     * @return string
     */
    private function rowOf(string ...$cells): string
    {
        return '<w:tr>' . implode('', $cells) . '</w:tr>';
    }

    /**
     * One `w:tc` around whatever markup a cell holds — a paragraph, several,
     * or a table of its own.
     *
     * @param string $inside
     * @param int $span `w:gridSpan`, the columns one merged cell stands over.
     *        Zero writes no `w:tcPr` at all, which is what Word writes for a
     *        cell that was never merged.
     * @return string
     */
    private function cellOf(string $inside, int $span = 0): string
    {
        return '<w:tc>'
            . ($span === 0 ? '' : '<w:tcPr><w:gridSpan w:val="' . $span . '"/></w:tcPr>')
            . $inside
            . '</w:tc>';
    }

    /**
     * One list item as WORD writes one: numbering properties on the paragraph
     * and not a character in the text.
     *
     * @param string $text
     * @return string
     */
    private function itemOf(string $text): string
    {
        return '<w:p><w:pPr><w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr></w:pPr>'
            . '<w:r><w:t xml:space="preserve">' . htmlspecialchars($text, ENT_XML1) . '</w:t></w:r></w:p>';
    }

    /**
     * ⚠️ THE 2 MB CAP IS THE SIZE ON THE WIRE AND BOUNDS ONLY THAT. A `.docx`
     * is a zip: measured, a 1,068,100-byte upload holding a 300 MB
     * `word/document.xml` — 1,029:1, near deflate's own ceiling — exhausted
     * production's `memory_limit = 256M` inside `ZipArchive->getFromName`, and
     * a 209 KB upload already reached it. An E_ERROR is not a `\Throwable`, so
     * the `catch` never ran, the `finally` never ran, and every attempt was a
     * 500 that also leaked its temp upload.
     *
     * ⚠️ AND THE ANSWER IS AN EMPTY BODY, NEVER AN EXCEPTION. A bomb leaves by
     * the same door as a `.png` renamed to `.docx`, and the controller says
     * "there was nothing in it".
     */
    public function testADecompressionBombIsRefusedRatherThanInflated(): void
    {
        $bomb = $this->bombOf(48);

        // A bomb the size cap would have refused anyway proves nothing.
        $this->assertLessThan(NoteImport::MAX_BYTES, strlen($bomb));

        memory_reset_peak_usage();
        $floor = memory_get_peak_usage(true);

        $read = $this->import()->read('bomb.docx', $bomb);

        $this->assertSame('', $read['markdown']);
        $this->assertLessThan(
            32 * 1024 * 1024,
            memory_get_peak_usage(true) - $floor,
            'the forty-eight megabytes inside the zip were inflated'
        );
    }

    /**
     * ⚠️ AND THE TEMP UPLOAD GOES WITH IT. `fromDocx()` writes the bytes under
     * `sys_get_temp_dir()` because `ZipArchive` opens a path and not a string;
     * the fatal above walked straight past the `finally` that removes it, so a
     * worker dying on a bomb also left a copy of every one behind.
     */
    public function testARefusedDocumentLeavesNoTempFileBehind(): void
    {
        $found = static fn (): array => (array) glob(sys_get_temp_dir() . '/piju-docx*');

        $before = $found();
        $read = $this->import()->read('bomb.docx', $this->bombOf(20));

        $this->assertSame('', $read['markdown']);
        $this->assertSame([], array_values(array_diff($found(), $before)));
    }

    /**
     * ⚠️ THE DECLARED SIZE IS A NUMBER OUT OF A STRANGER'S FILE. `statName()`
     * is the cheap refusal — the bomb above never reaches an allocator at all
     * — but it reads the zip's OWN central directory, so a file is free to
     * declare four kilobytes for a stream holding twenty megabytes. The read
     * therefore asks for one byte more than was declared: the extra byte comes
     * back, and a part whose stream is longer than its directory admits is a
     * part this class will not read.
     *
     * ⚠️ AND WHAT IS ALLOCATED IS THE DECLARED SIZE, NOT THE CEILING. Asking
     * for `MAX_INFLATED_BYTES + 1` bounded it too, and cost 16 MB of
     * allocation per part however small the part was — measured, 32 MB of peak
     * to read a one-kilobyte `.docx`, for two hundred bytes of XML.
     */
    public function testAZipThatLiesAboutAPartsSizeIsRefusedWithoutInflatingIt(): void
    {
        $liar = $this->liarOf(20, 4096);

        memory_reset_peak_usage();
        $floor = memory_get_peak_usage(true);

        $read = $this->import()->read('liar.docx', $liar);

        $this->assertSame('', $read['markdown']);
        $this->assertLessThan(
            8 * 1024 * 1024,
            memory_get_peak_usage(true) - $floor,
            'the read allocated the ceiling rather than what the directory declared'
        );
    }

    /**
     * ⚠️ A CEILING THAT REFUSES A REAL DOCUMENT IS A BUG OF ITS OWN, and it is
     * the half of the bomb nobody notices: the refusal is worded "there was
     * nothing in it", so a report that is merely long looks like a file the
     * product could not read.
     */
    public function testALongDocumentIsStillReadWhole(): void
    {
        $read = $this->import()->read('report.docx', $this->longDocxOf(2));

        $this->assertStringEndsWith('Last of many.', $read['markdown']);
    }

    /**
     * ⚠️ AND THE TWO CEILINGS ARE SET AGAINST EACH OTHER. `MAX_BYTES` refuses
     * the upload at 2 MB and `document.xml` deflates about 6.9:1 on
     * Word-shaped markup — `w:rsid*` on everything, a `w:rPr` on every run —
     * so nothing the size cap admits can inflate past about 13.8 MB. An
     * inflated ceiling below that would start refusing documents the size cap
     * accepts, which is the failure this whole guard exists to avoid causing.
     */
    public function testTheInflatedCeilingCannotRefuseWhatTheSizeCapAdmits(): void
    {
        $ceiling = (new \ReflectionClass(NoteImport::class))->getConstant('MAX_INFLATED_BYTES');

        $this->assertIsInt($ceiling);
        $this->assertGreaterThanOrEqual(NoteImport::MAX_BYTES * 7, $ceiling);
    }

    /**
     * ⚠️ THE QUERY WAS `//w:body/w:p`, WHICH IS THE PARAGRAPHS THAT ARE DIRECT
     * CHILDREN OF THE BODY. Every word inside a `w:tbl` was dropped without a
     * trace: a rota of a line and a four-cell table imported as an empty body,
     * and the controller answered "there was nothing in it" for a document
     * full of words. Rotas, invoices and price lists are exactly the documents
     * whose content IS the table.
     *
     * ⚠️ AND IN DOCUMENT ORDER, which is what the union buys. Two queries
     * would put every table after every paragraph, and nobody would ever
     * notice on a document with one table in it.
     */
    public function testATableKeepsItsWordsWhereItWasWritten(): void
    {
        $read = $this->import()->read('rota.docx', $this->docxOf(
            $this->paragraphOf('Before the table.')
            . $this->tableOf(
                $this->rowOf($this->cellOf($this->paragraphOf('Day')), $this->cellOf($this->paragraphOf('Who'))),
                $this->rowOf($this->cellOf($this->paragraphOf('Mon')), $this->cellOf($this->paragraphOf('Ana'))),
            )
            . $this->paragraphOf('After the table.')
        ));

        $this->assertSame(
            "Before the table.\n\n| Day | Who |\n| --- | --- |\n| Mon | Ana |\n\nAfter the table.",
            $read['markdown']
        );

        // And it is a table on the way to a screen, not four lines of pipes:
        // the grid IS the meaning, and the same words as a list say nothing.
        $html = TaskMarkdown::render($read['markdown']);

        $this->assertStringContainsString('<th>Day</th>', $html);
        $this->assertStringContainsString('<td>Ana</td>', $html);
    }

    /**
     * ⚠️ A ROW SHORT OF THE DELIMITER'S COUNT IS A ROW A RENDERER TRUNCATES,
     * so a merged cell (`w:gridSpan`) or a ragged row would take its words off
     * the screen with nothing left to say they had been there. The empty cells
     * behind a merged one are also what keeps every row below it under the
     * right heading.
     */
    public function testAMergedOrRaggedRowIsPaddedToTheTablesWidth(): void
    {
        $read = $this->import()->read('rota.docx', $this->docxOf($this->tableOf(
            $this->rowOf(
                $this->cellOf($this->paragraphOf('Day')),
                $this->cellOf($this->paragraphOf('Who')),
                $this->cellOf($this->paragraphOf('Note')),
            ),
            $this->rowOf($this->cellOf($this->paragraphOf('Mon'), 2), $this->cellOf($this->paragraphOf('late'))),
            $this->rowOf($this->cellOf($this->paragraphOf('Tue'))),
        )));

        $this->assertSame(
            "| Day | Who | Note |\n| --- | --- | --- |\n| Mon |  | late |\n| Tue |  |  |",
            $read['markdown']
        );

        $html = TaskMarkdown::render($read['markdown']);

        $this->assertStringContainsString('<td>late</td>', $html);
        $this->assertStringContainsString('<td>Tue</td>', $html);
    }

    /**
     * ⚠️ A TABLE INSIDE A CELL IS LEGAL IN WORD AND IMPOSSIBLE IN GFM. Its
     * words arrive as the cell's words — one line, one table — rather than
     * recursing the converter into a second grid that no renderer could draw.
     */
    public function testATableInsideACellArrivesAsItsWordsRatherThanRecursing(): void
    {
        $read = $this->import()->read('rota.docx', $this->docxOf($this->tableOf($this->rowOf(
            $this->cellOf(
                $this->paragraphOf('outer')
                . $this->tableOf($this->rowOf(
                    $this->cellOf($this->paragraphOf('inner a')),
                    $this->cellOf($this->paragraphOf('inner b')),
                ))
            ),
            $this->cellOf($this->paragraphOf('right')),
        ))));

        $this->assertSame("| outer inner a inner b | right |\n| --- | --- |", $read['markdown']);

        // One delimiter row is one table. A second would be the inner grid
        // drawn again inside the outer one, which is where a recursion shows.
        $delimiters = array_filter(
            explode("\n", $read['markdown']),
            static fn (string $line): bool => preg_match('/^[|\s-]+$/', $line) === 1
        );

        $this->assertCount(1, $delimiters);
    }

    /**
     * ⚠️ A PIPE IS THE COLUMN BOUNDARY. One typed into a cell splits it in
     * two, shifts every cell after it and pushes the last of them off the end
     * of the row — so a row silently loses its last words.
     */
    public function testAPipeTypedInACellCannotSplitTheRow(): void
    {
        $read = $this->import()->read('rota.docx', $this->docxOf($this->tableOf(
            $this->rowOf($this->cellOf($this->paragraphOf('a|b')), $this->cellOf($this->paragraphOf('c'))),
            $this->rowOf($this->cellOf($this->paragraphOf('d')), $this->cellOf($this->paragraphOf('e'))),
        )));

        $this->assertSame("| a\\|b | c |\n| --- | --- |\n| d | e |", $read['markdown']);

        $html = TaskMarkdown::render($read['markdown']);

        $this->assertStringContainsString('<th>a|b</th>', $html);
        $this->assertStringContainsString('<td>e</td>', $html);
    }

    /**
     * ⚠️ `w:gridSpan` IS A NUMBER OUT OF A STRANGER'S DOCUMENT and this class
     * expands it into that many cells. Word's own tables stop at 63 columns,
     * so a file claiming sixty thousand is not a file Word wrote — and without
     * the cap it is sixty thousand empty pipes on every row of the note.
     */
    public function testAGridSpanCannotWidenATableBeyondWordsOwnLimit(): void
    {
        $widest = (new \ReflectionClass(NoteImport::class))->getConstant('MAX_TABLE_COLUMNS');

        $read = $this->import()->read('rota.docx', $this->docxOf($this->tableOf(
            $this->rowOf($this->cellOf($this->paragraphOf('a'), 60000), $this->cellOf($this->paragraphOf('b'))),
            $this->rowOf($this->cellOf($this->paragraphOf('c')), $this->cellOf($this->paragraphOf('d'))),
        )));

        $header = explode("\n", $read['markdown'])[0];

        $this->assertSame($widest, substr_count($header, '|') - 1);
        $this->assertStringStartsWith('| a |  |', $header);
    }

    /**
     * ⚠️ `<` AND `>` WERE MISSING FROM THE `.docx` HALF while the `.txt` half
     * had them, so the same characters survived one importer and were DELETED
     * by the other. `TaskMarkdown` renders with `html_input: strip`: measured,
     * `Dear <Client name>, wrap it in a <div>.` reached a screen as
     * `Dear &lt;Client name&gt;, wrap it in a .` — which reads as a typo
     * rather than as an importer bug. A paragraph BEGINNING `<div>` is worse:
     * CommonMark calls it an HTML block and the whole paragraph rendered as
     * nothing at all.
     *
     * ⚠️ AND IT IS TESTED THROUGH THE REAL RENDERER. The escape is only
     * correct if `TaskMarkdown` puts the characters back on the screen; a test
     * that stopped at the Markdown would pass on an escape that renders as a
     * backslash.
     */
    public function testTagShapedWordsFromWordSurviveTheRenderer(): void
    {
        $read = $this->import()->read('letter.docx', $this->docxOf(
            $this->paragraphOf('Keep the words.')
            . $this->paragraphOf('Dear <Client name>, wrap it in a <div>.')
            . $this->paragraphOf('<div> begins this one.')
        ));

        $html = TaskMarkdown::render($read['markdown']);

        $this->assertStringContainsString('<p>Dear &lt;Client name&gt;, wrap it in a &lt;div&gt;.</p>', $html);
        $this->assertStringContainsString('<p>&lt;div&gt; begins this one.</p>', $html);
    }

    /**
     * ⚠️ A `#` TYPED IN WORD IS A HASH SOMEBODY TYPED. The `.docx` half
     * escaped inside a run and never at a line START, so a paragraph whose
     * literal text was `# Draft` was promoted to a heading and then EATEN by
     * `titleFrom()` — the line left the note altogether. `- `, `> ` and `1. `
     * promoted the same way and stayed, wearing structure nobody asked for.
     *
     * ⚠️ AND THE FILENAME IS STILL THE TITLE, which is the half that showed:
     * a promoted `# Draft` became the note's name.
     */
    public function testMarkdownCharactersTypedIntoWordStayCharacters(): void
    {
        $read = $this->import()->read('typed.docx', $this->docxOf(
            $this->paragraphOf('Keep this first.')
            . $this->paragraphOf('# Draft')
            . $this->paragraphOf('- x')
            . $this->paragraphOf('> x')
            . $this->paragraphOf('1. x')
        ));

        $this->assertSame('typed', $read['title']);

        $html = TaskMarkdown::render($read['markdown']);

        $this->assertStringContainsString('<p># Draft</p>', $html);
        $this->assertStringContainsString('<p>- x</p>', $html);
        $this->assertStringContainsString('<p>&gt; x</p>', $html);
        $this->assertStringContainsString('<p>1. x</p>', $html);
        $this->assertStringNotContainsString('<h1>', $html);
        $this->assertStringNotContainsString('<li>', $html);
        $this->assertStringNotContainsString('<blockquote>', $html);

        // ⚠️ AND THE FIRST LINE WAS THE ONE THAT DISAPPEARED. A promoted
        // `# Draft` at the top of a document became the note's NAME, and
        // `titleFrom()` then took the line out of the body on its way past —
        // so the sentence the writer typed left the note altogether and the
        // note was called Draft.
        $first = $this->import()->read('typed.docx', $this->docxOf(
            $this->paragraphOf('# Draft') . $this->paragraphOf('Doors at seven.')
        ));

        $this->assertSame('typed', $first['title']);
        $this->assertStringContainsString('<p># Draft</p>', TaskMarkdown::render($first['markdown']));
    }

    /**
     * ⚠️ AND THIS IS THE REGRESSION THE ESCAPE ABOVE COULD EASILY HAVE CAUSED.
     * A real Word heading, list or quote is a STYLE on the paragraph —
     * `w:pStyle`, `w:numPr` — never a character in the text, so no amount of
     * escaping can reach it. Escaping the words and putting the style's own
     * prefix on afterwards is what keeps both true at once; the other order
     * escapes the prefix and turns every heading in the document into prose.
     */
    public function testWordsOwnHeadingsAndListsAreStillStructure(): void
    {
        $read = $this->import()->read('rota.docx', $this->docxOf(
            $this->paragraphOf('Rota 2026', 'Title')
            . $this->paragraphOf('Who is on', 'Heading2')
            . $this->itemOf('Ana')
            . $this->itemOf('Milo')
            . $this->paragraphOf('Bring your own mug.', 'Quote')
        ));

        $this->assertSame('Rota 2026', $read['title']);

        $html = TaskMarkdown::render($read['markdown']);

        $this->assertStringContainsString('<h2>Who is on</h2>', $html);
        $this->assertStringContainsString('<li>Ana</li>', $html);
        $this->assertStringContainsString('<li>Milo</li>', $html);
        $this->assertStringContainsString('<blockquote>', $html);
    }

    /**
     * ⚠️ A TITLE IS STORED AS PROSE, and nothing renders it as Markdown again.
     * `titleFrom()` lifted it out of a heading the `.docx` half had already
     * escaped, so a Title-styled `Rota_2026 *draft*` stored
     * `Rota\_2026 \*draft\*` — printed with its backslashes in the notes list,
     * in the published page's `<h1>`, its contents list and its `<h2>`. It
     * broke wiki links too: `[[Rota_2026]]` folds to `rota_2026` and never
     * matched a stored `rota\_2026`.
     *
     * ⚠️ AND ONLY BEFORE ASCII PUNCTUATION, which is CommonMark's own rule —
     * so a Windows path in a heading keeps every backslash it was written
     * with. The `.md` half never escaped anything, so the two importers used
     * to disagree about the same heading; they now answer it in one place.
     */
    public function testTheStoredTitleIsProseRatherThanEscapedMarkdown(): void
    {
        $read = $this->import()->read('rota.docx', $this->docxOf(
            $this->paragraphOf('Rota_2026 *draft*', 'Title') . $this->paragraphOf('Doors at seven.')
        ));

        $this->assertSame('Rota_2026 *draft*', $read['title']);
        $this->assertSame('Doors at seven.', $read['markdown']);

        $path = $this->import()->read('paths.docx', $this->docxOf(
            $this->paragraphOf('C:\\rotas\\2026', 'Title') . $this->paragraphOf('Doors at seven.')
        ));

        $this->assertSame('C:\\rotas\\2026', $path['title']);

        // The same heading, written as Markdown, now gives the same title.
        $this->assertSame(
            'Rota_2026 *draft*',
            $this->import()->read('rota.md', "# Rota\\_2026 \\*draft\\*\n\nDoors at seven.")['title']
        );
    }

    /**
     * ⚠️ THE READER TAKES THE UPLOAD AND NOTHING ELSE. `readOr()` carried a
     * `?string $unused` first parameter that every call site passed `null` to
     * and the body never named — a parameter a reader has to check the body to
     * dismiss. It is private, so its two call sites inside the controller are
     * every call site there is.
     */
    public function testTheUploadReaderTakesTheUploadAndNothingElse(): void
    {
        $reader = new \ReflectionMethod(NoteImportController::class, 'readOr');
        $parameters = $reader->getParameters();

        $this->assertTrue($reader->isPrivate());
        $this->assertCount(1, $parameters);
        $this->assertSame('file', $parameters[0]->getName());
        $this->assertSame(UploadedFile::class, (string) $parameters[0]->getType());

        $source = (string) file_get_contents(base_path('app/Http/Controllers/NoteImportController.php'));

        $this->assertSame(2, preg_match_all('/->readOr\(\$[a-zA-Z\[\]0-9]+\)/', $source));
        $this->assertSame(2, substr_count($source, '->readOr('));
    }
}
