<?php

/**
 * Focus Controller
 *
 * One task, and nothing else on the screen.
 *
 * See dev-docs/2026-09-06-pijuapp-work-surfaces.md §4.3, whose props contract
 * `show()` now answers.
 *
 * @package App\Http\Controllers
 */

namespace App\Http\Controllers;

use App\Contracts\HostClock;
use App\Http\Controllers\Controller;
use App\Http\Controllers\Concerns\NarrowsToWorkspace;
use App\Http\Controllers\Concerns\RendersAppScreen;
use App\Http\Controllers\Concerns\ResolvesTaskAccess;
use App\Models\Task;
use App\Services\DueLabel;
use App\Services\FocusPick;
use App\Services\FocusTimerPreferences;
use App\Services\Markdown\ProseContext;
use App\Services\MyTaskQuery;
use App\Services\NoteWikiLinks;
use App\Services\TaskDependencyService;
use App\Services\TaskSpaceService;
use App\Services\WorkspaceLensNote;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;
use Inertia\Response as InertiaResponse;

class FocusController extends Controller
{
    use ResolvesTaskAccess;
    use NarrowsToWorkspace;
    use RendersAppScreen;

    /**
     * GET /focus
     *
     * ⚠️ THE ABSENCE IS THE FEATURE. Every other screen in this product answers
     * "what is on my plate" by showing all of it, which is the right answer for
     * a reader who can cheaply choose between eleven things and the wrong one
     * for a reader who cannot. This page shows the one task {@see FocusPick}
     * ranks first and gives it three controls. Anything added here that is not
     * about THAT task — a count, a queue, a badge, "what else is waiting" — is
     * the front page again, and the front page already exists.
     *
     * ⚠️ IT LOOKS THE PERSONAL BOARD UP AND NEVER MAKES ONE. `/tasks/mine` and
     * `/tasks/mine/settings` take the product's documented exemption for a GET
     * that writes, and both say in as many words that a third route should not.
     * `personalIdFor()` answers 0 for a reader who has no board yet — whose own
     * half of the query then matches nothing, while everything assigned to them
     * still lands. A degraded page for nobody: a reader with no board has no
     * personal tasks to miss.
     *
     * ⚠️ AND SO IT IS NOT `,edit`-GATED either. Reading which of your own tasks
     * is next changes nothing and tells nobody anything. The two acts this page
     * offers — completing, and moving a deadline — post to endpoints that carry
     * their own gates and their own service-level rules.
     *
     * ⚠️ THE PAGE IS AN INERTIA SCREEN NOW (work surfaces page 3), and every
     * sentence, date and URL below is a finished value built here — `task`,
     * `steps`, `deferChoices`, `timer` and `empty` travel as plain arrays, and
     * `lensNote` alone is a closure, so a partial reload never runs the lens's
     * own query for a prop nobody asked for.
     *
     * ⚠️ `$readerNow`, NOT `Carbon::today()` — the SERVER's day — AND NOT
     * `config('app.timezone')` — the STORAGE zone. `deferChoices()` below
     * takes it as an argument rather than resolving its own, so "Not now"'s
     * three dates and the timer's `today` prop cannot name two different
     * days for the same reader.
     *
     * @param Request $request
     * @param MyTaskQuery $plate
     * @param TaskSpaceService $spaces
     * @param TaskDependencyService $dependencies
     * @param FocusTimerPreferences $timer
     * @return InertiaResponse
     */
    public function show(
        Request $request,
        MyTaskQuery $plate,
        TaskSpaceService $spaces,
        TaskDependencyService $dependencies,
        FocusTimerPreferences $timer
    ): InertiaResponse {
        $adminId = $this->adminId();
        // ⚠️ `?workspace=` NARROWS THE PLATE — see NarrowsToWorkspace. The whole
        // page is built under the lens and the lens is cleared in a finally.
        $lens = $this->workspaceLens($request);

        return $this->underLens($lens['lens'], function () use ($request, $adminId, $lens, $plate, $spaces, $dependencies, $timer): InertiaResponse {
        // ⚠️ THE READER'S OWN NOW, RESOLVED ONCE — never `Carbon::today()` (the
        // SERVER's day) and never `config('app.timezone')` (the STORAGE zone).
        // "Is this overdue" and "which day does a finished run file under" are
        // both questions about this person's midnight, the same rule
        // TaskController::detailPayload() states at its own `$readerNow`.
        $readerNow = Carbon::instance(app(HostClock::class)->nowFor($adminId));

        $skipped = FocusPick::skippedFrom($request->query('skip'));

        // ⚠️ A TASK THE READER NAMED BEATS THE RANKING, and that is the whole
        // point of the right-click menu's "Open in focus": they are looking at
        // the thing they want to sit down with, and the page's opinion about
        // what is most pressing is not being asked for.
        $asked = $this->askedFor($request->query('task'));

        // ⚠️ FINISHED WORK IS NOT WORK, AND BLOCKED WORK IS NOT WORK
        // EITHER — both filters live in {@see MyTaskQuery::focusCandidates()}
        // now, extracted from here so the phone's port and the feed-level
        // fixture (S3) can call the same one place. The front page says the
        // second in its own words: waiting on somebody else is the entry you
        // act on last.
        $candidates = $plate->focusCandidates($adminId, $spaces, $dependencies);

        $chosen = $asked === null
            ? FocusPick::chooseFrom($candidates, $readerNow, $skipped)
            : ['task' => $asked, 'wrapped' => false];
        $task = $chosen['task'];

        // ⚠️ THE COMMONEST WAY A NAMED TASK IS GONE IS THAT THE READER JUST
        // FINISHED IT. Done reloads this page, and the reload carries the same
        // `?task=` — so a 404 here would answer a successful completion with an
        // error. It falls back to the ranking instead and says why, which is
        // also what happens if somebody follows a stale link.
        $askedIsDone = $asked !== null && $asked->completed_at !== null;

        if ($askedIsDone) {
            $chosen = FocusPick::chooseFrom($candidates, $readerNow, $skipped);
            $task = $chosen['task'];
        }

        // ⚠️ THE STEPS, AND THEY ARE THE POINT OF SHOWING A PARENT AT ALL.
        // "Write the annual report" with four sub-tasks under it is a wall
        // with a door in it; drawing the wall and hiding the door would be
        // this page recreating the problem one level down. Open ones only —
        // a finished step is a record, and this screen is an instruction.
        $steps = $task === null ? collect() : $task->subtasks()
            ->open()
            ->inSiblingOrder()
            ->get(['id', 'title', 'parent_task_id']);

        $nextSkipped = $chosen['wrapped'] ? [] : $skipped;
        $next = $task === null ? null : FocusPick::chooseFrom(
            $candidates, $readerNow,
            FocusPick::skippedFrom(FocusPick::skipParam($nextSkipped, (int) $task->id))
        )['task'];

        $timerPrefs = $timer->forAdmin($adminId);

        return $this->appScreen($request, 'App/Focus', __('app.focus'), [
            'chips' => ['lead' => __('app.focus_lead')],
            'task' => $task === null ? null : [
                'id' => (int) $task->id,
                'title' => (string) $task->title,
                // ⚠️ A BOARD THIS READER CAN SEE, NEVER A PRIVATE HOME — see
                // {@see Task::shownSpace()}.
                'space' => ($shown = $task->shownSpace($this->access()->visibleSpaceIds($adminId))) === null
                    ? null
                    : __('app.focus_on_space', ['space' => $shown->name]),
                // ⚠️ DueLabel'S OWN WORDS — Yesterday / Today / Tomorrow, then a
                // weekday, then a short date. Arithmetic the reader has to do is
                // arithmetic that gets done wrong, and this page must not be the
                // one screen in the product that says "in 6d".
                'due' => [
                    'label' => $task->due_date === null
                        ? __('app.focus_no_date')
                        : DueLabel::forDate($task->due_date, $readerNow),
                    // ⚠️ THE SAME `$readerNow` THE LABEL BESIDE IT IS BUILT
                    // FROM. These two are one chip: a `late` answered on the
                    // server's day under a word answered on the reader's is
                    // how "Today" came to be painted red.
                    'late' => $task->isOverdue($readerNow),
                ],
                'openHref' => url('/t/' . $task->id),
                // ⚠️ THE FOUR ENDPOINTS THIS TASK IS WRITTEN THROUGH, so nothing
                // under resources/js/ composes `/items/{id}/…` by hand — the
                // route names are pinned by tests/Tasks/FocusPageTest.php and by
                // routes/app.php itself.
                'writes' => [
                    'complete' => route('app.items.complete', $task->id),
                    'schedule' => route('app.items.schedule', $task->id),
                    'update' => route('app.items.update', $task->id),
                    'time' => route('app.items.time', $task->id),
                ],
            ],
            'steps' => $steps->map(fn (Task $step): array => [
                'id' => (int) $step->id,
                'title' => (string) $step->title,
                'writes' => [
                    'complete' => route('app.items.complete', $step->id),
                    'reopen' => route('app.items.reopen', $step->id),
                ],
            ])->values()->all(),
            // ⚠️ THE DESCRIPTION AS MARKDOWN, AND THE WHOLE OF IT, NOT FIVE
            // LINES OF IT. The browser draws it (`toHtml()`, `prose` saying
            // what it needs to) and ticks it (`toggleTaskItem()` + the update
            // route with `base`), so the box drawn is the box flipped. The card
            // clips in the stylesheet and opens in place; a server that had
            // truncated the Markdown would leave the reader pressing a control
            // that could not give them the rest.
            'description' => $task?->description,
            // ⚠️ AND WITH A RESOLVER, like the drawer and the task page. A
            // `[[Rota]]` in the description is the editor's own `[[` trigger;
            // if it did not resolve here, the ONE surface where somebody reads
            // a task without editing it would show the link as grey prose.
            // {@see NoteWikiLinks::forTask()} scopes it to the task's home
            // board and to what this reader may open.
            'prose' => ProseContext::for(
                [(string) $task?->description],
                $task === null ? null : NoteWikiLinks::forTask($task, $adminId)
            ),
            // ⚠️ WHETHER THE BOXES IN IT ARE CONTROLS OR A PICTURE OF ONE.
            // `toHtml()` writes every checkbox `disabled`, and it is right
            // to: everywhere a description is merely rendered the box is a
            // picture of the Markdown. This screen makes them live for a
            // reader who may edit the task — the same rule the drawer applies
            // by only freeing them inside a box you can type in — and leaves
            // them dead for everybody else, because a control that always
            // fails is worse than no control.
            'descriptionCanTick' => $task !== null
                && $this->access()->canEditTask($task, $adminId),
            // Whether the reader has been round the whole list. The page says
            // so out loud rather than either dead-ending or pretending the
            // skips never happened.
            'wrapped' => $chosen['wrapped'],
            // One read-only preview, chosen exactly as the next visit will choose it.
            'nextTitle' => $next === null || (int) $next->id === (int) $task->id ? null : (string) $next->title,
            'nextPreview' => $next === null || (int) $next->id === (int) $task->id ? null : [
                'title' => (string) $next->title,
                'space' => ($shownNext = $next->shownSpace($this->access()->visibleSpaceIds($adminId))) === null
                    ? null
                    : __('app.focus_on_space', ['space' => $shownNext->name]),
                'due' => [
                    'label' => $next->due_date === null ? __('app.focus_no_date') : DueLabel::forDate($next->due_date, $readerNow),
                    'late' => $next->isOverdue($readerNow),
                ],
                'description' => $next->description,
                'prose' => ProseContext::for([(string) $next->description], NoteWikiLinks::forTask($next, $adminId)),
                'steps' => $next->subtasks()->open()->inSiblingOrder()->get(['id', 'title', 'parent_task_id'])
                    ->map(fn (Task $step): array => ['id' => (int) $step->id, 'title' => (string) $step->title])->all(),
            ],
            'more' => $task !== null && $candidates
                ->contains(fn (Task $other): bool => (int) $other->id !== (int) $task->id),
            // Whether the task the reader named has been finished since they
            // named it, so the page can say why it is showing another.
            'askedIsDone' => $askedIsDone,
            // ⚠️ IT DROPS `task=` ON PURPOSE. "Show me another" means the
            // reader is done overriding the ranking; carrying the named task
            // forward would make the one control that changes the task the one
            // control that could not.
            'skipHref' => $task === null ? null : '/focus?' . http_build_query([
                'skip' => FocusPick::skipParam($nextSkipped, (int) $task->id),
            ] + $lens['query']),
            // ⚠️ DEFERRING COSTS A DECISION, WHICH IS WHY THESE ARE DATES AND
            // NOT A SNOOZE. "Not now" that silently pushed a task an hour into
            // the future would let a reader skip the same wall all day without
            // ever saying when they mean to face it. Each of these is a real
            // deadline the task will carry afterwards.
            'deferChoices' => $this->deferChoices($readerNow),
            // ⚠️ HOW THIS READER'S TIMER RUNS, and whether a finished run is
            // written down. Read here rather than in the browser because
            // `log_time` decides whether a countdown writes into the table a
            // funder is shown — a value the page must not be able to assume,
            // and one that a reader who has never opened Settings › Focus has
            // deliberately not granted. {@see FocusTimerPreferences}. `chosen`
            // is dropped: it decides what the settings tab draws and is no
            // business of this screen's.
            'timer' => [
                'minutes' => $timerPrefs['focus'],
                'breakMinutes' => $timerPrefs['break'],
                'logTime' => $timerPrefs['log_time'],
                // Today, for the time entry a finished run files. The entry is
                // dated the day the work happened — this reader's own day,
                // asked of HostClock, and RESOLVED HERE rather than trusted
                // from the browser: a client clock is a value this endpoint
                // must not take on faith, but the server's OWN day is the
                // wrong answer too, for a reader on the other side of it.
                'today' => $readerNow->format('Y-m-d'),
                'startLabel' => __('app.focus_timer_start', ['minutes' => $timerPrefs['focus']]),
            ],
            // ⚠️ THE GOOD EMPTY STATE. An empty plate is the best possible
            // result on this page, so it reads as an answer and not as a dead
            // end — no "add a task" call to action pressing the reader back
            // into a queue they have just finished.
            'empty' => $task !== null ? null : [
                'title' => __('app.focus_none'),
                'hint' => __('app.focus_none_hint'),
            ],
            // ⚠️ A CLOSURE, so a partial reload never runs the lens's own
            // query for a prop nobody asked for — see
            // dev-docs/2026-09-06-pijuapp-work-surfaces.md §3.6. `underLens()`
            // has already cleared the lens by the time this could run, which
            // is fine: {@see WorkspaceLensNote::for()} reads the request
            // directly and asks nothing of Lens::current().
            'lensNote' => fn (): ?array => WorkspaceLensNote::for($request),
            'labels' => $this->labels(),
        ]);
        });
    }

    /**
     * The task the reader named in `?task=`, or null where they named none.
     *
     * ⚠️ 404 WHEN IT IS NOT THEIRS TO SEE, rather than falling back. A named id
     * is an explicit request for one resource — the same posture
     * `/tasks/t/{id}` takes, through the same `Task::visibleTo()` scope — and
     * quietly showing a DIFFERENT task instead would be the page answering a
     * question nobody asked. The soft landings are for a task that is gone or
     * finished, not for one somebody may not read.
     *
     * ⚠️ AND A NAMED TASK IS SHOWN EVEN WHEN IT IS BLOCKED. The blocked filter
     * is about what this page PICKS: handing somebody a wall they did not
     * choose is the failure it prevents. A reader who has right-clicked a
     * blocked task and asked for it has already made that judgement, and the
     * product does not otherwise stop anybody opening one.
     *
     * @param mixed $raw The raw `task` parameter.
     * @return Task|null
     */
    private function askedFor($raw): ?Task
    {
        // ⚠️ IGNORED RATHER THAN REFUSED WHEN IT IS NOT A NUMBER. It arrives
        // from a URL bar like `?skip=` does, and a page that 500s on its own
        // query string is worse than one that ignores it. A well-formed id
        // that names nothing is the case that 404s.
        if (!is_string($raw) && !is_int($raw)) {
            return null;
        }

        $id = (int) $raw;

        if ($id <= 0) {
            return null;
        }

        return $this->findTaskOr404($id);
    }

    /**
     * The days "Not now" offers, as `Y-m-d`, each with its own label.
     *
     * ⚠️ TODAY IS ONE OF THEM, and it is not a no-op: the reader reaching for
     * this button is usually looking at something overdue, and "it is today's
     * work, not last Tuesday's" is the commonest honest answer. For a task
     * already due today it changes nothing, which costs the reader one press
     * and no harm.
     *
     * ⚠️ THREE AND A PICKER, not a menu of eight. Each extra row is another
     * choice on a screen whose whole purpose is to have removed them.
     *
     * ⚠️ THE LABEL IS BUILT HERE NOW, not by a Blade `@foreach` reading
     * `$choice['key']` — every sentence on a crossed page is a finished string
     * from `__()`, and `app.focus_defer_{key}` is the same key the template
     * looked up.
     *
     * ⚠️ `$readerNow`, NOT `Carbon::today()`. A "Not now" written on the
     * SERVER's day rather than this reader's could date `due_date` to a day
     * already gone for them — a task deferred to "today" that reopens
     * instantly overdue. `show()`'s own `$readerNow`, resolved once off
     * `HostClock`, is passed in rather than re-read here.
     *
     * @param \Illuminate\Support\Carbon $readerNow This reader's own now —
     *        {@see show()}'s `$readerNow`.
     * @return array<int, array{key: string, label: string, date: string}>
     */
    private function deferChoices(Carbon $readerNow): array
    {
        $today = $readerNow->copy()->startOfDay();

        $choices = [
            ['key' => 'today', 'date' => $today->format('Y-m-d')],
            ['key' => 'tomorrow', 'date' => $today->copy()->addDay()->format('Y-m-d')],
            ['key' => 'next_week', 'date' => $today->copy()->addWeek()->format('Y-m-d')],
        ];

        return array_map(
            static fn (array $choice): array => [
                'key' => $choice['key'],
                'label' => __('app.focus_defer_' . $choice['key']),
                'date' => $choice['date'],
            ],
            $choices
        );
    }

    /**
     * Every sentence on the screen that is not built from the task, its
     * steps or the timer — the furniture, not the record.
     *
     * @return array<string, string>
     */
    private function labels(): array
    {
        return [
            'done' => __('app.focus_done'),
            'notNow' => __('app.focus_not_now'),
            'notNowHint' => __('app.focus_not_now_hint'),
            'another' => __('app.focus_another'),
            'openInPage' => __('app.open_in_page'),
            'steps' => __('app.focus_steps'),
            'descriptionMore' => __('app.focus_description_more'),
            'descriptionLess' => __('app.focus_description_less'),
            'wrapped' => __('app.focus_wrapped'),
            'askedDone' => __('app.focus_asked_done'),
            'timerStop' => __('app.focus_timer_stop'),
            'timerFocusPhase' => __('app.js.focus_timer_focus_phase'),
            'timerBreakPhase' => __('app.js.focus_timer_break_phase'),
            'timerDone' => __('app.js.focus_timer_done'),
            'timerBreakOver' => __('app.js.focus_timer_break_over'),
            'timerNote' => __('app.js.focus_timer_note'),
            'timerLogFailed' => __('app.js.focus_timer_log_failed'),
            'failed' => __('app.js.focus_failed'),
            'boxStale' => __('app.description_box_stale'),
        ];
    }
}
