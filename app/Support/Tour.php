<?php

namespace App\Support;

use App\Models\User;
use App\Services\TaskPreferences;
use Carbon\Carbon;

/**
 * The first-run walkthrough: who is still owed one, per surface.
 *
 * Seen means put away, by its last card, Skip or Escape: never finished only.
 * The web claims as it is left, so a reload halfway does not lose it; the desktop
 * claims just before drawing, because the answer is what tells it to draw. The
 * account menu starts it again on request.
 *
 * ⚠️ ONE KEY PER SURFACE: having seen the web's says nothing about the desktop,
 * which has a menu-bar icon and an offline mode of its own to introduce.
 *
 * The cards are `resources/js/web/tour/`, shared by the web and the desktop.
 *
 * @package App\Support
 */
final class Tour
{
    public const SURFACES = ['web', 'desktop'];

    /**
     * The day the web's walkthrough shipped. Accounts older than this already
     * know their way round and are not interrupted. The desktop needs no such
     * date: a device that already holds synced work says so itself
     * (`apps/desktop/src/chrome/firstTour.ts`).
     */
    public const WEB_SINCE = '2026-12-22';

    public static function waitingOnWeb(?User $user): bool
    {
        return $user !== null
            && $user->created_at !== null
            && $user->created_at->gte(Carbon::parse(self::WEB_SINCE))
            && !Demo::is($user)
            && app(TaskPreferences::class)->get((int) $user->id, self::key('web')) === null;
    }

    /** Mark this surface's walkthrough as shown; whether this was the first time. */
    public static function claim(User $user, string $surface): bool
    {
        // The demo is one login shared by everybody: "first time" means nothing there.
        if (Demo::is($user)) {
            return false;
        }

        $preferences = app(TaskPreferences::class);
        $first = $preferences->get((int) $user->id, self::key($surface)) === null;

        if ($first) {
            $preferences->put((int) $user->id, self::key($surface), 'seen');
        }

        return $first;
    }

    private static function key(string $surface): string
    {
        return 'tour_' . $surface;
    }
}
