<?php

namespace App\Services\Admin;

use App\Services\Images\SquarePhoto;
use App\Services\Images\SquarePhotoException;
use App\Services\Images\SquarePhotoStore;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use RuntimeException;
use Throwable;

/**
 * A staff photo: taken in, made safe, and handed back out.
 *
 * Every screen that shows who has a piece of work drew two letters, because two
 * letters were all there was — and "MR" tells two Marias apart only if you
 * already know which is which.
 *
 * ⚠️ THE UPLOAD IS RE-ENCODED, NEVER STORED AS IT ARRIVED. That is the whole
 * security position of this class. A file whose bytes the application has not
 * rewritten is a file that can be a valid image AND something else at the same
 * time — a polyglot with a payload after the image data, or EXIF carrying a
 * script — and the browser decides which it is, not us. Decoding with GD and
 * writing a fresh JPEG throws away everything that is not pixels: no EXIF, no
 * trailing bytes, no second format hiding behind the first.
 *
 * ⚠️ AND IT IS SERVED FROM OUTSIDE THE DOCUMENT ROOT, by a route that checks
 * the reader is signed in — the same shape task attachments take. A directory
 * under `public/` is a directory the web server executes the rules of, and a
 * staff photograph is not something to publish to the open internet because it
 * was convenient.
 *
 * @package App\Services\Admin
 */
class AvatarService
{
    /** Where the files live on the `local` disk. */
    public const DIRECTORY = 'avatars';

    /**
     * The side of the square that is stored, in pixels.
     *
     * ⚠️ ALIASES, ALL FOUR OF THESE. What a photograph may be and what it comes
     * out as is {@see SquarePhoto}'s to decide, because more than one module
     * takes one in and two answers to "is this a picture?" is one answer too
     * many. They are re-declared here so the profile view and the tests that
     * already name AvatarService go on naming it.
     */
    public const SIZE = SquarePhoto::SIZE;

    /** @var array<int, array{fn: string, mime: string, name: string}> */
    public const DECODERS = SquarePhoto::DECODERS;

    /** The largest upload accepted, in bytes. */
    public const MAX_BYTES = SquarePhoto::MAX_BYTES;

    /** The most pixels a decoded upload may have. */
    public const MAX_PIXELS = SquarePhoto::MAX_PIXELS;

    /**
     * Where these files live and how they are named — see SquarePhotoStore.
     *
     * ⚠️ THE SAME STORE A BOARD'S PICTURE USES, with a different directory and
     * a different word for the failure. The naming, the checked write, the
     * traversal guard and the cache token were copied into
     * {@see \App\Services\SpaceImage} when boards learned to wear one, which
     * is two copies of a guard and one of them the copy nobody remembers.
     *
     * @return SquarePhotoStore
     */
    private static function files(): SquarePhotoStore
    {
        return new SquarePhotoStore(self::DIRECTORY, 'profile.avatar_upload_failed');
    }

    /**
     * The image types this build of PHP can actually decode.
     *
     * @return array<int, int> IMAGETYPE_* constants.
     */
    public static function accepted(): array
    {
        return SquarePhoto::accepted();
    }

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
     * ⚠️ THE CONJUNCTION IS THIS MODULE'S. SquarePhoto joins the last two names
     * with a word rather than a comma — "JPEG, PNG or GIF" — and cannot spell
     * that word itself: a comma is the same mark in every language here and
     * "or" is not. The profile's own key supplies it.
     *
     * @return string e.g. "JPEG, PNG or GIF"
     */
    public static function acceptedNames(): string
    {
        return SquarePhoto::acceptedNames(__('profile.avatar_formats_or'));
    }

    /**
     * Whether the column this class writes is there yet.
     *
     * ⚠️ ASKED RATHER THAN ASSUMED, and memoised because it is asked once per
     * person on a page that draws forty. A deploy checks the code out and THEN
     * migrates, so there is a window in which this code runs against the old
     * schema — and `SELECT … avatar_path` in that window is not a missing photo
     * but a 500 on the whole assignee picker. App\Services\ProfileService
     * guards the same column the same way.
     *
     * @return bool
     */
    public static function columnExists(): bool
    {
        static $exists = null;

        if ($exists === null) {
            try {
                $exists = Schema::hasColumn('users', 'avatar_path');
            } catch (Throwable $e) {
                $exists = false;
            }
        }

        return $exists;
    }

    /**
     * The URL one admin's photo is served from, or null when there is none.
     *
     * ⚠️ IT CARRIES A TOKEN, and that token is the whole reason this helper
     * exists rather than four `route()` calls. The route is keyed by the ADMIN,
     * so replacing a photo does not change the address it lives at — and the
     * response is held for a week. Without something in the URL that moves when
     * the file does, an admin who changes their picture goes on seeing the old
     * one, everywhere, until the cache expires.
     *
     * The token is the random half of the stored name, which `store()` draws
     * fresh for every upload. Nothing reads it back: it is a cache key, not a
     * credential, and showAvatar() ignores it entirely.
     *
     * @param int $adminId
     * @param string|null $path The stored `avatar_path`, as the row holds it.
     * @return string|null
     */
    public static function urlFor(int $adminId, ?string $path): ?string
    {
        if (!is_string($path) || trim($path) === '') {
            return null;
        }

        // ⚠️ `user`, MATCHING THE ROUTE'S PARAMETER. This said `admin` — the
        // name it carried in the application this class came from — and the
        // mismatch is invisible until somebody actually HAS a photo: with a
        // null `avatar_path` the method returns above and route() is never
        // reached. It took an upload through the real form to find, and it 500s
        // the whole profile page when it fires.
        return route('profile.avatar.show', [
            'user' => $adminId,
            'v' => self::files()->version($path),
        ]);
    }

    /**
     * The URL a bearer token can fetch this photo from, or null.
     *
     * ⚠️ {@see urlFor()}'S SIBLING, NOT A REPLACEMENT. `profile.avatar.show`
     * sits behind the SESSION guard (`routes/app.php`'s `auth` group), which a
     * paired phone never holds — this points at `api.v1.people.photo`
     * instead, gated by `auth:sanctum` and re-checked by
     * `WorkspacePeople::isAssignable()` against the caller's own workspace.
     *
     * @param int $userId
     * @param string|null $path The stored `avatar_path`, as the row holds it.
     * @return string|null
     */
    public static function apiUrlFor(int $userId, ?string $path): ?string
    {
        if (!is_string($path) || trim($path) === '') {
            return null;
        }

        return route('api.v1.people.photo', [
            'user' => $userId,
            'v' => self::files()->version($path),
        ]);
    }

    /**
     * Every requested person's stored avatar path, in one query.
     *
     * ⚠️ ONE ROUND TRIP, LIKE {@see \App\Contracts\HostDirectory::users()}.
     * `WorkspacePeople::name()` used to call {@see pathFor()} once per row,
     * which is the same (boards × seats) shape its own docblock already
     * flagged and fixed for `adminsWhoCanViewAny()` — a roster endpoint every
     * paired device calls beside every sync is not the place for an N+1.
     *
     * @param array<int, int> $userIds
     * @return array<int, string> Keyed by id; an id with no photo is absent.
     */
    public function pathsFor(array $userIds): array
    {
        if ($userIds === []) {
            return [];
        }

        // ⚠️ NEVER THROWS, LIKE {@see pathFor()}. `/v1/people` calls this on
        // every request any paired phone makes; a deploy that has checked the
        // code out but not yet migrated must answer the whole roster with no
        // photos rather than 500 the directory every device relies on to draw
        // a name at all.
        try {
            /** @var array<int, string> */
            return DB::table('users')
                ->whereIn('id', $userIds)
                ->whereNotNull('avatar_path')
                ->pluck('avatar_path', 'id')
                ->all();
        } catch (Throwable $e) {
            return [];
        }
    }

    /**
     * Take a photo in for one admin, and forget the one they had.
     *
     * @param UploadedFile $file
     * @param int $adminId
     * @return string The stored path, relative to the `local` disk.
     * @throws RuntimeException With a translated message, when the file cannot
     *         be accepted. The caller turns it into a message on the page.
     */
    public function store(UploadedFile $file, int $adminId): string
    {
        // ⚠️ THE CHECKING AND THE RE-ENCODING ARE SquarePhoto's — see that
        // class for why an upload is never stored as it arrived. What comes
        // back is pixels GD drew, and nothing else.
        //
        // ⚠️ AND THE REASON IS TRANSLATED HERE. SquarePhoto throws a constant
        // rather than a sentence because the modules that share it call this
        // picture different things; these are the profile's words for it.
        try {
            $square = (new SquarePhoto())->encode($file);
        } catch (SquarePhotoException $e) {
            throw new RuntimeException(match ($e->reason()) {
                SquarePhotoException::NOT_AN_IMAGE => __('profile.avatar_not_an_image'),
                SquarePhotoException::TOO_LARGE => __('profile.avatar_too_large'),
                default => __('profile.avatar_upload_failed'),
            });
        }

        // The naming and the checked write are the store's — see
        // SquarePhotoStore, which a board's picture goes through too.
        $path = self::files()->put($square, $adminId);

        $previous = $this->pathFor($adminId);

        DB::table('users')->where('id', $adminId)->update(['avatar_path' => $path]);

        // ⚠️ AFTER the new one is stored AND recorded. Deleting first would
        // leave an admin with no photo at all if the write failed, and deleting
        // before the update would race a request already serving the old file.
        $this->forget($previous);

        return $path;
    }

    /**
     * Drop one admin's photo.
     *
     * @param int $adminId
     * @return void
     */
    public function remove(int $adminId): void
    {
        $previous = $this->pathFor($adminId);

        DB::table('users')->where('id', $adminId)->update(['avatar_path' => null]);

        $this->forget($previous);
    }

    /**
     * Where one admin's photo is, if they have one.
     *
     * ⚠️ NEVER THROWS. It is asked on pages that merely DRAW a person — an
     * instance that has not migrated yet must fall back to the initials disc
     * rather than take the page down.
     *
     * @param int $adminId
     * @return string|null Relative to the `local` disk.
     */
    public function pathFor(int $adminId): ?string
    {
        try {
            $path = DB::table('users')->where('id', $adminId)->value('avatar_path');
        } catch (Throwable $e) {
            return null;
        }

        return is_string($path) && $path !== '' ? $path : null;
    }

    /**
     * The absolute path of a stored photo, if the file is really there.
     *
     * @param int $adminId
     * @return string|null
     */
    public function fileFor(int $adminId): ?string
    {
        return self::files()->file($this->pathFor($adminId));
    }


    /**
     * Delete a stored file, if there is one and it is ours.
     *
     * @param string|null $path
     * @return void
     */
    private function forget(?string $path): void
    {
        try {
            self::files()->forget($path);
        } catch (Throwable $e) {
            // A file nobody could delete is a few kilobytes nobody will read
            // again — the row no longer points at it. Losing the request over
            // that would be the actual failure.
        }
    }
}
