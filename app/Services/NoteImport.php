<?php

namespace App\Services;

use DOMDocument;
use DOMElement;
use DOMNode;
use DOMXPath;
use ZipArchive;

/**
 * A file somebody dropped, as the Markdown a note stores.
 *
 * ⚠️ IT PRODUCES MARKDOWN, NEVER HTML, and that is the whole security story of
 * this class. `notes.body` is Markdown and `TaskMarkdown` renders it with
 * `html_input: strip` — so anything this class emits goes through that strip on
 * the way to a screen. A converter that produced HTML would be handing the
 * renderer the one thing it is written to refuse.
 *
 * ⚠️ AND NO NEW DEPENDENCY. A `.docx` is a zip with an XML document in it;
 * `ZipArchive` and `DOMDocument` are both already here. PHPWord would be a
 * package, a parser and an attack surface for a feature whose whole job is to
 * read three tags.
 *
 * ⚠️ THE THREE KINDS ARE DELIBERATELY UNEQUAL. `.md` is already what a note
 * stores and is taken verbatim. `.txt` is PROSE and is escaped — a line
 * beginning `# ` in a text file is a hash somebody typed, not a heading, and
 * silently promoting it rewrites what they wrote. `.docx` is the only one that
 * is really converted, and it converts what Word can express that Markdown
 * also can: headings, bold, italic, lists, links, tables. Everything else
 * becomes its own text, which is the honest failure — a colour or a text box
 * is a thing a note has no way to hold.
 *
 * @package App\Services
 */
class NoteImport
{
    /**
     * What this class will read, lower-cased, without the dot.
     *
     * ⚠️ THE LIST IS THE VALIDATION. The controller checks the extension
     * against this and nothing else decides — a MIME type arrives from the
     * browser and is whatever the browser felt like saying.
     */
    public const EXTENSIONS = ['md', 'markdown', 'txt', 'docx'];

    /**
     * Largest file this will read, in bytes.
     *
     * ⚠️ A NOTE IS PROSE. Two megabytes of Markdown is roughly a novel; a
     * `.docx` bigger than this is a document with pictures in it, and the
     * pictures are exactly what cannot survive the conversion. Refusing is
     * kinder than importing the words and dropping everything else silently.
     */
    public const MAX_BYTES = 2 * 1024 * 1024;

    /**
     * Most INFLATED bytes this will read out of one `.docx`, every part of it
     * together.
     *
     * ⚠️ `MAX_BYTES` BOUNDS THE UPLOAD AND THEREFORE BOUNDS NOTHING. A `.docx`
     * is a zip and a zip stores what deflate made of the words, so the two
     * numbers are related by whatever ratio the person who built the file
     * chose: a 1,068,100-byte upload holding a 300 MB `word/document.xml`
     * (measured at 1,029:1, near deflate's own 1,032:1 ceiling) killed the
     * worker outright against production's `memory_limit = 256M` —
     * `Allowed memory size of 268435456 bytes exhausted (tried to allocate
     * 314622200 bytes)`, frame #0 `ZipArchive->getFromName`. A 209 KB upload
     * was already enough. And an E_ERROR is not a `\Throwable`: the `catch` in
     * {@see fromDocx()} never ran, its `finally` never ran, so every attempt
     * answered 500 AND left its temp upload behind in `sys_get_temp_dir()`.
     *
     * ⚠️ 16 MB IS DELIBERATELY GENEROUS, because a ceiling that refuses a real
     * document is a bug of its own. Measured on Word-shaped markup — `w:rsid*`
     * on everything, a `w:rPr` on every run — `document.xml` deflates about
     * 6.9:1, so the 2 MB `MAX_BYTES` already refuses above cannot carry more
     * than ~13.8 MB of it: nothing the size cap admits is refused here. That
     * same 16 MB is around 500,000 words, five times the "roughly a novel"
     * MAX_BYTES is set by, and costs ~52 MB of PHP memory and ~100 MB of
     * resident set to parse — while the bomb above is refused by a factor of
     * nineteen.
     *
     * ⚠️ AND RESIDENT SET IS WHY `memory_limit` WAS NEVER THE BACKSTOP.
     * libxml2 allocates the DOM with its own `malloc`, outside PHP's
     * accounting: a document part that fits under the limit as a string can
     * still take the container down as a tree. This line is the only number
     * that bounds both.
     */
    private const MAX_INFLATED_BYTES = 16 * 1024 * 1024;

    /**
     * Widest table this will draw, in columns.
     *
     * ⚠️ IT IS WORD'S OWN LIMIT, not a taste — a table in Word stops at 63
     * columns, so a file claiming more is not a file Word wrote. It is
     * enforced because `w:gridSpan` is a number out of a stranger's document
     * that {@see docxTable()} expands into that many cells: without this,
     * `w:gridSpan w:val="60000"` is sixty thousand empty pipes on every row.
     */
    private const MAX_TABLE_COLUMNS = 63;

    /**
     * One file, as a title and a body.
     *
     * @param string $filename The name as uploaded — only its extension and
     *        its stem are read, never a path.
     * @param string $contents
     * @return array{title: string, markdown: string}
     */
    public function read(string $filename, string $contents): array
    {
        $extension = strtolower((string) pathinfo($filename, PATHINFO_EXTENSION));
        $stem = trim((string) pathinfo($filename, PATHINFO_FILENAME));

        $markdown = match ($extension) {
            'docx' => $this->fromDocx($contents),
            'txt' => $this->fromText($contents),
            default => $this->fromMarkdown($contents),
        };

        [$title, $markdown] = $this->titleFrom($markdown, $stem);

        // ⚠️ Control and format characters: a NUL in a file name or heading is a
        // raw SQL error (22P05) on insert, and an invisible one is a title nobody can retype.
        $title = trim((string) preg_replace('/[\p{Cc}\p{Cf}]/u', '', $title));

        return ['title' => $title === '' ? __('app.note_untitled') : $title, 'markdown' => $markdown];
    }

    /**
     * The note's title, and the body with it taken off.
     *
     * ⚠️ A LEADING `# Heading` WINS OVER THE FILENAME, and is then REMOVED. A
     * document whose first line is its title would otherwise say its own name
     * twice — once as the note's title and once as an `<h1>` above the prose —
     * which is what every importer that does not do this looks like.
     *
     * ⚠️ THE FILENAME IS THE FALLBACK, not the first sentence. A note called
     * "Doors at seven. Bar closes at" is worse than one called "rota", and the
     * person who named the file chose that name on purpose.
     *
     * @param string $markdown
     * @param string $stem
     * @return array{0: string, 1: string}
     */
    private function titleFrom(string $markdown, string $stem): array
    {
        $body = ltrim($markdown, "\n");

        // ⚠️ `[^\n]+`, NOT `(.+?)`. Lazy, the shortest match wins — `# The rota`
        // gave a title of "T" and a body beginning "he rota", because
        // `[ \t]*\n?` is happy matching nothing. Greedy to the end of the line
        // is what "the first line" means.
        if (preg_match('/^#[ \t]+([^\n]+)\n?/', $body, $found) === 1) {
            // ⚠️ AND THE ESCAPES COME BACK OFF, because a title is stored as
            // PROSE and is never rendered as Markdown again. The heading this
            // reads was written by the `.docx` half a moment ago, which
            // escapes what Word's writer typed — so a Title-styled
            // `Rota_2026 *draft*` reached this line as `Rota\_2026 \*draft\*`
            // and the backslashes went into `notes.title`, where they showed
            // in the notes list, in the published page's `<h1>`, its contents
            // list and its `<h2>`. It broke wiki links too: `[[Rota_2026]]`
            // folds to `rota_2026` and never matched a stored `rota\_2026`.
            // The `.md` half escapes nothing, so the two importers disagreed
            // about the same heading.
            $title = trim($this->unescape($found[1]));

            if ($title !== '') {
                return [mb_substr($title, 0, 160), ltrim(substr($body, strlen($found[0])), "\n")];
            }
        }

        $named = trim(preg_replace('/[_-]+/', ' ', $stem) ?? '');

        return [mb_substr($named === '' ? __('app.note_untitled') : $named, 0, 160), $body];
    }

    /**
     * `.md` — already what a note stores.
     *
     * Only the line endings are touched: a file written on Windows arrives
     * with `\r\n`, and a `\r` inside a stored body shows up as a blank line
     * nobody typed.
     *
     * @param string $contents
     * @return string
     */
    private function fromMarkdown(string $contents): string
    {
        return trim(str_replace(["\r\n", "\r"], "\n", $this->utf8($contents)));
    }

    /**
     * `.txt` — prose, escaped so it stays prose.
     *
     * ⚠️ EVERY MARKDOWN CHARACTER IS ESCAPED, not just the dangerous ones. A
     * text file is what somebody typed: `*` is an asterisk, `# ` is a hash and
     * a space, and a converter that promoted either would be rewriting their
     * words on the way in. The one thing kept is the paragraph breaks.
     *
     * ⚠️ AND IT IS THE SAME TWO PASSES THE `.docx` HALF RUNS, deliberately the
     * same functions. They were two copies that had drifted: this one escaped
     * `<` and `>` and {@see escapeInline()} did not, so a `<div>` typed into
     * Word was DELETED on the way to a screen while the same characters typed
     * into a text file survived. One question, one answer, one place.
     *
     * @param string $contents
     * @return string
     */
    private function fromText(string $contents): string
    {
        $text = trim(str_replace(["\r\n", "\r"], "\n", $this->utf8($contents)));

        return $this->escapeLineStarts($this->escapeInline($text));
    }

    /**
     * `.docx` — a zip with one XML document in it.
     *
     * ⚠️ IT NEVER THROWS ON A FILE IT CANNOT READ. A zip that is not a Word
     * document, a document with no `word/document.xml`, XML that will not
     * parse: every one of them answers with an empty string, and the caller
     * turns that into "there was nothing in it" rather than a 500. Somebody
     * dropping the wrong file is not an error condition.
     *
     * ⚠️ AND ENTITY LOADING IS OFF. `LIBXML_NONET` plus PHP 8's default
     * (external entity loading disabled) is what keeps a hand-made `.docx`
     * from reading a file off the server — the XXE this whole shape is famous
     * for.
     *
     * ⚠️ AND NOTHING IS INFLATED BEFORE ITS SIZE IS BOUNDED. See
     * {@see part()}, and {@see MAX_INFLATED_BYTES} for the 300 MB
     * `document.xml` inside a one-megabyte upload that used to kill the worker
     * here. Only two parts are read, both by name, and no directory is walked
     * — so the number of entries in the zip multiplies into nothing: measured,
     * an entry costs ~87 bytes of headers, which is the only reason `MAX_BYTES`
     * caps the count (~24,000) at all, and opening a zip of 26,000 empty
     * entries costs 3.3 MB of resident set and reads none of them.
     *
     * @param string $contents
     * @return string
     */
    private function fromDocx(string $contents): string
    {
        $path = tempnam(sys_get_temp_dir(), 'piju-docx');

        if ($path === false) {
            return '';
        }

        try {
            file_put_contents($path, $contents);

            $zip = new ZipArchive();

            if ($zip->open($path) !== true) {
                return '';
            }

            $xml = $this->part($zip, 'word/document.xml', self::MAX_INFLATED_BYTES);

            // What the document part spent is not there for the relationships
            // part: the ceiling is for the file, not for each part of it, or
            // two parts of 16 MB would be 32 MB in a worker that has 256.
            $relsXml = $xml === null
                ? null
                : $this->part($zip, 'word/_rels/document.xml.rels', self::MAX_INFLATED_BYTES - strlen($xml));

            $zip->close();

            if ($xml === null || $xml === '') {
                return '';
            }

            return $this->docxBody($xml, $relsXml ?? '');
        } catch (\Throwable $e) {
            report($e);

            return '';
        } finally {
            @unlink($path);
        }
    }

    /**
     * One part of the zip, inflated, or null where it is missing or larger
     * than what is left of the ceiling.
     *
     * ⚠️ TWO GUARDS, AND THEY ARE NOT THE SAME GUARD. `statName()` reads the
     * central directory — 2 MB of peak against the 300 MB bomb — so the size
     * is known before a byte is inflated, and a document that is honestly too
     * big is refused without touching it. But that number is written by
     * whoever built the file, so it is checked against the ceiling and then
     * checked against itself: the read asks for ONE BYTE MORE than the
     * directory declared, and a part that hands back that byte is a part whose
     * stream holds more than its directory admits. Measured on a `.docx`
     * forged to declare 4,096 bytes for a stream holding 40 MB — the local
     * header and the central directory both rewritten — `getFromName($n, 4097)`
     * answers 4,097 bytes, and `getFromName($n)` with no length at all answers
     * 4,096: ext/zip allocates and truncates at whatever it was asked for, so
     * the lie is visible and the allocation is ours either way.
     *
     * ⚠️ AND THE READ IS BOUNDED BY THE DECLARED SIZE, NOT BY THE CEILING.
     * `$ceiling + 1` bounded it too, and cost 16 MB of `zend_string_safe_alloc`
     * on every part however small it was: measured, a 1 KB `.docx` peaked at
     * 32 MB — two parts, two ceilings — for two hundred bytes of XML. The
     * declared size has already been refused above if it is over the ceiling,
     * so asking for it asks for no more than the ceiling ever allowed.
     *
     * ⚠️ AND A REFUSAL IS AN EMPTY BODY, NEVER AN EXCEPTION. It leaves by the
     * same door as a `.png` renamed to `.docx`: the caller says "there was
     * nothing in it". See {@see fromDocx()}.
     *
     * @param ZipArchive $zip
     * @param string $name
     * @param int $ceiling
     * @return string|null
     */
    private function part(ZipArchive $zip, string $name, int $ceiling): ?string
    {
        if ($ceiling <= 0) {
            return null;
        }

        $stat = $zip->statName($name);

        if (!is_array($stat)) {
            return null;
        }

        // A directory with no size in it is a directory that says nothing, and
        // the ceiling is then the only number there is.
        $declared = isset($stat['size']) ? (int) $stat['size'] : $ceiling;

        if ($declared < 0 || $declared > $ceiling) {
            return null;
        }

        $part = $zip->getFromName($name, $declared + 1);

        // The extra byte came back, so the stream is longer than the directory
        // declared and nothing it says about this part is worth believing.
        if (!is_string($part) || strlen($part) > $declared) {
            return null;
        }

        return $part;
    }

    /**
     * The document body, block by block.
     *
     * @param string $xml
     * @param string $relsXml
     * @return string
     */
    private function docxBody(string $xml, string $relsXml): string
    {
        $document = $this->parse($xml);

        if ($document === null) {
            return '';
        }

        $links = $this->docxLinks($relsXml);
        $xpath = new DOMXPath($document);
        $xpath->registerNamespace('w', 'http://schemas.openxmlformats.org/wordprocessingml/2006/main');

        $lines = [];

        // ⚠️ TABLES TOO, AND IN DOCUMENT ORDER. This asked for `//w:body/w:p`
        // alone — only the paragraphs that are DIRECT CHILDREN of the body —
        // so every word inside a `w:tbl` was dropped without a trace: a rota
        // of one heading and a four-cell table imported as a title and an
        // empty body, and the controller answered "there was nothing in it"
        // for a document full of words. Rotas, invoices and price lists are
        // exactly the documents whose content IS the table.
        //
        // ⚠️ A UNION, NOT TWO QUERIES. XPath hands a node-set back in document
        // order, which is what keeps a table between the paragraphs it was
        // written between; two passes would put every table after every
        // paragraph and nobody would ever notice on a one-table document.
        foreach ($xpath->query('//w:body/w:p | //w:body/w:tbl') ?: [] as $block) {
            if (!$block instanceof DOMElement) {
                continue;
            }

            $lines[] = $block->localName === 'tbl'
                ? $this->docxTable($block, $xpath, $links)
                : $this->docxParagraph($block, $xpath, $links);
        }

        // ⚠️ BLANK LINES BETWEEN PARAGRAPHS, and a run of them collapsed. Word
        // documents are full of empty paragraphs used as spacing, and each one
        // would otherwise become its own gap in the Markdown.
        //
        // ⚠️ EXCEPT BETWEEN CONSECUTIVE LIST ITEMS, which are joined by ONE
        // newline. A blank line between two `- ` lines is a LOOSE list in
        // Markdown — every item wrapped in its own paragraph — so a four-line
        // list from Word arrived on screen with the spacing of four
        // paragraphs. Measured against the fixture.
        $kept = array_values(array_filter($lines, static fn (string $line): bool => $line !== ''));
        $body = '';

        foreach ($kept as $at => $line) {
            if ($at === 0) {
                $body = $line;

                continue;
            }

            $bothItems = str_starts_with($line, '- ') && str_starts_with($kept[$at - 1], '- ');
            $body .= ($bothItems ? "\n" : "\n\n") . $line;
        }

        return (string) preg_replace("/\n{3,}/", "\n\n", trim($body));
    }

    /**
     * One paragraph: its style, then its runs.
     *
     * @param DOMElement $paragraph
     * @param DOMXPath $xpath
     * @param array<string, string> $links
     * @return string
     */
    private function docxParagraph(DOMElement $paragraph, DOMXPath $xpath, array $links): string
    {
        $words = $this->docxWords($paragraph, $xpath, $links);

        if ($words === '') {
            return '';
        }

        // ⚠️ WHAT THE WRITER TYPED IS ESCAPED, AND THE STYLE'S OWN PREFIX GOES
        // ON AFTER — in that order, never the other way round. A first
        // paragraph whose literal text was `# Draft` was promoted to a heading
        // here and then eaten by {@see titleFrom()}, so the line the writer
        // typed left the note altogether; `- `, `> ` and `1. ` promoted the
        // same way and stayed, wearing structure nobody asked for. The order
        // matters at both ends: escaping after the prefix would escape the
        // prefix, and prefixing before the escape turns a list item whose text
        // begins `- ` into `- - text`, a nested list nobody wrote.
        //
        // ⚠️ AND A REAL WORD HEADING OR LIST IS A STYLE, NOT A CHARACTER,
        // which is the only reason this is safe: `w:pStyle` and `w:numPr` are
        // read below, off the paragraph, and no escape can reach them.
        $words = $this->escapeLineStarts($words);

        $style = (string) ($xpath->evaluate('string(.//w:pPr/w:pStyle/@w:val)', $paragraph) ?: '');

        // `Heading1`…`Heading6`, and Word's own `Title`, which is an h1 by any
        // other name.
        if (preg_match('/^heading([1-6])$/i', $style, $found) === 1) {
            return str_repeat('#', (int) $found[1]) . ' ' . $words;
        }

        if (strcasecmp($style, 'Title') === 0) {
            return '# ' . $words;
        }

        if (strcasecmp($style, 'Quote') === 0 || strcasecmp($style, 'IntenseQuote') === 0) {
            return '> ' . $words;
        }

        // ⚠️ A LIST IS `w:numPr`, NOT A STYLE. Word marks a list item by
        // numbering properties on the paragraph; `ListParagraph` is the style
        // it usually ALSO carries, but a document from another editor sets the
        // numbering and no style at all.
        $numbering = $xpath->evaluate('count(.//w:pPr/w:numPr)', $paragraph);

        if (is_numeric($numbering) && (int) $numbering > 0) {
            // ⚠️ ALWAYS A BULLET, never `1.`. Whether a list is numbered lives
            // in a separate part (`word/numbering.xml`) keyed by an id, and
            // guessing wrong turns somebody's checklist into a sequence that
            // renumbers itself. A bullet is right for most lists and wrong for
            // none of them in a way that changes the words.
            return '- ' . $words;
        }

        return $words;
    }

    /**
     * A paragraph's words, with its RUNS' formatting and not its own.
     *
     * ⚠️ THE PARAGRAPH'S STYLE IS DELIBERATELY NOT READ HERE, because a table
     * cell wants the words without it: a GFM cell holds inline markup and
     * nothing else, so `- ` in one is two characters on screen and `# ` is
     * two more. {@see docxParagraph()} is these words plus what the style
     * makes of them; {@see docxCell()} is these words and nothing else.
     *
     * @param DOMElement $paragraph
     * @param DOMXPath $xpath
     * @param array<string, string> $links
     * @return string
     */
    private function docxWords(DOMElement $paragraph, DOMXPath $xpath, array $links): string
    {
        $words = '';

        foreach ($paragraph->childNodes as $child) {
            $words .= $this->docxInline($child, $xpath, $links);
        }

        return trim($words);
    }

    /**
     * One `w:tbl`, as a GFM pipe table.
     *
     * ⚠️ A TABLE, NOT ITS PARAGRAPHS IN ORDER. `TaskMarkdown` renders with
     * `GithubFlavoredMarkdownConverter`, so a pipe table renders AS a table —
     * and the grid is the meaning: a column of names under a column of days
     * says who is on when, and the same words as a list of eight lines say
     * nothing. Flattening was the cheaper option and it loses the only thing
     * the table was for.
     *
     * ⚠️ THE FIRST ROW IS THE HEADER, because GFM has no table without one.
     * Most Word tables have a header row and mean it; where one does not, the
     * top row is still the top row and every word is still on screen — which
     * is what the alternative, an empty header above it, would look like
     * anyway.
     *
     * ⚠️ AND EVERY ROW IS PADDED TO THE WIDEST. A merged cell (`w:gridSpan`)
     * or a ragged row would otherwise carry fewer cells than the delimiter
     * promises, and a renderer drops what does not line up: the words would be
     * gone with nothing on screen to say so.
     *
     * @param DOMElement $table
     * @param DOMXPath $xpath
     * @param array<string, string> $links
     * @return string
     */
    private function docxTable(DOMElement $table, DOMXPath $xpath, array $links): string
    {
        $rows = [];
        $width = 0;

        foreach ($xpath->query('./w:tr', $table) ?: [] as $row) {
            if (!$row instanceof DOMElement) {
                continue;
            }

            $cells = [];

            foreach ($xpath->query('./w:tc', $row) ?: [] as $cell) {
                if (!$cell instanceof DOMElement || count($cells) >= self::MAX_TABLE_COLUMNS) {
                    continue;
                }

                $cells[] = $this->docxCell($cell, $xpath, $links);

                // A merged cell is ONE cell standing over several columns, and
                // the empty ones behind it are what keeps every row below it
                // under the right heading. See MAX_TABLE_COLUMNS for why the
                // span is a number this class does not simply believe.
                $span = (int) ($xpath->evaluate('string(./w:tcPr/w:gridSpan/@w:val)', $cell) ?: '1');

                for ($more = 1; $more < $span && count($cells) < self::MAX_TABLE_COLUMNS; $more++) {
                    $cells[] = '';
                }
            }

            if ($cells === []) {
                continue;
            }

            $rows[] = $cells;
            $width = max($width, count($cells));
        }

        // A grid of empty cells is spacing somebody drew, not words — and a
        // table of nothing but pipes is worse on screen than no table.
        if ($width === 0 || implode('', array_merge(...$rows)) === '') {
            return '';
        }

        $lines = [
            $this->docxRow((array) array_shift($rows), $width),
            $this->docxRow(array_fill(0, $width, '---'), $width),
        ];

        foreach ($rows as $row) {
            $lines[] = $this->docxRow($row, $width);
        }

        return implode("\n", $lines);
    }

    /**
     * One row of a pipe table, padded and cut to the table's width.
     *
     * @param array<int, string> $cells
     * @param int $width
     * @return string
     */
    private function docxRow(array $cells, int $width): string
    {
        return '| ' . implode(' | ', array_slice(array_pad($cells, $width, ''), 0, $width)) . ' |';
    }

    /**
     * One `w:tc`, as the single line a GFM cell can hold.
     *
     * ⚠️ EVERY PARAGRAPH IN IT, AT ANY DEPTH, JOINED BY SPACES. A cell ends at
     * the newline, so a cell of three paragraphs is one line or it is a broken
     * table. `.//w:p` is also what makes a table INSIDE a cell — legal in
     * Word, impossible in GFM — arrive as its words rather than recursing this
     * class at all, and it catches a paragraph wrapped in a content control
     * (`w:sdt`) on the way past.
     *
     * ⚠️ AND EVERY PIPE IS ESCAPED. A pipe IS the column boundary: one typed
     * into a cell splits it in two, shifts every cell after it and pushes the
     * last of them off the end of the row, so a row would silently lose its
     * last words.
     *
     * @param DOMElement $cell
     * @param DOMXPath $xpath
     * @param array<string, string> $links
     * @return string
     */
    private function docxCell(DOMElement $cell, DOMXPath $xpath, array $links): string
    {
        $said = [];

        foreach ($xpath->query('.//w:p', $cell) ?: [] as $paragraph) {
            if (!$paragraph instanceof DOMElement) {
                continue;
            }

            $words = $this->docxWords($paragraph, $xpath, $links);

            if ($words !== '') {
                $said[] = $words;
            }
        }

        $line = (string) preg_replace('/\s+/u', ' ', implode(' ', $said));

        return trim(str_replace('|', '\\|', $line));
    }

    /**
     * One node inside a paragraph: a run, or a hyperlink holding runs.
     *
     * @param DOMNode $node
     * @param DOMXPath $xpath
     * @param array<string, string> $links
     * @return string
     */
    private function docxInline(DOMNode $node, DOMXPath $xpath, array $links): string
    {
        if (!$node instanceof DOMElement) {
            return '';
        }

        $name = $node->localName;

        if ($name === 'hyperlink') {
            $words = '';

            foreach ($node->childNodes as $child) {
                $words .= $this->docxInline($child, $xpath, $links);
            }

            $id = $node->getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'id');
            $href = $links[$id] ?? '';

            // A link with no target left in the relationships is just its
            // words — a Markdown link to nowhere is worse than no link.
            return $href === '' || trim($words) === '' ? $words : '[' . trim($words) . '](' . $href . ')';
        }

        if ($name !== 'r') {
            return '';
        }

        $text = '';

        foreach ($node->childNodes as $child) {
            if (!$child instanceof DOMElement) {
                continue;
            }

            $text .= match ($child->localName) {
                't' => $child->textContent,
                // A tab inside a run is spacing, and a line break inside a
                // paragraph is a real one the writer put there.
                'tab' => ' ',
                'br' => "\n",
                default => '',
            };
        }

        if (trim($text) === '') {
            return $text;
        }

        // ⚠️ THE MARKERS GO AROUND THE TRIMMED WORDS, and the spaces stay
        // outside them. `** bold **` is not bold in any renderer — Markdown
        // requires the marker to touch the word — so a run whose text has a
        // leading space would otherwise arrive as literal asterisks.
        $lead = substr($text, 0, strlen($text) - strlen(ltrim($text)));
        $tail = substr($text, strlen(rtrim($text)));
        $core = $this->escapeInline(trim($text));

        $bold = $xpath->evaluate('count(.//w:rPr/w:b[not(@w:val="0")])', $node);
        $italic = $xpath->evaluate('count(.//w:rPr/w:i[not(@w:val="0")])', $node);

        if (is_numeric($italic) && (int) $italic > 0) {
            $core = '_' . $core . '_';
        }

        if (is_numeric($bold) && (int) $bold > 0) {
            $core = '**' . $core . '**';
        }

        return $lead . $core . $tail;
    }

    /**
     * `rId7` => the address it stands for.
     *
     * ⚠️ ONLY http, https AND mailto SURVIVE. A `.docx` can carry a `file://`
     * relationship, and a document from a stranger's machine is exactly the
     * place one would come from — `TaskMarkdown` would refuse to render it
     * anyway, and dropping it here means the prose does not carry a dead link
     * either.
     *
     * @param string $relsXml
     * @return array<string, string>
     */
    private function docxLinks(string $relsXml): array
    {
        if ($relsXml === '') {
            return [];
        }

        $document = $this->parse($relsXml);

        if ($document === null) {
            return [];
        }

        $found = [];

        foreach ($document->getElementsByTagName('Relationship') as $relationship) {
            if (!$relationship instanceof DOMElement) {
                continue;
            }

            $target = trim($relationship->getAttribute('Target'));

            if ($target !== '' && preg_match('#^(https?|mailto):#i', $target) === 1) {
                $found[$relationship->getAttribute('Id')] = $target;
            }
        }

        return $found;
    }

    /**
     * Parse XML with the network and entities off, answering null on anything
     * that will not parse.
     *
     * @param string $xml
     * @return DOMDocument|null
     */
    private function parse(string $xml): ?DOMDocument
    {
        $previous = libxml_use_internal_errors(true);
        $document = new DOMDocument();

        // ⚠️ `LIBXML_NONET`, AND NO `LIBXML_NOENT`. Together with PHP 8's
        // default — external entity loading off — this is what stops a
        // hand-made `.docx` reading a file off the server and putting it in
        // somebody's note.
        $ok = $document->loadXML($xml, LIBXML_NONET | LIBXML_NOERROR | LIBXML_NOWARNING);

        libxml_clear_errors();
        libxml_use_internal_errors($previous);

        return $ok ? $document : null;
    }

    /**
     * The Markdown characters inside a line, escaped.
     *
     * Word's own formatting is what becomes markup; an asterisk somebody typed
     * INTO a Word document is an asterisk, and so is one in a `.txt`, which is
     * why {@see fromText()} asks this same function rather than keeping a
     * second list.
     *
     * ⚠️ `<` AND `>` ARE IN THE LIST, and were missing from the `.docx` half
     * for as long as it existed while the `.txt` half had them. `TaskMarkdown`
     * renders with `html_input: strip`, so a tag-shaped word is DELETED rather
     * than shown: `wrap it in a <div>` imported as a sentence with a hole in
     * it, which reads as a typo rather than as an importer bug. Worse, a
     * paragraph BEGINNING `<div>` is an HTML block in CommonMark and the whole
     * paragraph rendered as nothing. `Dear <Client name>` is the same trap in
     * a document nobody would call markup.
     *
     * @param string $text
     * @return string
     */
    private function escapeInline(string $text): string
    {
        return (string) preg_replace('/([\\\\`*_\[\]<>])/', '\\\\$1', $text);
    }

    /**
     * What a line START would mean in Markdown, escaped.
     *
     * ⚠️ AFTER {@see escapeInline()}, NEVER BEFORE IT. This pass writes
     * backslashes of its own, and an inline pass run afterwards would escape
     * those: `\# heading` becomes `\\# heading`, which renders as a backslash
     * followed by a real heading — the promotion this exists to stop, plus a
     * stray character.
     *
     * ⚠️ AND `>` IS IN THE FIRST GROUP FOR CALLERS THAT SKIP THE INLINE PASS.
     * After `escapeInline()` a leading `>` is already `\>`, so the group is
     * carrying `#` alone; it stays because a line start is what it is whoever
     * asks.
     *
     * @param string $text
     * @return string
     */
    private function escapeLineStarts(string $text): string
    {
        $escaped = (string) preg_replace('/^(\s*)([#>])/m', '$1\\\\$2', $text);
        $escaped = (string) preg_replace('/^(\s*)([-+])(\s)/m', '$1\\\\$2$3', $escaped);

        return (string) preg_replace('/^(\s*)(\d+)\.(\s)/m', '$1$2\\\\.$3', $escaped);
    }

    /**
     * A line's words with the Markdown escapes taken back off.
     *
     * ⚠️ ONLY BEFORE ASCII PUNCTUATION, which is CommonMark's own rule: a
     * backslash escapes punctuation and is a literal backslash anywhere else,
     * so `C:\path` keeps its backslash and `Rota\_2026` does not. The one
     * caller is {@see titleFrom()} — a title is stored as prose and nothing
     * renders it as Markdown again.
     *
     * @param string $text
     * @return string
     */
    private function unescape(string $text): string
    {
        return (string) preg_replace('/\\\\([!-\/:-@\[-`{-~])/', '$1', $text);
    }

    /**
     * Whatever arrived, as UTF-8.
     *
     * ⚠️ A `.txt` FROM A WINDOWS MACHINE IS OFTEN NOT UTF-8, and an invalid
     * byte in a note's body is a note the database refuses (`22021`) or a page
     * that renders a replacement character mid-word. The BOM goes too: it is
     * invisible, it is not part of anybody's first word, and it makes a
     * leading `# ` fail to match.
     *
     * @param string $contents
     * @return string
     */
    private function utf8(string $contents): string
    {
        $text = preg_replace('/^\xEF\xBB\xBF/', '', $contents) ?? $contents;

        if (mb_check_encoding($text, 'UTF-8')) {
            return $text;
        }

        return (string) mb_convert_encoding($text, 'UTF-8', 'Windows-1252');
    }
}
