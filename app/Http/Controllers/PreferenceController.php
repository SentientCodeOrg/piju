<?php

/**
 * Preference Controller
 *
 * The reader's own settings for this product. Nothing here is shared: a
 * preference row is about one admin and changes nothing anybody else can see.
 *
 * ⚠️ A POST, not a GET, even though it is written while following a link. CSRF
 * is globally disabled in this application, so a state-changing GET is a
 * one-click CSRF by construction — AGENTS.md forbids registering one, and
 * "it is only a preference" is not an exception anybody should have to
 * re-derive later. The view links stay ordinary links; the JavaScript posts
 * alongside them.
 *
 * @package App\Http\Controllers
 */

namespace App\Http\Controllers;

use App\Http\Controllers\Controller;
use App\Http\Controllers\Concerns\ResolvesTaskAccess;
use App\Http\Requests\Api\ProfileUpdateRequest;
use App\Services\Api\ProfileWrite;
use App\Services\BoardPreference;
use App\Services\CalendarPreference;
use App\Services\ColumnPreference;
use App\Services\HiddenLanes;
use App\Services\Mine\MineScreen;
use App\Services\TaskHistoryFilter;
use App\Services\TaskSpaceService;
use App\Services\ViewPreference;
use App\Services\ViewState;
use App\Support\Tenancy\Membership;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

class PreferenceController extends Controller
{
    use ResolvesTaskAccess;

    /**
     * @param ViewPreference $preferences
     * @param CalendarPreference $calendars
     * @param ColumnPreference $columns
     * @param BoardPreference $boards
     * @param ViewState $states
     */
    public function __construct(
        private readonly ViewPreference $preferences,
        private readonly CalendarPreference $calendars,
        private readonly ColumnPreference $columns,
        private readonly BoardPreference $boards,
        private readonly ViewState $states
    ) {
    }

    /**
     * Remember which view of a space this admin chose.
     *
     * POST /tasks/preferences/view
     *
     * ⚠️ Deliberately NOT gated on module edit rights. A view-only admin has
     * exactly as much right to open the calendar by default as anybody else,
     * and this writes nothing they could not already read.
     *
     * The space is checked all the same: an id nobody can see must not be
     * storable, or the table becomes a way to find out which spaces exist.
     * An unreadable space is stored as the admin's default only — the request
     * still succeeds, because failing it would tell the caller the same thing.
     *
     * ⚠️ Named remember(), not view(): the base Controller already has a
     * `view(string, array)` helper, and an incompatible override there is a
     * fatal error at class-load time rather than a failing test.
     *
     * @param Request $request
     * @return JsonResponse
     */
    public function remember(Request $request): JsonResponse
    {
        $view = (string) $request->input('view', '');
        $spaceId = (int) $request->input('space_id', ViewPreference::ANY_SPACE);

        // The matrix is My tasks' alone: only the reader's personal space may store it.
        $mine = in_array($spaceId, app(TaskSpaceService::class)->personalSpaceIds($this->adminId()), true);

        if ($spaceId !== ViewPreference::ANY_SPACE && !$this->access()->canView($spaceId, $this->adminId())) {
            $spaceId = ViewPreference::ANY_SPACE;
        }

        $this->preferences->remember($this->adminId(), $spaceId, $view, $mine ? ViewPreference::MINE_VIEWS : ViewPreference::VIEWS);

        return $this->ok();
    }

    /**
     * Remember what this admin last had on screen in one view of one board.
     *
     * POST /tasks/preferences/view-state
     *
     * ⚠️ Not gated on module edit rights, like every preference here and for
     * the same reason: how somebody narrows a board is not module data, and it
     * stores nothing they could not already see.
     *
     * ⚠️ THE WHOLE STATE, EVERY TIME — see ViewState::remember(). An empty
     * `state` is a reader who cleared their filters, which is a choice; there
     * is no shape a request can take that means "leave what is stored".
     *
     * The space is checked, unlike the view preference's, which stores an
     * unreadable id as the admin-wide default instead. There is no such default
     * here — a filter names a label or field belonging to one board — so an
     * unreadable space has nowhere to go and is simply not written. The request
     * still succeeds: failing it would tell the caller which spaces exist,
     * which is the thing the check is for.
     *
     * @param Request $request
     * @return JsonResponse
     */
    public function viewState(Request $request): JsonResponse
    {
        $spaceId = (int) $request->input('space_id', 0);

        if ($spaceId > 0 && $this->access()->canView($spaceId, $this->adminId())) {
            $parsed = [];
            parse_str(self::state($request), $parsed);

            $this->states->remember(
                $this->adminId(),
                $spaceId,
                is_string($request->input('view')) ? (string) $request->input('view') : '',
                $parsed
            );
        }

        return $this->ok();
    }

    /**
     * Remember which half of a task's timeline this reader keeps open.
     *
     * POST /preferences/task-history, POST /api/v1/account/task-history
     *
     * ⚠️ No edit gate, like every preference here: it is this reader's own way
     * of reading a drawer they may already open, keyed by the session's admin
     * id, and the payload names no space or task.
     *
     * @param Request $request
     * @return JsonResponse
     */
    public function taskHistory(Request $request): JsonResponse
    {
        $filter = $request->validate([
            'filter' => ['required', 'string', 'in:' . implode(',', TaskHistoryFilter::FILTERS)],
        ])['filter'];

        if (! app(TaskHistoryFilter::class)->remember($this->adminId(), $filter)) {
            return response()->json(['success' => false, 'error' => __('app.new_tasks_save_failed')], 500);
        }

        return $this->ok();
    }

    /**
     * The posted state, as a query string, whatever was actually sent.
     *
     * ⚠️ `is_string()` BEFORE the cast, exactly as mode() below does it.
     * `state[]=x` makes `input()` answer with an array and casting one raises
     * "Array to string conversion" — a warning any signed-in admin could put in
     * the log at will. An unparseable state is the empty state, which
     * ViewState is willing to store.
     *
     * @param Request $request
     * @return string
     */
    private static function state(Request $request): string
    {
        $state = $request->input('state');

        return is_string($state) ? $state : '';
    }

    /**
     * Remember how this admin reads a calendar.
     *
     * POST /tasks/preferences/calendar
     *
     * ⚠️ Not gated on module edit rights, like the view preference above and
     * for the same reason: whether a chip shows its labels is not module data,
     * and a view-only admin has as much right to read a week as anybody else.
     *
     * ⚠️ The whole set of details, whenever details are posted — see
     * CalendarPreference. A post with NO `details` key is a mode switch and
     * leaves the stored details alone: an empty list is "I turned them all
     * off", an absent key is "I did not mention them".
     *
     * @param Request $request
     * @return JsonResponse
     */
    public function calendar(Request $request): JsonResponse
    {
        $this->calendars->remember(
            $this->adminId(),
            self::mode($request),
            $request->has('details') ? CalendarPreference::canonical($request->input('details')) : null,
            self::span($request)
        );

        return $this->ok();
    }

    /**
     * Remember this admin's own Arrange panel: the "no date" filter, the
     * grouping, the space narrowed to, whether the panel is open, and
     * hierarchy.
     *
     * POST /tasks/preferences/calendar/arrange
     *
     * ⚠️ Not gated on module edit rights, the same reasoning as `calendar()`
     * above: it is this admin's own way of reading a screen they may already
     * open, and it stores nothing they could not already see.
     *
     * ⚠️ A DIFFERENT COLUMN FROM `calendar()`'S, deliberately. This posts the
     * whole Arrange state every time — CalendarPreference::canonicalArrange()
     * is what reduces it to the stored shape — but it writes only `arrange`,
     * so a mode/details save and an Arrange save can never undo each other.
     *
     * ⚠️ `$request->only()`'S RAW RESULT, NOT ALREADY CANONICALISED — passed
     * on to {@see CalendarPreference::rememberArrange()} exactly as the
     * request carried it, `space` included or omitted. Canonicalising here
     * first would make every key "present" by the time `rememberArrange()`
     * sees it, and it is the ABSENCE of `space` that tells that method to
     * keep the stored one rather than clear it.
     *
     * @param Request $request
     * @return JsonResponse
     */
    public function calendarArrange(Request $request): JsonResponse
    {
        $this->calendars->rememberArrange(
            $this->adminId(),
            $request->only(['open', 'due', 'group', 'space', 'hierarchy', 'hideCompleted'])
        );

        return $this->ok();
    }

    /**
     * Set what everybody in the posted space's workspace who has not chosen
     * gets.
     *
     * POST /tasks/preferences/calendar/default  {space_id, mode, details, span?}
     *
     * ⚠️ WORKSPACE ADMIN ONLY — {@see workspaceAdminOf()}. This changes a
     * screen for people who never opened the control — everybody's own
     * choice still wins over it, but a colleague who has never touched this
     * gets whatever is set here.
     *
     * It writes no per-admin row: setting the workspace default is not the
     * same act as choosing for themselves, and silently doing both would leave
     * them unable to see what their colleagues actually get.
     *
     * @param Request $request
     * @return JsonResponse
     */
    public function calendarDefault(Request $request): JsonResponse
    {
        $this->calendars->rememberForWorkspace(
            $this->workspaceAdminOf($request),
            self::mode($request),
            CalendarPreference::canonical($request->input('details')),
            self::span($request)
        );

        return $this->ok();
    }

    /**
     * Remember what this admin's board cards say besides the title.
     *
     * POST /tasks/preferences/board
     *
     * ⚠️ Not gated on module edit rights, like the preferences above and for
     * the same reason: whether a card shows its labels is not module data, and
     * a view-only admin reads boards too.
     *
     * ⚠️ THE WHOLE SET, every time — see BoardPreference. A post carrying no
     * details at all is "the title alone", which is a choice; there is no
     * shape a request can take that means "leave what is stored".
     *
     * @param Request $request
     * @return JsonResponse
     */
    public function board(Request $request): JsonResponse
    {
        $this->boards->remember(
            $this->adminId(),
            BoardPreference::canonical($request->input('details'))
        );

        return $this->ok();
    }

    /**
     * The reader's board card details for the desktop picker.
     *
     * GET /api/v1/preferences/board-details?space_id=
     *
     * With a `space_id`, resolved through that board's workspace default, and
     * `everyone` is the web's "save for everyone" block for a workspace admin
     * (null for anybody else, and on `/mine`).
     */
    public function boardForDevice(Request $request): JsonResponse
    {
        $spaceId = (int) $request->query('space_id', 0);
        $tenantId = $spaceId > 0 ? (int) $this->findSpaceOr404($spaceId)->tenant_id : 0;

        return response()->json($this->boards->resolve($this->adminId(), $tenantId) + [
            'everyone' => $tenantId > 0 && Membership::isAdmin($tenantId, $this->adminId())
                ? app(MineScreen::class)->boardEveryone(['cardEveryone' => $this->boards->forEveryone($tenantId)], $spaceId)
                : null,
        ]);
    }

    /**
     * Set what everybody in the posted space's workspace who has not chosen
     * sees on a card.
     *
     * POST /tasks/preferences/board/default  {space_id, details}
     * POST /api/v1/preferences/board-details/default
     *
     * ⚠️ WORKSPACE ADMIN ONLY — the same gate, and the same reasoning, as
     * calendarDefault() above. It writes no per-admin row.
     *
     * @param Request $request
     * @return JsonResponse
     */
    public function boardDefault(Request $request): JsonResponse
    {
        $this->boards->rememberForWorkspace(
            $this->workspaceAdminOf($request),
            BoardPreference::canonical($request->input('details'))
        );

        return $this->ok();
    }

    /**
     * The workspace of the posted `space_id`, once the reader is shown to be
     * one of its admins — 404 for a space they cannot see, 403 for a member.
     *
     * ⚠️ THE TENANT COMES FROM THE SPACE ROW, never the body, and
     * `findSpaceOr404()` moves the active tenant to it so the write lands
     * there (writes follow the row).
     *
     * @param Request $request
     * @return int
     */
    private function workspaceAdminOf(Request $request): int
    {
        $tenantId = (int) $this->findSpaceOr404((int) $request->input('space_id'))->tenant_id;

        abort_unless(Membership::isAdmin($tenantId, $this->adminId()), 403);

        return $tenantId;
    }

    /**
     * Remember which columns this admin's list draws, and in what order.
     *
     * POST /tasks/preferences/columns
     *
     * ⚠️ Not gated on module edit rights, like the two preferences above and
     * for the same reason: which columns somebody reads a list through is not
     * module data, and a view-only admin reads lists too. It stores nothing
     * they could not already see.
     *
     * ⚠️ THE WHOLE ARRANGEMENT, every time — see ColumnPreference::remember().
     * There is no "hide this one" write, because a partial update could not say
     * where a column that was not mentioned belongs.
     *
     * The space is checked like the view preference's: an id nobody can see
     * must not be storable, or the table becomes a way to find out which spaces
     * exist. An unreadable space is stored as the admin's default only — the
     * request still succeeds, because failing it would tell the caller the same
     * thing.
     *
     * @param Request $request
     * @return JsonResponse
     */
    public function columns(Request $request): JsonResponse
    {
        $spaceId = (int) $request->input('space_id', ColumnPreference::ANY_SPACE);

        if ($spaceId !== ColumnPreference::ANY_SPACE && !$this->access()->canView($spaceId, $this->adminId())) {
            $spaceId = ColumnPreference::ANY_SPACE;
        }

        $this->columns->remember($this->adminId(), $spaceId, self::columnList($request));

        return $this->ok();
    }

    /**
     * POST /tasks/preferences/board-lanes
     *
     * Which columns of one board this reader has put away, under one grouping.
     *
     * ⚠️ "LANES", NOT "COLUMNS", THROUGHOUT — see {@see HiddenLanes}. The
     * endpoint above stores the LIST's table columns; this stores the BOARD's
     * vertical stacks, and the two words collided long before either existed.
     *
     * ⚠️ NOT GATED ON AN EDIT RIGHT, like every preference here and for the
     * same reason: putting a column away changes this reader's view and nobody
     * else's board. It stores nothing they could not already see.
     *
     * ⚠️ THE WHOLE LIST FOR ONE GROUPING, every time. A "hide this one" write
     * cannot be replayed and two open tabs disagree the moment either uses it —
     * the rule `columns()` above and `reorderSections()` both follow.
     *
     * ⚠️ AND THE SPACE IS CHECKED, exactly as `columns()` checks it: an id
     * nobody can see must not be storable, or the table becomes a way to find
     * out which boards exist. Here there is no admin-wide fallback to demote to
     * — a board's lanes are that board's — so an unreadable id is dropped and
     * the request still succeeds, because failing it would say the same thing.
     *
     * @param Request $request
     * @return JsonResponse
     */
    public function boardLanes(Request $request): JsonResponse
    {
        $spaceId = (int) $request->input('space_id', 0);
        $grouping = self::groupingKey($request);

        if ($spaceId <= 0 || $grouping === '' || !$this->access()->canView($spaceId, $this->adminId())) {
            return $this->ok();
        }

        app(HiddenLanes::class)->remember(
            $this->adminId(),
            $spaceId,
            $grouping,
            self::laneList($request)
        );

        return $this->ok();
    }

    /**
     * Remember how this reader arranged the rail: the order of its movable rows
     * and which of them sit in More. A null `rail_layout` forgets it, and the
     * default answers again.
     *
     * POST /preferences/rail
     *
     * ⚠️ THE SAME WRITE AND THE SAME RULES AS THE `profile.preferences`
     * COMMAND — {@see ProfileUpdateRequest::railLayoutRules()} and
     * {@see ProfileWrite::apply()} — so the web, the desktop's queued command
     * and the PATCH cannot drift on what a layout is. Not gated on an edit
     * right, like every preference here: it changes this reader's rail and
     * nobody else's.
     *
     * @param Request $request
     * @return JsonResponse
     */
    public function rail(Request $request): JsonResponse
    {
        ProfileWrite::apply($this->adminId(), $request->validate(ProfileUpdateRequest::railLayoutRules()));

        return $this->ok();
    }

    /**
     * The grouping a hide was posted under.
     *
     * ⚠️ THE SHAPE IS CHECKED BEFORE THE CAST, the rule every reader in this
     * controller follows: `grouping[]=x` makes `input()` answer with an array,
     * and casting one raises a warning any signed-in admin could put in the log
     * at will. Anything that is not a plain string is no grouping, which
     * {@see boardLanes()} then declines to store.
     *
     * @param Request $request
     * @return string
     */
    private static function groupingKey(Request $request): string
    {
        $raw = $request->input('grouping');

        return is_string($raw) ? trim($raw) : '';
    }

    /**
     * The posted lanes, as a list of strings, whatever was actually sent.
     *
     * ⚠️ THE SHAPE IS CHECKED BEFORE THE CAST, for the reason
     * {@see columnList()} states below: `lanes=3` makes `input()` answer with a
     * string and `lanes[3][]=x` with a nested array, and casting either raises
     * a warning any signed-in admin could put in the log at will.
     *
     * ⚠️ AN EMPTY STRING IS KEPT, AND IT ARRIVES AS `null`. It is the
     * unsectioned bucket's real key — the same answer it posts as a drop
     * target — so filtering on truthiness would make "No section" the one
     * column nobody can put away. What made that a live bug rather than a
     * theoretical one is `ConvertEmptyStringsToNull`, which runs before this
     * and rewrites every `''` in the payload: the browser sends `[""]`, the
     * request holds `[null]`, and a reader of strings alone drops it silently.
     * Inside a list of lane keys a null can only have been an empty string, so
     * it is mapped back rather than discarded.
     *
     * @param Request $request
     * @return array<int, string>
     */
    private static function laneList(Request $request): array
    {
        $raw = $request->input('lanes');

        if (!is_array($raw)) {
            return [];
        }

        $out = [];

        foreach ($raw as $lane) {
            if ($lane === null) {
                $out[] = '';

                continue;
            }

            if (is_string($lane) || is_int($lane)) {
                $out[] = (string) $lane;
            }
        }

        return $out;
    }

    /**
     * The posted arrangement, as a list of strings, whatever was actually sent.
     *
     * ⚠️ THE SHAPE IS CHECKED BEFORE THE CAST, exactly as mode() below does it.
     * `columns=due` makes `input()` answer with a string and `columns[due][]=x`
     * with a nested array; casting either raises a warning any signed-in admin
     * could put in the log at will. An arrangement that is not a list of
     * strings is no arrangement — ColumnPreference refuses to write an empty
     * one, which is what this then hands it.
     *
     * @param Request $request
     * @return array<int, string>
     */
    private static function columnList(Request $request): array
    {
        $columns = $request->input('columns');

        if (!is_array($columns)) {
            return [];
        }

        return array_values(array_filter($columns, 'is_string'));
    }

    /**
     * The posted mode, as a string, whatever was actually sent.
     *
     * ⚠️ `is_string()` BEFORE the cast, not a bare `(string)`. `mode[]=week`
     * makes `input()` answer with an array, and casting one raises "Array to
     * string conversion" — a warning any signed-in admin could put in the log
     * at will. CalendarPreference refuses an unknown mode anyway, so the only
     * thing the cast bought was the warning.
     *
     * @param Request $request
     * @return string
     */
    private static function mode(Request $request): string
    {
        $mode = $request->input('mode');

        return is_string($mode) ? $mode : '';
    }

    /**
     * The posted multi-day width, or null where none was sent.
     *
     * ⚠️ NULL IS A REAL ANSWER AND NOT A MISSING ONE: it means "I am not
     * telling you about the width", which is what every post from a screen that
     * is not the multi-day window sends. CalendarPreference stores null as
     * null — "has not said" — so a reader who has chosen five days does not
     * have that erased by ticking a label on a month.
     *
     * ⚠️ AND IT IS NOT CLAMPED HERE. {@see CalendarPreference::remember()}
     * clamps to the range the window actually draws, which is one place rather
     * than two. `is_numeric()` before the cast for the reason {@see mode()}
     * gives about `is_string()`: `span[]=3` makes `input()` answer with an
     * array, and casting one is a warning any signed-in admin could log at
     * will.
     *
     * @param Request $request
     * @return int|null
     */
    private static function span(Request $request): ?int
    {
        $span = $request->input('span');

        return is_numeric($span) ? (int) $span : null;
    }
}
