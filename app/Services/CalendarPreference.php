<?php

namespace App\Services;

/**
 * How this admin reads a calendar: month, week or agenda, and what a chip says
 * besides the title.
 *
 * The calendar's half of {@see DetailPreference}, which holds everything about
 * how a row of this shape is read, cached and written. What is here is what a
 * CHIP answers differently from a card — starting with the window, which a
 * board has not got.
 *
 * ⚠️ THE FALLBACK IS NOTHING, and the board's is everything. A chip started as
 * a title and had to be asked for more; a card has always drawn all four facts.
 * See {@see BoardPreference::FALLBACK_DETAILS}.
 *
 * @package App\Services
 */
class CalendarPreference extends DetailPreference
{
    protected const KIND = 'calendar';

    /**
     * What a chip can say besides its title.
     *
     * Not every screen offers every one of these — the cross-space calendar
     * has no assignee worth showing, because everything on it is the reader's
     * own — and one that is stored but not offered simply draws nothing.
     *
     * ⚠️ WHICH BOARD A CHIP CAME OFF IS NOT IN HERE, and used to be. It is not
     * a detail somebody opts into: on a grid spanning every space the reader
     * belongs to it is the first thing they need from a row that is not their
     * own, and it was off by default — so the fact was in the markup and
     * nobody ever saw it. The chip draws it unconditionally now (tasks.css),
     * and it is only ever rendered where the page spans more than one board in
     * the first place — see {@see CalendarChip::fromTask()}. `canonical()`
     * drops a stored `context` on the next write, which costs nothing: the
     * fact it used to switch on is now always on.
     *
     * ⚠️ NO `due`: a chip already sits on its due day, and a timed one draws
     * its time — a due-date fact would only repeat where it is.
     *
     * @var string[]
     */
    public const DETAILS = ['assignee', 'labels', 'priority', 'fields'];

    /**
     * What a single board's calendar offers.
     *
     * ⚠️ DECLARED HERE, beside the catalogue, rather than as a literal in each
     * controller. A detail added to DETAILS and rendered by the chip but left
     * out of both of these is storable through the endpoint and offered by
     * nothing — a feature that exists everywhere except where somebody could
     * switch it on. `CalendarPreferenceTest` holds both to being subsets.
     *
     * @var string[]
     */
    public const DETAILS_ON_A_BOARD = ['assignee', 'labels', 'priority', 'fields'];

    /**
     * What the cross-space calendar offers.
     *
     * No assignee: every row on that screen is the reader's own work, so the
     * answer would be their own name a hundred times over — and a control whose
     * answer can only ever be one thing looks broken.
     *
     * No board name either, for the opposite reason: it is drawn on every chip
     * on this screen whatever the reader has chosen, so a switch for it would
     * be one that changes nothing. See {@see DETAILS}.
     *
     * @var string[]
     */
    public const DETAILS_ACROSS_SPACES = ['labels', 'priority', 'fields'];

    /** What a reader who has never chosen, on an instance nobody has set up, gets. */
    public const FALLBACK_MODE = CalendarWindow::MODE_MONTH;

    /**
     * How wide the multi-day window is for somebody who has not said.
     *
     * ⚠️ THE WINDOW'S OWN DEFAULT, borrowed rather than restated. Two constants
     * for one number is one of them going stale, and the class that DRAWS the
     * window is where the number belongs — this row only remembers what a
     * reader chose instead.
     */
    public const FALLBACK_SPAN = CalendarWindow::DEFAULT_SPAN;

    /** @var string[] */
    public const FALLBACK_DETAILS = [];

    /**
     * What the Arrange panel opens onto for a reader who has never touched it.
     *
     * ⚠️ `open: null` MEANS "NEVER CHOSEN", not "closed". §7 P's own default
     * (docked open, overlay closed) is a WIDTH question the client answers by
     * reading the scope it is drawn in, so this class states only what nobody
     * has chosen yet rather than picking a width it cannot see.
     *
     * @var array{open: bool|null, due: string[], group: string, space: int|null, hierarchy: bool, hideCompleted: bool}
     */
    public const ARRANGE_FALLBACK = [
        'open' => null,
        'due' => ['none'],
        'group' => 'list',
        'space' => null,
        'hierarchy' => true,
        'hideCompleted' => false,
    ];

    /**
     * What every admin who has not chosen gets, WITHOUT `arrange` — there is
     * no instance-wide Arrange default (plan §3 E), so the shape the funnel's
     * "save for everybody" sentence is built from stays `{mode, span,
     * details}` whether it came from a stored row or {@see self::fallback()}.
     *
     * @return array{mode: string, span: int|null, details: string[]}
     */
    public function forEveryone(int $tenantId = 0): array
    {
        $everyone = parent::forEveryone($tenantId);
        unset($everyone['arrange']);

        return $everyone;
    }

    /**
     * How this admin should read the calendar.
     *
     * @param int $adminId
     * @param mixed $requestedMode The raw `?cal=` value, if any.
     * @param mixed $requestedSpan The raw `?span=` value, if any.
     *        ⚠️ NOT VALIDATED HERE. {@see CalendarWindow::from()} clamps it,
     *        never throws, and is the one place that decides what a width is;
     *        a second clamp here would be a second answer to keep in step. What
     *        this method decides is only WHICH number the window is handed —
     *        the URL's, the reader's stored one, or the product's.
     * @param int $tenantId The workspace of the calendar on screen; 0 on a
     *        page spanning workspaces, which skips the workspace default.
     * @return array{mode: string, details: string[], span: int}
     */
    public function resolve(int $adminId, $requestedMode = null, $requestedSpan = null, int $tenantId = 0): array
    {
        // ⚠️ FIELD BY FIELD, NOT ROW BY ROW — `rememberArrange()` can insert
        // this admin's OWN row carrying nothing but `arrange` (mode/details
        // null, see the migration and `hydrate()`'s own note), and a row-level
        // `??` would then stop at that row and never reach the everyone row
        // for the fields it never chose.
        $own = $this->row($adminId);
        $workspace = $this->workspaceRow($tenantId);
        $every = $this->row(self::EVERYBODY);

        $mode = is_string($requestedMode) && in_array($requestedMode, CalendarWindow::MODES, true)
            ? $requestedMode
            : ($own['mode'] ?? $workspace['mode'] ?? $every['mode'] ?? self::FALLBACK_MODE);

        return [
            'mode' => $mode,
            // canonical() drops a detail no longer offered — a stored `due`.
            'details' => self::canonical($own['details'] ?? $workspace['details'] ?? $every['details'] ?? self::FALLBACK_DETAILS),
            // ⚠️ THE URL WINS, THEN THE ROW, THEN THE PRODUCT — the same order
            // the mode above resolves in. A `+` is a link carrying `?span=`, so
            // the press has to beat the row it is about to overwrite.
            'span' => $requestedSpan ?? ($own['span'] ?? $workspace['span'] ?? $every['span'] ?? self::FALLBACK_SPAN),
        ];
    }

    /**
     * Remember one admin's own choice.
     *
     * @param int $adminId
     * @param string $mode
     * @param string[]|null $details Null leaves the stored details alone —
     *        a mode switch is not a choice of details, and writing the ones on
     *        screen would freeze whatever default the reader was shown into a
     *        row of their own, so a workspace default would never reach them
     *        again. A new row keeps the column's NULL, "has not said".
     * @param int|null $span How wide the multi-day window is; null leaves the
     *        product's default, which is what a row written before this column
     *        existed means.
     * @return void
     */
    public function remember(int $adminId, string $mode, ?array $details, ?int $span = null): void
    {
        if ($adminId <= 0) {
            return;
        }

        $columns = $this->columnsWritten($details ?? [], $mode, $span);

        if ($details === null) {
            unset($columns['details']);
        }

        $this->write($adminId, $columns);
    }

    /**
     * Set the product-wide row. No route calls it any more — see
     * {@see rememberForWorkspace()} — but the row is still read.
     *
     * @param string $mode
     * @param string[] $details
     * @param int|null $span
     * @return void
     */
    public function rememberForEveryone(string $mode, array $details, ?int $span = null): void
    {
        $this->write(self::EVERYBODY, $this->columnsWritten($details, $mode, $span));
    }

    /**
     * Set what everybody in one workspace who has not chosen gets.
     *
     * ⚠️ WORKSPACE ADMIN ONLY, checked by the endpoint rather than here — a
     * mistake is invisible: it changes a screen for people who never opened
     * this control. The same columns the product-wide row carries.
     *
     * @param int $tenantId
     * @param string $mode
     * @param string[] $details
     * @param int|null $span
     * @return void
     */
    public function rememberForWorkspace(int $tenantId, string $mode, array $details, ?int $span = null): void
    {
        $this->writeForWorkspace($tenantId, $this->columnsWritten($details, $mode, $span));
    }

    /**
     * Remember this admin's own Arrange panel — the filter, the grouping, the
     * space narrowed to, whether it is open, and hierarchy.
     *
     * ⚠️ ITS OWN COLUMN, NOT {@see self::remember()}'s. Deliberately absent
     * from {@see self::columnsWritten()}: the mode/details POST and this one
     * write different columns of the same row, so neither can undo the
     * other's save — the whole reason `arrange` has its own endpoint.
     *
     * ⚠️ AN OMITTED `space` KEY KEEPS THE STORED ONE, rather than clearing it
     * — a filter/grouping-only save (the funnel, the mini month) does not
     * always carry the panel's own space narrowing, and a page load that
     * happens to land on a space page would otherwise wipe `/mine`'s own
     * choice the moment anything else in the panel changed. An EXPLICIT
     * `space: null` (the key present, the value null) still clears it —
     * `array_key_exists()` is what tells the two apart.
     *
     * @param int $adminId
     * @param array<string, mixed> $arrange
     * @return void
     */
    public function rememberArrange(int $adminId, array $arrange): void
    {
        if ($adminId <= 0) {
            return;
        }

        if (!array_key_exists('space', $arrange)) {
            $stored = $this->row($adminId)['arrange'] ?? null;
            $arrange['space'] = $stored['space'] ?? null;
        }

        $this->write($adminId, ['arrange' => json_encode(self::canonicalArrange($arrange))]);
    }

    /**
     * This admin's own Arrange panel, with a stored `space` dropped unless it
     * is still one of the spaces they can see.
     *
     * ⚠️ THE READER'S OWN ROW ONLY — never row 0. "The everyone row carries
     * no arrange" (plan §3 E): there is no instance-wide Arrange default to
     * fall through to, unlike mode/details/span above.
     *
     * @param int $adminId
     * @param array<int, int> $visibleSpaceIds Spaces this reader may still see.
     * @return array{open: bool|null, due: string[], group: string, space: int|null, hierarchy: bool, hideCompleted: bool}
     */
    public function resolveArrange(int $adminId, array $visibleSpaceIds): array
    {
        $arrange = $this->row($adminId)['arrange'] ?? self::ARRANGE_FALLBACK;

        if ($arrange['space'] !== null && !in_array($arrange['space'], $visibleSpaceIds, true)) {
            // A space the reader lost access to since choosing it — the table
            // carries no workspace of its own to check this against, so a
            // foreign id is dropped rather than trusted.
            $arrange['space'] = null;
        }

        return $arrange;
    }

    /**
     * The Arrange state a request, a stored row, or nothing at all might hold,
     * reduced to the one shape both ends agree on.
     *
     * @param mixed $raw An array, a JSON string (a stored row's own shape), or
     *        anything else — which reads back as {@see self::ARRANGE_FALLBACK}.
     * @return array{open: bool|null, due: string[], group: string, space: int|null, hierarchy: bool, hideCompleted: bool}
     */
    public static function canonicalArrange(mixed $raw): array
    {
        if (is_string($raw)) {
            $decoded = json_decode($raw, true);
            $raw = is_array($decoded) ? $decoded : null;
        }

        if (!is_array($raw)) {
            $raw = [];
        }

        // ⚠️ FILTERED TO STRINGS FIRST — `due[][]=x` arrives as a nested array
        // (a query-string quirk, never a genuine choice), and `array_intersect`
        // handed one instead of a string throws rather than simply failing to
        // match it. Filtering first drops it the same way an invented string
        // already was, in place of a 500.
        //
        // ⚠️ THEN INTERSECTED WITH THE CANONICAL LIST, NOT THE OTHER WAY ROUND
        // — fixes the order and drops anything invented, `canonical()`'s own
        // rule above.
        $rawDue = is_array($raw['due'] ?? null) ? array_filter($raw['due'], 'is_string') : [];
        $due = array_values(array_intersect(['none', 'overdue'], $rawDue));

        $space = $raw['space'] ?? null;

        // ⚠️ `filter_var(..., FILTER_VALIDATE_BOOLEAN)`, NOT `(bool)` — a
        // stored/posted "false" or "0" is a STRING, and `(bool) 'false'` is
        // `true`: every non-empty string is truthy in PHP. `FILTER_NULL_ON_FAILURE`
        // is what lets an unreadable value fall through to null below rather
        // than silently becoming `true`.
        //
        // ⚠️ AND THE KEY'S VALUE IS CHECKED FOR NULL FIRST, NOT JUST ITS
        // PRESENCE — `filter_var(null, ..., FILTER_NULL_ON_FAILURE)` reads
        // `null` as the STRING `""`, which this filter recognises as `false`,
        // not as failure. `self::rememberArrange()` stores `open: null`
        // verbatim (§ ARRANGE_FALLBACK's own "never chosen"), so the ROUND
        // TRIP through this same method on the next read — `hydrate()` calls
        // this again on the decoded JSON string, which still HAS the `open`
        // key with a `null` value — would otherwise turn every never-chosen
        // `open` into `false` the moment anything else on the row was saved.
        $open = array_key_exists('open', $raw) && $raw['open'] !== null
            ? filter_var($raw['open'], FILTER_VALIDATE_BOOLEAN, FILTER_NULL_ON_FAILURE)
            : null;
        $hierarchy = array_key_exists('hierarchy', $raw) && $raw['hierarchy'] !== null
            ? filter_var($raw['hierarchy'], FILTER_VALIDATE_BOOLEAN, FILTER_NULL_ON_FAILURE)
            : null;

        return [
            // ⚠️ NULL MEANS "NEVER CHOSEN" — see self::ARRANGE_FALLBACK — so an
            // ABSENT key, or one this could not read as a boolean at all,
            // reads back null and not false.
            'open' => $open,
            'due' => $due === [] ? ['none'] : $due,
            'group' => ($raw['group'] ?? null) === 'priority' ? 'priority' : 'list',
            'space' => is_numeric($space) && (int) $space > 0 ? (int) $space : null,
            // ⚠️ UNLIKE `open`, AN UNREADABLE OR ABSENT VALUE COLLAPSES TO
            // `true` — hierarchy has a real default (flattening is opt IN),
            // where `open`'s "never chosen" has none for this class to guess.
            'hierarchy' => $hierarchy ?? true,
            'hideCompleted' => filter_var($raw['hideCompleted'] ?? false, FILTER_VALIDATE_BOOLEAN),
        ];
    }

    /**
     * @return string
     */
    protected function table(): string
    {
        return 'calendar_preferences';
    }

    /**
     * @return string[]
     */
    protected function columnsRead(): array
    {
        return ['mode', 'span', 'details', 'arrange'];
    }

    /**
     * @param object $row
     * @return array{mode: string, span: int|null, details: string[]}
     */
    protected function hydrate(object $row): array
    {
        // ⚠️ NULL PASSES THROUGH, JUST LIKE `span` BELOW — since
        // `rememberArrange()` can insert this admin's own row with `mode` and
        // `details` left at the column's own NULL (no default, the migration
        // that added `arrange`), a row that has never chosen a mode must read
        // back as "has not said" rather than as the product's default, or
        // `resolve()`'s field-by-field fallback to the everyone row above
        // could never be reached. Only a NON-null, unreadable value collapses
        // to {@see self::FALLBACK_MODE} — a genuinely garbled stored string,
        // never "not written at all".
        $rawMode = $row->mode ?? null;
        $mode = $rawMode === null
            ? null
            : (in_array($rawMode, CalendarWindow::MODES, true) ? $rawMode : self::FALLBACK_MODE);

        return [
            'mode' => $mode,
            // ⚠️ NULL IS "HAS NOT SAID" AND IS PASSED ON AS SUCH. Every row
            // written before this column existed reads back null, and
            // `resolve()` falls through to the product's own width — turning it
            // into a number here would make those rows claim a choice nobody
            // made.
            //
            // ⚠️ AND THE PROPERTY ITSELF MAY BE ABSENT, which is not the same
            // thing and is why this is `?? null` rather than `=== null`. The
            // column is younger than the table: inside a deploy's own migrate
            // window the select can still be answered from a schema without it,
            // and a fixture built from the original migration alone has never
            // had it. `$row->span` there is an "Undefined property" warning and
            // then null anyway — the same answer, arrived at through the log.
            'span' => ($row->span ?? null) === null ? null : (int) $row->span,
            // ⚠️ NULL PASSES THROUGH TOO, the same reason `mode` above does —
            // a row carrying only `arrange` has no `details` opinion either.
            // `self::canonical()` never returns null on its own, so this is
            // checked before handing it off, not inside it.
            'details' => $row->details === null ? null : self::canonical($row->details),
            // ⚠️ `?? null` FOR THE SAME REASON `span` USES IT — the column is
            // younger than the table, and inside a deploy's own migrate
            // window a fixture or a mid-deploy select can still be answered
            // without it. `canonicalArrange(null)` is `self::ARRANGE_FALLBACK`.
            'arrange' => self::canonicalArrange($row->arrange ?? null),
        ];
    }

    /**
     * The row body for one answer.
     *
     * @param string[] $details
     * @param string $mode The one thing a calendar row carries besides the
     *        details. An unknown one is stored as the month, which is what an
     *        unreadable stored one reads back as.
     * @param int|null $span How wide the multi-day window is, clamped to the
     *        range the window itself draws.
     *        ⚠️ NULL LEAVES THE STORED WIDTH ALONE — the column is not written
     *        at all. It is the one field on this row that a post may decline to
     *        mention: only the multi-day window has a width on screen, so every
     *        post from a month or a board sends none, and writing null for them
     *        would erase a choice by ticking a label somewhere else. That is
     *        NOT the bargain the details make ("the whole set, every time"),
     *        and the difference is worth the branch.
     * @return array{mode: string, details: string, span?: int}
     */
    private function columnsWritten(array $details, string $mode, ?int $span = null): array
    {
        if (!in_array($mode, CalendarWindow::MODES, true)) {
            $mode = self::FALLBACK_MODE;
        }

        $columns = [
            'mode' => $mode,
            'details' => implode(',', self::canonical($details)),
        ];

        if ($span !== null) {
            $columns['span'] = max(
                CalendarWindow::MIN_SPAN,
                min(CalendarWindow::MAX_SPAN, $span)
            );
        }

        return $columns;
    }

    /**
     * @return array{mode: string, span: int|null, details: string[]}
     */
    protected function fallback(): array
    {
        // ⚠️ NO `arrange` KEY — unlike mode/details/span, there is no
        // instance-wide Arrange default to fall through to ("the everyone row
        // carries no arrange", plan §3 E). This shape backs `forEveryone()`
        // only, and the funnel it feeds has no Arrange control to prefill.
        return [
            'mode' => self::FALLBACK_MODE,
            'span' => null,
            'details' => self::FALLBACK_DETAILS,
        ];
    }
}
