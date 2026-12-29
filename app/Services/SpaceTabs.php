<?php

namespace App\Services;

use Illuminate\Support\Facades\DB;
use Throwable;

/**
 * Which screens one board offers, and in what order.
 *
 * {@see ViewPreference} answers "where was this reader last"; {@see ViewState}
 * answers "what did they have on screen"; {@see TaskSavedViewService} answers
 * "give me the arrangement I named". All three are the READER's. This one is
 * the BOARD's: an owner decides which tabs everybody who reads this board is
 * offered, and it changes what a colleague sees without touching a task.
 *
 * ⚠️ THREE TABS CANNOT BE REMOVED, AND THERE IS NO CONTROL THAT WOULD. Board,
 * List and Calendar are the ways of reading work that need nothing OF the work:
 * a board with no dates on anything still has a board and a list, and an empty
 * calendar is a true statement about it. They are a FLOOR, not a default — a
 * settings screen offering a switch that cannot be flipped is worse than no
 * switch, because it invites exactly the support question it exists to prevent.
 * {@see self::set()} refuses a payload that names one.
 *
 * ⚠️ READS NEVER THROW, WRITES DO, and that is not an inconsistency — it is the
 * split {@see ViewPreference}, {@see ViewState} and {@see TaskSavedViewService}
 * all make, for the same reason. A read happens while a board is being
 * rendered, and an instance that has not run this migration yet must draw all
 * of its tabs rather than 500. A write is somebody pressing Save and waiting to
 * be told whether it worked; swallowing that leaves them pressing it again.
 *
 * ⚠️ AND A FAILED READ FALLS BACK TO **EVERYTHING ON**, never to the floor.
 * The failure mode of this service is a tab that should be hidden being shown,
 * which is the product as it was last week. The other direction — a database
 * hiccup taking Notes off every board in the workspace — is a feature
 * disappearing for a reason nobody can see.
 *
 * @see dev-docs/2026-09-02-pijuapp-gantt-and-per-board-views.md
 * @package App\Services
 */
class SpaceTabs
{
    /**
     * The three that are always on, in the order they are always drawn.
     *
     * ⚠️ NOT ROWS IN THE TABLE. See the class note: a row for `board` would be
     * a row somebody could delete.
     */
    public const FLOOR = ['board', 'list', 'calendar'];

    /**
     * The tabs a board may turn off, in the order a board that has never been
     * configured draws them.
     *
     * ⚠️ THE SAME ORDER AND THE SAME KEYS AS `app.partials.view-switch`,
     * which is the one place a tab's icon and label are written. A key here
     * that the switcher has never heard of hides nothing; a key there that is
     * missing here can never be turned off.
     */
    public const OPTIONAL = ['timeline', 'notes', 'files', 'activity'];

    /**
     * What a board nobody has configured shows.
     *
     * ⚠️ EVERYTHING, AND A NEW TAB JOINS THIS LIST THE DAY IT SHIPS. Defaulting
     * a new view OFF means it is invisible until each board's owner goes
     * looking for a setting they do not know exists.
     */
    public const DEFAULTS = self::OPTIONAL;

    /**
     * Where a reader whose tab has gone is sent.
     *
     * The first of the floor, so this is always somewhere a board can go.
     */
    public const FALLBACK = 'board';

    /**
     * The row that means "configured, and the answer is none of them".
     *
     * ⚠️ NOT IN self::OPTIONAL, deliberately — see {@see self::set()}. It is
     * short enough for the column and shaped so it can never collide with a
     * real tab key.
     */
    public const TOMBSTONE = '-none-';

    /**
     * Every tab, in the order the switcher draws it: `[icon, translation key]`.
     *
     * ⚠️ THE VOCABULARY'S HOME, AND IT MOVED HERE FROM THE SWITCHER. It was a
     * literal in `app.partials.view-switch`, which was fine while the strip
     * was the only thing that drew a tab — and stopped being fine the moment a
     * settings screen had to offer the same four by name. A second literal is
     * how a glyph changed in one place and not the other; the switcher's own
     * note has said so about `$viewTabsWithout` since before there was a
     * setting to drive it. `app.partials.saved-views` still keeps a copy of
     * four of these, and says it does.
     *
     * ⚠️ THE ORDER OF THIS ARRAY IS THE ORDER ON SCREEN. The three ways of
     * reading the WORK first; then the Timeline, which is a fourth; then what
     * the board KNOWS; then what it HOLDS; then, last of all, what was DONE to
     * it — the only one in the past tense, and the question you ask after the
     * others rather than instead of them.
     *
     * ⚠️ THERE IS NO SEPARATE `gantt` KEY, AND THERE WAS ONE FOR TWO DAYS. The
     * design shipped Timeline and Gantt as two tabs over one chart — until the
     * Gantt's columns became foldable, and a folded Gantt turned out to be the
     * Timeline. What actually differed was two LAYERS the browser can add and
     * remove without asking the server: the board's columns, and the dependency
     * arrows. That is one view at two detail levels, not two views, and the
     * switch for it lives on the chart's own toolbar.
     */
    public const CATALOGUE = [
        'board' => ['fa-table-columns', 'app.board'],
        'list' => ['fa-list', 'app.list'],
        'calendar' => ['fa-calendar-days', 'app.calendar'],
        'timeline' => ['fa-chart-gantt', 'app.timeline_view'],
        'notes' => ['fa-note-sticky', 'app.notes_view'],
        'files' => ['fa-paperclip', 'app.files_view'],
        'activity' => ['fa-wave-square', 'app.activity'],
    ];

    /**
     * The `?view=` tabs that answer an Inertia visit rather than a full Blade
     * load — read by {@see \App\Services\ActivityScreen::tabs()}
     * (`app.partials.view-switch`'s successor) for each tab's own `inertia`
     * flag.
     *
     * ⚠️ NEVER READ THROUGH `Chrome::isReact()`. That helper matches by URL
     * PREFIX and drops the query string entirely, so it cannot tell
     * `?view=board` from `?view=activity` on the same `/spaces/{id}` path —
     * every tab would answer the same flag the day `/spaces` itself joins
     * `Chrome::REACT` (dev-docs/2026-09-06-pijuapp-work-surfaces.md §3.7,
     * page 5), which is the whole reason this set exists apart from that one.
     * Page 4 adds `files` here; page 7 adds `notes`. THE BOARD FLIP adds the
     * remaining four — and that is when the warning above stops being
     * hypothetical: `Chrome::isReact()` now answers TRUE for a bare board
     * path, so a strip built from it really would light every tab, `trash`
     * included, off one clause nobody touched here.
     *
     * ⚠️ `board`, `list`, `calendar` AND `timeline` JOIN TOGETHER, NEVER ONE
     * AT A TIME. They were the last four Blade views on a board and they
     * crossed in one commit for the reason `Chrome::isReact()`'s own docblock
     * states: a tab whose `inertia` is true while its view still answers Blade
     * makes `@inertiajs/core` open `#inertia-error-dialog` on the non-Inertia
     * 200 instead of falling back to a document load.
     *
     * ⚠️ AND THIS IS STILL NOT `array_keys(self::CATALOGUE)`, though the two
     * now hold the same seven keys. A tab added to the catalogue tomorrow gets
     * a Blade view before it gets a React one, and deriving this from that
     * would light it up on the day it is DRAWN rather than on the day it
     * crosses — the same accident, arriving by a tidier route.
     *
     * ⚠️ `?view=trash` IS DELIBERATELY ABSENT, and not only from this list —
     * it is not in {@see self::CATALOGUE} either. It has answered Inertia
     * since Phase 2 without ever being one of the seven view-switch tabs, so
     * there is no tab whose flag it could be; adding it here would name a tab
     * the switcher does not draw.
     *
     * @var list<string>
     */
    public const REACT_VIEWS = ['activity', 'files', 'notes', 'board', 'list', 'calendar', 'timeline'];

    /**
     * The optional tabs this board offers, in the order it draws them.
     *
     * ⚠️ THE OPTIONAL ONES ALONE. The floor is not in the table and is not in
     * this answer either; callers that want the whole strip use
     * {@see self::hiddenFor()} against the switcher, which draws the floor
     * itself. Returning all seven here would mean every caller had to remember
     * which three could never be absent.
     *
     * @param int $spaceId
     * @return array<int, string> A subset of self::OPTIONAL, ordered.
     */
    public function forSpace(int $spaceId): array
    {
        if ($spaceId < 1) {
            return self::DEFAULTS;
        }

        try {
            $rows = DB::table('space_tabs')
                ->where('space_id', $spaceId)
                ->orderBy('position')
                ->orderBy('id')
                ->pluck('tab')
                ->all();
        } catch (Throwable $e) {
            // See the class note: a read that fails shows everything.
            return self::DEFAULTS;
        }

        // ⚠️ NO ROWS IS NOT AN EMPTY BOARD. A board nobody has configured has
        // nothing here, and that means the defaults — a board configured down
        // to nothing has... also nothing. Which is why {@see self::set()}
        // never writes an empty set as an absence: it writes a tombstone.
        if ($rows === []) {
            return self::DEFAULTS;
        }

        // Anything the table holds that the product no longer draws is dropped
        // rather than passed on. A tab removed from the product leaves its rows
        // behind, and a key nothing has an icon for would render a blank tab.
        $kept = array_values(array_filter(
            $rows,
            static fn ($tab): bool => is_string($tab) && in_array($tab, self::OPTIONAL, true)
        ));

        // A board whose every configured tab has since been retired is a board
        // with a tombstone and nothing else. That is still "the owner turned
        // them all off", not "nobody has been here".
        return $kept;
    }

    /**
     * The optional tabs this board does NOT offer.
     *
     * ⚠️ THIS IS WHAT `app.partials.view-switch` TAKES. Its `$viewTabsWithout`
     * is a list of what to LEAVE OUT rather than a list of what to draw, and
     * the partial's own note says why: a caller handing over the tabs it wants
     * restates every icon and every translation key, and then keeps the old
     * glyph when somebody changes one. A caller says only what is DIFFERENT.
     *
     * ⚠️ TWO METHODS, NOT ONE WITH AN ARGUMENT THAT CANCELS THE OTHER. The
     * board page reads `forSpace()` at the top of the request for its gate and
     * would pay a second query asking again — so it wants the derivation
     * without the read, which is {@see self::hiddenIn()}. Spelled as one method
     * taking an optional second argument, the first one is DEAD whenever the
     * second is given: a reader has to trace inside to learn that, and a caller
     * passing one board's id with another board's tabs gets a plausible answer
     * and no complaint. The names say which is which.
     *
     * @param int $spaceId
     * @return array<int, string>
     */
    public function hiddenFor(int $spaceId): array
    {
        return self::hiddenIn($this->forSpace($spaceId));
    }

    /**
     * The same answer, from tabs the caller has already resolved.
     *
     * ⚠️ STATIC, BECAUSE IT ASKS NOTHING. It is the one line of arithmetic that
     * turns "what this board offers" into "what the switcher must leave out",
     * and having it in one place is the whole point — the board page open-coded
     * it inline for a while, which is where a change to the floor would have
     * had to be made twice.
     *
     * @param array<int, string> $tabs What {@see self::forSpace()} said.
     * @return array<int, string>
     */
    public static function hiddenIn(array $tabs): array
    {
        return array_values(array_diff(self::OPTIONAL, $tabs));
    }

    /**
     * Whether a board offers a screen at all.
     *
     * ⚠️ TRUE FOR ANYTHING THAT IS NOT AN OPTIONAL TAB, which is deliberate and
     * is what keeps this from becoming a second access check. `trash` is not a
     * tab, `board` is a floor, `?view=nonsense` is nobody's business here —
     * this answers ONE question, "has the owner turned this off", and the
     * caller's existing rules answer the rest.
     *
     * @param array<int, string> $tabs What {@see self::forSpace()} said.
     * @param string|null $view
     * @return bool
     */
    public static function allows(array $tabs, ?string $view): bool
    {
        if (!is_string($view) || !in_array($view, self::OPTIONAL, true)) {
            return true;
        }

        return in_array($view, $tabs, true);
    }

    /**
     * The view to render, given what this board offers.
     *
     * ⚠️ THE STORED PREFERENCE IS NARROWED ON READ AND **NEVER REWRITTEN**. A
     * reader who worked in the Timeline, on a board whose owner then turned it
     * off, must land on the board — and must be back in the Timeline the moment
     * it is turned on again. "Correcting" the row on read destroys the only
     * record of where they were, and does it silently, on a request they made
     * to look at something else.
     *
     * @param array<int, string> $tabs What {@see self::forSpace()} said.
     * @param string|null $wanted
     * @param string $fallback
     * @return string
     */
    public static function narrow(array $tabs, ?string $wanted, string $fallback = self::FALLBACK): string
    {
        if (is_string($wanted) && self::allows($tabs, $wanted)) {
            return $wanted;
        }

        return $fallback;
    }

    /**
     * Replace this board's set of optional tabs.
     *
     * ⚠️ THE WHOLE SET, NOT A TOGGLE. The order is part of the answer, so a
     * per-tab endpoint would need a reorder endpoint beside it and the two
     * would race — a reader dragging Files above Notes while a colleague turns
     * Notes off leaves a position nothing occupies. One payload, one
     * transaction, one `position` run.
     *
     * ⚠️ AND IT THROWS. See the class note.
     *
     * @param int $spaceId
     * @param array<int, string> $tabs The optional tabs to offer, in order.
     * @param int|null $actorId
     * @return array<int, string> What was actually written.
     */
    public function set(int $spaceId, array $tabs, ?int $actorId = null): array
    {
        // ⚠️ THE FLOOR IS SILENTLY DROPPED RATHER THAN REFUSED. A payload
        // naming `board` is not an attack and not a mistake worth a 422 — it is
        // a browser that sent the whole strip. What must never happen is a row
        // for one of the three, which is what this line is for.
        $wanted = array_values(array_unique(array_filter(
            $tabs,
            static fn ($tab): bool => is_string($tab) && in_array($tab, self::OPTIONAL, true)
        )));

        // Written in the product's own order rather than the browser's, so the
        // strip cannot be re-ordered by a payload until there is a control that
        // means to. {@see dev-docs/…-gantt-and-per-board-views.md §3} — the
        // column is here for that control; nothing writes an arbitrary order
        // yet, and a set that did would be indistinguishable from a bug.
        $ordered = array_values(array_filter(
            self::OPTIONAL,
            static fn (string $tab): bool => in_array($tab, $wanted, true)
        ));

        DB::transaction(function () use ($spaceId, $ordered, $actorId): void {
            DB::table('space_tabs')->where('space_id', $spaceId)->delete();

            $now = now();
            $rows = [];

            foreach ($ordered as $position => $tab) {
                $rows[] = [
                    'space_id' => $spaceId,
                    'tab' => $tab,
                    'position' => $position,
                    'created_at' => $now,
                    'updated_at' => $now,
                    'updated_by' => $actorId,
                ];
            }

            // ⚠️ THE TOMBSTONE. An owner who turns every optional tab off
            // leaves no rows, and no rows is what a board nobody has touched
            // looks like — so the board would come back with all four on and
            // the setting would read as not saving. This row says "configured,
            // to nothing": it is not in OPTIONAL, so forSpace() filters it out
            // of the answer while its PRESENCE keeps the answer from being the
            // defaults.
            if ($rows === []) {
                $rows[] = [
                    'space_id' => $spaceId,
                    'tab' => self::TOMBSTONE,
                    'position' => 0,
                    'created_at' => $now,
                    'updated_at' => $now,
                    'updated_by' => $actorId,
                ];
            }

            // No tenant_id: the column DEFAULTS to the active tenant and the
            // INSERT policy refuses anything else. See Rls::protect().
            DB::table('space_tabs')->insert($rows);
        });

        return $ordered;
    }

    /**
     * ⚠️ THERE IS DELIBERATELY NO `forgetSpace()` HERE, and the four preference
     * services beside this one all have one.
     *
     * {@see ViewPreference}, {@see ViewState}, {@see ColumnPreference} and
     * {@see TaskSavedViewService} are swept by `TaskSpaceService` on a SOFT
     * delete, because they are the READER's — where they were, what they had
     * filtered, how they had the columns — and a board coming back out of the
     * bin must not come back narrowed by a filter somebody set a month ago.
     *
     * This is the board's own SHAPE, like its sections and its labels, so a
     * restored board comes back offering the tabs it offered. It is swept on
     * the hard purge alone, through `TaskPurgeService::SPACE_CHILD_TABLES`,
     * where its sections and labels are swept from.
     */
}
