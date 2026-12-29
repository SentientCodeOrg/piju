<?php

namespace App\Services;

use App\Contracts\HostClock;
use App\Models\Habit;
use App\Models\HabitCheckin;
use App\Models\HabitQuote;
use App\Models\HabitRewardEntry;
use App\Support\Habits\StockQuotes;
use Illuminate\Database\UniqueConstraintViolationException;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\Rule;

/**
 * Personal habits — create, check in, settle Reward-mode misses, screen props.
 *
 * Category C: every query is `WHERE user_id = ?`. Settle-on-read inserts miss
 * debits for past expected days (or closed weeks) without a met goal; today
 * and the current ISO week never settle.
 *
 * ⚠️ THIS SERVICE DOES NOT CHECK OWNERSHIP, AND IT IS AUTH-AGNOSTIC ON PURPOSE
 * — it takes the habit's own `user_id` as the subject of every query and never
 * asks who is signed in, so there is no actor here to compare a habit against.
 * (The reminder command does not come through here at all: `SendHabitReminders`
 * uses `HabitReminderService`.) Every
 * `Habit` that reaches a method on this class MUST already have been resolved
 * through `HabitsController::findOwned($this->adminId(), $id)`, which 404s a
 * habit belonging to somebody else. A NEW ENTRY POINT — another controller, a
 * console command, a queued job — INHERITS NO PROTECTION AND MUST DO THE SAME.
 *
 * There used to be a private `assertOwner()` called from eight of these
 * methods. Its body was `unset($habit);` — it enforced nothing, while making
 * all eight call sites read as guarded. It was removed rather than left as a
 * gate that does not gate; the real gate is named above.
 *
 * @package App\Services
 */
final class HabitService
{
    private const MONTH_SPAN_DAYS = 42;

    public function __construct(
        private readonly HostClock $clock,
        private readonly HabitPreferences $preferences,
    ) {}

    /**
     * A habit's form fields, as `POST /habits` and `/habits/{habit}` validate
     * them — and `habit.create` / `habit.update`, which queue the same form.
     *
     * @return array<string, mixed>
     */
    public static function rules(): array
    {
        return [
            'title' => ['required', 'string', 'max:200'],
            'frequency' => ['sometimes', Rule::in([
                Habit::FREQUENCY_DAILY,
                Habit::FREQUENCY_WEEKLY,
                Habit::FREQUENCY_INTERVAL,
            ])],
            'schedule' => ['sometimes', 'array'],
            'schedule.days' => ['sometimes', 'array'],
            'schedule.days.*' => ['integer', 'between:1,7'],
            'schedule.times_per_week' => ['sometimes', 'integer', 'between:1,7'],
            'schedule.every' => ['sometimes', 'integer', 'min:1', 'max:365'],
            'goal_kind' => ['sometimes', Rule::in([Habit::GOAL_BINARY, Habit::GOAL_COUNT])],
            'goal_target' => ['nullable', 'integer', 'min:1', 'max:1000000'],
            'goal_unit_name' => ['nullable', 'string', 'max:64'],
            'check_mode' => ['sometimes', Rule::in([
                Habit::CHECK_AUTO,
                Habit::CHECK_MANUAL,
                Habit::CHECK_COMPLETE_ALL,
            ])],
            'duration_kind' => ['sometimes', Rule::in([
                Habit::DURATION_FOREVER,
                Habit::DURATION_DAYS,
                Habit::DURATION_CUSTOM,
            ])],
            'duration_days' => ['nullable', 'integer', 'min:1', 'max:3650'],
            'starts_on' => ['sometimes', 'nullable', 'date_format:Y-m-d'],
            'ends_on' => ['sometimes', 'nullable', 'date_format:Y-m-d'],
            'reminders' => ['sometimes', 'array', 'max:5'],
            'reminders.*' => ['string', 'regex:/^\d{2}:\d{2}$/'],
            'color' => ['nullable', 'string', 'max:32'],
            'reward_enabled' => ['sometimes', 'boolean'],
            'reward_unit' => ['sometimes', 'integer', 'min:1', 'max:10000'],
            'reward_aim' => ['nullable', 'string', 'max:200'],
            'reward_target' => ['nullable', 'integer', 'min:1', 'max:1000000'],
            'quotes' => ['sometimes', 'array', 'max:50'],
            'quotes.*.source' => ['required_with:quotes', Rule::in(['stock', 'custom'])],
            'quotes.*.stock_key' => ['nullable', 'string', 'max:64'],
            'quotes.*.body' => ['nullable', 'string', 'max:500'],
            'quotes.*.enabled' => ['sometimes', 'boolean'],
        ];
    }

    /**
     * The validated fields {@see rules()} answered, as {@see create()} and
     * {@see update()} take them: only what was sent, so an update leaves the
     * rest alone.
     *
     * @param array<string, mixed> $validated
     * @return array<string, mixed>
     */
    public static function input(array $validated): array
    {
        $data = array_key_exists('title', $validated) ? ['title' => (string) $validated['title']] : [];

        foreach ([
            'frequency',
            'schedule',
            'goal_kind',
            'goal_target',
            'goal_unit_name',
            'check_mode',
            'duration_kind',
            'duration_days',
            'starts_on',
            'ends_on',
            'reminders',
            'color',
            'reward_aim',
            'reward_target',
        ] as $key) {
            if (array_key_exists($key, $validated)) {
                $data[$key] = $validated[$key];
            }
        }

        if (array_key_exists('reward_enabled', $validated)) {
            $data['reward_enabled'] = (bool) $validated['reward_enabled'];
        }

        if (array_key_exists('reward_unit', $validated)) {
            $data['reward_unit'] = (int) $validated['reward_unit'];
        }

        if (array_key_exists('quotes', $validated)) {
            $data['quotes'] = $validated['quotes'];
        }

        return $data;
    }

    /**
     * Props for the `/habits` Inertia screen.
     *
     * ⚠️ `$settle = false` IS A READ THAT WRITES NOTHING: it skips the reward
     * ledger's settling and the archiving of ended habits (the MCP `list_habits`).
     *
     * @return array<string, mixed>
     */
    public function forScreen(int $userId, bool $settle = true): array
    {
        if ($settle) {
            $this->settleAll($userId);
            $this->archiveEnded($userId);
        }

        $prefs = $this->preferences->forUser($userId);
        $currency = $prefs['reward_currency'];
        $today = $this->today($userId);
        $habits = Habit::query()
            ->where('user_id', $userId)
            ->whereNull('archived_at')
            ->orderBy('position')
            ->orderBy('id')
            ->get();

        $habitIds = $habits->pluck('id')->all();
        $monthFrom = Carbon::createFromFormat('Y-m-d', $today)->subDays(self::MONTH_SPAN_DAYS)->format('Y-m-d');

        $streakFrom = $today;
        foreach ($habits as $habit) {
            $start = $this->startsOn($habit, $userId);
            if ($start < $streakFrom) {
                $streakFrom = $start;
            }
        }

        $checkins = $habitIds === []
            ? collect()
            : HabitCheckin::query()
                ->where('user_id', $userId)
                ->whereIn('habit_id', $habitIds)
                ->where('day', '>=', $streakFrom)
                ->where('day', '<=', $today)
                ->get()
                ->groupBy('habit_id');

        $entries = $habitIds === []
            ? collect()
            : HabitRewardEntry::query()
                ->where('user_id', $userId)
                ->whereIn('habit_id', $habitIds)
                ->get()
                ->groupBy('habit_id');

        $quotesByHabit = $habitIds === []
            ? collect()
            : HabitQuote::query()
                ->where('user_id', $userId)
                ->whereIn('habit_id', $habitIds)
                ->orderBy('position')
                ->orderBy('id')
                ->get()
                ->groupBy('habit_id');

        $diaryByHabit = $this->diaryNotesByHabit($userId, $habitIds);

        $weekDays = $this->weekStrip($today);
        $rows = [];

        foreach ($habits as $habit) {
            $byDay = [];
            foreach ($checkins->get($habit->id, collect()) as $row) {
                $key = $row->day->format('Y-m-d');
                $byDay[$key] = $row;
            }

            $startsOn = $this->startsOn($habit, $userId);
            $endsOn = $this->endsOn($habit);
            $frequency = $habit->frequency ?: Habit::FREQUENCY_DAILY;
            $schedule = $habit->schedule ?? HabitSchedule::daily();

            $met = [];
            $bridged = [];
            foreach ($byDay as $day => $row) {
                if ($row->skipped) {
                    $bridged[$day] = true;
                } elseif ($this->isMet($habit, (int) $row->amount)) {
                    $met[$day] = true;
                }
            }

            $streak = $this->streakFor($habit, $met, $startsOn, $endsOn, $today, $bridged);

            $monthExpected = $this->filterExpectedDays(
                $habit,
                HabitSchedule::expectedBetween(
                    $frequency,
                    $schedule,
                    max($monthFrom, $startsOn),
                    $today,
                    $startsOn,
                    $endsOn,
                ),
                $startsOn,
                $endsOn,
            );

            $ledger = [];
            foreach ($entries->get($habit->id, collect()) as $entry) {
                $ledger[] = [
                    'kind' => $entry->kind,
                    'amount' => (int) $entry->amount,
                ];
            }
            $balance = HabitReward::balance($ledger);

            $week = [];
            foreach ($weekDays as $day) {
                $expectedDay = $this->isExpected($habit, $day, $startsOn, $endsOn);
                $row = $byDay[$day] ?? null;
                $skipped = $row !== null && (bool) $row->skipped;
                $amount = $skipped ? 0 : ($row !== null ? (int) $row->amount : 0);
                $dayMet = $row !== null && !$skipped && $this->isMet($habit, (int) $row->amount);
                $week[] = [
                    'day' => $day,
                    'expected' => $expectedDay,
                    'kept' => $dayMet,
                    'met' => $dayMet,
                    'amount' => $amount,
                    'skipped' => $skipped,
                    'note' => $row?->note,
                    'isToday' => $day === $today,
                    'canToggle' => $day === $today && ($expectedDay || $skipped),
                ];
            }

            $month = [];
            foreach ($monthExpected as $day) {
                $row = $byDay[$day] ?? null;
                $amount = $row !== null ? (int) $row->amount : 0;
                $dayMet = $row !== null && $this->isMet($habit, $amount);
                $month[] = [
                    'day' => $day,
                    'kept' => $dayMet,
                    'met' => $dayMet,
                    'amount' => $amount,
                    'skipped' => $row !== null && (bool) $row->skipped,
                    'isToday' => $day === $today,
                ];
            }

            $todayRow = $byDay[$today] ?? null;
            $todaySkipped = $todayRow !== null && (bool) $todayRow->skipped;
            $todayAmount = $todaySkipped ? 0 : ($todayRow !== null ? (int) $todayRow->amount : 0);
            $goalTarget = $habit->goal_kind === Habit::GOAL_COUNT
                ? max(1, (int) ($habit->goal_target ?? 1))
                : null;

            $quoteRows = [];
            foreach ($quotesByHabit->get($habit->id, collect()) as $quote) {
                $quoteRows[] = [
                    'id' => (int) $quote->id,
                    'source' => (string) $quote->source,
                    'stockKey' => $quote->stock_key,
                    'body' => (string) $quote->body,
                    'enabled' => (bool) $quote->enabled,
                    'position' => (int) $quote->position,
                ];
            }

            $rows[] = [
                'id' => (int) $habit->id,
                'title' => $habit->title,
                'color' => $habit->color,
                'frequency' => $frequency,
                'schedule' => HabitSchedule::normalise($frequency, $schedule),
                'goalKind' => $habit->goal_kind ?: Habit::GOAL_BINARY,
                'goalTarget' => $goalTarget,
                'goalUnitName' => $habit->goal_unit_name,
                'checkMode' => $habit->check_mode ?: Habit::CHECK_AUTO,
                'durationKind' => $habit->duration_kind ?: Habit::DURATION_FOREVER,
                'durationDays' => $habit->duration_days !== null ? (int) $habit->duration_days : null,
                'startsOn' => $startsOn,
                'endsOn' => $endsOn,
                'reminders' => $this->normaliseReminders($habit->reminders ?? []),
                'streak' => $streak['current'],
                'streakLongest' => $streak['longest'],
                'week' => $week,
                'month' => $month,
                'todayAmount' => $todayAmount,
                'todayNote' => $todayRow?->note,
                'todaySkipped' => $todaySkipped,
                'pausedUntil' => $habit->paused_until?->format('Y-m-d'),
                'todayMet' => !$todaySkipped && $todayRow !== null && $this->isMet($habit, (int) $todayRow->amount),
                'countProgress' => $goalTarget !== null
                    ? [
                        'amount' => $todayAmount,
                        'target' => $goalTarget,
                        'label' => $todayAmount . '/' . $goalTarget
                            . ($habit->goal_unit_name ? ' ' . $habit->goal_unit_name : ''),
                    ]
                    : null,
                'reward' => $habit->reward_enabled
                    ? [
                        'enabled' => true,
                        'unit' => (int) $habit->reward_unit,
                        'aim' => $habit->reward_aim,
                        'target' => $habit->reward_target !== null ? (int) $habit->reward_target : null,
                        'balance' => $balance,
                        'balanceLabel' => HabitReward::format($balance, $currency),
                        'progress' => $habit->reward_target !== null && (int) $habit->reward_target > 0
                            ? max(0, min(1, $balance / (int) $habit->reward_target))
                            : null,
                    ]
                    : [
                        'enabled' => false,
                        'unit' => (int) $habit->reward_unit,
                        'aim' => $habit->reward_aim,
                        'target' => $habit->reward_target !== null ? (int) $habit->reward_target : null,
                        'balance' => 0,
                        'balanceLabel' => HabitReward::format(0, $currency),
                        'progress' => null,
                    ],
                'quotes' => $quoteRows,
                'quoteToday' => $this->quoteForToday($quoteRows, (int) $habit->id, $today),
                'diary' => $diaryByHabit[$habit->id] ?? [],
            ];
        }

        $archivedRows = Habit::query()
            ->where('user_id', $userId)
            ->whereNotNull('archived_at')
            ->orderByDesc('archived_at')
            ->orderByDesc('id')
            ->get(['id', 'title', 'ends_on', 'archived_at']);

        $archived = [];
        foreach ($archivedRows as $row) {
            $ends = $row->ends_on?->format('Y-m-d');
            $archived[] = [
                'id' => (int) $row->id,
                'title' => $row->title,
                'endsOn' => $ends,
                'archivedAt' => $row->archived_at?->toIso8601String(),
                'ended' => $ends !== null && $ends < $today,
            ];
        }

        return [
            'today' => $today,
            'habits' => $rows,
            'archived' => $archived,
            'quoteCatalogue' => StockQuotes::catalogue(),
            'ledger' => $this->ledgerForUser($userId),
            'preferences' => [
                'enabled' => $prefs['enabled'],
                'rewardCurrency' => $currency,
                'currencies' => HabitPreferences::CURRENCIES,
                'remindersRespectQuietHours' => $prefs['reminders_respect_quiet_hours'],
            ],
            'urls' => [
                'store' => route('app.habits.store'),
                'update' => route('app.habits.update', ['habit' => '__ID__']),
                'archive' => route('app.habits.archive', ['habit' => '__ID__']),
                'checkin' => route('app.habits.checkin', ['habit' => '__ID__']),
                'uncheck' => route('app.habits.uncheck', ['habit' => '__ID__']),
                'note' => route('app.habits.note', ['habit' => '__ID__']),
                'skip' => route('app.habits.skip', ['habit' => '__ID__']),
                'pause' => route('app.habits.pause', ['habit' => '__ID__']),
                'restore' => route('app.habits.restore', ['habit' => '__ID__']),
                'reorder' => route('app.habits.reorder'),
            ],
        ];
    }

    /**
     * The sync feed's `habits` — {@see forScreen()} squeezed to what the
     * phone's `HabitsView` draws (D14, dev-docs/2026-09-23-mobile-web-parity.md).
     *
     * ⚠️ BUILT FROM `forScreen()`, NEVER BESIDE IT: streaks, rewards and which
     * days are expected stay this class's maths, so the phone draws the web's
     * numbers and predicts only a tick. It settles, as a page view of `/habits`
     * does, so the feed calls it only when {@see stamp()} says the reader's
     * copy is stale.
     *
     * ⚠️ TIGHT, FOR THE FIRST PAGE'S BUDGET. `days` is one comma-separated code
     * per day from `from` (the reader's today − 42) to the Sunday of this week:
     * empty not expected, `-1` skipped, otherwise the amount; trailing zeros
     * are trimmed (a day past the end reads as expected and untouched). A null key is
     * left out: `goal` absent is a yes/no habit, `reward` absent is Reward
     * mode off.
     *
     * @return array{from: string, rows: list<array<string, mixed>>}
     */
    public function wire(int $userId): array
    {
        $screen = $this->forScreen($userId);
        $from = Carbon::createFromFormat('Y-m-d', $screen['today'])->subDays(self::MONTH_SPAN_DAYS);
        $rows = [];

        foreach ($screen['habits'] as $habit) {
            $codes = [];
            foreach ($habit['month'] as $day) {
                $codes[$day['day']] = $day['skipped'] ? -1 : $day['amount'];
            }
            foreach ($habit['week'] as $day) {
                $codes[$day['day']] = $day['skipped'] ? -1 : ($day['expected'] ? $day['amount'] : null);
            }

            $days = [];
            for ($day = $from->copy(), $last = end($habit['week'])['day']; $day->format('Y-m-d') <= $last; $day->addDay()) {
                $days[] = $codes[$day->format('Y-m-d')] ?? '';
            }

            $reward = $habit['reward'];
            $rows[] = array_filter([
                'id' => $habit['id'],
                'title' => $habit['title'],
                'color' => $habit['color'],
                'goal' => $habit['goalTarget'],
                'unit' => $habit['goalUnitName'],
                'mode' => $habit['checkMode'] === Habit::CHECK_AUTO ? null : $habit['checkMode'],
                // The edit form's settings, each left out at its default (every
                // day, forever, no reminders, a stash unit of 10): the schedule
                // names its frequency by its one key.
                'schedule' => $habit['schedule'] === HabitSchedule::daily() ? null : $habit['schedule'],
                'duration' => $habit['durationKind'] === Habit::DURATION_DAYS ? $habit['durationDays'] : null,
                'ends' => $habit['durationKind'] === Habit::DURATION_CUSTOM ? $habit['endsOn'] : null,
                'reminders' => $habit['reminders'] === [] ? null : $habit['reminders'],
                'streak' => $habit['streak'],
                'paused' => $habit['pausedUntil'],
                'quote' => $habit['quoteToday'],
                'reward' => $reward['enabled']
                    ? array_filter(['aim' => $reward['aim'], 'target' => $reward['target'], 'unit' => $reward['unit'] === 10 ? null : $reward['unit'], 'balance' => $reward['balance']], static fn ($v) => $v !== null)
                    : null,
                'days' => preg_replace('/(,0)+$/', '', implode(',', $days)),
            ], static fn ($v) => $v !== null);
        }

        // `enabled`: the account's Habits switch — off, the apps hide the tab
        // as `/habits` redirects away. `currency` (absent: EUR) is what the
        // apps format each stash's balance in, as HabitReward::format() does.
        $currency = HabitPreferences::normaliseCurrency($screen['preferences']['rewardCurrency']);

        return ['from' => $from->format('Y-m-d'), 'enabled' => $this->preferences->enabled($userId)]
            + ($currency === HabitPreferences::DEFAULT_CURRENCY ? [] : ['currency' => $currency])
            + ['rows' => $rows];
    }

    /**
     * A short fingerprint of everything {@see wire()} reads — the reader's
     * today, their currency, and every habit, check-in, quote and ledger line.
     * Cheap and writes nothing, so the feed asks it on every poll and builds
     * (and settles) only when the phone's copy is stale.
     */
    public function stamp(int $userId): string
    {
        $row = DB::selectOne(<<<'SQL'
            select md5(concat_ws('|',
                (select string_agg(concat_ws(',', id, position, updated_at, archived_at, paused_until, ends_on), ';' order by id) from habits where user_id = ?),
                (select string_agg(concat_ws(',', habit_id, day, amount, skipped), ';' order by habit_id, day) from habit_checkins where user_id = ?),
                (select string_agg(concat_ws(',', id, updated_at, enabled), ';' order by id) from habit_quotes where user_id = ?),
                (select string_agg(concat_ws(',', id, reason, amount), ';' order by id) from habit_reward_entries where user_id = ?),
                (select concat_ws(',', updated_at, reward_currency, enabled) from habit_preferences where user_id = ?)
            )) as h
            SQL, [$userId, $userId, $userId, $userId, $userId]);

        return substr(md5($this->today($userId) . '|' . $row->h), 0, 12);
    }

    /**
     * @param array<string, mixed> $data
     */
    public function create(int $userId, array $data): Habit
    {
        // `habit.create`'s replay: a token already written answers with its habit.
        $token = $data['client_token'] ?? null;
        $mine = fn (): ?Habit => $token === null ? null : Habit::query()->where('user_id', $userId)->where('client_token', $token)->first();
        $existing = $mine();

        if ($existing !== null) {
            return $existing;
        }

        $max = (int) Habit::query()->where('user_id', $userId)->max('position');
        $rewardEnabled = (bool) ($data['reward_enabled'] ?? false);
        $today = $this->today($userId);

        $frequency = $this->normaliseFrequency($data['frequency'] ?? Habit::FREQUENCY_DAILY);
        $schedule = HabitSchedule::normalise(
            $frequency,
            is_array($data['schedule'] ?? null) ? $data['schedule'] : HabitSchedule::daily(),
        );
        $startsOn = isset($data['starts_on']) && is_string($data['starts_on']) && $data['starts_on'] !== ''
            ? $data['starts_on']
            : $today;
        $durationKind = $this->normaliseDurationKind($data['duration_kind'] ?? Habit::DURATION_FOREVER);
        $durationDays = isset($data['duration_days']) ? max(1, (int) $data['duration_days']) : null;
        $endsOn = $this->resolveEndsOn(
            $startsOn,
            $durationKind,
            $durationDays,
            isset($data['ends_on']) && is_string($data['ends_on']) ? $data['ends_on'] : null,
        );

        $goalKind = $this->normaliseGoalKind($data['goal_kind'] ?? Habit::GOAL_BINARY);

        // ⚠️ THE INDEX IS THE GUARD, the lookup above only the polite path: two
        // replays at the same moment both miss it, and the loser reads the
        // winner back (TaskService::insert()'s way). In a savepoint, so the
        // failed insert leaves the batch's transaction usable. Another
        // reader's token finds nothing and is rethrown: `duplicate_token`.
        try {
            return DB::transaction(function () use ($userId, $token, $data, $frequency, $schedule, $goalKind, $durationKind, $durationDays, $startsOn, $endsOn, $max, $rewardEnabled, $today): Habit {
                $habit = Habit::query()->create([
                    'user_id' => $userId,
                    'client_token' => $token,
                    'title' => $data['title'],
                    'frequency' => $frequency,
                    'schedule' => $schedule,
                    'goal_kind' => $goalKind,
                    'goal_target' => $goalKind === Habit::GOAL_COUNT
                        ? max(1, (int) ($data['goal_target'] ?? 1))
                        : null,
                    'goal_unit_name' => $goalKind === Habit::GOAL_COUNT
                        ? ($data['goal_unit_name'] ?? null)
                        : null,
                    'check_mode' => $goalKind === Habit::GOAL_COUNT
                        ? $this->normaliseCheckMode($data['check_mode'] ?? Habit::CHECK_AUTO)
                        : Habit::CHECK_AUTO,
                    'duration_kind' => $durationKind,
                    'duration_days' => $durationKind === Habit::DURATION_DAYS ? $durationDays : null,
                    'starts_on' => $startsOn,
                    'ends_on' => $endsOn,
                    'reminders' => $this->normaliseReminders($data['reminders'] ?? []),
                    'color' => $data['color'] ?? null,
                    'position' => $max + 1,
                    'reward_enabled' => $rewardEnabled,
                    'reward_unit' => max(1, (int) ($data['reward_unit'] ?? 10)),
                    'reward_aim' => $data['reward_aim'] ?? null,
                    'reward_target' => isset($data['reward_target']) ? (int) $data['reward_target'] : null,
                    'reward_started_on' => $rewardEnabled ? $today : null,
                ]);

                $this->syncQuotes($habit, is_array($data['quotes'] ?? null) ? $data['quotes'] : []);

                return $habit->fresh();
            });
        } catch (UniqueConstraintViolationException $e) {
            return $mine() ?? throw $e;
        }
    }

    /**
     * @param array<string, mixed> $data
     */
    public function update(Habit $habit, array $data): Habit
    {
        $userId = (int) $habit->user_id;
        $today = $this->today($userId);

        if (array_key_exists('title', $data)) {
            $habit->title = $data['title'];
        }

        $frequencyChanged = false;
        $scheduleChanged = false;

        if (array_key_exists('frequency', $data)) {
            $next = $this->normaliseFrequency($data['frequency']);
            if ($next !== ($habit->frequency ?: Habit::FREQUENCY_DAILY)) {
                $frequencyChanged = true;
            }
            $habit->frequency = $next;
        }

        $frequency = $habit->frequency ?: Habit::FREQUENCY_DAILY;

        if (array_key_exists('schedule', $data) && is_array($data['schedule'])) {
            $next = HabitSchedule::normalise($frequency, $data['schedule']);
            $prev = HabitSchedule::normalise(
                $frequency,
                is_array($habit->schedule) ? $habit->schedule : HabitSchedule::daily(),
            );
            if ($next !== $prev) {
                $scheduleChanged = true;
            }
            $habit->schedule = $next;
        } elseif ($frequencyChanged) {
            $habit->schedule = HabitSchedule::normalise(
                $frequency,
                is_array($habit->schedule) ? $habit->schedule : HabitSchedule::daily(),
            );
        }

        if (array_key_exists('goal_kind', $data)) {
            $habit->goal_kind = $this->normaliseGoalKind($data['goal_kind']);
        }
        if (array_key_exists('goal_target', $data)) {
            $habit->goal_target = $data['goal_target'] !== null ? max(1, (int) $data['goal_target']) : null;
        }
        if (array_key_exists('goal_unit_name', $data)) {
            $habit->goal_unit_name = $data['goal_unit_name'];
        }
        if (array_key_exists('check_mode', $data)) {
            $habit->check_mode = $this->normaliseCheckMode($data['check_mode']);
        }

        if (($habit->goal_kind ?: Habit::GOAL_BINARY) === Habit::GOAL_BINARY) {
            $habit->goal_target = null;
            $habit->goal_unit_name = null;
            $habit->check_mode = Habit::CHECK_AUTO;
        } elseif ($habit->goal_target === null) {
            $habit->goal_target = 1;
        }

        $startsOn = $this->startsOn($habit, $userId);
        if (array_key_exists('starts_on', $data) && is_string($data['starts_on']) && $data['starts_on'] !== '') {
            $startsOn = $data['starts_on'];
            $habit->starts_on = $startsOn;
        }

        if (array_key_exists('duration_kind', $data)) {
            $habit->duration_kind = $this->normaliseDurationKind($data['duration_kind']);
        }
        if (array_key_exists('duration_days', $data)) {
            $habit->duration_days = $data['duration_days'] !== null
                ? max(1, (int) $data['duration_days'])
                : null;
        }

        $durationKind = $habit->duration_kind ?: Habit::DURATION_FOREVER;
        $explicitEnds = array_key_exists('ends_on', $data)
            ? (is_string($data['ends_on']) ? $data['ends_on'] : null)
            : ($habit->ends_on?->format('Y-m-d'));

        if (
            array_key_exists('duration_kind', $data)
            || array_key_exists('duration_days', $data)
            || array_key_exists('ends_on', $data)
            || array_key_exists('starts_on', $data)
        ) {
            $habit->ends_on = $this->resolveEndsOn(
                $startsOn,
                $durationKind,
                $habit->duration_days !== null ? (int) $habit->duration_days : null,
                $explicitEnds,
            );
            if ($durationKind !== Habit::DURATION_DAYS) {
                $habit->duration_days = $durationKind === Habit::DURATION_CUSTOM
                    ? null
                    : $habit->duration_days;
            }
            if ($durationKind === Habit::DURATION_FOREVER) {
                $habit->duration_days = null;
                $habit->ends_on = null;
            }
        }

        if (array_key_exists('reminders', $data)) {
            $habit->reminders = $this->normaliseReminders(
                is_array($data['reminders']) ? $data['reminders'] : [],
            );
        }

        if (array_key_exists('color', $data)) {
            $habit->color = $data['color'];
        }
        if (array_key_exists('reward_unit', $data)) {
            $habit->reward_unit = max(1, (int) $data['reward_unit']);
        }
        if (array_key_exists('reward_aim', $data)) {
            $habit->reward_aim = $data['reward_aim'];
        }
        if (array_key_exists('reward_target', $data)) {
            $habit->reward_target = $data['reward_target'] !== null ? (int) $data['reward_target'] : null;
        }

        if (array_key_exists('reward_enabled', $data)) {
            $want = (bool) $data['reward_enabled'];
            if ($want && !$habit->reward_enabled) {
                $habit->reward_enabled = true;
                $habit->reward_started_on = $today;
            } elseif (!$want && $habit->reward_enabled) {
                $habit->reward_enabled = false;
            }
        }

        // Newly expected past days/weeks must not miss-debit history.
        if ($habit->reward_enabled && ($frequencyChanged || $scheduleChanged)) {
            $habit->reward_started_on = $today;
        }

        $habit->save();

        if (array_key_exists('quotes', $data)) {
            $this->syncQuotes($habit, is_array($data['quotes']) ? $data['quotes'] : []);
        }

        return $habit->fresh();
    }

    /**
     * Replace a habit's quote list (max 50).
     *
     * @param list<array<string, mixed>> $quotes
     */
    public function syncQuotes(Habit $habit, array $quotes): void
    {
        HabitQuote::query()->where('habit_id', $habit->id)->delete();

        $position = 0;
        $stockKeys = array_flip(StockQuotes::keys());

        foreach (array_slice($quotes, 0, 50) as $item) {
            if (!is_array($item)) {
                continue;
            }

            $source = (string) ($item['source'] ?? '');
            $enabled = array_key_exists('enabled', $item) ? (bool) $item['enabled'] : true;

            if ($source === HabitQuote::SOURCE_STOCK) {
                $key = isset($item['stock_key']) ? (string) $item['stock_key'] : '';
                if ($key === '' || !isset($stockKeys[$key])) {
                    continue;
                }
                $body = StockQuotes::body($key);
                if ($body === null || $body === '') {
                    continue;
                }

                HabitQuote::query()->create([
                    'habit_id' => $habit->id,
                    'user_id' => (int) $habit->user_id,
                    'source' => HabitQuote::SOURCE_STOCK,
                    'stock_key' => $key,
                    'body' => $body,
                    'enabled' => $enabled,
                    'position' => $position++,
                ]);

                continue;
            }

            if ($source !== HabitQuote::SOURCE_CUSTOM) {
                continue;
            }

            $body = isset($item['body']) ? trim((string) $item['body']) : '';
            if ($body === '') {
                continue;
            }

            HabitQuote::query()->create([
                'habit_id' => $habit->id,
                'user_id' => (int) $habit->user_id,
                'source' => HabitQuote::SOURCE_CUSTOM,
                'stock_key' => null,
                'body' => mb_substr($body, 0, 500),
                'enabled' => $enabled,
                'position' => $position++,
            ]);
        }
    }

    public function archive(Habit $habit): void
    {
        $this->settleHabit($habit);
        $habit->archived_at = now();
        $habit->save();
    }

    /**
     * Check in for today (only). Credits the stash when newly met and Reward is on.
     *
     * @return array<string, mixed>
     */
    public function checkIn(Habit $habit, ?int $amount = null, ?string $note = null): array
    {
        $userId = (int) $habit->user_id;
        $this->settleHabit($habit);

        $today = $this->today($userId);
        $startsOn = $this->startsOn($habit, $userId);
        $endsOn = $this->endsOn($habit);
        $frequency = $habit->frequency ?: Habit::FREQUENCY_DAILY;
        $schedule = $habit->schedule ?? HabitSchedule::daily();

        if (!$this->isExpected($habit, $today, $startsOn, $endsOn)) {
            return $this->statusPayload($habit, $today);
        }

        DB::transaction(function () use ($habit, $userId, $today, $amount, $note): void {
            // ⚠️ `lockForUpdate()` ON THE COMMON PATH, NOT JUST THE RACE PATH.
            // Once today's row exists, two `+1` taps that both read it unlocked
            // compute the same next amount and the second UPDATE overwrites the
            // first: the reader taps twice and the counter moves once. The
            // insert race below is the RARE half of a double-tap; this is the
            // half that runs every time after the first tap of the day.
            $existing = HabitCheckin::query()
                ->where('habit_id', $habit->id)
                ->where('day', $today)
                ->lockForUpdate()
                ->first();

            if ($existing === null) {
                $nextAmount = $this->nextAmount($habit, 0, $amount);
                $nextNote = $note !== null ? $this->trimNote($note) : null;

                try {
                    // Nested `DB::transaction()` — a SAVEPOINT under an active
                    // transaction — so a unique-constraint failure here rolls
                    // back only this insert, not the whole check-in, and the
                    // catch below can keep querying (see tryInsertEntry()).
                    DB::transaction(function () use ($habit, $userId, $today, $nextAmount, $nextNote): void {
                        HabitCheckin::query()->create([
                            'habit_id' => $habit->id,
                            'user_id' => $userId,
                            'day' => $today,
                            'amount' => $nextAmount,
                            'skipped' => false,
                            'note' => $nextNote,
                            'created_at' => now(),
                        ]);
                    });

                    $wasMet = false;
                } catch (\Illuminate\Database\QueryException) {
                    // Unique race — another tap already inserted today's row.
                    // Re-read the row that won and apply THIS tap's intended
                    // update to it, so a double-tap lands the same end state
                    // a single tap would, rather than 500ing or being dropped.
                    $existing = HabitCheckin::query()
                        ->where('habit_id', $habit->id)
                        ->where('day', $today)
                        ->lockForUpdate()
                        ->first();

                    if ($existing === null) {
                        return;
                    }

                    [$wasMet, $nextAmount, $nextNote] = $this->applyCheckInToExisting($existing, $habit, $amount, $note);
                }
            } else {
                [$wasMet, $nextAmount, $nextNote] = $this->applyCheckInToExisting($existing, $habit, $amount, $note);
            }

            $nowMet = $this->isMet($habit, $nextAmount);
            $trimmedIncoming = $note !== null ? $this->trimNote($note) : null;

            if ($habit->reward_enabled && $nowMet && !$wasMet) {
                $this->applyMetCredits($habit, $today, is_string($nextNote) ? $nextNote : null);
            } elseif ($habit->reward_enabled && $nowMet && $trimmedIncoming !== null) {
                $this->ensureNoteCredit($habit, $today);
            }
        });

        return $this->statusPayload($habit->fresh(), $today);
    }

    /**
     * State a named day's amount — `habit.checkin` from a device's queue (D14/D15).
     *
     * ⚠️ ABSOLUTE AND NAMED, UNLIKE {@see checkIn()}. That one means "today, one
     * more", so a `+1` queued offline and replayed the next morning would land
     * on the wrong day, twice. This states the amount for `$day`, so a replay
     * lands where the first application did. 0 removes the day's row.
     *
     * ⚠️ ANY PAST DAY (D15, owner); a future one answers false and writes
     * nothing. "Today" is the reader's, from {@see HostClock}. A day the habit
     * does not expect (paused, off-schedule, outside its run) is left alone.
     *
     * ⚠️ A BACK-FILLED DAY TAKES BACK ITS OWN MISS DEBIT on a day-by-day habit,
     * or settling would have charged the reader for a day they then kept. A
     * weekly habit's miss is booked on the week's Monday against a quota, so
     * it stays. ponytail: re-settle the week if weekly back-fills matter.
     */
    public function setDay(Habit $habit, string $day, int $amount): bool
    {
        $userId = (int) $habit->user_id;

        if ($day > $this->today($userId)) {
            return false;
        }

        $this->settleHabit($habit);

        if (!$this->isExpected($habit, $day, $this->startsOn($habit, $userId), $this->endsOn($habit))) {
            return true;
        }

        $amount = ($habit->goal_kind ?: Habit::GOAL_BINARY) === Habit::GOAL_COUNT ? max(0, $amount) : min(1, max(0, $amount));

        DB::transaction(function () use ($habit, $userId, $day, $amount): void {
            $existing = HabitCheckin::query()->where('habit_id', $habit->id)->where('day', $day)->lockForUpdate()->first();
            $wasMet = $existing !== null && !$existing->skipped && $this->isMet($habit, (int) $existing->amount);

            if ($amount === 0) {
                $existing?->delete();
            } else {
                // An upsert, so a rival insert of the same day cannot fail this one.
                HabitCheckin::query()->upsert(
                    [['habit_id' => $habit->id, 'user_id' => $userId, 'day' => $day, 'amount' => $amount, 'skipped' => false, 'created_at' => now()]],
                    ['habit_id', 'day'],
                    ['amount', 'skipped']
                );
            }

            $nowMet = $amount > 0 && $this->isMet($habit, $amount);
            $rewardFrom = max($this->startsOn($habit, $userId), $habit->reward_started_on?->format('Y-m-d') ?? '');

            // ⚠️ A DAY BEFORE REWARD MODE BEGAN IS OUTSIDE THE LEDGER: settling
            // never debits it, so a back-fill there credits nothing either.
            if (!$habit->reward_enabled || $nowMet === $wasMet || $day < $rewardFrom) {
                return;
            }

            if ($nowMet) {
                if (($habit->frequency ?: Habit::FREQUENCY_DAILY) !== Habit::FREQUENCY_WEEKLY) {
                    HabitRewardEntry::query()->where('habit_id', $habit->id)->where('day', $day)
                        ->where('reason', HabitRewardEntry::REASON_MISS)->delete();
                }
                $this->applyMetCredits($habit, $day, $existing?->note);
                $this->recheckNextComeback($habit, $day);
            } else {
                HabitRewardEntry::query()->where('habit_id', $habit->id)->where('day', $day)
                    ->whereIn('reason', HabitRewardEntry::TODAY_REVERSIBLE)->delete();
            }
        });

        return true;
    }

    /**
     * The first comeback after a back-filled day, re-asked of the ledger.
     *
     * ⚠️ ONE RECOVERY, ONE COMEBACK. The miss a back-fill removes may be the
     * one that earned a later comeback; the back-filled day now stands between
     * that comeback and the miss before it, so {@see shouldComeback()} says no
     * and the later entry becomes an ordinary kept day. Only the first
     * comeback after `$day` can depend on it — the next one answers to a miss
     * later still.
     */
    private function recheckNextComeback(Habit $habit, string $day): void
    {
        $next = HabitRewardEntry::query()->where('habit_id', $habit->id)
            ->where('reason', HabitRewardEntry::REASON_COMEBACK)->where('day', '>', $day)
            ->orderBy('day')->lockForUpdate()->first();

        if ($next !== null && !$this->shouldComeback($habit, $next->day->format('Y-m-d'))) {
            $next->reason = HabitRewardEntry::REASON_KEPT;
            $next->amount = HabitReward::creditAmount(max(1, (int) $habit->reward_unit));
            $next->save();
        }
    }

    /**
     * Undo today's progress.
     *
     * Binary / complete_all / manual: remove the check-in and today's reversible
     * credits. Auto count (+1 per tap): step the amount down by one so a miss-
     * tap can be walked back without wiping the whole day; crossing back below
     * the target drops today's reversible credits.
     *
     * @return array<string, mixed>
     */
    public function uncheck(Habit $habit): array
    {
        $userId = (int) $habit->user_id;
        $today = $this->today($userId);

        DB::transaction(function () use ($habit, $today): void {
            $existing = HabitCheckin::query()
                ->where('habit_id', $habit->id)
                ->where('day', $today)
                ->first();

            if ($existing === null) {
                return;
            }

            if ((bool) $existing->skipped) {
                $existing->delete();

                HabitRewardEntry::query()
                    ->where('habit_id', $habit->id)
                    ->where('day', $today)
                    ->whereIn('reason', HabitRewardEntry::TODAY_REVERSIBLE)
                    ->delete();

                return;
            }

            $wasMet = $this->isMet($habit, (int) $existing->amount);
            $stepDown = $this->shouldStepDownUncheck($habit, (int) $existing->amount);

            if ($stepDown) {
                $existing->amount = (int) $existing->amount - 1;
                $existing->save();

                if ($wasMet && !$this->isMet($habit, (int) $existing->amount)) {
                    HabitRewardEntry::query()
                        ->where('habit_id', $habit->id)
                        ->where('day', $today)
                        ->whereIn('reason', HabitRewardEntry::TODAY_REVERSIBLE)
                        ->delete();
                }

                return;
            }

            $existing->delete();

            HabitRewardEntry::query()
                ->where('habit_id', $habit->id)
                ->where('day', $today)
                ->whereIn('reason', HabitRewardEntry::TODAY_REVERSIBLE)
                ->delete();
        });

        return $this->statusPayload($habit->fresh(), $today);
    }

    /**
     * Skip today — or, for `habit.skip`, the past day it names — marking the
     * day skipped without a miss debit. A past day's settled miss goes, as a
     * back-filled day's does in {@see setDay()}.
     *
     * @return array<string, mixed>
     */
    public function skip(Habit $habit, ?string $day = null): array
    {
        $userId = (int) $habit->user_id;
        $today = $this->today($userId);
        $day ??= $today;

        if ($day > $today || !$this->isExpected($habit, $day)) {
            return $this->statusPayload($habit, $today);
        }

        $existing = HabitCheckin::query()
            ->where('habit_id', $habit->id)
            ->where('day', $day)
            ->first();

        // Already kept — skip would wipe the check-in; refuse.
        if (
            $existing !== null
            && !(bool) $existing->skipped
            && $this->isMet($habit, (int) $existing->amount)
        ) {
            return $this->statusPayload($habit, $today);
        }

        DB::transaction(function () use ($habit, $userId, $day, $today): void {
            // ⚠️ RE-READ UNDER A LOCK. The refusal above is a cheap early-out
            // computed from a row read BEFORE this transaction; it is not the
            // authority, because the day can be kept between that read and
            // this write. Skipping on a stale read destroys real data: it
            // zeroes a completed day AND deletes the credit it earned, then
            // answers `success: true`.
            $row = HabitCheckin::query()
                ->where('habit_id', $habit->id)
                ->where('day', $day)
                ->lockForUpdate()
                ->first();

            if ($row === null) {
                try {
                    // Nested `DB::transaction()` — a SAVEPOINT — so a losing
                    // unique-constraint race here rolls back only this insert
                    // (see checkIn()'s equivalent guard, and tryInsertEntry()).
                    DB::transaction(function () use ($habit, $userId, $day): void {
                        HabitCheckin::query()->create([
                            'habit_id' => $habit->id,
                            'user_id' => $userId,
                            'day' => $day,
                            'amount' => 0,
                            'skipped' => true,
                            'note' => null,
                            'created_at' => now(),
                        ]);
                    });
                } catch (\Illuminate\Database\QueryException) {
                    // A rival tap inserted today's row first. Take it under a
                    // lock and fall through to the guard below — the winner
                    // may be a KEPT check-in, which a skip must not wipe.
                    $row = HabitCheckin::query()
                        ->where('habit_id', $habit->id)
                        ->where('day', $day)
                        ->lockForUpdate()
                        ->first();
                }
            }

            if ($row !== null) {
                // ⚠️ THE AUTHORITATIVE REFUSAL, on the row actually held.
                if (!(bool) $row->skipped && $this->isMet($habit, (int) $row->amount)) {
                    return;
                }

                $row->amount = 0;
                $row->skipped = true;
                $row->save();
            }

            HabitRewardEntry::query()
                ->where('habit_id', $habit->id)
                ->where('day', $day)
                ->whereIn('reason', HabitRewardEntry::TODAY_REVERSIBLE)
                ->delete();

            if ($day < $today && ($habit->frequency ?: Habit::FREQUENCY_DAILY) !== Habit::FREQUENCY_WEEKLY) {
                HabitRewardEntry::query()->where('habit_id', $habit->id)->where('day', $day)
                    ->where('reason', HabitRewardEntry::REASON_MISS)->delete();
                $this->recheckNextComeback($habit, $day);
            }
        });

        return $this->statusPayload($habit->fresh(), $today);
    }

    public function setPause(Habit $habit, ?string $until): Habit
    {
        $habit->paused_until = $until;
        $habit->save();

        return $habit->fresh();
    }

    public function restore(Habit $habit): void
    {
        $habit->archived_at = null;
        $habit->save();
    }

    /**
     * @param list<int> $habitIds
     */
    public function reorder(int $userId, array $habitIds): void
    {
        $habitIds = array_values(array_unique(array_map('intval', $habitIds)));
        if ($habitIds === []) {
            return;
        }

        $owned = Habit::query()
            ->where('user_id', $userId)
            ->whereNull('archived_at')
            ->whereIn('id', $habitIds)
            ->pluck('id')
            ->map(static fn ($id): int => (int) $id)
            ->all();

        $ordered = array_values(array_intersect($habitIds, $owned));
        if ($ordered === []) {
            return;
        }

        DB::transaction(function () use ($userId, $ordered): void {
            $position = 1;
            foreach ($ordered as $id) {
                Habit::query()
                    ->where('user_id', $userId)
                    ->where('id', $id)
                    ->update(['position' => $position++]);
            }
        });
    }

    /** Days per page of {@see diaryWindow()}. */
    public const DIARY_WINDOW_DAYS = 30;

    /**
     * `GET /api/v1/habits/diary` — {@see diaryNotesByHabit()}'s rows for the
     * reader's active habits, one window of {@see DIARY_WINDOW_DAYS} days
     * ending the day before `$before` (default: the reader's today, included),
     * newest first. `before` is the next page's `$before`, null when no older
     * check-in is left.
     *
     * @return array{diary: object, before: string|null} `diary` is `{habit id: entries}`, an object even when empty.
     */
    public function diaryWindow(int $userId, ?string $before = null): array
    {
        $before ??= Carbon::createFromFormat('Y-m-d', $this->today($userId))->addDay()->format('Y-m-d');
        $from = Carbon::createFromFormat('Y-m-d', $before)->subDays(self::DIARY_WINDOW_DAYS)->format('Y-m-d');
        $ids = Habit::query()->where('user_id', $userId)->whereNull('archived_at')->pluck('id')->map(static fn ($id): int => (int) $id)->all();
        $older = $ids !== [] && HabitCheckin::query()->where('user_id', $userId)->whereIn('habit_id', $ids)->where('day', '<', $from)->exists();

        return ['diary' => (object) $this->diaryNotesByHabit($userId, $ids, $from, $before), 'before' => $older ? $from : null];
    }

    /**
     * The reader's notes on their own today, per habit — the feed's
     * `habit_notes` (the note editor opens on the note already written).
     *
     * @return array{day: string, notes: array<int, string>}
     */
    public function todayNotes(int $userId): array
    {
        $today = $this->today($userId);

        return ['day' => $today, 'notes' => HabitCheckin::query()
            ->where('user_id', $userId)->where('day', $today)->whereNotNull('note')->where('note', '<>', '')
            ->orderBy('habit_id')->pluck('note', 'habit_id')->map(static fn ($note): string => (string) $note)->all()];
    }

    /**
     * Recent reward entries across all habits for the reader.
     *
     * @return list<array<string, mixed>>
     */
    public function ledgerForUser(int $userId, int $limit = 30): array
    {
        $currency = $this->preferences->currency($userId);

        $rows = HabitRewardEntry::query()
            ->where('habit_reward_entries.user_id', $userId)
            ->join('habits', 'habits.id', '=', 'habit_reward_entries.habit_id')
            ->orderByDesc('habit_reward_entries.created_at')
            ->orderByDesc('habit_reward_entries.id')
            ->limit(max(1, $limit))
            ->get([
                'habit_reward_entries.habit_id',
                'habit_reward_entries.day',
                'habit_reward_entries.kind',
                'habit_reward_entries.amount',
                'habit_reward_entries.reason',
                'habits.title as habit_title',
            ]);

        $out = [];
        foreach ($rows as $row) {
            $amount = (int) $row->amount;
            $signed = ($row->kind === HabitRewardEntry::KIND_DEBIT) ? -$amount : $amount;
            $day = $row->day instanceof \DateTimeInterface
                ? $row->day->format('Y-m-d')
                : (string) $row->day;

            $out[] = [
                'habitId' => (int) $row->habit_id,
                'habitTitle' => (string) $row->habit_title,
                'day' => $day,
                'reason' => (string) $row->reason,
                'kind' => (string) $row->kind,
                'amount' => $amount,
                'signedAmount' => $signed,
                'label' => HabitReward::format($signed, $currency),
            ];
        }

        return $out;
    }

    /** Auto count with amount above 1: one tap undoes one +1, not the whole day. */
    private function shouldStepDownUncheck(Habit $habit, int $amount): bool
    {
        if (($habit->goal_kind ?: Habit::GOAL_BINARY) !== Habit::GOAL_COUNT) {
            return false;
        }

        if (($habit->check_mode ?: Habit::CHECK_AUTO) !== Habit::CHECK_AUTO) {
            return false;
        }

        return $amount > 1;
    }

    /**
     * Update a day's note — today by default, or any PAST day that already
     * has a check-in row; grants the flat note bonus when that day is
     * already met.
     *
     * ⚠️ A NOTE NEEDS A CHECK-IN FIRST, ON THE SAME DAY. There is
     * deliberately no check-in row created here — `habits_diary_empty` tells
     * the reader as much. When `$target` (`$day ?? today`) has no check-in
     * the note is discarded and `saved` comes back false so the caller can
     * report the failure instead of a false success.
     *
     * ⚠️ A FUTURE `$target` IS REFUSED BEFORE ANY ROW LOOKUP. A day that has
     * not happened yet cannot honestly have a check-in for a note to belong
     * to, so `$target > $today` short-circuits straight to `saved => false`
     * without touching the transaction below.
     *
     * ⚠️ REWARD BOOKKEEPING IS KEYED ON `$target`; `statusPayload()` NEVER IS.
     * `ensureNoteCredit()` and the note-credit delete below act on
     * `$target`'s day exactly as they always acted on today's. But the
     * returned `statusPayload()` stays keyed on TODAY like every other write
     * in this service — editing yesterday's note must never change what the
     * reader sees for today. `day` and `dayNote` carry the target-day answer
     * instead, read back from the row after the write (or lack of one), so
     * they are correct whether or not `saved` is true.
     *
     * @return array<string, mixed> `['saved' => bool, 'day' => string, 'dayNote' => string|null] + statusPayload(...)`
     */
    public function setNote(Habit $habit, ?string $note, ?string $day = null): array
    {
        $today = $this->today((int) $habit->user_id);
        $target = $day ?? $today;
        $trimmed = $this->trimNote($note);

        $saved = $target > $today
            ? false
            : DB::transaction(function () use ($habit, $target, $trimmed): bool {
                $existing = HabitCheckin::query()
                    ->where('habit_id', $habit->id)
                    ->where('day', $target)
                    ->first();

                if ($existing === null) {
                    return false;
                }

                $existing->note = $trimmed;
                $existing->save();

                if ($trimmed === null) {
                    HabitRewardEntry::query()
                        ->where('habit_id', $habit->id)
                        ->where('day', $target)
                        ->where('reason', HabitRewardEntry::REASON_NOTE)
                        ->delete();
                } elseif (
                    $habit->reward_enabled
                    && $this->isMet($habit, (int) $existing->amount)
                ) {
                    $this->ensureNoteCredit($habit, $target);
                }

                return true;
            });

        $dayNote = HabitCheckin::query()
            ->where('habit_id', $habit->id)
            ->where('day', $target)
            ->value('note');

        return [
            'saved' => $saved,
            'day' => $target,
            'dayNote' => $dayNote,
        ] + $this->statusPayload($habit->fresh(), $today);
    }

    public function settleAll(int $userId): void
    {
        $habits = Habit::query()
            ->where('user_id', $userId)
            ->where('reward_enabled', true)
            ->whereNull('archived_at')
            ->get();

        foreach ($habits as $habit) {
            $this->settleHabit($habit);
        }
    }

    public function settleHabit(Habit $habit): void
    {
        if (!$habit->reward_enabled) {
            return;
        }

        $userId = (int) $habit->user_id;
        $today = $this->today($userId);
        $startsOn = $this->startsOn($habit, $userId);
        $endsOn = $this->endsOn($habit);
        $rewardFrom = $habit->reward_started_on
            ? $habit->reward_started_on->format('Y-m-d')
            : $startsOn;

        $from = max($startsOn, $rewardFrom);
        $to = Carbon::createFromFormat('Y-m-d', $today)->subDay()->format('Y-m-d');
        if ($endsOn !== null && $endsOn < $to) {
            $to = $endsOn;
        }

        if ($from > $to) {
            return;
        }

        $frequency = $habit->frequency ?: Habit::FREQUENCY_DAILY;

        if ($frequency === Habit::FREQUENCY_WEEKLY) {
            $this->settleWeeklyMisses($habit, $from, $to, $today);
            $this->settlePerfectWeeks($habit, $from, $to, $today);
        } else {
            $this->settleDailyMisses($habit, $from, $to);
            $this->settlePerfectWeeks($habit, $from, $to, $today);
        }
    }

    public function findOwned(int $userId, int $habitId, bool $includeArchived = false): ?Habit
    {
        $query = Habit::query()
            ->where('user_id', $userId)
            ->where('id', $habitId);

        if (!$includeArchived) {
            $query->whereNull('archived_at');
        }

        return $query->first();
    }

    /**
     * Inclusive end date from duration settings.
     *
     * `days` → starts_on + (duration_days − 1). `custom` uses ends_on as given.
     * `forever` → null.
     */
    public function resolveEndsOn(
        string $startsOn,
        string $durationKind,
        ?int $durationDays,
        ?string $endsOn,
    ): ?string {
        return match ($durationKind) {
            Habit::DURATION_DAYS => Carbon::createFromFormat('Y-m-d', $startsOn)
                ->addDays(max(1, (int) $durationDays) - 1)
                ->format('Y-m-d'),
            Habit::DURATION_CUSTOM => $endsOn,
            default => null,
        };
    }

    private function settleDailyMisses(Habit $habit, string $from, string $to): void
    {
        $userId = (int) $habit->user_id;
        $startsOn = $this->startsOn($habit, $userId);
        $endsOn = $this->endsOn($habit);
        $frequency = $habit->frequency ?: Habit::FREQUENCY_DAILY;
        $schedule = $habit->schedule ?? HabitSchedule::daily();

        $expected = $this->filterExpectedDays(
            $habit,
            HabitSchedule::expectedBetween(
                $frequency,
                $schedule,
                $from,
                $to,
                $startsOn,
                $endsOn,
            ),
            $startsOn,
            $endsOn,
        );

        if ($expected === []) {
            return;
        }

        $met = $this->metDaysMap($habit, $expected);
        $skipped = $this->skippedDaysMap($habit, $expected);
        $missed = $this->existingReasons($habit, HabitRewardEntry::REASON_MISS, $expected);

        $unit = max(1, (int) $habit->reward_unit);
        $debit = HabitReward::debitAmount($unit);
        $now = now();

        foreach ($expected as $day) {
            if (isset($met[$day]) || isset($missed[$day]) || isset($skipped[$day])) {
                continue;
            }

            $this->tryInsertEntry($habit, $day, HabitRewardEntry::KIND_DEBIT, $debit, HabitRewardEntry::REASON_MISS, $now);
        }
    }

    private function settleWeeklyMisses(Habit $habit, string $from, string $to, string $today): void
    {
        $userId = (int) $habit->user_id;
        $startsOn = $this->startsOn($habit, $userId);
        $endsOn = $this->endsOn($habit);
        $schedule = $habit->schedule ?? ['times_per_week' => 1];
        $quota = HabitSchedule::weeklyQuota($schedule);
        $currentWeek = HabitSchedule::isoWeekKey($today);

        $weekStart = HabitSchedule::isoWeekKey($from);
        $lastClosed = HabitSchedule::isoWeekKey($to);
        if ($lastClosed >= $currentWeek) {
            $lastClosed = Carbon::createFromFormat('Y-m-d', $currentWeek)->subDays(7)->format('Y-m-d');
        }

        if ($weekStart > $lastClosed) {
            return;
        }

        $unit = max(1, (int) $habit->reward_unit);
        $debit = HabitReward::debitAmount($unit);
        $now = now();
        $cursor = $weekStart;

        while ($cursor <= $lastClosed) {
            $weekEnd = Carbon::createFromFormat('Y-m-d', $cursor)->addDays(6)->format('Y-m-d');
            $rangeFrom = max($from, $cursor, $startsOn);
            $rangeTo = min($to, $weekEnd);
            if ($endsOn !== null) {
                $rangeTo = min($rangeTo, $endsOn);
            }

            if ($rangeFrom <= $rangeTo) {
                $metCount = $this->metCountInRange($habit, $rangeFrom, $rangeTo);
                $already = HabitRewardEntry::query()
                    ->where('habit_id', $habit->id)
                    ->where('day', $cursor)
                    ->where('reason', HabitRewardEntry::REASON_MISS)
                    ->exists();

                if ($metCount < $quota && !$already) {
                    $this->tryInsertEntry(
                        $habit,
                        $cursor,
                        HabitRewardEntry::KIND_DEBIT,
                        $debit,
                        HabitRewardEntry::REASON_MISS,
                        $now,
                    );
                }
            }

            $cursor = Carbon::createFromFormat('Y-m-d', $cursor)->addDays(7)->format('Y-m-d');
        }
    }

    private function settlePerfectWeeks(Habit $habit, string $from, string $to, string $today): void
    {
        $userId = (int) $habit->user_id;
        $startsOn = $this->startsOn($habit, $userId);
        $endsOn = $this->endsOn($habit);
        $frequency = $habit->frequency ?: Habit::FREQUENCY_DAILY;
        $schedule = $habit->schedule ?? HabitSchedule::daily();
        $currentWeek = HabitSchedule::isoWeekKey($today);
        $unit = max(1, (int) $habit->reward_unit);
        $credit = HabitReward::perfectWeekAmount($unit);
        $now = now();

        $weekStart = HabitSchedule::isoWeekKey($from);
        $lastClosed = HabitSchedule::isoWeekKey($to);
        if ($lastClosed >= $currentWeek) {
            $lastClosed = Carbon::createFromFormat('Y-m-d', $currentWeek)->subDays(7)->format('Y-m-d');
        }

        if ($weekStart > $lastClosed) {
            return;
        }

        $cursor = $weekStart;

        while ($cursor <= $lastClosed) {
            $weekEnd = Carbon::createFromFormat('Y-m-d', $cursor)->addDays(6)->format('Y-m-d');
            $rangeFrom = max($from, $cursor, $startsOn);
            $rangeTo = min($to, $weekEnd);
            if ($endsOn !== null) {
                $rangeTo = min($rangeTo, $endsOn);
            }

            $perfect = false;

            if ($rangeFrom <= $rangeTo) {
                if ($frequency === Habit::FREQUENCY_WEEKLY) {
                    $quota = HabitSchedule::weeklyQuota($schedule);
                    $perfect = $this->metCountInRange($habit, $rangeFrom, $rangeTo) >= $quota;
                } else {
                    $expected = $this->filterExpectedDays(
                        $habit,
                        HabitSchedule::expectedBetween(
                            $frequency,
                            $schedule,
                            $rangeFrom,
                            $rangeTo,
                            $startsOn,
                            $endsOn,
                        ),
                        $startsOn,
                        $endsOn,
                    );
                    if ($expected !== []) {
                        $met = $this->metDaysMap($habit, $expected);
                        $perfect = count($met) === count($expected);
                    }
                }
            }

            if ($perfect) {
                $already = HabitRewardEntry::query()
                    ->where('habit_id', $habit->id)
                    ->where('day', $cursor)
                    ->where('reason', HabitRewardEntry::REASON_PERFECT_WEEK)
                    ->exists();

                if (!$already) {
                    $this->tryInsertEntry(
                        $habit,
                        $cursor,
                        HabitRewardEntry::KIND_CREDIT,
                        $credit,
                        HabitRewardEntry::REASON_PERFECT_WEEK,
                        $now,
                    );
                }
            }

            $cursor = Carbon::createFromFormat('Y-m-d', $cursor)->addDays(7)->format('Y-m-d');
        }
    }

    private function applyMetCredits(Habit $habit, string $day, ?string $note): void
    {
        $unit = max(1, (int) $habit->reward_unit);
        $now = now();

        if ($this->shouldComeback($habit, $day)) {
            $this->tryInsertEntry(
                $habit,
                $day,
                HabitRewardEntry::KIND_CREDIT,
                HabitReward::comebackAmount($unit),
                HabitRewardEntry::REASON_COMEBACK,
                $now,
            );
        } else {
            $existsKept = HabitRewardEntry::query()
                ->where('habit_id', $habit->id)
                ->where('day', $day)
                ->whereIn('reason', [HabitRewardEntry::REASON_KEPT, HabitRewardEntry::REASON_COMEBACK])
                ->exists();

            if (!$existsKept) {
                $this->tryInsertEntry(
                    $habit,
                    $day,
                    HabitRewardEntry::KIND_CREDIT,
                    HabitReward::creditAmount($unit),
                    HabitRewardEntry::REASON_KEPT,
                    $now,
                );
            }
        }

        if ($note !== null && $note !== '') {
            $this->ensureNoteCredit($habit, $day);
        }

        $this->ensureStreakBonuses($habit, $day);
    }

    private function ensureNoteCredit(Habit $habit, string $day): void
    {
        $exists = HabitRewardEntry::query()
            ->where('habit_id', $habit->id)
            ->where('day', $day)
            ->where('reason', HabitRewardEntry::REASON_NOTE)
            ->exists();

        if ($exists) {
            return;
        }

        $this->tryInsertEntry(
            $habit,
            $day,
            HabitRewardEntry::KIND_CREDIT,
            HabitReward::noteAmount(),
            HabitRewardEntry::REASON_NOTE,
            now(),
        );
    }

    private function ensureStreakBonuses(Habit $habit, string $day): void
    {
        $userId = (int) $habit->user_id;
        $today = $this->today($userId);
        $startsOn = $this->startsOn($habit, $userId);
        $endsOn = $this->endsOn($habit);

        $metRows = HabitCheckin::query()
            ->where('habit_id', $habit->id)
            ->where('day', '>=', $startsOn)
            ->where('day', '<=', $today)
            ->get();

        $met = [];
        $bridged = [];
        foreach ($metRows as $row) {
            $key = $row->day->format('Y-m-d');
            if ($row->skipped) {
                $bridged[$key] = true;
            } elseif ($this->isMet($habit, (int) $row->amount)) {
                $met[$key] = true;
            }
        }

        $streak = $this->streakFor($habit, $met, $startsOn, $endsOn, $today, $bridged);
        $unit = max(1, (int) $habit->reward_unit);
        $bonus = HabitReward::streakBonusAmount($unit);
        $now = now();

        foreach (HabitReward::milestones() as $n) {
            if ($streak['current'] < $n) {
                continue;
            }

            $reason = HabitRewardEntry::streakReason($n);
            $exists = HabitRewardEntry::query()
                ->where('habit_id', $habit->id)
                ->where('reason', $reason)
                ->exists();

            if (!$exists) {
                $this->tryInsertEntry(
                    $habit,
                    $day,
                    HabitRewardEntry::KIND_CREDIT,
                    $bonus,
                    $reason,
                    $now,
                );
            }
        }
    }

    private function shouldComeback(Habit $habit, string $day): bool
    {
        $lastMiss = HabitRewardEntry::query()
            ->where('habit_id', $habit->id)
            ->where('reason', HabitRewardEntry::REASON_MISS)
            ->where('day', '<', $day)
            ->orderByDesc('day')
            ->first();

        if ($lastMiss === null) {
            return false;
        }

        $missDay = $lastMiss->day->format('Y-m-d');

        // Weekly misses are booked on the week's Monday. Kept days later in
        // that same week must not consume the comeback — recovery starts the
        // following ISO week.
        if (($habit->frequency ?: Habit::FREQUENCY_DAILY) === Habit::FREQUENCY_WEEKLY) {
            $afterMiss = Carbon::createFromFormat('Y-m-d', $missDay)->addWeek()->format('Y-m-d');

            return !HabitRewardEntry::query()
                ->where('habit_id', $habit->id)
                ->whereIn('reason', [HabitRewardEntry::REASON_KEPT, HabitRewardEntry::REASON_COMEBACK])
                ->where('day', '>=', $afterMiss)
                ->where('day', '<', $day)
                ->exists();
        }

        return !HabitRewardEntry::query()
            ->where('habit_id', $habit->id)
            ->whereIn('reason', [HabitRewardEntry::REASON_KEPT, HabitRewardEntry::REASON_COMEBACK])
            ->where('day', '>', $missDay)
            ->where('day', '<', $day)
            ->exists();
    }

    /**
     * @param array<string, true> $met
     * @return array{current: int, longest: int, current_kept: bool}
     */
    private function streakFor(
        Habit $habit,
        array $met,
        string $startsOn,
        ?string $endsOn,
        string $today,
        array $bridged = [],
    ): array {
        $frequency = $habit->frequency ?: Habit::FREQUENCY_DAILY;
        $schedule = $habit->schedule ?? HabitSchedule::daily();

        if ($frequency === Habit::FREQUENCY_WEEKLY) {
            $quota = HabitSchedule::weeklyQuota($schedule);
            $weekStart = HabitSchedule::isoWeekKey($startsOn);
            $currentWeek = HabitSchedule::isoWeekKey($today);
            $expected = [];
            $kept = [];
            $cursor = $weekStart;

            while ($cursor <= $currentWeek) {
                $weekEnd = Carbon::createFromFormat('Y-m-d', $cursor)->addDays(6)->format('Y-m-d');
                $rangeFrom = max($startsOn, $cursor);
                $rangeTo = min($today, $weekEnd);
                if ($endsOn !== null) {
                    $rangeTo = min($rangeTo, $endsOn);
                }

                if ($rangeFrom <= $rangeTo) {
                    $expected[] = $cursor;
                    if ($this->metCountInRange($habit, $rangeFrom, $rangeTo) >= $quota) {
                        $kept[$cursor] = true;
                    }
                }

                $cursor = Carbon::createFromFormat('Y-m-d', $cursor)->addDays(7)->format('Y-m-d');
            }

            return HabitStreak::measure($expected, $kept, $currentWeek, $bridged);
        }

        $expected = $this->filterExpectedDays(
            $habit,
            HabitSchedule::expectedBetween(
                $frequency,
                $schedule,
                $startsOn,
                $today,
                $startsOn,
                $endsOn,
            ),
            $startsOn,
            $endsOn,
        );

        return HabitStreak::measure($expected, $met, $today, $bridged);
    }

    /**
     * @return array<string, mixed>
     */
    private function statusPayload(Habit $habit, string $today): array
    {
        $userId = (int) $habit->user_id;
        $startsOn = $this->startsOn($habit, $userId);
        $endsOn = $this->endsOn($habit);

        $rows = HabitCheckin::query()
            ->where('habit_id', $habit->id)
            ->where('day', '>=', $startsOn)
            ->where('day', '<=', $today)
            ->get();

        $met = [];
        $bridged = [];
        $todayRow = null;
        foreach ($rows as $row) {
            $key = $row->day->format('Y-m-d');
            if ($key === $today) {
                $todayRow = $row;
            }
            if ($row->skipped) {
                $bridged[$key] = true;
            } elseif ($this->isMet($habit, (int) $row->amount)) {
                $met[$key] = true;
            }
        }

        $streak = $this->streakFor($habit, $met, $startsOn, $endsOn, $today, $bridged);

        $ledger = HabitRewardEntry::query()
            ->where('habit_id', $habit->id)
            ->get(['kind', 'amount'])
            ->map(fn ($e) => ['kind' => $e->kind, 'amount' => (int) $e->amount])
            ->all();
        $balance = HabitReward::balance($ledger);
        $skipped = $todayRow !== null && (bool) $todayRow->skipped;
        $amount = $skipped ? 0 : ($todayRow !== null ? (int) $todayRow->amount : 0);
        $goalTarget = $habit->goal_kind === Habit::GOAL_COUNT
            ? max(1, (int) ($habit->goal_target ?? 1))
            : null;
        $currency = $this->preferences->currency($userId);

        return [
            'kept' => !$skipped && isset($met[$today]),
            'met' => !$skipped && isset($met[$today]),
            'skipped' => $skipped,
            'amount' => $amount,
            'note' => $todayRow?->note,
            'goalTarget' => $goalTarget,
            'balance' => $balance,
            'balanceLabel' => HabitReward::format($balance, $currency),
            'streak' => $streak['current'],
        ];
    }

    private function isMet(Habit $habit, int $amount, bool $skipped = false): bool
    {
        if ($skipped) {
            return false;
        }

        if (($habit->goal_kind ?: Habit::GOAL_BINARY) === Habit::GOAL_COUNT) {
            $target = max(1, (int) ($habit->goal_target ?? 1));

            return $amount >= $target;
        }

        return $amount >= 1;
    }

    private function nextAmount(Habit $habit, int $current, ?int $requested): int
    {
        if (($habit->goal_kind ?: Habit::GOAL_BINARY) !== Habit::GOAL_COUNT) {
            return 1;
        }

        $target = max(1, (int) ($habit->goal_target ?? 1));
        $mode = $habit->check_mode ?: Habit::CHECK_AUTO;

        return match ($mode) {
            Habit::CHECK_MANUAL => max(0, $requested ?? $current),
            Habit::CHECK_COMPLETE_ALL => $target,
            default => $current + 1,
        };
    }

    /**
     * @param list<string> $days
     * @return array<string, true>
     */
    private function metDaysMap(Habit $habit, array $days): array
    {
        if ($days === []) {
            return [];
        }

        $rows = HabitCheckin::query()
            ->where('habit_id', $habit->id)
            ->whereIn('day', $days)
            ->get();

        $met = [];
        foreach ($rows as $row) {
            if (!$row->skipped && $this->isMet($habit, (int) $row->amount)) {
                $met[$row->day->format('Y-m-d')] = true;
            }
        }

        return $met;
    }

    /**
     * @param list<string> $days
     * @return array<string, true>
     */
    private function skippedDaysMap(Habit $habit, array $days): array
    {
        if ($days === []) {
            return [];
        }

        $rows = HabitCheckin::query()
            ->where('habit_id', $habit->id)
            ->whereIn('day', $days)
            ->where('skipped', true)
            ->get(['day']);

        $skipped = [];
        foreach ($rows as $row) {
            $skipped[$row->day->format('Y-m-d')] = true;
        }

        return $skipped;
    }

    private function metCountInRange(Habit $habit, string $from, string $to): int
    {
        $rows = HabitCheckin::query()
            ->where('habit_id', $habit->id)
            ->where('day', '>=', $from)
            ->where('day', '<=', $to)
            ->get();

        $count = 0;
        foreach ($rows as $row) {
            if (!$row->skipped && $this->isMet($habit, (int) $row->amount)) {
                $count++;
            }
        }

        return $count;
    }

    private function isPausedOn(Habit $habit, string $day): bool
    {
        if ($habit->paused_until === null) {
            return false;
        }

        return $day <= $habit->paused_until->format('Y-m-d');
    }

    private function isExpected(
        Habit $habit,
        string $day,
        ?string $startsOn = null,
        ?string $endsOn = null,
    ): bool {
        if ($this->isPausedOn($habit, $day)) {
            return false;
        }

        $userId = (int) $habit->user_id;
        if ($startsOn === null) {
            $startsOn = $this->startsOn($habit, $userId);
        }
        if ($endsOn === null) {
            $endsOn = $this->endsOn($habit);
        }

        $frequency = $habit->frequency ?: Habit::FREQUENCY_DAILY;
        $schedule = $habit->schedule ?? HabitSchedule::daily();

        return HabitSchedule::expects($frequency, $schedule, $day, $startsOn, $endsOn);
    }

    /**
     * @param list<string> $days
     * @return list<string>
     */
    private function filterExpectedDays(Habit $habit, array $days, ?string $startsOn = null, ?string $endsOn = null): array
    {
        if ($days === []) {
            return [];
        }

        if ($startsOn === null) {
            $startsOn = $this->startsOn($habit, (int) $habit->user_id);
        }
        if ($endsOn === null) {
            $endsOn = $this->endsOn($habit);
        }

        return array_values(array_filter(
            $days,
            fn (string $day): bool => $this->isExpected($habit, $day, $startsOn, $endsOn),
        ));
    }

    /**
     * @param list<string> $days
     * @return array<string, true>
     */
    private function existingReasons(Habit $habit, string $reason, array $days): array
    {
        return HabitRewardEntry::query()
            ->where('habit_id', $habit->id)
            ->where('reason', $reason)
            ->whereIn('day', $days)
            ->pluck('day')
            ->map(fn ($d) => $d instanceof \DateTimeInterface ? $d->format('Y-m-d') : (string) $d)
            ->flip()
            ->all();
    }

    /**
     * Apply one tap's intended check-in update onto a row — either the row
     * that was already there, or the row that just won a create race (see
     * checkIn()). Reads $wasMet / $priorAmount from the row as it stands NOW,
     * never from a stale pre-race assumption.
     *
     * @return array{0: bool, 1: int, 2: string|null} [$wasMet, $nextAmount, $nextNote]
     */
    private function applyCheckInToExisting(
        HabitCheckin $existing,
        Habit $habit,
        ?int $amount,
        ?string $note,
    ): array {
        $wasMet = !$existing->skipped && $this->isMet($habit, (int) $existing->amount);
        $priorAmount = !$existing->skipped ? (int) $existing->amount : 0;
        $nextAmount = $this->nextAmount($habit, $priorAmount, $amount);
        $nextNote = $note !== null ? $this->trimNote($note) : $existing->note;

        $existing->amount = $nextAmount;
        $existing->skipped = false;
        if ($note !== null) {
            $existing->note = $nextNote;
        }
        $existing->save();

        return [$wasMet, $nextAmount, $nextNote];
    }

    private function tryInsertEntry(
        Habit $habit,
        string $day,
        string $kind,
        int $amount,
        string $reason,
        mixed $now,
    ): void {
        try {
            // ⚠️ THE NESTED `DB::transaction()` IS THE WHOLE POINT, NOT CEREMONY.
            // This method is reached from inside `checkIn()`/`skip()`'s own
            // transaction (it is also reached at transaction level 0, via
            // `settleHabit()`, where the nested call is a plain BEGIN/COMMIT
            // and this costs a round trip), and PostgreSQL ABORTS a
            // transaction on a constraint violation. Catching the exception without a SAVEPOINT
            // to roll back to leaves the outer transaction poisoned: the catch
            // returns quietly, and then the NEXT statement — the second
            // `tryInsertEntry()` in `applyMetCredits()`, `ensureNoteCredit()`,
            // `ensureStreakBonuses()` — dies with "current transaction is
            // aborted", unhandled, as a 500. A nested transaction is a
            // SAVEPOINT, so `ROLLBACK TO SAVEPOINT` undoes only this insert
            // and the outer transaction stays healthy.
            DB::transaction(function () use ($habit, $day, $kind, $amount, $reason, $now): void {
                HabitRewardEntry::query()->create([
                    'habit_id' => $habit->id,
                    'user_id' => $habit->user_id,
                    'day' => $day,
                    'kind' => $kind,
                    'amount' => $amount,
                    'reason' => $reason,
                    'created_at' => $now,
                ]);
            });
        } catch (\Illuminate\Database\QueryException) {
            // Unique race — already recorded.
        }
    }

    private function archiveEnded(int $userId): void
    {
        $today = $this->today($userId);
        $habits = Habit::query()
            ->where('user_id', $userId)
            ->whereNull('archived_at')
            ->whereNotNull('ends_on')
            ->where('ends_on', '<', $today)
            ->get();

        foreach ($habits as $habit) {
            $this->settleHabit($habit);
            $habit->archived_at = now();
            $habit->save();
        }
    }

    private function today(int $userId): string
    {
        return $this->clock->nowFor($userId)->format('Y-m-d');
    }

    private function startsOn(Habit $habit, int $userId): string
    {
        if ($habit->starts_on !== null) {
            return $habit->starts_on->format('Y-m-d');
        }

        if ($habit->created_at === null) {
            return $this->today($userId);
        }

        return $habit->created_at
            ->timezone($this->clock->timezoneFor($userId))
            ->format('Y-m-d');
    }

    private function endsOn(Habit $habit): ?string
    {
        return $habit->ends_on?->format('Y-m-d');
    }

    /**
     * Mon–Sun strip containing today (ISO week).
     *
     * @return list<string>
     */
    private function weekStrip(string $today): array
    {
        $dt = Carbon::createFromFormat('Y-m-d', $today)->startOfWeek(Carbon::MONDAY);
        $days = [];
        for ($i = 0; $i < 7; $i++) {
            $days[] = $dt->copy()->addDays($i)->format('Y-m-d');
        }

        return $days;
    }

    /**
     * @param mixed $raw
     * @return list<string>
     */
    private function normaliseReminders(mixed $raw): array
    {
        if (!is_array($raw)) {
            return [];
        }

        $out = [];
        foreach ($raw as $time) {
            if (!is_string($time)) {
                continue;
            }
            if (!preg_match('/^\d{2}:\d{2}$/', $time)) {
                continue;
            }
            [$h, $m] = array_map('intval', explode(':', $time));
            if ($h < 0 || $h > 23 || $m < 0 || $m > 59) {
                continue;
            }
            $out[$time] = $time;
            if (count($out) >= 5) {
                break;
            }
        }

        $list = array_values($out);
        sort($list);

        return $list;
    }

    private function normaliseFrequency(mixed $value): string
    {
        return match ((string) $value) {
            Habit::FREQUENCY_WEEKLY => Habit::FREQUENCY_WEEKLY,
            Habit::FREQUENCY_INTERVAL => Habit::FREQUENCY_INTERVAL,
            default => Habit::FREQUENCY_DAILY,
        };
    }

    private function normaliseGoalKind(mixed $value): string
    {
        return ((string) $value) === Habit::GOAL_COUNT
            ? Habit::GOAL_COUNT
            : Habit::GOAL_BINARY;
    }

    private function normaliseCheckMode(mixed $value): string
    {
        return match ((string) $value) {
            Habit::CHECK_MANUAL => Habit::CHECK_MANUAL,
            Habit::CHECK_COMPLETE_ALL => Habit::CHECK_COMPLETE_ALL,
            default => Habit::CHECK_AUTO,
        };
    }

    private function normaliseDurationKind(mixed $value): string
    {
        return match ((string) $value) {
            Habit::DURATION_DAYS => Habit::DURATION_DAYS,
            Habit::DURATION_CUSTOM => Habit::DURATION_CUSTOM,
            default => Habit::DURATION_FOREVER,
        };
    }

    private function trimNote(?string $note): ?string
    {
        if ($note === null) {
            return null;
        }

        $trimmed = trim($note);

        return $trimmed === '' ? null : mb_substr($trimmed, 0, 2000);
    }

    /**
     * @param list<array{id: int, source: string, stockKey: string|null, body: string, enabled: bool, position: int}> $quotes
     */
    private function quoteForToday(array $quotes, int $habitId, string $today): ?string
    {
        $enabled = array_values(array_filter(
            $quotes,
            static fn (array $q): bool => $q['enabled'],
        ));

        if ($enabled === []) {
            return null;
        }

        usort($enabled, static function (array $a, array $b): int {
            $pos = $a['position'] <=> $b['position'];
            if ($pos !== 0) {
                return $pos;
            }

            return $a['id'] <=> $b['id'];
        });

        $index = crc32($habitId . '|' . $today) % count($enabled);

        return $enabled[$index]['body'];
    }

    /**
     * Every check-in row for these habits — the diary is the habit's log now,
     * not a list of its notes.
     *
     * ⚠️ NO NOTE FILTER, ON PURPOSE. This used to be
     * `whereNotNull('note')->where('note', '!=', '')`, so only days that
     * ALREADY had a note showed up. But the diary is the only place an OLDER
     * day's note can be reached from (`setNote()` on a past day has no other
     * entry point), which made that filter a one-way door: a past day with a
     * check-in but no note yet could never be given one (it wasn't listed to
     * begin with), and emptying a note — a power `setNote()` grants on
     * purpose — made the row disappear from here, so that day could never
     * have a note again either. A day that could carry a note must appear
     * whether or not it does yet, so every check-in row is listed. `note` is
     * cast to `(string)` so a noteless day arrives as `''`, never `null` —
     * the reader is built to expect exactly that.
     *
     * @param list<int> $habitIds
     * @return array<int, list<array{day: string, dayLabel: string, note: string, kept: bool, skipped: bool, amount: int}>>
     */
    private function diaryNotesByHabit(int $userId, array $habitIds, ?string $from = null, ?string $before = null): array
    {
        if ($habitIds === []) {
            return [];
        }

        $habits = Habit::query()
            ->where('user_id', $userId)
            ->whereIn('id', $habitIds)
            ->get()
            ->keyBy('id');

        $rows = HabitCheckin::query()
            ->where('user_id', $userId)
            ->whereIn('habit_id', $habitIds)
            ->when($from !== null, static fn ($q) => $q->where('day', '>=', $from))
            ->when($before !== null, static fn ($q) => $q->where('day', '<', $before))
            ->orderByDesc('day')
            ->orderByDesc('id')
            ->get();

        $out = [];
        $counts = [];

        foreach ($rows as $row) {
            $habitId = (int) $row->habit_id;
            $counts[$habitId] = ($counts[$habitId] ?? 0) + 1;
            if ($counts[$habitId] > 100) {
                continue;
            }

            $habit = $habits->get($habitId);
            if ($habit === null) {
                continue;
            }

            $skipped = (bool) $row->skipped;
            $amount = $skipped ? 0 : (int) $row->amount;
            $day = Carbon::parse($row->day);

            $out[$habitId][] = [
                'day' => $day->format('Y-m-d'),
                // Full weekday + date in the reader's language — not the ISO key.
                'dayLabel' => $day->translatedFormat('l j F Y'),
                'note' => (string) $row->note,
                'kept' => !$skipped && $this->isMet($habit, $amount),
                'skipped' => $skipped,
                'amount' => $amount,
            ];
        }

        return $out;
    }
}
