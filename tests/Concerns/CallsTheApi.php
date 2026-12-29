<?php

namespace Tests\Concerns;

use Illuminate\Support\Facades\Route;
use Illuminate\Testing\TestResponse;

/**
 * Talking to `/api/v1` the way a paired phone does.
 *
 * ⚠️ ONE COPY, BECAUSE THE SIX HAD ALREADY DRIFTED. `headers()` was
 * byte-identical in six test files and `sync()` in four — and the fourth had
 * grown a `forgetGuards()` the other three lacked, under a comment saying
 * another file "learnt this the expensive way". That is the whole argument for
 * a shared helper stated by the code itself: a fix found once was carried by
 * one of the copies and the rest kept the bug.
 *
 * ⚠️ AND `flushController()` IS LOAD-BEARING, NOT TIDINESS. A route caches its
 * resolved controller instance, and these controllers take constructor
 * dependencies that a test rebinds between requests — so without the flush the
 * second call in a test is served by the object built for the first. It was
 * pasted at eight call sites with no explanation at any of them; anybody
 * deleting it from one would have had nothing to tell them why it was there.
 *
 * @package Tests\Concerns
 */
trait CallsTheApi
{
    /**
     * A bearer token for `$this->owner`, plus anything the caller adds.
     *
     * ⚠️ `createToken()` DIRECTLY RATHER THAN THROUGH `DeviceTokens::mint()`,
     * which is deliberate: these are tests OF the endpoints, and minting
     * through the service would put its own limit and its own ability rules
     * between the test and the thing it is asserting.
     *
     * @param array<string, string> $extra
     * @return array<string, string>
     */
    private function headers(array $extra = []): array
    {
        return array_merge(
            ['Authorization' => 'Bearer ' . $this->owner->createToken('probe')->plainTextToken],
            $extra
        );
    }

    /**
     * `GET /api/v1/tasks/sync`, optionally from a cursor.
     *
     * @param string|null $cursor
     * @param array<string, string> $extra Extra headers, e.g. `X-Tenant-Id`.
     * @return TestResponse
     */
    private function sync(?string $cursor = null, array $extra = []): TestResponse
    {
        $this->flushApiRoute('api.v1.tasks.sync');

        // ⚠️ SANCTUM CACHES THE RESOLVED USER ON THE GUARD, and one application
        // serves every request in a test method — so a second sync as a
        // different person answers as the first one. This was found in
        // `ApiNotesAndAttachmentsTest` as a leak that was not a leak, and the
        // fix lived in one of the four copies of this method.
        $this->app['auth']->forgetGuards();

        return $this->getJson(
            '/api/v1/tasks/sync' . ($cursor !== null ? '?cursor=' . urlencode($cursor) : ''),
            $this->headers($extra)
        );
    }

    /**
     * Drop a route's cached controller instance. See the class docblock.
     *
     * @param string $name
     * @return void
     */
    private function flushApiRoute(string $name): void
    {
        Route::getRoutes()->getByName($name)?->flushController();
    }
}
