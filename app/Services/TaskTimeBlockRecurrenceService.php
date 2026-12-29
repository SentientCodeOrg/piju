<?php

namespace App\Services;

use App\Models\Task;
use App\Models\TimeBlock;
use App\Models\TimeBlockRecurrence;
use Illuminate\Database\Eloquent\ModelNotFoundException;
use Illuminate\Database\QueryException;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
// ⚠️ IMPORTED, AND THE DOCBLOCK THAT PROMISED IT WAS WRITTEN BEFORE IT WAS.
// {@see MAX_WALK_STEPS} said "hitting it is logged, never silent" while nothing
// in this file could log at all — a class-level docblock is not a `use`
// statement, and the same namespace trap that makes a bare `catch (Throwable)`
// inert would have made a bare `Log::` a fatal.
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Schema;
use InvalidArgumentException;
use Throwable;

/**
 * A block series — "Deep work, weekdays 9–11".
 *
 * The one reader and one writer of `task_time_block_recurrences`, and the only
 * thing that turns a rule into blocks. See
 * dev-docs/proposals/2026-08-28-tasks-recurring-blocks-design.md.
 *
 * ⚠️ MATERIALISED ROWS, NEVER VIRTUAL OCCURRENCES. Every occurrence is an
 * ordinary `task_time_blocks` row written through
 * {@see TaskTimeBlockService::createForRecurrence()}, so the agenda, the Today
 * card, the planner's capacity line, the Stats panel and the ICS feed read
 * exactly what they read before this feature existed. Virtual occurrences would
 * have taught seven readers to merge phantoms.
 *
 * ⚠️ PERSONAL, ALWAYS — {@see TaskTimeBlockService}'s access model, verbatim.
 * Every read and write here is `WHERE user_id = ?`; a rule belonging to
 * somebody else and one that never existed are the same
 * {@see ModelNotFoundException}, so 404 and never 403. Telling the two apart
 * would confirm another admin's plan exists.
 *
 * ⚠️ YOUNG-TABLE GUARDS ON READ PATHS ONLY, and `use Throwable` at the top of
 * this file is what makes them fire — a bare `catch (Throwable)` inside a
 * namespace catches `App\Services\Throwable`, which is nothing. A deploy
 * checks out code before it migrates, so a read that would 500 in that window
 * answers empty instead. WRITES keep no such guard and must not: a create that
 * pretends to have saved is worse than one that fails.
 *
 * ⚠️ VALIDATION REFUSES, AND EVERY REFUSAL IS A `__()` KEY —
 * {@see TaskTimeBlockService}'s posture again, for its reason: the controller
 * puts `getMessage()` straight into a 422's `error` field and the browser draws
 * it in a toast, so these are UI strings in the reader's own language rather
 * than log lines. The one deliberate exception is `interval`, which is CLAMPED
 * rather than refused — see {@see assertInterval()}.
 *
 * ⚠️ NO `whereDate()` / `DATE()`, the blocks-family rule. `block_date`,
 * `anchor_date`, `spawned_until` and `ends_on` are all plain `Y-m-d` strings in
 * the database, so every comparison here is a plain string comparison against
 * the raw column — which is also why `Y-m-d` ordering being lexicographic is
 * load-bearing rather than incidental.
 *
 * @package App\Services
 */
class TaskTimeBlockRecurrenceService
{
    /**
     * How far ahead the spawner fills, in days.
     *
     * ⚠️ FOURTEEN, DECIDED. ICS subscribers see a fortnight of the plan, and a
     * rule edit orphans at most a fortnight of rows — and it does not even do
     * that, because {@see update()} deletes the future attached occurrences
     * before it re-materialises.
     */
    public const HORIZON_DAYS = 14;

    /**
     * The most indexes {@see projectedDates()} will try in one pass over one
     * rule.
     *
     * ⚠️ A RUNAWAY VALVE, NOT A POLICY, and it no longer has the age of the rule
     * to absorb: every occurrence is computed straight from `anchor_date` at a
     * known index, and the first index that can reach the window is arrived at
     * by division rather than by walking to it. A ten-year-old daily rule costs
     * about four iterations a night now, not 3,650. What is left for the valve
     * to catch is a rule whose arithmetic somehow fails to advance at all.
     *
     * ⚠️ AND HITTING IT IS A `Log::warning` THAT DOES NOT ADVANCE THE
     * WATERMARK — see {@see materialize()}. The first draft of this class had a
     * docblock promising exactly that beside code that did neither: there was no
     * `Log` import in the file at all, and the watermark was written
     * unconditionally afterwards, so a rule that tripped the valve was recorded
     * as filled through the horizon and went quiet for ever.
     */
    public const MAX_WALK_STEPS = 10000;

    /**
     * The most rules {@see forAdmin()} will hand back in one read.
     *
     * ⚠️ A CEILING ON A HOT READ, NOT A LIMIT ON A READER. Rules are personal
     * and a person keeps a handful of habits, so two hundred is far past
     * anything real — it is here because `forAdmin()` runs on every render that
     * draws a block naming a rule, and "the list is short" was a belief about
     * readers rather than anything the query enforced. Nothing writes through
     * that read, so the cap can cost at most a badge; see its docblock.
     */
    public const MAX_RULES = 200;

    /**
     * @param TaskTimeBlockService $blocks The blocks table's one writer — every
     *        occurrence goes through it, so the block invariants are asserted
     *        in exactly one place.
     */
    public function __construct(private readonly TaskTimeBlockService $blocks)
    {
    }

    // ------------------------------------------------------------- writes

    /**
     * Cut a series from an existing block, which becomes its template.
     *
     * ⚠️ THE BLOCK IS THE TEMPLATE, DECIDED. There is no composer-side rule
     * authoring in v1: a reader plans one morning, likes it, and says "repeat".
     * So `task_id` XOR `title`, `start_time` and `duration_minutes` are COPIED
     * off the block rather than re-validated from a payload — the block has
     * already been through {@see TaskTimeBlockService}'s own assertions, and
     * asking for them again would let the two disagree.
     *
     * ⚠️ THE SOURCE BLOCK BECOMES THE SERIES' FIRST ATTACHED OCCURRENCE. It
     * gains `recurrence_id`, so it carries the badge, a series delete takes it
     * (if it is still in the future), and the UNIQUE stops the spawner ever
     * writing a second block on that date for this rule.
     *
     * ⚠️ AND `anchor_date` IS THE BLOCK'S OWN DATE, which is what makes a
     * series cut from NEXT Monday project the Monday after and not tomorrow.
     *
     * ⚠️ MATERIALISED IMMEDIATELY, so the reader sees the fortnight the moment
     * they ask for it rather than tomorrow at 05:45.
     *
     * @param int $adminId The owner — always the actor; there is no way to cut
     *        a series on somebody else's behalf.
     * @param int $blockId The block to use as the template.
     * @param array<string, mixed> $rule Keys: `frequency` (required),
     *        `interval`, `weekdays`, `ends_on`.
     * @return TimeBlockRecurrence
     * @throws ModelNotFoundException When the id is not one of this admin's own
     *         blocks.
     * @throws InvalidArgumentException When the rule fails validation, when the
     *         block is already an ATTACHED occurrence, or when it is a detached
     *         occurrence of a series that is still running — see the two
     *         refusals below, which are different sentences about different
     *         facts.
     */
    public function createFromBlock(int $adminId, int $blockId, array $rule): TimeBlockRecurrence
    {
        $block = $this->blocks->ownBlockOrFail($adminId, $blockId);

        // ⚠️ ONE SERIES PER BLOCK, AND THE TEST IS *ATTACHED*, NOT "NAMES A
        // RULE". A block that is still an occurrence has a rule to edit —
        // `update()` — and cutting a second series from it would leave the first
        // one's UNIQUE slot on this date held by a block the second one also
        // claims. The refusal names the act the reader wants.
        //
        // ⚠️ AND SINCE PHASE A3 IT FIRES ONLY FOR A **LIVE** RULE, which is what
        // it always meant. A block whose series was stopped now lets go of the
        // id in the same transaction that stopped it
        // ({@see releaseRemainingOccurrences()}), so this branch can no longer
        // be entered by a row whose rule is a dead number — which it could,
        // and which answered "this already repeats" to a reader looking at a
        // block that visibly does not.
        if ($this->attachedRuleIdOf($block) !== null) {
            throw new InvalidArgumentException(__('app.time_block_recur_err_already'));
        }

        // ⚠️ A DETACHED BLOCK WHOSE OLD RULE IS STILL RUNNING IS REFUSED, and
        // this is the second door onto F1's duplicate. The row is detached, so
        // it draws no ↻ and the ⋯ offers it "Repeat…" — but it is STILL HOLDING
        // `(old rule, its date)` in `uniq_task_time_blocks_recurrence_date`, and
        // that hold is the whole of what stops the old rule redrawing this
        // morning beside the reader's reshaped one. Attaching it to a new rule
        // hands that slot back, and the next edit of the old rule fills it: two
        // blocks on one date, at one time, with nothing on any screen to explain
        // the second. Exactly the failure the `detached` column was added for,
        // reached by another route.
        //
        // ⚠️ REFUSED RATHER THAN ACCEPTED-WITH-A-RESIDUAL, and the two were
        // genuinely close. A cross-day move already gives its old date back and
        // the design doc records that as a cost — but there the block has LEFT
        // the date, so a redraw puts one block on the old day and the reader's
        // on the new one, which is "the future takes the new rule" and reads
        // correctly. Here the block stays exactly where it is, so the redraw
        // lands on top of it. A refusal names a conflict the reader can resolve
        // in one act (stop the old series, from any of its other occurrences —
        // which then releases this row too, and "Repeat…" works); a residual
        // would be a duplicate they cannot explain and cannot undo.
        //
        // ⚠️ AND IT IS THE **RULE ROW** THAT IS ASKED, NOT THE ID. A row left
        // naming a rule nobody deleted through this service — a hand-run DELETE,
        // an instance restored from an older dump — is a dangle, not a conflict:
        // there is nothing left to redraw the date, so it is accepted and the
        // old provenance is overwritten below.
        $oldRuleId = $this->recurrenceIdOf($block);

        if ($oldRuleId !== null && $this->ruleStillLive($adminId, $oldRuleId)) {
            throw new InvalidArgumentException(__('app.time_block_recur_err_detached_live'));
        }

        $values = $this->assertRule($rule);

        return DB::transaction(function () use ($adminId, $block, $values): TimeBlockRecurrence {
            $series = new TimeBlockRecurrence([
                'user_id' => $adminId,
                // Copied, never re-read from the payload: the block already
                // answers the XOR and it is the template.
                'task_id' => $block->task_id,
                'title' => $block->task_id === null ? $block->title : null,
                'start_time' => (string) $block->start_time,
                'duration_minutes' => (int) $block->duration_minutes,
                'anchor_date' => $block->block_date->format('Y-m-d'),
                // Nothing filled yet. NULL rather than the anchor, so the very
                // first materialise has no watermark holding it back.
                'spawned_until' => null,
            ] + $values);

            $series->save();

            // The block the rule was cut from is occurrence one — and it is
            // ATTACHED again, which is the line that lets go of an older rule's
            // claim on this date. Since A3 that older rule is always one nothing
            // can redraw with: either it is gone (the branch above proved so) or
            // there was never one. A block cannot carry two series.
            $block->setAttribute('recurrence_id', (int) $series->id);
            $block->setAttribute('detached', false);
            $block->save();

            $this->materialize($series, $this->today());

            return $series;
        });
    }

    /**
     * Change a rule, and redraw the future under it.
     *
     * ⚠️ THE PAST KEEPS THE OLD SHAPE, THE FUTURE TAKES THE NEW ONE. Deleting
     * the future ATTACHED occurrences and resetting the watermark to today is
     * the whole mechanism: the mornings that already happened are the record of
     * time set aside and are never rewritten, while everything from tomorrow on
     * is re-projected from the rule as it now reads.
     *
     * ⚠️ ATTACHED ONLY, so a block somebody moved or resized — which detached
     * it — survives an edit to the rule it came from. Somebody touched it on
     * purpose.
     *
     * ⚠️ AND TODAY SURVIVES TOO (`block_date > today`), because today's hour may
     * already be half spent. The reader edits a rule at noon; the block they are
     * sitting in does not vanish underneath them.
     *
     * ⚠️ IT CAN RACE THE 05:45 SPAWNER, AND THE DAMAGE IS BOUNDED RATHER THAN
     * PREVENTED. `spawnDue()` loads every due rule up front and then materialises
     * them one at a time; a rule edited in the gap between its being loaded and
     * its being materialised is materialised from the SHAPE THE RUN LOADED —
     * into a window this method has just cleared. The reader would then see a
     * fortnight of the old rule beside the new one until the next night's run
     * corrects it. This is deliberately not locked: a row lock held across a
     * fill would put a nightly batch job in the way of an interactive save, to
     * defend a window of a few milliseconds once a day. What bounds it is the
     * UNIQUE — every one of those stale rows is one per date, so the worst case
     * is a wrong fortnight and never a doubled one — and the fact that the next
     * run rebuilds from the stored rule, which is the new one. Said out loud
     * here because it is the kind of thing that reads as a bug in a support
     * ticket.
     *
     * @param int $adminId
     * @param int $ruleId
     * @param array<string, mixed> $rule Same keys as {@see createFromBlock()}.
     * @return TimeBlockRecurrence
     * @throws ModelNotFoundException When the id is not one of this admin's own
     *         rules.
     * @throws InvalidArgumentException When the rule fails validation.
     */
    public function update(int $adminId, int $ruleId, array $rule): TimeBlockRecurrence
    {
        $series = $this->ownRuleOrFail($adminId, $ruleId);
        $values = $this->assertRule($rule);

        $today = $this->today();

        return DB::transaction(function () use ($adminId, $series, $values, $today): TimeBlockRecurrence {
            $this->deleteFutureOccurrences($adminId, (int) $series->id, $today);

            foreach ($values as $column => $value) {
                $series->setAttribute($column, $value);
            }

            // ⚠️ BACK TO TODAY, NOT TO NULL. The watermark is what keeps a
            // deleted occurrence deleted, and the dates the reader has already
            // walked past are settled whatever the rule now says — resetting it
            // to null would have the re-materialise below try to fill them,
            // which the fill window would refuse anyway and which would read as
            // an intent to back-fill.
            $series->spawned_until = $today;
            $series->save();

            $this->materialize($series, $today);

            return $series;
        });
    }

    /**
     * Stop a series: the rule, and every occurrence of it still to come.
     *
     * ⚠️ PAST ROWS STAY. They are the record of time that was set aside, and a
     * planner whose history rewrote itself when somebody stopped a habit would
     * make the Stats panel's "hours you set aside" bars shrink retroactively.
     *
     * ⚠️ DETACHED ROWS STAY. A block somebody moved or resized is a hand-placed
     * block; the series stopped claiming it at that moment, and this delete is
     * the series'.
     *
     * ⚠️ AND EVERY ROW THAT STAYS LETS GO OF THE RULE ID — see
     * {@see releaseRemainingOccurrences()}. The two exceptions above are about
     * which blocks SURVIVE; they were being read as "and they go on naming a
     * rule that no longer exists", which is a third thing nobody decided. A kept
     * block is a hand-made block from this moment on, and saying so in the row
     * is what lets the reader repeat it again.
     *
     * @param int $adminId
     * @param int $ruleId
     * @return void
     * @throws ModelNotFoundException When the id is not one of this admin's own
     *         rules.
     */
    public function deleteSeries(int $adminId, int $ruleId): void
    {
        $series = $this->ownRuleOrFail($adminId, $ruleId);

        DB::transaction(function () use ($adminId, $series): void {
            $this->deleteFutureOccurrences($adminId, (int) $series->id, $this->today());
            // ⚠️ AFTER THE DELETE AND INSIDE THE SAME TRANSACTION. After,
            // because releasing first would clear the very `recurrence_id` the
            // delete selects on and leave the future standing; inside, because
            // a rule row that went and a set of blocks still naming it is
            // exactly the half-landed state F9 made these transactions for.
            $this->releaseRemainingOccurrences($adminId, (int) $series->id);

            $series->delete();
        });
    }

    /**
     * Fill in every date this rule projects that is not settled yet.
     *
     * The window is `(max(spawned_until, today), today + HORIZON_DAYS]`, and
     * each of its two ends is a decision:
     *
     * ⚠️ THE WATERMARK IS THE LOWER BOUND, WHICH IS WHAT MAKES A DELETED
     * OCCURRENCE STAY DELETED. Nothing at or below `spawned_until` is ever
     * filled again, so removing next Tuesday's morning removes it for good with
     * no tombstone table anywhere. `today` joins the max so a rule whose
     * watermark is stale (a scheduler that was down for a week) resumes from
     * now rather than back-filling the week it missed — the same no-backfill
     * posture `tasks:spawn-recurring` states three times over.
     *
     * ⚠️ THE WALK STARTS AT `anchor_date`, EVERY TIME, AND NOT AT THE
     * WATERMARK. This is a deliberate departure from the design doc's first
     * sketch, and the reason is that `RecurrenceRule::next()` is PHASE-DEPENDENT
     * for every frequency except weekly-with-weekdays: it steps `interval` days,
     * weeks, months or years from whatever date it is handed. Walking from the
     * watermark would therefore re-phase the series on every single run — a
     * plain "every Tuesday" rule (weekly, interval 1, no weekday list) whose
     * watermark is a Saturday projects Saturdays from the next run onward, and
     * "every third day" drifts by whatever the horizon happens to be modulo
     * three. Walking from the anchor is the only start that keeps the projected
     * set stable, and every date below the window costs pure Carbon arithmetic
     * and no query at all. {@see MAX_WALK_STEPS} bounds the pathological case.
     *
     * ⚠️ A UNIQUE COLLISION IS A SKIP, NOT A FAILURE. `(recurrence_id,
     * block_date)` is the belt for a run that crashed half-way: a retry re-walks
     * the same dates, the ones already written are refused by the index, and the
     * rest are filled. Exactly `TaskTimeBlockService::create()`'s arrangement
     * with the client token, for the same reason — the loser of a race must not
     * turn a partly-finished job into a failed one.
     *
     * ⚠️ AND A REFUSED OCCURRENCE NEVER STOPS THE RULE. A template task the
     * owner has since lost, a day that is somehow full: the date is skipped and
     * the walk goes on. A series is not the place to fail loudly.
     *
     * @param TimeBlockRecurrence $series
     * @param string $todayYmd `Y-m-d`. Passed in rather than read here, because
     *        this class keeps no clock — the rule {@see PlannerWeek} states for
     *        the same reason, and what lets the fortnight be tested without
     *        waiting a fortnight.
     * @return int How many blocks were created.
     */
    public function materialize(TimeBlockRecurrence $series, string $todayYmd): int
    {
        $horizon = Carbon::parse($todayYmd)->startOfDay()->addDays(self::HORIZON_DAYS)->format('Y-m-d');
        $watermark = $series->spawned_until?->format('Y-m-d');

        // Plain string comparison: `Y-m-d` sorts lexicographically, which is
        // the whole reason this product stores dates that way.
        $floor = ($watermark !== null && $watermark > $todayYmd) ? $watermark : $todayYmd;
        $endsOn = $series->ends_on?->format('Y-m-d');

        $ceiling = ($endsOn !== null && $endsOn < $horizon) ? $endsOn : $horizon;

        $dates = $this->projectedDates($series, $floor, $ceiling);

        if ($dates === null) {
            // ⚠️ THE VALVE, AND IT NEITHER ADVANCES THE WATERMARK NOR PRETENDS
            // TO HAVE FINISHED. A pass that ran out of steps has not filled the
            // window, and writing the horizon down would settle every date it
            // never reached — the series would go quiet for ever, with the
            // spawner's own predicate then skipping it because it looks
            // up-to-date. Left where it was, the next run retries it.
            Log::warning('Block recurrence walk hit its step ceiling and filled nothing.', [
                'recurrence_id' => (int) $series->id,
                'user_id' => (int) $series->user_id,
                'anchor_date' => $series->anchor_date->format('Y-m-d'),
                'frequency' => (string) $series->frequency,
                'interval' => (int) $series->interval,
                'steps' => self::MAX_WALK_STEPS,
            ]);

            return 0;
        }

        $created = 0;

        foreach ($dates as $date) {
            if ($this->placeOccurrence($series, $date)) {
                $created++;
            }
        }

        // ⚠️ THE HORIZON, NOT THE LAST DATE WRITTEN. A weekly rule fills two
        // Tuesdays and settles the whole fortnight, so tomorrow's run does not
        // re-offer the Wednesday in between; and a rule that has ENDED settles
        // its fortnight too, which is what stops the spawner picking it up again
        // every night for ever.
        //
        // ⚠️ AND THE HORIZON RATHER THAN `$ceiling`. A rule ending next Tuesday
        // must still settle the fortnight, or its watermark stays below the
        // moving horizon and the predicate re-selects it every night for the
        // rest of time. {@see spawnDue()} drops ended rules out of the selection
        // as well, which is the belt to this brace.
        $this->rememberWatermark($series, $horizon);

        return $created;
    }

    /**
     * The dates this rule lands on inside `($floor, $ceiling]`.
     *
     * ⚠️ EVERY DATE IS COMPUTED DIRECTLY FROM `anchor_date`, and that is a
     * deliberate departure from {@see RecurrenceRule::next()}, which this method
     * replaces for the walk (the class is still the vocabulary, the interval
     * clamp and the weekday parser — see {@see assertRule()}). `next()` steps
     * from wherever it is handed, so ITERATING it accumulates its own clamping:
     * a monthly rule anchored on 31 January goes 28 February, then 28 March, 28
     * April — the no-overflow clamp is applied once and never recovered from, so
     * a reader who set aside the last day of every month gets the 28th for ever
     * after February. Computed from the anchor, `k` months on, the same rule is
     * 28 February and then 31 March, which is what "the 31st" means. Leap day
     * yearly behaves the same way round.
     *
     * ⚠️ AND IT IS ALSO WHAT MAKES THE WALK COST THE WINDOW RATHER THAN THE AGE
     * OF THE RULE. `$k0` below is a LOWER BOUND on the first index that can
     * reach the floor, got by dividing the days to cover by the LONGEST a single
     * step can be (a month is at most 31 days, a year at most 366) — never the
     * shortest, which would overshoot and silently skip occurrences. From there
     * the loop steps forward a handful of times to the real first index. A daily
     * rule anchored ten years ago used to cost 3,650 iterations every night and
     * now costs about four.
     *
     * ⚠️ WEEKLY WITH A WEEKDAY LIST IS CYCLES OF WEEKS, NOT SINGLE STEPS, which
     * is `nextWeekday()`'s own semantics said the other way round: the listed
     * days inside one week are all occurrences, and `interval` advances whole
     * weeks only once that week is spent. So the closed form walks WEEKS from
     * the anchor's own week and emits the listed days inside each.
     *
     * ⚠️ STRICTLY AFTER THE ANCHOR, always. `next()` never returns the date it
     * was handed, and the anchor's own block already exists — it is the template
     * the series was cut from.
     *
     * @param TimeBlockRecurrence $series
     * @param string $floor `Y-m-d`, EXCLUSIVE. Nothing at or below it is
     *        touched: that is the watermark keeping deleted occurrences deleted.
     * @param string $ceiling `Y-m-d`, INCLUSIVE.
     * ⚠️ `protected`, NOT `private`, AND ONLY SO THE VALVE HAS A WAY IN. Since
     * the walk became closed-form its step ceiling is unreachable through every
     * public input — the window is a fortnight and `$k0` lands a handful of
     * steps below it — which is exactly what {@see MAX_WALK_STEPS} is for and
     * exactly why {@see materialize()}'s handling of a null from here would
     * otherwise be a branch nothing could ever enter, and so a branch nobody
     * would notice rotting. The test file overrides this to return null.
     *
     * @return array<int, string>|null The dates, ascending — or null when the
     *         walk ran past {@see MAX_WALK_STEPS} without finishing, which the
     *         caller logs and treats as "nothing filled".
     */
    protected function projectedDates(TimeBlockRecurrence $series, string $floor, string $ceiling): ?array
    {
        if ($ceiling <= $floor) {
            return [];
        }

        $anchor = Carbon::parse($series->anchor_date->format('Y-m-d'))->startOfDay();
        $anchorYmd = $anchor->format('Y-m-d');
        $frequency = (string) $series->frequency;
        $interval = max(1, min(RecurrenceRule::MAX_INTERVAL, (int) $series->interval));
        $weekdays = RecurrenceRule::parseWeekdays($series->weekdays);

        if ($frequency === RecurrenceRule::WEEKLY && $weekdays !== []) {
            return $this->weekdayDates($anchor, $anchorYmd, $weekdays, $interval, $floor, $ceiling);
        }

        // The longest one step of this rule can possibly be, in days. Used only
        // to skip indexes that cannot reach the floor — so it must never be an
        // UNDER-estimate, which would jump the walk past real occurrences.
        $longestStep = match ($frequency) {
            RecurrenceRule::WEEKLY => 7 * $interval,
            RecurrenceRule::MONTHLY => 31 * $interval,
            RecurrenceRule::YEARLY => 366 * $interval,
            default => $interval,
        };

        $dates = [];
        // ⚠️ `(int)` ROUND THE FLOAT. Carbon 3's diffInDays() answers a float
        // and `intdiv()` refuses one outright — a TypeError inside the nightly
        // spawner, which is the one caller nobody is watching.
        $toFloor = (int) $anchor->diffInDays(Carbon::parse($floor)->startOfDay(), false);
        $k = max(1, intdiv(max(0, $toFloor), $longestStep));

        for ($step = 0; $step < self::MAX_WALK_STEPS; $step++, $k++) {
            $at = match ($frequency) {
                RecurrenceRule::WEEKLY => $anchor->copy()->addWeeks($k * $interval),
                RecurrenceRule::MONTHLY => $anchor->copy()->addMonthsNoOverflow($k * $interval),
                RecurrenceRule::YEARLY => $anchor->copy()->addYearsNoOverflow($k * $interval),
                // An unknown frequency repeats daily rather than never — the
                // rule RecurrenceRule::next() states, kept.
                default => $anchor->copy()->addDays($k * $interval),
            };

            $date = $at->format('Y-m-d');

            if ($date > $ceiling) {
                return $dates;
            }

            if ($date > $floor) {
                $dates[] = $date;
            }
        }

        return null;
    }

    /**
     * The weekly-with-a-weekday-list half of {@see projectedDates()}.
     *
     * @param Carbon $anchor Start of day.
     * @param string $anchorYmd
     * @param int[] $weekdays ISO days, already parsed.
     * @param int $interval Whole weeks between cycles.
     * @param string $floor `Y-m-d`, exclusive.
     * @param string $ceiling `Y-m-d`, inclusive.
     * @return array<int, string>|null Null on the step ceiling.
     */
    protected function weekdayDates(
        Carbon $anchor,
        string $anchorYmd,
        array $weekdays,
        int $interval,
        string $floor,
        string $ceiling
    ): ?array {
        $days = array_values(array_unique($weekdays));
        sort($days);

        // ⚠️ MONDAY OF THE ANCHOR'S OWN WEEK, because ISO weekday 1 is Monday
        // and the listed days are ISO. Cycle `c` is that Monday plus
        // `c * interval` weeks, and the occurrences in it are its listed days —
        // which is exactly what nextWeekday() produces one at a time.
        $weekStart = $anchor->copy()->subDays($anchor->isoWeekday() - 1);
        $dates = [];
        $toFloor = (int) $weekStart->diffInDays(Carbon::parse($floor)->startOfDay(), false);
        $cycle = max(0, intdiv(max(0, $toFloor), 7 * $interval));

        for ($step = 0; $step < self::MAX_WALK_STEPS; $step++, $cycle++) {
            $opens = $weekStart->copy()->addWeeks($cycle * $interval);
            $past = false;

            foreach ($days as $day) {
                $date = $opens->copy()->addDays($day - 1)->format('Y-m-d');

                if ($date > $ceiling) {
                    $past = true;

                    break;
                }

                // Strictly after the anchor and strictly above the floor: the
                // anchor's own block already exists, and everything at or below
                // the watermark is settled.
                if ($date > $anchorYmd && $date > $floor) {
                    $dates[] = $date;
                }
            }

            if ($past) {
                return $dates;
            }
        }

        return null;
    }

    /**
     * Fill the horizon for every rule that has fallen behind it.
     *
     * ⚠️ A RULE WHOSE TEMPLATE TASK IS **GONE** IS DELETED, COUNTED SKIPPED,
     * AND NEVER A THROW — {@see TaskRecurrenceService::spawnDue()}'s
     * trashed-anchor rule. "Gone" means the row is deleted outright or sitting in
     * the bin, and it is asked of the DATABASE rather than of the reader: see
     * {@see templateStillExists()} for the argument, which is that this branch
     * hard-deletes a rule and — since the fix to {@see forgetRule()} — a
     * fortnight of blocks with it, with no bin and no undo for either, so a
     * cached permission set must not be able to fire it.
     *
     * ⚠️ A RULE WHOSE TASK IS MERELY OUT OF REACH IS SKIPPED AND KEPT — the
     * third outcome, and the one this method used not to have. No new
     * occurrences are drawn while the owner cannot see the work; the rule
     * resumes on the first run after the grant comes back. Counted in `skipped`
     * beside the deletions and worded differently in the log, so a person
     * reading it can tell a habit that ENDED from one that is waiting.
     *
     * ⚠️ A BARE SERIES HAS NO TASK TO LOSE and is touched by neither.
     *
     * ⚠️ AND AN ENDED RULE IS NOT EVEN SELECTED. `spawned_until` settles at
     * the horizon, which moves a day every night, so "behind the horizon" is
     * true of every rule that has ever existed and this query used to load all
     * of them, for ever — including series whose `ends_on` passed years ago,
     * which then walked, projected nothing, and wrote the watermark forward
     * again. The `ends_on` clause is what makes {@see materialize()}'s claim
     * ("a rule that has ENDED settles its fortnight too, which is what stops the
     * spawner picking it up again every night for ever") actually true.
     *
     * ⚠️ ONE RULE'S FAILURE IS NOT THE RUN'S. Each rule materialises inside its
     * own try, the same way `TaskRecurrenceService::copyBoards()` refuses to let
     * one board cost the occurrence.
     *
     * @param string|null $todayYmd `Y-m-d`; today when omitted. Injected so the
     *        command and its tests can move the clock.
     * @return array{created: int, skipped: int, log: array<int, string>}
     */
    public function spawnDue(?string $todayYmd = null): array
    {
        $today = $todayYmd ?? $this->today();
        $horizon = Carbon::parse($today)->startOfDay()->addDays(self::HORIZON_DAYS)->format('Y-m-d');

        $result = ['created' => 0, 'skipped' => 0, 'log' => []];

        try {
            $rules = TimeBlockRecurrence::query()
                ->where(function ($behind) use ($horizon): void {
                    $behind->whereNull('spawned_until')
                        ->orWhere('spawned_until', '<', $horizon);
                })
                // ⚠️ A RULE THAT HAS RUN OUT IS NOT DUE. A plain string
                // comparison against the raw column, the blocks-family rule —
                // and `whereNull` first, because "no end date" is the common
                // case and a NULL satisfies no comparison.
                ->where(function ($live) use ($today): void {
                    $live->whereNull('ends_on')
                        ->orWhere('ends_on', '>=', $today);
                })
                ->orderBy('id')
                ->get();
        } catch (Throwable $e) {
            // The young-table posture: an instance whose migration has not
            // landed yet has no series to spawn, and the scheduler must not
            // start mailing failures about it.
            $result['log'][] = 'time_block_recurrences is not available: ' . $e->getMessage();

            return $result;
        }

        foreach ($rules as $series) {
            // ⚠️ GONE FIRST, OUT OF REACH SECOND, AND THEY ARE TWO DIFFERENT
            // ACTS. The first destroys; the second waits. Asked in that order
            // because a task that no longer exists is also invisible, and
            // answering "wait" to it would keep a rule alive against a row that
            // is never coming back.
            if (!$this->templateStillExists($series)) {
                $this->forgetRule($series);
                $result['skipped']++;
                $result['log'][] = sprintf(
                    'Rule %d dropped: its task is gone.',
                    (int) $series->id
                );
                continue;
            }

            if (!$this->templateStillVisible($series)) {
                $result['skipped']++;
                $result['log'][] = sprintf(
                    'Rule %d left alone: its task is out of reach for now.',
                    (int) $series->id
                );
                continue;
            }

            try {
                $made = $this->materialize($series, $today);
            } catch (Throwable $e) {
                $result['skipped']++;
                $result['log'][] = sprintf('Rule %d produced nothing: %s', (int) $series->id, $e->getMessage());
                continue;
            }

            $result['created'] += $made;

            if ($made > 0) {
                $result['log'][] = sprintf('Rule %d: %d block(s) through %s.', (int) $series->id, $made, $horizon);
            }
        }

        return $result;
    }

    /**
     * Drop the rules belonging to tasks that are gone.
     *
     * ⚠️ THE SAME BACKSTOP {@see TaskRecurrenceService::forgetTasks()} IS, and
     * it exists for the same reason: there is no foreign key here (the
     * blocks-family rule), so nothing in the database removes a rule when its
     * task is purged. `TaskPurgeService::TASK_CHILD_TABLES` carries this table
     * and is the path that actually fires on the trash screen's "delete
     * permanently"; this method is for any caller holding the ids directly.
     *
     * ⚠️ A BARE SERIES NAMES NO TASK and is untouched — `whereIn` never matches
     * a NULL.
     *
     * @param int[] $taskIds
     * @return void
     */
    public function forgetTasks(array $taskIds): void
    {
        $taskIds = array_values(array_unique(array_map('intval', $taskIds)));

        if ($taskIds === []) {
            return;
        }

        try {
            foreach (array_chunk($taskIds, 200) as $chunk) {
                TimeBlockRecurrence::query()->whereIn('task_id', $chunk)->delete();
            }
        } catch (Throwable $e) {
            // A rule nobody could drop is not worth losing the delete over.
            // spawnDue() refuses an unreachable template as well, so the series
            // still stops on the next run.
        }
    }

    // -------------------------------------------------------------- reads

    /**
     * Every rule this admin owns, newest first.
     *
     * ⚠️ BOUNDED — {@see MAX_RULES}. This is read by {@see TimeBlockReader} on
     * every agenda, Today card and planner render where a block names a rule, so
     * it is an unbounded `SELECT *` on a hot path, and the only thing keeping it
     * small is that a personal habit list is small. That is a belief about
     * readers rather than a property of the query. The cap is generous enough
     * that nobody meets it and small enough that nothing here can ever load a
     * table.
     *
     * ⚠️ AND WHAT FALLS OFF THE END IS A BADGE, NOT A BLOCK. Newest first, so a
     * reader past the cap loses the ↻ and the two series rows on occurrences of
     * their OLDEST rules — the same "no badge, offer Repeat…" answer a rule that
     * cannot be read already gets ({@see TimeBlockReader::recurrenceFor()}), and
     * a designed failure rather than a new one. Nothing the spawner or any write
     * does goes through here: `spawnDue()` has its own selection and every write
     * finds its rule by id.
     *
     * @param int $adminId
     * @return array<int, TimeBlockRecurrence> Empty when the table is not
     *         there yet — see the class docblock's young-table note.
     */
    public function forAdmin(int $adminId): array
    {
        try {
            // access-checked: `WHERE user_id = ?` like every other read of
            // this table — see the class docblock.
            return TimeBlockRecurrence::query()
                ->where('user_id', $adminId)
                ->orderByDesc('id')
                ->limit(self::MAX_RULES)
                ->get()
                ->all();
        } catch (Throwable $e) {
            return [];
        }
    }

    /**
     * The `recurrence_id` a block carries, answering null where the column has
     * not landed yet.
     *
     * ⚠️ `getAttributes()`, NOT `->recurrence_id`. The magic accessor answers
     * null for a column that is missing AND for one that is present and empty,
     * which is the right answer for this caller either way — but asking the
     * loaded row directly is what makes the intent readable next to
     * {@see TaskTimeBlockService::detachFromSeries()}, which has to tell the two
     * apart.
     *
     * ⚠️ PUBLIC SINCE PHASE A2, the reason A1 made `ownBlockOrFail()` public:
     * {@see TimeBlockReader} has to ask this of every block it draws, and a
     * second copy of the young-column read is exactly the kind of three-line
     * subtlety that gets copied as `->recurrence_id` and then answers "no
     * series" for a whole deploy without anybody noticing. Widening the one
     * spelling is a smaller surface than a second one.
     *
     * @param TimeBlock $block
     * @return int|null
     */
    public function recurrenceIdOf(TimeBlock $block): ?int
    {
        $attributes = $block->getAttributes();
        $value = $attributes['recurrence_id'] ?? null;

        return ($value === null || $value === '') ? null : (int) $value;
    }

    // ------------------------------------------------------------ internals

    /**
     * Write one occurrence, or decline the date.
     *
     * ⚠️ A `QueryException` IS RE-READ BEFORE IT IS BELIEVED, and that is the
     * whole of this method's care. Catching the class and calling it "the UNIQUE
     * doing its job" was the first draft, and it swallowed every other way a
     * write can fail — a deadlock, a lock-wait timeout, a value too long, a
     * column that has not landed yet — as "this date is already filled", which
     * is the one report that makes a run look successful while it wrote nothing.
     * The `client_token` path this claimed to be following does not do that: it
     * re-reads and hands back the row it finds. So this asks the same question,
     * and a date that turns out NOT to be filled rethrows into
     * {@see spawnDue()}'s per-rule catch, which names the rule in the run's log.
     *
     * @param TimeBlockRecurrence $series
     * @param string $ymd `Y-m-d`.
     * @return bool Whether a block was created.
     * @throws QueryException When the write failed for a reason that is not
     *         "this date already carries this series' occurrence".
     */
    private function placeOccurrence(TimeBlockRecurrence $series, string $ymd): bool
    {
        try {
            // ⚠️ INSIDE ITS OWN SAVEPOINT, AND ON POSTGRES THAT IS THE WHOLE
            // DIFFERENCE. The catch below asks the database whether the date is
            // already filled — but a failed statement ABORTS THE WHOLE
            // TRANSACTION here (25P02, the rule AGENTS.md states), so that
            // question could not be asked: `occurrenceExists()` failed in turn,
            // answered false, and the caller rethrew a duplicate it was written
            // to tolerate. MySQL, where this was first written, lets the
            // session carry on after a failed statement, which is why the bug
            // arrived with the port rather than with the logic.
            //
            // A nested transaction is a SAVEPOINT, so the duplicate rolls back
            // to it and leaves the session — and any transaction this is
            // running inside — usable.
            DB::transaction(function () use ($series, $ymd): void {
                $this->blocks->createForRecurrence((int) $series->user_id, (int) $series->id, [
                    'task_id' => $series->task_id,
                    'title' => $series->title,
                    'block_date' => $ymd,
                    'start_time' => (string) $series->start_time,
                    'duration_minutes' => (int) $series->duration_minutes,
                ]);
            });

            return true;
        } catch (QueryException $e) {
            // ⚠️ THE UNIQUE DOING ITS JOB — IF IT REALLY IS. This date carrying
            // an occurrence of this series is a retry after a crashed run, or
            // two spawners racing, and the row that is there is the row that was
            // wanted. Anything else is a failure and must travel.
            if (!$this->occurrenceExists($series, $ymd)) {
                throw $e;
            }

            return false;
        } catch (Throwable $e) {
            // A template task the owner has since lost, or anything else the
            // block writer refuses. One date, not the series — see
            // materialize()'s docblock.
            return false;
        }
    }

    /**
     * Whether this series already has a block on this date.
     *
     * ⚠️ IT ASKS BY `recurrence_id` AND NOT ALSO BY `detached`, because the
     * question is about the UNIQUE and the UNIQUE does not know about detaching.
     * A reshaped occurrence still occupies `(rule, date)` — that is the point of
     * keeping its provenance — so a re-materialise of that date is correctly
     * "already filled" rather than a second block on top of the reader's.
     *
     * ⚠️ AND A FAILURE HERE ANSWERS FALSE, which makes the caller RETHROW. Not
     * knowing whether a write landed is not evidence that it did, and the honest
     * report for that is the one that reaches the run's log.
     *
     * @param TimeBlockRecurrence $series
     * @param string $ymd `Y-m-d`.
     * @return bool
     */
    private function occurrenceExists(TimeBlockRecurrence $series, string $ymd): bool
    {
        try {
            // access-checked: `WHERE user_id = ?` like every read in this
            // family, though the rule already names its own owner.
            return TimeBlock::query()
                ->where('user_id', (int) $series->user_id)
                ->where('recurrence_id', (int) $series->id)
                ->where('block_date', $ymd)
                ->exists();
        } catch (Throwable $e) {
            return false;
        }
    }

    /**
     * The rule a block is an ATTACHED occurrence of, or null.
     *
     * ⚠️ TWO COLUMNS, ONE ANSWER, AND EVERY CALLER WANTS THIS ONE RATHER THAN
     * {@see recurrenceIdOf()}. A reshaped occurrence keeps `recurrence_id` so it
     * goes on holding its slot in `uniq_task_time_blocks_recurrence_date` — see
     * {@see TaskTimeBlockService::detachFromSeries()} — so the raw id no longer
     * answers "is this the series' to redraw, delete or badge". This does.
     *
     * ⚠️ A ROW WITHOUT THE `detached` COLUMN READS AS ATTACHED, which is right on
     * an instance mid-migration: nothing there can have been detached, because
     * nothing there can record it.
     *
     * @param TimeBlock $block
     * @return int|null
     */
    public function attachedRuleIdOf(TimeBlock $block): ?int
    {
        $ruleId = $this->recurrenceIdOf($block);

        if ($ruleId === null) {
            return null;
        }

        $attributes = $block->getAttributes();

        return !empty($attributes['detached']) ? null : $ruleId;
    }

    /**
     * Remove this rule's occurrences from tomorrow onward, attached ones only.
     *
     * ⚠️ ONE FAILURE IS EXCUSED AND EVERY OTHER ONE TRAVELS — {@see
     * placeOccurrence()}'s rule, arrived at here for a worse reason. This used
     * to `catch (Throwable)` and return, on the young-column argument in the
     * comment below; that argument is true of exactly one failure and was being
     * applied to all of them. Both callers run inside a transaction that then
     * DELETES THE RULE, so a deadlock, a lock-wait timeout or a connection that
     * dropped mid-statement would have committed a series delete whose
     * occurrences survived it — a fortnight of blocks naming a rule row that is
     * gone, with no badge, no menu row and nothing left able to sweep them.
     * That is the very orphan F4 fixed, re-made by the handler meant to be
     * careful.
     *
     * ⚠️ AND THE EXCUSED CASE IS ASKED, NOT ASSUMED. `columnsAreMissing()` goes
     * back to the schema; a failure it cannot explain is re-thrown, so the
     * transaction rolls back and the rule stays. Since the third migration
     * (`2026_08_28_150600`) that window is the intra-deploy one only — code
     * checked out ahead of `artisan migrate`, minutes rather than a release.
     *
     * @param int $adminId
     * @param int $ruleId
     * @param string $todayYmd `Y-m-d`.
     * @return void
     * @throws Throwable When the delete failed for any reason other than the
     *         columns not being there yet.
     */
    private function deleteFutureOccurrences(int $adminId, int $ruleId, string $todayYmd): void
    {
        try {
            // access-checked: `WHERE user_id = ?` as well as the rule id,
            // though the caller has already proved the rule is this admin's.
            // `recurrence_id` carries no foreign key — the product's standing
            // rule — so it is an id nothing in the database vouches for, and a
            // delete leaning on it alone would be one stale number away from
            // reaching into another admin's day.
            TimeBlock::query()
                ->where('user_id', $adminId)
                ->where('recurrence_id', $ruleId)
                // ⚠️ ATTACHED ONLY, AND THIS IS THE CLAUSE THAT SPARES A
                // RESHAPED OCCURRENCE. `recurrence_id` alone no longer means
                // "the series' to delete" — a resized block keeps its id so it
                // goes on holding its UNIQUE slot, and only the boolean says
                // whether the series may still redraw it. Without this clause a
                // rule edit would delete the very block the reader had just
                // reshaped, which is the opposite of "modified occurrences are
                // kept".
                ->where('detached', false)
                // A plain comparison against the raw column, never
                // `whereDate()` — the blocks-family rule.
                ->where('block_date', '>', $todayYmd)
                ->delete();
        } catch (Throwable $e) {
            if (!$this->columnsAreMissing()) {
                throw $e;
            }

            // The columns are not there yet, so there are no occurrences to
            // remove. This runs inside two WRITES, and it is the one part of
            // them that is honestly a no-op without the migration: the rule
            // itself still saves, and the spawner fills nothing until the
            // columns land.
        }
    }

    /**
     * Release every row this rule still has a claim on.
     *
     * ⚠️ IT RUNS WHERE THE RULE IS ABOUT TO STOP EXISTING, and only there.
     * {@see deleteFutureOccurrences()} takes the future attached rows; what is
     * LEFT naming this rule is the past, today's, and anything somebody
     * reshaped — three sets that are all deliberately kept. Kept rows that go on
     * carrying a dead rule id are the problem: nothing can read that rule any
     * more, so the badge is already gone, but the id is still there, and every
     * caller that asks a question of it gets a wrong answer at some cost.
     *
     *  - `/repeat` on such a row used to refuse with "this already repeats" —
     *    a dead end on a block whose series the reader had just stopped, and
     *    the exact opposite of what the ⋯ was offering them.
     *  - {@see TimeBlockReader::rulesBehind()} reads the whole rule list for a
     *    day the moment ONE block names a rule, and a dangling id makes it do
     *    that for a day with no series left on it at all.
     *  - it also holds a slot in `uniq_task_time_blocks_recurrence_date` for a
     *    rule nothing can ever redraw.
     *
     * ⚠️ `detached` GOES BACK TO FALSE WITH IT, because the two are a pair and
     * a row saying "detached from nothing" is a state no query has a meaning
     * for. What is left is an ordinary hand-made block, which is what it now is.
     *
     * ⚠️ NOT CALLED BY {@see update()}. There the rule SURVIVES: its past and
     * its reshaped rows go on belonging to a series that still exists, and
     * clearing them would drop the provenance that keeps a reshaped occurrence
     * holding its date against the very re-materialise `update()` is about to do.
     *
     * @param int $adminId
     * @param int $ruleId
     * @return void
     * @throws Throwable When the update failed for any reason other than the
     *         columns not being there yet — see
     *         {@see deleteFutureOccurrences()} for why that must travel.
     */
    private function releaseRemainingOccurrences(int $adminId, int $ruleId): void
    {
        try {
            // access-checked: `WHERE user_id = ?` beside the rule id, for the
            // reason deleteFutureOccurrences() gives — `recurrence_id` carries
            // no foreign key, so it is an id nothing in the database vouches for.
            TimeBlock::query()
                ->where('user_id', $adminId)
                ->where('recurrence_id', $ruleId)
                ->update(['recurrence_id' => null, 'detached' => false]);
        } catch (Throwable $e) {
            if (!$this->columnsAreMissing()) {
                throw $e;
            }

            // Nothing can name a rule on an instance whose columns have not
            // landed, so there is nothing to release.
        }
    }

    /**
     * Whether this wave's two columns are genuinely absent.
     *
     * ⚠️ IT ANSWERS FALSE WHEN IT CANNOT TELL, which is what makes its two
     * callers RETHROW. "I could not ask the schema" is not evidence that a
     * write was harmless, and the honest report for that is the exception the
     * caller already has in its hand.
     *
     * @return bool
     */
    private function columnsAreMissing(): bool
    {
        try {
            return !Schema::hasColumn('time_blocks', 'recurrence_id')
                || !Schema::hasColumn('time_blocks', 'detached');
        } catch (Throwable $e) {
            return false;
        }
    }

    /**
     * Record how far ahead this rule is now filled.
     *
     * @param TimeBlockRecurrence $series
     * @param string $horizonYmd `Y-m-d`.
     * @return void
     */
    private function rememberWatermark(TimeBlockRecurrence $series, string $horizonYmd): void
    {
        try {
            $series->spawned_until = $horizonYmd;
            $series->save();
        } catch (Throwable $e) {
            // The blocks exist; the bookkeeping did not. Worth no more than the
            // next run correcting it — and the UNIQUE means that run cannot
            // double anything this one already wrote.
        }
    }

    /**
     * Whether this rule's template task is GONE — deleted outright, or in the
     * bin.
     *
     * ⚠️ "GONE", AND NO LONGER "INVISIBLE", AND THE DIFFERENCE IS A HARD DELETE
     * OF SOMEBODY'S DATA BY CRON. The first draft asked `Task::visibleTo()`, on
     * the argument that a series whose task its one reader can no longer open
     * would draw an unopenable chip every morning. That argument is about what
     * to DRAW; it was being used to decide what to DESTROY. Visibility is a
     * function of space membership, team grants and a cached permission set —
     * every one of which can be false for a minute during an administrative
     * change, and one of which is a cache. The 05:45 run would then delete the
     * rule and, since the fix to {@see forgetRule()}, a fortnight of blocks with
     * it; there is no bin for either table and no undo anywhere. Granting the
     * space back would not bring them back.
     *
     * ⚠️ SO THE QUESTION IS ASKED OF THE ROW, NOT OF THE READER, and the query
     * below has THREE clauses that between them say "there is a row with this
     * id and it is not in the bin". `withTrashed()` lifts the SoftDeletes global
     * scope and the explicit `whereNull('deleted_at')` puts the same condition
     * straight back, so the pair is deliberately redundant with
     * `Task::whereKey()` **today** — it is written out because what this answer
     * fires is a HARD DELETE of a rule and a fortnight of blocks from a cron
     * job, and a condition that important must be in the query rather than in a
     * global scope somebody could relax on another day for another caller. Both
     * halves of "gone" therefore land on the same `false`: no row at all, and a
     * row in the bin. A trashed task counts as gone because the trash screen's
     * "delete permanently" is a decision somebody made about that work, and
     * `TaskPurgeService` sweeps this table on it anyway.
     *
     * ⚠️ AND MERELY-INVISIBLE IS NOT ASKED HERE AT ALL. That task gets
     * {@see spawnDue()} skipping the fill and leaving the rule alone: no new
     * blocks while the reader cannot see the work, and the habit resumes the
     * moment they can.
     *
     * @param TimeBlockRecurrence $series
     * @return bool True for a bare series, which has no task to lose.
     */
    private function templateStillExists(TimeBlockRecurrence $series): bool
    {
        $taskId = $series->task_id;

        if ($taskId === null) {
            return true;
        }

        try {
            // ⚠️ `withTrashed()`, THEN AN EXPLICIT `whereNull('deleted_at')`,
            // AND THE PAIR IS REDUNDANT ON PURPOSE — see the docblock. Asked in
            // one query so that "no row at all" and "a row in the bin" can be
            // told apart from each other by nothing (both are gone), and spelled
            // out rather than left to the global scope because the answer
            // hard-deletes data.
            //
            // access-checked: DELIBERATELY UNSCOPED, and it is the whole finding
            // this method exists to answer. `visibleTo()` was what this asked
            // before, and the answer was being used to HARD-DELETE a rule and a
            // fortnight of blocks from a cron job — so a stale permission cache
            // or a minute of an administrative change destroyed data with no bin
            // and no undo. It returns a BOOLEAN about a row's existence and
            // nothing else: no title, no space, no id, nothing that could be
            // read back out of it, and the caller's only two acts on a `true`
            // are to keep the rule and to ask {@see templateStillVisible()} —
            // which IS scoped — whether to fill anything.
            return Task::withTrashed()
                ->whereKey((int) $taskId)
                ->whereNull('deleted_at')
                ->exists();
        } catch (Throwable $e) {
            // Cannot tell, so do not delete. A missing table is not evidence
            // that somebody's habit is over.
            return true;
        }
    }

    /**
     * Whether this rule's owner can currently see its template task.
     *
     * ⚠️ IT DECIDES WHETHER TO FILL, NEVER WHETHER TO DELETE — see
     * {@see templateStillExists()} for why those were once one question and must
     * not be again. A reader who has lost the space gets no new occurrences
     * drawn while they cannot see the work; nothing already on their calendar
     * moves, and nothing is destroyed.
     *
     * @param TimeBlockRecurrence $series
     * @return bool True for a bare series, which names no task to be shut out of.
     */
    private function templateStillVisible(TimeBlockRecurrence $series): bool
    {
        $taskId = $series->task_id;

        if ($taskId === null) {
            return true;
        }

        try {
            // Trashed falls out on its own: Task's SoftDeletes global scope
            // excludes deleted_at rows here exactly as it does everywhere else.
            return Task::visibleTo((int) $series->user_id)->whereKey((int) $taskId)->exists();
        } catch (Throwable $e) {
            // Cannot tell, so do not fill — the same posture the writer takes.
            return false;
        }
    }

    /**
     * Drop one rule the way {@see deleteSeries()} does — its future attached
     * occurrences first.
     *
     * ⚠️ IT USED TO DELETE THE RULE ROW AND NOTHING ELSE, and that left a
     * fortnight of blocks behind naming a task their owner can no longer open —
     * exactly the "a task you can no longer open" chip, every morning, with no
     * badge, no menu row and nothing anywhere able to sweep them: the rule that
     * would have been the handle is gone. A rule and its unspent future are one
     * thing, and the two callers of this must not disagree with the reader's own
     * "Stop repeating" about what stopping means.
     *
     * ⚠️ ATTACHED AND FUTURE ONLY, THEREFORE. The past is the record of time
     * that was set aside and a reshaped block is somebody's own — the same two
     * exceptions `deleteSeries()` makes, and they are made by calling the same
     * method rather than by remembering them twice.
     *
     * ⚠️ AND THE ROWS THAT STAY LET GO OF THE RULE ID, the same way and for the
     * same reason — {@see releaseRemainingOccurrences()}. This path is the one
     * where it matters most: it fires at 05:45 with nobody watching, so a
     * dangling id left here is one the reader meets weeks later as a "Repeat…"
     * that answers "this already repeats" about a series they never stopped.
     *
     * @param TimeBlockRecurrence $series
     * @return void
     */
    private function forgetRule(TimeBlockRecurrence $series): void
    {
        try {
            DB::transaction(function () use ($series): void {
                $this->deleteFutureOccurrences(
                    (int) $series->user_id,
                    (int) $series->id,
                    $this->today()
                );

                $this->releaseRemainingOccurrences((int) $series->user_id, (int) $series->id);

                TimeBlockRecurrence::query()->where('id', (int) $series->id)->delete();
            });
        } catch (Throwable $e) {
            // Same reasoning as everywhere else here: a rule nobody could drop
            // is not worth losing the run over, and the next one retries it.
        }
    }

    /**
     * Whether a rule id this admin's block is carrying still names a rule row.
     *
     * ⚠️ A READ, SO IT IS GUARDED, AND "CANNOT TELL" ANSWERS **NOT LIVE**. Its
     * one caller uses a `true` to REFUSE a save, and refusing on the strength of
     * a question that failed would turn a missing table into a reader who cannot
     * repeat a block at all. A young table holds no rules, so there is nothing
     * there to conflict with either way.
     *
     * @param int $adminId
     * @param int $ruleId
     * @return bool
     */
    private function ruleStillLive(int $adminId, int $ruleId): bool
    {
        try {
            // access-checked: `WHERE user_id = ?`, this table's one read shape.
            // A rule id belonging to somebody else is not this reader's conflict
            // to be told about — and cannot be, since every write here is
            // owner-scoped too.
            return TimeBlockRecurrence::query()
                ->where('user_id', $adminId)
                ->whereKey($ruleId)
                ->exists();
        } catch (Throwable $e) {
            return false;
        }
    }

    /**
     * One of this admin's own rules, by id.
     *
     * ⚠️ `WHERE id = ? AND user_id = ?` IN ONE QUERY, not a lookup followed by
     * an ownership check — {@see TaskTimeBlockService::ownBlockOrFail()}'s rule,
     * for its reason: a wrong owner and a missing row must be indistinguishable
     * to the caller.
     *
     * ⚠️ AND UNGUARDED, unlike {@see forAdmin()}. Every caller is a WRITE, and
     * a write on an instance with no table must fail rather than 404 — a 404
     * would tell the reader their rule does not exist, which is a different and
     * worse lie than "that did not save".
     *
     * @param int $adminId
     * @param int $ruleId
     * @return TimeBlockRecurrence
     * @throws ModelNotFoundException
     */
    private function ownRuleOrFail(int $adminId, int $ruleId): TimeBlockRecurrence
    {
        return TimeBlockRecurrence::where('user_id', $adminId)->findOrFail($ruleId);
    }

    /**
     * @return string `Y-m-d`.
     */
    private function today(): string
    {
        return Carbon::today()->format('Y-m-d');
    }

    // ----------------------------------------------------------- validation

    /**
     * The four columns a caller may state, checked.
     *
     * @param array<string, mixed> $rule
     * @return array{frequency: string, interval: int, weekdays: string|null, ends_on: string|null}
     * @throws InvalidArgumentException
     */
    private function assertRule(array $rule): array
    {
        $frequency = $this->assertFrequency($rule['frequency'] ?? null);
        $weekdays = $this->assertWeekdays($rule['weekdays'] ?? null, $frequency);

        return [
            'frequency' => $frequency,
            'interval' => $this->assertInterval($rule['interval'] ?? null),
            'weekdays' => $weekdays,
            'ends_on' => $this->assertEndsOn($rule['ends_on'] ?? null),
        ];
    }

    /**
     * @param mixed $value
     * @return string
     * @throws InvalidArgumentException
     */
    private function assertFrequency($value): string
    {
        if (!is_string($value) || !in_array($value, RecurrenceRule::FREQUENCIES, true)) {
            throw new InvalidArgumentException(__('app.time_block_recur_err_frequency', [
                'list' => implode(', ', RecurrenceRule::FREQUENCIES),
            ]));
        }

        return $value;
    }

    /**
     * @param mixed $value
     * @return int
     * @throws InvalidArgumentException
     */
    private function assertInterval($value): int
    {
        if ($value === null || $value === '') {
            return 1;
        }

        // ⚠️ THE SHAPE REFUSES, THE RANGE CLAMPS, and the split is deliberate.
        // This product's standing rule is that validation never rewrites — but
        // `RecurrenceRule::next()` itself clamps `interval` to 1..MAX_INTERVAL
        // before it does any arithmetic, and `TaskRecurrenceService::set()`
        // clamps identically, so refusing 400 here would refuse a number the
        // arithmetic already has an answer for and would be the only place in
        // the product that did. A value that is not a whole number at all is a
        // different mistake — nobody means anything by `interval=lots` — and is
        // still refused with a sentence.
        if (!is_int($value) && !(is_string($value) && preg_match('/^-?\d+$/', $value) === 1)) {
            throw new InvalidArgumentException(__('app.time_block_recur_err_interval'));
        }

        return max(1, min(RecurrenceRule::MAX_INTERVAL, (int) $value));
    }

    /**
     * @param mixed $value
     * @param string $frequency
     * @return string|null
     * @throws InvalidArgumentException
     */
    private function assertWeekdays($value, string $frequency): ?string
    {
        if ($value === null || $value === '') {
            return null;
        }

        // ⚠️ `RecurrenceRequest`'S OWN REGEX, character for character. That
        // request is the tasks-side spelling of this same field, and two
        // spellings of one format is how "1,4," comes to be legal on one
        // endpoint and not the other.
        if (!is_string($value) || preg_match('/^[1-7](,[1-7])*$/', $value) !== 1) {
            throw new InvalidArgumentException(__('app.time_block_recur_err_weekdays'));
        }

        // ⚠️ WEEKLY ONLY, REFUSED RATHER THAN DROPPED. `RecurrenceRule::next()`
        // ignores the list for every other frequency, so a monthly rule
        // carrying "1,4" would be stored looking like it meant something and
        // would then be drawn back into the picker as a contradiction nobody
        // typed.
        if ($frequency !== RecurrenceRule::WEEKLY) {
            throw new InvalidArgumentException(__('app.time_block_recur_err_weekdays_weekly'));
        }

        return $value;
    }

    /**
     * @param mixed $value
     * @return string|null
     * @throws InvalidArgumentException
     */
    private function assertEndsOn($value): ?string
    {
        if ($value === null || $value === '') {
            return null;
        }

        if (!is_string($value)) {
            throw new InvalidArgumentException(__('app.time_block_recur_err_ends_on'));
        }

        // ⚠️ ROUND-TRIP, THE CalendarWindow RULE that
        // `TaskTimeBlockService::assertBlockDate()` states: `2026-02-30` parses
        // in PHP and comes back as 2 March, and formatting the parsed value and
        // comparing it against the input is what catches that.
        $parsed = \DateTimeImmutable::createFromFormat('!Y-m-d', $value);

        if ($parsed === false || $parsed->format('Y-m-d') !== $value) {
            throw new InvalidArgumentException(__('app.time_block_recur_err_ends_on'));
        }

        // ⚠️ STRICTLY AFTER TODAY. A series that ends today or earlier has no
        // occurrence left to make, so it is not a rule — it is a rule and its
        // deletion in one request, and answering "saved" to that would leave the
        // reader with a badge on a series that will never draw another morning.
        if ($value <= $this->today()) {
            throw new InvalidArgumentException(__('app.time_block_recur_err_ends_past'));
        }

        return $value;
    }
}
