<?php

namespace App\Services\Markdown;

use League\CommonMark\Environment\Environment;
use League\CommonMark\Extension\CommonMark\CommonMarkCoreExtension;
use League\CommonMark\Extension\CommonMark\Node\Block\BlockQuote;
use League\CommonMark\Extension\CommonMark\Node\Block\FencedCode;
use League\CommonMark\Extension\CommonMark\Node\Block\Heading;
use League\CommonMark\Extension\CommonMark\Node\Block\IndentedCode;
use League\CommonMark\Extension\CommonMark\Node\Block\ListBlock;
use League\CommonMark\Extension\CommonMark\Node\Block\ListItem;
use League\CommonMark\Extension\CommonMark\Node\Block\ThematicBreak;
use League\CommonMark\Extension\CommonMark\Node\Inline\Code;
use League\CommonMark\Extension\CommonMark\Node\Inline\Emphasis;
use League\CommonMark\Extension\CommonMark\Node\Inline\Image;
use League\CommonMark\Extension\CommonMark\Node\Inline\Link;
use League\CommonMark\Extension\CommonMark\Node\Inline\Strong;
use League\CommonMark\Extension\GithubFlavoredMarkdownExtension;
use League\CommonMark\Extension\Strikethrough\Strikethrough;
use League\CommonMark\Extension\Table\Table;
use League\CommonMark\Extension\Table\TableCell;
use League\CommonMark\Extension\Table\TableRow;
use League\CommonMark\Extension\TaskList\TaskListItemMarker;
use League\CommonMark\Node\Block\Paragraph;
use League\CommonMark\Node\Inline\Newline;
use League\CommonMark\Node\Inline\Text;
use League\CommonMark\Node\Node;
use League\CommonMark\Parser\MarkdownParser;
use League\CommonMark\Util\RegexHelper;
use RuntimeException;
use ZipArchive;

/**
 * A note's Markdown as Word (.docx, WordprocessingML) — the {@see RtfWriter}
 * walk, same marks, same caps, written as the OOXML parts a zip carries:
 * real numbering (`numbering.xml`, one `w:num` per list so each restarts),
 * external hyperlink relationships, pictures under `word/media/`.
 *
 * Paragraph indents are written on the paragraph, as RtfWriter writes them,
 * so a list inside a quote lines up whatever the numbering level says.
 * Element order inside `w:pPr`/`w:rPr` follows the schema: Word refuses a
 * file that breaks it.
 */
final class DocxWriter
{
    private const WIDTH = 9000; // twips a table or a picture may span

    private const BULLETS = ["\u{2022}", "\u{25E6}", "\u{25AA}"];

    private const GREY = '6E6E6E';

    private const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';

    private const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';

    /** Twips the paragraph being written may span — a picture is scaled into it. */
    private int $room = self::WIDTH;

    private PictureBudget $pictures;

    private ZipArchive $zip;

    /** @var list<string> `word/document.xml.rels` entries past styles (rId1) and numbering (rId2). */
    private array $rels = [];

    /** @var array<int, array{0: int, 1: string, 2: int, 3: int}> Attachment id => relationship number, media name, pixel size: a repeat points at the same part. */
    private array $media = [];

    private int $drawings = 0;

    /** @var list<string> One `w:num` per list, numbered from 1. */
    private array $nums = [];

    /**
     * @param string $origin The app host, no trailing slash: a rooted link becomes absolute on it.
     * @param callable(int): ?string $picture An attachment id the reader may see, as the file to embed; null keeps a link.
     */
    public function __construct(private string $origin, callable $picture)
    {
        $this->pictures = new PictureBudget($picture);
    }

    /** The document, written to `$path` (replaced). */
    public function write(string $path, string $title, string $markdown): void
    {
        $environment = new Environment(['html_input' => 'strip', 'allow_unsafe_links' => false]);
        $environment->addExtension(new CommonMarkCoreExtension());
        $environment->addExtension(new GithubFlavoredMarkdownExtension());
        $environment->addExtension(new InlineWrapExtension());
        $doc = (new MarkdownParser($environment))->parse($markdown);

        $this->rels = [];
        $this->media = [];
        $this->drawings = 0;
        $this->nums = [];
        $this->zip = new ZipArchive();
        if ($this->zip->open($path, ZipArchive::CREATE | ZipArchive::OVERWRITE) !== true) {
            throw new RuntimeException('Cannot open ' . basename($path));
        }

        $body = $this->para('Title', $this->run($title, []), 0, false) . $this->blocks($doc, 0, false);
        if (str_ends_with($body, '</w:tbl>')) {
            $body .= '<w:p/>'; // Word wants a paragraph between a table and the section's end
        }

        $xml = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' . "\n";
        $rel = static fn (string $id, string $type, string $target): string => '<Relationship Id="' . $id . '" Type="' . $type . '" Target="' . $target . '"/>';
        $this->zip->addFromString('[Content_Types].xml', $xml . '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
            . '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
            . '<Default Extension="xml" ContentType="application/xml"/>'
            . '<Default Extension="png" ContentType="image/png"/><Default Extension="jpeg" ContentType="image/jpeg"/>'
            . '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>'
            . '<Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>'
            . '<Override PartName="/word/numbering.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.numbering+xml"/>'
            . '<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>'
            . '</Types>');
        $this->zip->addFromString('_rels/.rels', $xml . '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
            . $rel('rId1', self::REL . '/officeDocument', 'word/document.xml')
            . $rel('rId2', 'http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties', 'docProps/core.xml')
            . '</Relationships>');
        $this->zip->addFromString('docProps/core.xml', $xml . '<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/">'
            . '<dc:title>' . self::xml($title) . '</dc:title></cp:coreProperties>');
        $this->zip->addFromString('word/_rels/document.xml.rels', $xml . '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
            . $rel('rId1', self::REL . '/styles', 'styles.xml')
            . $rel('rId2', self::REL . '/numbering', 'numbering.xml')
            . implode('', $this->rels) . '</Relationships>');
        $this->zip->addFromString('word/styles.xml', $xml . self::styles());
        $this->zip->addFromString('word/numbering.xml', $xml . '<w:numbering ' . self::W . '>'
            . self::abstractNum(0, static fn (int $l): array => ['bullet', self::BULLETS[$l % 3]])
            . self::abstractNum(1, static fn (int $l): array => ['decimal', '%' . ($l + 1) . '.'])
            . implode('', $this->nums) . '</w:numbering>');
        $this->zip->addFromString('word/document.xml', $xml . '<w:document ' . self::W
            . ' xmlns:r="' . self::REL . '"'
            . ' xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing"'
            . ' xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"'
            . ' xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture">'
            . '<w:body>' . $body
            . '<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="708" w:footer="708" w:gutter="0"/></w:sectPr>'
            . '</w:body></w:document>');
        if (! $this->zip->close()) { // reads the picture files only now
            throw new RuntimeException('Cannot write ' . basename($path));
        }
    }

    private function blocks(Node $parent, int $indent, bool $quote): string
    {
        $out = '';
        foreach ($parent->children() as $child) {
            $out .= $this->block($child, $indent, $quote);
        }

        return $out;
    }

    private function block(Node $node, int $indent, bool $quote): string
    {
        $this->room = max(720, self::WIDTH - $indent);
        $fmt = $quote ? ['quote' => true] : [];

        return match (true) {
            $node instanceof Heading => $this->para('Heading' . min(6, $node->getLevel()), $this->inlines($node, $fmt), $indent, $quote),
            $node instanceof Paragraph => $this->para('', $this->inlines($node, $fmt), $indent, $quote),
            $node instanceof FencedCode, $node instanceof IndentedCode => $this->para('SourceCode', $this->run(rtrim($node->getLiteral(), "\n"), $fmt), $indent, $quote),
            $node instanceof BlockQuote => $this->blocks($node, $indent + 720, true),
            $node instanceof ListBlock => $this->listing($node, $indent, $quote, 0),
            $node instanceof ThematicBreak => $this->para('Rule', '', $indent, $quote),
            $node instanceof Table => $this->table($node, $indent),
            default => '', // raw HTML, stripped as the HTML render strips it
        };
    }

    /**
     * A paragraph; `$num` is a `w:numPr`, and `$hanging` pulls the first line
     * (its number or box) back out of the indent.
     */
    private function para(string $style, string $runs, int $indent, bool $quote, string $num = '', int $hanging = 0, string $jc = ''): string
    {
        $pPr = ($style === '' ? '' : '<w:pStyle w:val="' . $style . '"/>') . $num
            . ($quote ? '<w:pBdr><w:left w:val="single" w:sz="12" w:space="8" w:color="' . self::GREY . '"/></w:pBdr>' : '')
            . ($hanging > 0 ? '<w:tabs><w:tab w:val="left" w:pos="' . $indent . '"/></w:tabs>' : '')
            . ($indent > 0 ? '<w:ind w:left="' . $indent . '"' . ($hanging > 0 ? ' w:hanging="' . $hanging . '"' : '') . '/>' : '')
            . ($jc === '' ? '' : '<w:jc w:val="' . $jc . '"/>');

        return '<w:p>' . ($pPr === '' ? '' : '<w:pPr>' . $pPr . '</w:pPr>') . $runs . '</w:p>';
    }

    private function listing(ListBlock $list, int $indent, bool $quote, int $depth): string
    {
        $data = $list->getListData();
        $ordered = $data->type === ListBlock::TYPE_ORDERED;
        $level = min(8, $depth);
        $this->nums[] = '<w:num w:numId="' . (count($this->nums) + 1) . '"><w:abstractNumId w:val="' . ($ordered ? 1 : 0) . '"/>'
            . '<w:lvlOverride w:ilvl="' . $level . '"><w:startOverride w:val="' . ($data->start ?? 1) . '"/></w:lvlOverride></w:num>';
        $num = '<w:numPr><w:ilvl w:val="' . $level . '"/><w:numId w:val="' . count($this->nums) . '"/></w:numPr>';
        $li = $indent + 360;
        $fmt = $quote ? ['quote' => true] : [];
        $out = '';

        foreach ($list->children() as $item) {
            if (! $item instanceof ListItem) {
                continue;
            }
            $first = true;
            foreach ($item->children() as $child) {
                if ($child instanceof ListBlock) {
                    $out .= $this->listing($child, $li, $quote, $depth + 1);
                } elseif ($child instanceof Paragraph) {
                    $box = $child->firstChild();
                    $mark = $first ? $num : '';
                    $lead = '';
                    if ($first && $box instanceof TaskListItemMarker) {
                        // A task's box stands where its bullet would: typed, not numbered.
                        $mark = '';
                        $lead = $this->run(($box->isChecked() ? "\u{2611}" : "\u{2610}") . "\t", $fmt);
                        $text = $box->next();
                        if ($text instanceof Text) {
                            $text->setLiteral(ltrim($text->getLiteral()));
                        }
                    }
                    $this->room = max(720, self::WIDTH - $li);
                    $out .= $this->para('ListParagraph', $lead . $this->inlines($child, $fmt), $li, $quote, $mark, $first ? 360 : 0);
                } else {
                    $out .= $this->block($child, $li, $quote);
                }
                $first = false;
            }
            if ($first) {
                $out .= $this->para('ListParagraph', '', $li, $quote, $num, 360);
            }
        }

        return $out;
    }

    private function table(Table $table, int $indent): string
    {
        $rows = [];
        foreach ($table->children() as $section) {
            foreach ($section->children() as $row) {
                if ($row instanceof TableRow) {
                    $rows[] = $row;
                }
            }
        }
        $cols = max(1, ...array_map(static fn (TableRow $r): int => count([...$r->children()]), $rows));
        $width = intdiv(max(720, self::WIDTH - $indent), $cols);
        $line = static fn (string $side): string => '<w:' . $side . ' w:val="single" w:sz="4" w:space="0" w:color="000000"/>';

        $out = '<w:tbl><w:tblPr><w:tblW w:w="' . $width * $cols . '" w:type="dxa"/><w:tblInd w:w="' . $indent . '" w:type="dxa"/>'
            . '<w:tblBorders>' . implode('', array_map($line, ['top', 'left', 'bottom', 'right', 'insideH', 'insideV'])) . '</w:tblBorders>'
            . '<w:tblLayout w:type="fixed"/><w:tblLook w:val="0020" w:firstRow="1" w:lastRow="0" w:firstColumn="0" w:lastColumn="0" w:noHBand="1" w:noVBand="1"/></w:tblPr>'
            . '<w:tblGrid>' . str_repeat('<w:gridCol w:w="' . $width . '"/>', $cols) . '</w:tblGrid>';
        foreach ($rows as $row) {
            $cells = [...$row->children()];
            $head = ($cells[0] ?? null) instanceof TableCell && $cells[0]->getType() === TableCell::TYPE_HEADER;
            $out .= '<w:tr>' . ($head ? '<w:trPr><w:tblHeader/></w:trPr>' : '');
            for ($i = 0; $i < $cols; $i++) {
                $cell = $cells[$i] ?? null;
                $out .= '<w:tc><w:tcPr><w:tcW w:w="' . $width . '" w:type="dxa"/></w:tcPr>';
                if (! $cell instanceof TableCell) {
                    $out .= '<w:p/></w:tc>';
                    continue;
                }
                $this->room = $width;
                $jc = ['center' => 'center', 'right' => 'right'][$cell->getAlign() ?? ''] ?? 'left';
                $out .= $this->para('', $this->inlines($cell, $cell->getType() === TableCell::TYPE_HEADER ? ['b' => true] : []), 0, false, '', 0, $jc) . '</w:tc>';
            }
            $out .= '</w:tr>';
        }

        return $out . '</w:tbl>';
    }

    /** @param array<string, true> $fmt The marks around these inlines: b, i, strike, mark, u, code, link, quote. */
    private function inlines(Node $parent, array $fmt): string
    {
        $out = '';
        foreach ($parent->children() as $node) {
            $out .= match (true) {
                $node instanceof Text => $this->run($node->getLiteral(), $fmt),
                $node instanceof Code => $this->run($node->getLiteral(), $fmt + ['code' => true]),
                $node instanceof Strong => $this->inlines($node, $fmt + ['b' => true]),
                $node instanceof Emphasis => $this->inlines($node, $fmt + ['i' => true]),
                $node instanceof Strikethrough => $this->inlines($node, $fmt + ['strike' => true]),
                $node instanceof InlineWrap => $this->inlines($node, $fmt + [$node->tag() === 'mark' ? 'mark' : 'u' => true]),
                $node instanceof Newline => $node->getType() === Newline::HARDBREAK ? '<w:r><w:br/></w:r>' : $this->run(' ', $fmt),
                $node instanceof Image => $this->image($node, $fmt),
                $node instanceof Link => $this->link($node->getUrl(), $node, $fmt),
                $node instanceof TaskListItemMarker => '', // only ever a list item's first inline: listing() drew it as the box
                default => $this->inlines($node, $fmt), // HtmlInline has no children: dropped
            };
        }

        return $out;
    }

    /**
     * Text as runs: tab and newline as `w:tab`/`w:br`, the marks as `w:rPr`
     * in the schema's order (rStyle, b, i, strike, color, highlight, u).
     *
     * @param array<string, true> $fmt
     */
    private function run(string $text, array $fmt): string
    {
        $style = isset($fmt['link']) ? 'Hyperlink' : (isset($fmt['code']) ? 'VerbatimChar' : '');
        $rPr = ($style === '' ? '' : '<w:rStyle w:val="' . $style . '"/>')
            . (isset($fmt['b']) ? '<w:b/>' : '')
            . (isset($fmt['i']) ? '<w:i/>' : '')
            . (isset($fmt['strike']) ? '<w:strike/>' : '')
            . (isset($fmt['quote']) && ! isset($fmt['link']) ? '<w:color w:val="' . self::GREY . '"/>' : '')
            . (isset($fmt['mark']) ? '<w:highlight w:val="yellow"/>' : '')
            . (isset($fmt['u']) ? '<w:u w:val="single"/>' : '');
        $body = str_replace(["\t", "\n"], ['</w:t><w:tab/><w:t xml:space="preserve">', '</w:t><w:br/><w:t xml:space="preserve">'], self::xml($text));

        return '<w:r>' . ($rPr === '' ? '' : '<w:rPr>' . $rPr . '</w:rPr>') . '<w:t xml:space="preserve">' . $body . '</w:t></w:r>';
    }

    /** @param array<string, true> $fmt */
    private function image(Image $image, array $fmt): string
    {
        if (preg_match('~^/attachments/(\d+)/preview$~', $image->getUrl(), $m) === 1 && ($drawing = $this->drawing((int) $m[1])) !== null) {
            return $drawing;
        }

        return $this->link($image->getUrl(), $image, $fmt);
    }

    /**
     * An attachment {@see PictureBudget} lets in, as an inline drawing scaled
     * to the room left (EMU: 635 a twip, a pixel drawn as 15 twips, as
     * RtfWriter draws it); null — a link — for anything it refuses.
     */
    private function drawing(int $id): ?string
    {
        if (! isset($this->media[$id])) {
            $taken = $this->pictures->take($id);
            if ($taken === null) {
                return null;
            }
            [$file, $w, $h, $type] = $taken;
            $n = count($this->rels) + 3;
            $name = 'image' . $n . ($type === IMAGETYPE_PNG ? '.png' : '.jpeg');
            $this->zip->addFile($file, 'word/media/' . $name);
            $this->rels[] = '<Relationship Id="rId' . $n . '" Type="' . self::REL . '/image" Target="media/' . $name . '"/>';
            $this->media[$id] = [$n, $name, $w, $h];
        }
        [$rid, $name, $w, $h] = $this->media[$id];
        $n = ++$this->drawings; // a drawing's own id: unique per drawing, not per part
        [$goalW, $goalH] = PictureBudget::fit($w, $h, $this->room);
        $cx = $goalW * 635;
        $cy = $goalH * 635;

        return '<w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="' . $cx . '" cy="' . $cy . '"/>'
            . '<wp:docPr id="' . $n . '" name="' . $name . '"/>'
            . '<a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic>'
            . '<pic:nvPicPr><pic:cNvPr id="' . $n . '" name="' . $name . '"/><pic:cNvPicPr/></pic:nvPicPr>'
            . '<pic:blipFill><a:blip r:embed="rId' . $rid . '"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill>'
            . '<pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="' . $cx . '" cy="' . $cy . '"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr>'
            . '</pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>';
    }

    /**
     * `$label`'s inlines as an external hyperlink; its text alone for an
     * unsafe target, or inside another link (Word cannot nest them).
     *
     * @param array<string, true> $fmt
     */
    private function link(string $url, Node $label, array $fmt): string
    {
        if (str_starts_with($url, '/') && ! str_starts_with($url, '//')) {
            $url = $this->origin . $url;
        }
        if ($url === '' || RegexHelper::isLinkPotentiallyUnsafe($url) || isset($fmt['link'])) {
            return $this->inlines($label, $fmt);
        }
        $text = $this->inlines($label, $fmt + ['link' => true]);
        $n = count($this->rels) + 3;
        $this->rels[] = '<Relationship Id="rId' . $n . '" Type="' . self::REL . '/hyperlink" Target="' . self::xml($url) . '" TargetMode="External"/>';

        return '<w:hyperlink r:id="rId' . $n . '" w:history="1">' . ($text === '' ? $this->run($url, $fmt + ['link' => true]) : $text) . '</w:hyperlink>';
    }

    /**
     * Nine levels of one list kind, each indented a step; the paragraph's own
     * `w:ind` wins, so these only matter to a reader that re-indents.
     *
     * @param callable(int): array{0: string, 1: string} $kind A level as its numFmt and lvlText.
     */
    private static function abstractNum(int $id, callable $kind): string
    {
        $out = '<w:abstractNum w:abstractNumId="' . $id . '"><w:multiLevelType w:val="hybridMultilevel"/>';
        for ($l = 0; $l < 9; $l++) {
            [$format, $text] = $kind($l);
            $out .= '<w:lvl w:ilvl="' . $l . '"><w:start w:val="1"/><w:numFmt w:val="' . $format . '"/><w:lvlText w:val="' . self::xml($text) . '"/>'
                . '<w:lvlJc w:val="left"/><w:pPr><w:ind w:left="' . 360 * ($l + 1) . '" w:hanging="360"/></w:pPr></w:lvl>';
        }

        return $out . '</w:abstractNum>';
    }

    /** The named styles, sized as RtfWriter sizes them (half-points). Pandoc and Word both read the names. */
    private static function styles(): string
    {
        $para = static fn (string $id, string $name, string $pPr, string $rPr): string => '<w:style w:type="paragraph" w:styleId="' . $id . '"><w:name w:val="' . $name . '"/>'
            . '<w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/>' . ($pPr === '' ? '' : '<w:pPr>' . $pPr . '</w:pPr>') . ($rPr === '' ? '' : '<w:rPr>' . $rPr . '</w:rPr>') . '</w:style>';
        $headings = '';
        foreach ([1 => 36, 2 => 30, 3 => 26, 4 => 24, 5 => 24, 6 => 24] as $level => $size) {
            $headings .= $para('Heading' . $level, 'heading ' . $level, '<w:keepNext/><w:spacing w:before="240" w:after="120"/><w:outlineLvl w:val="' . ($level - 1) . '"/>', '<w:b/><w:sz w:val="' . $size . '"/>');
        }
        $mono = '<w:rFonts w:ascii="Courier New" w:hAnsi="Courier New" w:cs="Courier New"/>';

        return '<w:styles ' . self::W . '>'
            . '<w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Helvetica" w:hAnsi="Helvetica" w:cs="Helvetica"/><w:sz w:val="24"/></w:rPr></w:rPrDefault>'
            . '<w:pPrDefault><w:pPr><w:spacing w:after="160"/></w:pPr></w:pPrDefault></w:docDefaults>'
            . '<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style>'
            . $para('Title', 'Title', '<w:spacing w:after="240"/>', '<w:b/><w:sz w:val="44"/>')
            . $headings
            . $para('SourceCode', 'Source Code', '', $mono . '<w:sz w:val="20"/>')
            . $para('ListParagraph', 'List Paragraph', '<w:spacing w:after="60"/>', '')
            . $para('Rule', 'Horizontal Line', '<w:pBdr><w:bottom w:val="single" w:sz="6" w:space="1" w:color="auto"/></w:pBdr>', '')
            . '<w:style w:type="character" w:styleId="VerbatimChar"><w:name w:val="Verbatim Char"/><w:rPr>' . $mono . '</w:rPr></w:style>'
            . '<w:style w:type="character" w:styleId="Hyperlink"><w:name w:val="Hyperlink"/><w:rPr><w:color w:val="1155CC"/><w:u w:val="single"/></w:rPr></w:style>'
            . '</w:styles>';
    }

    /**
     * Text as XML character data: invalid UTF-8 scrubbed, the characters XML
     * 1.0 cannot hold dropped (tab and newline kept), `& < > " '` escaped.
     * {@see OdtWriter} writes with it too.
     */
    public static function xml(string $text): string
    {
        $text = (string) preg_replace('/[^\x{9}\x{A}\x{D}\x{20}-\x{D7FF}\x{E000}-\x{FFFD}\x{10000}-\x{10FFFF}]/u', '', mb_scrub($text, 'UTF-8'));

        return htmlspecialchars($text, ENT_XML1 | ENT_QUOTES, 'UTF-8');
    }
}
