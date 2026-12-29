<?php

namespace App\Services;

use App\Models\SavedView;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Collection;
use Illuminate\Database\Eloquent\ModelNotFoundException;
use Illuminate\Database\UniqueConstraintViolationException;
use Illuminate\Support\Facades\DB;
use Throwable;

/**
 * Named arrangements of one board, and which of them a reader lands on.
 *
 * {@see ViewState} answers "what did I last have on screen", which is an
 * accident of what somebody did most recently. This answers "give me the one I
 * called my overdue" — an arrangement arrived at on purpose, kept by name, and
 * optionally the one a bare board URL opens.
 *
 * ⚠️ THE SAME SPELLING AS ViewState, deliberately and load-bearingly. A saved
 * view's `state` is {@see ViewState::canonical()} of the same parameters, so
 * "which saved view is the reader looking at" is a string comparison rather
 * than a structural one, and both halves of the feature parse through the same
 * SpaceFilters / TaskSort / TaskGrouping readers. Those never throw and never
 * narrow on junk, so a view naming a label somebody has since deleted opens a
 * WIDER board rather than an empty one.
 *
 * ⚠️ READS NEVER THROW, WRITES DO, and the split is not an inconsistency. The
 * reads happen while a board is being rendered — an instance that has not run
 * the migration yet must draw its board with no picker on it rather than 500 —
 * and are wrapped for exactly the reason {@see ViewPreference} and
 * {@see ViewState} are. A write is somebody pressing Save and waiting to be
 * told whether it worked; swallowing that would leave them pressing it again.
 *
 * ⚠️ OWNERSHIP IS CHECKED IN THE LOOKUP, NOT AFTER IT — the discipline
 * {@see \App\Services\Admin\SavedViewService} established. Every mutation goes
 * through {@see self::owned()}, which matches the id AND the board AND the
 * owner in one query, so there is no shape a caller can take that loads a row
 * first and forgets to check whose it is. A miss is indistinguishable from a
 * row belonging to somebody else, which is the point.
 *
 * ⚠️ THE SPACE IS NOT ACCESS-CHECKED HERE. Every caller has already resolved
 * the board through `Space::visibleTo()` or `TaskAccessService`, and a
 * second check in the service would be one that cannot 404 the way the product
 * has decided to. What this DOES do is scope every query by `space_id`, so an
 * id from another board is a miss rather than a leak.
 *
 * @package App\Services
 */
class TaskSavedViewService
{
    /**
     * How many named views one reader may keep on one board.
     *
     * ⚠️ NOT TIMIDITY. The picker draws every one of them in a row under the
     * toolbar, so past a couple of dozen the control is unusable anyway — and
     * this is an endpoint any signed-in admin can post to in a loop. The
     * ceiling is here so that costs them a refusal rather than a table.
     */
    public const MAX_PER_SPACE = 50;

    /**
     * The stock views every picker opens on: the five questions people arrive
     * with, pre-named, so the control is never an empty panel that has to be
     * filled before it earns its seat.
     *
     * ⚠️ NOT ROWS, AND NOT REMOVABLE — they are drawn from this constant, so
     * there is nothing to seed per admin, nothing to delete, and nothing a
     * migration has to invent when the list changes. The same five values the
     * filter panel's quick chips state, under the same names, because two
     * vocabularies for the five commonest questions is how they come to
     * disagree.
     *
     * ⚠️ STATE ONLY — no view and no scope. A stock view answers "which rows",
     * and pinning `list` onto it would flip a board-dweller to the list on
     * every press; the partial carries the reader's current view and workload
     * through instead. Each `state` is a single parameter and therefore
     * already spelled the way {@see ViewState::canonical()} spells it — which
     * is what lets the partial light one up by comparing strings, exactly as
     * {@see self::currentIn()} does for the saved rows.
     *
     * `only` scopes a row to `'mine'` or `'board'`; null shows it on both.
     * {@see self::presetsFor()}. Keep `packages/core/view/presets.ts` equal —
     * MinePresetsAgreeTest parses it.
     *
     * ⚠️ `nameKey`, NOT A TRANSLATED NAME — this class is translator-free (it
     * is unit-tested with no container), the rule TaskGrouping states. The
     * partial translates.
     */
    public const PRESETS = [
        ['key' => 'incomplete', 'nameKey' => 'app.quick_incomplete', 'icon' => 'far fa-circle', 'state' => 'done=hide', 'only' => null],
        ['key' => 'mine', 'nameKey' => 'app.quick_mine', 'icon' => 'fas fa-user', 'state' => 'assignee=me', 'only' => 'board'],
        ['key' => 'no-date', 'nameKey' => 'app.quick_no_date', 'icon' => 'far fa-calendar-xmark', 'state' => 'done=hide&due=none', 'only' => null],
        ['key' => 'overdue', 'nameKey' => 'app.window_overdue', 'icon' => 'fas fa-triangle-exclamation', 'state' => 'done=hide&due=overdue', 'only' => null],
        ['key' => 'due-week', 'nameKey' => 'app.window_next_week', 'icon' => 'fas fa-calendar-week', 'state' => 'done=hide&due=week', 'only' => null],
        ['key' => 'pinned', 'nameKey' => 'app.quick_pinned', 'icon' => 'fas fa-thumbtack', 'state' => 'pinned=only', 'only' => 'mine'],
        ['key' => 'held', 'nameKey' => 'app.quick_held', 'icon' => 'fas fa-moon', 'state' => 'held=only', 'only' => 'mine'],
        // ⚠️ BOARD ONLY: Mine's plate is the reader's own boards plus what is
        // assigned to them, so "I made it, someone else has it" is always empty there.
        ['key' => 'waiting', 'nameKey' => 'app.quick_waiting', 'icon' => 'fas fa-hourglass-half', 'state' => 'assignee=others&creator=me&done=hide', 'only' => 'board'],
        ['key' => 'completed', 'nameKey' => 'app.quick_completed', 'icon' => 'fas fa-circle-check', 'state' => 'completed=set', 'only' => null],
        ['key' => 'done-week', 'nameKey' => 'app.quick_done_week', 'icon' => 'fas fa-calendar-check', 'state' => 'completed=week', 'only' => null],
    ];

    /**
     * The stock rows that make sense where the reader is.
     *
     * @param string $where 'mine' or 'board'.
     * @return array<int, array<string, string|null>>
     */
    public static function presetsFor(string $where): array
    {
        return array_values(array_filter(self::PRESETS, static fn (array $preset): bool => $preset['only'] === null || $preset['only'] === $where));
    }

    /**
     * The views this reader may open on this board, in the order they are drawn.
     *
     * ⚠️ BY NAME, NOT BY AGE. A picker is a list somebody scans for a word they
     * chose themselves, and creation order puts that word wherever they
     * happened to be standing when they saved it. There is no manual ordering
     * and no column for one — see the migration.
     *
     * ⚠️ BOARD VIEWS ONLY (`scope IS NULL`). My Tasks keys its own views on the
     * reader's personal space — the id this method is called with when that
     * board's OWN page is open — so without the split the two pickers would
     * show each other's rows. {@see self::forMine()} is the other half.
     *
     * @param int $spaceId
     * @param int $adminId
     * @return Collection<int, SavedView> Empty on any instance without the table.
     */
    public function forSpace(int $spaceId, int $adminId): Collection
    {
        if ($spaceId < 1) {
            return new Collection();
        }

        try {
            return SavedView::query()
                ->readableBy($spaceId, $adminId)
                ->whereNull('scope')
                ->orderBy('name')
                ->orderBy('id')
                ->get();
        } catch (Throwable $e) {
            // A picker nobody can draw is a board that still opens.
            return new Collection();
        }
    }

    /**
     * The reader's saved views of My Tasks, in the order they are drawn.
     *
     * ⚠️ KEYED ON THE PERSONAL SPACE, the id every other My Tasks preference
     * already uses (`ViewState`, `ViewPreference`, the column arrangement).
     * `scope IS NOT NULL` is what separates these from the personal board's own
     * views — see the migration, where the column is the discriminator.
     *
     * @param int $personalSpaceId
     * @param int $adminId
     * @return Collection<int, SavedView> Empty on any instance without the column.
     */
    public function forMine(int $personalSpaceId, int $adminId): Collection
    {
        if ($personalSpaceId < 1) {
            return new Collection();
        }

        try {
            return SavedView::query()
                ->readableBy($personalSpaceId, $adminId)
                ->whereNotNull('scope')
                ->orderBy('name')
                ->orderBy('id')
                ->get();
        } catch (Throwable $e) {
            // Same degradation as forSpace(): no picker, but the page opens.
            return new Collection();
        }
    }

    /**
     * The view a bare board URL should open, if this reader has named one.
     *
     * ⚠️ THIS BEATS BOTH ViewPreference AND ViewState — see SpaceController. A
     * default is a deliberate, named choice; the other two are where the reader
     * happened to be last. If "where I was last" won, a default would apply
     * once and never again, which reads as the feature being broken.
     *
     * @param int $spaceId
     * @param int $adminId
     * @return SavedView|null
     */
    public function defaultFor(int $spaceId, int $adminId): ?SavedView
    {
        return self::defaultIn($this->forSpace($spaceId, $adminId));
    }

    /**
     * The view a bare `/tasks/mine` should open, if this reader has named one.
     *
     * @param int $personalSpaceId
     * @param int $adminId
     * @return SavedView|null
     */
    public function defaultForMine(int $personalSpaceId, int $adminId): ?SavedView
    {
        return self::defaultIn($this->forMine($personalSpaceId, $adminId));
    }

    /**
     * The default a screen's tabs answer to: the board's, or My Tasks' when
     * the screen was reached from `/tasks/mine`.
     *
     * ⚠️ ONE HOME FOR A RULE TWO CONTROLLERS COPIED. Files and Notes both
     * branch on their `$basePath` to know whose tabs they are drawing, and the
     * branch was pasted into each — the exact drift {@see self::switchTo()}'s
     * own history warns about ("the first fix put the rule in one of them").
     *
     * @param string|null $basePath The screen's base path override; non-null
     *        means /tasks/mine, whose Board tab goes back there.
     * @param int $spaceId
     * @param int $adminId
     * @return SavedView|null
     */
    public function defaultForScreen(?string $basePath, int $spaceId, int $adminId): ?SavedView
    {
        return $basePath !== null
            ? $this->defaultForMine($spaceId, $adminId)
            : $this->defaultFor($spaceId, $adminId);
    }

    /**
     * The saved view a request LANDS on, or null where the request spoke.
     *
     * ⚠️ THE PRECEDENCE, IN ONE PLACE. A named default answers only the URL
     * that names nothing — no view, no state, and none of the page's own extra
     * parameters — and both pages that resolve a landing were carrying their
     * own copy of that sentence, one clause apart. `$requestAlsoSpeaks` is the
     * page's extra clause: My Tasks passes whether `?scope=` was named, a
     * board passes nothing.
     *
     * @param Collection<int, SavedView> $views As forSpace()/forMine() return.
     * @param array<string, mixed> $requestQuery The raw request query.
     * @param bool $requestAlsoSpeaks A page-specific parameter was named.
     * @return SavedView|null
     */
    public static function landingIn(
        Collection $views,
        array $requestQuery,
        bool $requestAlsoSpeaks = false
    ): ?SavedView {
        if (($requestQuery['view'] ?? null) !== null || $requestAlsoSpeaks || ViewState::isExplicit($requestQuery)) {
            return null;
        }

        return self::defaultIn($views);
    }

    /**
     * The same question, asked of a list already in hand.
     *
     * ⚠️ THE PAGE THAT DRAWS THE PICKER ALSO NEEDS THE DEFAULT, and going back
     * to the database for one row it is already holding is a query for nothing.
     * The RULE lives here rather than in the caller, so the landing view and
     * the star in the picker cannot come to disagree about which one it is.
     *
     * @param Collection<int, SavedView> $views As {@see self::forSpace()} returns.
     * @return SavedView|null
     */
    public static function defaultIn(Collection $views): ?SavedView
    {
        $own = null;
        $board = null;

        foreach ($views as $saved) {
            if (!$saved->is_default) {
                continue;
            }

            // ⚠️ THIS READER'S OWN BEATS THE BOARD'S. Nothing writes a
            // board-owned default yet, but when sharing lands, somebody who has
            // chosen for themselves must not be overridden by the board.
            if ($saved->user_id !== null) {
                $own = $own ?? $saved;

                continue;
            }

            $board = $board ?? $saved;
        }

        return $own ?? $board;
    }

    /**
     * Save what is on screen under a name.
     *
     * @param int $spaceId
     * @param int $adminId
     * @param string $name
     * @param string $view One of ViewPreference::VIEWS.
     * @param array<string, mixed> $state Raw parameters; anything ViewState
     *        does not own is dropped.
     * @param bool $isDefault Whether this becomes the board's landing view.
     * @param string|null $scope Null saves a board view; one of
     *        MyTaskQuery::SCOPES saves a My Tasks view. {@see self::scope()}.
     * @param string|null $mode One of CalendarWindow::MODES; kept only when
     *        $view is 'calendar'. {@see self::mode()}.
     * @param string|null $clientToken A queued create's replay guard
     *        (`uq_saved_views_client_token`). Null for a web save, which has
     *        no queue to replay from.
     * @return SavedView
     * @throws TaskRuleViolation
     */
    public function create(
        int $spaceId,
        int $adminId,
        string $name,
        string $view,
        array $state,
        bool $isDefault = false,
        ?string $scope = null,
        ?string $mode = null,
        ?string $clientToken = null
    ): SavedView {
        $name = self::name($name);
        $scope = self::scope($scope);
        $view = self::view($view, $scope);
        $mode = self::mode($view, $mode);

        $saved = new SavedView([
            'space_id' => $spaceId,
            'user_id' => $adminId,
            'created_by' => $adminId,
            // ⚠️ ALWAYS 'private' IN THIS VERSION, and not taken from the
            // caller. The column and the constant exist so that sharing is not
            // a migration; the decision to offer it is a separate one, and an
            // endpoint that accepted the value now would ship the feature by
            // accident. See SavedView::SHARED.
            'visibility' => SavedView::PRIVATE,
            'name' => $name,
            'view' => $view,
            'scope' => $scope,
            'state' => ViewState::canonical($state),
            'mode' => $mode,
            'client_token' => $clientToken,
            'is_default' => false,
        ]);

        // ⚠️ THE CHECKS AND THE INSERT IN ONE TRANSACTION, OVER LOCKED ROWS.
        // Checked outside it, two tabs saving "My overdue" at once both read
        // "not taken" and both inserted — the indistinguishable twins the
        // refusal exists to prevent, and a unique index cannot prevent them
        // because board rows carry NULL scope, which MySQL treats as distinct.
        // {@see self::ownRowsLocked()} for what the lock actually holds.
        //
        // ⚠️ AND THE STAR IN THE SAME TRANSACTION, because the caller asked
        // for one act. Saved separately, a failure in setDefault() — a
        // deadlock on the mass update that clears the other stars, a dropped
        // connection — left the view CREATED and the reader told the whole
        // thing had failed, so they pressed Save again for a second copy.
        //
        // ⚠️ THE REPLAY LOOKUP COMES FIRST AND MATCHES THE USER TOO. RLS shows a colleague's row in a shared
        // workspace — `saved_views` is scoped by tenant, not by owner — so a
        // token replayed by one reader must not come back as somebody else's
        // row just because it happens to be visible.
        $mine = static fn (): ?SavedView => $clientToken === null ? null : SavedView::query()
            ->where('client_token', $clientToken)
            ->where('user_id', $adminId)
            ->first();

        if (($existing = $mine()) !== null) {
            return $existing;
        }

        // ⚠️ THE INDEX IS THE GUARD, the lookup above only the polite path
        // (`HabitService::create()`'s way): two replays at the same moment
        // both miss it, and the loser reads the winner back. A savepoint, so
        // the failed insert leaves the batch's transaction usable. Another
        // reader's token finds nothing and is rethrown: `duplicate_token`.
        try {
            return $this->insert($saved, $spaceId, $adminId, $isDefault, $name, $scope);
        } catch (UniqueConstraintViolationException $e) {
            return $mine() ?? throw $e;
        }
    }

    /**
     * {@see self::create()}'s transaction: the checks, the insert and the star.
     *
     * @throws TaskRuleViolation
     */
    private function insert(SavedView $saved, int $spaceId, int $adminId, bool $isDefault, string $name, ?string $scope): SavedView
    {
        return DB::transaction(function () use ($saved, $spaceId, $adminId, $isDefault, $name, $scope): SavedView {

            $rows = self::ownRowsLocked($spaceId, $adminId);

            // ⚠️ BOTH CEILINGS ARE PER PICKER, which is why the count and the
            // name check carry the same kind split the two readers do: fifty
            // board views must not lock My Tasks out of its first, and "my
            // overdue" on the personal board must not block "my overdue" on
            // My Tasks.
            if (self::inKind($rows, $scope)->count() >= self::MAX_PER_SPACE) {
                throw TaskRuleViolation::tooManySavedViews(self::MAX_PER_SPACE);
            }

            // ⚠️ A SECOND ROW UNDER ONE NAME IS REFUSED, NOT WRITTEN OVER. The
            // picker sorts by name, so two identical rows are indistinguishable
            // — and silently replacing the old arrangement would destroy
            // something the reader cannot see from here. The row's own Update
            // button is the deliberate way to repoint a name.
            if (self::nameIn($rows, $name, $scope)) {
                throw TaskRuleViolation::savedViewNameTaken($name);
            }

            $saved->save();

            if ($isDefault) {
                $this->setDefault((int) $saved->id, $spaceId, $adminId, true);
                $saved->refresh();
            }

            return $saved;
        });
    }

    /**
     * Call it something else.
     *
     * @param int $id
     * @param int $spaceId
     * @param int $adminId
     * @param string $name
     * @return SavedView
     * @throws ModelNotFoundException When it is not this reader's view of this board.
     * @throws TaskRuleViolation
     */
    public function rename(int $id, int $spaceId, int $adminId, string $name): SavedView
    {
        $saved = $this->owned($id, $spaceId, $adminId);
        $name = self::name($name);

        // The same locked check-then-write create() makes, minus the row being
        // renamed — renaming a view to its own name is a no-op, not a
        // collision.
        DB::transaction(function () use ($saved, $spaceId, $adminId, $name): void {
            $rows = self::ownRowsLocked($spaceId, $adminId)
                ->reject(fn (SavedView $row): bool => (int) $row->id === (int) $saved->id);

            if (self::nameIn($rows, $name, $saved->scope)) {
                throw TaskRuleViolation::savedViewNameTaken($name);
            }

            $saved->name = $name;
            $saved->save();
        });

        return $saved;
    }

    /**
     * Point an existing name at what is on screen now.
     *
     * ⚠️ THE VIEW MOVES WITH THE STATE. Somebody who saved "my overdue" as a
     * list and then updates it while looking at the board means the board —
     * keeping the old view would restore filters onto a screen they were not
     * chosen on, and a saved view's whole promise is that it comes back the way
     * it was left.
     *
     * ⚠️ THE SCOPE DOES NOT MOVE, and it used to. Update took the workload on
     * screen along with the filters, so refreshing "Assigned week" while
     * browsing the personal workload silently turned it into a personal view —
     * with the confirm dialog speaking only of filters, and the picker never
     * rendering a row's scope, nothing on screen showed what was replaced.
     * The workload is part of a mine view's identity, like its name: filters
     * are the refreshable half.
     *
     * @param int $id
     * @param int $spaceId
     * @param int $adminId
     * @param string $view
     * @param array<string, mixed> $state
     * @param string|null $mode One of CalendarWindow::MODES; **null means
     *        "not sent"**, not "clear it" — off calendar the mode is cleared
     *        regardless, on calendar a null here keeps the stored mode, and
     *        only a value replaces it. {@see self::mode()}.
     * @return SavedView
     * @throws ModelNotFoundException
     * @throws TaskRuleViolation
     */
    public function replaceState(
        int $id,
        int $spaceId,
        int $adminId,
        string $view,
        array $state,
        ?string $mode = null
    ): SavedView {
        $saved = $this->owned($id, $spaceId, $adminId);
        $view = self::view($view, $saved->scope);

        $saved->view = $view;
        $saved->state = ViewState::canonical($state);
        $saved->mode = $view !== 'calendar'
            ? null
            : ($mode !== null ? self::mode($view, $mode) : $saved->mode);
        $saved->save();

        return $saved;
    }

    /**
     * Make this the board's landing view, or stop it being one.
     *
     * ⚠️ ONE DEFAULT PER READER PER BOARD, ENFORCED HERE. The schema cannot say
     * it: a unique key over (space_id, user_id, is_default) would also forbid
     * a reader having two views that are NOT the default, which is the normal
     * case. So the others are cleared in the same transaction — without one, a
     * reader double-pressing two rows ends up with two defaults and a board
     * that opens on whichever has the lower id.
     *
     * @param int $id
     * @param int $spaceId
     * @param int $adminId
     * @param bool $on
     * @return SavedView
     * @throws ModelNotFoundException
     */
    public function setDefault(int $id, int $spaceId, int $adminId, bool $on): SavedView
    {
        $saved = $this->owned($id, $spaceId, $adminId);

        DB::transaction(function () use ($saved, $spaceId, $adminId, $on): void {
            if ($on) {
                // ⚠️ WITHIN THIS ROW'S OWN PICKER. The board's views and My
                // Tasks' share a space id, and each keeps a landing default of
                // its own — starring "my week" on My Tasks must not un-star
                // the arrangement the personal board opens on.
                SavedView::query()
                    ->where('space_id', $spaceId)
                    ->where('user_id', $adminId)
                    ->where('id', '!=', $saved->id)
                    ->when(
                        $saved->scope === null,
                        static fn (Builder $query) => $query->whereNull('scope'),
                        static fn (Builder $query) => $query->whereNotNull('scope')
                    )
                    ->update(['is_default' => false]);
            }

            $saved->is_default = $on;
            $saved->save();
        });

        return $saved;
    }

    /**
     * Forget one name.
     *
     * @param int $id
     * @param int $spaceId
     * @param int $adminId
     * @return void
     * @throws ModelNotFoundException
     */
    public function delete(int $id, int $spaceId, int $adminId): void
    {
        $this->owned($id, $spaceId, $adminId)->delete();
    }

    /**
     * Drop every view of a board that is gone.
     *
     * ⚠️ THE FOREIGN KEY ALREADY DOES THIS where it exists, and this is for
     * where it does not — the migration states the key only
     * `if (Schema::hasTable('spaces'))`, a space is SOFT-deleted so
     * nothing cascades on delete anyway, and a purge running raw deletes would
     * not fire it either. The same call TaskSpaceService and TaskPurgeService
     * already make for the other preference tables.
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
            SavedView::query()->where('space_id', $spaceId)->delete();
        } catch (Throwable $e) {
            // Rows for a board nobody can open are invisible, not harmful.
        }
    }

    /**
     * What a view switcher's tab should put in `?view=`.
     *
     * ⚠️ THE BOARD TAB CANNOT BE A BARE URL WHERE SOMETHING ELSE ANSWERS ONE,
     * and every page that draws app.partials.view-switch has to know it. The
     * switcher writes the board as a bare space URL so an untouched board keeps
     * the link people copy — but a bare URL does not say "board", it says
     * "wherever this reader was", and TWO features answer it: a starred saved
     * view, and the remembered view preference. Against either of them the tab
     * was inert, and against the preference it was inert in the way that reads
     * worst — press Board, stay on the list, press Board again, arrive.
     * {@see ViewPreference::claimsBareUrl()}, which is where that is decided.
     *
     * ⚠️ STATED HERE RATHER THAN IN EACH PAGE'S `$viewHref`. Four pages build
     * one — the board, Notes, Files and My tasks — because what rides along
     * differs, and the first fix put the rule in one of them and left the other
     * three landing on the default. This is the part that is the SAME
     * everywhere.
     *
     * @param string|null $wanted The tab's view; null is the board.
     * @param bool $bareUrlClaimed Whether a bare space URL would answer with
     *        anything but the board, as ViewPreference::claimsBareUrl() says.
     * @return string|null Null where the bare URL is still safe — callers
     *         array_filter() it away exactly as they always have.
     */
    public static function switchTo(?string $wanted, bool $bareUrlClaimed): ?string
    {
        if ($wanted !== null) {
            return $wanted;
        }

        return $bareUrlClaimed ? ViewPreference::FALLBACK : null;
    }

    /**
     * Which of these views is the one on screen, if any.
     *
     * ⚠️ A STRING COMPARISON, which is the whole reason both halves of this
     * feature canonicalise through {@see ViewState::canonical()}. Two readers
     * who chose the same three filters in a different order have the same
     * state, and a saved view lights up whether it was opened by name or
     * rebuilt by hand.
     *
     * ⚠️ THE SCOPE IS PART OF THE MATCH on My Tasks. Two arrangements with the
     * same filters over different workloads are different screens, and a view
     * lighting up under the wrong scope would claim the reader is looking at
     * rows they are not. Board pages pass null and their rows carry null, so
     * nothing changes for them.
     *
     * @param Collection<int, SavedView> $views
     * @param string $view
     * @param string $state A canonical state string.
     * @param string|null $scope The scope on screen; null on a board page.
     * @return SavedView|null
     */
    public static function currentIn(
        Collection $views,
        string $view,
        string $state,
        ?string $scope = null
    ): ?SavedView {
        foreach ($views as $saved) {
            if (
                (string) $saved->view === $view
                && (string) $saved->state === $state
                && $saved->scope === $scope
            ) {
                return $saved;
            }
        }

        return null;
    }

    /**
     * This reader's own view of this board, or nothing.
     *
     * ⚠️ NOT `find()` FOLLOWED BY A CHECK. The owner and the board are part of
     * the query, so a row belonging to somebody else and a row that was never
     * there answer identically — a caller cannot learn that an id exists by
     * being refused it.
     *
     * ⚠️ `user_id` MATCHED EXACTLY, so a board-owned view (`NULL`) is not
     * editable by anybody through here. Nothing writes one yet; when sharing
     * lands, changing the board's own view is a different act with a different
     * right, and it should have to be written rather than inherited by
     * accident.
     *
     * @param int $id
     * @param int $spaceId
     * @param int $adminId
     * @return SavedView
     * @throws ModelNotFoundException
     */
    private function owned(int $id, int $spaceId, int $adminId): SavedView
    {
        return SavedView::query()
            ->where('id', $id)
            ->where('space_id', $spaceId)
            ->where('user_id', $adminId)
            ->firstOrFail();
    }

    /**
     * A name somebody can find again.
     *
     * @param string $name
     * @return string
     * @throws TaskRuleViolation
     */
    private static function name(string $name): string
    {
        $trimmed = trim($name);

        if ($trimmed === '') {
            throw TaskRuleViolation::savedViewNeedsAName();
        }

        return mb_substr($trimmed, 0, SavedView::NAME_MAX);
    }

    /**
     * Every saved view this reader keeps on this space, both pickers, locked
     * for the transaction the caller has open.
     *
     * ⚠️ THE LOCK IS WHAT MAKES THE NAME AND CEILING CHECKS REAL. There is no
     * unique index to lean on — board rows carry NULL scope, which MySQL
     * treats as distinct in a unique key, and NULL is the picker discriminator
     * — so without it two concurrent saves both read "not taken" and both
     * insert. FOR UPDATE on the (space_id, user_id) index range takes
     * InnoDB's next-key locks, which also block the phantom insert the second
     * transaction would make; SQLite serialises writers anyway. At most
     * 2 × MAX_PER_SPACE small rows.
     *
     * @param int $spaceId
     * @param int $adminId
     * @return Collection<int, SavedView>
     */
    private static function ownRowsLocked(int $spaceId, int $adminId): Collection
    {
        return SavedView::query()
            ->where('space_id', $spaceId)
            ->where('user_id', $adminId)
            ->lockForUpdate()
            ->get();
    }

    /**
     * One picker's rows out of a collection already in hand.
     *
     * @param Collection<int, SavedView> $rows
     * @param string|null $scope Which picker: null board, non-null My Tasks.
     * @return Collection<int, SavedView>
     */
    private static function inKind(Collection $rows, ?string $scope): Collection
    {
        return $rows->filter(
            fn (SavedView $row): bool => $scope === null ? $row->scope === null : $row->scope !== null
        );
    }

    /**
     * Whether a name is already used in one picker, among rows in hand.
     *
     * ⚠️ CASE-INSENSITIVE IN PHP, NOT IN SQL, and that is a correction: the
     * first version compared `LOWER(name)` in SQL against `mb_strtolower()` in
     * PHP, and the two disagree — SQLite's LOWER() folds ASCII only, so the
     * refusal was untestable under the mandated sqlite gate, while MySQL's
     * utf8mb4_unicode_ci comparison is accent-INSENSITIVE, so 'Citta' collided
     * with 'Città' in prod with no test able to see either behaviour. One
     * `mb_strtolower` on both sides is the same answer on every engine.
     *
     * @param Collection<int, SavedView> $rows
     * @param string $name Already trimmed and capped by {@see self::name()}.
     * @param string|null $scope Which picker the name must be free in.
     * @return bool
     */
    private static function nameIn(Collection $rows, string $name, ?string $scope): bool
    {
        $folded = mb_strtolower($name);

        return self::inKind($rows, $scope)->contains(
            fn (SavedView $row): bool => mb_strtolower((string) $row->name) === $folded
        );
    }

    /**
     * A scope a My Tasks view can be about, or null for a board view.
     *
     * ⚠️ REFUSED, NOT DEFAULTED, for the reason {@see self::view()} gives: this
     * is a write, and `MyTaskQuery::scopeFrom()`'s fall-back-to-all is right
     * for a stale LINK and wrong for a row — it would store a view that opens
     * a workload nobody chose.
     *
     * @param string|null $scope
     * @return string|null
     * @throws TaskRuleViolation
     */
    private static function scope(?string $scope): ?string
    {
        if ($scope === null) {
            return null;
        }

        if (!in_array($scope, MyTaskQuery::SCOPES, true)) {
            throw TaskRuleViolation::savedViewNeedsAScope();
        }

        return $scope;
    }

    /**
     * The calendar window a saved arrangement keeps, or null off calendar.
     *
     * ⚠️ NULL UNLESS THE VIEW IS 'calendar' — a mode posted alongside any
     * other view is simply not this arrangement's to keep, the way `scope`
     * is not the board picker's. Outside {@see CalendarWindow::MODES} it is
     * REFUSED, not defaulted, {@see self::view()}'s own reason: a write
     * naming a window this product does not have is worse than one that
     * named none.
     *
     * @param string $view Already validated by {@see self::view()}.
     * @param string|null $mode
     * @return string|null
     * @throws TaskRuleViolation
     */
    private static function mode(string $view, ?string $mode): ?string
    {
        if ($view !== 'calendar' || $mode === null) {
            return null;
        }

        if (!in_array($mode, CalendarWindow::MODES, true)) {
            throw TaskRuleViolation::savedViewNeedsAScreen();
        }

        return $mode;
    }

    /**
     * One of the four screens a saved arrangement can be about.
     *
     * ⚠️ REFUSED, NOT DEFAULTED TO THE BOARD. Everywhere else in this product an
     * unknown `?view=` is ignored, because a stale bookmark should land the
     * reader where they usually work. This is a write: silently storing
     * "board" for a request that said "notes" would give somebody a saved view
     * that opens a screen they did not save.
     *
     * ⚠️ THE MATRIX IS A MY-TASKS SCREEN ALONE: it passes only with a scope,
     * which a board view never carries.
     *
     * @param string $view
     * @param string|null $scope Already validated by {@see self::scope()}.
     * @return string
     * @throws TaskRuleViolation
     */
    private static function view(string $view, ?string $scope = null): string
    {
        if (!in_array($view, $scope === null ? ViewPreference::VIEWS : ViewPreference::MINE_VIEWS, true)) {
            throw TaskRuleViolation::savedViewNeedsAScreen();
        }

        return $view;
    }
}
