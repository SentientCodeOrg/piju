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
 * A note's Markdown as OpenDocument text (.odt) — the {@see RtfWriter} walk,
 * same marks, same caps: `text:list` with a list style per kind and starting
 * indent, `text:a` links, pictures under `Pictures/` in `draw:frame`s.
 *
 * ⚠️ `mimetype` IS THE ZIP'S FIRST ENTRY, STORED: a reader sniffs the type
 * from fixed bytes at the start of the file.
 *
 * Indents, quotes and alignment are automatic paragraph styles made on
 * demand ({@see style()}); the marks are fixed spans (`T*`), nested.
 */
final class OdtWriter
{
    private const WIDTH = 9000; // twips a table or a picture may span

    private const BULLETS = ["\u{2022}", "\u{25E6}", "\u{25AA}"];

    private const NS = 'xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0"'
        . ' xmlns:style="urn:oasis:names:tc:opendocument:xmlns:style:1.0"'
        . ' xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0"'
        . ' xmlns:table="urn:oasis:names:tc:opendocument:xmlns:table:1.0"'
        . ' xmlns:draw="urn:oasis:names:tc:opendocument:xmlns:drawing:1.0"'
        . ' xmlns:fo="urn:oasis:names:tc:opendocument:xmlns:xsl-fo-compatible:1.0"'
        . ' xmlns:xlink="http://www.w3.org/1999/xlink"'
        . ' xmlns:dc="http://purl.org/dc/elements/1.1/"'
        . ' xmlns:svg="urn:oasis:names:tc:opendocument:xmlns:svg-compatible:1.0"'
        . ' office:version="1.3"';

    /** Declared in each part that names them by `style:font-name`. */
    private const FONTS = '<office:font-face-decls>'
        . '<style:font-face style:name="Helvetica" svg:font-family="Helvetica" style:font-family-generic="swiss"/>'
        . '<style:font-face style:name="Courier New" svg:font-family="\'Courier New\'" style:font-family-generic="modern" style:font-pitch="fixed"/>'
        . '</office:font-face-decls>';

    /** The marks' spans, one style each; nested spans combine them. */
    private const SPANS = [
        'Tb' => 'fo:font-weight="bold"',
        'Ti' => 'fo:font-style="italic"',
        'Ts' => 'style:text-line-through-style="solid" style:text-line-through-type="single"',
        'Tu' => 'style:text-underline-style="solid" style:text-underline-width="auto" style:text-underline-color="font-color"',
        'Tm' => 'fo:background-color="#ffeb3b"',
        'Tc' => 'style:font-name="Courier New"',
        'Tl' => 'fo:color="#1155cc" style:text-underline-style="solid" style:text-underline-width="auto" style:text-underline-color="font-color"',
    ];

    /** Twips the paragraph being written may span — a picture is scaled into it. */
    private int $room = self::WIDTH;

    private PictureBudget $pictures;

    private ZipArchive $zip;

    /** @var array<string, string> Automatic styles made so far, as their XML, by name. */
    private array $styles = [];

    /** @var array<string, string> The paragraph styles {@see style()} made, by what they hold. */
    private array $paragraphs = [];

    /** @var array<int, array{0: string, 1: int, 2: int}> Attachment id => Pictures/ name, pixel size: a repeat points at the same part. */
    private array $media = [];

    /** @var list<string> Manifest entries for the pictures. */
    private array $manifest = [];

    private int $tables = 0;

    private int $frames = 0;

    /** Inside a `text:a`: ODF cannot nest one in another. */
    private bool $linking = false;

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

        $this->styles = [];
        $this->paragraphs = [];
        $this->manifest = [];
        $this->media = [];
        $this->tables = 0;
        $this->frames = 0;
        $this->zip = new ZipArchive();
        if ($this->zip->open($path, ZipArchive::CREATE | ZipArchive::OVERWRITE) !== true) {
            throw new RuntimeException('Cannot open ' . basename($path));
        }
        $this->zip->addFromString('mimetype', 'application/vnd.oasis.opendocument.text');
        $this->zip->setCompressionName('mimetype', ZipArchive::CM_STORE);

        $body = '<text:p text:style-name="Title">' . self::text($title) . '</text:p>' . $this->blocks($doc, 0, false, 0);

        $xml = '<?xml version="1.0" encoding="UTF-8"?>' . "\n";
        $spans = '';
        foreach (self::SPANS as $name => $props) {
            $spans .= '<style:style style:name="' . $name . '" style:family="text"><style:text-properties ' . $props . '/></style:style>';
        }
        $this->zip->addFromString('content.xml', $xml . '<office:document-content ' . self::NS . '>' . self::FONTS
            . '<office:automatic-styles>' . $spans . implode('', $this->styles)
            . '<style:style style:name="Cell" style:family="table-cell"><style:table-cell-properties fo:padding="0.0417in" fo:border="0.5pt solid #000000"/></style:style>'
            . '</office:automatic-styles><office:body><office:text>' . $body . '</office:text></office:body></office:document-content>');
        $this->zip->addFromString('styles.xml', $xml . self::named());
        $this->zip->addFromString('meta.xml', $xml . '<office:document-meta ' . self::NS . '><office:meta><dc:title>' . DocxWriter::xml($title) . '</dc:title></office:meta></office:document-meta>');
        $entry = static fn (string $path, string $type): string => '<manifest:file-entry manifest:full-path="' . $path . '" manifest:media-type="' . $type . '"/>';
        $this->zip->addFromString('META-INF/manifest.xml', $xml . '<manifest:manifest xmlns:manifest="urn:oasis:names:tc:opendocument:xmlns:manifest:1.0" manifest:version="1.3">'
            . '<manifest:file-entry manifest:full-path="/" manifest:version="1.3" manifest:media-type="application/vnd.oasis.opendocument.text"/>'
            . $entry('content.xml', 'text/xml') . $entry('styles.xml', 'text/xml') . $entry('meta.xml', 'text/xml')
            . implode('', $this->manifest) . '</manifest:manifest>');
        if (! $this->zip->close()) { // reads the picture files only now
            throw new RuntimeException('Cannot write ' . basename($path));
        }
    }

    /** `$depth` counts the `text:list`s around: a list inside one is the next level of its own style. */
    private function blocks(Node $parent, int $indent, bool $quote, int $depth): string
    {
        $out = '';
        foreach ($parent->children() as $child) {
            $out .= $this->block($child, $indent, $quote, $depth);
        }

        return $out;
    }

    private function block(Node $node, int $indent, bool $quote, int $depth): string
    {
        $this->room = max(720, self::WIDTH - $indent);

        return match (true) {
            $node instanceof Heading => '<text:h text:style-name="' . $this->style('Heading_20_' . min(6, $node->getLevel()), $indent, $quote) . '" text:outline-level="' . min(6, $node->getLevel()) . '">' . $this->inlines($node) . '</text:h>',
            $node instanceof Paragraph => '<text:p text:style-name="' . $this->style('Standard', $indent, $quote) . '">' . $this->inlines($node) . '</text:p>',
            $node instanceof FencedCode, $node instanceof IndentedCode => $this->code(rtrim($node->getLiteral(), "\n"), $this->style('Preformatted_20_Text', $indent, $quote)),
            $node instanceof BlockQuote => $this->blocks($node, $indent + 720, true, $depth),
            $node instanceof ListBlock => $this->listing($node, $indent, $quote, $depth),
            $node instanceof ThematicBreak => '<text:p text:style-name="' . $this->style('Rule', $indent, $quote) . '"/>',
            $node instanceof Table => $this->table($node, $indent, $depth),
            default => '', // raw HTML, stripped as the HTML render strips it
        };
    }

    /** A code block, a paragraph a line as LibreOffice writes one: a reader drops a `text:line-break` in it. */
    private function code(string $literal, string $style): string
    {
        $out = '';
        foreach (explode("\n", $literal) as $line) {
            // A paragraph drops its leading spaces: the indent is spelled out.
            $lead = strlen($line) - strlen(ltrim($line, ' '));
            $out .= '<text:p text:style-name="' . $style . '">' . ($lead > 0 ? '<text:s text:c="' . $lead . '"/>' : '') . self::text(substr($line, $lead)) . '</text:p>';
        }

        return $out;
    }

    /**
     * `$parent` as written, or an automatic style on it carrying the indent,
     * a quote's rule and grey, and the alignment.
     */
    private function style(string $parent, int $indent, bool $quote, string $align = ''): string
    {
        if ($indent === 0 && ! $quote && $align === '') {
            return $parent;
        }
        $key = $parent . '|' . $indent . '|' . (int) $quote . '|' . $align;
        if (! isset($this->paragraphs[$key])) {
            $name = $this->paragraphs[$key] = 'P' . (count($this->paragraphs) + 1);
            $this->styles[$name] = '<style:style style:name="' . $name . '" style:family="paragraph" style:parent-style-name="' . $parent . '">'
                . '<style:paragraph-properties' . ($indent > 0 ? ' fo:margin-left="' . self::inches($indent) . '"' : '')
                . ($quote ? ' fo:border-left="1.5pt solid #6e6e6e" fo:padding-left="0.1111in" fo:border-right="none" fo:border-top="none" fo:border-bottom="none"' : '')
                . ($align === '' ? '' : ' fo:text-align="' . $align . '"') . '/>'
                . ($quote ? '<style:text-properties fo:color="#6e6e6e"/>' : '') . '</style:style>';
        }

        return $this->paragraphs[$key];
    }

    /**
     * A list style whose level 1 starts a step past `$base`, each level a step
     * further (RtfWriter's 360 twips). `$kind`: N numbers, B bullets, an open
     * (C0) or ticked (C1) box for one task item's override. A list starting
     * past 1 has a style of its own: the style carries the start.
     */
    private function listStyle(string $kind, int $base, int $start = 1): string
    {
        $name = 'L' . $kind . $base . ($start === 1 ? '' : 'S' . $start);
        if (! isset($this->styles[$name])) {
            $ordered = $kind === 'N';
            $levels = '';
            for ($l = 1; $l <= 10; $l++) {
                $at = self::inches($base + 360 * $l);
                $char = ['C0' => "\u{2610}", 'C1' => "\u{2611}"][$kind] ?? self::BULLETS[($l - 1) % 3];
                $levels .= ($ordered
                        ? '<text:list-level-style-number text:level="' . $l . '" style:num-suffix="." style:num-format="1" text:start-value="' . $start . '">'
                        : '<text:list-level-style-bullet text:level="' . $l . '" text:bullet-char="' . $char . '">')
                    . '<style:list-level-properties text:list-level-position-and-space-mode="label-alignment">'
                    . '<style:list-level-label-alignment text:label-followed-by="listtab" text:list-tab-stop-position="' . $at . '" fo:text-indent="-0.25in" fo:margin-left="' . $at . '"/>'
                    . '</style:list-level-properties>'
                    . ($ordered ? '</text:list-level-style-number>' : '</text:list-level-style-bullet>');
            }
            $this->styles[$name] = '<text:list-style style:name="' . $name . '">' . $levels . '</text:list-style>';
        }

        return $name;
    }

    private function listing(ListBlock $list, int $indent, bool $quote, int $depth): string
    {
        $data = $list->getListData();
        $ordered = $data->type === ListBlock::TYPE_ORDERED;
        $li = $indent + 360;
        $para = $this->style('List_20_Paragraph', 0, $quote);
        $base = $indent - 360 * $depth;
        $out = '<text:list text:style-name="' . $this->listStyle($ordered ? 'N' : 'B', $base, $ordered ? max(0, $data->start ?? 1) : 1) . '">';

        foreach ($list->children() as $item) {
            if (! $item instanceof ListItem) {
                continue;
            }
            $override = '';
            $inner = '';
            $first = true;
            foreach ($item->children() as $child) {
                if ($child instanceof ListBlock) {
                    $inner .= $this->listing($child, $li, $quote, $depth + 1);
                } elseif ($child instanceof Paragraph) {
                    $box = $child->firstChild();
                    if ($first && $box instanceof TaskListItemMarker) {
                        // A task's box is its bullet: this one item takes a box list style.
                        $override = ' text:style-override="' . $this->listStyle($box->isChecked() ? 'C1' : 'C0', $base) . '"';
                        $text = $box->next();
                        if ($text instanceof Text) {
                            $text->setLiteral(ltrim($text->getLiteral()));
                        }
                    }
                    $this->room = max(720, self::WIDTH - $li);
                    $inner .= '<text:p text:style-name="' . $para . '">' . $this->inlines($child) . '</text:p>';
                } else {
                    $inner .= $this->block($child, $li, $quote, $depth + 1);
                }
                $first = false;
            }
            $out .= '<text:list-item' . $override . '>' . ($inner === '' ? '<text:p text:style-name="' . $para . '"/>' : $inner) . '</text:list-item>';
        }

        return $out . '</text:list>';
    }

    private function table(Table $table, int $indent, int $depth): string
    {
        $rows = [];
        foreach ($table->children() as $section) {
            foreach ($section->children() as $row) {
                if ($row instanceof TableRow) {
                    $rows[] = $row;
                }
            }
        }
        if ($depth > 0) {
            // ponytail: a list item cannot hold a table in ODF; its rows become tab-separated lines. Close and reopen the list if one ever matters.
            $out = '';
            foreach ($rows as $row) {
                $out .= '<text:p text:style-name="' . $this->style('List_20_Paragraph', 0, false) . '">'
                    . implode('<text:tab/>', array_map(fn (Node $cell): string => $this->inlines($cell), [...$row->children()])) . '</text:p>';
            }

            return $out;
        }
        $cols = max(1, ...array_map(static fn (TableRow $r): int => count([...$r->children()]), $rows));
        $width = intdiv(max(720, self::WIDTH - $indent), $cols);
        $n = ++$this->tables;
        $this->styles['Tbl' . $n] = '<style:style style:name="Tbl' . $n . '" style:family="table"><style:table-properties style:width="' . self::inches($width * $cols) . '" fo:margin-left="' . self::inches($indent) . '" table:align="left"/></style:style>'
            . '<style:style style:name="Col' . $n . '" style:family="table-column"><style:table-column-properties style:column-width="' . self::inches($width) . '"/></style:style>';

        $out = '<table:table table:name="Table' . $n . '" table:style-name="Tbl' . $n . '"><table:table-column table:style-name="Col' . $n . '" table:number-columns-repeated="' . $cols . '"/>';
        $headed = false;
        foreach ($rows as $row) {
            $cells = [...$row->children()];
            $head = ($cells[0] ?? null) instanceof TableCell && $cells[0]->getType() === TableCell::TYPE_HEADER;
            $line = '<table:table-row>';
            for ($i = 0; $i < $cols; $i++) {
                $cell = $cells[$i] ?? null;
                $line .= '<table:table-cell table:style-name="Cell" office:value-type="string">';
                if (! $cell instanceof TableCell) {
                    $line .= '<text:p/></table:table-cell>';
                    continue;
                }
                $this->room = $width;
                $inner = $this->inlines($cell);
                $line .= '<text:p text:style-name="' . $this->style('Standard', 0, false, ['center' => 'center', 'right' => 'end'][$cell->getAlign() ?? ''] ?? 'start') . '">'
                    . ($cell->getType() === TableCell::TYPE_HEADER ? '<text:span text:style-name="Tb">' . $inner . '</text:span>' : $inner) . '</text:p></table:table-cell>';
            }
            $line .= '</table:table-row>';
            if ($head && ! $headed) {
                $line = '<table:table-header-rows>' . $line . '</table:table-header-rows>';
                $headed = true;
            }
            $out .= $line;
        }

        return $out . '</table:table>';
    }

    private function inlines(Node $parent): string
    {
        $out = '';
        foreach ($parent->children() as $node) {
            $out .= match (true) {
                $node instanceof Text => self::text($node->getLiteral()),
                $node instanceof Code => self::span('Tc', self::text($node->getLiteral())),
                $node instanceof Strong => self::span('Tb', $this->inlines($node)),
                $node instanceof Emphasis => self::span('Ti', $this->inlines($node)),
                $node instanceof Strikethrough => self::span('Ts', $this->inlines($node)),
                $node instanceof InlineWrap => self::span($node->tag() === 'mark' ? 'Tm' : 'Tu', $this->inlines($node)),
                $node instanceof Newline => $node->getType() === Newline::HARDBREAK ? '<text:line-break/>' : ' ',
                $node instanceof Image => $this->image($node),
                $node instanceof Link => $this->link($node->getUrl(), $node),
                $node instanceof TaskListItemMarker => '', // only ever a list item's first inline: listing() drew it as the box
                default => $this->inlines($node), // HtmlInline has no children: dropped
            };
        }

        return $out;
    }

    private static function span(string $style, string $inner): string
    {
        return '<text:span text:style-name="' . $style . '">' . $inner . '</text:span>';
    }

    private function image(Image $image): string
    {
        if (preg_match('~^/attachments/(\d+)/preview$~', $image->getUrl(), $m) === 1 && ($frame = $this->frame((int) $m[1])) !== null) {
            return $frame;
        }

        return $this->link($image->getUrl(), $image);
    }

    /**
     * An attachment {@see PictureBudget} lets in, as a frame drawn as a
     * character, scaled to the room left (a pixel as 15 twips, as RtfWriter
     * draws it); null — a link — for anything it refuses.
     */
    private function frame(int $id): ?string
    {
        if (! isset($this->media[$id])) {
            $taken = $this->pictures->take($id);
            if ($taken === null) {
                return null;
            }
            [$file, $w, $h, $type] = $taken;
            $name = 'Pictures/' . (count($this->manifest) + 1) . ($type === IMAGETYPE_PNG ? '.png' : '.jpg');
            $this->zip->addFile($file, $name);
            $this->manifest[] = '<manifest:file-entry manifest:full-path="' . $name . '" manifest:media-type="' . ($type === IMAGETYPE_PNG ? 'image/png' : 'image/jpeg') . '"/>';
            $this->media[$id] = [$name, $w, $h];
        }
        [$name, $w, $h] = $this->media[$id];
        $n = ++$this->frames; // a frame's own name: unique per frame, not per part
        [$goalW, $goalH] = PictureBudget::fit($w, $h, $this->room);

        return '<draw:frame draw:name="Picture' . $n . '" text:anchor-type="as-char" svg:width="' . self::inches($goalW) . '" svg:height="' . self::inches($goalH) . '" draw:z-index="0">'
            . '<draw:image xlink:href="' . $name . '" xlink:type="simple" xlink:show="embed" xlink:actuate="onLoad"/></draw:frame>';
    }

    /** `$label`'s inlines as a link; its text alone for an unsafe target, or inside another link. */
    private function link(string $url, Node $label): string
    {
        if (str_starts_with($url, '/') && ! str_starts_with($url, '//')) {
            $url = $this->origin . $url;
        }
        if ($url === '' || RegexHelper::isLinkPotentiallyUnsafe($url) || $this->linking) {
            return $this->inlines($label);
        }
        $this->linking = true;
        $text = $this->inlines($label);
        $this->linking = false;

        return '<text:a xlink:type="simple" xlink:href="' . DocxWriter::xml($url) . '">' . self::span('Tl', $text === '' ? self::text($url) : $text) . '</text:a>';
    }

    /**
     * Text as ODF character data: escaped as {@see DocxWriter::xml()} does,
     * tab and newline as elements, and a space run (which ODF would collapse)
     * as `text:s`.
     */
    private static function text(string $text): string
    {
        $text = (string) preg_replace_callback('/ {2,}/', static fn (array $m): string => ' <text:s text:c="' . (strlen($m[0]) - 1) . '"/>', DocxWriter::xml($text));

        return str_replace(["\t", "\n"], ['<text:tab/>', '<text:line-break/>'], $text);
    }

    private static function inches(int $twips): string
    {
        return sprintf('%.4fin', $twips / 1440);
    }

    /** `styles.xml`: the named styles, sized as RtfWriter sizes them. */
    private static function named(): string
    {
        $para = static fn (string $name, string $display, string $paragraph, string $text, string $extra = ''): string => '<style:style style:name="' . $name . '" style:display-name="' . $display . '" style:family="paragraph" style:parent-style-name="Standard"' . $extra . '>'
            . ($paragraph === '' ? '' : '<style:paragraph-properties ' . $paragraph . '/>') . ($text === '' ? '' : '<style:text-properties ' . $text . '/>') . '</style:style>';
        $headings = '';
        foreach ([1 => 18, 2 => 15, 3 => 13, 4 => 12, 5 => 12, 6 => 12] as $level => $pt) {
            $headings .= $para('Heading_20_' . $level, 'Heading ' . $level, 'fo:margin-top="0.1667in" fo:margin-bottom="0.0833in" fo:keep-with-next="always"', 'fo:font-size="' . $pt . 'pt" fo:font-weight="bold"', ' style:default-outline-level="' . $level . '" style:class="text"');
        }

        return '<office:document-styles ' . self::NS . '>' . self::FONTS . '<office:styles>'
            . '<style:default-style style:family="paragraph"><style:text-properties style:font-name="Helvetica" fo:font-size="12pt"/></style:default-style>'
            . '<style:style style:name="Standard" style:family="paragraph" style:class="text"><style:paragraph-properties fo:margin-top="0in" fo:margin-bottom="0.1111in"/></style:style>'
            . $para('Title', 'Title', 'fo:margin-bottom="0.1667in"', 'fo:font-size="22pt" fo:font-weight="bold"', ' style:class="chapter"')
            . $headings
            . $para('Preformatted_20_Text', 'Preformatted Text', 'style:contextual-spacing="true"', 'style:font-name="Courier New" fo:font-size="10pt"', ' style:class="html"')
            . $para('List_20_Paragraph', 'List Paragraph', 'fo:margin-bottom="0.0417in"', '', ' style:class="list"')
            . $para('Rule', 'Horizontal Line', 'fo:border-bottom="0.5pt solid #000000" fo:padding-bottom="0.0139in"', '', ' style:class="html"')
            . '</office:styles></office:document-styles>';
    }
}
