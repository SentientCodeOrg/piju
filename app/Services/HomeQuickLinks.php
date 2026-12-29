<?php

namespace App\Services;

use App\Models\SavedView;
use Throwable;

/**
 * Everywhere the front page's quick-link bar can send a reader.
 *
 * The bar answers a question the two lists above it cannot: they are capped and
 * in date order, and "what else is on that Thursday", "where does this land in
 * my week" and "show me the lot as a list" are windows, not rows. Those windows
 * are all on My tasks, behind a view switcher and a mode picker — three presses
 * from the screen the product opens on.
 *
 * ⚠️ THIS CLASS IS THE ALLOW-LIST, and that is its first job, not its second.
 * A link's key is stored in a text column and posted back by the browser, and
 * the view turns it into an `href`; a key this catalogue does not know is
 * dropped by {@see HomeLinkPreference} on the way in AND on the way out, so
 * nothing of a reader's choosing ever reaches the markup. The `href` is built
 * HERE, from a literal, and never from anything posted.
 *
 * ⚠️ EVERY DESTINATION IS `/tasks/mine`, WHICH IS NOT AN ACCIDENT. The product's
 * left rail already carries Search, Spaces, Stats and Trash on every page, so a
 * pill for one of those would be a second door into a room the reader is
 * standing outside of. What the rail cannot say is WHICH My tasks — it has one
 * entry, and it lands on whichever view that reader was in last.
 *
 * ⚠️ AND NO LINK CARRIES A FILTER. `?view=list` says the view and nothing else,
 * so {@see ViewState::resolve()} restores whatever this reader last had in the
 * list — their grouping, their filters, their order. A link that reset those
 * would be a link that quietly undid an arrangement every time it was pressed.
 * The one exception is a saved view, whose whole point is to carry a state.
 *
 * @package App\Services
 */
class HomeQuickLinks
{
    /**
     * The page every quick link opens.
     *
     * ⚠️ A LITERAL, NOT `route()`. The route is named `app.mine` and resolves
     * to exactly this, but a saved view's href is this path plus a query string
     * built by ViewState, and threading a generator through that for one
     * constant path buys nothing.
     */
    private const BASE = '/mine';

    /**
     * How a saved view's key is spelled.
     *
     * ⚠️ THE COLON IS SAFE IN THE STORED STRING, which separates on commas and
     * marks with a leading `-`. It is also the reason a saved-view key can
     * never collide with one of the fixed keys below: none of those may contain
     * a colon, and this is the only prefix that does.
     */
    private const SAVED_PREFIX = 'saved:';

    /**
     * The fixed links, in the order the Customise panel offers them.
     *
     * Each is [icon, translation key, query string]. The query is appended to
     * BASE verbatim, so it is a literal in this file and nothing else.
     *
     * ⚠️ THE ORDER IS WIDEST WINDOW FIRST, then the two pages that are about
     * the reader's own board rather than about the work on it. It is the order
     * of the panel only: what is ON the bar and in what order is the reader's,
     * and lives in {@see HomeLinkPreference}.
     *
     * ⚠️ `view=calendar` AND `cal=` TOGETHER ON ALL THREE CALENDAR ENTRIES.
     * Without the first a bare /tasks/mine resolves through the reader's stored
     * view and can land on the board; without the second the calendar opens in
     * whichever mode they last chose, so the link would be a coin toss between
     * three windows. Neither WRITES that preference — the mode picker's own
     * entries do, via calendar-view.js — which is deliberate: a quick link that
     * silently re-set somebody's default calendar would be a preference change
     * nobody asked for.
     *
     * ⚠️ AND NEITHER `notes` NOR `files` IS ONE OF ViewPreference::VIEWS. They
     * are handled before the view is resolved at all, at the top of
     * {@see MyTasksController::mine()}, which is why they can ride the same
     * parameter without ever becoming the view a bare URL comes back to.
     */
    private const CATALOGUE = [
        'agenda' => ['fa-calendar-day', 'app.home_link_agenda', 'view=calendar&cal=day'],
        'week' => ['fa-calendar-week', 'app.home_link_week', 'view=calendar&cal=week'],
        'month' => ['fa-calendar-days', 'app.home_link_month', 'view=calendar&cal=month'],
        'list' => ['fa-list-ul', 'app.home_link_list', 'view=list'],
        'board' => ['fa-table-columns', 'app.home_link_board', 'view=board'],
        'timeline' => ['fa-chart-gantt', 'app.home_link_timeline', 'view=timeline'],
        'notes' => ['fa-note-sticky', 'app.home_link_notes', 'view=notes'],
        'files' => ['fa-paperclip', 'app.home_link_files', 'view=files'],
    ];

    /**
     * Every link this reader could have, keyed by the key that is stored.
     *
     * ⚠️ THE SAVED VIEWS ARE PER READER, so this catalogue is too — which is
     * what makes a deleted saved view leave the bar on its own. HomeLinkPreference
     * drops any key its catalogue does not hold, so the stale `saved:14` in a
     * stored string simply stops drawing; there is no tidying pass and nothing
     * to schedule.
     *
     * ⚠️ AND A SAVED VIEW IS NEVER STOCK. A reader with nine of them must not
     * find nine pills on their bar; the panel offers them and a press is what
     * puts one on. {@see HomeLinkPreference::STOCK}.
     *
     * @param int $personalSpaceId This reader's own board — the id My tasks
     *        keys every one of its preferences on.
     * @param int $adminId
     * @return array<string, array{icon: string, label: string, href: string, saved: bool}>
     */
    public function forAdmin(int $personalSpaceId, int $adminId): array
    {
        $catalogue = [];

        foreach (self::CATALOGUE as $key => $entry) {
            $catalogue[$key] = [
                'icon' => $entry[0],
                'label' => __($entry[1]),
                'href' => self::BASE . '?' . $entry[2],
                'saved' => false,
            ];
        }

        foreach ($this->savedViews($personalSpaceId, $adminId) as $saved) {
            $catalogue[self::SAVED_PREFIX . (int) $saved->id] = [
                'icon' => 'fa-bookmark',
                // ⚠️ THE READER'S OWN WORDS, and the one label here that is not
                // a translation. Blade escapes it at the point of drawing, the
                // same as the saved-view picker does.
                'label' => (string) $saved->name,
                'href' => self::savedHref($saved),
                'saved' => true,
            ];
        }

        return $catalogue;
    }

    /**
     * This reader's named arrangements of My tasks.
     *
     * ⚠️ NEVER THROWS. The bar is a convenience and the saved-view table is one
     * the product can run without; a query that fails leaves the fixed links,
     * which is a bar with something on it rather than a page with an error.
     *
     * @param int $personalSpaceId
     * @param int $adminId
     * @return iterable<SavedView>
     */
    private function savedViews(int $personalSpaceId, int $adminId): iterable
    {
        try {
            return app(TaskSavedViewService::class)->forMine($personalSpaceId, $adminId);
        } catch (Throwable $e) {
            return [];
        }
    }

    /**
     * Where one saved view's pill points.
     *
     * ⚠️ THE SAME URL THE SAVED-VIEW PICKER BUILDS, by the same call — see
     * tasks/partials/saved-views.blade.php. Two spellings of "open this saved
     * view" is how the pill and the picker come to open different screens under
     * the same name.
     *
     * ⚠️ `scope` IS DROPPED WHEN IT IS THE DEFAULT, because ViewState::query()
     * filters empties and `?scope=all` is what a My tasks URL means when it says
     * nothing at all.
     *
     * @param SavedView $saved
     * @return string
     */
    private static function savedHref(SavedView $saved): string
    {
        return self::BASE . ViewState::query(
            [
                'view' => (string) $saved->view,
                'scope' => $saved->scope !== null && $saved->scope !== MyTaskQuery::SCOPE_ALL
                    ? (string) $saved->scope
                    : null,
            ]
            + ViewState::parameters((string) $saved->state)
        );
    }
}
