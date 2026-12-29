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

/**
 * A note's Markdown as RTF 1.x — the editor's marks walked off the same
 * league/commonmark AST {@see \App\Services\TaskMarkdown} renders, with its
 * two extra marks ({@see InlineWrapExtension}). Raw HTML is dropped, as the
 * HTML render strips it; `[[wiki]]` stays as the brackets typed.
 *
 * RTF is 7-bit: everything past ASCII is `\uN\'3f` (UTF-16, signed), and `\ { }`
 * are escaped.
 */
final class RtfWriter
{
    private const WIDTH = 9000; // twips a table or a picture may span

    private const BULLETS = ["\u{2022}", "\u{25E6}", "\u{25AA}"];

    /** Twips the paragraph being written may span — a picture is scaled into it. */
    private int $room = self::WIDTH;

    /** RTF cannot reuse a picture, so a repeat is a link. */
    private PictureBudget $pictures;

    /**
     * @param string $origin The app host, no trailing slash: a rooted link becomes absolute on it.
     * @param callable(int): ?string $picture An attachment id the reader may see, as the file to embed; null keeps a link.
     */
    public function __construct(private string $origin, callable $picture)
    {
        $this->pictures = new PictureBudget($picture);
    }

    public function document(string $title, string $markdown): string
    {
        $environment = new Environment(['html_input' => 'strip', 'allow_unsafe_links' => false]);
        $environment->addExtension(new CommonMarkCoreExtension());
        $environment->addExtension(new GithubFlavoredMarkdownExtension());
        $environment->addExtension(new InlineWrapExtension());
        $doc = (new MarkdownParser($environment))->parse($markdown);

        return '{\rtf1\ansi\ansicpg1252\uc1\deff0'
            . '{\fonttbl{\f0\fswiss\fcharset0 Helvetica;}{\f1\fmodern\fcharset0 Courier New;}}'
            . '{\colortbl;\red255\green235\blue59;\red17\green85\blue204;\red110\green110\blue110;}'
            . '{\info{\title ' . self::escape($title) . '}}' . "\n"
            . '\f0\fs24' . "\n"
            . '{\pard\sa240\b\fs44 ' . self::escape($title) . '\par}' . "\n"
            . $this->blocks($doc, 0, '')
            . '}';
    }

    private function blocks(Node $parent, int $indent, string $extra): string
    {
        $out = '';
        foreach ($parent->children() as $child) {
            $out .= $this->block($child, $indent, $extra);
        }

        return $out;
    }

    private function block(Node $node, int $indent, string $extra): string
    {
        $pard = '{\pard\li' . $indent . $extra;
        $this->room = max(720, self::WIDTH - $indent);

        return match (true) {
            $node instanceof Heading => $pard . '\sb240\sa120\keepn\b\fs' . ([1 => 36, 2 => 30, 3 => 26][$node->getLevel()] ?? 24) . ' ' . $this->inlines($node) . "\\par}\n",
            $node instanceof Paragraph => $pard . '\sa160 ' . $this->inlines($node) . "\\par}\n",
            $node instanceof FencedCode, $node instanceof IndentedCode => $pard . '\sa160\f1\fs20 ' . self::escape(rtrim($node->getLiteral(), "\n")) . "\\par}\n",
            $node instanceof BlockQuote => $this->blocks($node, $indent + 720, $extra . '\brdrl\brdrs\brdrw30\brsp160\cf3'),
            $node instanceof ListBlock => $this->listing($node, $indent, $extra, 0),
            $node instanceof ThematicBreak => $pard . '\sa160\brdrb\brdrs\brdrw10\brsp20 \par}' . "\n",
            $node instanceof Table => $this->table($node, $indent),
            default => '', // raw HTML, stripped as the HTML render strips it
        };
    }

    private function listing(ListBlock $list, int $indent, string $extra, int $depth): string
    {
        $data = $list->getListData();
        $n = $data->start ?? 1;
        $li = $indent + 360;
        $out = '';

        foreach ($list->children() as $item) {
            if (! $item instanceof ListItem) {
                continue;
            }
            $marker = $data->type === ListBlock::TYPE_ORDERED ? ($n++) . '.' : self::BULLETS[$depth % 3];
            $first = true;
            foreach ($item->children() as $child) {
                if ($child instanceof ListBlock) {
                    $out .= $this->listing($child, $li, $extra, $depth + 1);
                } elseif ($child instanceof Paragraph) {
                    $box = $child->firstChild();
                    if ($first && $box instanceof TaskListItemMarker) {
                        $marker = $box->isChecked() ? "\u{2611}" : "\u{2610}";
                        $text = $box->next();
                        if ($text instanceof Text) {
                            $text->setLiteral(ltrim($text->getLiteral()));
                        }
                    }
                    $this->room = max(720, self::WIDTH - $li);
                    $out .= '{\pard\li' . $li . ($first ? '\fi-360' : '') . '\tx' . $li . $extra . '\sa60 '
                        . ($first ? self::escape($marker) . '\tab ' : '') . $this->inlines($child) . "\\par}\n";
                } else {
                    $out .= $this->block($child, $li, $extra);
                }
                $first = false;
            }
            if ($first) {
                $out .= '{\pard\li' . $li . '\fi-360\tx' . $li . $extra . '\sa60 ' . self::escape($marker) . "\\par}\n";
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
        $border = '\clbrdrt\brdrs\brdrw10\clbrdrl\brdrs\brdrw10\clbrdrb\brdrs\brdrw10\clbrdrr\brdrs\brdrw10';

        $out = '';
        foreach ($rows as $row) {
            $out .= '\trowd\trgaph108\trleft' . $indent;
            for ($i = 1; $i <= $cols; $i++) {
                $out .= $border . '\cellx' . ($indent + $width * $i);
            }
            $out .= "\n";
            $cells = [...$row->children()];
            for ($i = 0; $i < $cols; $i++) {
                $cell = $cells[$i] ?? null;
                if (! $cell instanceof TableCell) {
                    $out .= '\pard\intbl\cell' . "\n";
                    continue;
                }
                $this->room = $width;
                $align = ['center' => '\qc', 'right' => '\qr'][$cell->getAlign() ?? ''] ?? '\ql';
                $out .= '\pard\intbl' . $align . '{' . ($cell->getType() === TableCell::TYPE_HEADER ? '\b ' : '') . $this->inlines($cell) . '}\cell' . "\n";
            }
            $out .= "\\row\n";
        }

        return $out . "\\pard\n";
    }

    private function inlines(Node $parent): string
    {
        $out = '';
        foreach ($parent->children() as $node) {
            $out .= match (true) {
                $node instanceof Text => self::escape($node->getLiteral()),
                $node instanceof Code => '{\f1 ' . self::escape($node->getLiteral()) . '}',
                $node instanceof Strong => '{\b ' . $this->inlines($node) . '}',
                $node instanceof Emphasis => '{\i ' . $this->inlines($node) . '}',
                $node instanceof Strikethrough => '{\strike ' . $this->inlines($node) . '}',
                $node instanceof InlineWrap => '{' . ($node->tag() === 'mark' ? '\highlight1 ' : '\ul ') . $this->inlines($node) . '}',
                $node instanceof Newline => $node->getType() === Newline::HARDBREAK ? '\line ' : ' ',
                $node instanceof Image => $this->image($node),
                $node instanceof Link => $this->link($node->getUrl(), $this->inlines($node)),
                $node instanceof TaskListItemMarker => '', // only ever a list item's first inline: listing() drew it as the marker
                default => $this->inlines($node), // HtmlInline has no children: dropped
            };
        }

        return $out;
    }

    private function image(Image $image): string
    {
        $alt = $this->inlines($image);
        if (preg_match('~^/attachments/(\d+)/preview$~', $image->getUrl(), $m) === 1 && ($pict = $this->pict((int) $m[1])) !== null) {
            return $pict;
        }

        return $this->link($image->getUrl(), $alt === '' ? self::escape($image->getUrl()) : $alt);
    }

    /**
     * An attachment {@see PictureBudget} lets in, as `\pict` hex scaled to the
     * room left; null — a link — for anything it refuses.
     */
    private function pict(int $id): ?string
    {
        $taken = $this->pictures->take($id);
        if ($taken === null) {
            return null;
        }
        [$file, $w, $h, $type] = $taken;
        $kind = $type === IMAGETYPE_PNG ? '\pngblip' : '\jpegblip';
        [$goalW, $goalH] = PictureBudget::fit($w, $h, $this->room);

        return '{\pict' . $kind . '\picw' . $w . '\pich' . $h . '\picwgoal' . $goalW . '\pichgoal' . $goalH . "\n"
            . bin2hex((string) file_get_contents($file)) . '}';
    }

    private function link(string $url, string $text): string
    {
        if (str_starts_with($url, '/') && ! str_starts_with($url, '//')) {
            $url = $this->origin . $url;
        }
        if ($url === '' || RegexHelper::isLinkPotentiallyUnsafe($url)) {
            return $text;
        }

        return '{\field{\*\fldinst{HYPERLINK "' . self::escape(str_replace('"', '%22', $url)) . '"}}{\fldrslt{\ul\cf2 '
            . ($text === '' ? self::escape($url) : $text) . '}}}';
    }

    /**
     * Text as RTF: `\ { }` escaped, tab and newline as control words, control
     * characters dropped, everything past ASCII as `\uN\'3f` (UTF-16, signed 16-bit;
     * the fallback hex-escaped: pandoc skips one character too many after a bare `?`).
     */
    public static function escape(string $text): string
    {
        $out = '';
        foreach (mb_str_split(mb_scrub($text, 'UTF-8'), 1, 'UTF-8') as $ch) {
            $cp = mb_ord($ch, 'UTF-8');
            $out .= match (true) {
                $ch === '\\', $ch === '{', $ch === '}' => '\\' . $ch,
                $ch === "\t" => '\tab ',
                $ch === "\n" => '\line ',
                $cp < 0x20 || $cp === 0x7F => '',
                $cp < 0x80 => $ch,
                $cp < 0x10000 => '\u' . ($cp > 0x7FFF ? $cp - 0x10000 : $cp) . "\\'3f",
                default => '\u' . (0xD800 + (($cp - 0x10000) >> 10) - 0x10000) . "\\'3f\\u" . (0xDC00 + (($cp - 0x10000) & 0x3FF) - 0x10000) . "\\'3f",
            };
        }

        return $out;
    }
}
