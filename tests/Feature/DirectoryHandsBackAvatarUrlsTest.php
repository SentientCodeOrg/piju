<?php

namespace Tests\Feature;

use App\Contracts\HostDirectory;
use App\Services\Admin\AvatarService;
use Illuminate\Support\Facades\DB;
use Tests\TestCase;

/**
 * `avatar_url` is a URL. It was the stored path, and faces vanished.
 *
 * ⚠️ ONE RESOLVER, EVERY PICKER. Directory is where the assignee menu, the
 * sub-task composer, the list's assignee cells, the mention list and the
 * space-access panel all get their people — each of them hands `avatar_url`
 * on, and `resources/js/web/assignPick.ts`'s `disc()` (round 2 batch B's port
 * of `assignee-pick.js`'s own builder) puts that straight in an `<img src>`
 * without asking. Handing back `avatars/12-ab….jpg` therefore drew an image
 * that 404s, and the letters underneath it are hidden by `is-photo` the moment
 * there is a src at all: a person WITH a photo showed nothing, a person
 * without showed their initials correctly.
 *
 * ⚠️ WHICH IS WHY THE ONLY SCREENS THAT LOOKED RIGHT WERE THE READ-ONLY ONES.
 * `person-disc.blade.php` calls urlFor() itself, so the same colleague was a
 * face in a static cell and a gap in the editable one beside it — the exact
 * two-builders-one-picture state that partial was written to end.
 *
 * ⚠️ AND urlFor(), NOT route(): the address is keyed by the person and held for
 * a week, so the stored name's random half has to ride along in `?v=`. A test
 * asserting merely "starts with http" would pass a version-less URL that
 * serves a replaced photo's predecessor for seven days.
 */
class DirectoryHandsBackAvatarUrlsTest extends TestCase
{
    private const WITH_PHOTO = 71;
    private const WITHOUT = 72;

    private const PATH = 'avatars/71-0a1b2c3d4e5f6071.jpg';

    private function seedPeople(): void
    {
        DB::connection('pgsql_provisioning')->table('users')->insert([
            [
                'id' => self::WITH_PHOTO,
                'name' => 'Has Photo',
                'email' => 'photo@example.test',
                'password' => 'x',
                'is_active' => true,
                'avatar_path' => self::PATH,
            ],
            [
                'id' => self::WITHOUT,
                'name' => 'No Photo',
                'email' => 'nophoto@example.test',
                'password' => 'x',
                'is_active' => true,
                'avatar_path' => null,
            ],
        ]);
    }

    private function directory(): HostDirectory
    {
        $directory = app(HostDirectory::class);
        $directory->flush();

        return $directory;
    }

    public function test_a_person_with_a_photo_is_handed_back_an_address(): void
    {
        $this->seedPeople();

        $people = $this->directory()->users([self::WITH_PHOTO]);

        $this->assertSame(
            AvatarService::urlFor(self::WITH_PHOTO, self::PATH),
            $people[self::WITH_PHOTO]['avatar_url'],
            'Directory answers `avatar_url` with something other than what'
                . ' AvatarService::urlFor() builds. One builder, several callers —'
                . ' see the class docblock for what a second one costs.'
        );
    }

    /**
     * ⚠️ THE NEGATIVE, SEPARATELY. The assertion above would go on passing if
     * urlFor() ever started returning the path it was given; this one says what
     * must never reach a browser.
     */
    public function test_the_stored_path_never_reaches_the_browser(): void
    {
        $this->seedPeople();

        $url = (string) $this->directory()->users([self::WITH_PHOTO])[self::WITH_PHOTO]['avatar_url'];

        $this->assertNotSame(self::PATH, $url);
        $this->assertStringNotContainsString(
            '.jpg',
            $url,
            'The address still carries the stored file name. That is the disk'
                . ' layout, not a route, and nothing serves it: the bytes live'
                . ' outside the document root behind an `auth` route.'
        );
        $this->assertStringContainsString(
            'v=0a1b2c3d',
            $url,
            'The address has no `?v=`. It is held for a week keyed by the'
                . ' person, so a replaced photo would never reach anybody.'
        );
    }

    /**
     * Nobody has a photo until they choose one, and the disc falls back to the
     * letters underneath — which only works if this is null rather than an
     * address that 404s.
     */
    public function test_a_person_without_one_is_handed_back_nothing(): void
    {
        $this->seedPeople();

        $this->assertNull($this->directory()->users([self::WITHOUT])[self::WITHOUT]['avatar_url']);
    }

    /**
     * ⚠️ AND THE SINGLE LOOKUP, which is a different call site: MyTasksController
     * builds My tasks' one-person assignable list through `user()`.
     */
    public function test_the_single_lookup_answers_the_same_way(): void
    {
        $this->seedPeople();

        $this->assertSame(
            AvatarService::urlFor(self::WITH_PHOTO, self::PATH),
            $this->directory()->user(self::WITH_PHOTO)['avatar_url']
        );
    }
}
