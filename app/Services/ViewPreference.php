<?php

namespace App\Services;

use Illuminate\Support\Facades\DB;
use Throwable;

/**
 * Which view of a space an admin gets when they arrive with no `?view=`.
 *
 * A space opened on the board every time, for everybody. Anyone whose work
 * lives in the list or the calendar re-chose it on every single visit, and the
 * choice they had just made was forgotten the moment they clicked a task.
 *
 * Two levels, in this order:
 *  1. what this admin last chose IN THIS SPACE, then
 *  2. what they last chose ANYWHERE — so picking the list once makes every new
 *     space open in the list, which is what "my default view" means to a
 *     reader.
 *
 * ⚠️ `space_id = 0` is the second of those, and is not a space. See the
 * migration for why a nullable column could not do the job.
 *
 * ⚠️ NEVER THROWS, and never blocks a page. A preference is a convenience: an
 * instance whose table has not been migrated yet, or a write that loses a race,
 * must fall back to the board rather than take the space down. Every call here
 * is wrapped for that reason.
 *
 * @package App\Services
 */
class ViewPreference
{
    /** The `space_id` of a row that means "this admin, any space". */
    public const ANY_SPACE = 0;

    /**
     * What the space screen can actually render.
     *
     * ⚠️ THERE IS NO `gantt`, AND THERE WAS ONE FOR TWO DAYS — in development
     * and nowhere else. It shipped as a second tab over the same chart and
     * stopped being a view when its columns became foldable: a folded Gantt IS
     * the timeline, and what differed was two layers the browser adds and
     * removes without asking the server.
     *
     * ⚠️ AND NOTHING ALIASES IT. There was a read-time `gantt` => `timeline`
     * here for exactly as long as it took to decide the key had never left a
     * development machine; keeping a translation for a spelling nobody has ever
     * stored is a rule that outlives everyone who could say why it exists. The
     * migration rewrites the rows a development database does hold, which is a
     * data rename rather than compatibility — a stale `?view=gantt` now falls
     * through to wherever this reader last was, which is what every other
     * unknown view has always done.
     */
    public const VIEWS = ['board', 'list', 'calendar', 'timeline'];

    /**
     * What My tasks can render: {@see self::VIEWS} plus the Eisenhower matrix.
     *
     * ⚠️ NOT PART OF `VIEWS`, ON PURPOSE. `VIEWS` also gates `?view=` on a
     * space, `PublishedSpace::isKnownView()`, `PublishEditIntent` and
     * `publishViews`; the matrix triages one reader's own plate and exists
     * nowhere else. Only Mine reads, writes and resolves its view through this.
     */
    public const MINE_VIEWS = [...self::VIEWS, 'matrix'];

    /** Where a reader with no history at all lands. */
    public const FALLBACK = 'board';

    /**
     * The view to render.
     *
     * @param int $adminId
     * @param int $spaceId
     * @param mixed $requested The raw `?view=` value, if any.
     * @return string One of self::VIEWS.
     */
    public function resolve(int $adminId, int $spaceId, $requested = null): string
    {
        return self::requested($requested) ?? $this->stored($adminId, $spaceId);
    }

    /**
     * The view a request asked for out loud, if it asked for one at all.
     *
     * A `?view=` that is not a view is IGNORED rather than corrected: a stale
     * bookmark should land the reader where they usually work, not on a screen
     * chosen by their typo.
     *
     * ⚠️ SPLIT OUT OF resolve() so a page may have BOTH answers at once. The
     * view switcher has to know where a BARE url would land, which is the
     * stored answer alone — and asking resolve() for it a second time on a
     * request that names a view would query for nothing and get the wrong
     * answer anyway. {@see self::claimsBareUrl()}.
     *
     * @param mixed $requested The raw `?view=` value, if any.
     * @param string[] $views What the caller can render; Mine passes MINE_VIEWS.
     * @return string|null One of $views, or null.
     */
    public static function requested($requested, array $views = self::VIEWS): ?string
    {
        return is_string($requested) && in_array($requested, $views, true)
            ? $requested
            : null;
    }

    /**
     * What this admin last chose here, ignoring the request entirely.
     *
     * @param int $adminId
     * @param int $spaceId
     * @param string[] $views What the caller can render; Mine passes MINE_VIEWS.
     * @return string One of $views.
     */
    public function stored(int $adminId, int $spaceId, array $views = self::VIEWS): string
    {
        try {
            $stored = DB::table('view_preferences')
                ->where('user_id', $adminId)
                ->whereIn('space_id', [$spaceId, self::ANY_SPACE])
                // This space first, the admin-wide default second.
                ->orderByDesc('space_id')
                ->value('view');
        } catch (Throwable $e) {
            return self::FALLBACK;
        }

        return is_string($stored) && in_array($stored, $views, true)
            ? $stored
            : self::FALLBACK;
    }

    /**
     * Whether a bare space URL would answer with anything but the board.
     *
     * ⚠️ THIS IS WHY THE BOARD TAB WAS INERT. The switcher writes the board as
     * a BARE url, so an untouched board keeps the link people copy — but a bare
     * url does not mean "the board", it means "wherever this reader last was",
     * and this service is what answers it. A reader in the list therefore
     * pressed Board, went to a url that resolved straight back to the list, and
     * only the SECOND press worked: view-preference.js posts the new choice
     * fire-and-forget alongside the navigation, so the first press's GET is
     * answered from the OLD preference and the write lands behind it.
     *
     * ⚠️ AND IT IS NOT ENOUGH TO ASK STORAGE. That write is racing this very
     * page — on `?view=list` the row may still say `board` for a moment — so
     * what is ON SCREEN has to agree as well. Both halves are cheap and only
     * one of them can be stale at a time.
     *
     * @param string $stored What {@see self::stored()} has on file.
     * @param string $showing The view on screen, or '' on a page that draws
     *        none of the four — Notes and Files are tabs on this switcher but
     *        are deliberately never remembered, so there storage is the whole
     *        answer.
     * @param bool $hasSavedDefault Whether this reader has starred a view here;
     *        a starred view answers a bare url too. {@see TaskSavedViewService}.
     * @return bool True where the Board tab has to name itself.
     */
    public static function claimsBareUrl(string $stored, string $showing, bool $hasSavedDefault): bool
    {
        if ($hasSavedDefault || $stored !== self::FALLBACK) {
            return true;
        }

        return $showing !== '' && $showing !== self::FALLBACK;
    }

    /**
     * Remember a choice, for this space and as this admin's default.
     *
     * Both rows, always: the per-space row answers "where was I", and the
     * space_id=0 row answers "where do I usually work". Writing only the first
     * would mean a reader who has settled on the list still meets the board in
     * every space they open for the first time.
     *
     * @param int $adminId
     * @param int $spaceId The space, or self::ANY_SPACE for the default alone.
     * @param string $view
     * @param string[] $views What the caller can render; Mine passes MINE_VIEWS.
     * @return void
     */
    public function remember(int $adminId, int $spaceId, string $view, array $views = self::VIEWS): void
    {
        if (!in_array($view, $views, true)) {
            return;
        }

        $targets = $spaceId === self::ANY_SPACE ? [self::ANY_SPACE] : [$spaceId, self::ANY_SPACE];

        try {
            foreach ($targets as $target) {
                DB::table('view_preferences')->updateOrInsert(
                    ['user_id' => $adminId, 'space_id' => $target],
                    ['view' => $view, 'updated_at' => now()]
                );
            }
        } catch (Throwable $e) {
            // A preference nobody could save is a preference nobody notices.
            // Losing the page over it would be the actual failure.
        }
    }

    /**
     * Drop every preference pointing at a space that is gone.
     *
     * ⚠️ Called by TaskSpaceService, because there is no foreign key to do it:
     * `space_id` also holds 0, which references nothing. Missing this leaves
     * rows that resolve to a view for a space nobody can open — harmless, but
     * they accumulate for the life of the instance.
     *
     * @param int $spaceId
     * @return void
     */
    public function forgetSpace(int $spaceId): void
    {
        if ($spaceId === self::ANY_SPACE) {
            return;
        }

        try {
            DB::table('view_preferences')->where('space_id', $spaceId)->delete();
        } catch (Throwable $e) {
            // Same reasoning as above.
        }
    }
}
