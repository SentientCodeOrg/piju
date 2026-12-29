<?php

namespace App\Services;

use Illuminate\Support\Facades\DB;
use Throwable;

/**
 * What one reader last had on screen in one view of one board.
 *
 * The filters, the order and the grouping were query-string state and nothing
 * else, and every link out of the page merged all three — so an order chosen in
 * the list followed the reader onto the calendar, a filter set on the board was
 * still narrowing the timeline a click later, and none of it survived leaving
 * the board at all. This class is the storage that lets the view switcher stop
 * carrying them: each view keeps its own answer, and a bare board URL restores
 * whichever the reader left behind.
 *
 * ⚠️ THE URL IS STILL THE WHOLE TRUTH, and that property is load-bearing here.
 * A request that NAMES any of these parameters gets exactly what it names — a
 * link pasted into a chat renders what the sender saw, on somebody else's
 * account, with their own remembered state untouched on screen. Storage answers
 * only for a request that named none. {@see self::isExplicit()}.
 *
 * ⚠️ ALL OR NOTHING, not one group at a time. A request naming `?sort=due` is
 * taken to mean "and no filters", because every control on this toolbar already
 * emits the WHOLE state: the sort links carry the filters, the filter form
 * carries the order, the search box carries both. Restoring filters onto a URL
 * that deliberately dropped them would make the toolbar unable to remove one.
 * The single control that emits no state is the view switcher, which is the
 * whole point.
 *
 * ⚠️ AND THAT IS WHY {@see self::RESET} EXISTS. Clearing every filter on a
 * board with no order and no grouping leaves nothing to put in the URL, and a
 * URL naming nothing is the one that means "restore" — so Clear would be undone
 * by its own page load. The clear affordance carries `?reset=1` to say the
 * empty state out loud. It is not read as a filter by anything and never
 * reaches storage.
 *
 * ⚠️ THE SEARCH IS IN HERE, unlike most tools. It is a filter everywhere else
 * in this product — same `q`, counted on the filter button, cleared by the
 * panel's Clear — and leaving it out would be a fourteenth filter that behaves
 * unlike the other thirteen. Remembering a search is only safe because the box
 * stays open while one is on (see app.partials.search-box): the reader can
 * always see the words narrowing the board.
 *
 * ⚠️ NEVER THROWS, and never blocks a page. Remembered state is a convenience:
 * an instance whose table has not been migrated yet, or a write that loses a
 * race, must fall back to an unfiltered board rather than take it down. Every
 * call here is wrapped for that reason — the same rule {@see ViewPreference}
 * and {@see ColumnPreference} follow.
 *
 * @package App\Services
 */
class ViewState
{
    /**
     * The parameters this class owns, and the only ones it ever stores.
     *
     * ⚠️ THE FILTER HALF IS SpaceFilters' OWN VOCABULARY — the keys
     * {@see SpaceFilters::toArray()} writes — and is stated again here because
     * this class must answer "did the request name any of these?" before a
     * SpaceFilters exists to ask. A key added there and not here is a filter
     * that is silently never remembered; TasksViewStateTest pins the two lists
     * against each other so that cannot go unnoticed.
     *
     * ⚠️ WHAT IS DELIBERATELY ABSENT: `view` (it is the key, not the state),
     * the calendar's window (`cal`, `day`, `week`, `month` — CalendarPreference
     * owns the mode, and which week you were reading is not a configuration),
     * and self::RESET.
     *
     * @var array<int, string>
     */
    public const PARAMS = [
        'assignee',
        'creator',
        'priority',
        'kind',
        'label',
        'q',
        'done',
        'due',
        'created',
        'modified',
        'completed',
        'space',
        'workspace',
        'field',
        'fvop',
        'fv',
        'pinned',
        'held',
        'sort',
        'group',
    ];

    /**
     * The parameter that says "this URL means the empty state".
     *
     * Carried by the filter panel's Clear, and by nothing else. See the note at
     * the head of this class for why an empty URL could not say it.
     */
    public const RESET = 'reset';

    /**
     * A query string for a state somebody has just chosen, leading '?' and all.
     *
     * ⚠️ THE ONE PLACE THE EMPTY STATE IS SPELLED. Every control on the toolbar
     * builds "here is the whole state, after my change" — the chips, the order
     * menu, the grouping menu, the panel's Clear — and every one of them can
     * arrive at nothing left: the last chip turned off on a board with no order.
     * Nothing is the URL that means "remind me", so each of those controls would
     * be undone by its own page load. This says the empty state out loud
     * instead. {@see self::RESET}.
     *
     * ⚠️ "NO STATE LEFT", NOT "NO PARAMETERS LEFT", and the difference is the
     * whole bug this guards. Clearing the filters on an unsorted LIST leaves
     * `?view=list` — one parameter, so a check for emptiness is satisfied and
     * says nothing — but `view` is not state, so ViewState reads that URL as
     * naming none and hands the filters straight back. The test for it is
     * {@see self::isExplicit()}, which is the same question the resolver asks.
     *
     * @param array<string, string|int|null> $params Nulls and '' are dropped.
     * @return string
     */
    public static function query(array $params): string
    {
        $params = array_filter(
            $params,
            static fn ($value): bool => $value !== null && $value !== ''
        );

        if (!self::isExplicit($params)) {
            $params[self::RESET] = 1;
        }

        return '?' . http_build_query($params);
    }

    /**
     * Did this request say what it wants, or is it asking to be reminded?
     *
     * ⚠️ PRESENCE, NOT VALUE. `?assignee=` with nothing after it is a reader
     * choosing "Anyone" from the panel, which is a state — SpaceFilters reads
     * it as no assignee filter, and storing that is right. Testing the value
     * would make the empty option unable to clear anything.
     *
     * @param array<string, mixed> $query Typically $request->query().
     * @return bool
     */
    public static function isExplicit(array $query): bool
    {
        if (array_key_exists(self::RESET, $query)) {
            return true;
        }

        foreach (self::PARAMS as $param) {
            if (array_key_exists($param, $query)) {
                return true;
            }
        }

        return false;
    }

    /**
     * The parameters to read this page from.
     *
     * Hand it the raw query. It answers with the query itself when the reader
     * said what they wanted, and with what they last had in this view when they
     * did not.
     *
     * ⚠️ WHATEVER IS NOT ONE OF self::PARAMS SURVIVES EITHER WAY. The calendar's
     * window rides in the same query string, and a reader stepping to next week
     * names no filter — so the restored state has to be merged UNDER what the
     * request carries, not swapped for it, or the step would land back on today.
     *
     * @param int $adminId
     * @param int $spaceId
     * @param string $view One of ViewPreference::VIEWS.
     * @param array<string, mixed> $query Typically $request->query().
     * @return array<string, mixed> Ready for SpaceFilters::from() and friends.
     */
    public function resolve(int $adminId, int $spaceId, string $view, array $query): array
    {
        if (self::isExplicit($query)) {
            return $query;
        }

        return $query + $this->stored($adminId, $spaceId, $view);
    }

    /**
     * Remember what is on screen, as the whole state of this one view.
     *
     * ⚠️ THE WHOLE STATE, EVERY TIME, and an empty one is a real answer — the
     * rule {@see ColumnPreference::remember()} and {@see BoardPreference} both
     * follow. There is no shape a call can take that means "leave what is
     * stored": a reader who cleared every filter has said something, and a
     * partial write could not tell that apart from a reader who mentioned
     * nothing.
     *
     * @param int $adminId
     * @param int $spaceId
     * @param string $view One of ViewPreference::VIEWS.
     * @param array<string, mixed> $query Typically $request->query(). Anything
     *        outside self::PARAMS is dropped.
     * @return void
     */
    public function remember(int $adminId, int $spaceId, string $view, array $query): void
    {
        if ($spaceId < 1 || !in_array($view, ViewPreference::VIEWS, true)) {
            return;
        }

        try {
            DB::table('view_states')->updateOrInsert(
                ['user_id' => $adminId, 'space_id' => $spaceId, 'view' => $view],
                ['state' => self::canonical($query), 'updated_at' => now()]
            );
        } catch (Throwable $e) {
            // A remembered board nobody could save is one nobody notices.
            // Losing the page over it would be the actual failure.
        }
    }

    /**
     * Drop every row pointing at a space that is gone.
     *
     * ⚠️ THE FOREIGN KEY ALREADY DOES THIS on any instance where it exists, and
     * this is here for the one where it does not: the migration only states the
     * key `if (Schema::hasTable('spaces'))`, and a purge that runs raw
     * deletes rather than an Eloquent delete would not fire it either. Cheap,
     * idempotent, and it means the caller never has to know which case it is
     * in — the same call TaskSpaceService already makes for the other two
     * preference tables.
     *
     * @param int $spaceId
     * @return void
     */
    public function forgetSpace(int $spaceId): void
    {
        if ($spaceId < 1) {
            return;
        }

        try {
            DB::table('view_states')->where('space_id', $spaceId)->delete();
        } catch (Throwable $e) {
            // Same reasoning as above.
        }
    }

    /**
     * What is stored for this view, as parameters.
     *
     * @param int $adminId
     * @param int $spaceId
     * @param string $view
     * @return array<string, mixed>
     */
    private function stored(int $adminId, int $spaceId, string $view): array
    {
        if ($spaceId < 1) {
            return [];
        }

        try {
            $state = DB::table('view_states')
                ->where('user_id', $adminId)
                ->where('space_id', $spaceId)
                ->where('view', $view)
                ->value('state');
        } catch (Throwable $e) {
            return [];
        }

        return is_string($state) ? self::parameters($state) : [];
    }

    /**
     * One stored state, as the parameters a page can be read from.
     *
     * ⚠️ FILTERED ON THE WAY OUT AS WELL AS ON THE WAY IN. A row written by an
     * older version of this class, by a saved view, or by hand, must not be
     * able to put a parameter this class does not own into the page's query —
     * `?view=` in particular, which would send a reader to a view they did not
     * ask for. The saved views store the same spelling and are read back
     * through here for exactly that reason.
     *
     * @param string $state A query string, as {@see self::canonical()} writes one.
     * @return array<string, mixed>
     */
    public static function parameters(string $state): array
    {
        if ($state === '') {
            return [];
        }

        $parsed = [];
        parse_str($state, $parsed);

        return array_intersect_key($parsed, array_flip(self::PARAMS));
    }

    /**
     * One state, spelled the same way every time.
     *
     * ⚠️ SORTED BY KEY, so the same board stored twice is the same string. It
     * costs nothing and it makes the column readable in a database client and
     * comparable in a test, rather than ordered by whichever control the reader
     * happened to touch last.
     *
     * ⚠️ EMPTY VALUES DROPPED, not stored. `?assignee=` and no `assignee` at all
     * are the same board — SpaceFilters reads both as no filter — and keeping
     * the first would spend the column on nothing and make two identical boards
     * compare unequal.
     *
     * @param array<string, mixed> $query
     * @return string A query string, possibly empty.
     */
    public static function canonical(array $query): string
    {
        $state = array_filter(
            array_intersect_key($query, array_flip(self::PARAMS)),
            // ⚠️ SCALARS ONLY. `?sort[]=due` makes the value an array, which
            // http_build_query() would happily nest into `sort%5B0%5D=due` —
            // a string that parses back into something no reader can produce
            // and that every ::from() would then have to defend against.
            static fn ($value): bool => (is_string($value) || is_int($value)) && (string) $value !== ''
        );

        ksort($state);

        return http_build_query($state);
    }
}
