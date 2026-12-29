<?php

namespace App\Services;

use App\Models\Task;
use App\Models\TimeBlock;
use App\Models\TimeEntry;
use DateTimeImmutable;
use Illuminate\Database\Eloquent\Collection as EloquentCollection;
use Illuminate\Database\Eloquent\ModelNotFoundException;
use Illuminate\Database\QueryException;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;
use InvalidArgumentException;

/**
 * Plan (block) — the middle of the product's trio, sitting between the
 * estimate on the task ({@see Task::$duration_minutes}) and the record a
 * time entry leaves ({@see TaskTimeService}). See
 * dev-docs/proposals/2026-08-27-tasks-time-blocks-design.md.
 *
 * ⚠️ NEVER WRITES THE TASK. Due date, due time and estimate stay untouched —
 * the deadline chip and the plan block are two different sentences about the
 * same work, drawn side by side. Planning past the due date is legal on
 * purpose; the screen showing the tension is the point.
 *
 * ⚠️ PERSONAL, ALWAYS, AND THAT IS THE WHOLE ACCESS MODEL. A block has one
 * owner and nothing here is ever read across admins — every method below is
 * `WHERE user_id = ?`, so there is no leak surface to add to the
 * `TaskQueryScopeTest` matrix the way a shared table would need. The one
 * place this class reaches into another admin's territory at all is reading
 * whether a *task* is visible, which is `Task::visibleTo()`'s question, not
 * this class's.
 *
 * ⚠️ 404, NEVER 403 — the product rule stated once and followed twice here.
 * A block by an id that does not exist and a block that exists but belongs
 * to somebody else are answered identically, by
 * {@see \Illuminate\Database\Eloquent\ModelNotFoundException}: telling the
 * two apart would confirm another admin's block exists. The same rule
 * decides {@see create()}'s refusal when `task_id` names a task the actor
 * cannot see: it fails exactly like a task that was never there.
 *
 * ⚠️ VALIDATION REFUSES, IT NEVER REWRITES. An out-of-range duration or an
 * off-step start time is refused with a clear message rather than clamped or
 * rounded — the same posture {@see TaskTimeService} takes with minutes, for
 * the same reason: a value quietly corrected is a mistake nobody notices.
 *
 * ⚠️ AND EVERY REFUSAL IS A `__()` KEY, because the reader sees the sentence.
 * {@see \App\Http\Controllers\TimeBlockController} puts `getMessage()`
 * straight into the 422's `error` field and `agenda.js` draws it in a toast —
 * so these are UI strings, not log lines. They were plain English through
 * phases 1–3, when nothing drew them; the module runs in Italian on two of
 * the three instances. The `time_block_err_*` keys are in all three locales.
 * The FIELD NAMES inside them stay English: `"block_date"` is the key a
 * caller sent, not a word this product chose.
 *
 * ⚠️ NO `whereDate()` / `DATE()`. `block_date` is a plain `Y-m-d` string in
 * the database (see {@see TimeBlock}'s cast), so every read here compares
 * it as one. A cast function over the column diverges between MySQL and
 * SQLite, and the test suite runs SQLite.
 *
 * @package App\Services
 */
class TaskTimeBlockService
{
    /**
     * The shortest a block may be, and the step every start time and length
     * snaps to.
     *
     * ⚠️ FIVE, matching {@see DayAgenda::MIN_MINUTES} — the same clamp the
     * drawer's own Duration tab already enforces, so a block is never a
     * length the rest of the calendar could not also draw.
     */
    public const STEP_MINUTES = 5;

    /**
     * Minutes in a day. A block may run right up to midnight and no further —
     * one date, one start, one length, never spanning two days.
     */
    public const DAY_MINUTES = 1440;

    // ------------------------------------------------------------- writes

    /**
     * Plan a new block on the caller's own day.
     *
     * ⚠️ A RETRY IS NOT A SECOND BLOCK — see `client_token` below and the
     * migration that added the column. Two identical blocks are drawn one
     * behind the other at the same minute and the same height, so the
     * duplicate is invisible until the day is over.
     *
     * @param int $adminId The owner — always the actor; there is no way to
     *        plan on somebody else's behalf.
     * @param array<string, mixed> $data Keys: `task_id` (int, optional),
     *        `title` (string, optional — exactly one of these two),
     *        `block_date` (`Y-m-d`), `start_time` (`H:i`),
     *        `duration_minutes` (int), `client_token` (string, optional).
     * @return TimeBlock
     * @throws InvalidArgumentException When a field fails validation, or both
     *         or neither of `task_id`/`title` were given.
     * @throws ModelNotFoundException When `task_id` names a task the actor
     *         cannot see, that does not exist, or that is in the bin.
     */
    public function create(int $adminId, array $data): TimeBlock
    {
        $token = $this->clientToken($data);

        // ⚠️ BEFORE VALIDATION, NOT AFTER IT. A retry is the SAME attempt, and
        // the attempt already succeeded — so the answer is the row it made,
        // whatever a re-validation of the payload would now say about a day
        // that has since gone past or a task the reader has since lost. The
        // alternative refuses the second half of a create that worked.
        if ($token !== null) {
            $existing = $this->blockForToken($adminId, $token);

            if ($existing !== null) {
                return $existing;
            }
        }

        [$taskId, $title] = $this->assertExactlyOneOfTaskOrTitle($data);

        $blockDate = $this->assertBlockDate($this->requireString($data, 'block_date'));
        $startTime = $this->assertStartTime($this->requireString($data, 'start_time'));
        $duration = $this->assertDuration($this->requireInt($data, 'duration_minutes'));

        $this->assertFitsInDay($startTime, $duration);

        if ($taskId !== null) {
            $this->assertTaskReachable($adminId, $taskId);
        }

        $block = new TimeBlock([
            'user_id' => $adminId,
            'task_id' => $taskId,
            // ⚠️ NO TITLE STORED ON A TASK BLOCK. The words are read live
            // through the task — see the class docblock on TimeBlock.
            'title' => $taskId === null ? $title : null,
            'block_date' => $blockDate,
            'start_time' => $startTime,
            'duration_minutes' => $duration,
        ]);

        // ⚠️ ASSIGNED ONLY WHEN THERE IS ONE, the shape TaskService::insert()
        // uses: a create with no token says nothing about the column, which is
        // what lets any number of tokenless rows coexist under a UNIQUE index.
        if ($token !== null) {
            $block->client_token = $token;
        }

        try {
            $block->save();
        } catch (QueryException $e) {
            // ⚠️ THE INDEX IS THE GUARD, the lookup above is only the polite
            // path. Two retries arriving at the SAME MOMENT both find nothing
            // there and both come here; `uniq_task_time_blocks_admin_token`
            // breaks the tie, and the loser reads the winner back rather than
            // failing a create that, as far as anybody outside can tell,
            // worked. Exactly TaskService::insert()'s arrangement — with the
            // index keyed on `(user_id, client_token)` so it matches the
            // lookup below exactly and no cross-admin collision is reachable.
            $duplicate = $token === null ? null : $this->blockForToken($adminId, $token);

            if ($duplicate === null) {
                throw $e;
            }

            return $duplicate;
        }

        return $block;
    }

    /**
     * Plan one occurrence of a series, from its rule's template.
     *
     * ⚠️ IT LIVES HERE BECAUSE THIS CLASS IS THE TABLE'S ONE WRITER, and every
     * invariant a block obeys is asserted below rather than in a second place:
     * {@see TaskTimeBlockRecurrenceService} projects DATES and knows nothing
     * about five-minute steps or midnight. A `DB::table('time_blocks')`
     * over there would be a second place the `WHERE user_id = ?` rule, the
     * XOR, the step and the clamp all have to be remembered.
     *
     * ⚠️ NOT A BRANCH INSIDE {@see create()}, and that is the whole reason it is
     * its own method. `create()` is the endpoint's door and carries two things
     * the spawner must not have: the `client_token` idempotency path, which
     * answers a RETRY with an existing block (the spawner's idempotency is the
     * `(recurrence_id, block_date)` UNIQUE, a different mechanism with different
     * semantics), and a payload it must treat as untrusted. Here the values come
     * off a rule this same service already validated when the series was cut.
     *
     * ⚠️ THE TASK IS STILL RE-CHECKED. A template is not a licence: the owner
     * may have lost the space since the rule was written, and a block naming a
     * task they can no longer see is the "a task you can no longer open" chip
     * with nothing behind it. {@see TaskTimeBlockRecurrenceService::spawnDue()}
     * asks the same question first and DELETES the rule; this is the backstop
     * for the window between the two, and for every other caller.
     *
     * ⚠️ NO `client_token`. There is no client and no retry to recognise — the
     * UNIQUE on `(recurrence_id, block_date)` is what makes a second run of the
     * same date a no-op, and the caller catches the violation.
     *
     * ⚠️ AND IT IS DELIBERATELY UNGUARDED AGAINST THE MISSING COLUMNS, unlike
     * {@see detachFromSeries()} directly below. That one is reached by `move()`
     * and `resize()`, which have nothing to do with this feature and must not
     * start failing because of it; this method exists ONLY to write an
     * occurrence, and without `recurrence_id`/`detached` there is no such thing
     * to write — a row saved without them would be an ordinary block nothing
     * could ever tell apart from a hand-made one, which is the "pretends to have
     * saved" failure the product's write posture refuses. The throw is bounded
     * and it is LOUD: {@see TaskTimeBlockRecurrenceService::placeOccurrence()}
     * re-reads before it decides a QueryException was the UNIQUE, so a missing
     * column rethrows into `spawnDue()`'s per-rule catch and is named in the
     * run's log rather than counted as a date that was already filled.
     *
     * @param int $adminId The series' owner.
     * @param int $recurrenceId The rule this occurrence belongs to.
     * @param array<string, mixed> $data Keys: `task_id` XOR `title`,
     *        `block_date` (`Y-m-d`), `start_time` (`H:i` or `H:i:s`),
     *        `duration_minutes` (int).
     * @return TimeBlock
     * @throws InvalidArgumentException When a template value fails validation.
     * @throws ModelNotFoundException When the template names a task the owner
     *         cannot currently see.
     * @throws \Illuminate\Database\QueryException When this series already has
     *         an occurrence on this date — the UNIQUE, which the caller reads
     *         as "skip this date".
     */
    public function createForRecurrence(int $adminId, int $recurrenceId, array $data): TimeBlock
    {
        [$taskId, $title] = $this->assertExactlyOneOfTaskOrTitle($data);

        $blockDate = $this->assertBlockDate($this->requireString($data, 'block_date'));
        // ⚠️ TRIMMED TO `H:i` BEFORE THE ASSERT. A rule stores `H:i:s` (it was
        // copied off a block this service had already normalised), and
        // assertStartTime() round-trips against `!H:i` and would refuse the
        // seconds it wrote itself.
        $startTime = $this->assertStartTime(substr($this->requireString($data, 'start_time'), 0, 5));
        $duration = $this->assertDuration($this->requireInt($data, 'duration_minutes'));

        $this->assertFitsInDay($startTime, $duration);

        if ($taskId !== null) {
            $this->assertTaskReachable($adminId, $taskId);
        }

        $block = new TimeBlock([
            'user_id' => $adminId,
            'task_id' => $taskId,
            'title' => $taskId === null ? $title : null,
            'block_date' => $blockDate,
            'start_time' => $startTime,
            'duration_minutes' => $duration,
        ]);

        $block->setAttribute('recurrence_id', $recurrenceId);
        // ⚠️ WRITTEN OUT, NOT LEFT TO THE COLUMN DEFAULT. A fresh occurrence is
        // attached by definition, and saying so here is what makes the row's two
        // recurrence facts a pair that is always written together — the failure
        // a default would allow is an INSERT that names one and not the other,
        // on the day somebody adds a second writer.
        $block->setAttribute('detached', false);
        $block->save();

        return $block;
    }

    /**
     * Move a block to a different day and time, its length unchanged.
     *
     * ⚠️ A MOVE DETACHES IT FROM ITS SERIES — see {@see detachFromSeries()}.
     *
     * @param int $adminId
     * @param int $blockId
     * @param string $blockDate `Y-m-d`.
     * @param string $startTime `H:i`.
     * @return TimeBlock
     * @throws ModelNotFoundException When the id is not one of this admin's
     *         own blocks.
     * @throws InvalidArgumentException When the new placement fails
     *         validation, or would run the block past midnight.
     */
    public function move(int $adminId, int $blockId, string $blockDate, string $startTime): TimeBlock
    {
        $block = $this->ownBlockOrFail($adminId, $blockId);

        $blockDate = $this->assertBlockDate($blockDate);
        $startTime = $this->assertStartTime($startTime);
        $this->assertFitsInDay($startTime, (int) $block->duration_minutes);

        // ⚠️ READ BEFORE THE ASSIGNMENT, because detachFromSeries() has to know
        // whether the DAY changed and `block_date` is about to say the new one.
        $movedDay = $blockDate !== $block->block_date->format('Y-m-d');

        $block->block_date = $blockDate;
        $block->start_time = $startTime;
        $this->detachFromSeries($block, $movedDay);
        $block->save();

        return $block;
    }

    /**
     * Change a block's length, its day unchanged.
     *
     * ⚠️ A RESIZE DETACHES IT FROM ITS SERIES — see {@see detachFromSeries()}.
     *
     * ⚠️ AND THE START TIME MOVES WITH THE LENGTH, OR NOT AT ALL. A block has
     * two edges on the clock and they ask different questions: pulling the FOOT
     * keeps the start and says how long, which is what every caller before this
     * argument existed meant and what an absent `$startTime` still means;
     * pulling the HEAD keeps the far END and says where the block begins, which
     * moves both numbers at once.
     *
     * That second gesture is one write and not two on purpose. Spelling it as
     * {@see move()} followed by this method would be two saves that can
     * half-succeed, and the half that lands first is the wrong one to be left
     * with: the block sits an hour earlier at its old length, an hour of
     * somebody's morning booked by a failure. It is also two detaches and two
     * refusal messages for one drag.
     *
     * ⚠️ IT DOES NOT CHANGE THE DAY, so the series namespace is left alone in
     * the way {@see detachFromSeries()} describes — the row goes on holding its
     * own date's slot, exactly as a foot resize leaves it.
     *
     * @param int $adminId
     * @param int $blockId
     * @param int $durationMinutes
     * @param string|null $startTime `H:i`, when the head was the edge dragged.
     *        Null — the default — leaves the start exactly where it was.
     * @return TimeBlock
     * @throws ModelNotFoundException When the id is not one of this admin's
     *         own blocks.
     * @throws InvalidArgumentException When the length or the start fails
     *         validation, or the pair would run the block past midnight.
     */
    public function resize(
        int $adminId,
        int $blockId,
        int $durationMinutes,
        ?string $startTime = null
    ): TimeBlock {
        $block = $this->ownBlockOrFail($adminId, $blockId);

        $duration = $this->assertDuration($durationMinutes);
        // ⚠️ THE NEW START IS WHAT THE FIT IS MEASURED FROM. Asking the model
        // would ask where the block WAS, so a head dragged later — the one
        // direction that shortens from the top — could be checked against a
        // start earlier than the one about to be written, and a pair that runs
        // past midnight would be saved rather than refused.
        $start = $startTime === null
            ? (string) $block->start_time
            : $this->assertStartTime($startTime);

        $this->assertFitsInDay($start, $duration);

        // ⚠️ ASSIGNED UNCONDITIONALLY, because on the foot's path this IS the
        // value the model already holds — `$start` was read straight off it a
        // few lines up. There was an `if ($startTime !== null)` here guarding
        // against a write that could only ever have been the identity, which
        // made a reader trace two provenances to find a dead branch.
        $block->start_time = $start;
        $block->duration_minutes = $duration;
        $this->detachFromSeries($block);
        $block->save();

        return $block;
    }

    /**
     * A block somebody re-placed by hand stops belonging to its series.
     *
     * ⚠️ MOVE AND RESIZE, NEVER {@see complete()}. Dragging a block to another
     * hour or pulling its foot changes WHEN the plan is; ticking it changes
     * whether it happened, and done is done *within* a series. If completing
     * detached, a reader who ticked every morning would end the week with a
     * series that claimed none of them.
     *
     * ⚠️ AND THIS IS WHAT MAKES "MODIFIED OCCURRENCES ARE KEPT" IMPLEMENTABLE
     * AT ALL. With no detach, "the future takes the new rule" would have to
     * compare every stored row against a fresh projection to find the ones
     * somebody had touched — a diff over dates and clock faces, with a
     * best-guess answer. Instead the row says so itself.
     *
     * ⚠️ IT SETS `detached`, AND KEEPS `recurrence_id`. Nulling the id was the
     * first draft and it was wrong in a way nothing on screen would have
     * explained: the id is half of `uniq_task_time_blocks_recurrence_date`, so
     * clearing it FREED the row's slot on its own date — and the very next rule
     * edit re-materialised that date, leaving the reader with their own reshaped
     * block and a fresh one on top of it. Keeping the id means the row goes on
     * holding the slot and the re-materialise is refused; the boolean is what
     * says the series may no longer redraw or delete it, and what drops the ↻.
     *
     * ⚠️ EXCEPT WHEN THE MOVE CHANGED THE DAY, WHERE THE ID IS STILL NULLED, and
     * that exception is not a hedge. A row that has left its date is not holding
     * that date's slot for anybody — there is nothing there to hold — while the
     * date it has ARRIVED at may already carry this same rule's own occurrence,
     * whose `(recurrence_id, block_date)` it would then collide with. That
     * collision is an ordinary gesture (drag Tuesday's block onto Wednesday on a
     * weekday rule) and it would surface as a 500 on a drag. So a cross-day move
     * leaves the series' namespace outright, which costs exactly one thing,
     * stated in the design doc: a later rule edit redraws the date it vacated.
     * That is the correct reading of "the future takes the new rule" — the
     * reader moved their morning away, and the rule still says mornings.
     *
     * ⚠️ AND ONLY FOR A ROW THAT IS ACTUALLY IN A SERIES. `detached` was being
     * set on EVERY move and resize, so an ordinary hand-made block — one that
     * has never been an occurrence of anything — came back from a drag carrying
     * `detached = 1`. Nothing reads it there (every query that names the column
     * leads with `recurrence_id`), which is exactly what made it worth fixing:
     * it is a column whose value is wrong on most of the table and whose being
     * wrong is invisible, so the first query that ever asks it on its own would
     * answer that half the reader's calendar had been pulled out of a series
     * nobody made. The migration's own comment claims every row starts at `0`
     * because "a block nobody has ever attached to a series has not been
     * detached from one either"; this is the line that keeps that true.
     *
     * ⚠️ THE ONE ROW THAT ENDS UP WITH `detached = 1` AND NO `recurrence_id` is
     * the cross-day move below, and it is dead-but-truthful rather than a state
     * anything acts on: the flag only ever qualifies an id, every query that
     * names it leads with `recurrence_id`, and the row it describes really was
     * pulled out of a series. Read the two together, always — `detached` alone
     * is not a question with an answer.
     *
     * ⚠️ ONLY WHERE THE COLUMNS ARE LOADED. On an instance whose migration has
     * not landed, the attributes are absent from the row and setting either
     * would put a column that does not exist into the UPDATE — turning a move,
     * which has nothing to do with this feature, into a 500 for the whole deploy
     * window. Nothing can be attached to a series there anyway. Asked per
     * column, because the two landed in one migration but a database can be
     * half-way through it — and, since phase A3, in two migrations, one of which
     * lands only `detached`.
     *
     * ⚠️ IT DOES NOT SAVE. The caller is mid-write and saves once; a save here
     * would be a second UPDATE for one act, and would move `updated_at` twice —
     * which the ICS feed's ETag reads.
     *
     * @param TimeBlock $block
     * @param bool $movedDay Whether this write changes `block_date`. False for
     *        a resize and for a move inside one day, which are the two cases
     *        that must go on holding their slot.
     * @return void
     */
    private function detachFromSeries(TimeBlock $block, bool $movedDay = false): void
    {
        $attributes = $block->getAttributes();

        // ⚠️ READ BEFORE ANYTHING IS WRITTEN, because the cross-day branch below
        // is about to null the very value this asks about. "In a series" is the
        // row as it ARRIVED, not as it leaves.
        $inSeries = array_key_exists('recurrence_id', $attributes)
            && $attributes['recurrence_id'] !== null
            && $attributes['recurrence_id'] !== '';

        if (!$inSeries) {
            return;
        }

        if (array_key_exists('detached', $attributes)) {
            $block->setAttribute('detached', true);
        }

        if ($movedDay) {
            $block->setAttribute('recurrence_id', null);
        }
    }

    /**
     * Mark a block done, or undo that.
     *
     * ⚠️ PER BLOCK, NOT PER TASK. Ticking a morning's block does not complete
     * the task it plans time against, and completing the task does not tick
     * tomorrow's block — the two stay independent facts, deliberately, per
     * the design doc's decision 4.
     *
     * ⚠️ TICKING AN ALREADY-TICKED BLOCK KEEPS THE FIRST TIMESTAMP. When it
     * was finished is a fact about the work, not about how many times the row
     * has been written — and `now()` unconditionally would move it every time
     * a client re-sent the same act (a retry, a double press, two tabs).
     *
     * ⚠️ AND THAT IS WHAT MAKES `wasChanged('completed_at')` MEAN THE
     * TRANSITION, which is the fact {@see \App\Http\Controllers\TimeBlockController::complete()}
     * reports as `changed` and the block menu's log offer hangs off. With a
     * fresh `now()` on every call the attribute would be dirty on every tick,
     * so an untick-and-retick would read as a newly finished hour and offer to
     * file the same planned minutes a second time. Deliberate coupling: if
     * this line ever goes back to a bare `now()`, that offer silently
     * double-counts.
     *
     * @param int $adminId
     * @param int $blockId
     * @param bool $done
     * @return TimeBlock
     * @throws ModelNotFoundException When the id is not one of this admin's
     *         own blocks.
     */
    public function complete(int $adminId, int $blockId, bool $done): TimeBlock
    {
        $block = $this->ownBlockOrFail($adminId, $blockId);

        $block->completed_at = $done ? ($block->completed_at ?? now()) : null;
        $block->save();

        return $block;
    }

    /**
     * Whether any minutes have already been filed against this block.
     *
     * ⚠️ THE FACT THE UNTICK–RETICK RESIDUAL WAS WAITING FOR, and the column
     * that answers it (`task_time_entries.block_id`) landed a wave before the
     * question was asked. Ticking a block offers to log its planned minutes;
     * unticking and re-ticking is a fresh `null → set` transition, so it used
     * to offer again and the same planned hour could be filed twice by
     * somebody who changed their mind twice.
     *
     * ⚠️ IT ANSWERS "IS THERE AN ENTRY", NOT "WAS THE OFFER MADE". Nothing
     * records a DECLINED offer, deliberately: a reader who said no and later
     * changes their mind must still be able to file the hour, which is the
     * two-decisions case the product defends. So a block whose offer was
     * refused has no entry and is offered again, and a block that was filed is
     * not.
     *
     * ⚠️ AND A DELETED ENTRY IS NO ENTRY. `TimeEntry` soft-deletes, and the
     * model's global scope is what makes this read the reader's answer rather
     * than the table's history: minutes the reader has since removed are not
     * minutes on the books, and the offer is right to come back.
     *
     * ⚠️ SCOPED BY THE OWNER AS WELL AS THE BLOCK, though every caller has
     * already proved the block is theirs. `block_id` carries no foreign key —
     * this product's standing rule — so it is an id the endpoint stores without
     * being able to vouch for, and a read that leant on it alone would be one
     * stale number away from telling one admin something about another's day.
     *
     * @param int $adminId
     * @param int $blockId
     * @return bool
     */
    public function hasLoggedTime(int $adminId, int $blockId): bool
    {
        return TimeEntry::query()
            ->where('block_id', $blockId)
            ->where('user_id', $adminId)
            ->exists();
    }

    /**
     * Remove a block.
     *
     * ⚠️ HARD, NOT SOFT — see {@see TimeBlock}'s class docblock. A plan
     * has no undo the way a task or a time entry does; there is no bin for
     * this table and {@see TaskPurgeService} never has to reclaim it.
     *
     * @param int $adminId
     * @param int $blockId
     * @return void
     * @throws ModelNotFoundException When the id is not one of this admin's
     *         own blocks.
     */
    public function delete(int $adminId, int $blockId): void
    {
        $this->ownBlockOrFail($adminId, $blockId)->delete();
    }

    // -------------------------------------------------------------- reads

    /**
     * One admin's blocks on one day, earliest first.
     *
     * @param int $adminId
     * @param string $ymd `Y-m-d`. Not itself validated — a malformed value
     *        simply matches no row, the same posture {@see CalendarWindow}
     *        takes with a bad query string.
     * @return EloquentCollection<int, TimeBlock>
     */
    public function forDay(int $adminId, string $ymd): EloquentCollection
    {
        $blocks = TimeBlock::query()
            ->where('user_id', $adminId)
            ->where('block_date', $ymd)
            ->orderBy('start_time')
            ->get();

        return $this->excludingTrashedTasks($blocks);
    }

    /**
     * One admin's blocks across a stretch of days, grouped for a calendar
     * grid to key straight off the date it is drawing.
     *
     * @param int $adminId
     * @param string $fromYmd `Y-m-d`, inclusive.
     * @param string $toYmd `Y-m-d`, inclusive.
     * @return Collection<string, EloquentCollection<int, TimeBlock>>
     *         Keyed by `block_date` (`Y-m-d`); each bucket ordered by
     *         `start_time`.
     */
    public function forRange(int $adminId, string $fromYmd, string $toYmd): Collection
    {
        // ⚠️ `whereBetween`, NOT `whereDate()`. Still a plain comparison
        // against the raw column rather than a cast function wrapped around
        // it — the two boundaries are `Y-m-d` strings, matching exactly what
        // the column stores, so MySQL and SQLite agree on the answer.
        $blocks = TimeBlock::query()
            ->where('user_id', $adminId)
            ->whereBetween('block_date', [$fromYmd, $toYmd])
            ->orderBy('block_date')
            ->orderBy('start_time')
            ->get();

        return $this->excludingTrashedTasks($blocks)
            ->groupBy(fn (TimeBlock $block): string => $block->block_date->format('Y-m-d'));
    }

    /**
     * One admin's blocks from a day onward, for the calendar feed to publish.
     *
     * ⚠️ IT LIVES HERE FOR THE REASON {@see plannedMinutesFor()} STATES: this
     * class is the table's one reader, and a `DB::table('time_blocks')`
     * in {@see TaskCalendarFeedService} would be a second place the
     * `WHERE user_id = ?` rule has to be remembered — on the one path in this
     * application that runs with no session at all.
     *
     * ⚠️ ONE HORIZON, BACKWARD ONLY, AND IT IS THE FEED'S OWN. A calendar
     * draws the past as well as the future, so a block that has already
     * happened belongs in it — but not for ever, and the feed already owns a
     * number for how far back it looks at things that are over
     * (`tasks.feeds.completed_days`). The caller passes that day; forward is
     * unbounded, exactly as a task's due date is.
     *
     * ⚠️ DONE BLOCKS RIDE ALONG UNCONDITIONALLY, and they are NOT gated by the
     * feed's `include_completed`. That switch is about TASKS — "show me what I
     * finished" — and a block's done-ness is per block, not per task; a
     * fortnight of mornings with three of them ticked is one plan, and hiding
     * the ticked three would draw a week with holes in it that the reader
     * actually worked.
     *
     * ⚠️ TRASHED TASKS FALL OUT **IN SQL**, not afterwards, and that is the
     * difference between a ceiling and a lie. Filtering in PHP after the LIMIT
     * meant the query spent budget on rows it then threw away: the published set
     * came back SHORT of the ceiling, and the `+1` the caller adds to detect
     * truncation could be eaten by a binned task — so a feed that really was cut
     * reported that it was not. {@see excludingTrashedTasks()} is still the
     * right shape for {@see forDay()}, which reads one day and has no budget to
     * protect; this path has both.
     *
     * ⚠️ UPCOMING FIRST, THEN THE PAST NEWEST-FIRST, and the order is the whole
     * point of the two reads. Earliest-first over a sixty-day backward window
     * spends a tight `max_events` budget on mornings that are over before it
     * reaches tomorrow — a calendar drawn from the wrong end. So: everything
     * from today onward, ascending; then, with whatever budget is left, the past
     * walking backwards from yesterday. The returned collection is in that
     * order, so a caller that has to cut takes the cut off the far past.
     *
     * @param int $adminId The owner — the only reader this table ever has.
     * @param string $fromYmd `Y-m-d`, inclusive — the backward horizon. Not
     *        itself validated: a malformed value simply matches no row,
     *        {@see forDay()}'s posture.
     * @param string $todayYmd `Y-m-d`, the boundary between "upcoming" and
     *        "the past". Passed in rather than read here, because this class
     *        keeps no clock — the rule {@see PlannerWeek} states for the same
     *        reason.
     * @param int $limit The most rows to read ACROSS BOTH HALVES. The caller
     *        asks for one more than its ceiling when it wants to detect
     *        truncation, the way {@see TaskCalendarFeedService::tasks()} does.
     * @return EloquentCollection<int, TimeBlock> Upcoming ascending, then
     *         the past descending.
     */
    public function fromDay(int $adminId, string $fromYmd, string $todayYmd, int $limit): EloquentCollection
    {
        if ($limit < 1) {
            return new EloquentCollection();
        }

        // ⚠️ PLAIN COMPARISONS AGAINST THE RAW COLUMN, never `whereDate()` —
        // the class docblock's rule. `block_date` is a `Y-m-d` string and so is
        // every boundary here, so MySQL and SQLite agree on the answer.
        $upcoming = $this->publishable($adminId)
            ->where('block_date', '>=', $todayYmd)
            ->orderBy('block_date')
            ->orderBy('start_time')
            ->orderBy('id')
            ->limit($limit)
            ->get();

        $left = $limit - $upcoming->count();

        if ($left < 1) {
            return $upcoming;
        }

        $past = $this->publishable($adminId)
            ->where('block_date', '>=', $fromYmd)
            ->where('block_date', '<', $todayYmd)
            // Newest first, so a budget that runs out drops the oldest morning
            // rather than yesterday's.
            ->orderByDesc('block_date')
            ->orderByDesc('start_time')
            ->orderByDesc('id')
            ->limit($left)
            ->get();

        /** @var EloquentCollection<int, TimeBlock> $all */
        $all = $upcoming->concat($past);

        return $all;
    }

    /**
     * A cheap fingerprint of what {@see fromDay()} would answer with.
     *
     * ⚠️ SO A CONDITIONAL FETCH NEED NOT READ THE BLOCKS AT ALL. The feed's
     * ETag is one aggregate per source rather than a hash of the document —
     * see {@see TaskCalendarFeedService::version()} — and a validator that did
     * not move when a block was added, moved, resized or ticked would answer
     * 304 while the calendar had changed, stranding the subscriber on last
     * week with no error anywhere.
     *
     * The tally catches a block created, removed or falling out of the window;
     * `MAX(updated_at)` catches one moved, resized or ticked; `MAX(id)` catches
     * the pathological pair (one added and one removed between two polls, in
     * the same second).
     *
     * ⚠️ IT IS BUILT FROM {@see publishable()}, THE SAME BUILDER
     * {@see fromDay()} READS — the "document and validator must be built from
     * the same set" rule said about this half. It used to count blocks on binned
     * tasks, which the document has never carried; the tally then held still
     * while a block silently left the calendar.
     *
     * ⚠️ WHAT IT CANNOT SEE IS THE TASK ITSELF — a rename, or the owner losing
     * access to it. That is {@see TaskCalendarFeedService::blockSignature()}'s
     * other half, because it is a question about `tasks` scoped to a reader and
     * this class does not answer those.
     *
     * @param int $adminId
     * @param string $fromYmd `Y-m-d`, inclusive — the same boundary
     *        {@see fromDay()} is given, or the two describe different sets.
     * @return array{tally: int, latest: string, top: int}
     */
    public function signatureFrom(int $adminId, string $fromYmd): array
    {
        // access-checked: `WHERE user_id = ?` like every other read of this
        // table — see the class docblock. Nothing but three numbers comes back.
        $row = $this->publishable($adminId)
            ->where('block_date', '>=', $fromYmd)
            ->reorder()
            ->selectRaw(
                'COUNT(*) AS tally,'
                . ' MAX(time_blocks.updated_at) AS latest,'
                . ' MAX(time_blocks.id) AS top'
            )
            ->first();

        return [
            'tally' => (int) ($row->tally ?? 0),
            'latest' => (string) ($row->latest ?? ''),
            'top' => (int) ($row->top ?? 0),
        ];
    }

    /**
     * Every task a publishable block in this window names.
     *
     * ⚠️ IT EXISTS SO THE ETAG CAN ASK ABOUT THOSE TASKS. A block's SUMMARY is
     * its task's live title, resolved through the owner's `visibleTo()` at
     * render — so a rename, or the owner being taken off that task's board,
     * changes the document while nothing in this table moves at all. The feed's
     * own task aggregate cannot cover it either: a block may plan a task that is
     * OUTSIDE the feed's scope entirely (a `space` feed, a block on another
     * board), and that task is in no aggregate the feed already computes.
     * Without this the subscriber keeps a stale name — or, worse, never receives
     * the redaction — on 304s for ever.
     *
     * ⚠️ IDS ONLY. Deciding what may be SEEN is `Task::visibleTo()`'s question
     * and the caller's to ask; this class hands over the ids its own rows name
     * and nothing else.
     *
     * @param int $adminId
     * @param string $fromYmd `Y-m-d`, inclusive — the same boundary
     *        {@see fromDay()} and {@see signatureFrom()} are given.
     * @return array<int, int> Distinct task ids, ascending. Bare blocks name
     *         none and are simply absent.
     */
    public function taskIdsFrom(int $adminId, string $fromYmd): array
    {
        // access-checked: `WHERE user_id = ?` like every other read of this
        // table — see the class docblock. Only this admin's own rows can put an
        // id in this list.
        return $this->publishable($adminId)
            ->where('block_date', '>=', $fromYmd)
            ->whereNotNull('task_id')
            ->reorder()
            ->orderBy('task_id')
            ->distinct()
            ->pluck('task_id')
            ->map(static fn ($id): int => (int) $id)
            ->all();
    }

    /**
     * The blocks a feed may publish: this admin's own, on live work.
     *
     * ⚠️ THE TRASHED FILTER IS AN `EXISTS`, NOT A SECOND PASS. A block planning
     * work somebody has since binned is not work — {@see forDay()}'s rule — but
     * on the feed path it has to be refused by the DATABASE, or the LIMIT above
     * it counts rows that will never be published. `Task`'s own SoftDeletes
     * scope cannot be leaned on here: this is a sub-query on the raw table, so
     * `deleted_at` is spelled out.
     *
     * ⚠️ A MISSING TASK FAILS THE SAME TEST AS A BINNED ONE, which is what
     * {@see excludingTrashedTasks()} already did by intersecting with the ids it
     * found: a `task_id` pointing at nothing (there is no foreign key here, by
     * product rule) is a block with no work behind it.
     *
     * ⚠️ IT DISCLOSES NOTHING. The sub-query asks "is this row still there",
     * never "may this reader see it" — the ids it tests come only from blocks
     * already scoped to this one admin, and visibility is asked separately,
     * through `Task::visibleTo()`, where the words are resolved.
     *
     * @param int $adminId
     * @return \Illuminate\Database\Eloquent\Builder
     */
    private function publishable(int $adminId)
    {
        // access-checked: `WHERE user_id = ?` is the whole access model for
        // this table — see the class docblock.
        return TimeBlock::query()
            ->where('time_blocks.user_id', $adminId)
            ->where(function ($live): void {
                $live->whereNull('time_blocks.task_id')
                    ->orWhereExists(function ($task): void {
                        $task->selectRaw('1')
                            ->from('tasks')
                            ->whereColumn('tasks.id', 'time_blocks.task_id')
                            ->whereNull('tasks.deleted_at');
                    });
            });
    }

    /**
     * One of this admin's own blocks by id, or null.
     *
     * ⚠️ THE FORGIVING TWIN OF {@see ownBlockOrFail()}, and it exists for
     * exactly one caller: {@see TaskTimeService::log()}, which is handed a
     * `block_id` by a browser and must NEVER lose the minutes over it. A
     * foreign id, a deleted one, or one from a client that has drifted is
     * answered `null` and the entry is filed with no block — the alternative
     * is refusing a time entry the reader typed, over a piece of provenance
     * nobody asked them for.
     *
     * ⚠️ STILL `WHERE user_id = ?`, which is the whole point of routing that
     * question through this class rather than letting the time service reach
     * for the table: an unscoped lookup would let a guessed id attach one
     * admin's entry to another admin's plan.
     *
     * @param int $adminId
     * @param int $blockId
     * @return TimeBlock|null
     */
    public function ownBlock(int $adminId, int $blockId): ?TimeBlock
    {
        if ($blockId <= 0) {
            return null;
        }

        // access-checked: `WHERE user_id = ?` like every other read of this
        // table — see the class docblock.
        return TimeBlock::query()
            ->where('user_id', $adminId)
            ->where('id', $blockId)
            ->first();
    }

    /**
     * How many minutes this admin has already planned against each of these
     * tasks, on every day there is.
     *
     * ⚠️ ONE GROUPED QUERY FOR THE WHOLE BACKLOG, never one per row. The
     * planner draws a planned-vs-estimate sliver on every task it lists, and
     * asking per row would be a query per row on the one screen whose whole
     * left-hand column is rows.
     *
     * ⚠️ EVERY DAY, NOT THE DAY ON SCREEN. "40m planned of 1h" is a fact about
     * the task, not about Tuesday — a fortnight of writing split across five
     * mornings is planned in full even while four of those mornings are not
     * being looked at. This is the number the design doc's "Σ blocks /
     * estimate" names.
     *
     * ⚠️ AND IT STAYS IN THIS CLASS BECAUSE THIS CLASS IS THE TABLE'S ONE
     * READER. A `DB::table('time_blocks')` in a controller or a planner
     * service would be a second place the `WHERE user_id = ?` rule has to be
     * remembered, which is exactly the rule that has no second chance.
     *
     * ⚠️ NO trashed-task filter here, unlike {@see forDay()}. The caller
     * supplies the ids, and the only caller supplies them from a list of tasks
     * it has already read through `Task::visibleTo()` — so a binned task is
     * not in the question, and asking again would be a second query to answer
     * something nobody asked.
     *
     * @param int $adminId
     * @param array<int, int> $taskIds
     * @return array<int, int> Minutes, keyed by task id. A task with no blocks
     *         is ABSENT rather than zero — the caller decides what to draw for
     *         "nothing planned", and a zero would look like a measured answer.
     */
    public function plannedMinutesFor(int $adminId, array $taskIds): array
    {
        $ids = array_values(array_unique(array_map('intval', $taskIds)));

        if ($ids === []) {
            return [];
        }

        $totals = [];

        // ⚠️ CHUNKED BY 200, the same bound excludingTrashedTasks() spends on
        // the same shape: an unchunked whereIn over a big enough backlog does
        // not degrade, it blows the packet limit and aborts the read.
        foreach (array_chunk($ids, 200) as $chunk) {
            // access-checked: `WHERE user_id = ?` like every other read of
            // this table — see the class docblock. The ids narrow it further
            // and authorise nothing on their own.
            $rows = DB::table('time_blocks')
                ->where('user_id', $adminId)
                ->whereIn('task_id', $chunk)
                ->groupBy('task_id')
                ->select('task_id', DB::raw('SUM(duration_minutes) AS planned'))
                ->get();

            foreach ($rows as $row) {
                $totals[(int) $row->task_id] = (int) $row->planned;
            }
        }

        return $totals;
    }

    /**
     * The plan that still STANDS for each of these tasks, read from one day
     * forward.
     *
     * ⚠️ THE SIBLING OF {@see plannedMinutesFor()}, AND THE DIFFERENCE IS THE
     * WHOLE POINT. That one sums every day there is, which is the right answer
     * to "how much of this task have I ever set time aside for" — the day-close
     * ledger asks exactly that. It is the WRONG answer to the planner's
     * question, and the failure was measurable: a task whose only block sat on
     * a Saturday that came and went read "2h 5m of 2h 5m planned" on the
     * following Monday, dimmed itself and sank to the foot of the overdue pile
     * — hiding a late task on the grounds that hours nobody spent had once been
     * set aside for it. Yesterday's plan is not a plan.
     *
     * ⚠️ AND IT IS "FROM THIS DAY", NOT "ON THIS DAY". Narrowing to the day on
     * screen would be the opposite mistake: a task fully planned for Thursday,
     * seen from Tuesday, would read as untouched and invite a second block for
     * work already spoken for. What the planner needs is whether the plan is
     * still ahead of the reader, which is `block_date >= $fromYmd`.
     *
     * ⚠️ THREE NUMBERS IN ONE QUERY, by conditional aggregation rather than by
     * three round trips. `on_day` is what this very clock draws, so the caller
     * can tell "planned here" from "planned, but not here"; `next_day` is the
     * earliest day past this one that holds a block, which is the only extra
     * fact a row needs to NAME where its hours went. Both are `CASE WHEN`
     * inside the same `GROUP BY`, which MySQL and SQLite agree on.
     *
     * ⚠️ AND `block_date` IS COMPARED AS A PLAIN STRING, the class docblock's
     * standing rule: no `whereDate()`, no `DATE()`, because the column holds a
     * `Y-m-d` and the two drivers disagree the moment a cast function is
     * wrapped round it.
     *
     * @param int $adminId
     * @param array<int, int> $taskIds
     * @param string $fromYmd `Y-m-d`, the day on screen — the floor, inclusive.
     * @return array<int, array{minutes: int, onDay: int, next: ?string}>
     *         Keyed by task id, ABSENT for a task with nothing standing —
     *         {@see plannedMinutesFor()}'s rule, and for its reason: a zero
     *         would look like a measured answer.
     */
    public function planFromDayFor(int $adminId, array $taskIds, string $fromYmd): array
    {
        $ids = array_values(array_unique(array_map('intval', $taskIds)));

        if ($ids === []) {
            return [];
        }

        $facts = [];

        // ⚠️ CHUNKED BY 200 — {@see plannedMinutesFor()}'s bound, for its reason.
        foreach (array_chunk($ids, 200) as $chunk) {
            // access-checked: `WHERE user_id = ?` like every other read of
            // this table — see the class docblock.
            $rows = DB::table('time_blocks')
                ->where('user_id', $adminId)
                ->whereIn('task_id', $chunk)
                ->where('block_date', '>=', $fromYmd)
                ->groupBy('task_id')
                // ⚠️ `selectRaw()` WITH ITS OWN BINDINGS, never `DB::raw()` plus
                // an `addBinding()` further down: the select group is ordered,
                // and a placeholder whose value is attached anywhere but to the
                // fragment holding it is one refactor away from binding the
                // wrong string.
                ->select('task_id')
                ->selectRaw('SUM(duration_minutes) AS standing')
                ->selectRaw(
                    'SUM(CASE WHEN block_date = ? THEN duration_minutes ELSE 0 END) AS on_day',
                    [$fromYmd]
                )
                ->selectRaw('MIN(CASE WHEN block_date > ? THEN block_date END) AS next_day', [$fromYmd])
                ->get();

            foreach ($rows as $row) {
                $facts[(int) $row->task_id] = [
                    'minutes' => (int) $row->standing,
                    'onDay' => (int) $row->on_day,
                    // ⚠️ CUT TO TEN CHARACTERS. MySQL answers a `DATE` column's
                    // MIN as `Y-m-d`; a SQLite row written before the cast
                    // settled can carry a time behind it, and every caller of
                    // this key formats it as a day.
                    'next' => $row->next_day !== null
                        ? substr((string) $row->next_day, 0, 10)
                        : null,
                ];
            }
        }

        return $facts;
    }

    /**
     * How many minutes this admin planned, and how many of them they ticked,
     * on each day of a stretch.
     *
     * The Stats panel's two bars. It lives here for the reason
     * {@see plannedMinutesFor()} states — this class is the table's one reader
     * — and it is a separate method rather than a shape {@see forRange()}
     * could be walked into, because that one loads whole models for a fortnight
     * to add two numbers per day. Two SUMs in one grouped query is the whole
     * answer.
     *
     * ⚠️ "DONE" IS `completed_at`, WHICH IS PER BLOCK AND NOT PER TASK. Ticking
     * a morning's block does not complete the task it plans against — the
     * design doc's decision 4 — so this counts hours the reader said they
     * spent as planned, never tasks they finished. The two charts above it on
     * that page count completions, deliberately; this one counts HOURS, which
     * is why it is its own panel and not a third series in theirs.
     *
     * ⚠️ NO trashed-task FILTER, unlike {@see forDay()}. A block planning work
     * that has since been binned is still an hour this reader set aside and
     * either did or did not spend, and the panel is about their day rather than
     * about the state of a board. Filtering would also make the "planned" bar
     * shrink retroactively every time somebody tidied up.
     *
     * ⚠️ `whereBetween` ON THE RAW COLUMN, never `whereDate()` — the class
     * docblock's rule. Both boundaries are `Y-m-d` strings and so is the stored
     * value, so MySQL and SQLite agree.
     *
     * @param int $adminId
     * @param string $fromYmd `Y-m-d`, inclusive.
     * @param string $toYmd `Y-m-d`, inclusive.
     * @return array<string, array{planned: int, done: int}> Keyed `Y-m-d`. A
     *         day with no block is ABSENT rather than zero — the caller draws
     *         the empty days, because only it knows how many there should be.
     */
    public function plannedByDay(int $adminId, string $fromYmd, string $toYmd): array
    {
        // access-checked: `WHERE user_id = ?` like every other read of this
        // table — see the class docblock. Nothing but dates and minutes comes
        // back: no title, no task id, no board.
        $rows = DB::table('time_blocks')
            ->where('user_id', $adminId)
            ->whereBetween('block_date', [$fromYmd, $toYmd])
            ->groupBy('block_date')
            ->selectRaw(
                'block_date,'
                . ' SUM(duration_minutes) AS planned,'
                // ⚠️ A CASE RATHER THAN A SECOND QUERY. One pass over the same
                // rows answers both bars, and the two can never be built from
                // different sets — which is what would make a "done" bar taller
                // than the "planned" one beside it.
                . ' SUM(CASE WHEN completed_at IS NULL THEN 0 ELSE duration_minutes END) AS done'
            )
            ->get();

        $byDay = [];

        foreach ($rows as $row) {
            // Ten characters is the key whatever the driver hands back — the
            // substr TaskStatsReport::dailyCounts() takes, for the same reason.
            $day = substr((string) $row->block_date, 0, 10);

            if ($day !== '') {
                $byDay[$day] = ['planned' => (int) $row->planned, 'done' => (int) $row->done];
            }
        }

        return $byDay;
    }

    /**
     * The block this admin is inside right now on one task, if they are.
     *
     * The read behind the phase-7 bridge: a `task_time_runs` clock stopped at
     * this minute, on this task, inside a stretch this reader had set aside
     * for it. The caller then OFFERS to tick that block — never ticks it. A
     * run may have been a false start, and the design doc says the offer is
     * the whole point ("never silently — the run may have been a false
     * start").
     *
     * ⚠️ START INCLUSIVE, END EXCLUSIVE. A block 09:00–10:00 covers 09:00 and
     * does NOT cover 10:00 — otherwise two back-to-back blocks both claim the
     * minute between them and the offer names whichever the sort happened to
     * reach first. The same half-open convention `DayAgenda` draws with.
     *
     * ⚠️ OPEN ONLY. A block already ticked has nothing to offer, and asking
     * "mark it done?" about something already done is a question with no
     * answer that changes anything.
     *
     * ⚠️ THE WINDOW ARITHMETIC IS IN PHP, NOT IN SQL. `start_time` is a clock
     * face stored as text on SQLite and as TIME on MySQL, and
     * `start + duration` in a WHERE clause is `ADDTIME`/`DATETIME(...)`, two
     * dialects with two answers — the same reason the class docblock refuses
     * `whereDate()`. One day's open blocks for one task is a handful of rows,
     * so the filter costs nothing.
     *
     * ⚠️ THE EARLIEST COVERING BLOCK WINS, AND THE TIE IS BROKEN BY ID.
     * Overlapping blocks are legal — the agenda draws them in lanes — so
     * "which one" has to be decided rather than left to the row order the
     * database felt like. Earliest start is the one a reader would name if
     * asked; two blocks starting at the SAME minute (a 30 and a 60 both at
     * 09:00, which the composer will happily make) are still a tie after
     * that, and `ORDER BY start_time` alone leaves it to whatever order the
     * engine returns — stable in practice on SQLite, not promised by either
     * engine, and free to differ between the two. The lower id is the one
     * planned first, which is the same "earliest" answer said about a
     * different clock.
     *
     * ⚠️ NOT GUARDED HERE. A missing `task_time_blocks` throws out of this
     * method exactly as it does out of every other read in this class; the
     * young-table posture belongs at the CALL SITE, where the caller knows
     * whether an empty answer is honest ({@see TimeBlockReader::chips()}
     * states the same split).
     *
     * @param int $adminId The owner — the only reader this table ever has.
     * @param int $taskId
     * @param string $ymd `Y-m-d`, the day the run stopped on.
     * @param int $minute Minutes since midnight, the moment it stopped.
     * @return TimeBlock|null
     */
    public function openBlockCovering(int $adminId, int $taskId, string $ymd, int $minute): ?TimeBlock
    {
        // access-checked: `WHERE user_id = ?` like every other read of this
        // table — see the class docblock. The task id narrows it further and
        // authorises nothing on its own.
        $blocks = TimeBlock::query()
            ->where('user_id', $adminId)
            ->where('task_id', $taskId)
            ->where('block_date', $ymd)
            ->whereNull('completed_at')
            ->orderBy('start_time')
            ->orderBy('id')
            ->get();

        foreach ($blocks as $block) {
            $start = $this->minutesOfDay((string) $block->start_time);

            if ($minute >= $start && $minute < $start + (int) $block->duration_minutes) {
                return $block;
            }
        }

        return null;
    }

    /**
     * One block said in the fewest words that still name it — "09:00 · 1h".
     *
     * ⚠️ IT NAMES THE WINDOW, NOT THE WORK. The offer this appears in is
     * already about a task the reader just stopped a clock on, so repeating
     * the title would be the sentence saying the same thing twice; what the
     * reader needs to recognise is WHICH stretch of the morning is being
     * ticked, and that is a start and a length.
     *
     * ⚠️ THROUGH {@see DurationLabel::short()}, never a second spelling of a
     * length. That class is the product's one answer to "how long is this",
     * and `agenda.js`'s `durationLabel()` is its browser twin — a third copy
     * here would be a third chance for 90 minutes to have two names on one
     * screen.
     *
     * @param TimeBlock $block
     * @return string
     */
    public static function windowLabel(TimeBlock $block): string
    {
        // `H:i` off the stored `H:i:s`. Not `substr()` on a value that might
        // arrive as `9:00` from somewhere this class does not control: every
        // write normalises through assertStartTime(), and this restates the
        // same normalisation rather than trusting the column's shape.
        $parts = explode(':', (string) $block->start_time);
        $clock = sprintf('%02d:%02d', (int) ($parts[0] ?? 0), (int) ($parts[1] ?? 0));

        $length = DurationLabel::short($block->duration_minutes);

        return $length === '' ? $clock : $clock . ' · ' . $length;
    }

    // ------------------------------------------------------------ ownership

    /**
     * One of this admin's own blocks, by id.
     *
     * ⚠️ `WHERE id = ? AND user_id = ?` IN ONE QUERY, not a lookup followed
     * by an ownership check — a wrong owner and a missing row must be
     * indistinguishable to the caller, and answering them the same way is
     * what {@see \Illuminate\Database\Eloquent\Model::findOrFail()} does
     * here for free.
     *
     * ⚠️ PUBLIC SINCE THE RECURRENCE WAVE, and deliberately rather than
     * copied. {@see TaskTimeBlockRecurrenceService::createFromBlock()} takes a
     * block id off the wire and must answer a foreign one exactly as the five
     * block endpoints do — so it asks THIS gate rather than writing a second
     * `where('user_id')->findOrFail()` that could drift from it. Widening one
     * method is a smaller surface than a second copy of the product's one
     * ownership rule.
     *
     * @param int $adminId
     * @param int $blockId
     * @return TimeBlock
     * @throws ModelNotFoundException
     */
    public function ownBlockOrFail(int $adminId, int $blockId): TimeBlock
    {
        return TimeBlock::where('user_id', $adminId)->findOrFail($blockId);
    }

    /**
     * The client's idempotency key for this create, if it sent one.
     *
     * ⚠️ AN EMPTY STRING IS NOT A TOKEN — TaskService::clientToken()'s own
     * words, and the same trap: it would be a perfectly good unique value, so
     * the SECOND tokenless-but-present create would collide with the first and
     * be answered with a block nobody asked for. Normalised to null, which the
     * unique index lets any number of rows share.
     *
     * @param array<string, mixed> $data
     * @return string|null
     */
    private function clientToken(array $data): ?string
    {
        $token = $data['client_token'] ?? null;

        if (!is_string($token)) {
            return null;
        }

        $token = trim($token);

        // Cut to the column, deterministically, so an over-long token's RETRY
        // truncates to the same value and still matches.
        return $token === '' ? null : mb_substr($token, 0, 64);
    }

    /**
     * The block an earlier create bearing this token already made, for a
     * caller that must answer a RETRY before it reaches its own refusals.
     *
     * ⚠️ THE REPLAY OUTRANKS EVERY LATER REFUSAL — the day-close drawer's
     * lesson: its "already planned" check ran before create()'s token lookup,
     * so the network retry of a SUCCESSFUL press was told 422 about the very
     * booking it had just made. A caller with pre-create refusals asks here
     * first; the token is normalised exactly as {@see create()} normalises it,
     * so an over-long token's retry still matches.
     *
     * @param int $adminId
     * @param array<string, mixed> $data The same payload create() would get.
     * @return TimeBlock|null
     */
    public function replayOf(int $adminId, array $data): ?TimeBlock
    {
        $token = $this->clientToken($data);

        return $token === null ? null : $this->blockForToken($adminId, $token);
    }

    /**
     * The block a given create attempt already produced, if it produced one.
     *
     * ⚠️ SCOPED TO THE ADMIN, though the index is unique across the whole
     * table — TaskService::taskForToken()'s rule, applied to this table's one
     * axis. What this is for is one client retrying one create, and that retry
     * carries the same signed-in admin; anything else bearing that token is
     * not the attempt being retried and must not be handed back. Unscoped, a
     * caller who came by somebody else's token would be answered with
     * somebody else's block — which is the one thing this table has no other
     * path to.
     *
     * ⚠️ NO `withTrashed()` COUNTERPART. A block has no soft delete (see
     * TimeBlock): removing one is withdrawing a scheduling decision, and
     * the row is gone — so a retry after a delete correctly makes a new block
     * rather than resurrecting the deleted one's id.
     *
     * @param int $adminId
     * @param string $token
     * @return TimeBlock|null
     */
    private function blockForToken(int $adminId, string $token): ?TimeBlock
    {
        // access-checked: keyed by a token the caller minted AND narrowed to
        // this admin's own rows, like every other read of this table.
        return TimeBlock::query()
            ->where('user_id', $adminId)
            ->where('client_token', $token)
            ->first();
    }

    /**
     * Refuse unless the task is one this admin may currently see.
     *
     * @param int $adminId
     * @param int $taskId
     * @return void
     * @throws ModelNotFoundException
     */
    private function assertTaskReachable(int $adminId, int $taskId): void
    {
        // Trashed falls out on its own: Task's SoftDeletes global scope
        // excludes deleted_at rows here exactly as it does everywhere else,
        // so a binned task answers null the same as one that never existed.
        $task = Task::visibleTo($adminId)->whereKey($taskId)->first();

        if ($task !== null) {
            return;
        }

        // The product rule: never confirm existence. A task_id nobody may
        // see, one that never existed, and one sitting in the bin all answer
        // the same way an unreachable space does elsewhere in this product —
        // a plain 404, not a 403 that would say which of the three it was.
        throw (new ModelNotFoundException())->setModel(Task::class, [$taskId]);
    }

    // ----------------------------------------------------------- validation

    /**
     * @param array<string, mixed> $data
     * @return array{0: int|null, 1: string|null} Exactly one entry is null.
     * @throws InvalidArgumentException
     */
    private function assertExactlyOneOfTaskOrTitle(array $data): array
    {
        $rawTaskId = $data['task_id'] ?? null;
        $taskId = null;

        if ($rawTaskId !== null && $rawTaskId !== '') {
            if (!is_int($rawTaskId) && !(is_string($rawTaskId) && preg_match('/^\d+$/', $rawTaskId) === 1)) {
                throw new InvalidArgumentException(__('app.time_block_err_whole', ['field' => 'task_id']));
            }

            $taskId = (int) $rawTaskId;
        }

        $rawTitle = $data['title'] ?? null;

        // The same posture requireString() takes two calls later: a title
        // that is not text is refused, never coerced — a blind string cast
        // accepts an array as the literal word "Array" and 500s on an object.
        if ($rawTitle !== null && !is_string($rawTitle)) {
            throw new InvalidArgumentException(__('app.time_block_err_title'));
        }

        $title = trim($rawTitle ?? '');
        // 255 mirrors task_time_blocks.title's own column width — the same
        // trim-and-cap TaskTimeService::trimNote() gives task_time_entries.note,
        // the nearest sibling free-text field.
        $title = $title === '' ? null : mb_substr($title, 0, 255);

        if (($taskId !== null) === ($title !== null)) {
            throw new InvalidArgumentException(__('app.time_block_err_one_of'));
        }

        return [$taskId, $title];
    }

    /**
     * @param string $blockDate
     * @return string
     * @throws InvalidArgumentException
     */
    private function assertBlockDate(string $blockDate): string
    {
        // ⚠️ ROUND-TRIP, THE CalendarWindow RULE. `2026-02-30` parses in PHP
        // and comes back as 2 March; formatting the parsed value and
        // comparing it against the input is what catches that.
        $parsed = DateTimeImmutable::createFromFormat('!Y-m-d', $blockDate);

        if ($parsed === false || $parsed->format('Y-m-d') !== $blockDate) {
            throw new InvalidArgumentException(__('app.time_block_err_date'));
        }

        return $blockDate;
    }

    /**
     * @param string $startTime `H:i`.
     * @return string `H:i:s`, normalised for storage.
     * @throws InvalidArgumentException
     */
    private function assertStartTime(string $startTime): string
    {
        // The same round-trip idiom as assertBlockDate(): `!H:i` pins every
        // field the format does not name to zero, so "9:3" fails rather than
        // silently becoming 09:03.
        $parsed = DateTimeImmutable::createFromFormat('!H:i', $startTime);

        if (
            $parsed === false
            || $parsed->format('H:i') !== $startTime
            || ((int) $parsed->format('i')) % self::STEP_MINUTES !== 0
        ) {
            throw new InvalidArgumentException(
                __('app.time_block_err_start', ['step' => self::STEP_MINUTES])
            );
        }

        // ⚠️ NORMALISED TO H:i:s. TimeBlock's `start_time` carries no
        // cast (see its docblock), so this is the one place the column's
        // shape is decided — writing seconds explicitly is what keeps
        // MySQL's own TIME normalisation and SQLite's plain-text column
        // agreeing on what they hand back.
        return $parsed->format('H:i:s');
    }

    /**
     * @param int $durationMinutes
     * @return int
     * @throws InvalidArgumentException
     */
    private function assertDuration(int $durationMinutes): int
    {
        if (
            $durationMinutes < self::STEP_MINUTES
            || $durationMinutes > self::DAY_MINUTES
            || $durationMinutes % self::STEP_MINUTES !== 0
        ) {
            throw new InvalidArgumentException(__('app.time_block_err_duration', [
                'min' => self::STEP_MINUTES,
                'max' => self::DAY_MINUTES,
                'step' => self::STEP_MINUTES,
            ]));
        }

        return $durationMinutes;
    }

    /**
     * Refuse a placement that would run past midnight.
     *
     * @param string $startTime `H:i` or `H:i:s`.
     * @param int $durationMinutes
     * @return void
     * @throws InvalidArgumentException
     */
    private function assertFitsInDay(string $startTime, int $durationMinutes): void
    {
        if ($this->minutesOfDay($startTime) + $durationMinutes > self::DAY_MINUTES) {
            throw new InvalidArgumentException(__('app.time_block_err_midnight'));
        }
    }

    /**
     * @param string $time `H:i` or `H:i:s` — only the first two parts matter.
     * @return int
     */
    private function minutesOfDay(string $time): int
    {
        [$hours, $minutes] = array_map('intval', explode(':', $time, 3));

        return ($hours * 60) + $minutes;
    }

    /**
     * @param array<string, mixed> $data
     * @param string $key
     * @return string
     * @throws InvalidArgumentException
     */
    private function requireString(array $data, string $key): string
    {
        $value = $data[$key] ?? null;

        if (!is_string($value) || $value === '') {
            throw new InvalidArgumentException(__('app.time_block_err_required', ['field' => $key]));
        }

        return $value;
    }

    /**
     * @param array<string, mixed> $data
     * @param string $key
     * @return int
     * @throws InvalidArgumentException
     */
    private function requireInt(array $data, string $key): int
    {
        $value = $data[$key] ?? null;

        if (is_int($value)) {
            return $value;
        }

        if (is_string($value) && preg_match('/^-?\d+$/', $value) === 1) {
            return (int) $value;
        }

        throw new InvalidArgumentException(__('app.time_block_err_whole', ['field' => $key]));
    }

    // -------------------------------------------------------- trashed tasks

    /**
     * Drop any block whose task has since been soft-deleted; a bare block
     * always passes.
     *
     * ⚠️ ONE QUERY FOR THE WHOLE SET, not one per block — the same shape
     * {@see TaskAccessService::withTaskSpacesPrimed()} uses for the same
     * reason.
     *
     * @param EloquentCollection<int, TimeBlock> $blocks Already scoped to
     *        one admin's own rows by the caller.
     * @return EloquentCollection<int, TimeBlock>
     */
    private function excludingTrashedTasks(EloquentCollection $blocks): EloquentCollection
    {
        $taskIds = $blocks->pluck('task_id')->filter()->unique()->values()->all();

        if ($taskIds === []) {
            return $blocks->values();
        }

        // The liveness read below is safe unscoped: $taskIds comes only from
        // blocks already scoped to this one admin above, and it is Task's own
        // SoftDeletes global scope that does the filtering — a trashed task is
        // simply absent from the result, the same as every other read of "is
        // this id still live". It discloses nothing about spaces.
        //
        // ⚠️ `query()->` RATHER THAN THE STATIC, the same reason
        // TaskTimeService::stopRun() gives: `whereIn` is not in Task's own
        // `@method` docblock, so the bare static is Eloquent magic that
        // phpstan cannot resolve at this level and the gate reports it as an
        // undefined method.
        //
        // ⚠️ CHUNKED BY 200, the bound TaskPurgeService::deleteWhereIn()
        // already spends on the same shape: forRange() takes an arbitrary
        // span, and an unchunked whereIn over a big enough list does not
        // degrade — it blows the packet limit and aborts the read outright.
        $liveTaskIds = [];
        foreach (array_chunk($taskIds, 200) as $chunk) {
            // access-checked: owner-scoped liveness read — see the block above.
            $chunkIds = Task::query()->whereIn('id', $chunk)->pluck('id')->map(fn ($id) => (int) $id)->all();
            $liveTaskIds = array_merge($liveTaskIds, $chunkIds);
        }

        return $blocks->filter(
            fn (TimeBlock $block): bool => $block->task_id === null
                || in_array((int) $block->task_id, $liveTaskIds, true)
        )->values();
    }
}
