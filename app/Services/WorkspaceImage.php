<?php

namespace App\Services;

use App\Services\Images\SquarePhoto;
use App\Services\Images\SquarePhotoException;
use App\Services\Images\SquarePhotoStore;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\DB;
use RuntimeException;
use Throwable;

/**
 * A picture a workspace wears instead of `fa-building`.
 *
 * ⚠️ THIS IS {@see SpaceImage} FOR WORKSPACES, and a third class rather than a
 * parameter for the reason that one gives: the three differ in what the file is
 * attached to, who may replace it and who may see it, and everything they SHARE
 * is shared. {@see SquarePhoto} decides whether an upload is a picture at all
 * and turns it into pixels this application drew; {@see SquarePhotoStore} names
 * it, writes it, checks a stored path is ours and deletes it.
 *
 * ⚠️ THE UPLOAD IS RE-ENCODED, NEVER STORED AS IT ARRIVED. Stated at length on
 * {@see \App\Services\Admin\AvatarService} and true here for the same reason: a
 * file whose bytes we have not rewritten can be a valid image AND something
 * else at once, and the browser decides which.
 *
 * ⚠️ AND IT IS SERVED FROM OUTSIDE THE DOCUMENT ROOT, by a route that answers
 * only for a workspace the reader belongs to. A company's logo under `public/`
 * would be a file anybody who guessed the id could fetch, and the id is a
 * small integer.
 *
 * ⚠️ NOTHING HERE ASKS WHO THE ACTOR IS, exactly as SpaceImage does not:
 * `WorkspaceController` calls `assertAdminOf()` before this is reached, and a
 * class that checked as well would be a second opinion free to disagree with
 * the first.
 *
 * @package App\Services
 */
class WorkspaceImage
{
    /** Where the files live on the `local` disk. */
    public const DIRECTORY = 'workspace-images';

    /**
     * Aliases, all three: what a picture may be is SquarePhoto's to decide.
     */
    public const SIZE = SquarePhoto::SIZE;

    public const MAX_BYTES = SquarePhoto::MAX_BYTES;

    public const MAX_PIXELS = SquarePhoto::MAX_PIXELS;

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
     * What the formats are CALLED, for the words under the control.
     *
     * ⚠️ THE CONJUNCTION IS THIS SECTION'S. SquarePhoto joins the last two
     * names with a word — "JPEG, PNG or GIF" — and cannot spell that word
     * itself: a comma is the same mark in every language here and "or" is not.
     *
     * @return string
     */
    public static function acceptedNames(): string
    {
        return SquarePhoto::acceptedNames(__('app.workspace_image_formats_or'));
    }

    /**
     * Where these files live and how they are named — see SquarePhotoStore.
     *
     * @return SquarePhotoStore
     */
    private static function store(): SquarePhotoStore
    {
        return new SquarePhotoStore(self::DIRECTORY, 'app.workspace_image_failed');
    }

    /**
     * The address the browser asks for one workspace's picture.
     *
     * ⚠️ THE `v=` IS A CACHE KEY, NOT A CREDENTIAL. The route is keyed by the
     * WORKSPACE, so replacing the picture does not change the address it lives
     * at — and the response is held for a week. The token is the random half of
     * the stored name, which {@see store()} draws fresh for every upload; the
     * route ignores it.
     *
     * @param int $tenantId
     * @param string|null $path The stored `image_path`, as the row holds it.
     * @param string $route The web's session route, or `api.v1.workspaces.image`
     *        for a bearer token — the same bytes behind the other guard.
     * @return string|null
     */
    public static function urlFor(int $tenantId, ?string $path, string $route = 'app.workspace.image.show'): ?string
    {
        if (!is_string($path) || trim($path) === '') {
            return null;
        }

        return route($route, [
            'tenant' => $tenantId,
            'v' => self::store()->version($path),
        ]);
    }

    /**
     * Take a picture in for one workspace and hand back where it went.
     *
     * ⚠️ IT DOES NOT WRITE THE ROW. `tenants` is written by the controller,
     * after `TenantContext::actIn()` has moved the active workspace onto it —
     * the table's UPDATE policy is `WITH CHECK (id = app.tenant_id)`, so a
     * write from here would be a second writer of a row this application is
     * careful to write in one place, and one that does not know where the
     * session is sitting.
     *
     * @param UploadedFile $file
     * @param int $tenantId
     * @return string The stored path, relative to the `local` disk.
     * @throws RuntimeException With a translated message, when the file cannot
     *         be accepted. The caller turns it into the page's error line.
     */
    public function encodeAndStore(UploadedFile $file, int $tenantId): string
    {
        try {
            $square = (new SquarePhoto())->encode($file);
        } catch (SquarePhotoException $e) {
            throw new RuntimeException(match ($e->reason()) {
                SquarePhotoException::NOT_AN_IMAGE => __('app.workspace_image_not_an_image'),
                SquarePhotoException::TOO_LARGE => __('app.workspace_image_too_large'),
                default => __('app.workspace_image_failed'),
            });
        }

        return self::store()->put($square, $tenantId);
    }

    /**
     * Where one workspace's picture is, if it has one.
     *
     * ⚠️ NEVER THROWS. It is asked by the rail, which is drawn on every page of
     * the product — an instance that has not migrated yet must draw the glyph
     * rather than take every screen down with it.
     *
     * @param int $tenantId
     * @return string|null Relative to the `local` disk.
     */
    public function pathFor(int $tenantId): ?string
    {
        try {
            $path = DB::table('tenants')->where('id', $tenantId)->value('image_path');
        } catch (Throwable $e) {
            return null;
        }

        return is_string($path) && $path !== '' ? $path : null;
    }

    /**
     * The absolute path of a stored picture, if the file is really there.
     *
     * @param int $tenantId
     * @return string|null
     */
    public function fileFor(int $tenantId): ?string
    {
        return self::store()->file($this->pathFor($tenantId));
    }

    /**
     * Delete a stored file, if there is one and it is ours.
     *
     * ⚠️ CALLED AFTER the row stops pointing at it, never before: deleting
     * first races a request already serving the old file, and leaves a
     * workspace with a broken picture if the update then fails.
     *
     * @param string|null $path
     * @return void
     */
    public function forget(?string $path): void
    {
        try {
            self::store()->forget($path);
        } catch (Throwable $e) {
            // A file nobody could delete is a few kilobytes nobody will read
            // again — the row no longer points at it. Losing the request over
            // that would be the actual failure.
        }
    }
}
