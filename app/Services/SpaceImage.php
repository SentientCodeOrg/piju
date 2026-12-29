<?php

namespace App\Services;

use App\Models\Space;
use App\Services\Images\SquarePhoto;
use App\Services\Images\SquarePhotoException;
use App\Services\Images\SquarePhotoStore;
use Illuminate\Http\UploadedFile;
use RuntimeException;

/**
 * A picture a board wears instead of a glyph.
 *
 * ⚠️ THIS IS `AvatarService` FOR BOARDS, and it is a second class rather than a
 * parameter because the two differ in the only things that matter: what the
 * file is attached to, who may replace it, and who may see it. Everything they
 * SHARE is shared: {@see SquarePhoto} decides whether an upload is a picture at
 * all and turns it into pixels this application drew, and
 * {@see SquarePhotoStore} names it, writes it, checks a stored path is ours and
 * deletes it. Both were copied into this class first, which is two copies of a
 * traversal guard and one of them the copy nobody remembers.
 *
 * ⚠️ THE UPLOAD IS RE-ENCODED, NEVER STORED AS IT ARRIVED. The whole security
 * position, stated at length on AvatarService and true here for the same
 * reason: a file whose bytes we have not rewritten can be a valid image AND
 * something else at once, and the browser decides which. GD decodes it and we
 * write a fresh JPEG — no EXIF, no trailing bytes, no second format behind the
 * first.
 *
 * ⚠️ AND IT IS SERVED FROM OUTSIDE THE DOCUMENT ROOT, by a route that resolves
 * the board through `findSpaceOr404()` — so the picture is readable by exactly
 * the people the BOARD is readable by, which a file under `public/` could never
 * be. A workspace's logo is not published to the open internet because it was
 * convenient to serve it that way.
 *
 * ⚠️ NOTHING HERE ASKS WHO THE ACTOR IS. Permission is the service layer's:
 * {@see TaskSpaceService::setImage()} calls `assertCanManage()` before this is
 * reached, exactly as it does for a rename. A class that checked as well would
 * be a second opinion free to disagree with the first.
 *
 * @package App\Services
 */
class SpaceImage
{
    /** Where the files live on the `local` disk. */
    public const DIRECTORY = 'space-icons';

    /**
     * Aliases, all three: what a picture may be is SquarePhoto's to decide.
     */
    public const SIZE = SquarePhoto::SIZE;

    public const MAX_BYTES = SquarePhoto::MAX_BYTES;

    /**
     * What the file input may offer, as an `accept` attribute.
     *
     * @return string
     */
    public static function acceptAttribute(): string
    {
        return SquarePhoto::acceptAttribute();
    }

    /**
     * Where these files live and how they are named — see SquarePhotoStore.
     *
     * @return SquarePhotoStore
     */
    private static function store(): SquarePhotoStore
    {
        return new SquarePhotoStore(self::DIRECTORY, 'app.space_image_failed');
    }

    /**
     * The address the browser asks for one board's picture.
     *
     * ⚠️ THE `v=` IS A CACHE KEY, NOT A CREDENTIAL. The response is held for a
     * week, so without something in the URL that moves when the file does, a
     * board whose picture changed goes on showing the old one everywhere until
     * the cache expires. The token is the random half of the stored name, which
     * {@see store()} draws fresh for every upload; the route ignores it.
     *
     * @param int $spaceId
     * @param string|null $path The stored `icon_path`, as the row holds it.
     * @return string|null
     */
    public static function urlFor(int $spaceId, ?string $path): ?string
    {
        if (!is_string($path) || trim($path) === '') {
            return null;
        }

        return route('app.spaces.icon.show', [
            'space' => $spaceId,
            'v' => self::store()->version($path),
        ]);
    }

    /**
     * Take a picture in for one board and hand back where it went.
     *
     * ⚠️ IT DOES NOT WRITE THE ROW. The column is the caller's to set, through
     * the model, so the write goes through the tenant context the controller
     * put the request in — a `DB::table('spaces')->update()` here would be a
     * second writer of a row this application is careful to write in one place.
     *
     * @param UploadedFile $file
     * @param Space $space
     * @return string The stored path, relative to the `local` disk.
     * @throws RuntimeException With a translated message, when the file cannot
     *         be accepted. The caller turns it into the panel's error line.
     */
    public function encodeAndStore(UploadedFile $file, Space $space): string
    {
        try {
            $square = (new SquarePhoto())->encode($file);
        } catch (SquarePhotoException $e) {
            throw new RuntimeException(match ($e->reason()) {
                SquarePhotoException::NOT_AN_IMAGE => __('app.space_image_not_an_image'),
                SquarePhotoException::TOO_LARGE => __('app.space_image_too_large'),
                default => __('app.space_image_failed'),
            });
        }

        // The naming and the checked write are the store's — see
        // SquarePhotoStore, which the profile's photos go through too.
        return self::store()->put($square, (int) $space->id);
    }

    /**
     * The absolute path of a board's stored picture, if the file is there.
     *
     * @param Space $space
     * @return string|null
     */
    public function fileFor(Space $space): ?string
    {
        $path = is_string($space->icon_path) && $space->icon_path !== ''
            ? $space->icon_path
            : null;

        return self::store()->file($path);
    }

    /**
     * Delete a stored file, if there is one and it is ours.
     *
     * ⚠️ CALLED AFTER the row stops pointing at it, never before: deleting
     * first races a request already serving the old file, and leaves a board
     * with a broken picture if the update then fails.
     *
     * @param string|null $path
     * @return void
     */
    public function forget(?string $path): void
    {
        self::store()->forget($path);
    }
}
