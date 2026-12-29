<?php

namespace App\Services\Images;

use Illuminate\Http\UploadedFile;

/**
 * An uploaded picture, made safe and handed back as a small square JPEG.
 *
 * ⚠️ THE UPLOAD IS RE-ENCODED, NEVER PASSED THROUGH. That is the whole security
 * position of this class, and the reason it exists once rather than once per
 * module that accepts a photograph. A file whose bytes the application has not
 * rewritten is a file that can be a valid image AND something else at the same
 * time — a polyglot with a payload after the image data, or EXIF carrying a
 * script — and the browser decides which it is, not us. Decoding with GD and
 * writing a fresh JPEG throws away everything that is not pixels: no EXIF, no
 * trailing bytes, no second format hiding behind the first.
 *
 * ⚠️ WHAT IT DOES NOT DO IS STORE, SERVE OR RECORD. Where the bytes live, which
 * row points at them and who may read them are the caller's — and they differ:
 * {@see \App\Services\Admin\AvatarService} keeps a staff photograph behind
 * `auth`, and an entity's photograph answers to a different question again.
 * This class only turns an upload into bytes worth keeping.
 *
 * @package App\Services\Images
 */
class SquarePhoto
{
    /**
     * The side of the square that comes out, in pixels.
     *
     * ⚠️ ONE SIZE, AND A SMALL ONE. Every place these are drawn is a disc
     * between 20 and 25 pixels across, at most 40 on a retina screen; a 4000px
     * photograph off a phone would be re-sent in full for each of them. Square
     * because every one of those discs is round — a rectangle would be
     * centre-cropped by CSS anyway, and cropping here means the bytes stored
     * are the bytes shown.
     */
    public const SIZE = 256;

    /**
     * What an upload may be, by the bytes rather than by its name — and what
     * each type is DECODED with.
     *
     * ⚠️ A TYPE IS ONLY ACCEPTED IF THIS BUILD OF GD CAN READ IT, which is why
     * this is a map to function names rather than a flat list. GD's formats are
     * chosen at compile time: `docker-php-ext-configure gd --with-freetype
     * --with-jpeg` leaves out WebP, and `imagecreatefromwebp` is then not
     * merely disabled but UNDEFINED — calling it throws `Error`, which `@` does
     * not suppress and which a `catch (RuntimeException)` does not catch. A
     * WebP upload was a 500 page.
     *
     * ⚠️ SO THE LIST IS ASKED, NEVER ASSUMED — see accepted(). The `accept`
     * attribute on a file input and the words under it are built from the same
     * answer, so a form cannot offer a format the server would choke on.
     *
     * @var array<int, array{fn: string, mime: string, name: string}>
     */
    public const DECODERS = [
        IMAGETYPE_JPEG => ['fn' => 'imagecreatefromjpeg', 'mime' => 'image/jpeg', 'name' => 'JPEG'],
        IMAGETYPE_PNG => ['fn' => 'imagecreatefrompng', 'mime' => 'image/png', 'name' => 'PNG'],
        IMAGETYPE_GIF => ['fn' => 'imagecreatefromgif', 'mime' => 'image/gif', 'name' => 'GIF'],
        IMAGETYPE_WEBP => ['fn' => 'imagecreatefromwebp', 'mime' => 'image/webp', 'name' => 'WebP'],
    ];

    /** The largest upload accepted, in bytes. */
    public const MAX_BYTES = 5 * 1024 * 1024;

    /**
     * The most pixels a decoded upload may have.
     *
     * ⚠️ MAX_BYTES BOUNDS THE FILE, NOT THE PICTURE, and the two are only
     * loosely related: a 5 MB PNG of one flat colour is 20000×20000, which GD
     * expands to 20000 × 20000 × 4 = 1.6 GB the instant it is decoded. That is
     * a fatal memory error rather than an exception — the request dies and
     * takes the worker's memory with it — so the size has to be refused from
     * `getimagesize()`'s header read, BEFORE anything is decoded.
     *
     * 50 megapixels is roughly 8000×6000: larger than any camera anybody points
     * at their own face, and 32 times smaller than the bomb above.
     */
    public const MAX_PIXELS = 50_000_000;

    /**
     * The image types this build of PHP can actually decode.
     *
     * @return array<int, int> IMAGETYPE_* constants.
     */
    public static function accepted(): array
    {
        return array_values(array_filter(
            array_keys(self::DECODERS),
            static fn (int $type): bool => function_exists(self::DECODERS[$type]['fn'])
        ));
    }

    /**
     * What a file input may offer, as an `accept` attribute.
     *
     * @return string
     */
    public static function acceptAttribute(): string
    {
        return implode(',', array_map(
            static fn (int $type): string => self::DECODERS[$type]['mime'],
            self::accepted()
        ));
    }

    /**
     * What the formats are CALLED, for the words under the control.
     *
     * ⚠️ THE LAST ONE IS JOINED WITH A WORD, NOT A COMMA. The sentence this
     * lands in goes on afterwards — "…, up to 5 MB" — so a list that ended in a
     * comma read as though the size were a fourth format: "JPEG, PNG, GIF, up
     * to 5 MB". A conjunction closes the list.
     *
     * ⚠️ AND THE WORD IS THE CALLER'S. A comma is the same mark in every
     * language this application speaks and the conjunction is not, so it cannot
     * be spelled here — and each module owns its own translation files.
     *
     * @param string $conjunction The reader's "or".
     * @return string e.g. "JPEG, PNG or GIF"
     */
    public static function acceptedNames(string $conjunction): string
    {
        $names = array_map(
            static fn (int $type): string => self::DECODERS[$type]['name'],
            self::accepted()
        );

        if (count($names) < 2) {
            return implode('', $names);
        }

        $last = array_pop($names);

        return implode(', ', $names) . ' ' . $conjunction . ' ' . $last;
    }

    /**
     * One upload, checked and handed back as square JPEG bytes.
     *
     * @param UploadedFile $file
     * @return string The JPEG bytes. Nothing is written anywhere.
     * @throws SquarePhotoException Carrying a reason, never a sentence — the
     *         caller owns the words. See that class.
     */
    public function encode(UploadedFile $file): string
    {
        if (!$file->isValid()) {
            throw new SquarePhotoException(SquarePhotoException::FAILED);
        }

        if ($file->getSize() > self::MAX_BYTES) {
            throw new SquarePhotoException(SquarePhotoException::TOO_LARGE);
        }

        // ⚠️ READ FROM THE BYTES, NOT FROM THE NAME OR THE CLIENT'S MIME. Both
        // of those are the uploader's to choose; `getimagesize()` reads the
        // file's own header, and a file it cannot read is not an image whatever
        // it is called.
        $probe = @getimagesize($file->getRealPath());

        if ($probe === false || !in_array($probe[2] ?? 0, self::accepted(), true)) {
            throw new SquarePhotoException(SquarePhotoException::NOT_AN_IMAGE);
        }

        // ⚠️ BEFORE ANYTHING IS DECODED. See MAX_PIXELS: the header says how
        // big the picture is, and asking after GD has already expanded it is
        // asking a process that is no longer running.
        if (((int) ($probe[0] ?? 0)) * ((int) ($probe[1] ?? 0)) > self::MAX_PIXELS) {
            throw new SquarePhotoException(SquarePhotoException::TOO_LARGE);
        }

        return $this->square($file->getRealPath(), (int) $probe[2]);
    }

    /**
     * One image, decoded and written back out as a square JPEG.
     *
     * ⚠️ DECODE AND RE-ENCODE, which is the point of this method: whatever the
     * file was, what comes out is pixels GD drew. Everything else — EXIF, a
     * colour profile, bytes appended after the image data, a second format
     * hiding behind the first — is gone because it was never copied.
     *
     * ⚠️ CENTRE-CROPPED TO A SQUARE, because every place these are drawn is a
     * round disc. Cropping in CSS would mean storing and re-sending pixels
     * nobody ever sees.
     *
     * @param string $file
     * @param int $type One of the IMAGETYPE_* constants.
     * @return string The JPEG bytes.
     * @throws SquarePhotoException
     */
    private function square(string $file, int $type): string
    {
        // ⚠️ THE FUNCTION IS LOOKED UP, NOT NAMED IN A `match` ARM. GD's
        // formats are chosen when PHP is compiled: a build without WebP does
        // not have a DISABLED `imagecreatefromwebp`, it has none at all, and
        // naming it in an arm is a `Error: Call to undefined function` that
        // `@` does not suppress and that the controller does not catch. Going
        // through accepted() means an unreadable format is refused with the
        // ordinary message, in the ordinary way.
        $decoder = self::DECODERS[$type]['fn'] ?? null;
        $source = $decoder !== null && function_exists($decoder) ? @$decoder($file) : false;

        if ($source === false) {
            throw new SquarePhotoException(SquarePhotoException::NOT_AN_IMAGE);
        }

        try {
            $width = imagesx($source);
            $height = imagesy($source);
            $side = min($width, $height);

            $canvas = imagecreatetruecolor(self::SIZE, self::SIZE);

            if ($canvas === false) {
                throw new SquarePhotoException(SquarePhotoException::FAILED);
            }

            // ⚠️ A WHITE GROUND UNDER IT. A PNG with transparency becomes a
            // JPEG, which has no alpha — left unpainted the transparent parts
            // come out black, which is a photograph nobody uploaded.
            $white = imagecolorallocate($canvas, 255, 255, 255);
            imagefilledrectangle($canvas, 0, 0, self::SIZE, self::SIZE, $white);

            imagecopyresampled(
                $canvas,
                $source,
                0,
                0,
                (int) (($width - $side) / 2),
                (int) (($height - $side) / 2),
                self::SIZE,
                self::SIZE,
                $side,
                $side
            );

            ob_start();
            imagejpeg($canvas, null, 82);
            $bytes = (string) ob_get_clean();

            imagedestroy($canvas);

            if ($bytes === '') {
                throw new SquarePhotoException(SquarePhotoException::FAILED);
            }

            return $bytes;
        } finally {
            imagedestroy($source);
        }
    }
}
