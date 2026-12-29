<?php

namespace App\Services\Markdown;

/**
 * Which attachments a note export embeds as pictures — the caps
 * {@see RtfWriter}, {@see DocxWriter} and {@see OdtWriter} share. One
 * instance per writer: it remembers what is already in. A repeat of a
 * picture is a link in RTF, which has no shared part; DOCX and ODT point a
 * second drawing at the media part already in the zip, and never ask here.
 */
final class PictureBudget
{
    private const PICTURE_BYTES = 5 * 1024 * 1024; // one picture's file, at most

    private const MAX_HEIGHT = 13680; // twips: 9.5 in, a page's body; a taller picture is narrowed to fit

    private const BUDGET_BYTES = 20 * 1024 * 1024; // every embedded picture's files together; past it, links

    /** Source bytes embedded so far. */
    private int $spent = 0;

    /** @var array<int, true> Attachment ids already embedded: asked for again, take() answers null. */
    private array $embedded = [];

    /**
     * @param callable(int): ?string $picture An attachment id the reader may see, as the file to embed; null keeps a link.
     */
    public function __construct(private $picture) {}

    /**
     * An attachment the reader may see ({@see $picture} decides), PNG or JPEG
     * by its bytes; null — a link — for anything else, a repeat, a file over
     * 5 MB, or once 20 MB are in.
     *
     * @return array{0: string, 1: int, 2: int, 3: int}|null The file, its width and height in pixels, its IMAGETYPE_*.
     */
    public function take(int $id): ?array
    {
        $file = isset($this->embedded[$id]) ? null : ($this->picture)($id);
        $bytes = $file === null ? false : @filesize($file);
        if ($bytes === false || $bytes > self::PICTURE_BYTES || $this->spent + $bytes > self::BUDGET_BYTES) {
            return null;
        }
        $size = @getimagesize($file);
        $type = $size[2] ?? 0;
        if (($type !== IMAGETYPE_PNG && $type !== IMAGETYPE_JPEG) || $size[0] < 1 || $size[1] < 1) {
            return null;
        }
        $this->embedded[$id] = true;
        $this->spent += $bytes;

        return [$file, $size[0], $size[1], $type];
    }

    /**
     * A picture's drawn size in twips (a pixel as 15), within `$room` across
     * and one page down: a crafted 1 x 1,000,000,000 px file is narrowed, not
     * left to overflow a format's size field.
     *
     * @return array{0: int, 1: int} Width, height.
     */
    public static function fit(int $w, int $h, int $room): array
    {
        $goalW = min($w * 15, $room);
        $goalH = (int) round($h * $goalW / $w);
        if ($goalH > self::MAX_HEIGHT) {
            $goalW = max(1, (int) round($goalW * self::MAX_HEIGHT / $goalH));
            $goalH = self::MAX_HEIGHT;
        }

        return [$goalW, max(1, $goalH)];
    }
}
