<?php

/**
 * Personal habits — the `/habits` screen and its writes.
 *
 * ⚠️ ONE READER, ALWAYS THE SESSION'S. There is deliberately no user id in the
 * path and none in the query: this is a personal page, the same posture
 * {@see StatsController} and Focus take. Category C tables; every query is
 * `WHERE user_id = ?` inside {@see \App\Services\HabitService}.
 *
 * ⚠️ AND IT IS NOT `,edit`-GATED. Checking in is the reader's own day, and a
 * view-only admin who keeps a streak has as much right to it as anybody.
 *
 * @package App\Http\Controllers
 */

namespace App\Http\Controllers;

use App\Http\Controllers\Controller;
use App\Http\Controllers\Concerns\RendersAppScreen;
use App\Http\Controllers\Concerns\ResolvesTaskAccess;
use App\Models\HabitRewardEntry;
use App\Services\HabitPreferences;
use App\Services\HabitService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Inertia\Response as InertiaResponse;
use Symfony\Component\HttpKernel\Exception\NotFoundHttpException;

class HabitsController extends Controller
{
    use RendersAppScreen;
    use ResolvesTaskAccess;

    /**
     * GET /habits
     *
     * ⚠️ `forScreen()` BUILDS EVERY NUMBER; THIS METHOD BUILDS EVERY WORD THAT
     * IS NOT ABOUT A NUMBER — the same split Stats keeps. `labels` is a flat
     * map, every value already `__()`'d, so `HabitsView` prints strings and
     * asks no lang key of its own.
     *
     * @param Request $request
     * @param HabitService $habits
     * @return InertiaResponse
     */
    public function show(Request $request, HabitService $habits, HabitPreferences $preferences): InertiaResponse|RedirectResponse
    {
        if (!$preferences->enabled($this->adminId())) {
            return redirect()->route('app.mine');
        }

        return $this->appScreen($request, 'App/Habits', __('app.habits'), $habits->forScreen($this->adminId()) + [
            'labels' => self::labels(),
        ]);
    }

    /**
     * POST /habits
     *
     * ⚠️ TWO ANSWERS, DECIDED BY THE CALLER. The React screen posts with
     * `Accept: application/json` and reads `{ success: true }`; a plain form
     * POST (no JS) redirects back to the page.
     *
     * @param Request $request
     * @param HabitService $habits
     * @return RedirectResponse|JsonResponse
     */
    public function store(Request $request, HabitService $habits): RedirectResponse|JsonResponse
    {
        $data = $this->validated($request);
        $habit = $habits->create($this->adminId(), $data);

        if ($this->wantsJson($request)) {
            return response()->json([
                'success' => true,
                'habit_id' => (int) $habit->id,
            ]);
        }

        return redirect()->route('app.habits');
    }

    /**
     * POST /habits/{habit}
     *
     * @param Request $request
     * @param HabitService $habits
     * @param int $habit
     * @return RedirectResponse|JsonResponse
     */
    public function update(Request $request, HabitService $habits, int $habit): RedirectResponse|JsonResponse
    {
        $owned = $habits->findOwned($this->adminId(), $habit);

        if ($owned === null) {
            throw new NotFoundHttpException();
        }

        $habits->update($owned, $this->validated($request));

        if ($this->wantsJson($request)) {
            return response()->json(['success' => true, 'habit_id' => $habit]);
        }

        return redirect()->route('app.habits');
    }

    /**
     * POST /habits/{habit}/archive
     *
     * @param Request $request
     * @param HabitService $habits
     * @param int $habit
     * @return RedirectResponse|JsonResponse
     */
    public function archive(Request $request, HabitService $habits, int $habit): RedirectResponse|JsonResponse
    {
        $owned = $habits->findOwned($this->adminId(), $habit);

        if ($owned === null) {
            throw new NotFoundHttpException();
        }

        $habits->archive($owned);

        if ($this->wantsJson($request)) {
            return response()->json(['success' => true, 'habit_id' => $habit]);
        }

        return redirect()->route('app.habits');
    }

    /**
     * POST /habits/{habit}/checkin — today only; returns the status payload.
     *
     * ⚠️ JSON ALWAYS. The week strip toggles via `write.ts`'s `post()`, which
     * reads `success === true` and the status fields; a redirect would blank
     * the page over a check-in that landed.
     *
     * @param Request $request
     * @param HabitService $habits
     * @param int $habit
     * @return JsonResponse
     */
    public function checkin(Request $request, HabitService $habits, int $habit): JsonResponse
    {
        $owned = $habits->findOwned($this->adminId(), $habit);

        if ($owned === null) {
            throw new NotFoundHttpException();
        }

        $validated = $request->validate([
            'amount' => ['sometimes', 'nullable', 'integer', 'min:0', 'max:1000000'],
            'note' => ['sometimes', 'nullable', 'string', 'max:2000'],
        ]);

        $amount = array_key_exists('amount', $validated) ? (int) $validated['amount'] : null;
        $note = array_key_exists('note', $validated) ? $validated['note'] : null;

        return response()->json(['success' => true] + $habits->checkIn($owned, $amount, $note));
    }

    /**
     * POST /habits/{habit}/uncheck — remove today's check-in.
     *
     * @param Request $request
     * @param HabitService $habits
     * @param int $habit
     * @return JsonResponse
     */
    public function uncheck(Request $request, HabitService $habits, int $habit): JsonResponse
    {
        unset($request);

        $owned = $habits->findOwned($this->adminId(), $habit);

        if ($owned === null) {
            throw new NotFoundHttpException();
        }

        return response()->json(['success' => true] + $habits->uncheck($owned));
    }

    /**
     * POST /habits/{habit}/note — set the note for today, or for any PAST
     * day that already has a check-in row, via the optional `day` field.
     *
     * ⚠️ `success` IS DERIVED, NEVER HARDCODED. A note with no check-in for
     * the target day (today when `day` is omitted) is discarded by
     * {@see HabitService::setNote()} — `saved` reports that, and the
     * frontend reuses `app.habits_save_failed` rather than a new lang key or
     * status code. A future `day` is refused the same way, before any row is
     * touched.
     *
     * @param Request $request
     * @param HabitService $habits
     * @param int $habit
     * @return JsonResponse
     */
    public function note(Request $request, HabitService $habits, int $habit): JsonResponse
    {
        $owned = $habits->findOwned($this->adminId(), $habit);

        if ($owned === null) {
            throw new NotFoundHttpException();
        }

        $validated = $request->validate([
            'note' => ['nullable', 'string', 'max:2000'],
            'day' => ['nullable', 'date_format:Y-m-d'],
        ]);

        $day = array_key_exists('day', $validated) && is_string($validated['day'])
            ? $validated['day']
            : null;

        $result = $habits->setNote($owned, $validated['note'] ?? null, $day);
        $saved = (bool) $result['saved'];
        unset($result['saved']);

        return response()->json(['success' => $saved] + $result);
    }

    /**
     * POST /habits/{habit}/skip — skip today without a miss debit.
     */
    public function skip(Request $request, HabitService $habits, int $habit): JsonResponse
    {
        unset($request);

        $owned = $habits->findOwned($this->adminId(), $habit);

        if ($owned === null) {
            throw new NotFoundHttpException();
        }

        return response()->json(['success' => true] + $habits->skip($owned));
    }

    /**
     * POST /habits/{habit}/pause — pause until a date, or resume when null.
     */
    public function pause(Request $request, HabitService $habits, int $habit): JsonResponse|RedirectResponse
    {
        $owned = $habits->findOwned($this->adminId(), $habit);

        if ($owned === null) {
            throw new NotFoundHttpException();
        }

        $validated = $request->validate([
            'paused_until' => ['nullable', 'date_format:Y-m-d'],
        ]);

        $until = isset($validated['paused_until']) && is_string($validated['paused_until'])
            ? $validated['paused_until']
            : null;

        $updated = $habits->setPause($owned, $until);

        if ($this->wantsJson($request)) {
            return response()->json([
                'success' => true,
                'habit_id' => $habit,
                'pausedUntil' => $updated->paused_until?->format('Y-m-d'),
            ]);
        }

        return redirect()->route('app.habits');
    }

    /**
     * POST /habits/{habit}/restore — un-archive a habit.
     */
    public function restore(Request $request, HabitService $habits, int $habit): JsonResponse|RedirectResponse
    {
        $owned = $habits->findOwned($this->adminId(), $habit, true);

        if ($owned === null || $owned->archived_at === null) {
            throw new NotFoundHttpException();
        }

        $habits->restore($owned);

        if ($this->wantsJson($request)) {
            return response()->json(['success' => true, 'habit_id' => $habit]);
        }

        return redirect()->route('app.habits');
    }

    /**
     * POST /habits/reorder — rewrite position for active habits.
     */
    public function reorder(Request $request, HabitService $habits): JsonResponse|RedirectResponse
    {
        $validated = $request->validate([
            'habit_ids' => ['required', 'array', 'min:1'],
            'habit_ids.*' => ['integer', 'min:1'],
        ]);

        $habits->reorder($this->adminId(), array_map('intval', $validated['habit_ids']));

        if ($this->wantsJson($request)) {
            return response()->json(['success' => true]);
        }

        return redirect()->route('app.habits');
    }

    /**
     * GET /api/v1/habits/diary?before=Y-m-d — the diary a device's feed does
     * not carry: {@see HabitService::diaryWindow()}, one window per call. The
     * reader's own habits only (`WHERE user_id`); habits are orgless, so no
     * workspace is acted in.
     */
    public function diary(Request $request, HabitService $habits): JsonResponse
    {
        $validated = $request->validate(['before' => ['nullable', 'date_format:Y-m-d']]);

        return response()->json($habits->diaryWindow($this->adminId(), $validated['before'] ?? null));
    }

    /**
     * GET /api/v1/habits/ledger — the web's reward ledger, settled first as a
     * `/habits` page view settles, and the stock quote catalogue beside it.
     */
    public function ledger(HabitService $habits): JsonResponse
    {
        $habits->settleAll($this->adminId());

        return response()->json([
            'ledger' => $habits->ledgerForUser($this->adminId()),
            'quoteCatalogue' => \App\Support\Habits\StockQuotes::catalogue(),
        ]);
    }

    /**
     * Every sentence on the screen that is not built from a count or a day.
     *
     * @return array<string, string|list<string>>
     */
    /**
     * ⚠️ PUBLIC AND STATIC FOR ONE MORE READER: `scripts/build-shared-ui.php`
     * projects this map per locale into `packages/ui/generated/habits.ts`, so
     * the phone's Habits tab prints the web's own words offline.
     */
    public static function labels(): array
    {
        return [
            'dateline' => __('app.habits_dateline'),
            'empty' => __('app.habits_empty'),
            'emptyHint' => __('app.habits_empty_hint'),
            'new' => __('app.habits_new'),
            'edit' => __('app.habits_edit'),
            'archive' => __('app.habits_archive'),
            'title' => __('app.habits_title'),
            'frequency' => __('app.habits_frequency'),
            'frequencyDaily' => __('app.habits_frequency_daily'),
            'frequencyWeekly' => __('app.habits_frequency_weekly'),
            'frequencyInterval' => __('app.habits_frequency_interval'),
            'schedule' => __('app.habits_schedule'),
            'timesPerWeek' => __('app.habits_times_per_week'),
            'everyDays' => __('app.habits_every_days'),
            'goal' => __('app.habits_goal'),
            'goalBinary' => __('app.habits_goal_binary'),
            'goalCount' => __('app.habits_goal_count'),
            'goalTarget' => __('app.habits_goal_target'),
            'goalUnit' => __('app.habits_goal_unit'),
            'checkMode' => __('app.habits_check_mode'),
            'checkAuto' => __('app.habits_check_auto'),
            'checkManual' => __('app.habits_check_manual'),
            'checkCompleteAll' => __('app.habits_check_complete_all'),
            'duration' => __('app.habits_duration'),
            'durationForever' => __('app.habits_duration_forever'),
            'durationCustom' => __('app.habits_duration_custom'),
            'endsOn' => __('app.habits_ends_on'),
            'reminders' => __('app.habits_reminders'),
            'remindersAdd' => __('app.habits_reminders_add'),
            'remindersHint' => __('app.habits_reminders_hint'),
            'note' => __('app.habits_note'),
            'noteSave' => __('app.habits_note_save'),
            'amountPrompt' => __('app.habits_amount_prompt'),
            'reward' => __('app.habits_reward'),
            'rewardHint' => __('app.habits_reward_hint'),
            'rewardUnit' => __('app.habits_reward_unit'),
            'rewardAim' => __('app.habits_reward_aim'),
            'rewardTarget' => __('app.habits_reward_target'),
            'streak' => __('app.habits_streak'),
            'checkIn' => __('app.habits_check_in'),
            'uncheck' => __('app.habits_uncheck'),
            'amountSave' => __('app.habits_amount_save'),
            'save' => __('app.habits_save'),
            'cancel' => __('app.habits_cancel'),
            'saveFailed' => __('app.habits_save_failed'),
            'skip' => __('app.habits_skip'),
            'skipAlreadyKept' => __('app.habits_skip_already_kept'),
            'pause' => __('app.habits_pause'),
            'pauseUntil' => __('app.habits_pause_until'),
            'resume' => __('app.habits_resume'),
            'pausedUntil' => __('app.habits_paused_until'),
            'restore' => __('app.habits_restore'),
            'archived' => __('app.habits_archived'),
            'reorderUp' => __('app.habits_reorder_up'),
            'reorderDown' => __('app.habits_reorder_down'),
            'colour' => __('app.habits_colour'),
            'ledger' => __('app.habits_ledger'),
            'ledgerEmpty' => __('app.habits_ledger_empty'),
            'quotes' => __('app.habits_quotes'),
            'quotesHint' => __('app.habits_quotes_hint'),
            'quotesAddStock' => __('app.habits_quotes_add_stock'),
            'quotesAddCustom' => __('app.habits_quotes_add_custom'),
            'quotesCustomPlaceholder' => __('app.habits_quotes_custom_placeholder'),
            'quotesAnother' => __('app.habits_quotes_another'),
            'diary' => __('app.habits_diary'),
            'diaryEmpty' => __('app.habits_diary_empty'),
            'diaryOpen' => __('app.habits_diary_open'),
            'diaryBack' => __('app.habits_diary_back'),
            'month' => __('app.habits_month'),
            'diaryKept' => __('app.habits_diary_kept'),
            'diarySkipped' => __('app.habits_diary_skipped'),
            'quoteOn' => __('app.habits_quote_on'),
            'quoteOff' => __('app.habits_quote_off'),
            'noteModalTitle' => __('app.habits_note_modal_title'),
            'noteModalSave' => __('app.habits_note_modal_save'),
            'noteModalLater' => __('app.habits_note_modal_later'),
            'noteAdd' => __('app.habits_note_add'),
            'noteEdit' => __('app.habits_note_edit'),
            'noteNeedsCheckIn' => __('app.habits_note_needs_checkin'),
            'diaryEdit' => __('app.habits_diary_edit'),
            'noteDayHeading' => __('app.habits_note_day_heading'),
            'noteDayRefused' => __('app.habits_note_day_refused'),
            'noteDelete' => __('app.habits_note_delete'),
            'noteDeleted' => __('app.habits_note_deleted'),
            'noteUndo' => __('app.habits_note_undo'),
            'rowMenu' => __('app.habits_row_menu'),
            'pauseUntilAction' => __('app.habits_pause_until_action'),
            'todaySummary' => __('app.habits_today_summary'),
            'ledgerReasons' => [
                HabitRewardEntry::REASON_KEPT => __('app.habits_ledger_reason_kept'),
                HabitRewardEntry::REASON_MISS => __('app.habits_ledger_reason_miss'),
                HabitRewardEntry::REASON_STREAK_7 => __('app.habits_ledger_reason_streak_7'),
                HabitRewardEntry::REASON_STREAK_30 => __('app.habits_ledger_reason_streak_30'),
                HabitRewardEntry::REASON_STREAK_100 => __('app.habits_ledger_reason_streak_100'),
                HabitRewardEntry::REASON_PERFECT_WEEK => __('app.habits_ledger_reason_perfect_week'),
                HabitRewardEntry::REASON_COMEBACK => __('app.habits_ledger_reason_comeback'),
                HabitRewardEntry::REASON_NOTE => __('app.habits_ledger_reason_note'),
            ],
            'weekdays' => [
                __('app.habits_weekday_1'),
                __('app.habits_weekday_2'),
                __('app.habits_weekday_3'),
                __('app.habits_weekday_4'),
                __('app.habits_weekday_5'),
                __('app.habits_weekday_6'),
                __('app.habits_weekday_7'),
            ],
        ];
    }

    /**
     * @return array<string, mixed>
     */
    private function validated(Request $request): array
    {
        return HabitService::input($request->validate(HabitService::rules()));
    }

    private function wantsJson(Request $request): bool
    {
        return $request->expectsJson() || $request->ajax();
    }
}
