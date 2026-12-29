<?php

namespace App\Services;

use App\Contracts\HostClock;
use App\Models\WeekClose;
use App\Models\WeekIntention;
use DateTimeImmutable;
use DateTimeInterface;
use DateTimeZone;
use Illuminate\Database\QueryException;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use InvalidArgumentException;
use Throwable;

/**
 * The weekly bookend — the ledger behind both ends of it, and its only reader
 * and writer.
 *
 * See dev-docs/proposals/2026-08-28-tasks-weekly-bookend-design.md, phase W1.
 * A week opens with up to five sentences somebody wrote about what it is for,
 * and closes with one row saying the week was held up to them. The drawers that
 * draw either end are phase W2 and live elsewhere; nothing here decides anything
 * about a task.
 *
 * ⚠️ {@see TaskGoals} IS READ BY THE DRAWER, NEVER WRITTEN — AND NOT EVEN READ
 * HERE. The proposal is explicit that the week's reckoning shows the numeric
 * goal's own state rather than a second derivation of it, which is a job for
 * whatever assembles the drawer's facts in W2, out of `TaskGoals`' own service.
 * This class owns two tables and no opinions about anybody's targets.
 *
 * ⚠️ A ROW IS A FACT, NEVER A LOCK — {@see TaskDayCloseService}'s rule, one
 * level up. Closing a week changes no task, no block and no due date; the
 * intentions stay editable and `held` stays checkable after it, because a
 * reader who closes on Friday and comes back Saturday morning to tick one more
 * box has done nothing wrong. There is no re-open because there is nothing to
 * re-open. And closing a WEEK closes none of the DAYS in it: the drawer shows
 * which went unclosed, and {@see TaskDayCloseService} stays the only thing that
 * can say a day was closed.
 *
 * ⚠️ PERSONAL, ALWAYS — {@see TaskTimeBlockService}'s access model, verbatim.
 * Every read and write below is `WHERE user_id = ?`, so neither table adds
 * anything to the product's cross-admin leak surface. There is no id to guess at
 * either: a caller names a week and a position, never a row.
 *
 * ⚠️ A WEEK IS NAMED BY ITS MONDAY, AND THE NAME IS CHECKED. Every caller's key
 * comes from {@see PlannerWeek::mondayOf()}, and a week keyed on its Wednesday
 * would be a second row for a week that already has one — which
 * `UNIQUE(user_id, monday)` would happily accept, because the database cannot
 * see that two dates are the same week. So {@see assertMonday()} refuses one.
 *
 * ⚠️ AND A WEEK TOO FAR FROM THIS ONE IS REFUSED TOO — the class's second and
 * last refusal, {@see assertWeekInReach()}. It is a cost fix wearing a rule's
 * clothes: `monday` is what the caller POSTed, so a hand-made request could put
 * a close in 1900, and {@see runsOf()} — read on the front page — would then
 * walk week by week from it for ever. Everything else this class takes it upon
 * itself to fix rather than refuse: a long note or a long intention is cut, a
 * blank line is dropped, a sixth intention is left out.
 *
 * ⚠️ YOUNG-TABLE GUARDS ON READ PATHS ONLY, and `use Throwable` at the top of
 * this file is what makes them fire — a bare `catch (Throwable)` inside a
 * namespace catches `App\Services\Throwable`, which is nothing and has
 * shipped in this product before. A deploy checks out code before it migrates,
 * so a planner rendered in that window draws itself untouched: no intentions,
 * no close, no streak, no 500. The three write paths keep no such guard and
 * must not — a save that pretended to have happened would cost the reader the
 * Monday it recorded.
 *
 * ⚠️ NO `whereDate()` / `DATE()`, the blocks-family rule. `monday` is a plain
 * `Y-m-d` string in both tables, so every comparison here is a string
 * comparison against the raw column — which is also why `Y-m-d` ordering being
 * lexicographic is load-bearing rather than incidental. A cast function over
 * the column diverges between MySQL and the SQLite the suite runs on, and the
 * divergence shows up as a red test against green production.
 *
 * @package App\Services
 */
class TaskWeekCloseService
{
    /** Whose "today" this service reads. Null is the org's clock. */
    private ?HostClock $clock = null;

    /**
     * ⚠️ THE CLOCK IS INJECTED, NOT RESOLVED FROM THE CONTAINER, and that is
     * not a style choice. This service is exercised by
     * {@see \SentientOS\Tests\Unit\Tasks\TaskWeekCloseServiceTest} on the plain
     * PHPUnit harness, which boots NO container — `app()` throws there, as
     * AGENTS.md states. A helper reaching for the container inside
     * {@see assertWeekInReach()} turned thirty-one of that suite's tests into
     * BindingResolutionException before this constructor existed.
     *
     * ⚠️ DECLARED WITH A DEFAULT RATHER THAN PROMOTED, for a second reason from
     * the same suite: two of its fixtures subclass this service and override
     * the constructor WITHOUT calling parent, to make `rowFor()` lie about a
     * race. A promoted typed property is uninitialised when that happens, and
     * reading it is a fatal — so the property carries its own default and the
     * constructor merely overwrites it.
     *
     * @param HostClock|null $clock Whose "today" decides which week is current.
     *        Null means the org's clock, which is what every instance uses.
     */
    public function __construct(?HostClock $clock = null)
    {
        $this->clock = $clock;
    }

    /**
     * The reader's today, as `Y-m-d`.
     *
     * @param int $adminId
     * @return string
     */
    private function todayFor(int $adminId): string
    {
        return $this->clock === null
            ? Carbon::now()->format('Y-m-d')
            : $this->clock->nowFor($adminId)->format('Y-m-d');
    }
    /**
     * The longest close note this table will keep, in characters.
     *
     * ⚠️ FIVE HUNDRED, {@see TaskDayCloseService::NOTE_MAX}'S NUMBER AND ITS
     * ARGUMENT — deliberately the same one rather than a second number for the
     * same kind of sentence. It truncates rather than refusing, a departure
     * from the family's "validation refuses, it never rewrites" posture that is
     * right for a duration somebody typed wrong and wrong for prose: losing the
     * week's close because the reflection ran long would be the worst trade in
     * the feature. The column is `text` and could hold a hundred times this, so
     * the cap is about what the drawer draws, not about what MySQL accepts.
     */
    public const NOTE_MAX = 500;

    /**
     * The longest intention this table will keep, in characters.
     *
     * ⚠️ IT IS THE COLUMN, exactly: `title` is `varchar(160)`, so a longer
     * sentence is not something the row could hold whatever this said. Cutting
     * to it is the note's bargain again, and matters more here — an intention
     * arrives in a list of up to five, and refusing the list because the third
     * sentence ran long would throw away the two that fit.
     */
    public const TITLE_MAX = 160;

    /**
     * How many intentions a week may hold.
     *
     * ⚠️ FIVE, AND A SIXTH IS DROPPED RATHER THAN REFUSED. The proposal says
     * one to five, and the drawer offers five boxes — so a sixth can only reach
     * this service from a hand-made request, and the honest answer to one is
     * the five slots the table has rather than a refusal sentence written for
     * a screen that cannot produce it. It is the same posture as the title cap
     * one line up: the cap is the shape of the row, not an argument with the
     * reader.
     */
    public const MAX_INTENTIONS = 5;

    /**
     * How many closed weeks {@see streakOf()} reads to count a run.
     *
     * ⚠️ A BOUND ON ONE QUERY, NOT A POLICY —
     * {@see TaskDayCloseService::STREAK_WINDOW}'s reasoning at a week's scale.
     * It is what stops a hot read growing with the age of the account. Two
     * hundred and sixty weeks is five years of never missing one, and a badge
     * that says 260 instead of 261 is not a failure anybody can see.
     */
    public const STREAK_WINDOW = 260;

    /**
     * How many weeks past the current one a plan may be written for.
     *
     * ⚠️ ONE, AND SUNDAY EVENING IS WHY. The drawers only ever offer the
     * current week, so this is about what a hand-made request may do — and
     * "here is what next week is for", written on the Sunday before it, is a
     * real thing somebody does and the one future week this ledger can mean
     * anything by. Two weeks out is a wish list, and a hundred is a row nothing
     * will ever draw. {@see close()} allows NO future at all for the reason it
     * states: a week that has not begun cannot have been held up to anything.
     */
    public const PLAN_AHEAD_WEEKS = 1;

    // ------------------------------------------------------------- writes

    /**
     * Replace this week's whole list of intentions with the one given.
     *
     * ⚠️ REPLACE-THE-LIST, NOT EDIT-A-ROW, and the drawer is why: it is five
     * text boxes saved together, so what the reader means by pressing Save is
     * "the week is these sentences now". A per-row API would have to invent an
     * answer for a box somebody emptied, and the answer would be this one
     * anyway.
     *
     * ⚠️ AN EMPTY LINE IS DROPPED, NOT REFUSED. A blank second box in a list of
     * three is somebody who wrote two sentences, not an error — and refusing
     * the save over it would be refusing the two they did write. Blank lines
     * are removed BEFORE the list is cut to {@see MAX_INTENTIONS}, so an empty
     * box in the middle never spends a slot. A list with nothing left in it
     * deletes the week's intentions outright, which is how the reader takes
     * them back.
     *
     * ⚠️ `held` SURVIVES ONLY WHERE THE SAME SENTENCE STAYS AT THE SAME
     * POSITION, and this is the decision most worth stating plainly because it
     * loses something. `position` is the row's identity, so an edit that
     * REORDERS the list — dragging the third sentence to the top on Friday —
     * clears the checks on both rows it moved, even though the reader would say
     * the sentences are the same ones. Matching by title anywhere in the list
     * would follow a moved sentence, but it has no answer for a list holding
     * the same sentence twice, and it would carry a check onto a row the reader
     * had rewritten to mean something else. Short is the safe direction here:
     * an unchecked box the reader can re-check costs a click, and a `held` that
     * survived onto a sentence they never held would be a claim they did not
     * make. A row whose title is unchanged is not written at all, so its
     * `updated_at` does not move either.
     *
     * ⚠️ IT WORKS AFTER THE WEEK IS CLOSED. The close is a fact, not a lock —
     * see the class docblock — and the proposal calls the intentions editable
     * all week.
     *
     * ⚠️ NO YOUNG-TABLE GUARD, unlike every read below, and one transaction
     * around the whole replacement so a half-written list is not a state this
     * table can be left in.
     *
     * @param int $adminId The owner — always the actor; there is no way to
     *        write somebody else's week.
     * @param string $monday `Y-m-d`, and a Monday. Refused in any other shape.
     * @param array<int, string> $titles In the order the reader wrote them.
     *        Trimmed, cut to {@see TITLE_MAX} characters, blanks dropped, at
     *        most {@see MAX_INTENTIONS} kept. Anything that is not a string is
     *        dropped exactly as a blank is: an intention is a sentence somebody
     *        typed, and a JSON array holding an object did not come from the
     *        drawer.
     * @param int $slackDays Days past the account's today the CEILING counts
     *        from. The web passes none; `week.intentions` passes 2, because a
     *        device's day can be two days ahead of the account's (zones span
     *        26 hours) and its "next week" would otherwise dead-letter.
     * @return array<int, array{id: int, user_id: int, monday: string, position: int, title: string, held: bool}>
     *         The week's list as it now stands, ordered by position — empty when
     *         the reader cleared it.
     * @throws InvalidArgumentException When `$monday` is not a real Monday, or
     *         is a Monday out of {@see assertWeekInReach()}'s reach — at most
     *         {@see PLAN_AHEAD_WEEKS} week ahead of the one the clock is in.
     * @throws QueryException When the write failed — including the table not
     *         being there yet, which must travel rather than be swallowed.
     */
    public function putIntentions(int $adminId, string $monday, array $titles, int $slackDays = 0): array
    {
        $monday = $this->assertMonday($monday);
        // ⚠️ ONE WEEK OF FUTURE, unlike the close below. See
        // {@see assertWeekInReach()} for the whole argument and
        // {@see PLAN_AHEAD_WEEKS} for why the future half is a week rather than
        // nothing: a Sunday evening spent writing down what tomorrow's week is
        // for is the ritual working, not a hand-made request.
        $this->assertWeekInReach($monday, self::PLAN_AHEAD_WEEKS, $adminId, $slackDays);
        $wanted = $this->normaliseTitles($titles);

        return DB::transaction(function () use ($adminId, $monday, $wanted): array {
            // ⚠️ READ INSIDE THE TRANSACTION AND UNDER A LOCK, not before it
            // and not unlocked. What the list is replaced against has to be
            // what the deletes and the inserts see, or a second Save landing in
            // between would have its rows deleted by a surplus computed before
            // it existed — and the transaction ALONE does not give that. Two
            // tabs saving the same Monday both read the old list, and then
            // either collide on `UNIQUE(user_id, monday, position)` — an
            // `ER_DUP_ENTRY` that reaches the reader as a 500 — or, where the
            // second list is SHORTER, the loser's `UPDATE` touches nought rows
            // and it hands back a list describing rows the winner has already
            // deleted. The lock makes the second transaction wait for the first
            // and then re-read, so both shapes die: the row it reuses is a row
            // that still exists.
            $existing = $this->intentionRows($adminId, $monday, true);

            $kept = [];

            foreach ($wanted as $index => $title) {
                $position = $index + 1;
                $row = $existing[$position] ?? null;

                if ($row === null) {
                    $row = new WeekIntention([
                        'user_id' => $adminId,
                        'monday' => $monday,
                        'position' => $position,
                        'title' => $title,
                        // A sentence nobody has held yet. The drawer's check is
                        // the only thing that ever sets this true.
                        'held' => false,
                    ]);

                    $row->save();
                } elseif ((string) $row->title !== $title) {
                    // A different sentence in the same slot: the row is reused
                    // for its `created_at` and its check is cleared, per the
                    // docblock above.
                    $row->setAttribute('title', $title);
                    $row->setAttribute('held', false);
                    $row->save();
                }

                $kept[] = $this->intentionFacts($row);
            }

            $reach = count($wanted);

            // Everything the shorter list no longer reaches — including all of
            // it when the reader emptied every box. One statement rather than a
            // row at a time, and inside the transaction with the writes above.
            $surplus = array_values(array_filter(
                array_keys($existing),
                static fn (int $position): bool => $position > $reach
            ));

            if ($surplus !== []) {
                // access-checked: `WHERE user_id = ?` like every write of this
                // table — see the class docblock.
                WeekIntention::query()
                    ->where('user_id', $adminId)
                    ->where('monday', $monday)
                    ->whereIn('position', $surplus)
                    ->delete();
            }

            return $kept;
        });
    }

    /**
     * Tick or untick one intention — held, or let go.
     *
     * ⚠️ THE CHECK IS THE DRAWER'S OWN STATE, NOT TASK COMPLETION. The proposal
     * is explicit: an intention was never a task, so nothing here looks at what
     * was finished and nothing that finishes a task touches this column.
     *
     * ⚠️ NULL RATHER THAN AN EXCEPTION WHEN THERE IS NO SUCH ROW, and that
     * covers "somebody else's week" as well as "no intention in that slot" —
     * the read is owner-scoped, so the two are the same answer here and the
     * controller turns both into the family's 404. A position outside 1..5
     * simply has no row and needs no refusal of its own.
     *
     * ⚠️ A CHECK THAT DOES NOT CHANGE IS NOT WRITTEN, so `updated_at` records
     * edits to the week rather than every time the drawer re-sent what was
     * already there.
     *
     * ⚠️ NO {@see assertWeekInReach()} HERE, WHICH IS DELIBERATE AND IS THE ONE
     * WRITE THAT SKIPS IT. That guard exists to keep a week nobody can reach
     * from being CREATED; this method creates nothing — it can only tick a row
     * {@see putIntentions()} already wrote, and that call was in reach when it
     * made it. Adding the check here would buy nothing, read a clock on a
     * boolean flip, and refuse a reader ticking a box on a row of their own
     * that has simply aged past the window.
     *
     * @param int $adminId
     * @param string $monday `Y-m-d`, and a Monday.
     * @param int $position 1..{@see MAX_INTENTIONS}.
     * @param bool $held
     * @return array{id: int, user_id: int, monday: string, position: int, title: string, held: bool}|null
     *         Null when this admin has no intention at that position.
     * @throws InvalidArgumentException When `$monday` is not a real Monday.
     * @throws QueryException When the write failed, the young table included.
     */
    public function markHeld(int $adminId, string $monday, int $position, bool $held): ?array
    {
        $monday = $this->assertMonday($monday);

        // access-checked: `WHERE user_id = ?` — an intention is only ever
        // ticked by the person who wrote it.
        $row = WeekIntention::query()
            ->where('user_id', $adminId)
            ->where('monday', $monday)
            ->where('position', $position)
            ->first();

        if ($row === null) {
            return null;
        }

        if ((bool) $row->held !== $held) {
            $row->setAttribute('held', $held);
            $row->save();
        }

        return $this->intentionFacts($row);
    }

    /**
     * Close a week, or edit the note on a week already closed.
     *
     * ⚠️ THE FIRST CLOSE WRITES `closed_at` AND NOTHING LATER MOVES IT —
     * {@see TaskDayCloseService::close()}'s rule verbatim. A re-close is the
     * reader coming back to their own sentence, not a second act to record.
     *
     * ⚠️ A NULL OR BLANK NOTE CLEARS THE OLD ONE, deliberately. The drawer's
     * textarea IS the note, so an emptied box means "no note" — treating blank
     * as "leave what was there" would give the reader a sentence they cannot
     * delete.
     *
     * ⚠️ NO YOUNG-TABLE GUARD, unlike every read below. A close that swallowed
     * its own failure would draw a streak on a week it never recorded; on an
     * instance whose migration has not landed this throws, and the controller's
     * 422 is the honest answer.
     *
     * @param int $adminId The owner — always the actor.
     * @param string $monday `Y-m-d`, and a Monday. Refused in any other shape.
     * @param string|null $note The reader's own line; trimmed, capped at
     *        {@see NOTE_MAX} characters, and null when it is blank.
     * @return array{id: int, user_id: int, monday: string, note: string|null, closed_at: string}
     * @throws InvalidArgumentException When `$monday` is not a real Monday, or
     *         is a Monday out of {@see assertWeekInReach()}'s reach — a week
     *         that has not begun cannot be closed, and one older than
     *         {@see STREAK_WINDOW} is a row no reader of this ledger can see.
     * @throws QueryException When the write failed for a reason that is not
     *         "somebody else's press got here first" — including the table not
     *         being there yet. See the catch below for why that must travel.
     */
    public function close(int $adminId, string $monday, ?string $note): array
    {
        $monday = $this->assertMonday($monday);
        // ⚠️ NO FUTURE AT ALL, WHICH IS WHERE THIS PARTS COMPANY WITH
        // {@see putIntentions()}. A week can be planned before it starts and
        // cannot be RECKONED WITH before it starts: "what became of it" has no
        // answer on a Sunday about the Monday after. The current week itself is
        // allowed from its own Monday morning, because the drawer is offered
        // from Friday and a reader who closes early is closing a week they have
        // lived most of.
        $this->assertWeekInReach($monday, 0, $adminId);
        $note = $this->normaliseNote($note);

        $existing = $this->rowFor($adminId, $monday);

        if ($existing !== null) {
            return $this->closeFacts($this->rememberNote($existing, $note));
        }

        try {
            $row = new WeekClose([
                'user_id' => $adminId,
                'monday' => $monday,
                'note' => $note,
                // ⚠️ THE ORG CLOCK, DELIBERATELY, and not the reader's. This
                // records WHEN a thing happened, and two people's closes have
                // to be comparable — stamping each in its own timezone would
                // make a list of them unorderable. HostClock is for the
                // questions that are relative to a reader; "what time is it
                // where the server is" is not one of them.
                'closed_at' => Carbon::now()->format('Y-m-d H:i:s'),
            ]);

            $row->save();

            return $this->closeFacts($row);
        } catch (QueryException $e) {
            // ⚠️ THE UNIQUE DOING ITS JOB — IF IT REALLY IS. Two presses of one
            // button is the whole of what this catch is for, and the row that
            // is there is the row that was wanted, so the note lands on it and
            // its `closed_at` is left alone. Anything else — a column that has
            // not landed, a deadlock, a connection that dropped — is a genuine
            // failure and must travel, exactly as
            // {@see TaskDayCloseService::close()} decided: the re-read is what
            // tells the two apart, and believing the exception class alone
            // would report a close that never happened.
            $again = $this->rowFor($adminId, $monday);

            if ($again === null) {
                throw $e;
            }

            return $this->closeFacts($this->rememberNote($again, $note));
        }
    }

    // -------------------------------------------------------------- reads

    /**
     * This week's intentions, in the order they were written.
     *
     * @param int $adminId
     * @param string $monday `Y-m-d`, and a Monday.
     * @return array<int, array{id: int, user_id: int, monday: string, position: int, title: string, held: bool}>
     *         Empty when the week has none — and also when the tables are not
     *         there yet, or `$monday` is not a Monday, which is the young-table
     *         posture the class docblock states.
     */
    public function intentionsOf(int $adminId, string $monday): array
    {
        return $this->intentionsKnown($adminId, $monday) ?? [];
    }

    /**
     * The same list, and NULL where this instance cannot answer at all.
     *
     * ⚠️ IT IS TO {@see intentionsOf()} WHAT {@see isUnclosed()} IS TO
     * {@see closeOf()}, and it exists for the same reason one level over. An
     * empty list means two different worlds — "nobody has written anything for
     * this week" and "this instance has no ledger yet" — which is exactly right
     * for a drawer that draws nothing either way and exactly wrong for the
     * planner's opening dot: on an instance whose W1 migration has not landed
     * the dot said "nothing written down for this week yet" and pointed at a
     * Save that could only fail. So a young table is NULL here, and the
     * controller draws no editor and no mark: no ledger, no nudge.
     *
     * ⚠️ AND A DATE THAT IS NOT A MONDAY IS NULL TOO rather than an exception,
     * {@see isUnclosed()}'s posture again. The one caller is drawing furniture
     * and takes its key from {@see PlannerWeek::mondayOf()} anyway, so the two
     * unanswerable states are one answer: do not offer the editor.
     *
     * @param int $adminId
     * @param string $monday `Y-m-d`, and a Monday.
     * @return array<int, array{id: int, user_id: int, monday: string, position: int, title: string, held: bool}>|null
     *         Null only when the read itself could not be made.
     */
    public function intentionsKnown(int $adminId, string $monday): ?array
    {
        try {
            $monday = $this->assertMonday($monday);

            return array_values(array_map(
                fn (WeekIntention $row): array => $this->intentionFacts($row),
                $this->intentionRows($adminId, $monday)
            ));
        } catch (Throwable $e) {
            return null;
        }
    }

    /**
     * The device feed's window: every intention from the Monday of two days
     * before `$today`, as `{monday, position, title}`.
     *
     * ⚠️ `held` STAYS OFF THE WIRE, because nothing synced draws it. TWO DAYS
     * BACK because a device's own day can be two days either side of the
     * account's (zones span 26 hours): the current week, next week
     * ({@see PLAN_AHEAD_WEEKS}), and last week early in the account's week.
     * The caller names the day.
     *
     * @return array<int, array{monday: string, position: int, title: string}>
     */
    public function intentionsWire(int $adminId, string $today): array
    {
        $from = Carbon::createFromFormat('!Y-m-d', $today)->subDays(2)->format('Y-m-d');

        // access-checked: `WHERE user_id = ?` — see the class docblock.
        return WeekIntention::query()
            ->where('user_id', $adminId)
            ->where('monday', '>=', PlannerWeek::mondayOf($from, $from))
            ->orderBy('monday')
            ->orderBy('position')
            ->get()
            ->map(fn (WeekIntention $row): array => [
                'monday' => $row->monday->format('Y-m-d'),
                'position' => (int) $row->position,
                'title' => (string) $row->title,
            ])->all();
    }

    /**
     * The "What this week is for" editor's own sentences. Moved from
     * PlannerController so Home sends the same words as Plan.
     *
     * @return array<string, mixed>
     */
    public static function openWords(): array
    {
        return [
            'title' => __('app.week_open_title'),
            'lead' => __('app.week_open_lead'),
            'label' => self::numbered('app.week_open_label'),
            'moveUp' => self::numbered('app.week_open_move_up'),
            'moveDown' => self::numbered('app.week_open_move_down'),
            'placeholder' => __('app.week_open_placeholder'),
            'save' => __('Save'),
        ];
    }

    /**
     * @return array<string, string>
     */
    public static function closeWords(): array
    {
        return [
            'title' => __('app.week_close_title'),
            'lead' => __('app.week_close_lead'),
            'intentionsTitle' => __('app.week_close_intentions_title'),
            'daysTitle' => __('app.week_close_days_title'),
            'noteLabel' => __('app.week_close_note_label'),
            'notePlaceholder' => __('app.week_close_note_placeholder'),
            'confirm' => __('app.week_close_confirm'),
            'empty' => __('app.week_close_empty'),
        ];
    }

    /**
     * One already-numbered sentence per intention line.
     *
     * ⚠️ `MAX_INTENTIONS` IS READ, NOT TYPED. `plan-week-open.blade.php:99`
     * makes the same point about itself — the count is the service's answer,
     * and a literal here would be a second place to remember on the day it
     * moves.
     *
     * @param string $key A key carrying a `:n`.
     * @return array<int, string>
     */
    private static function numbered(string $key): array
    {
        $said = [];

        foreach (range(1, self::MAX_INTENTIONS) as $n) {
            $said[] = __($key, ['n' => $n]);
        }

        return $said;
    }

    /**
     * What this admin's close for a week says, or null if the week is open.
     *
     * @param int $adminId
     * @param string $monday `Y-m-d`, and a Monday.
     * @return array{id: int, user_id: int, monday: string, note: string|null, closed_at: string}|null
     *         Null when the week is not closed — and also when the table is not
     *         there yet, which is the young-table posture the class docblock
     *         states: a planner rendered mid-deploy draws itself untouched.
     */
    public function closeOf(int $adminId, string $monday): ?array
    {
        try {
            // access-checked: `WHERE user_id = ?` like every read of this
            // table — see the class docblock.
            $row = $this->rowFor($adminId, $this->assertMonday($monday));

            return $row === null ? null : $this->closeFacts($row);
        } catch (Throwable $e) {
            return null;
        }
    }

    /**
     * Whether this week is one the reader could still close.
     *
     * ⚠️ NOT `closeOf() === null`, AND THE DIFFERENCE IS THE WHOLE REASON THIS
     * EXISTS — {@see TaskDayCloseService::isUnclosed()}'s argument, one level
     * up. `closeOf()` answers null for two different worlds ("the week is open"
     * and "this instance has no ledger yet"), which is exactly right for a
     * drawer that draws nothing either way and exactly wrong for phase W3's
     * nudges. A dot on the Close-the-week button, or the home card's line about
     * last week, drawn on an instance whose migration has not landed would
     * point at a button whose every press is a 422. So a young table answers
     * FALSE here: no ledger, no nudge.
     *
     * ⚠️ AND A DATE THAT IS NOT A MONDAY IS FALSE TOO, not an exception. Both
     * callers are drawing furniture on a page whose subject is something else,
     * and both get their key from {@see PlannerWeek::mondayOf()} anyway.
     *
     * @param int $adminId
     * @param string $monday `Y-m-d`, and a Monday.
     * @return bool True only when the table is there, the date is a real
     *         Monday, and this admin has no row for it.
     */
    public function isUnclosed(int $adminId, string $monday): bool
    {
        try {
            // access-checked: `WHERE user_id = ?` like every read of this
            // table — see the class docblock.
            return $this->rowFor($adminId, $this->assertMonday($monday)) === null;
        } catch (Throwable $e) {
            return false;
        }
    }

    /**
     * How many weeks in a row this admin has closed, ending this week or last.
     *
     * ⚠️ LAST WEEK COUNTS, AND THAT IS THE WHOLE REASON THIS TAKES `$monday`
     * RATHER THAN ASKING THE CLOCK — {@see TaskDayCloseService::streakOf()}'s
     * "yesterday counts" one level up. The number is read in the drawer's head
     * at the moment somebody is deciding whether to close this week; a run that
     * read zero until they pressed the button would be telling them their
     * streak was over in order to persuade them it was not. A run that ended
     * the week before last is over.
     *
     * ⚠️ THE RULE IS NOT RE-IMPLEMENTED HERE. {@see TaskStreak::measure()} is
     * the product's single streak walk, and its "an unmet CURRENT bucket is
     * skipped once, and only once" is precisely the paragraph above — handed a
     * bucket map of `monday => 1`, a goal of one and {@see TaskStreak::STEP_WEEK}
     * so that stepping back from a Monday lands on the Monday before. The
     * day-close pair had to be pinned against each other by a test because it
     * kept a hand-written walk beside `measure()`; this class has one walk and
     * two bounds, so there is nothing to drift — {@see runsOf()} is the same
     * call over an unbounded read.
     *
     * ⚠️ NO GRACE, EVER. The daily goal streak may forgive days a reader who
     * works four days a week has bought themselves; the ritual IS the streak,
     * and `TaskStreak` itself notes that a "grace week" is not a thing anybody
     * asked for.
     *
     * ⚠️ THE LONGEST RUN `measure()` ALSO COMPUTES IS DISCARDED HERE, and it is
     * a real cost paid on purpose: the walk it does is bounded by the window
     * below, so it is at most a few hundred string steps on a read that would
     * otherwise need a second implementation of the arithmetic to avoid. Two
     * implementations is what the day-close pays a pinning test to keep honest.
     *
     * @param int $adminId
     * @param string $monday `Y-m-d`, and a Monday — the week the reader is
     *        standing in. Passed in rather than read here, because a run is a
     *        question about the calendar and not about now: {@see PlannerWeek}'s
     *        rule, and what lets a five-year streak be tested without waiting
     *        five years. NO READ IN THIS CLASS ASKS A CLOCK; the two writes do,
     *        {@see close()} to stamp `closed_at` and both of them through
     *        {@see assertWeekInReach()} to know which week "this one" is.
     * @return int Zero when there is no run ending this week or last — and zero
     *         when the table is not there yet, or `$monday` is not a Monday. A
     *         badge is never worth a 500.
     */
    public function streakOf(int $adminId, string $monday): int
    {
        try {
            $monday = $this->assertMonday($monday);

            return TaskStreak::measure(
                $this->closedMondays($adminId, $monday, self::STREAK_WINDOW),
                // One close makes a week closed. There is no target here and
                // nothing to be short of — the bucket either has its row or it
                // does not.
                1,
                $monday,
                TaskStreak::STEP_WEEK
            )['current'];
        } catch (Throwable $e) {
            return 0;
        }
    }

    /**
     * The run ending now and the longest run there has ever been.
     *
     * Phase W3's Stats figures, and the ONE read behind both of them.
     *
     * ⚠️ THE SAME WALK AS {@see streakOf()} OVER A WIDER READ, which is the
     * whole difference between them. They are hot and cold paths with different
     * bounds: `streakOf()` is read on every planner head and takes
     * {@see STREAK_WINDOW} rows for it, while this one is read once per Stats or
     * Home render and reads the WHOLE history unbounded, because "longest ever"
     * is a question about all of it. {@see TaskStatsReport::dailyCounts()} makes
     * the same argument for the same reason, and one row per CLOSED week puts a
     * lifetime under three thousand rows.
     *
     * ⚠️ ONE QUERY FOR TWO NUMBERS. The Stats page wants the current run for its
     * tile and the longest for the badge family; asking twice would be two reads
     * of one table for two halves of one answer.
     *
     * @param int $adminId
     * @param string $monday `Y-m-d`, and a Monday. Passed in for
     *        {@see streakOf()}'s reason: a run is a question about the calendar,
     *        not about now.
     * @return array{current: int, longest: int} Both nought when the table is
     *         not there yet, or `$monday` is not a Monday. A badge is never
     *         worth a 500 — and this one is read on the front page too.
     */
    public function runsOf(int $adminId, string $monday): array
    {
        try {
            $monday = $this->assertMonday($monday);

            $run = TaskStreak::measure(
                $this->closedMondays($adminId, $monday, null),
                1,
                $monday,
                TaskStreak::STEP_WEEK
            );

            return ['current' => $run['current'], 'longest' => $run['longest']];
        } catch (Throwable $e) {
            return ['current' => 0, 'longest' => 0];
        }
    }

    // ------------------------------------------------------------ internals

    /**
     * This admin's close row for one week, or null.
     *
     * ⚠️ `protected`, NOT `private`, AND ONLY SO THE RACE HAS A WAY IN —
     * {@see TaskDayCloseService::rowFor()}'s reason, verbatim. {@see close()}'s
     * `QueryException` branch is reachable through the public surface only by
     * two presses landing between this look and the insert, which no test can
     * arrange; a branch nothing can enter is a branch nobody notices rotting.
     * The test file overrides this to answer null once.
     *
     * @param int $adminId
     * @param string $monday `Y-m-d`, already asserted.
     * @return WeekClose|null
     */
    protected function rowFor(int $adminId, string $monday): ?WeekClose
    {
        // access-checked: `WHERE user_id = ?` — a week is only ever asked for
        // on behalf of the person who closed it.
        return WeekClose::query()
            ->where('user_id', $adminId)
            ->where('monday', $monday)
            ->first();
    }

    /**
     * This admin's intentions for one week, keyed by position.
     *
     * ⚠️ MODELS, NOT FACTS, because {@see putIntentions()} needs the rows
     * themselves to reuse — and keyed by position because that is what it
     * matches the new list against.
     *
     * ⚠️ `$lock` IS FOR THE WRITER ALONE, AND IT ONLY BITES ON MySQL.
     * `lockForUpdate()` compiles to nothing on SQLite, so the suite exercises
     * this path and proves none of the concurrency — the bargain
     * {@see TaskService::inGroupLock()} states in the same words. On MySQL it
     * is `SELECT … FOR UPDATE` over `(user_id, monday)`, which locks the rows
     * that are there AND the gap where new ones go, so two tabs saving one
     * Monday are serialised rather than racing. The READS below never pass it:
     * a drawer drawing a list has nothing to protect and would be taking a
     * write lock to look.
     *
     * @param int $adminId
     * @param string $monday `Y-m-d`, already asserted.
     * @param bool $lock Whether to hold the rows for the rest of the
     *        transaction. Meaningless — and pointless — outside one.
     * @return array<int, WeekIntention> position => row, ascending.
     */
    private function intentionRows(int $adminId, string $monday, bool $lock = false): array
    {
        $rows = [];

        // access-checked: `WHERE user_id = ?` — see the class docblock.
        $query = WeekIntention::query()
            ->where('user_id', $adminId)
            ->where('monday', $monday)
            ->orderBy('position');

        if ($lock) {
            $query->lockForUpdate();
        }

        $found = $query->get();

        foreach ($found as $row) {
            $rows[(int) $row->position] = $row;
        }

        return $rows;
    }

    /**
     * The closed weeks of this admin, as the bucket map {@see TaskStreak} wants.
     *
     * @param int $adminId
     * @param string $monday `Y-m-d`, already asserted — nothing above it is
     *        read, because a week above this one cannot be part of a run ending
     *        at it. ⚠️ IT IS NOT WHAT KEEPS THE UNBOUNDED WALK SHORT, and it
     *        used to claim to be: it clamps the TOP and the walk starts at the
     *        BOTTOM, so a single close far in the past cost
     *        `TaskStreak::longestRun()` a date shift per week from it to now, on
     *        a page Home renders. {@see assertWeekInReach()} is what stops such
     *        a row being written at all, in either direction.
     * @param int|null $window How many rows to read, most recent first, or null
     *        for the whole history.
     * @return array<string, int> `Y-m-d` Monday => 1.
     */
    private function closedMondays(int $adminId, string $monday, ?int $window): array
    {
        // access-checked: `WHERE user_id = ?` like every read of this table.
        // A plain string comparison against the raw column, never
        // `whereDate()` — the blocks-family rule.
        $query = WeekClose::query()
            ->where('user_id', $adminId)
            ->where('monday', '<=', $monday);

        if ($window === null) {
            $query->orderBy('monday');
        } else {
            $query->orderByDesc('monday')->limit($window);
        }

        return $query->pluck('monday')
            // `monday` carries a cast, so `pluck()` hands back Carbon
            // instances; TaskStreak buckets by `Y-m-d` string.
            ->mapWithKeys(static fn ($value): array => [
                ($value instanceof DateTimeInterface ? $value->format('Y-m-d') : (string) $value) => 1,
            ])
            ->all();
    }

    /**
     * Put the note on a close row that already exists, leaving `closed_at`
     * alone.
     *
     * @param WeekClose $row
     * @param string|null $note Already normalised.
     * @return WeekClose
     */
    private function rememberNote(WeekClose $row, ?string $note): WeekClose
    {
        $row->setAttribute('note', $note);
        $row->save();

        return $row;
    }

    /**
     * The one shape every caller gets back for a close.
     *
     * ⚠️ STRINGS, NOT CARBONS. Phase W2's drawer will put these straight into a
     * JSON response, and a Carbon serialised by the framework's own default
     * would hand a consumer east of UTC the week before.
     *
     * ⚠️ `closed_at` IS THE READER'S CLOCK, NOT STORAGE — `inReaderZone()`,
     * KEEPING THE 'Y-m-d H:i:s' SHAPE EXACTLY, the same fix and the same
     * reason as {@see \App\Services\TaskDayCloseService::facts()}. Every
     * caller of this class answers the one admin the row belongs to (`WHERE
     * user_id = ?`), so `auth()->id()` resolves to exactly the right reader
     * there.
     *
     * ⚠️ NO GUARD HERE ANY MORE — the identical fix, for the identical
     * reason, as {@see \App\Services\TaskDayCloseService::facts()}'s own
     * note: the guard {@see \SentientOS\Tests\Unit\Tasks\TaskWeekCloseServiceTest}'s
     * bare `Illuminate\Container\Container` construction needs belongs to
     * `auth()->id()` itself, one call, in
     * {@see \App\Support\Formatter::readerTimezone()} — not to every caller
     * of `inReaderZone()` wrapping it in its own `catch (Throwable)`.
     * See AGENTS.md and dev-docs/2026-09-02-pijuapp-time-zones.md.
     *
     * @param WeekClose $row
     * @return array{id: int, user_id: int, monday: string, note: string|null, closed_at: string}
     */
    private function closeFacts(WeekClose $row): array
    {
        return [
            'id' => (int) $row->id,
            'user_id' => (int) $row->user_id,
            'monday' => $row->monday->format('Y-m-d'),
            'note' => $row->note === null ? null : (string) $row->note,
            'closed_at' => inReaderZone($row->closed_at, 'Y-m-d H:i:s'),
        ];
    }

    /**
     * The one shape every caller gets back for an intention.
     *
     * ⚠️ NO `created_at` / `updated_at` IN IT, though the row keeps both. They
     * are there so the table can answer when a week's plan was written and last
     * touched; nothing the drawer draws is built from them, and a timestamp in
     * a response is a timestamp some view will eventually print in the wrong
     * zone.
     *
     * @param WeekIntention $row
     * @return array{id: int, user_id: int, monday: string, position: int, title: string, held: bool}
     */
    private function intentionFacts(WeekIntention $row): array
    {
        return [
            'id' => (int) $row->id,
            'user_id' => (int) $row->user_id,
            'monday' => $row->monday->format('Y-m-d'),
            'position' => (int) $row->position,
            'title' => (string) $row->title,
            'held' => (bool) $row->held,
        ];
    }

    /**
     * The reader's line, trimmed and capped — or null when they wrote nothing.
     *
     * @param string|null $note
     * @return string|null
     */
    private function normaliseNote(?string $note): ?string
    {
        if ($note === null) {
            return null;
        }

        $note = trim($note);

        if ($note === '') {
            return null;
        }

        // ⚠️ `mb_substr`, AND THEN TRIMMED AGAIN. Cutting by bytes would split
        // a multi-byte character and store an invalid sequence, and cutting
        // mid-sentence tends to leave the space that was about to be a word.
        return rtrim(mb_substr($note, 0, self::NOTE_MAX));
    }

    /**
     * The week's sentences: trimmed, cut to fit, blanks dropped, at most five.
     *
     * ⚠️ BLANKS GO BEFORE THE CAP, so an empty box in the middle of the five
     * never spends one of the slots the reader can see.
     *
     * @param array<int, string> $titles
     * @return array<int, string> A list, re-indexed from nought — position is
     *         the index plus one and is assigned by the caller.
     */
    private function normaliseTitles(array $titles): array
    {
        $kept = [];

        foreach ($titles as $title) {
            if (!is_string($title)) {
                continue;
            }

            $title = trim($title);

            if ($title === '') {
                continue;
            }

            // `mb_substr` then `rtrim`, {@see normaliseNote()}'s reasoning.
            $kept[] = rtrim(mb_substr($title, 0, self::TITLE_MAX));

            if (count($kept) === self::MAX_INTENTIONS) {
                break;
            }
        }

        return $kept;
    }

    /**
     * @param string $monday
     * @return string The same `Y-m-d`, proven real and proven a Monday.
     * @throws InvalidArgumentException
     */
    private function assertMonday(string $monday): string
    {
        // ⚠️ ROUND-TRIP, {@see TaskDayCloseService::assertDay()}'s rule.
        // `2026-02-30` parses in PHP and comes back as 2 March; formatting the
        // parsed value and comparing it against the input is what catches that.
        // `!` pins every field the format does not name to zero, so a stray
        // time cannot ride along.
        $parsed = DateTimeImmutable::createFromFormat('!Y-m-d', $monday, new DateTimeZone('UTC'));

        // ⚠️ AND THEN THE DAY OF THE WEEK, which is the check this class adds.
        // ISO-8601 numbering: Monday is 1, the same arithmetic
        // {@see PlannerWeek::mondayOf()} steps back with. One refusal covers
        // both failures because they are one mistake from the caller's side —
        // the key of a week is the Monday it starts on, or it is not a key.
        if ($parsed === false || $parsed->format('Y-m-d') !== $monday || $parsed->format('N') !== '1') {
            throw new InvalidArgumentException(__('app.week_close_err_monday'));
        }

        return $monday;
    }

    /**
     * Refuse a week too far from the one the clock is standing in.
     *
     * ⚠️ IT IS A COST FIX BEFORE IT IS A RULE, and the cost is real rather than
     * theoretical. {@see closedMondays()} clamps the TOP of its read and not the
     * bottom, and {@see TaskStreak::longestRun()} walks week by week from the
     * earliest row it is given — so one hand-made close at `monday=1900-01-01`
     * makes every later {@see runsOf()} do about six and a half thousand date
     * shifts, on the Stats page AND on the front page, for one reader, for ever.
     * Clamping the READ instead would have been the cheaper edit and the wrong
     * one: it would quietly redefine "the longest run there has ever been" as
     * "the longest run in the last five years", which is the badge's whole
     * subject. So the row is refused where it is written, and the read is left
     * saying what it says.
     *
     * ⚠️ THE FLOOR IS {@see STREAK_WINDOW}, REUSED RATHER THAN CHOSEN. A close
     * older than the window is a row `streakOf()` already cannot see and
     * `runsOf()` can only pay for — five years of never missing a week is the
     * bound this class already lives by, and a second number here would be a
     * second answer to "how far back does this ledger reach".
     *
     * ⚠️ AND THE CEILING IS THE CALLER'S, because the two writes mean different
     * things by the future. A plan may be written for the week ahead
     * ({@see PLAN_AHEAD_WEEKS}); a close may not be written for a week that has
     * not begun, so {@see close()} passes nought.
     *
     * ⚠️ ONE SENTENCE FOR BOTH DIRECTIONS, {@see assertMonday()}'s bargain: too
     * far back and too far ahead are one mistake from the caller's side — a week
     * this planner is not about — and two refusals would be two ways of saying
     * the same no.
     *
     * ⚠️ THIS IS THE SECOND CLOCK READ IN THE CLASS, and the class docblock's
     * "a run is a question about the calendar, not about now" is untouched by
     * it: the READS still take their week from the caller. A WRITE is about now
     * by definition — whether a week may be closed depends on whether it has
     * happened — so the two writes ask, and nothing else does.
     *
     * @param string $monday `Y-m-d`, already proven a Monday.
     * @param int $weeksAhead How many whole weeks past the current one are
     *        still in reach. Nought means "this week at the latest".
     * @param int $adminId Whose today decides which week is the current one.
     * @param int $slackDays Days the CEILING's today is moved forward by; the
     *        floor stays on the account's own today.
     * @return void
     * @throws InvalidArgumentException When the week is out of reach.
     */
    private function assertWeekInReach(string $monday, int $weeksAhead, int $adminId, int $slackDays = 0): void
    {
        // ⚠️ WHICH WEEK "THIS ONE" IS DEPENDS ON WHERE THE READER IS. A Sunday
        // night in Rome is still Sunday afternoon further west, and the whole
        // rule below is about what a reader may reckon with TODAY. Clock
        // answers with the org's timezone for everybody, so nothing changes
        // here — but the question is now asked of somebody who could answer
        // differently.
        $today = $this->todayFor($adminId);
        // The product's own arithmetic, never `startOfWeek()`: that one's first
        // day is a setting, and this class answers nought to anything that is
        // not a Monday.
        $current = Carbon::createFromFormat('!Y-m-d', PlannerWeek::mondayOf($today, $today));

        $floor = $current->copy()->subWeeks(self::STREAK_WINDOW)->format('Y-m-d');
        $ahead = Carbon::createFromFormat('!Y-m-d', $today)->addDays($slackDays)->format('Y-m-d');
        $ceiling = Carbon::createFromFormat('!Y-m-d', PlannerWeek::mondayOf($ahead, $ahead))
            ->addWeeks(max(0, $weeksAhead))->format('Y-m-d');

        // `Y-m-d` compares chronologically as a string — the same property
        // every other comparison in this class leans on.
        if ($monday < $floor || $monday > $ceiling) {
            throw new InvalidArgumentException(__('app.week_close_err_window'));
        }
    }
}
