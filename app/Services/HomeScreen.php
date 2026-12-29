<?php

namespace App\Services;

use App\Contracts\HostClock;
use App\Http\Controllers\Concerns\ReadsCalendarFeeds;
use App\Models\Task;
use App\Support\Formatter;
use App\Support\Tenancy\Lens;
use App\Support\Tenancy\Workspaces;
use Closure;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
// ⚠️ IMPORTED, and the two bookend guards below are why it has to be: a bare
// `catch (Throwable)` inside this namespace catches `App\Services\Throwable`,
// which is nothing, and has shipped in this product before. Carried here with
// the guards it describes — `MyTasksController` has no `catch` left.
use Throwable;

/**
 * The front page's own sentences, rows, dates, numbers and hrefs — everything
 * `resources/js/ui/app/HomeView.tsx` draws, built once here instead of once
 * per partial in a template.
 *
 * The twin of {@see SpacesScreen} and {@see SearchScreen}: one public entry
 * point, collaborators resolved through the container, and **a screen computes
 * none of it**. Every string is `__()`/`trans_choice()`'s, every date is
 * {@see DueLabel}'s or Carbon's, every share is worked out here — the five
 * inline computations `home-card-badges`, `home-card-space`, `home-task-row`,
 * `home-board` and `home-card-today_plan` used to make in Blade come with it.
 *
 * ⚠️ IT IS AN INSTANCE BEHIND A STATIC DOOR, UNLIKE ITS TWO SIBLINGS, AND THE
 * REASON IS {@see ReadsCalendarFeeds}. The Today card's three feeds — this
 * reader's blocks, their Google meetings, their subscribed ones — live in a
 * controller trait whose methods are protected INSTANCE methods, shared with
 * `/plan` so that "a block is asked for by DAY and an event by RANGE" has one
 * copy. A static builder cannot reach them, and a second copy of the window
 * rules is exactly what that trait exists to prevent. The trait touches no
 * `$this` of its own, so one instance per request is the whole of the
 * adaptation.
 *
 * ⚠️ EVERY TOP-LEVEL PROP IS A CLOSURE, AND EVERY CLOSURE RE-APPLIES THE LENS.
 * A bare `Closure` prop is resolved by Inertia in `toResponse()` — after the
 * controller has returned and after {@see \App\Http\Controllers\Concerns\NarrowsToWorkspace::underLens()}'s
 * `finally` has cleared {@see Lens} — which is precisely the trap
 * {@see SpacesScreen}'s docblock records about `Inertia::optional()`. So each
 * prop narrows for its own duration and restores what it found
 * ({@see self::lensed()}). What that buys is the thing the lazy prop is for:
 * `router.visit(…, { only: ['links','customise'] })` runs the catalogue reads
 * and no others. What it must never buy is a page read outside the reader's
 * chosen workspace.
 *
 * ⚠️ AND THE SHARED READS ARE MEMOISED ({@see self::once()}), because the
 * bundles overlap: `layout`, `customise` and `cards` all need the space-card
 * resolution, and `needsYou`, `dueSoon` and `cards` all need the one
 * `editableAmong()` call that primes the board links for the whole page. The
 * memo is filled under the lens by whichever prop asks first, and the lens
 * cannot change inside one request.
 *
 * ⚠️ NO ID-KEYED SIDE MAP CROSSES THE WIRE. `editableIds`, `repeatingIds` and
 * `filePreviews` are `[id => value]` lookups a Blade partial indexes into;
 * each collapses into a field on the row it describes (`canEdit`, `repeats`,
 * `previewKind`). A page-level map is a prop one card forgets to thread, and
 * it fails silently — every row drawn as not-editable, which is a menu lying
 * about itself.
 *
 * ⚠️ AND NO RAW ELOQUENT MODEL DOES EITHER. `spaces`, `urgent`, `soon`,
 * `approvals`, `blocked`, `files`, `notes` and `pinnedNotes` are
 * `Collection<Model>` in the controller and finished arrays here.
 *
 * @package App\Services
 */
final class HomeScreen
{
    use ReadsCalendarFeeds;

    /**
     * How many rows a card opens with, the rest rendered and hidden.
     *
     * ⚠️ A VIEW DECISION KEPT ON THE SERVER, and `home-card-today_plan`'s old
     * `$foldRows = 3` is where it was. The digest still sends five: none of
     * these cards has a "see all" to link to — there is no cross-board files
     * page, no notes page and no notification inbox — so a row cut here is a
     * row with nowhere left to reach it from.
     */
    public const FOLD_ROWS = 3;

    /** The reader's own switch for swipe gestures on a phone; `'0'` is off. */
    public const SWIPES_KEY = 'home_swipes';

    /** The checklist's state once it is over: `'dismissed'` or `'done'`. */
    public const CHECKLIST_KEY = 'home_checklist';

    /** How long after signing up the getting-started checklist is offered. */
    private const CHECKLIST_DAYS = 30;

    /** The `/mine` list a masthead chip and the Needs-you footer both open: by due date, done hidden. */
    private const DUE_LIST = '/mine?view=list&group=due&done=hide';

    /** @var array<string, mixed> */
    private array $memo = [];

    private function __construct(
        private readonly Request $request,
        private readonly int $adminId,
        private readonly ?int $lens,
    ) {
    }

    /**
     * Everything the Home page is made of, as lazy props.
     *
     * ⚠️ CALLED INSIDE `underLens()` AND CHEAP ON PURPOSE. This method reads
     * nothing; it assembles thirteen closures, each of which narrows to the
     * same lens when Inertia resolves it. See the class docblock.
     *
     * @param Request $request
     * @param int $adminId
     * @param int|null $lens The workspace `?workspace=` asked for, already
     *        checked against this reader's memberships by
     *        {@see \App\Http\Controllers\Concerns\NarrowsToWorkspace::workspaceLens()}.
     * @return array<string, Closure>
     */
    public static function for(Request $request, int $adminId, ?int $lens = null): array
    {
        $screen = new self($request, $adminId, $lens);

        return [
            'masthead' => $screen->lensed(fn (): array => $screen->masthead()),
            'boards' => $screen->lensed(fn (): ?array => $screen->boards()),
            'pinned' => $screen->lensed(fn (): ?array => $screen->pinned()),
            'needsYou' => $screen->lensed(fn (): array => $screen->needsYou()),
            'dueSoon' => $screen->lensed(fn (): array => $screen->dueSoon()),
            'comingUp' => $screen->lensed(fn (): array => $screen->comingUp()),
            'spaceFigures' => $screen->lensed(fn (): array => $screen->spaceFigures()),
            'links' => $screen->lensed(fn (): array => $screen->links()),
            'customise' => $screen->lensed(fn (): array => $screen->customise()),
            'layout' => $screen->lensed(fn (): array => $screen->layout()),
            'cards' => $screen->lensed(fn (): array => $screen->cards()),
            'shift' => $screen->lensed(fn (): ?array => $screen->shift()),
            // ⚠️ THE REQUEST ALONE, so no lens and no query. The mark the
            // workspace pill draws is about `?workspace=`, not about anything
            // it narrowed.
            'lensNote' => fn (): ?array => $screen->lensNote(),
            'liveSpaceIds' => $screen->lensed(fn (): array => $screen->liveSpaceIds()),
            'labels' => fn (): array => self::labels(),
            'schedule' => fn (): array => $screen->schedule(),
            // ⚠️ UNLENSED: "did this person ever make a space" is about the
            // account, not about the workspace `?workspace=` narrowed to.
            'gettingStarted' => fn (): ?array => $screen->gettingStarted(),
            // ⚠️ UNLENSED TOO: the sentence and the week are the person's own,
            // and a priority linked into another workspace still draws its tick.
            'intentions' => fn (): array => $screen->intentions(),
            'weekWords' => fn (): array => [
                'open' => TaskWeekCloseService::openWords(),
                'close' => TaskWeekCloseService::closeWords(),
                'titleMax' => TaskWeekCloseService::TITLE_MAX,
                'noteMax' => TaskWeekCloseService::NOTE_MAX,
            ],
            'swipes' => fn (): bool => app(TaskPreferences::class)->get($adminId, self::SWIPES_KEY) !== '0',
        ];
    }

    /** The desktop reads the same timeline without building the other Home cards. */
    public static function todayFor(Request $request, int $adminId, ?int $lens = null): array
    {
        $screen = new self($request, $adminId, $lens);

        return ($screen->lensed(fn (): array => ['card' => 'today_plan'] + $screen->todayPlanCard()))();
    }

    /**
     * Today's top priority and this week's intentions: Home's block, and the
     * answer to the priority write. Plan reads `today`, `words` and `max`.
     */
    public static function intentionsFor(Request $request, int $adminId): array
    {
        return (new self($request, $adminId, null))->intentions();
    }

    /**
     * The streak card alone, whether or not the reader has put it away — the
     * desktop's Customise can only restore what this sends.
     */
    public static function badgesFor(Request $request, int $adminId, ?int $lens = null): array
    {
        $screen = new self($request, $adminId, $lens);

        return ($screen->lensed(fn (): array => ['card' => 'badges'] + $screen->badgesCard()))();
    }

    /**
     * The space-card names this reader's arrangement is allowed to hold.
     *
     * ⚠️ PUBLIC BECAUSE THE WRITES NEED IT TOO, and it is the one seam the
     * split needs: {@see \App\Http\Controllers\HomeController::arrange()} and
     * `addSpaceCard()` both hand {@see HomeCardPreference} the same allow-list
     * this page was drawn with, or every save silently deletes the reader's
     * space cards from their arrangement.
     *
     * ⚠️ THE SLOTS WITH A ROW, PLUS THE ONES THE READER HAS REMOVED. A removed
     * card deletes its row — a slot that stayed reserved would leak, and four
     * remove-and-add rounds would put somebody at the ceiling with one card on
     * screen — so the only record that they ever had one is the marked name
     * left in their stored arrangement. Declaring it keeps that mark alive
     * through the next save, which is what stops the default card from
     * reappearing as though the removal had not happened.
     *
     * @param array<int, int> $slots Slot => space id, the cards with a row.
     * @param array<int, string> $removed Card names the reader has taken away.
     * @param bool $empty Whether the explain-yourself card is being drawn.
     * @return array<int, string>
     */
    public static function spaceCardNames(array $slots, array $removed, bool $empty): array
    {
        $names = HomeSpaceCards::namesFor($slots);

        foreach ($removed as $name) {
            if (!in_array($name, $names, true)) {
                $names[] = $name;
            }
        }

        if ($empty && !in_array(HomeSpaceCards::nameFor(1), $names, true)) {
            $names[] = HomeSpaceCards::nameFor(1);
        }

        sort($names);

        return $names;
    }

    /**
     * The space cards this reader has taken away, by name.
     *
     * ⚠️ PUBLIC FOR THE SAME REASON {@see self::spaceCardNames()} IS — three
     * of the six writes ask it.
     *
     * @param int $adminId
     * @return array<int, string>
     */
    public static function removedSpaceCardNames(int $adminId): array
    {
        $removed = [];

        foreach (app(HomeCardPreference::class)->storedNames($adminId) as $stored) {
            if (!str_starts_with($stored, '-')) {
                continue;
            }

            $name = substr($stored, 1);

            if (HomeSpaceCards::slotOf($name) !== null) {
                $removed[] = $name;
            }
        }

        return $removed;
    }

    /**
     * The `$extra` {@see HomeCardPreference} allow-list for one reader,
     * resolved with no request, no lens and no instance — what
     * {@see HomeController::arrange()} and `addSpaceCard()` already compute
     * inline, pulled out so a third caller with none of those things —
     * {@see \App\Services\Api\TaskSyncFeed} — resolves the SAME names rather
     * than a fresh guess at the same three calls.
     *
     * ⚠️ STATIC, NOT AN INSTANCE METHOD. The feed has no {@see Request}, no
     * workspace lens and builds no `HomeScreen` — a space card's slot is this
     * ADMIN's, not this WORKSPACE's, so none of that machinery is needed to
     * answer it, only {@see HomeSpaceCards::forAdmin()} and
     * {@see self::removedSpaceCardNames()} below it.
     *
     * ⚠️ `$empty` IS ALWAYS `false` HERE, deliberately unlike
     * {@see homeCards()}'s own call. The explain-yourself placeholder is a
     * display concern of the page's own `spaceEmpty()` — nothing a command
     * replay or a sync pull draws — and `homeCards()` still folds that flag in
     * on top of what this method returns, so the two stay in step. See
     * `homeCards()` immediately below for how.
     *
     * @param int $adminId
     * @return array<int, string>
     */
    public static function resolvedCards(int $adminId): array
    {
        $removed = self::removedSpaceCardNames($adminId);
        $onPage = app(HomeSpaceCards::class)->forAdmin($adminId, $removed !== []);

        return self::spaceCardNames($onPage, $removed, false);
    }

    /**
     * Store one reader's arrangement of the front page's cards.
     *
     * ⚠️ MOVED OUT OF {@see \App\Http\Controllers\HomeController::arrange()}
     * VERBATIM, so `home.arrange` ({@see \App\Services\Api\Commands\ArrangeHome})
     * and the web's `POST /preferences/home` run the identical write rather
     * than two copies one of them can drift from.
     *
     * ⚠️ AND NOTHING IS DROPPED UNLESS THE ARRANGEMENT WAS ACTUALLY STORED —
     * see {@see HomeCardPreference::remember()}'s own docblock for why an
     * arrangement that encodes to nothing must delete nothing.
     *
     * @param int $adminId
     * @param array<int, array<int, string>> $stacks What the caller posted.
     * @return bool Whether an arrangement was actually stored.
     */
    public static function arrange(int $adminId, array $stacks): bool
    {
        $removed = self::removedSpaceCardNames($adminId);
        $cards = app(HomeSpaceCards::class);
        $onPage = $cards->forAdmin($adminId, $removed !== []);
        $extra = self::spaceCardNames($onPage, $removed, false);
        $prefs = app(HomeCardPreference::class);
        $hiddenBefore = $prefs->layout($adminId, $extra)['hidden'];

        if (!$prefs->remember($adminId, $stacks, $extra)) {
            return false;
        }

        HomeCardUsage::recordDiff($hiddenBefore, $prefs->layout($adminId, $extra)['hidden']);

        // ⚠️ A LIVE SPACE CARD'S ROW IS DROPPED ONLY WHEN THE POSTED STACKS
        // NAME IT WITH THE HIDDEN MARK, NEVER BY OMISSION. This is the one
        // rule this move actually changes rather than carries over: the web
        // always posts every card it knows about, marked `-name` for the ones
        // it has put away (`resources/js/web/app/home/arrangement.ts`'s
        // `hideCard()`/`namesOf()`), so its own removal never relied on
        // leaving a card out. The desktop cannot draw every card the web can
        // — badges, assigned, blocked, notes, `spaceN`, the empty approvals
        // card — and carries those forward as bare `place` names rather than
        // drawing them, so a desktop save that simply does not mention a
        // live space card must keep it, or every desktop save would delete
        // boards the web had added since the desktop's page was last drawn.
        foreach (self::droppedSpaceSlots($stacks, $onPage) as $slot) {
            $cards->drop($adminId, $slot, $onPage);
        }

        return true;
    }

    /**
     * Which space cards a posted arrangement marked as put away.
     *
     * ⚠️ `-name` IS THE ONLY THING THAT DROPS A ROW. See {@see arrange()}'s
     * own docblock for why omission no longer does.
     *
     * @param array<int, array<int, string>> $stacks What was posted.
     * @param array<int, int> $slots Slot => space id, the cards with a row.
     * @return array<int, int> Slots to delete.
     */
    private static function droppedSpaceSlots(array $stacks, array $slots): array
    {
        $marked = [];

        foreach ($stacks as $names) {
            foreach ($names as $name) {
                if (str_starts_with((string) $name, '-')) {
                    $marked[substr((string) $name, 1)] = true;
                }
            }
        }

        $dropped = [];

        foreach (array_keys($slots) as $slot) {
            if (isset($marked[HomeSpaceCards::nameFor($slot)])) {
                $dropped[] = $slot;
            }
        }

        return $dropped;
    }

    /**
     * Put this reader's front page back to the layout everybody starts with.
     *
     * ⚠️ MOVED OUT OF {@see \App\Http\Controllers\HomeController::resetHome()}
     * VERBATIM, for `home.reset` to share rather than copy. Both tables, or
     * it is not a reset — see that method's own docblock for the rest.
     *
     * @param int $adminId
     * @return void
     */
    public static function reset(int $adminId): void
    {
        app(HomeCardPreference::class)->forget($adminId);
        app(HomeSpaceCards::class)->forget($adminId);
    }

    // ── the lens, and the memo ──────────────────────────────────────────

    /**
     * One prop, resolved under this page's workspace lens.
     *
     * ⚠️ IT RESTORES RATHER THAN CLEARS. `Lens::clear()` in a `finally` would
     * be right for the one nesting that happens today — Inertia resolves these
     * after `underLens()` has already cleared — and wrong the day anything
     * calls a prop closure from inside a narrowed block. Putting back what was
     * found costs the same and cannot surprise anybody.
     *
     * @param Closure(): mixed $build
     * @return Closure(): mixed
     */
    private function lensed(Closure $build): Closure
    {
        $lens = $this->lens;

        return static function () use ($lens, $build): mixed {
            $was = Lens::current();
            Lens::narrow($lens);

            try {
                return $build();
            } finally {
                Lens::narrow($was);
            }
        };
    }

    /**
     * @return array<string, mixed> See dev-docs/2026-10-19-home-week-and-day-focus.md, "HomeScreen".
     */
    private function intentions(): array
    {
        $day = $this->now()->format('Y-m-d');
        $monday = PlannerWeek::mondayOf($day, $day);
        $priority = app(TaskDayCloseService::class)->priorityOf($this->adminId, $day);

        // ⚠️ THE LINK NEVER SHOWS WHAT THE READER CANNOT SEE: `visibleTo` leaves
        // out a binned task and one in a workspace they left, and the sentence
        // (words they already saw) stays.
        $task = null;

        if ($priority !== null && $priority['task_id'] !== null) {
            $found = Task::visibleTo($this->adminId)->find($priority['task_id']);

            if ($found !== null) {
                $task = [
                    'id' => (int) $found->id,
                    'tenantId' => (int) $found->tenant_id,
                    'done' => $found->completed_at !== null,
                    // ⚠️ AN APPROVAL IS GRANTED, NOT TICKED, as taskRows() says.
                    'canTick' => !empty(app(TaskAccessService::class)->editableAmong([$found], $this->adminId)[(int) $found->id])
                        && $found->kind() !== Task::TYPE_APPROVAL,
                ];
            }
        }

        return [
            'today' => ['day' => $day, 'title' => $priority['title'] ?? null, 'task' => $task],
            'week' => [
                'monday' => $monday,
                'titles' => array_column(app(TaskWeekCloseService::class)->intentionsOf($this->adminId, $monday), 'title'),
            ],
            'words' => [
                'priorityLabel' => __('app.home_priority_label'),
                'priorityEmpty' => __('app.home_priority_empty'),
                'placeholder' => __('app.home_priority_placeholder'),
                'unlink' => __('app.home_priority_unlink'),
                'save' => __('app.save'),
                'close' => __('app.close'),
                'markComplete' => __('app.mark_complete'),
                'weekLabel' => __('app.week_line_label'),
                'weekEmpty' => __('app.week_open_nudge'),
            ],
            'max' => TaskDayCloseService::PRIORITY_MAX,
        ];
    }

    /**
     * A read the bundles share, paid for once.
     *
     * @param string $key
     * @param Closure(): mixed $make
     * @return mixed
     */
    private function once(string $key, Closure $make): mixed
    {
        if (!array_key_exists($key, $this->memo)) {
            $this->memo[$key] = $make();
        }

        return $this->memo[$key];
    }

    /**
     * The workspace a row sits in, named only for a reader in more than one
     * (the phone's rule: one workspace has nothing to distinguish).
     */
    private function workspaceName(mixed $tenantId): ?string
    {
        $names = $this->once('workspaceNames', fn (): array => Workspaces::names());

        return Workspaces::several($names) ? ($names[(int) $tenantId] ?? null) : null;
    }

    private function digest(): OverviewDigest
    {
        return app(OverviewDigest::class);
    }

    /**
     * ⚠️ THE READER'S CLOCK, READ ONCE FOR THE WHOLE PAGE. This one value is
     * the day Home is ABOUT: it is the only date handed to the three feeds
     * below, so answering it from the process clock drew yesterday's blocks
     * and yesterday's meetings on the Today card for any reader east of UTC.
     */
    private function now(): Carbon
    {
        return $this->once('now', fn (): Carbon => Carbon::instance(app(HostClock::class)->nowFor($this->adminId)));
    }

    // ── masthead ────────────────────────────────────────────────────────

    /**
     * @return array<string, mixed>
     */
    private function masthead(): array
    {
        $urgency = $this->urgency();
        $done = $this->once('doneThisWeek', fn (): int => $this->digest()->doneThisWeek($this->adminId));

        return [
            // ⚠️ DRAWN EVEN AT NOUGHT, and it is the one number here worth
            // stating when it is nothing: "0 overdue" is the answer to the
            // question the page is for.
            'overdue' => [
                'count' => $urgency['overdue'],
                'word' => __('app.home_overdue_for_you'),
                'href' => self::DUE_LIST,
                'late' => $urgency['overdue'] > 0,
            ],
            // ⚠️ RENDERED AT NOUGHT AND HIDDEN. The count can come BACK —
            // reopening a task due today is one click — and a chip that was
            // never drawn is one nothing can restore.
            'today' => [
                'count' => $urgency['today'],
                'word' => __('app.home_due_today'),
                'href' => self::DUE_LIST,
                'shown' => $urgency['today'] >= 1,
            ],
            // ⚠️ THE ONE NUMBER HERE THAT IS NOT DEBT. A front page that only
            // ever counts what is wrong is one people stop opening.
            'done' => $done > 0
                ? ['text' => trans_choice('app.done_this_week', $done, ['count' => $done])]
                : null,
            // The two chips give way to this one while both counts are nought.
            'clear' => __('app.home_clear_today'),
            'quickAdd' => self::quickAdd(),
            'summary' => $this->summary(),
            // The subline's fallback when there is no glance: meetings only.
            'agenda' => $this->agenda(),
            // The reader's day, in the reader's zone and language.
            'date' => Formatter::longDay($this->now()),
            // ⚠️ WHOLE SENTENCES, NEVER SPLICED FRAGMENTS: one key per shape, so a
            // language can order "late" and "due today" however it needs to.
            'headline' => match (true) {
                $urgency['overdue'] > 0 && $urgency['today'] > 0 => trans_choice('app.home_head_both', $urgency['overdue'], ['late' => $urgency['overdue'], 'today' => $urgency['today']]),
                $urgency['overdue'] > 0 => trans_choice('app.home_head_late_only', $urgency['overdue'], ['count' => $urgency['overdue']]),
                $urgency['today'] > 0 => trans_choice('app.home_head_today_only', $urgency['today'], ['count' => $urgency['today']]),
                default => __('app.home_clear_today'),
            },
            // The Today card's own door, here so it survives that card being put away.
            'plan' => ['href' => route('app.plan'), 'label' => __('app.plan_title')],
        ];
    }

    /**
     * One deterministic line under the masthead — what is due, what meetings
     * are left, what is late — from data this page already holds. Null when
     * there is nothing to say.
     */
    private function summary(): ?string
    {
        $urgency = $this->urgency();
        $parts = [];

        if ($urgency['today'] > 0) {
            $parts[] = trans_choice('app.home_summary_due', $urgency['today'], ['count' => $urgency['today']]);
        }

        if (($agenda = $this->agenda()) !== null) {
            $parts[] = $agenda;
        }

        if ($urgency['overdue'] > 0 && ($oldest = $this->oldestLateDays()) !== null) {
            $parts[] = __('app.home_summary_late', [
                'count' => $urgency['overdue'],
                'age' => trans_choice('app.home_summary_age', $oldest, ['count' => $oldest]),
            ]);
        }

        return $parts === [] ? null : implode(' · ', $parts);
    }

    /**
     * The meetings fragment of {@see self::summary()} alone: what is left on the
     * calendar today. The day sheet's subline falls back to it, because the
     * headline above already states what is due and what is late.
     */
    private function agenda(): ?string
    {
        $meetings = $this->meetingsLeft();

        return $meetings === [] ? null : trans_choice('app.home_summary_meetings', count($meetings), [
            'count' => count($meetings),
            'time' => Formatter::clock(sprintf('%02d:%02d', intdiv($meetings[0], 60), $meetings[0] % 60), $this->adminId),
        ]);
    }

    /**
     * Start minutes of today's meetings that have not ended yet and are not
     * muted, earliest first.
     *
     * @return array<int, int>
     */
    private function meetingsLeft(): array
    {
        $now = $this->now();
        $nowMinutes = ($now->hour * 60) + $now->minute;
        $starts = [];

        foreach ($this->meetingChips() as $chip) {
            $start = DayAgenda::minutesOf($chip['time'] ?? null);

            if ($start === null || ($chip['event_hidden'] ?? false)) {
                continue;
            }

            if ($start + DayAgenda::lengthOf($chip['minutes'] ?? null, $start) > $nowMinutes) {
                $starts[] = $start;
            }
        }

        sort($starts);

        return $starts;
    }

    /** @return array<int, array<string, mixed>> Today's Google and subscribed meetings. */
    private function meetingChips(): array
    {
        return $this->once('meetingChips', function (): array {
            $todayYmd = $this->now()->format('Y-m-d');

            // ⚠️ ONE MEETING, ONE CHIP. The same event reaches here through Google AND a
            // subscribed .ics feed; same title + start + length is one meeting.
            // Mirror of `dedupeEvents()` in packages/core/view/todayGlance.ts.
            $seen = [];

            return array_values(array_filter(
                array_merge(
                    $this->googleChips($this->adminId, [$todayYmd]),
                    $this->subscribedChips($this->adminId, [$todayYmd])
                ),
                function (array $chip) use (&$seen): bool {
                    $key = mb_strtolower(trim(preg_replace('/\s+/u', ' ', (string) ($chip['title'] ?? '')))) . '|' . ($chip['time'] ?? '') . '|' . ((int) ($chip['minutes'] ?? 0) ?: 60);

                    return !isset($seen[$key]) && ($seen[$key] = true);
                }
            ));
        });
    }

    /** Whole days since the oldest overdue task's date, in the reader's day. */
    private function oldestLateDays(): ?int
    {
        $dates = $this->overdueDates();

        return $dates === [] ? null : DueLabel::lateBy(min($dates), $this->now());
    }

    /** @return array<int, string> Task id => Y-m-d, every overdue task of the reader's. */
    private function overdueDates(): array
    {
        return $this->once('overdueDates', fn (): array => $this->digest()->overdueDates($this->adminId));
    }

    /**
     * The first-weeks checklist, or null once it has nothing to offer.
     *
     * A pure read: completing the three personal steps hides the card.
     * Demo tasks never count. Creating a shared space and inviting are optional.
     *
     * @return array<string, mixed>|null
     */
    private function gettingStarted(): ?array
    {
        $prefs = app(TaskPreferences::class);

        if (in_array($prefs->get($this->adminId, self::CHECKLIST_KEY), ['dismissed', 'done'], true)) {
            return null;
        }

        $joined = DB::table('users')->where('id', $this->adminId)->value('created_at');

        if ($joined === null || Carbon::parse($joined)->lt(now()->subDays(self::CHECKLIST_DAYS))) {
            return null;
        }

        $me = $this->adminId;
        $ownSpaces = static fn ($q) => $q->select('id')->from('spaces')
            ->whereNull('demo_user_id')->whereNull('deleted_at');
        $tasks = static fn () => DB::table('tasks')->where('created_by', $me)->whereNull('deleted_at')
            ->whereIn('space_id', $ownSpaces);

        $done = [
            'task' => $tasks()->exists(),
            'due' => $tasks()->whereNotNull('due_date')->exists(),
            'plan' => DB::table('time_blocks')->where('user_id', $me)->exists(),
            'space' => DB::table('spaces')->where('created_by', $me)->whereNull('deleted_at')
                ->whereNull('demo_user_id')->whereNull('personal_user_id')->exists(),
            'invite' => DB::table('invitations')->where('created_by', $me)->exists()
                || DB::table('tenant_users')
                    ->whereIn('tenant_id', DB::table('tenant_users')->select('tenant_id')->where('user_id', $me))
                    ->select('tenant_id')->groupBy('tenant_id')->havingRaw('count(*) > 1')->value('tenant_id') !== null,
        ];

        $required = array_intersect_key($done, array_flip(['task', 'due', 'plan']));
        $progress = __('app.home_start_progress', ['done' => count(array_filter($required)), 'total' => count($required)]);
        // Nothing is stored: this runs on a read-ability API route too.
        if (!in_array(false, $required, true)) {
            return null;
        }

        $hrefs = [
            'space' => route('app.spaces'),
            'task' => '/mine',
            'due' => '/mine',
            'plan' => route('app.plan'),
            'invite' => route('app.workspace'),
        ];
        $steps = [];

        foreach ($done as $key => $isDone) {
            $label = __('app.home_start_' . $key);
            if (!array_key_exists($key, $required)) {
                $label = __('app.home_start_optional', ['step' => $label]);
            }
            $steps[] = ['key' => $key, 'label' => $label, 'done' => $isDone, 'href' => $hrefs[$key]];
        }

        return [
            'title' => __('app.home_start_title'),
            'steps' => $steps,
            'dismiss' => __('app.home_start_dismiss'),
            'guide' => ['label' => __('app.home_start_guide'), 'href' => route('app.guide')],
            'doneCount' => $progress,
            // The strip's one line: how far along. The next step is the strip's own button.
            'line' => __('app.home_setup_line', ['done' => $progress]),
        ];
    }

    /**
     * `app.partials.quick-add-button`'s own gate, as data.
     *
     * ⚠️ THE TWIN OF {@see SpaceMast::quickAdd()}, WHICH IS PRIVATE THERE.
     * Four pages draw this button and two of them are React now; the words and
     * the two gates are copied rather than shared because that method belongs
     * to a screen with nothing else to do with this one, and widening it is a
     * change to a file page 8 does not own. If a third crossed page needs it,
     * it moves to a class of its own — §3.4's rule for a shared piece.
     *
     * ⚠️ GATED ON THE MODULE'S EDIT PERMISSION, not on any board's. Quick add
     * is cross-board, and it fails closed: a deploy where the helper never
     * loaded draws no button.
     *
     * @return array{add: array<string, string>, aiAssist: array<string, string>|null}|null
     */
    private static function quickAdd(): ?array
    {
        if (!function_exists('canEditApp') || !canEditApp()) {
            return null;
        }

        return [
            'add' => [
                'glyph' => 'fas fa-circle-plus',
                'label' => __('app.add_task'),
                'tooltip' => __('app.js.quick_add_open') . ' · Q',
            ],
            // ⚠️ THE SAME HELPER `app.partials.plan-with-ai` ASKS before it
            // renders the window this opens: a button whose panel was never
            // drawn is a control that does nothing.
            'aiAssist' => (function_exists('aiAssistOffered') && aiAssistOffered())
                ? [
                    'glyph' => 'fas fa-wand-magic-sparkles',
                    'label' => __('app.ai_extract_button'),
                    'tooltip' => __('app.ai_extract_intro'),
                ]
                : null,
        ];
    }

    // ── the boards strip ────────────────────────────────────────────────

    /**
     * ⚠️ NULL WHERE THERE ARE NO BOARDS AT ALL, which is what the whole
     * `<section>` was wrapped in.
     *
     * ⚠️ AND THE FILTER IS DRAWN ONLY WHERE IT HAS TWO ANSWERS. A reader with
     * nothing pinned would get a pair of chips one of which leads to an empty
     * strip — a control that can only disappoint.
     *
     * @return array<string, mixed>|null
     */
    private function boards(): ?array
    {
        if (!\App\Models\Space::visibleTo($this->adminId)->whereNull('personal_user_id')->whereNull('archived_at')->exists()) {
            return null;
        }

        return [
            'heading' => __('app.spaces_recently_opened'),
            'headingId' => 'tasks-home-boards-title',
            'allHref' => route('app.spaces'),
            'allLabel' => __('app.your_spaces_all'),
            'tabs' => null,
            // Actual visits are stored by this browser, scoped to the signed-in account.
            'recent' => [],
            'pinned' => [],
        ];
    }

    // ── the two wide work lists ─────────────────────────────────────────

    /**
     * @return array<string, mixed>
     */
    private function needsYou(): array
    {
        $urgency = $this->urgency();
        $rows = $this->urgent();
        $drawn = $this->unpinned($rows);

        return [
            'heading' => __('app.home_needs_you'),
            // ⚠️ ONE CONTROL FOR THE WHOLE BACKLOG, and it acts on every
            // overdue task rather than the six on screen — the card is capped
            // and this is not.
            'shift' => $urgency['overdue'] > 0
                ? ['label' => __('app.shift_overdue_n', ['count' => $urgency['overdue']]), 'overdue' => $urgency['overdue']]
                : null,
            // ⚠️ ALONGSIDE THE SHIFT, NOT INSTEAD: the old backlog is a
            // different question from the recent one. {@see HomeStale}.
            'review' => ($stale = count(HomeStale::daysLate($this->overdueDates(), $this->now()))) > 0
                ? ['label' => trans_choice('app.home_review_open', $stale, ['count' => $stale]), 'count' => $stale]
                : null,
            // The card is capped and the count is not; where they disagree the
            // link is how the reader reaches the rest.
            // Present whenever something is due: "Showing x of y" where the card is capped, "See all" where it is not.
            'more' => $urgency['overdue'] + $urgency['today'] > 0
                ? [
                    'href' => self::DUE_LIST,
                    'label' => $urgency['overdue'] + $urgency['today'] > $rows->count()
                        ? __('app.home_showing_of', ['shown' => $drawn->count(), 'total' => $urgency['overdue'] + $urgency['today']])
                        : __('app.home_see_all'),
                ]
                : null,
            // ⚠️ THE HEADLINE'S SET: the title counts what "N late" counts, and the date is the oldest of it.
            'lateBar' => $urgency['overdue'] > 0 && ($dates = $this->overdueDates()) !== []
                ? [
                    'title' => trans_choice('app.home_late_title', $urgency['overdue'], ['count' => $urgency['overdue']]),
                    'oldest' => __('app.home_late_oldest', ['date' => Formatter::longDay(Carbon::parse(min($dates)), true)]),
                ]
                : null,
            // ⚠️ A PINNED TASK IS DRAWN IN THE BAND ONLY — two rows would share
            // one `data-task-id`. The counts above still include it.
            'rows' => self::todayRowsSayTime($this->taskRows($drawn, true), $rows),
            // Subheadings, drawn where a row's `urgency` changes (today rows come first).
            'groups' => ['today' => __('app.due_today'), 'overdue' => __('app.due_overdue')],
            // ⚠️ NOT AN EMPTY STATE APOLOGISING. Nothing late and nothing due
            // today is the best answer this card has.
            // Null when the pinned band took every row: "nothing due" would lie.
            'empty' => $rows->isEmpty() ? __('app.home_nothing_due') : null,
        ];
    }

    /**
     * Under the "Today" subheading a row's date would only repeat it: say the
     * due TIME instead, or nothing. Every today row sits under that heading now
     * that the late rows live in their own bar. The cell stays the reschedule
     * control; `said` keeps the full word for its tooltip and spoken name.
     *
     * @param array<int, array<string, mixed>> $out
     * @param Collection<int, Task> $tasks
     * @return array<int, array<string, mixed>>
     */
    private static function todayRowsSayTime(array $out, Collection $tasks): array
    {
        if (!in_array('today', array_column($out, 'urgency'), true)) {
            return $out;
        }

        $times = $tasks->mapWithKeys(fn (Task $task): array => [(int) $task->id => ($at = CalendarChip::clockTime($task->due_time)) === null ? null : Formatter::clock($at)]);

        foreach ($out as &$row) {
            if ($row['urgency'] !== 'today') {
                continue;
            }

            $time = $times[$row['id']] ?? null;

            if ($row['due']['kind'] === 'edit') {
                $row['due']['shown'] = $time ?? '';
            } elseif ($row['due']['kind'] === 'chip') {
                $row['due'] = $time === null ? ['kind' => 'none'] : ['text' => $time] + $row['due'];
            }
        }

        return $out;
    }

    /**
     * @return array<string, mixed>
     */
    private function dueSoon(): array
    {
        $rows = $this->soon();

        return [
            'heading' => __('app.due_soon'),
            'count' => $rows->isEmpty() ? null : $rows->count(),
            // ⚠️ `reschedule` IS TRUE HERE TOO. Nothing on these rows is late,
            // so no row draws a late badge — but the date is still the
            // product's picker, which is how somebody moves a Thursday
            // deadline they have just realised they will miss.
            'rows' => $this->taskRows($this->unpinned($rows), true),
            'empty' => $rows->isEmpty() ? __('app.home_none_soon') : null,
        ];
    }

    /**
     * The seven days after today, for the strip under the two columns.
     *
     * ⚠️ `pull` IS THE SOONEST TASK OF THE WEEK, with the day and time it holds
     * NOW so an undo can post them straight back.
     *
     * @return array<string, mixed>
     */
    private function comingUp(): array
    {
        $pull = null;
        $days = [];

        foreach ($this->digest()->comingUp($this->adminId) as $entry) {
            $date = Carbon::parse($entry['day']);
            $first = $entry['first'];
            $more = $entry['count'] - 1;

            $days[] = [
                'day' => $entry['day'],
                'name' => $date->translatedFormat('D'),
                'date' => $date->format('j'),
                'first' => $first['title'] ?? null,
                'firstId' => $first['id'] ?? null,
                'more' => $more > 0 ? trans_choice('app.home_day_more', $more, ['count' => $more]) : null,
                'href' => '/mine?view=calendar&cal=day&day=' . $entry['day'],
            ];

            $pull ??= $first === null ? null : [
                'label' => __('app.home_pull_one'),
                'taskId' => $first['id'],
                'day' => $entry['day'],
                'time' => $first['time'],
            ];
        }

        return [
            'heading' => __('app.home_coming_up'),
            'week' => ['label' => __('app.home_link_week'), 'href' => '/mine?view=calendar&cal=week'],
            'days' => $days,
            'pull' => $pull,
        ];
    }

    /**
     * Open, late and done-this-week for the RECENT space tiles only.
     *
     * ⚠️ NEVER EVERY VISIBLE SPACE. `spaceOverviews()` counts per id and this
     * prop is re-asked after every act, so it is bounded by ids (six) and skips
     * the who-carries-it query. The slot spaces the layout draws are left out:
     * their `cards.spaceN` already carry these numbers.
     *
     * @return array<int, array{open: int, late: int, done: int}> Space id => figures.
     */
    private function spaceFigures(): array
    {
        // ⚠️ ONLY THE SLOTS THE LAYOUT DRAWS: a put-away slot's space draws no tile, so a visit to it is a recent tile and needs its figures.
        $shown = [];

        foreach ($this->homeCards()['stacks'] as $stack) {
            foreach ($stack as $entry) {
                if (!$entry['hidden'] && ($slot = HomeSpaceCards::slotOf((string) $entry['card'])) !== null) {
                    $shown[$slot] = true;
                }
            }
        }

        $skip = array_flip(array_values(array_intersect_key($this->spaceSlots(), $shown)));
        $live = array_flip($this->liveSpaceIds());
        $ids = [];

        foreach (array_keys(app(SpaceVisits::class)->for($this->adminId)) as $key) {
            $id = (int) explode(':', (string) $key)[1];

            if (isset($live[$id]) && !isset($skip[$id])) {
                $ids[] = $id;
            }
        }

        return array_map(
            static fn (array $card): array => ['open' => $card['open'], 'late' => $card['late'], 'done' => $card['done_week']],
            $this->digest()->spaceOverviews($this->adminId, array_slice(array_unique($ids), 0, 6), 0)
        );
    }

    // ── the pinned band ─────────────────────────────────────────────────

    /** How many pins Home draws before "See all". */
    private const PINNED_SHOWN = 5;

    /**
     * The reader's pins, above the lists row. Null when there are none.
     *
     * Each row carries `countdown` — the finished sentence for its due date
     * ("3 days left", "Due today", "2 days late"), in the reader's days — and
     * `dueYmd` for a client that would rather state it itself.
     *
     * @return array<string, mixed>|null
     */
    private function pinned(): ?array
    {
        $tasks = $this->pinnedTasks();

        if ($tasks->isEmpty()) {
            return null;
        }

        $today = $this->now()->format('Y-m-d');
        $rows = $this->taskRows($tasks->take(self::PINNED_SHOWN), true);

        foreach ($rows as $at => $row) {
            $ymd = $tasks->firstWhere('id', $row['id'])?->due_date?->format('Y-m-d');
            $left = $ymd === null ? null : (int) round((strtotime($ymd . ' UTC') - strtotime($today . ' UTC')) / 86400);

            $rows[$at]['dueYmd'] = $ymd;
            $rows[$at]['countdown'] = match (true) {
                $left === null => null,
                $left === 0 => __('app.js.due_today_left'),
                $left > 0 => trans_choice('app.js.days_left', $left, ['count' => $left]),
                default => trans_choice('app.js.days_late_left', -$left, ['count' => -$left]),
            };
        }

        return [
            'heading' => __('app.home_pinned_heading'),
            'rows' => $rows,
            'total' => $tasks->count(),
            'more' => $tasks->count() > self::PINNED_SHOWN
                ? ['href' => '/mine?view=list&pinned=only', 'label' => __('app.home_pinned_all')]
                : null,
        ];
    }

    /** @return Collection<int, Task> The reader's live pins, newest first. */
    private function pinnedTasks(): Collection
    {
        return $this->once('pinnedTasks', fn (): Collection => app(MyTaskQuery::class)->pinned(
            $this->adminId,
            app(TaskSpaceService::class)->personalSpaceIds($this->adminId)
        ));
    }

    /**
     * A list without the tasks the band already draws.
     *
     * @param Collection<int, Task> $tasks
     * @return Collection<int, Task>
     */
    private function unpinned(Collection $tasks): Collection
    {
        $pinned = $this->pinnedTasks()->pluck('id')->flip();

        return $tasks->reject(fn (Task $task): bool => $pinned->has($task->id))->values();
    }

    // ── the row every task card draws ───────────────────────────────────

    /**
     * @param Collection<int, Task> $tasks
     * @param bool $reschedule Whether the due date may be changed from here.
     * @param array<int, int> $waitingFor Task id => unfinished blockers.
     * @return array<int, array<string, mixed>>
     */
    private function taskRows(Collection $tasks, bool $reschedule, array $waitingFor = []): array
    {
        $editable = $this->editableIds();
        $repeating = $this->repeatingIds();
        $openSubtasks = $this->openSubtaskCounts();
        // ⚠️ THE READER'S OWN NOW, READ ONCE — {@see self::now()}'s own
        // docblock. DueLabel and DueBucket both require it now rather than
        // defaulting to the process clock, so it is threaded through the
        // closure rather than read per row.
        $now = $this->now();
        // ⚠️ WHAT THIS READER CAN SEE OF EACH ROW'S SURROUNDINGS. A row can be
        // reached through a board it was linked onto, so its home board and
        // its parent may both be private — see {@see Task::shownSpace()} and
        // {@see PromotedSubtasks::parentsOf()}. One query for every parent.
        $visible = app(TaskAccessService::class)->visibleSpaceIds($this->adminId);
        $parentIds = $tasks->pluck('parent_task_id')->filter()->unique()->values()->all();
        $seenParents = $parentIds === []
            ? []
            : array_flip(Task::visibleTo($this->adminId)->whereIn('tasks.id', $parentIds)->pluck('tasks.id')->map('intval')->all());

        return $tasks->map(function (Task $task) use ($reschedule, $waitingFor, $editable, $repeating, $openSubtasks, $now, $visible, $seenParents): array {
            $id = (int) $task->id;
            $canEdit = !empty($editable[$id]);
            $kind = $task->kind();
            $ymd = $task->due_date?->format('Y-m-d');
            $lateBy = DueLabel::lateBy($ymd, $now);
            $priority = (string) ($task->priority ?? '');
            $blockers = (int) ($waitingFor[$id] ?? 0);
            $openCount = (int) ($openSubtasks[$id] ?? 0);

            return [
                'id' => $id,
                'title' => (string) $task->title,
                'kind' => $kind,
                'canEdit' => $canEdit,
                // ⚠️ UNFILTERED, direct children only — {@see self::openSubtaskCounts()}.
                'openSubtasks' => $openCount,
                'openSubtasksLabel' => $openCount > 0
                    ? trans_choice('app.js.open_subtasks_tick', $openCount)
                    : null,
                // ⚠️ AN APPROVAL IS GRANTED, NOT TICKED, and a box over one
                // offers an act that does not exist.
                'canTick' => $canEdit && $kind !== Task::TYPE_APPROVAL,
                'approval' => $kind === Task::TYPE_APPROVAL,
                'priority' => $priority,
                // ⚠️ THE CHIP SAYS IT IN WORDS ONLY WHEN IT IS WORTH SAYING —
                // medium and unset draw nothing — which is why `priority`
                // above rides beside it: the flyout has to be told what to
                // tick, because nothing on the row says it.
                'priorityChip' => ($priority !== '' && $priority !== 'medium')
                    ? [
                        'text' => __('app.priority_' . $priority),
                        'tone' => $priority === 'urgent' ? 'urgent' : ($priority === 'high' ? 'high' : ''),
                    ]
                    : null,
                'urgency' => DueBucket::for($ymd, $now),
                'repeats' => !empty($repeating[$id]),
                'late' => $lateBy !== null,
                // ⚠️ HOW LATE, BESIDE THE DAY RATHER THAN INSTEAD OF IT, and
                // only past one: 41 against 3 is the whole reason to read the
                // card top to bottom, and "1 day late" is what the day itself
                // already says.
                'lateText' => ($lateBy !== null && $lateBy > 1)
                    ? trans_choice('app.days_late', $lateBy, ['count' => $lateBy])
                    : null,
                'where' => $task->shownSpace($visible)?->name,
                // The task's own length, for booking it: null when unset.
                'minutes' => $task->duration_minutes === null ? null : (int) $task->duration_minutes,
                // The due time (`H:i`), so the menu's date undo can put it back.
                'time' => CalendarChip::clockTime($task->due_time),
                // ⚠️ A SUB-TASK SAYS WHICH TASK IT IS PART OF. "Book the
                // venue" alone, under a board name, is not enough to act on.
                'parent' => $task->parent && isset($seenParents[(int) $task->parent_task_id])
                    ? [
                        'id' => (int) $task->parent->id,
                        'title' => (string) $task->parent->title,
                        'label' => __('app.subtask_of', ['name' => $task->parent->title]),
                    ]
                    : null,
                // ⚠️ THE COUNT, NEVER THE BLOCKER'S NAME. A blocker can sit on
                // a board this reader cannot open.
                'waitingFor' => $blockers > 0
                    ? ['count' => $blockers, 'text' => self::waitingText($blockers, $task->blocked_since ?? null, $now)]
                    : null,
                'due' => self::rowDue($ymd, $reschedule && $canEdit, $lateBy !== null, $now),
            ];
        })->values()->all();
    }

    /**
     * "Waiting on 1 · 3 days" — how long, in the reader's days, when the blocking
     * link's creation time is known ({@see OverviewDigest::blocked()}).
     */
    private static function waitingText(int $blockers, mixed $since, Carbon $now): string
    {
        $text = __('app.home_waiting', ['count' => $blockers]);

        if ($since === null || $since === '') {
            return $text;
        }

        // Both sides reduced to the reader's calendar day, never an instant.
        $days = (int) abs(Carbon::parse($since)->setTimezone($now->getTimezone())->startOfDay()->diffInDays($now->copy()->startOfDay()));

        return $text . ' · ' . trans_choice('app.home_waiting_age', $days, ['count' => $days]);
    }

    /**
     * The "when" cell — a control on a row this reader may reschedule, and the
     * day said plainly on one they may not.
     *
     * ⚠️ `said` IS `DueLabel::forDate()` IN BOTH ARMS, THE SAME CALL. One date
     * said two ways on one page is how the two implementations of this control
     * come to disagree.
     *
     * ⚠️ AND THE FOUR STRINGS ARE NOT ON THE ROW. `app.due` (the field's name
     * AND the empty cell's invitation) and `app.clear_date` are the same on
     * all twelve rows; they live on `labels`.
     *
     * @param string|null $ymd
     * @param bool $editable
     * @param bool $overdue
     * @param Carbon $now The reader's own now — {@see taskRows()}'s `$now`,
     *        threaded through rather than read here: this is static and holds
     *        no reader of its own.
     * @return array<string, mixed>
     */
    private static function rowDue(?string $ymd, bool $editable, bool $overdue, Carbon $now): array
    {
        $said = $ymd === null ? '' : DueLabel::for($ymd, $now);

        if ($editable) {
            return ['kind' => 'edit', 'value' => $ymd, 'said' => $said, 'overdue' => $overdue];
        }

        if ($ymd === null) {
            return ['kind' => 'none'];
        }

        return [
            'kind' => 'chip',
            'text' => $said,
            // The exact day, which is the evidence behind the word.
            'title' => $ymd,
            'overdue' => $overdue,
        ];
    }

    // ── the event row (mentions, assigned, added) ───────────────────────

    /**
     * @param array<int, array<string, mixed>> $rows {@see OverviewDigest::events()}
     * @param bool $snippet Whether to carry the sentence, where there is one.
     * @return array<int, array<string, mixed>>
     */
    private function eventRows(array $rows, bool $snippet): array
    {
        $editable = $this->editableIds();
        $out = [];

        foreach ($rows as $row) {
            $taskId = (int) ($row['task_id'] ?? 0);
            $when = $row['created_at'] ?? null;

            $out[] = [
                'taskId' => $taskId,
                'title' => (string) ($row['title'] ?? ''),
                'done' => (bool) ($row['done'] ?? false),
                'kind' => (string) ($row['type'] ?? Task::TYPE_TASK),
                'canEdit' => !empty($editable[$taskId]),
                'priority' => (string) ($row['priority'] ?? ''),
                // ⚠️ A REAL HREF, KEPT. A plain left click is intercepted and
                // peeks, but right-click, middle-click, ⌘-click and a page
                // with no JavaScript still land on `/items/{task}/open`.
                'href' => '/items/' . $taskId . '/open',
                'where' => (string) ($row['space_name'] ?? ''),
                'workspace' => $this->workspaceName($row['tenant_id'] ?? null),
                'when' => $when === null || $when === '' ? '' : Carbon::parse($when)->diffForHumans(),
                // ⚠️ THE SENTENCE, WHERE THERE IS ONE. "You were mentioned"
                // alone makes the reader open every row to find out whether it
                // was about them; a hand-over has no sentence to carry.
                //
                // ⚠️ AND RESOLVED FIRST. The sentence is the raw comment body,
                // which for a mention card can still carry a stored `<@18>` —
                // this card never runs it through TaskMarkdown, there is no
                // chip to draw here, only words, so TaskMentions::plain() is
                // what stands between a reader and a literal `<@18>`.
                'snippet' => ($snippet && ($row['snippet'] ?? '') !== '')
                    ? Str::limit(TaskMentions::plain((string) $row['snippet']), 90)
                    : null,
            ];
        }

        return $out;
    }

    // ── the quick-link bar and the Customise panel ──────────────────────

    /**
     * ⚠️ LOOKED UP, NEVER MADE. The catalogue needs the personal board's id to
     * find this reader's saved views, and `/` is a GET: AGENTS.md forbids a
     * GET that writes. `personalIdFor()` answers 0 for a reader who has no
     * board yet — who has no saved views either, so the bar is its fixed links.
     *
     * @return array<string, array<string, mixed>>
     */
    private function catalogue(): array
    {
        return $this->once('catalogue', fn (): array => app(HomeQuickLinks::class)->forAdmin(
            app(TaskSpaceService::class)->personalIdFor($this->adminId),
            $this->adminId
        ));
    }

    /**
     * @return array{links: array<int, array<string, mixed>>, removed: array<int, array<string, mixed>>}
     */
    private function bar(): array
    {
        return $this->once('bar', fn (): array => app(HomeLinkPreference::class)->bar($this->adminId, $this->catalogue()));
    }

    /**
     * @return array<string, mixed>
     */
    private function links(): array
    {
        $bar = $this->bar();

        return [
            'label' => __('app.home_links'),
            'lead' => __('app.home_links_lead'),
            'hint' => __('app.home_link_hint'),
            'moveLabel' => __('app.home_link_move'),
            'removeLabel' => __('app.home_link_remove'),
            // Reachable: a reader may take all four off. Without a sentence
            // the row would simply be gone, which reads as the feature having
            // broken rather than as their own doing.
            'empty' => __('app.home_link_empty'),
            'links' => array_map(static fn (array $link): array => [
                'key' => (string) $link['key'],
                'icon' => (string) $link['icon'],
                'label' => (string) $link['label'],
                // ⚠️ SAFE BECAUSE THE SERVICE BUILT IT FROM A LITERAL, and the
                // catalogue it came from is the allow-list — a key it does not
                // know is dropped on the way in AND on the way out, so nothing
                // a browser posted ever reaches this value.
                'href' => (string) $link['href'],
            ], $bar['links']),
            // ⚠️ A MARKER PER REMOVED LINK, IN ITS OWN GAP, and it is what
            // makes a removal survive the next drag: the whole bar is rebuilt
            // from what is drawn, so a link that left no trace would be absent
            // from that string and `HomeLinkPreference::apply()` would append
            // a stock key it cannot see, visible. It also holds the POSITION.
            'off' => array_map(static fn (array $off): array => ['key' => (string) $off['key']], $bar['removed']),
        ];
    }

    /**
     * @return array<string, mixed>
     */
    private function customise(): array
    {
        $homeCards = $this->homeCards();

        return [
            // ⚠️ ONE INSTRUCTION FOR BOTH HALVES. Somebody who has just
            // pressed Customise does not yet know that anything here can be
            // dragged: the grips appeared on the pills and on the cards in the
            // same instant and explain nothing by themselves.
            'how' => __('app.home_customise_how'),
            // ⚠️ THE LINKS COME FIRST BECAUSE THE LINKS ARE ABOVE.
            'linksHeading' => __('app.home_link_add'),
            'cardsHeading' => __('app.home_card_add'),
            'linksAddable' => $this->addableLinks(),
            'linksNone' => __('app.home_link_none'),
            'cardsRemoved' => self::removedCardLabels($homeCards['hidden']),
            // ⚠️ ONE ENTRY PER BOARD, AND THAT IS THE PICKER NOW. A space card
            // has no select of its own: choosing the board IS adding the card.
            'boardsAddable' => array_map(static fn (array $board): array => [
                'id' => (int) $board['id'],
                'label' => __('app.home_space_add_named', ['space' => $board['name']]),
            ], $this->spaceAddable()),
            'cardsNone' => __('app.home_customise_nothing'),
            // ⚠️ A RESET PER SECTION, NOT ONE FOR THE PANEL. Both throw an
            // arrangement away, but a card is a box of work and a link is a
            // door: one press that did both would be a press nobody makes
            // twice, and there would be no way to fix the bar without losing
            // an arrangement of the cards that had nothing wrong with it.
            //
            // ⚠️ AND EACH ASKS FIRST, because these are the two presses on
            // this page that cannot be undone by pressing them again.
            'linksReset' => [
                'label' => __('app.home_reset_links'),
                'hint' => __('app.home_reset_links_hint'),
                'confirm' => [
                    'title' => __('app.js.home_reset_links_confirm'),
                    'body' => __('app.js.home_reset_links_body'),
                    'confirm' => __('app.js.home_reset_go'),
                ],
            ],
            'cardsReset' => [
                'label' => __('app.home_reset'),
                'hint' => __('app.home_reset_hint'),
                'confirm' => [
                    'title' => __('app.js.home_reset_confirm'),
                    'body' => __('app.js.home_reset_body'),
                    'confirm' => __('app.js.home_reset_go'),
                ],
            ],
            'moveCard' => __('app.home_move_card'),
            'hideCard' => __('app.home_hide_card'),
            // ⚠️ THE ONLY THING THAT SAYS A CARD IS MISSING. There is no
            // put-away strip any more — a removed card is removed — so without
            // this one sentence a reader who took something away by accident
            // has nothing to go on but the memory of a card.
            //
            // ⚠️ AND IT IS ABOUT REMOVED CARDS ONLY, not about boards that
            // could be added: somebody who has never removed anything has lost
            // nothing.
            //
            // ⚠️ NOT FOR THE DAY SHEET'S OWN DEFAULTS. A reader who has arranged nothing has
            // streak, notes and files off the page without having put anything away.
            'missing' => ($homeCards['hidden'] === [] || (
                app(HomeCardPreference::class)->storedNames($this->adminId) === []
                && array_diff($homeCards['hidden'], HomeCardPreference::OFF_BY_DEFAULT) === []
            )) ? null : __('app.home_customise_hint'),
        ];
    }

    /**
     * The links the Customise panel can still offer.
     *
     * ⚠️ THE CATALOGUE LESS WHAT IS DRAWN, and NOT "less what is removed". A
     * removed link is offered back — that is the whole point of the panel — so
     * it belongs here alongside the ones this reader has never had. What is
     * excluded is only what is already on the bar.
     *
     * ⚠️ IN THE CATALOGUE'S OWN ORDER, not in the order things were removed. A
     * list that reshuffled itself as the reader took things off would make the
     * entry they wanted move under the pointer.
     *
     * @return array<int, array{key: string, label: string, icon: string, saved: bool}>
     */
    private function addableLinks(): array
    {
        $on = [];

        foreach ($this->bar()['links'] as $link) {
            $on[(string) $link['key']] = true;
        }

        $addable = [];

        foreach ($this->catalogue() as $key => $entry) {
            if (isset($on[$key])) {
                continue;
            }

            $addable[] = [
                'key' => (string) $key,
                'label' => (string) $entry['label'],
                'icon' => (string) $entry['icon'],
                'saved' => (bool) $entry['saved'],
            ];
        }

        return $addable;
    }

    /**
     * The cards this reader has taken away, as name and label.
     *
     * ⚠️ THE LABEL IS RESOLVED HERE, because a space card's is not a
     * translation key: `__('app.home_space1')` is not a string that exists,
     * and a loop drawing the put-away chips would have printed the key itself
     * — which is truthy, so nothing would have looked broken.
     *
     * ⚠️ AND A SPACE CARD IS NEVER OFFERED BACK BY NAME. It is single-use: its
     * row is deleted when it goes, so restoring the NAME would draw a card
     * with no board behind it. It comes back as "Space overview: <board>" from
     * `boardsAddable`, into the very slot its mark is holding.
     *
     * @param array<int, string> $hidden
     * @return array<int, array{card: string, label: string}>
     */
    private static function removedCardLabels(array $hidden): array
    {
        $labels = [];

        foreach ($hidden as $card) {
            if (HomeSpaceCards::slotOf($card) !== null) {
                continue;
            }

            // ⚠️ ONE SECTION, ONE CHIP: assigned and mentions are "New for you", and either name restores both.
            if (in_array($card, ['assigned', 'mentions'], true)) {
                if (!in_array(__('app.home_new_for_you'), array_column($labels, 'label'), true)) {
                    $labels[] = ['card' => $card, 'label' => __('app.home_new_for_you')];
                }

                continue;
            }

            $labels[] = ['card' => $card, 'label' => __('app.home_' . $card)];
        }

        return $labels;
    }

    // ── the grid's skeleton ─────────────────────────────────────────────

    /**
     * How this reader has arranged the cards — their order, which stack each
     * is in, and which are put away.
     *
     * ⚠️ THREE KINDS OF ENTRY, AND THEY ARE NOT INTERCHANGEABLE. `card` is
     * drawn; `slot` is PUT AWAY and is written back with a leading `-`;
     * `place` is a card that simply had nothing to say today — the approvals
     * card is the one that declines to draw, and the arrangement is read back
     * from what is on the page, so a card absent from every save is one
     * `HomeCardPreference::apply()` treats as new and appends to the front of
     * the first stack. A reader who had put it somewhere would lose that the
     * first time they had no approvals waiting, which is most days.
     *
     * ⚠️ AND `place` IS DERIVED HERE RATHER THAN IN TIER A. `data-home-place`
     * was the card's own self-declaration in Blade; a React card handed an
     * empty list has no way to know whether it is the one card allowed to
     * decline. So `layout` must be in every `only:` list that can empty a card
     * — the live re-ask and the overdue shift both are — or the page draws an
     * empty approvals card where Blade drew a hidden marker.
     *
     * ⚠️ A SPACE CARD WHOSE SLOT THE PAYLOAD DOES NOT MENTION IS DROPPED
     * ENTIRELY, not marked. `home-card-space.blade.php` wraps the whole
     * `<details>` in `@if ($known)`: the board went away between the
     * arrangement being resolved and the digest scoping it, nothing is drawn,
     * and the next save takes the slot with it.
     *
     * @return array<string, mixed>
     */
    private function layout(): array
    {
        $stacks = [];

        foreach ($this->homeCards()['stacks'] as $stack) {
            $entries = [];

            foreach ($stack as $entry) {
                $card = (string) $entry['card'];

                if ($entry['hidden']) {
                    $entries[] = ['kind' => 'slot', 'card' => $card];

                    continue;
                }

                $slot = HomeSpaceCards::slotOf($card);

                if ($slot !== null && !array_key_exists($slot, $this->spaceCardPayload())) {
                    continue;
                }

                $entries[] = [
                    'kind' => $this->cardDeclines($card) ? 'place' : 'card',
                    'card' => $card,
                ];
            }

            $stacks[] = $entries;
        }

        return ['stacks' => $stacks];
    }

    /**
     * ⚠️ APPROVALS, ASSIGNED AND MENTIONS STEP ASIDE WHEN EMPTY. Most readers
     * are never asked to approve anything, and a permanent "nothing waiting on
     * you" is a line they would learn to skip on every load forever; the other
     * two fold into the single "All quiet" line under the grid. Every other
     * card keeps its place, empty or not.
     */
    private function cardDeclines(string $card): bool
    {
        return match ($card) {
            'approvals' => $this->approvals()->isEmpty(),
            // Every tab: an empty "Assigned" with rows under "Added by you" or a mention still has something to say.
            'assigned' => $this->assigned() === [] && $this->created() === [] && $this->mentions() === [],
            // ⚠️ ONE SECTION, ONE DECISION: mentions step aside exactly when assigned does.
            'mentions' => $this->cardDeclines('assigned'),
            default => false,
        };
    }

    // ── the cards ───────────────────────────────────────────────────────

    /**
     * ⚠️ ONE OBJECT, KEYED BY REGISTRY NAME, and the key is the stored
     * preference string character for character — `today_plan` keeps its
     * underscore. {@see HomeCardPreference::DEFAULT_LAYOUT} is the allow-list
     * on both sides of the wire.
     *
     * ⚠️ AND ONLY THE CARDS THE LAYOUT DRAWS. A put-away card costs nothing
     * here, which is the other half of what makes the Customise panel cheap.
     *
     * @return array<string, array<string, mixed>>
     */
    private function cards(): array
    {
        $wanted = [];

        foreach ($this->homeCards()['stacks'] as $stack) {
            foreach ($stack as $entry) {
                if (!$entry['hidden']) {
                    $wanted[(string) $entry['card']] = true;
                }
            }
        }

        // ⚠️ ASSIGNED AND MENTIONS ARE ONE SECTION: the For-you feed holds both,
        // so it is built when either is on the page.
        if (isset($wanted['mentions'])) {
            $wanted['assigned'] = true;
        }

        $cards = [];

        foreach (array_keys($wanted) as $name) {
            $card = $this->card($name);

            if ($card !== null) {
                $cards[$name] = ['card' => $name] + $card;
            }
        }

        return $cards;
    }

    /**
     * @return array<string, mixed>|null Null for a name with nothing to draw.
     */
    private function card(string $name): ?array
    {
        $slot = HomeSpaceCards::slotOf($name);

        if ($slot !== null) {
            return $this->spaceCard($slot);
        }

        return match ($name) {
            'today_plan' => $this->todayPlanCard(),
            'badges' => $this->badgesCard(),
            'approvals' => $this->approvalsCard(),
            'blocked' => $this->blockedCard(),
            'assigned' => $this->assignedCard(),
            'mentions' => $this->mentionsCard(),
            'notes' => $this->notesCard(),
            'files' => $this->filesCard(),
            default => null,
        };
    }

    /**
     * The chip's and the drag ghost's words, the summary's glyph, and the
     * badge — always rendered, and hidden by Tier A while the card is open if
     * it is nought. A folded card is the one state where the reader cannot see
     * inside it, so that is exactly where the number has to be.
     *
     * @return array<string, mixed>
     */
    private static function chrome(string $name, string $glyph, ?int $count, ?array $face = null): array
    {
        // ⚠️ `face` IS THE BOARD CARD'S ALONE, AND IT IS WHY THE HEADING CAN
        // DRAW A PICTURE. `glyph` is a bare CSS class, so a board whose face is
        // an uploaded image or an emoji could never reach the summary through
        // it — the card drew a generic icon in its heading and repeated the
        // real face as a tile in its body, which Blade never did
        // (`home-card-space.blade.php:42-46` includes `space-glyph` in the
        // `<summary>`, once). Every other card sends null and `CardChrome`
        // falls back to `glyph` exactly as before.
        return ['name' => $name, 'glyph' => $glyph, 'count' => $count, 'face' => $face];
    }

    /**
     * "Show 2 more" — a cap on what is DRAWN, not on what is fetched.
     *
     * ⚠️ AND ONLY WHERE IT HAS SOMETHING TO REVEAL, so the control never
     * appears as a promise the card cannot keep.
     *
     * @return array{text: string, from: int}|null
     */
    private static function showMore(int $total): ?array
    {
        if ($total <= self::FOLD_ROWS) {
            return null;
        }

        $more = $total - self::FOLD_ROWS;

        return [
            'text' => trans_choice('app.home_show_more', $more, ['count' => $more]),
            'from' => self::FOLD_ROWS,
        ];
    }

    /**
     * @return array<string, mixed>
     */
    private function approvalsCard(): array
    {
        $rows = $this->approvals();

        return self::chrome(__('app.home_approvals'), 'fas fa-stamp', $rows->count()) + [
            'rows' => $this->taskRows($this->unpinned($rows), false),
            // ⚠️ NO EMPTY SENTENCE, AND THAT IS THE POINT OF THIS CARD. It
            // declines to draw instead; `layout` carries the `place` marker.
            'empty' => null,
            'showMore' => self::showMore($rows->count()),
        ];
    }

    /**
     * @return array<string, mixed>
     */
    private function blockedCard(): array
    {
        $rows = $this->blocked();
        $waitingFor = [];

        foreach ($rows as $task) {
            $waitingFor[(int) $task->id] = (int) ($task->blocked_by_count ?? 0);
        }

        return self::chrome(__('app.home_blocked'), 'fas fa-lock', $rows->count()) + [
            'rows' => $this->taskRows($this->unpinned($rows), false, $waitingFor),
            'empty' => __('app.home_none_blocked'),
            'showMore' => self::showMore($rows->count()),
        ];
    }

    /**
     * ⚠️ TWO ANSWERS, NOT TWO CARDS. "Assigned to you" is what somebody else
     * pointed at you; "Added by you" is what you typed in. They are one
     * subject — what is new here — and a card each would be two names for it
     * in a grid the reader arranges by hand.
     *
     * ⚠️ AND THE COUNT IS THE FOR-YOU FEED'S, which is the tab the section opens
     * on; Tier A rewrites it as the chips are pressed.
     *
     * @return array<string, mixed>
     */
    private function assignedCard(): array
    {
        $assigned = $this->assigned();
        $created = $this->created();

        $forYou = $this->forYou();

        return self::chrome(__('app.home_assigned'), 'fas fa-inbox', count($forYou['rows'])) + [
            'tabs' => [
                'assigned' => __('app.home_assigned_to_you'),
                'added' => __('app.home_added_by_you'),
                'label' => __('app.home_assigned'),
                'forYou' => __('app.home_for_you'),
            ],
            'assigned' => [
                // ⚠️ NO SNIPPET. A hand-over has no sentence: nobody wrote
                // anything, they changed a field.
                'rows' => $this->eventRows($assigned, false),
                'empty' => __('app.home_none_assigned'),
                'showMore' => self::showMore(count($assigned)),
            ],
            'added' => [
                'rows' => $this->eventRows($created, false),
                'empty' => __('app.home_none_added'),
                'showMore' => self::showMore(count($created)),
            ],
            'quiet' => __('app.home_quiet_assigned'),
            'forYou' => $forYou,
        ];
    }

    /**
     * ⚠️ ASSIGNED AND MENTIONS, ONE FEED, NEWEST FIRST: what was handed to this
     * reader and where they were named, capped like either list. A task in
     * both is drawn once, on its newest event, so no two rows share a
     * `data-task-id`. A mention keeps its snippet.
     *
     * @return array<string, mixed>
     */
    private function forYou(): array
    {
        $merged = array_merge($this->assigned(), $this->mentions());
        // `usort` is stable: at one instant the hand-over leads.
        usort($merged, static fn (array $a, array $b): int => (int) strtotime((string) ($b['created_at'] ?? '')) <=> (int) strtotime((string) ($a['created_at'] ?? '')));
        $rows = [];

        foreach ($merged as $row) {
            $rows[(int) $row['task_id']] ??= $row;
        }

        $rows = array_slice(array_values($rows), 0, OverviewDigest::EVENTS);

        return [
            'rows' => $this->eventRows($rows, true),
            'empty' => __('app.home_none_assigned'),
            'showMore' => self::showMore(count($rows)),
        ];
    }

    /**
     * @return array<string, mixed>
     */
    private function mentionsCard(): array
    {
        $rows = $this->mentions();

        return self::chrome(__('app.home_mentions'), 'fas fa-at', count($rows)) + [
            'rows' => $this->eventRows($rows, true),
            'empty' => __('app.home_none_mentions'),
            'showMore' => self::showMore(count($rows)),
            'quiet' => __('app.home_quiet_mentions'),
        ];
    }

    /**
     * ⚠️ THE ONE CARD HERE THAT IS NOT WORK, and its way out is not "see all":
     * there is no screen holding this answer, because a board's notes live
     * behind a tab on that board each. What there IS is the reader's own
     * board's notes, which is the one notes screen reachable without first
     * choosing whose board to look at.
     *
     * @return array<string, mixed>
     */
    private function notesCard(): array
    {
        $latest = $this->notes();
        $pinned = $this->pinnedNotes();

        return self::chrome(__('app.home_notes'), 'fas fa-note-sticky', $latest->count()) + [
            'tabs' => [
                'latest' => __('app.home_notes_latest'),
                'pinned' => __('app.pinned'),
                'label' => __('app.home_notes'),
            ],
            'latest' => [
                'rows' => self::noteRows($latest),
                'empty' => __('app.home_none_notes'),
                'showMore' => self::showMore($latest->count()),
            ],
            'pinned' => [
                'rows' => self::noteRows($pinned),
                'empty' => __('app.home_none_notes_pinned'),
                'showMore' => self::showMore($pinned->count()),
            ],
            // ⚠️ OUTSIDE BOTH LISTS, so it is the card's foot rather than the
            // tab's: the chips swap two lists and this door leads to the same
            // place from either of them.
            // ⚠️ `/notes`, NOT `/mine?view=notes` — the tab that URL used to
            // reach is gone; `/notes` is the one screen for a note now and it
            // spans every board this reader can see, not only their own.
            'more' => ['href' => '/notes', 'label' => __('app.home_notes_mine')],
        ];
    }

    /**
     * ⚠️ THE EDITOR, NOT THE AUTHOR, where there is one: a note is collective,
     * so the name worth showing is whoever touched it last — that is who a
     * reader with a question about it asks.
     *
     * @param Collection<int, \App\Models\Note> $notes
     * @return array<int, array<string, mixed>>
     */
    private static function noteRows(Collection $notes): array
    {
        return $notes->map(static function ($note): array {
            $by = $note->editor ?: $note->author;
            $id = (int) $note->id;

            return [
                'id' => $id,
                'title' => (string) $note->title,
                // ⚠️ THE MARKER IS ALSO THE STATE: the thumbtack is what tells
                // the reader why a note is in the Pinned list, and what makes
                // its menu say "Unpin" rather than "Pin to the top".
                'pinned' => (bool) $note->isPinned(),
                // ⚠️ THE URL IS THE SERVER'S — `/notes/{id}/open` resolves a
                // note to whichever board's tab it sits on, which is not
                // something a script could work out.
                'href' => '/notes/' . $id . '/open',
                'openHref' => '/notes/' . $id . '/open',
                // ⚠️ TWO OF THE FOUR SECTIONS `web/noteMenu.ts` HAS. Labels and
                // "Move to" read ONE board's vocabulary and this card spans
                // every board the reader belongs to; Delete is left off
                // because this is a digest somebody skims.
                'offers' => 'pin postit',
                'where' => $note->space?->name,
                'by' => $by ? (string) $by->full_name : null,
                'when' => $note->updated_at ? $note->updated_at->diffForHumans() : null,
            ];
        })->values()->all();
    }

    /**
     * @return array<string, mixed>
     */
    private function filesCard(): array
    {
        $files = $this->files();
        $kinds = $this->previewKinds($files);

        $rows = $files->map(function ($file) use ($kinds): array {
            $id = (int) $file->id;
            $kind = $kinds[$id] ?? null;
            // ⚠️ THE SECOND URL IS WITHHELD WITH THE TASK, the same gate
            // `data-file-task` draws under: an attachment whose task has gone
            // out of sight simply loses the row that names it.
            // A note-owned file (a converted task's) leads to its note.
            $taskHref = $file->task
                ? '/items/' . (int) $file->task_id . '/open'
                : ($file->note ? '/notes/' . (int) $file->note_id . '/open' : null);

            return [
                'id' => $id,
                'name' => (string) $file->original_name,
                'sizeBytes' => (int) $file->size_bytes,
                // ⚠️ THE SERVER'S ANSWER ABOUT WHAT MAY BE SHOWN — null for a
                // type this product cannot render, and for a document on an
                // instance with no LibreOffice — never a guess from the
                // filename, which could disagree with the preview route.
                'previewKind' => $kind,
                // The same address the file cabinet's own Save uses: this
                // route serves bytes.
                'openHref' => '/attachments/' . $id,
                'taskHref' => $taskHref,
                // ⚠️ THE CLICK LOOKS AT THE FILE where there is something to
                // see, and keeps the old behaviour where there is not: a click
                // that silently saves a file is the one outcome nobody asked
                // for, so an unpreviewable row still leads to its task.
                'href' => $kind !== null ? '/attachments/' . $id . '/preview' : ($taskHref ?? ''),
                'taskTitle' => $file->task?->title ?? $file->note?->title,
                'workspace' => $this->workspaceName($file->task?->tenant_id ?? $file->note?->tenant_id),
                'by' => $file->uploader ? (string) $file->uploader->full_name : null,
                'when' => $file->created_at ? $file->created_at->diffForHumans() : null,
            ];
        })->values()->all();

        return self::chrome(__('app.home_files'), 'fas fa-paperclip', $files->count()) + [
            'rows' => $rows,
            'empty' => __('app.home_none_files'),
            'showMore' => self::showMore($files->count()),
        ];
    }

    /**
     * "Your streak" — the one card on this page that is not debt.
     *
     * ⚠️ ITS NUMBERS ARE "FINISHED BY YOU", NOT "ASSIGNED TO YOU", so they can
     * honestly differ from the masthead's "done this week" chip.
     *
     * ⚠️ AND `goals.off` TAKES THE MEASURING HALF AWAY. What comes off is the
     * TARGET and every comparison against it, never the record of what
     * somebody did. The card keeps its name and its slot, because a card that
     * renamed itself would be one the reader could not find again in the
     * Customise panel.
     *
     * @return array<string, mixed>
     */
    private function badgesCard(): array
    {
        // ⚠️ `summary()`, NOT `forAdmin()`. It catches its own failure and
        // answers with noughts — an instance whose goals table is not migrated
        // yet draws an empty card rather than costing the reader every other
        // answer on the page.
        $summary = $this->once('badges', fn (): array => app(TaskStatsReport::class)->summary($this->adminId));

        $streak = (int) $summary['streak'];
        $today = (int) $summary['today'];
        $week = (int) $summary['week'];
        $daily = (int) ($summary['goals']['daily'] ?? 0);
        $weekly = (int) ($summary['goals']['weekly'] ?? 0);
        $goalsOff = (bool) ($summary['goals']['off'] ?? false);

        $state = ((int) $summary['total'] < 1) ? 'none' : ($goalsOff ? 'goalsOff' : 'full');

        $goalLine = match ($state) {
            'none' => null,
            'goalsOff' => [
                'today' => __('app.stats_today') . ': ' . $today,
                'week' => __('app.stats_week') . ': ' . $week,
            ],
            default => [
                'today' => __('app.home_badges_today', ['done' => $today, 'goal' => $daily]),
                'week' => __('app.home_badges_week', ['done' => $week, 'goal' => $weekly]),
            ],
        };

        return self::chrome(__('app.home_badges'), 'fas fa-fire', $streak) + [
            'state' => $state,
            'noneText' => $state === 'none' ? __('app.home_badges_none') : null,
            // ⚠️ THE SENTENCE IS HERE SO THE CARD IS NOT SILENTLY TWO THIRDS
            // SHORTER than the one this reader remembers.
            'offText' => $state === 'goalsOff' ? __('app.home_badges_off') : null,
            'streakText' => $state === 'full'
                ? trans_choice('app.home_streak_days', $streak, ['count' => $streak])
                : null,
            'running' => $streak > 0,
            // ⚠️ TODAY, NOT THE WEEK, GETS THE BAR. Two meters stacked read as
            // a form, and the number somebody can still do something about
            // before bedtime is today's. Capped at 100 because overshooting is
            // not a longer bar, it is a met goal — and worked out here,
            // because a Tier A component may do no arithmetic.
            'meter' => $state === 'full'
                ? [
                    'share' => min(100, (int) round(($today / max(1, $daily)) * 100)),
                    'met' => $today >= $daily,
                ]
                : null,
            'goalLine' => $goalLine,
            // ⚠️ THREE, AND THE SERVICE HAS ALREADY PUT THE RAREST FIRST. A
            // card is scanned, not read; the whole wall is one press away.
            'strip' => $state === 'full' ? self::badgeStrip($summary['earned']) : [],
            // ⚠️ THIS CARD HAS SOMEWHERE TO SEND THE READER, unlike the four
            // beside it — there IS a page holding the whole answer.
            'more' => ['href' => route('app.stats'), 'label' => __('app.home_badges_more')],
        ];
    }

    /**
     * @param array<int, array<string, mixed>> $earned
     * @return array<int, array{family: string, glyph: string, name: string}>
     */
    private static function badgeStrip(array $earned): array
    {
        return array_map(static fn (array $badge): array => [
            'family' => (string) $badge['family'],
            'glyph' => (string) $badge['glyph'],
            'name' => __('app.badge_' . $badge['family'], ['count' => $badge['threshold'] ?? 0]),
        ], array_slice($earned, 0, 3));
    }

    /**
     * One space card — the front page's one card ABOUT a board.
     *
     * ⚠️ IT IS ABOUT THE BOARD, NOT THE READER. Every other card here counts
     * what is waiting on the person reading it; these numbers are the whole
     * board's, which is why they can honestly differ from "Needs you now".
     *
     * ⚠️ A NULL BOARD IS THE CARD EXPLAINING ITSELF to somebody who belongs to
     * no board yet — exactly who needs to know what will appear here. A slot
     * the payload does not mention at all is a different answer and never
     * reaches this method: {@see self::layout()} drops it.
     *
     * @return array<string, mixed>|null
     */
    private function spaceCard(int $slot): ?array
    {
        $payload = $this->spaceCardPayload();

        if (!array_key_exists($slot, $payload)) {
            return null;
        }

        $card = $payload[$slot];

        if ($card === null) {
            return self::chrome(__('app.home_space'), SpaceGlyph::DEFAULT_CLASS, null) + [
                'board' => null,
                'noneText' => __('app.home_space_none'),
                'figures' => [],
                'quiet' => null,
                'loadHeading' => null,
                'shares' => [],
                'others' => null,
                'more' => null,
            ];
        }

        $space = $card['space'];
        $open = (int) $card['open'];
        $late = (int) $card['late'];
        $doneWeek = (int) $card['done_week'];
        $face = SpaceGlyph::of($space);
        // The bar is a share of the board's OPEN work, so a board with none
        // has no bar to draw rather than four zero-width slivers.
        $total = max(1, $open);
        $others = (int) $card['others'];
        $unassigned = (int) $card['unassigned'];

        $shares = array_map(static fn (array $member): array => [
            'name' => (string) $member['name'],
            'open' => (int) $member['open'],
            'share' => min(100, (int) round(((int) $member['open'] / $total) * 100)),
            'elsewhere' => false,
        ], array_values($card['members']));

        // ⚠️ UNASSIGNED IS A ROW, NOT A GAP, and it is the single most useful
        // thing this card can say: nine tasks belonging to nobody is a board
        // with a problem, and leaving it out would make the named shares add
        // up to less than the count above with no explanation on screen.
        if ($unassigned > 0) {
            $shares[] = [
                'name' => __('app.home_space_unassigned'),
                'open' => $unassigned,
                'share' => min(100, (int) round(($unassigned / $total) * 100)),
                'elsewhere' => true,
            ];
        }

        // ⚠️ THE BOARD'S NAME, NOT `app.home_space` — corrected 2026-09-07.
        // This call said `__('app.home_space')` directly above the comment
        // below insisting it must not, so three populated cards drew three
        // identical "Space overview" headings. Blade's own line is
        // `home-card-space.blade.php:52`: the generic label is for the EMPTY
        // slot alone, which is the branch above.
        return self::chrome((string) $space->name, $face['class'], $open, $face) + [
            // ⚠️ THE BOARD'S NAME IS THE HEADING, not "Space overview". Four
            // of these cards all called the same thing would be four identical
            // headings over four different answers; the card's KIND is stated
            // by its glyph and by the Customise entry that put it there.
            'board' => [
                'id' => (int) $space->id,
                'name' => (string) $space->name,
                'href' => space_path($space),
                'face' => $face,
            ],
            'noneText' => null,
            // ⚠️ FOUR NUMBERS, AND "LATE" IS THE ONLY COLOURED ONE — plus a
            // green "done" where there is something to be pleased about. A
            // card where every figure is red says nothing about which of them
            // to act on, and a coloured nought is a colour that means nothing.
            'figures' => [
                ['value' => $open, 'label' => __('app.home_space_open'), 'tone' => 'plain'],
                ['value' => $late, 'label' => __('app.home_space_late'), 'tone' => $late > 0 ? 'late' : 'plain'],
                ['value' => (int) $card['soon'], 'label' => __('app.home_space_soon'), 'tone' => 'plain'],
                ['value' => $doneWeek, 'label' => __('app.home_space_done'), 'tone' => $doneWeek > 0 ? 'done' : 'plain'],
            ],
            'quiet' => $open === 0 ? __('app.home_space_quiet') : null,
            'loadHeading' => $open === 0 ? null : __('app.home_space_load'),
            'shares' => $open === 0 ? [] : $shares,
            'others' => ($open !== 0 && $others > 0)
                ? trans_choice('app.home_space_others', $others, ['count' => $others])
                : null,
            // ⚠️ `space_path()`, NOT `/{id}` AND A 301. The bare number was
            // answered by a redirect to the canonical path; same destination,
            // one fewer round trip. Settled 2026-09-07 and recorded because it
            // is a behaviour change, however small, inside a parity port.
            'more' => ['href' => space_path($space), 'label' => __('app.home_see_all')],
        ];
    }

    // ── the Today card ──────────────────────────────────────────────────

    /**
     * The one card on this page that changes what the reader does next: a
     * compressed vertical timeline of today, with a now-line, the next row
     * emphasised, and one door out.
     *
     * @return array<string, mixed>
     */
    private function todayPlanCard(): array
    {
        $plan = $this->todayPlan();
        $rows = $plan['rows'];
        $nextUp = $plan['nextUpIndex'];
        $overflow = (int) $plan['overflow'];
        $planHref = route('app.plan');

        // ⚠️ THE COUNT NAMES THE WHOLE PLATE, TIMED OR NOT — never the rows
        // this card could draw, which is always zero in the empty state. "No
        // plan yet" is true whether the reader has one task due today or ten;
        // the number is what turns it into a reason to press the button.
        $emptyCount = count($rows) === 0 ? $this->dueTodayOpen()->count() : 0;

        return self::chrome(__('app.home_today_plan'), 'fas fa-hourglass-half', count($rows)) + [
            'rows' => array_map(
                static fn (int $index): array => self::todayRow($rows[$index], $nextUp === $index),
                array_keys($rows)
            ),
            // ⚠️ NULL WHENEVER EVERY ROW HAS PASSED OR THERE ARE NO ROWS —
            // {@see TodayPlanCard::build()} decides it, and the line is drawn
            // nowhere else.
            'nowLineIndex' => $plan['nowLineIndex'],
            'spans' => $plan['spans'],
            // ⚠️ THE THIRD STATE. The next-up row can be real and sliced into
            // the overflow by the cap; when it is, the now-line and the
            // emphasis move here rather than reading as "nothing ahead" on a
            // day that still has something coming.
            'overflow' => $overflow > 0
                ? [
                    'count' => $overflow,
                    'text' => trans_choice('app.home_today_plan_more', $overflow, ['count' => $overflow]),
                    'href' => $planHref,
                    'upcoming' => (bool) $plan['overflowUpcoming'],
                ]
                : null,
            'empty' => $emptyCount > 0
                ? trans_choice('app.home_today_plan_empty', $emptyCount, ['count' => $emptyCount])
                : trans_choice('app.home_today_plan_empty', 0),
            // ⚠️ NULL IS "NOTHING IS RUNNING", AND THE LINE IS STILL DRAWN. A
            // run started from a chip ABOVE it must have somewhere to appear
            // without a script inventing markup — the partial's own rule, and
            // in React that is a component rendering null for its content
            // while keeping its place in the tree.
            'run' => $this->openRun(),
            // ⚠️ ONE DAY OF MEMORY, AND IT IS THE PROPOSAL'S RULE RATHER THAN
            // A LIMIT: guilt compounding over a week of unclosed days is the
            // dark pattern this feature was written against.
            'unclosed' => $this->yesterdayUnclosed()
                // ⚠️ AN ACTION, AIMED AT THE DAY: the plan head of a past day offers its close.
                ? ['href' => route('app.plan', ['day' => $this->now()->copy()->subDay()->format('Y-m-d')]), 'text' => __('app.home_close_yesterday')]
                : null,
            // ⚠️ THE LINE ABOVE'S RULES ONE LEVEL UP, and drawn BESIDE it
            // rather than instead of it: a Monday on which both are true is a
            // Monday on which both are true.
            'lastWeek' => $this->lastWeekUnclosed()
                // The plan's own "Close last week" is offered all through the current week.
                ? ['href' => $planHref, 'text' => __('app.home_close_last_week')]
                : null,
            // ⚠️ ALWAYS DRAWN, EMPTY STATE OR NOT — the one action this whole
            // card exists to lead to.
            'cta' => ['href' => $planHref, 'label' => __('app.plan_title')],
            // The reader's working window, for "2 h free after 14:00".
            'window' => self::workWindow($this->adminId),
            // The zone the rows' `time` is spoken in, for the page's minute tick.
            'tz' => $this->now()->getTimezone()->getName(),
            // The reader's default task length, for booking a row that states none.
            'composeMinutes' => app(TaskComposeDefaults::class)->forAdmin($this->adminId)['duration'],
            // The daily note's door: a redirect that writes nothing (D1 of dev-docs/2026-10-29-daily-note.md).
            'journal' => ['href' => route('app.notes.today'), 'text' => __('app.journal_today')],
        ];
    }

    /** @return array{start: string, end: string} */
    private static function workWindow(int $adminId): array
    {
        $compose = app(TaskComposeDefaults::class)->forAdmin($adminId);
        $window = TaskComposeDefaults::window($compose['work_start'], $compose['work_end']);
        $hhmm = static fn (int $minutes): string => sprintf('%02d:%02d', intdiv($minutes, 60), $minutes % 60);

        return ['start' => $hhmm($window['start']), 'end' => $hhmm($window['end'])];
    }

    /**
     * One row of the timeline, with the two class decisions the Blade made
     * inline resolved into facts.
     *
     * ⚠️ `menued` IS ONE QUESTION ASKED ONCE — "is there a panel behind this
     * row". A ⋯ drawn where the menu resolves nothing is a button that opens
     * an empty box. A Google meeting answers yes; a subscribed `.ics` one
     * answers no, because its feed publishes no per-event address and no id
     * this product could ask about.
     *
     * ⚠️ `muted` IS FAINT, NOT GONE. A meeting the reader has quietened is
     * still an hour that is spoken for, and a card called Today that dropped
     * it would be answering "what is my afternoon?" with a lie.
     *
     * ⚠️ BOTH `blockTaskTime` AND `blockTaskDo` CROSS, AND THEY ARE NOT ONE
     * FACT. `blockTaskTime` is the COMMENTER-level answer `startRun()` asks
     * for and is what gates the run cluster — gating it on the editor-level
     * tick handed a space viewer four buttons that can only 403.
     * `blockTaskDo` is that editor-level tick, and it is what `web/menu/row.ts`
     * reads as `data-block-task-do` to decide whether "Mark complete" is
     * offered on a block row. A port shipping only one of the two loses a
     * menu row or offers a control the service refuses.
     *
     * @param array<string, mixed> $row {@see TodayPlanCard::build()}
     * @param bool $next
     * @return array<string, mixed>
     */
    private static function todayRow(array $row, bool $next): array
    {
        $taskId = $row['taskId'] ?? null;
        $blockId = $row['blockId'] ?? null;
        $eventId = $row['eventId'] ?? null;
        $repeat = $row['blockRepeat'] ?? null;

        return [
            'type' => (string) $row['type'],
            'title' => (string) $row['title'],
            'time' => (string) $row['time'],
            // This reader's own 12h/24h clock (plan §4). `TodayPlanCard`
            // keeps `time` raw for Tier A/sorting (D10); `label` is the one
            // to print.
            'label' => (string) ($row['label'] ?? $row['time']),
            'minutes' => (int) $row['minutes'],
            'done' => (bool) $row['done'],
            'muted' => (bool) ($row['eventHidden'] ?? false),
            'next' => $next,
            'glyph' => self::todayGlyph((string) $row['type']),
            'repeats' => (bool) ($row['repeats'] ?? false),
            'taskId' => $taskId === null ? null : (int) $taskId,
            'canEdit' => (bool) ($row['canEdit'] ?? false),
            'taskType' => (string) ($row['taskType'] ?? ''),
            // ⚠️ `blockId`, NEVER `taskId`. Twenty files in this product bind
            // the second — the drawer, both calendar engines, list-dnd.js,
            // resort.js, the row cursor, the menu — and a block must be inert
            // to all of them.
            'blockId' => $blockId === null ? null : (int) $blockId,
            'blockOpenUrl' => $row['openUrl'] ?? null,
            'blockFocusUrl' => $row['focusUrl'] ?? null,
            // ⚠️ THE TASK THIS BLOCK PLANS TIME FOR, and still never
            // `taskId`. It is what lets the menu's "Open task" peek instead of
            // navigate, and it is withheld by the same single visibility
            // answer that withholds the two URLs above.
            'blockTask' => isset($row['blockTask']) ? (int) $row['blockTask'] : null,
            'blockTaskDo' => (bool) ($row['blockTaskDo'] ?? false),
            'blockTaskTime' => (bool) ($row['blockTaskTime'] ?? false),
            // ⚠️ THE SERIES, IN TWO HALVES. The rule id is what the menu gates
            // on and posts to, a bare integer that never depends on a parse;
            // the rest is the shape the editor opens on, and a row that lost
            // it still stops and still edits.
            'blockRepeat' => is_array($repeat) ? $repeat : null,
            // ⚠️ GOOGLE'S OWN EVENT ID, not `google_events.id`: the sync
            // deletes and re-inserts that table on every run, so the surrogate
            // is stale within fifteen minutes.
            'eventId' => $eventId === null ? null : (string) $eventId,
            'eventUrl' => $eventId === null ? null : ($row['url'] ?? null),
            'url' => $row['url'] ?? null,
            'menued' => $taskId !== null || $blockId !== null || $eventId !== null,
        ];
    }

    private static function todayGlyph(string $type): ?string
    {
        return match ($type) {
            TimeBlockChip::TYPE => 'fa-hourglass-half',
            GoogleEventChip::TYPE, SubscribedEventChip::TYPE => 'fa-calendar',
            default => null,
        };
    }

    /**
     * The clock this reader has running.
     *
     * ⚠️ `startedAt` AND `elapsedSeconds` TOGETHER ARE THE SKEW, and neither
     * is the face: the difference between them is the browser's clock measured
     * against the server's at the instant this was built, and it is added to
     * every reading — so a browser five minutes slow draws the run right and,
     * more to the point, BANKS it right.
     *
     * ⚠️ `elapsedSaid` IS THE SERVER'S WORDS and it is not dead weight: it is
     * what the first paint shows for the frames before the ticker's first
     * pass. Dropping it puts an empty clock on screen on every load.
     *
     * ⚠️ `title` IS REDACTED WHERE IT HAS TO BE — a run outlives access.
     *
     * ⚠️ `canStop` AND `canDiscard` ARE GATED SEPARATELY: stopping WRITES a
     * time entry against the task and needs comment rights on it; discarding
     * deletes the caller's own row and needs nothing. Gated together, a reader
     * who lost access mid-run would have a clock they can neither settle nor
     * abandon.
     *
     * ⚠️ `url` DOES NOT CROSS. The presence line deliberately draws no link;
     * the chip beside it is the door.
     *
     * ⚠️ `paused` IS THE TENTH KEY, ADDED FOR THE PAUSE/RESUME PAIR — see
     * `TaskTimeService::pauseRun()`/`resumeRun()`. `elapsedSeconds` above
     * already stops advancing while paused ({@see TaskTimeService::runPayload()}
     * computes it from `accrued_seconds`, not wall-clock time since
     * `startedAt`), so this key adds nothing to the ARITHMETIC — it is here
     * only because a host drawing ▶/⏸ has to know which glyph is current, and
     * nothing else on this payload says so.
     *
     * ⚠️ AND `RunPresence.tsx`'S OWN DOCBLOCK NAMES A KEY COUNT — "NINE KEYS ON
     * THE WIRE, NOT SEVEN AND NOT ELEVEN" — that is now stale at ten. That file
     * is Tier A React, out of this change's scope; update it in the same
     * change that reads this one.
     *
     * @return array<string, mixed>|null
     */
    private function openRun(): ?array
    {
        $run = app(TaskTimeService::class)->openRunFacts($this->adminId, $this->now());

        if ($run === null) {
            return null;
        }

        return [
            'taskId' => (int) $run['task_id'],
            'startedAt' => (string) $run['started_at'],
            'elapsedSeconds' => (int) $run['elapsed_seconds'],
            'title' => (string) $run['title'],
            'elapsedSaid' => (string) $run['elapsed_said'],
            'canStop' => (bool) $run['can_stop'],
            'canDiscard' => (bool) $run['can_discard'],
            // ⚠️ THE TWO THE CONTRACT DROPPED WITHOUT COMMENT, AND THEY ARE
            // THE SERVER'S ANSWER TO A QUESTION THE BROWSER OTHERWISE GUESSES:
            // a run past the runaway floor is `unattended`, and
            // `proposedMinutes` is what a stop should offer to bank instead of
            // the wall-clock figure. Sent so the React host proposes the same
            // number `web/runChip.ts` does rather than re-deriving one.
            'unattended' => (bool) ($run['unattended'] ?? false),
            'proposedMinutes' => isset($run['proposed_minutes']) ? (int) $run['proposed_minutes'] : null,
            // ⚠️ THE TENTH KEY. See the docblock above: whether ▶ or ⏸ is the
            // current glyph, and nothing about the elapsed arithmetic.
            'paused' => (bool) ($run['paused'] ?? false),
        ];
    }

    // ── the shift dialog ────────────────────────────────────────────────

    /**
     * "Move everything that is late" — the confirmation, and the one choice.
     *
     * ⚠️ EVERY NUMBER HERE IS THE SERVER'S, worked out with the page. It is
     * the same pure arithmetic the write will do, over a handful of dates, and
     * it keeps ONE clock in play — the server's, which is what decided these
     * tasks were overdue in the first place. The browser computes no dates.
     *
     * ⚠️ AND EACH OPTION CARRIES THE LAST DAY IT REACHES, because the obvious
     * reading of the button is the wrong one: what it does is slide the run
     * forward keeping the gaps, so a backlog stretching six weeks back comes
     * out stretching six weeks FORWARD.
     *
     * ⚠️ THE DATE, NOT THE WORD FOR IT, on the choice itself. `DueLabel` would
     * answer "Today" under a heading that already says Today — the same fact
     * twice and the actual day nowhere.
     *
     * @return array<string, mixed>|null
     */
    private function shift(): ?array
    {
        $dates = $this->digest()->overdueDates($this->adminId);

        if ($dates === []) {
            return null;
        }

        // ⚠️ THE READER'S TODAY, because the answer is a DATE that will be
        // written. {@see \App\Http\Controllers\HomeController::shiftOverdue()}
        // carries the same line, and the two have to agree or the preview
        // promises a day the write does not deliver.
        $today = $this->now()->copy()->startOfDay();
        $options = [];

        // ⚠️ TWO STARTS, AND THE VIEW DOES NOT KNOW WHY. Today and tomorrow
        // are the answers somebody clearing a backlog gives; a month grid here
        // would be a third date control on a page that already has one per row.
        foreach ([0, 1, $this->mondayOffset($today)] as $at => $start) {
            if ($at === 2 && $start <= 1) {
                continue;
            }

            $day = $today->copy()->addDays($start)->format('Y-m-d');
            $plan = OverdueShift::plan($dates, $day);
            // ⚠️ THE COUNT IS PER OPTION, not per dialog: starting tomorrow
            // can move a task that starting today would leave where it is.
            $count = count($plan);
            $last = $plan === [] ? null : max($plan);

            $options[] = [
                'start' => $start,
                'word' => match ($at) {
                    0 => __('app.when_today'),
                    1 => __('app.when_tomorrow'),
                    default => __('app.when_next_monday'),
                },
                'day' => Formatter::longDay(Carbon::parse($day), true),
                'count' => trans_choice('app.shift_count', $count, ['count' => $count]),
                'reaches' => $last === null
                    ? null
                    : __('app.shift_reaches', ['day' => DueLabel::forDate(Carbon::parse($last), $today)]),
            ];
        }

        return [
            'title' => __('app.shift_overdue'),
            'said' => __('app.shift_explained'),
            'startLabel' => __('app.shift_start'),
            'goLabel' => __('app.shift_do'),
            'cancelLabel' => __('Cancel'),
            'closeLabel' => __('Close'),
            'options' => $options,
        ];
    }

    /** Days from `$today` to the next Monday, strictly after today (7 on a Monday). */
    private function mondayOffset(Carbon $today): int
    {
        return (8 - $today->dayOfWeekIso) % 7 ?: 7;
    }

    // ── the rest ────────────────────────────────────────────────────────

    /**
     * "Showing :name only." — the mark the workspace pill draws, and the way
     * out of it.
     *
     * ⚠️ THE SHARED SERVICE, UNEXTENDED. `WorkspaceLensNote::for()` carries a
     * branch that must NOT fire here: its `$remembers` test is
     * `route()->getName() === 'app.mine'`, and this route is named `app`, so
     * no `ViewState::RESET` is appended to the clear link — which is exactly
     * what `workspace-lens.blade.php` did on this page. Home does not remember
     * a filter, so a bare URL here means "show me everything" already.
     *
     * @return array{text: string, clear: array{label: string, href: string}}|null
     */
    private function lensNote(): ?array
    {
        return WorkspaceLensNote::for($this->request);
    }

    /**
     * ⚠️ WHICH BOARDS THIS SCREEN WANTS TO HEAR ABOUT. Nothing on this page
     * swaps itself, but the DRAWER opened over it does. EVERY visible space,
     * not the boards these rows happen to come from: the drawer can be sent to
     * a task on any of them.
     *
     * @return array<int, int>
     */
    private function liveSpaceIds(): array
    {
        return array_values(app(TaskAccessService::class)->visibleSpaceIds($this->adminId));
    }

    /**
     * The words every row and every card share, said once for the page.
     *
     * @return array<string, string>
     */
    private static function labels(): array
    {
        return [
            'rowMenu' => __('app.row_menu'),
            'markComplete' => __('app.mark_complete'),
            'customise' => __('app.home_customise'),
            'customiseDone' => __('app.home_arrange_done'),
            'seeAll' => __('app.home_see_all'),
            'quiet' => __('app.home_quiet'),
            // The day sheet's section words: the two bars' toggle, an empty day, New for you, Your spaces.
            'lateShow' => __('app.home_late_show'),
            'lateHide' => __('app.home_late_hide'),
            'dayNone' => __('app.home_day_none'),
            'newForYou' => __('app.home_new_for_you'),
            'yourSpaces' => __('app.your_spaces'),
            'yourSpacesAll' => __('app.your_spaces_all'),
            'spaceOpen' => __('app.home_space_open'),
            'spaceLate' => __('app.home_space_late'),
            'spaceDone' => __('app.home_space_done'),
            // ⚠️ THE WAY BACK OUT OF A TICK, and it exists because the React
            // row LEAVES where the Blade one stays struck through — see
            // `resources/js/web/undo.ts`. Sent as finished sentences with every
            // other word on this page rather than read from the `js` group in
            // the browser, which is what §"a screen whose sentences cannot
            // change before the server speaks again" asks for.
            'doneUndoNote' => __('app.done_undo_note'),
            'doneUndo' => __('app.done_undo'),
            'timeBlockDone' => __('app.time_block_done'),
            'repeat' => __('app.repeat'),
            // ⚠️ `due` IS THE DATE FIELD'S NAME AND THE EMPTY CELL'S
            // INVITATION, which are the same string in `date-field.blade.php`
            // and are the same on all twelve rows.
            'due' => __('app.due'),
            'clearDate' => __('app.clear_date'),
            'runStart' => __('app.run_start'),
            'runStop' => __('app.run_stop'),
            'runDiscard' => __('app.run_discard'),
            'runPresence' => __('app.run_presence_label'),
            'swipes' => __('app.home_swipes_label'),
            // PlanAtHost's words, as PlannerController sends them to /plan.
            'planAt' => ['go' => __('app.plan_at_go'), 'cancel' => __('Cancel')],
            'review' => [
                'title' => __('app.home_review_title'),
                'progress' => __('app.home_review_progress'),
                'reschedule' => __('app.home_review_reschedule'),
                'tomorrow' => __('app.home_review_tomorrow'),
                'nextWeek' => __('app.home_review_next_week'),
                'someday' => __('app.home_review_someday'),
                'done' => __('app.home_review_done'),
                'drop' => __('app.home_review_drop'),
                'skip' => __('app.home_review_skip'),
                'close' => __('app.home_review_close'),
                'empty' => __('app.home_review_empty'),
            ],
        ];
    }

    /**
     * The schedule popover's chrome — {@see ScheduleChrome}, which is where
     * the 27 `__()` calls, the all-day hour and the reasoning behind each of
     * them now live.
     *
     * ⚠️ A CLASS AND NOT A PRIVATE METHOD ANY MORE, BECAUSE `/mine` NEEDS THE
     * IDENTICAL BUNDLE. `resources/js/web/app/schedule/SchedulePickerHost.tsx`
     * is ONE panel shared by every screen that shows a date; a second
     * hand-typed copy of the same 26 keys is a copy that drifts.
     *
     * ⚠️ AND AN INSTANCE METHOD, BECAUSE OF THE ONE KEY THAT IS NEW.
     * {@see ScheduleChrome} answers `today` from the reader's own clock, and
     * {@see self::now()} is where this page already holds it — read once for
     * the whole page, memoised, and the same instant the Today card's three
     * feeds are drawn against. A second `HostClock` call here could answer a
     * different day from the rows on the same page.
     *
     * @return array<string, mixed>
     */
    private function schedule(): array
    {
        return ScheduleChrome::for($this->now());
    }

    // ── the shared reads ────────────────────────────────────────────────

    /** @return array{overdue: int, today: int} */
    private function urgency(): array
    {
        return $this->once('urgency', fn (): array => $this->digest()->urgency($this->adminId));
    }

    /** @return Collection<int, Task> */
    private function urgent(): Collection
    {
        return $this->once('urgent', fn (): Collection => $this->digest()->needsYouNow($this->adminId));
    }

    /** @return Collection<int, Task> */
    private function soon(): Collection
    {
        return $this->once('soon', fn (): Collection => $this->digest()->dueSoon($this->adminId));
    }

    /** @return Collection<int, Task> */
    private function approvals(): Collection
    {
        return $this->once('approvals', fn (): Collection => $this->digest()->approvals($this->adminId));
    }

    /** @return Collection<int, Task> */
    private function blocked(): Collection
    {
        return $this->once('blocked', fn (): Collection => $this->digest()->blocked($this->adminId));
    }

    /** @return Collection<int, Task> */
    private function dueTimedToday(): Collection
    {
        return $this->once('dueTimedToday', fn (): Collection => $this->digest()->dueTodayTimed($this->adminId, $this->dueTodayOpen()));
    }

    /** @return Collection<int, Task> The one MyTaskQuery read behind the Today card's rows AND its empty count. */
    private function dueTodayOpen(): Collection
    {
        return $this->once('dueTodayOpen', fn (): Collection => $this->digest()->dueTodayOpen($this->adminId));
    }

    /** @return array<int, array<string, mixed>> */
    private function mentions(): array
    {
        return $this->once('mentions', fn (): array => $this->digest()->mentions($this->adminId));
    }

    /** @return array<int, array<string, mixed>> */
    private function assigned(): array
    {
        return $this->once('assigned', fn (): array => $this->digest()->assignedRecently($this->adminId));
    }

    /**
     * ⚠️ THE SAME CARD'S SECOND ANSWER — what this reader ADDED. Nobody is
     * notified that they typed something, so it is the one event list read off
     * `tasks` rather than off `alerts`.
     *
     * @return array<int, array<string, mixed>>
     */
    private function created(): array
    {
        return $this->once('created', fn (): array => $this->digest()->createdRecently($this->adminId));
    }

    /** @return Collection<int, \App\Models\Attachment> */
    private function files(): Collection
    {
        return $this->once('files', fn (): Collection => $this->digest()->files($this->adminId));
    }

    /** @return Collection<int, \App\Models\Note> */
    private function notes(): Collection
    {
        return $this->once('notes', fn (): Collection => $this->digest()->notes($this->adminId));
    }

    /** @return Collection<int, \App\Models\Note> */
    private function pinnedNotes(): Collection
    {
        return $this->once('pinnedNotes', fn (): Collection => $this->digest()->pinnedNotes($this->adminId));
    }

    /**
     * Who may change what, as a lookup by id — consumed HERE and never sent.
     *
     * ⚠️ ONE LOOKUP FOR THE WHOLE PAGE, and this used to be one per task.
     * `canEditTask()` reaches `taskSpaceIds()`, which is deliberately uncached,
     * so six collections of rows would cost six collections of uncached
     * SELECTs on every render. {@see TaskAccessService::editableAmong()} is
     * the same loop with the priming, written once where a seventh caller
     * cannot forget it.
     *
     * ⚠️ IT HAS TO BE THE TASK AND NOT THE BOARD: a reader may only view a
     * task's home board and still edit it through another one it is on, so
     * answering from `space_id` alone would hide edit rows the endpoints would
     * have allowed — the menu lying about itself, which is the one thing it
     * must not do.
     *
     * @return array<int, bool>
     */
    private function editableIds(): array
    {
        return $this->once('editableIds', function (): array {
            $merged = [];

            $sets = [
                $this->urgent(),
                $this->soon(),
                $this->approvals(),
                $this->blocked(),
                $this->dueTimedToday(),
                $this->eventTasks(),
            ];

            foreach ($sets as $set) {
                foreach ($set as $task) {
                    $merged[] = $task;
                }
            }

            return app(TaskAccessService::class)->editableAmong($merged, $this->adminId);
        });
    }

    /**
     * The tasks behind the event lists, as models.
     *
     * ⚠️ THEY ARRIVE AS ARRAYS AND HAVE TO BE MODELS, which is the whole of
     * what this does: the digest reads `alerts` and returns rows, and
     * `canEditTask()` weighs a Task — the strongest role across every board it
     * is on, which a row's single `space_id` cannot answer.
     *
     * ⚠️ TWO COLUMNS, because those are the two `roleInTask()` reads. Loading
     * whole tasks would be a second copy of rows the cards already hold.
     *
     * ⚠️ SCOPED, THOUGH THE IDS ARE ALREADY SAFE — a list of ids arriving from
     * anywhere is not a reason to trust them.
     *
     * @return Collection<int, Task>
     */
    private function eventTasks(): Collection
    {
        return $this->once('eventTasks', function (): Collection {
            $ids = [];

            foreach ([$this->mentions(), $this->assigned(), $this->created()] as $rows) {
                foreach ($rows as $row) {
                    $ids[] = (int) ($row['task_id'] ?? 0);
                }
            }

            $ids = array_values(array_unique(array_filter($ids)));

            return $ids === []
                ? collect()
                : Task::visibleTo($this->adminId)
                    ->whereIn('tasks.id', $ids)
                    ->get(['tasks.id', 'tasks.space_id']);
        });
    }

    /**
     * Which of these tasks carry a recurrence rule, in one query.
     *
     * ⚠️ ACROSS EVERY CARD THAT DRAWS A TICK BOX. A repeating task spawns its
     * successor when it is closed, and a card left out of this list is one
     * whose rows quietly take the ordinary path and never show the successor.
     *
     * @return array<int, bool>
     */
    private function repeatingIds(): array
    {
        return $this->once('repeatingIds', function (): array {
            $ids = [];

            foreach ([$this->urgent(), $this->soon(), $this->approvals(), $this->blocked()] as $set) {
                foreach ($set as $task) {
                    $ids[] = (int) $task->id;
                }
            }

            $ids = array_values(array_unique($ids));

            return $ids === []
                ? []
                : app(TaskRecurrenceService::class)->repeatingAmong($ids);
        });
    }

    /**
     * Open, non-trashed direct children, by parent id, across every set
     * {@see self::taskRows()} is called on — one query for the whole page,
     * the same shape as {@see self::repeatingIds()}. Grandchildren never
     * count, and a filter hiding a child does not shrink this: it is grouped
     * straight off `parent_task_id`, not off a row list Home has trimmed.
     *
     * @return array<int, int>
     */
    private function openSubtaskCounts(): array
    {
        return $this->once('openSubtaskCounts', function (): array {
            $ids = [];

            foreach ([$this->urgent(), $this->soon(), $this->approvals(), $this->blocked()] as $set) {
                foreach ($set as $task) {
                    $ids[] = (int) $task->id;
                }
            }

            $ids = array_values(array_unique($ids));

            if ($ids === []) {
                return [];
            }

            return Task::query()
                ->whereIn('parent_task_id', $ids)
                ->whereNull('completed_at')
                ->selectRaw('parent_task_id, count(*) as open_count')
                ->groupBy('parent_task_id')
                ->pluck('open_count', 'parent_task_id')
                ->map(fn ($n) => (int) $n)
                ->all();
        });
    }

    /**
     * What each of these files may be previewed AS, or null for none.
     *
     * ⚠️ THE SAME ANSWER THE PREVIEW ROUTE WILL GIVE, computed off the STORED
     * filename rather than the original, so the card cannot offer a Preview
     * the endpoint then 404s.
     *
     * ⚠️ AND THE CONVERTER IS ASKED ONCE, FOR THE PAGE. Whether a .docx can be
     * shown depends on a LibreOffice this instance may not have; it is a
     * question about the machine, not about any one file.
     *
     * @param Collection<int, \App\Models\Attachment> $files
     * @return array<int, string|null>
     */
    private function previewKinds(Collection $files): array
    {
        if ($files->isEmpty()) {
            return [];
        }

        $canConvert = app(AttachmentDocumentConverter::class)->isAvailable();
        $kinds = [];

        foreach ($files as $file) {
            $stored = (string) $file->filename;
            $kind = AttachmentPreview::kind($stored);

            $kinds[(int) $file->id] = $kind !== null
                && (!AttachmentPreview::needsConversion($stored) || $canConvert)
                    ? $kind
                    : null;
        }

        return $kinds;
    }

    // ── the space cards and the arrangement ─────────────────────────────

    /** @return array<int, string> */
    private function removedSpaceCards(): array
    {
        return $this->once('removedSpaceCards', fn (): array => self::removedSpaceCardNames($this->adminId));
    }

    /** @return array<int, int> Slot => space id. */
    private function spaceSlots(): array
    {
        return $this->once('spaceSlots', fn (): array => app(HomeSpaceCards::class)->forAdmin(
            $this->adminId,
            $this->removedSpaceCards() !== []
        ));
    }

    /** @return array<int, array{id: int, name: string}> */
    private function spaceAddable(): array
    {
        return $this->once('spaceAddable', fn (): array => app(HomeSpaceCards::class)->addable(
            $this->adminId,
            $this->removedSpaceCards() !== []
        ));
    }

    /**
     * ⚠️ THE CARD THAT EXPLAINS ITSELF, and it is drawn for exactly one
     * reader: somebody who belongs to no board, has none to add, and has not
     * already said they do not want the card. They are the one person who
     * cannot discover this feature any other way.
     */
    private function spaceEmpty(): bool
    {
        return $this->removedSpaceCards() === []
            && $this->spaceSlots() === []
            && $this->spaceAddable() === [];
    }

    /**
     * ⚠️ RESOLVED BEFORE THE ARRANGEMENT IS, because it decides what the
     * arrangement is allowed to hold: a space card exists per SLOT, and the
     * slots in use are what {@see HomeCardPreference} is told about.
     *
     * @return array{stacks: array<int, array<int, array{card: string, hidden: bool}>>, hidden: array<int, string>}
     */
    private function homeCards(): array
    {
        return $this->once('homeCards', function (): array {
            // ⚠️ THE SAME NAMES {@see self::resolvedCards()} RETURNS, WITH THE
            // ONE THING IT DELIBERATELY LEAVES OUT FOLDED BACK IN. That method
            // always resolves `$empty` as `false`; this page still draws the
            // explain-yourself placeholder for a reader with no boards at all,
            // so it is added here rather than duplicating the three calls
            // underneath resolvedCards() a second time with a different flag.
            $extra = self::resolvedCards($this->adminId);

            if ($this->spaceEmpty() && !in_array(HomeSpaceCards::nameFor(1), $extra, true)) {
                $extra[] = HomeSpaceCards::nameFor(1);
                sort($extra);
            }

            return app(HomeCardPreference::class)->layout($this->adminId, $extra);
        });
    }

    /**
     * One entry per space card: what its board has to say.
     *
     * ⚠️ EVERY BOARD IN ONE ASK. {@see OverviewDigest::spaceOverviews()} takes
     * the whole list and answers in three queries; a loop calling it per slot
     * was three queries per CARD.
     *
     * ⚠️ AND A SLOT WHOSE BOARD CAME BACK EMPTY IS DROPPED, not drawn as null.
     * A null is the "you will see details here" state, which belongs to a
     * reader with no boards at all — drawing it for a board the digest
     * declined to scope would tell somebody with four cards that they have
     * none.
     *
     * @return array<int, array<string, mixed>|null> Keyed by slot.
     */
    private function spaceCardPayload(): array
    {
        return $this->once('spaceCardPayload', function (): array {
            if ($this->spaceEmpty()) {
                return [1 => null];
            }

            $slots = $this->spaceSlots();

            if ($slots === []) {
                return [];
            }

            $cards = $this->digest()->spaceOverviews($this->adminId, array_values($slots));
            $payload = [];

            foreach ($slots as $slot => $spaceId) {
                if (isset($cards[$spaceId])) {
                    $payload[$slot] = $cards[$spaceId];
                }
            }

            return $payload;
        });
    }

    // ── the Today card's own reads ──────────────────────────────────────

    /**
     * ⚠️ NONE OF THE THREE FEEDS NEEDS A GUARD HERE, and for two different
     * reasons: `timeBlockChips()` goes through {@see TimeBlockReader::chips()}
     * and the two calendar feeds through {@see ReadsCalendarFeeds} itself,
     * both of which carry the young-table posture. `dueTodayTimed()` is the
     * one genuinely old-table read — it is `tasks`, and stays loud on purpose.
     *
     * @return array<string, mixed> {@see TodayPlanCard::build()}
     */
    private function todayPlan(): array
    {
        return $this->once('todayPlan', function (): array {
            $now = $this->now();
            $todayYmd = $now->format('Y-m-d');
            $editable = $this->editableIds();

            return TodayPlanCard::build(
                $this->timeBlockChips($this->adminId, $todayYmd),
                $this->meetingChips(),
                $this->todayPlanTaskRows($this->dueTimedToday(), $editable),
                ($now->hour * 60) + $now->minute,
                // This reader's own 12h/24h clock (plan §4).
                app(RegionPreference::class)->clock($this->adminId)
            );
        });
    }

    /**
     * A due-timed task, in the minimal shape {@see TodayPlanCard} reads.
     *
     * ⚠️ NOT {@see CalendarChip::fromTask()}. That shape carries an assignee,
     * labels, sortable facts and asks for repeats/editable/sort options — none
     * of which this compact card draws. Six facts is what a row here needs.
     *
     * ⚠️ THE LIVE CONSUMER OF `type` IS THE CONVERT SUBMENU, not the
     * "Approve"/"Mark complete" fork — an approval never reaches this card at
     * all. What the kind decides here is whether "Convert to → Milestone"
     * raises the warning that converting CLEARS the start date.
     *
     * @param Collection<int, Task> $tasks
     * @param array<int, bool> $editable
     * @return array<int, array<string, mixed>>
     */
    private function todayPlanTaskRows(Collection $tasks, array $editable): array
    {
        return $tasks->map(static fn (Task $task): array => [
            'id' => (int) $task->id,
            'title' => (string) $task->title,
            'time' => CalendarChip::clockTime($task->due_time),
            'minutes' => CalendarChip::minutes($task->duration_minutes),
            'url' => route('app.items.open', ['task' => (int) $task->id]),
            'can_edit' => !empty($editable[(int) $task->id]),
            'type' => $task->kind(),
        ])->all();
    }

    /**
     * Whether the Today card should say, once, that yesterday went unclosed.
     *
     * ⚠️ EXACTLY ONE DAY OF MEMORY, AND THAT IS THE PROPOSAL'S OWN RULE RATHER
     * THAN AN IMPLEMENTATION LIMIT: guilt compounding over a week of unclosed
     * days is Sunsama's dark pattern, not ours. There is no count of missed
     * days and no walk backwards.
     *
     * ⚠️ AND ONLY WHERE THERE WAS SOMETHING TO CLOSE. A reader who never
     * opened the planner yesterday has no reckoning to have skipped.
     *
     * ⚠️ THE LEDGER IS ASKED FIRST, so the usual answer costs ONE indexed
     * query and stops. An instance without the S1 migration draws the card
     * untouched: a young table is FALSE in `isUnclosed()`, not "unclosed".
     */
    private function yesterdayUnclosed(): bool
    {
        $yesterday = $this->now()->copy()->subDay()->format('Y-m-d');

        if (!app(TaskDayCloseService::class)->isUnclosed($this->adminId, $yesterday)) {
            return false;
        }

        return $this->hadAPlanOn($yesterday);
    }

    /**
     * Whether this day held anything the reader could have reckoned with.
     *
     * ⚠️ A BLOCK **OR** A DEADLINE, which are the two halves the drawer itself
     * reckons over. A day with neither has an empty drawer, and nudging
     * somebody towards an empty drawer is worse than saying nothing.
     *
     * ⚠️ THE BLOCK READ IS GUARDED AND THE TASK READ IS NOT:
     * `task_time_blocks` is a young table and `tasks` has been there since the
     * product shipped, so a failure in the second one is a real failure and
     * should stay loud.
     */
    private function hadAPlanOn(string $ymd): bool
    {
        try {
            // access-checked: forDay() is `WHERE user_id = ?` throughout —
            // there is no cross-admin read path for this table at all.
            if (app(TaskTimeBlockService::class)->forDay($this->adminId, $ymd)->isNotEmpty()) {
                return true;
            }
        } catch (Throwable $e) {
            // No blocks table yet, so nothing was planned with one. The
            // deadline half below still answers.
        }

        return $this->digest()->dueOn($this->adminId, $ymd) > 0;
    }

    /**
     * Whether the Today card should say, once, that last week went unclosed.
     *
     * ⚠️ EXACTLY ONE WEEK OF MEMORY, and it is the proposal's rule rather than
     * a limit. The week before last is gone for good.
     *
     * ⚠️ AND IT IS DRAWN BESIDE THE DAILY LINE, NEVER INSTEAD OF IT. The two
     * say different things about different stretches — one evening, one week.
     */
    private function lastWeekUnclosed(): bool
    {
        $now = $this->now();
        $today = $now->format('Y-m-d');

        // ⚠️ THE MONDAY BEFORE THIS ONE, through PlannerWeek's own arithmetic
        // rather than `subWeek()->startOfWeek()`: this product names a week by
        // the Monday it starts on, and `mondayOf()` is where that is decided.
        $monday = PlannerWeek::mondayOf($now->copy()->subWeek()->format('Y-m-d'), $today);

        if (!app(TaskWeekCloseService::class)->isUnclosed($this->adminId, $monday)) {
            return false;
        }

        return $this->hadAWeek($monday);
    }

    /**
     * Whether a week held anything the reader could have reckoned with.
     *
     * ⚠️ AN INTENTION, A BLOCK **OR** A DEADLINE — one more than the daily
     * version, because a week has one more way of having been started.
     *
     * ⚠️ IN COST ORDER, AND EACH ONE STOPS AT THE FIRST YES. The expensive
     * case is the reader who has NEVER used either bookend: no yes to stop at,
     * so all three are paid to answer false and draw nothing.
     */
    private function hadAWeek(string $monday): bool
    {
        // access-checked: `WHERE user_id = ?` inside the service, and guarded
        // there too — a young table answers with an empty list.
        if (app(TaskWeekCloseService::class)->intentionsOf($this->adminId, $monday) !== []) {
            return true;
        }

        $sunday = Carbon::createFromFormat('!Y-m-d', $monday)->addDays(6)->format('Y-m-d');

        try {
            // access-checked: `WHERE user_id = ?` throughout. One grouped
            // query for the whole week rather than seven calls to forDay().
            if (app(TaskTimeBlockService::class)->plannedByDay($this->adminId, $monday, $sunday) !== []) {
                return true;
            }
        } catch (Throwable $e) {
            // No blocks table yet, so nothing was planned with one.
        }

        return $this->digest()->dueBetween($this->adminId, $monday, $sunday) > 0;
    }
}
