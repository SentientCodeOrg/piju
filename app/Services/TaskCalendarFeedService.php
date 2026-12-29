<?php

namespace App\Services;

use App\Support\Tenancy\TenantContext;
use App\Contracts\HostClock;
use App\Models\Task;
use App\Models\CalendarFeed;
use App\Models\Space;
use DateTimeImmutable;
use DateTimeZone;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Support\Carbon;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use RuntimeException;
// ⚠️ IMPORTED, AND THAT IS NOT A TIDY-UP. Inside a namespace a bare
// `catch (Throwable $e)` resolves to `App\Services\Throwable` — a class
// that does not exist — so the catch never matches and the young-table guards
// below would be inert while reading as defensive. The rule TaskTimeService
// states at its own import.
use Throwable;

/**
 * Mints, revokes and answers calendar subscriptions.
 *
 * ⚠️ THE TOKEN NAMES A READER, IT DOES NOT GRANT ANYTHING. Every fetch re-asks
 * {@see TaskAccessService::canViewApp()} and reads through
 * `Task::visibleTo()`, so a reader dropped from a space — or from the module, or
 * deactivated — stops seeing its tasks on their calendar's next refresh, with
 * nobody having to remember this table exists. Freezing the answer into the row
 * at mint time is the one mistake that would turn a convenience into a leak
 * that outlives an employment.
 *
 * ⚠️ OWNERSHIP IS THIS CLASS'S JOB. Every mutation goes through one lookup that
 * matches `user_id`, in the shape {@see TaskSavedViewService} established, so
 * no caller can find a row by id and then save it.
 *
 * @package App\Services
 */
class TaskCalendarFeedService
{
    /**
     * How long a fetch may leave `last_used_at` alone.
     *
     * ⚠️ THE TIMESTAMP ANSWERS "IS ANYBODY SUBSCRIBED", not "when exactly".
     * Writing it on every fetch turns an unauthenticated GET into an
     * unconditional write — one UPDATE per subscriber per poll, for ever, so a
     * handful of feeds is thousands of writes a day that only a line on a
     * settings tab ever reads.
     */
    private const USE_STAMP_EVERY_MINUTES = 15;

    /**
     * Whether the last call to {@see tasks()} hit the ceiling.
     *
     * ⚠️ SO THE CAP IS NOT SILENT. A truncated feed is a calendar quietly
     * missing work, with a 200 response and a well-formed document — the one
     * failure a subscriber cannot see and cannot report.
     */
    private bool $truncated = false;

    /**
     * Whether this instance has the time-block column yet — see
     * {@see supportsTimeBlocks()}. Null until asked once.
     */
    private ?bool $hasTimeBlockColumn = null;

    /**
     * Bumped whenever the RENDERED output changes for the same rows.
     *
     * ⚠️ WITHOUT THIS, A DEPLOY IS INVISIBLE TO EVERY SUBSCRIBER. The validator
     * below is built from the tasks and the feed row; add a property to a
     * VEVENT, change how a description reads, fix an escaping bug — none of
     * that moves either, so every client keeps its cached copy of the OLD
     * document until some unrelated task happens to be edited.
     *
     * 2 — time blocks may ride along ({@see blockEvents()}), and `TRANSP` is
     * no longer the same string on every event.
     */
    private const RENDER_REVISION = 2;

    /**
     * @param TaskAccessService $access
     */
    public function __construct(private readonly TaskAccessService $access)
    {
    }

    /**
     * The feeds one admin has minted, newest last.
     *
     * @param int $adminId
     * @return Collection<int, CalendarFeed>
     */
    public function forAdmin(int $adminId): Collection
    {
        return CalendarFeed::query()
            ->where('user_id', $adminId)
            ->with('space')
            ->orderBy('id')
            ->get();
    }

    /**
     * Mint a feed.
     *
     * ⚠️ THE SPACE IS CHECKED HERE AND CHECKED AGAIN ON EVERY FETCH. This one
     * stops a reader minting an address for a board they cannot open — the
     * fetch-time check is what keeps an address minted legitimately from
     * outliving the access it was minted under.
     *
     * @param int $adminId
     * @param string $kind One of CalendarFeed::KINDS.
     * @param string $name
     * @param string|null $scope A MyTaskQuery scope, for kind=mine.
     * @param int|null $spaceId For kind=space.
     * @param bool $includeCompleted
     * @param bool $includeTimeBlocks Whether the reader's own time blocks ride
     *        along from the first fetch. ⚠️ SILENTLY DROPPED ON AN INSTANCE
     *        THAT HAS NOT MIGRATED — see the write below, and see the settings
     *        tab, which draws no box to ask with in that window.
     * @return CalendarFeed
     * @throws RuntimeException When the kind, the space or the ceiling refuses.
     */
    public function create(
        int $adminId,
        string $kind,
        string $name,
        ?string $scope = null,
        ?int $spaceId = null,
        bool $includeCompleted = false,
        bool $includeTimeBlocks = false
    ): CalendarFeed {
        if (!in_array($kind, CalendarFeed::KINDS, true)) {
            throw new RuntimeException('unknown feed kind');
        }

        $count = CalendarFeed::query()->where('user_id', $adminId)->count();
        if ($count >= CalendarFeed::MAX_PER_ADMIN) {
            throw new RuntimeException('feed limit reached');
        }

        if ($kind === CalendarFeed::KIND_SPACE) {
            $spaceId = (int) $spaceId;
            if ($spaceId <= 0 || !$this->access->canView($spaceId, $adminId)) {
                // ⚠️ THE SAME ANSWER FOR "no such space" AND "not yours",
                // which is what the rest of the product does: a distinct
                // refusal confirms a private board exists.
                throw new RuntimeException('space not available');
            }
            $scope = null;
        } else {
            $spaceId = null;
            $scope = CalendarFeed::isKnownScope($scope) ? $scope : MyTaskQuery::SCOPE_ALL;
        }

        $row = [
            'user_id' => $adminId,
            'token' => self::newToken(),
            'kind' => $kind,
            'scope' => $scope,
            'space_id' => $spaceId,
            'name' => self::cleanName($name, $kind),
            'include_completed' => $includeCompleted,
        ];

        // ⚠️ THE KEY IS ADDED, NOT SET TO FALSE, on an instance that has the
        // column — and left out entirely on one that does not. The column is
        // fillable, so naming it here in the window between a deploy's code and
        // its migration is an "unknown column" on the one act that mints an
        // address, and the reader would be told the feed could not be created
        // at all. The tab draws no box in that window either, so nothing the
        // reader asked for is dropped: the pair is one decision, exactly as it
        // is on the update path. {@see supportsTimeBlocks()}.
        //
        // ⚠️ AND GATED HERE RATHER THAN IN THE CONTROLLER, unlike the update.
        // That one writes three things in a row and a throw on the third would
        // land after two had committed, so the skip has to be OUTSIDE the call;
        // this is one INSERT, so there is no half-write to protect and the
        // guard belongs beside the column it is about.
        if ($this->supportsTimeBlocks()) {
            $row['include_time_blocks'] = $includeTimeBlocks;
        }

        return CalendarFeed::create($row);
    }

    /**
     * Issue a new secret for a feed, leaving everything else alone.
     *
     * ⚠️ THE POINT OF THE FEATURE'S SAFETY STORY. "I pasted the address into a
     * shared document" has to have an answer that is not "delete it and rebuild
     * the same feed from scratch"; every subscriber of the old address stops
     * getting anything the moment this returns.
     *
     * @param int $id
     * @param int $adminId
     * @return CalendarFeed
     * @throws RuntimeException When the feed is not this admin's.
     */
    public function regenerate(int $id, int $adminId): CalendarFeed
    {
        $feed = $this->own($id, $adminId);
        $feed->token = self::newToken();
        // Nobody is subscribed to the NEW address yet, and leaving the old
        // timestamp would say somebody is.
        $feed->last_used_at = null;
        $feed->save();

        return $feed;
    }

    /**
     * Rename a feed.
     *
     * @param int $id
     * @param int $adminId
     * @param string $name
     * @return CalendarFeed
     * @throws RuntimeException When the feed is not this admin's.
     */
    public function rename(int $id, int $adminId, string $name): CalendarFeed
    {
        $feed = $this->own($id, $adminId);
        $feed->name = self::cleanName($name, $feed->kind);
        $feed->save();

        return $feed;
    }

    /**
     * Turn finished work on or off for a feed.
     *
     * @param int $id
     * @param int $adminId
     * @param bool $on
     * @return CalendarFeed
     * @throws RuntimeException When the feed is not this admin's.
     */
    public function setIncludeCompleted(int $id, int $adminId, bool $on): CalendarFeed
    {
        $feed = $this->own($id, $adminId);
        $feed->include_completed = $on;
        $feed->save();

        return $feed;
    }

    /**
     * Whether this instance's `task_calendar_feeds` has the time-block column.
     *
     * ⚠️ A YOUNG-COLUMN CHECK, AND IT IS WHAT KEEPS THE SAVE HONEST. Inside a
     * deploy's code-before-migrate window the column is not there, and the
     * update endpoint saves three things in a row — the name, the
     * finished-work switch, and this one. Writing the missing column LAST meant
     * the first two landed and the throw was then reported as "the save
     * failed": a reader told their rename did not happen, staring at a page
     * where it had. Two invariants, and this method exists so both hold at
     * once: **never report failure for a write that landed**, and **never
     * silently drop a change somebody asked for**. The tab draws the box only
     * when this is true, so in that window nothing can be asked for at all.
     *
     * ⚠️ MEMOISED PER INSTANCE. `hasColumn()` is a `DESCRIBE`/`pragma`, and the
     * settings tab asks once per render while the save asks once per POST —
     * but a caller that asked per feed row would turn a list into a query per
     * row.
     *
     * ⚠️ AND IT NEVER THROWS. A database that cannot answer "is this column
     * there" answers "no", which is the same degraded feature the render and
     * the validator already fall back to.
     *
     * ⚠️ IT DIES WITH THE WAVE. Once every instance has run
     * `2026_08_28_090000_add_include_time_blocks_to_task_calendar_feeds`, this
     * check is always true and can be deleted along with the three call sites
     * that read it — exactly as every other young guard in this product is meant
     * to be. Until then it is the difference between a settings tab that lies
     * and one that does not.
     *
     * @return bool
     */
    public function supportsTimeBlocks(): bool
    {
        if ($this->hasTimeBlockColumn === null) {
            try {
                $this->hasTimeBlockColumn = Schema::hasColumn('calendar_feeds', 'include_time_blocks');
            } catch (Throwable $e) {
                $this->hasTimeBlockColumn = false;
            }
        }

        return $this->hasTimeBlockColumn;
    }

    /**
     * Turn the reader's own plan on or off for a feed.
     *
     * ⚠️ ITS OWN METHOD BESIDE {@see setIncludeCompleted()}, not a second
     * argument to it. The two are different questions — "show me tasks I have
     * finished" and "show me the hours I set aside" — and folding them into one
     * setter would mean every caller that only knew about one of them had to
     * name the other, which is how the wrong half gets quietly cleared.
     *
     * ⚠️ THE CALLER ASKS {@see supportsTimeBlocks()} FIRST. This one still
     * throws on an instance without the column — a write into a column that is
     * not there must fail loudly, the rule every block endpoint follows — and
     * the controller's job is not to reach it in that window.
     *
     * @param int $id
     * @param int $adminId
     * @param bool $on
     * @return CalendarFeed
     * @throws RuntimeException When the feed is not this admin's.
     */
    public function setIncludeTimeBlocks(int $id, int $adminId, bool $on): CalendarFeed
    {
        $feed = $this->own($id, $adminId);
        $feed->include_time_blocks = $on;
        $feed->save();

        return $feed;
    }

    /**
     * Revoke a feed. Every subscriber stops receiving anything.
     *
     * @param int $id
     * @param int $adminId
     * @return void
     * @throws RuntimeException When the feed is not this admin's.
     */
    public function delete(int $id, int $adminId): void
    {
        $this->own($id, $adminId)->delete();
    }

    /**
     * The feed a token names, or null.
     *
     * ⚠️ THE MODULE GATE IS RE-ASKED HERE, and it is the only gate this request
     * gets: there is no session, so no middleware can ask it. An admin
     * deactivated or stripped of `module_tasks` is not in
     * `appViewerIds()`, and their address goes dead without anybody editing
     * this table.
     *
     * @param string $token
     * @return CalendarFeed|null
     */
    public function resolve(string $token): ?CalendarFeed
    {
        if (!preg_match('/^[a-f0-9]{' . CalendarFeed::TOKEN_LENGTH . '}$/', $token)) {
            return null;
        }

        /** @var CalendarFeed|null $feed */
        $feed = CalendarFeed::query()->where('token', $token)->with('space')->first();

        if ($feed === null) {
            return null;
        }

        // ⚠️ THE REQUEST HAS NO SESSION, SO IT HAS NO WORKSPACE — and every
        // check below reads one. A calendar client fetches this hourly with no
        // cookie, so SetTenantContext has applied an EMPTY membership list;
        // `canViewApp()` then asks the directory of no workspace and
        // answers no, and a space feed's `canView()` reads `spaces` with no
        // tenant visible under RLS. Both refuse, and the refusal is deliberately
        // indistinguishable from a revoked token — so the feature failed
        // silently and identically for everybody.
        //
        // ⚠️ THE TOKEN IS THE CREDENTIAL, AND THIS IS WHAT IT AUTHENTICATES AS.
        // The memberships come from `tenant_users` for the feed's OWNER, read
        // through TenantContext — never from the URL, which carries nothing but
        // the token. That is the same rule the middleware follows: the active
        // tenant may come from the request, the membership list may not.
        //
        // ⚠️ AND `calendar_feeds` IS READ FIRST, BEFORE ANY OF IT. The table is
        // Category D in Rls::UNPROTECTED — the person's own, pointing into an
        // workspace — so the row above is visible with no context at all,
        // which is what makes the owner knowable here.
        TenantContext::apply(TenantContext::membershipsFor((int) $feed->user_id));

        if (!$this->access->canViewApp((int) $feed->user_id)) {
            return null;
        }

        if ($feed->kind === CalendarFeed::KIND_SPACE
            && !$this->access->canView((int) $feed->space_id, (int) $feed->user_id)) {
            return null;
        }

        return $feed;
    }

    /**
     * The tasks a feed answers with.
     *
     * ⚠️ DATED WORK ONLY, AND THAT IS THE FEATURE'S EDGE. A calendar has
     * nowhere to draw a task with no date, so the feed cannot be a to-do list —
     * and the narrowing happens in SQL, or a board with ten thousand undated
     * tasks would be loaded whole to throw nearly all of it away.
     *
     * @param CalendarFeed $feed
     * @return Collection<int, Task>
     */
    public function tasks(CalendarFeed $feed): Collection
    {
        $query = $this->scopedQuery($feed)->with(['space', 'spaces', 'labels']);

        $ceiling = self::maxEvents();

        $rows = $query
            // ⚠️ BY WHEN THE WORK BEGINS, not by when it is due — `start_date`
            // first, and the due date only for the tasks that have no start.
            // Ordering by the deadline sorted a fortnight of work that began
            // last week as though it were a month away, so the ceiling below
            // dropped the task somebody is doing TODAY and kept single-day
            // tasks months out. Soonest-first only protects this week if
            // "soonest" means the first day the task appears on the calendar.
            ->orderByRaw('COALESCE(tasks.start_date, tasks.due_date)')
            ->orderBy('tasks.id')
            // ⚠️ ONE MORE THAN THE CEILING, which is the whole detection: a
            // result of exactly the ceiling cannot be told from a feed that was
            // cut, and a COUNT would be a second query on every poll.
            ->limit($ceiling + 1)
            ->get();

        $this->truncated = $rows->count() > $ceiling;

        if ($this->truncated) {
            // The only place this is visible. Nothing in the document says a
            // calendar is short, so the log is what makes it findable when
            // somebody reports work missing from their week.
            error_log(sprintf(
                'tasks feed %d: truncated at %d events (feed carries more)',
                (int) $feed->id,
                $ceiling
            ));
        }

        return $rows->take($ceiling)->values();
    }

    /**
     * Whether the last {@see tasks()} or {@see render()} hit the ceiling.
     *
     * @return bool
     */
    public function wasTruncated(): bool
    {
        return $this->truncated;
    }

    /**
     * A cheap validator for the document a feed would render right now.
     *
     * ⚠️ SO A CONDITIONAL REQUEST NEED NOT RENDER ANYTHING. The ETag used to be
     * an MD5 of the finished calendar, which meant every unchanged hourly poll
     * ran the whole query with its eager loads, built the whole document, and
     * threw it away to answer 304 — all of the cost, none of the saving. This
     * is one aggregate over the same scope.
     *
     * ⚠️ IT HAS TO MOVE WHENEVER THE BYTES WOULD. The tally catches a task
     * added, removed or dropping out of the window; `MAX(updated_at)` catches
     * one edited, completed or rescheduled; the feed's own name and
     * `updated_at` catch a rename or an `include_completed` switch; and
     * {@see RENDER_REVISION} catches US changing what a task renders as.
     *
     * @param CalendarFeed $feed
     * @return string
     */
    public function version(CalendarFeed $feed): string
    {
        $row = $this->scopedQuery($feed)
            ->reorder()
            // ⚠️ `select()`, NOT `selectRaw()`, AND THAT IS THE WHOLE
            // STATEMENT. `selectRaw()` APPENDS: a `space` feed reaches this
            // through {@see Task::scopeInSpace()}, which projects `tasks.*` and
            // two columns off the join, so the appended form asks for three
            // aggregates *beside* every task column and no GROUP BY. MySQL
            // answers that (it invents a row) with ONLY_FULL_GROUP_BY off, which
            // is why it was written this way in Sentient OS; PostgreSQL refuses
            // it outright:
            //
            //     SQLSTATE[42803]: column "tasks.id" must appear in the GROUP BY
            //     clause or be used in an aggregate function
            //
            // -- an unauthenticated GET answered 500, so every subscriber's
            // calendar stops refreshing. `select()` REPLACES the list (and
            // clears the select bindings with it), which is what makes this one
            // aggregate over the scope rather than a projection dragging
            // `tasks.*` along.
            ->select(DB::raw(
                'COUNT(*) as feed_tally,'
                . ' MAX(tasks.updated_at) as feed_latest,'
                . ' MAX(tasks.id) as feed_top'
            ))
            ->first();

        // ⚠️ THE BLOCKS ARE IN THE VALIDATOR OR THE FEATURE IS BROKEN. The
        // aggregate above is over `tasks` alone, so a block created, moved,
        // resized or ticked would move nothing — and the subscriber would be
        // answered 304 while their calendar had changed, which is the exact
        // failure the "same set" rule below the docblock exists to prevent.
        // Absent (the toggle off, or the table not there yet) it contributes a
        // stable empty string, so a feed that carries no blocks has the same
        // tag it always had.
        $blocks = $feed->include_time_blocks ? $this->blockSignature($feed) : '';

        return md5(implode('|', [
            self::RENDER_REVISION,
            (int) $feed->id,
            (string) $feed->name,
            (string) $feed->updated_at,
            (int) ($row->feed_tally ?? 0),
            (string) ($row->feed_latest ?? ''),
            (int) ($row->feed_top ?? 0),
            $blocks,
            self::maxEvents(),
            self::completedDays(),
            self::timezone((int) $feed->user_id),
        ]));
    }

    /**
     * A fingerprint of the blocks this feed would publish, or an empty string.
     *
     * ⚠️ YOUNG-TABLE GUARDED, AND THAT IS WHY IT IS NOT INLINE. A deploy checks
     * out code before it migrates, and inside that window every read of
     * `task_time_blocks` throws — on THIS path a throw is a 500 for an
     * unauthenticated GET that several calendar clients answer by
     * unsubscribing. Degrading to "no blocks" is the same answer the reader
     * gets from the rest of the feature in that window, and the tag fills in on
     * its own when the migration lands.
     *
     * ⚠️ THE SAME BOUNDARY {@see blockEvents()} READS, resolved by one method
     * so the document and the validator cannot be built from two different
     * sets. {@see scopedQuery()}'s own docblock states the rule for the tasks
     * half; this is the block half of it.
     *
     * ⚠️ AND IT HAS TWO HALVES, BECAUSE A BLOCK'S BYTES COME FROM TWO TABLES.
     * The block aggregate catches one created, moved, resized, ticked or
     * removed. It catches NOTHING about the task a block names — and a task
     * block's `SUMMARY` is that task's LIVE title, resolved through the owner's
     * `visibleTo()` at render. So a rename, or the owner being taken off that
     * task's board, changes the document with nothing in `task_time_blocks`
     * moving at all.
     *
     * The feed's own task aggregate does not cover it either, which is the part
     * that is easy to miss: a block may plan a task **outside this feed's
     * scope** — a `space` feed for Ops, a block on somebody's own board — and
     * that task is in no aggregate the feed already computes. Left alone, the
     * subscriber would keep a stale name for ever on 304s, and (worse) would
     * never receive the REDACTION when access was taken away.
     *
     * ⚠️ THE SECOND HALF IS SCOPED, and that is what makes "access lost" move
     * it: `Task::visibleTo()` over the ids the blocks name, so a task the owner
     * can no longer see drops out of the count and the tag moves. A rename moves
     * `MAX(updated_at)`; binning does both.
     *
     * @param CalendarFeed $feed
     * @return string
     */
    private function blockSignature(CalendarFeed $feed): string
    {
        $adminId = (int) $feed->user_id;
        $from = self::blocksFromDay();

        try {
            $blocks = app(TaskTimeBlockService::class);
            $signature = $blocks->signatureFrom($adminId, $from);
            $tasks = self::visibleTaskSignature($adminId, $blocks->taskIdsFrom($adminId, $from));
        } catch (Throwable $e) {
            return '';
        }

        return implode(',', [$signature['tally'], $signature['latest'], $signature['top'], $tasks]);
    }

    /**
     * What the tasks these blocks name look like, to this reader, right now.
     *
     * ⚠️ CHUNKED BY 200, the bound {@see TaskTimeBlockService::plannedMinutesFor()}
     * already spends on the same shape: an unchunked `whereIn` over a busy
     * planner's sixty days does not degrade, it blows the packet limit and
     * aborts a read that is meant to be the CHEAP half of a poll.
     *
     * ⚠️ THROUGH `visibleTo()` LIKE EVERY OTHER TASK READ IN THIS PRODUCT. Here
     * it is load-bearing rather than habit: the scope is what makes losing
     * access move the tag, because the row simply stops being counted.
     *
     * @param int $adminId
     * @param array<int, int> $taskIds
     * @return string Empty when the blocks name no task at all.
     */
    private static function visibleTaskSignature(int $adminId, array $taskIds): string
    {
        if ($taskIds === []) {
            return '';
        }

        $seen = 0;
        $latest = '';

        foreach (array_chunk($taskIds, 200) as $chunk) {
            // access-checked: `Task::visibleTo()` scopes the aggregate to what
            // this one admin may currently see, which is the same question the
            // render asks before it prints a title.
            $row = Task::visibleTo($adminId)
                ->whereIn('tasks.id', $chunk)
                ->reorder()
                ->selectRaw('COUNT(*) AS seen, MAX(tasks.updated_at) AS latest')
                ->first();

            $seen += (int) ($row->seen ?? 0);
            $latest = max($latest, (string) ($row->latest ?? ''));
        }

        return $seen . ':' . $latest;
    }

    /**
     * The filtered query both {@see tasks()} and {@see version()} ask.
     *
     * ⚠️ ONE DEFINITION OF "WHAT IS IN THIS FEED". A validator built from a
     * different set than the document is worse than no validator: it answers
     * 304 while the calendar has changed, and the subscriber keeps the stale
     * week until something else happens to move the tag.
     *
     * ⚠️ NO EAGER LOADS AND NO ORDER HERE. `version()` selects aggregates, and
     * eager loading against a row that is a COUNT rather than a task would run
     * a second query keyed on nothing.
     *
     * @param CalendarFeed $feed
     * @return Builder
     */
    private function scopedQuery(CalendarFeed $feed): Builder
    {
        $adminId = (int) $feed->user_id;

        $query = $feed->kind === CalendarFeed::KIND_SPACE
            ? Task::visibleTo($adminId)
                ->inSpace((int) $feed->space_id)
                // The space's own calendar draws top-level tasks; a feed that
                // added every sub-task would disagree with the page it is a
                // copy of, on the one screen where the reader can check.
                ->topLevel()
            : $this->minePlate($adminId, (string) $feed->scope);

        $query->where(function (Builder $dated): void {
            $dated->whereNotNull('tasks.due_date')
                ->orWhereNotNull('tasks.start_date');
        });

        if ($feed->include_completed) {
            // ⚠️ BOUNDED EVEN WHEN ASKED FOR. "Show me what I finished" means
            // recently; every completion since the product shipped is a calendar
            // that takes a minute to sync and answers nobody's question.
            $cutoff = Carbon::now()->subDays(self::completedDays())->startOfDay();
            $query->where(function (Builder $done) use ($cutoff): void {
                $done->whereNull('tasks.completed_at')
                    ->orWhere('tasks.completed_at', '>=', $cutoff);
            });
        } else {
            $query->whereNull('tasks.completed_at');
        }

        return $query;
    }

    /**
     * Render a feed as an iCalendar document.
     *
     * @param CalendarFeed $feed
     * @param string $host The UID domain.
     * @param string|null $linkBase Absolute app root for task links, or null to
     *        emit no URL at all.
     * @return string
     */
    public function render(CalendarFeed $feed, string $host, ?string $linkBase = null): string
    {
        $timezone = self::timezone((int) $feed->user_id);
        $now = new DateTimeImmutable('now', new DateTimeZone('UTC'));

        $events = [];
        $tasks = $this->tasks($feed);

        // ⚠️ ONE QUERY FOR THE WHOLE FEED, NOT ONE PER TASK — R1 of
        // dev-docs/2026-09-25-multiple-task-reminders.md: the feed is per
        // subscriber, so it is exactly THAT user's own `task_reminders` rows,
        // batched by task id the same way `editableAmong()` batches
        // `space_links` for the sync feed's attachments.
        $reminders = \App\Models\TaskReminder::query()
            ->where('user_id', (int) $feed->user_id)
            ->whereIn('task_id', $tasks->pluck('id')->all())
            ->orderBy('id')
            ->get(['task_id', 'offset_minutes', 'at'])
            ->groupBy('task_id');

        // ⚠️ THE FEED NAMES BOARDS ITS OWNER CAN SEE — see row().
        $visible = $this->access->visibleSpaceIds((int) $feed->user_id);

        foreach ($tasks as $task) {
            $event = TaskIcsEvent::from(
                self::row($task, $reminders->get((int) $task->id, collect()), $visible),
                $timezone,
                $linkBase === null ? null : rtrim($linkBase, '/') . '/items/' . (int) $task->id . '/open',
                $now
            );

            if ($event !== null) {
                $events[] = $event;
            }
        }

        // ⚠️ THE BLOCKS SPEND WHAT IS LEFT OF THE SAME CEILING, not one of
        // their own. `maxEvents()` is a ceiling on the RESPONSE — a document a
        // client fetches hourly, per subscriber, for ever — and two ceilings
        // side by side would quietly double it. Tasks are read first because
        // that is what a feed was for before this switch existed: turning
        // blocks on must not push somebody's deadlines out of their calendar.
        foreach ($this->blockEvents($feed, self::maxEvents() - count($events), $timezone, $linkBase, $now) as $event) {
            $events[] = $event;
        }

        return TaskIcsCalendar::render($events, (string) $feed->name, $host, $timezone, $now);
    }

    /**
     * The owner's own time blocks, as events, when the feed asks for them.
     *
     * ⚠️ THE OWNER'S, AND ONLY EVER THE OWNER'S. A block is personal by
     * construction — {@see TaskTimeBlockService} is `WHERE user_id = ?`
     * throughout — so a `space` feed, which several people may subscribe to,
     * still publishes the blocks of the ONE admin who minted it and nobody
     * else's. That is the same thing the feed already promises about its
     * tasks (it answers with its owner's eyes), said about a table that has no
     * cross-admin read path at all.
     *
     * ⚠️ THE TITLE IS RESOLVED THROUGH THE OWNER'S `visibleTo()`, in one batch,
     * by the class that already owns that decision. A task block stores no
     * words — losing sight of the task loses the words with it, and what goes
     * out is the same redacted line the chip draws
     * ({@see TimeBlockReader::taskTitles()}). Nothing to scrub, because nothing
     * was stored.
     *
     * ⚠️ AND IT NEVER THROWS. `task_time_blocks` is a young table and this is
     * the product's one unauthenticated GET: a 500 here is a subscriber whose
     * client may unsubscribe them from a feed that will be fine in a minute.
     * A feed without blocks is exactly what the reader had yesterday.
     *
     * @param CalendarFeed $feed
     * @param int $budget How many more events the response may carry.
     * @param string $timezone
     * @param string|null $linkBase Absolute app root, or null to emit no URL.
     * @param DateTimeImmutable $now DTSTAMP fallback.
     * @return array<int, array<string, mixed>>
     */
    private function blockEvents(
        CalendarFeed $feed,
        int $budget,
        string $timezone,
        ?string $linkBase,
        DateTimeImmutable $now
    ): array {
        if (!$feed->include_time_blocks || $budget < 1) {
            return [];
        }

        $adminId = (int) $feed->user_id;

        try {
            $blocks = app(TaskTimeBlockService::class)
                // One more than the budget, which is the whole truncation
                // detection — tasks() explains why a COUNT would be a second
                // query on every poll. It is meaningful here only because the
                // trashed filter is in SQL: a row filtered out afterwards would
                // eat the +1 and report a cut feed as whole.
                ->fromDay($adminId, self::blocksFromDay(), self::today(), $budget + 1);

            $titles = app(TimeBlockReader::class)->taskTitles($adminId, $blocks);
        } catch (Throwable $e) {
            return [];
        }

        if ($blocks->count() > $budget) {
            error_log(sprintf(
                'tasks feed %d: truncated at %d events (time blocks did not all fit)',
                (int) $feed->id,
                self::maxEvents()
            ));

            $this->truncated = true;
            // ⚠️ THE CUT COMES OFF THE FAR PAST, because fromDay() hands back
            // everything upcoming first and then walks the past backwards. A
            // plain `take()` on an earliest-first list would have dropped
            // tomorrow to keep a morning two months gone.
            $blocks = $blocks->take($budget);
        }

        // ⚠️ ONE WORD, RESOLVED ONCE. Several clients colour by CATEGORIES, and
        // "which of these is a plan and which is a deadline" is the first
        // question a merged calendar raises. `app.time_block` is the product's
        // own name for the thing — EN "Time block", IT "Fascia", ES "Franja".
        $category = (string) __('app.time_block');
        $missing = (string) __('app.time_block_task_unavailable');

        $events = [];

        foreach ($blocks as $block) {
            $taskId = $block->task_id === null ? null : (int) $block->task_id;
            $seen = $taskId !== null && array_key_exists($taskId, $titles);

            $event = TaskIcsEvent::fromTimeBlock(
                [
                    'id' => (int) $block->id,
                    // The three-way title TimeBlockReader::titleFor() draws,
                    // said once more here because the feed has no chip to ask.
                    'title' => $taskId === null
                        ? (string) $block->title
                        : ($seen ? $titles[$taskId] : $missing),
                    'block_date' => $block->block_date,
                    'start_time' => $block->start_time,
                    'duration_minutes' => $block->duration_minutes,
                    'completed_at' => $block->completed_at,
                    // ⚠️ A LINK ONLY WHERE THE WORDS ARE, the rule
                    // TimeBlockReader::openUrlFor() states: one visibility
                    // answer decides both, so a redacted block carries no way
                    // in either. `/tasks/items/{id}/open` is the product's one
                    // stable link to a task, and the same one a task event in
                    // this very feed uses.
                    'url' => $seen && $linkBase !== null
                        ? rtrim($linkBase, '/') . '/items/' . $taskId . '/open'
                        : null,
                    'category' => $category,
                    'updated_at' => $block->updated_at,
                    'created_at' => $block->created_at,
                ],
                $timezone,
                $now
            );

            if ($event !== null) {
                $events[] = $event;
            }
        }

        return $events;
    }

    /**
     * The earliest day a published block may sit on.
     *
     * ⚠️ THE FEED'S OWN BACKWARD HORIZON, REUSED RATHER THAN INVENTED. A
     * calendar draws the past, so a block that has already happened belongs in
     * it — but this feed already owns exactly one number for how far back it
     * looks at things that are over, and answering "how far back do blocks go"
     * with a second number would be two settings for one question.
     *
     * ⚠️ BACKWARD ONLY. Forward is unbounded, the way a task's due date is:
     * next month's plan is the half of a planner anybody actually looks at.
     *
     * @return string `Y-m-d`.
     */
    private static function blocksFromDay(): string
    {
        return Carbon::now()->subDays(self::completedDays())->startOfDay()->format('Y-m-d');
    }

    /**
     * Today, as the boundary between what is upcoming and what is over.
     *
     * ⚠️ READ HERE RATHER THAN IN {@see TaskTimeBlockService}, which keeps no
     * clock of its own — the split {@see DayAgenda::from()} makes for the same
     * reason, so every boundary in that class is a test case.
     *
     * @return string `Y-m-d`.
     */
    private static function today(): string
    {
        return Carbon::now()->format('Y-m-d');
    }

    /**
     * Record that somebody's calendar actually fetched this.
     *
     * ⚠️ A BARE UPDATE, NOT `save()` — AND `toBase()`, WHICH IS THE WHOLE
     * POINT. An Eloquent `update()` carries `updated_at` along with whatever
     * you pass it, exactly as `save()` would, so writing the stamp through the
     * model builder made every poll look like an edit of the feed itself. That
     * is not cosmetic: {@see version()} hashes `updated_at`, so the stamp moved
     * the ETag, and the next poll re-rendered a document that had not changed —
     * a subscriber who never receives a 304, for ever, which is the exact cost
     * the cheap validator exists to avoid. `toBase()` drops the model layer and
     * writes the one column named here.
     *
     * ⚠️ AND NOT ON EVERY FETCH — see {@see USE_STAMP_EVERY_MINUTES}. The write
     * is skipped while the stored stamp is still recent, which answers the only
     * question the column exists for at a fraction of the writes, and keeps an
     * unauthenticated GET from being an unconditional write path.
     *
     * @param CalendarFeed $feed
     * @return void
     */
    public function markUsed(CalendarFeed $feed): void
    {
        $now = Carbon::now();
        $last = $feed->last_used_at;

        if ($last !== null && $last->greaterThan($now->copy()->subMinutes(self::USE_STAMP_EVERY_MINUTES))) {
            return;
        }

        // ⚠️ THE STALENESS IS RE-STATED IN THE WHERE, not only checked above:
        // two clients polling the same address in the same second would both
        // pass the check, and the second write would be pure contention on a
        // row somebody else's request is already holding.
        CalendarFeed::query()
            ->where('id', (int) $feed->id)
            ->where(function ($stale) use ($now): void {
                $stale->whereNull('last_used_at')
                    ->orWhere(
                        'last_used_at',
                        '<=',
                        $now->copy()->subMinutes(self::USE_STAMP_EVERY_MINUTES)
                    );
            })
            // ⚠️ `toBase()`: see the docblock. Without it Eloquent appends
            // `updated_at` and the fetch stamp moves the ETag.
            ->toBase()
            ->update(['last_used_at' => $now]);

        $feed->last_used_at = $now;
    }

    /**
     * A fresh 256-bit token as 64 hex characters.
     *
     * ⚠️ `random_bytes()`, NOT `uniqid()` OR `Str::random()`. This string is the
     * entire credential: it is guessed once and read forever after.
     *
     * @return string
     */
    public static function newToken(): string
    {
        return bin2hex(random_bytes(32));
    }

    /**
     * The My Tasks half, as the page itself builds it.
     *
     * ⚠️ THE PERSONAL SPACE IS LOOKED UP, NEVER MADE — unlike everywhere else
     * in the product, where `TaskSpaceService::personalFor()` creates one on
     * first use. Two reasons, and either alone would be enough:
     *
     *   - This runs on an UNAUTHENTICATED GET. The feed endpoint's promise is
     *     that the only thing it writes is `last_used_at`; a board conjured by
     *     a calendar client polling in the night breaks that promise.
     *   - `personalFor()` requires module EDIT, and this tab deliberately does
     *     not: a view-only admin subscribing to work assigned to them would
     *     have met a TaskAccessDenied on every fetch.
     *
     * A reader who has never opened My Tasks simply has no personal lane yet,
     * which is the truth — there is nothing on that board to list.
     *
     * @param int $adminId
     * @param string $scope
     * @return Builder
     */
    private function minePlate(int $adminId, string $scope): Builder
    {
        // ⚠️ THROUGH `visibleTo()` LIKE EVERY OTHER READ IN THIS PRODUCT, even
        // though `personal_user_id` already keys the row to the asker. The
        // scope guard (`TaskQueryScopeTest`) is right to insist: a read that
        // looks obviously safe is exactly the one that gets copied to a place
        // where it is not, and an admin's own space is always in their own
        // visible set, so the scope costs nothing here.
        $personalId = (int) (Space::visibleTo($adminId)
            ->where('personal_user_id', $adminId)
            ->value('id') ?? 0);
        $scope = CalendarFeed::isKnownScope($scope) ? $scope : MyTaskQuery::SCOPE_ALL;

        $query = Task::visibleTo($adminId)
            ->where(function (Builder $outer) use ($adminId, $personalId, $scope): void {
                if ($scope !== MyTaskQuery::SCOPE_ASSIGNED) {
                    $outer->orWhere(function (Builder $own) use ($personalId): void {
                        $own->whereExists(function ($linked) use ($personalId): void {
                            $linked->from('space_links')
                                ->whereColumn('space_links.task_id', 'tasks.id')
                                ->where('space_links.space_id', $personalId)
                                ->where('space_links.is_listed', true);
                        })->whereNull('tasks.parent_task_id');
                    });
                }

                if ($scope !== MyTaskQuery::SCOPE_PERSONAL) {
                    // ⚠️ SUB-TASKS INCLUDED HERE, unlike the lane above. A
                    // sub-task assigned to somebody with a deadline of its own
                    // is their work, and My Tasks lists it for the same reason.
                    $outer->orWhere('tasks.assigned_to', $adminId);
                }
            });

        return $query;
    }

    /**
     * One task as the flat shape {@see TaskIcsEvent} reads.
     *
     * @param Task $task
     * @param \Illuminate\Support\Collection<int, \App\Models\TaskReminder>|null $reminders
     *        This feed's subscriber's own `task_reminders` rows on this task —
     *        R1 of dev-docs/2026-09-25-multiple-task-reminders.md.
     * @param array<int, int> $visibleSpaceIds The feed owner's boards. ⚠️ The
     *        `Space:` line and the category name one of THEM, never a private
     *        home a linked task came from — {@see Task::shownSpace()}. The
     *        URL is a credential that travels; the name must not with it.
     * @return array<string, mixed>
     */
    private static function row(Task $task, ?\Illuminate\Support\Collection $reminders = null, array $visibleSpaceIds = []): array
    {
        $reminders ??= collect();

        $labels = $task->relationLoaded('labels')
            ? $task->labels->map(static fn ($label): string => (string) $label->name)->all()
            : [];

        return [
            'id' => (int) $task->id,
            'title' => (string) $task->title,
            // ⚠️ THE MARKDOWN SOURCE, TRUNCATED, not the rendered HTML. An ICS
            // DESCRIPTION is plain text — a client that draws HTML at all is the
            // exception — and a long body pushes the task's own link out of
            // sight in the clients that show a preview.
            //
            // ⚠️ AND MENTIONS RESOLVED FIRST. A stored `<@18>` has no chip to
            // become here — there is no renderer between this and a calendar
            // app's own screen — so TaskMentions::plain() is what stands
            // between a subscriber and a literal `<@18>` in their calendar.
            'description' => self::trim(TaskMentions::plain((string) ($task->description ?? ''))),
            'start_date' => $task->start_date,
            'due_date' => $task->due_date,
            'due_time' => $task->due_time,
            'duration_minutes' => $task->duration_minutes,
            'reminder_offsets_minutes' => $reminders->whereNotNull('offset_minutes')->map(fn ($r): int => (int) $r->offset_minutes)->values()->all(),
            'reminder_ats' => $reminders->whereNotNull('at')->map(fn ($r): string => $r->at->copy()->setTimezone('UTC')->toIso8601String())->values()->all(),
            'priority' => (string) $task->priority,
            'completed_at' => $task->completed_at,
            'space_name' => (string) ($task->shownSpace($visibleSpaceIds)?->name ?? ''),
            'labels' => $labels,
            'updated_at' => $task->updated_at,
            'created_at' => $task->created_at,
        ];
    }

    /**
     * The row this admin owns, or a refusal.
     *
     * @param int $id
     * @param int $adminId
     * @return CalendarFeed
     * @throws RuntimeException
     */
    private function own(int $id, int $adminId): CalendarFeed
    {
        /** @var CalendarFeed|null $feed */
        $feed = CalendarFeed::query()
            ->where('id', $id)
            ->where('user_id', $adminId)
            ->first();

        if ($feed === null) {
            throw new RuntimeException('feed not found');
        }

        return $feed;
    }

    /**
     * A stored name: trimmed, bounded, and never empty.
     *
     * @param string $name
     * @param string $kind
     * @return string
     */
    private static function cleanName(string $name, string $kind): string
    {
        $clean = trim(preg_replace('/\s+/u', ' ', $name) ?? '');

        if ($clean === '') {
            $clean = $kind === CalendarFeed::KIND_SPACE
                ? (string) __('app.feed_default_space_name')
                : (string) __('app.feed_default_mine_name');
        }

        return mb_substr($clean, 0, CalendarFeed::NAME_MAX);
    }

    /**
     * A description, cut to something a calendar can show.
     *
     * @param string $body
     * @return string
     */
    private static function trim(string $body): string
    {
        $body = trim($body);

        if (mb_strlen($body) <= 500) {
            return $body;
        }

        return mb_substr($body, 0, 500) . '…';
    }

    /**
     * How far back finished work is shown, in days.
     *
     * @return int
     */
    private static function completedDays(): int
    {
        $days = (int) config('tasks.feeds.completed_days', 60);

        return max(1, $days);
    }

    /**
     * The most events one feed will carry.
     *
     * ⚠️ A CEILING ON A RESPONSE, not on a workload. A calendar client fetches
     * this hourly, over a connection nobody is watching; an unbounded feed on
     * the busiest board is a slow query and a megabyte, every hour, per
     * subscriber.
     *
     * @return int
     */
    private static function maxEvents(): int
    {
        $max = (int) config('tasks.feeds.max_events', 2000);

        return max(1, $max);
    }

    /**
     * The zone the feed's days are drawn in.
     *
     * @return string
     */
    private static function timezone(?int $userId = null): string
    {
        // ⚠️ THE SUBSCRIBER'S ZONE. This document is read by somebody else's
        // calendar application, and a VTIMEZONE naming the instance's zone puts
        // every dated task an offset away from the day it is due. It was
        // `config('app.timezone')` — UTC here — so a task due on the 3rd landed
        // late on the 2nd for a reader in Rome.
        //
        // ⚠️ IT IS PART OF THE ETAG (see the render revision above), which is
        // what makes a reader changing their zone re-render rather than serve a
        // 304 of the old offsets.
        if ($userId !== null && $userId > 0) {
            try {
                return app(HostClock::class)->timezoneFor($userId)->getName();
            } catch (\Throwable) {
                // No container, or no binding: the product default below.
            }
        }

        $zone = (string) config('piju.timezone', 'UTC');

        return $zone !== '' ? $zone : 'UTC';
    }
}
