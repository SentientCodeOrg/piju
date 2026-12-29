<?php

/**
 * Task AI Controller
 *
 * The product's AI surfaces. Three of them, and they share everything that is not
 * the prompt: one gate, one rate-limit budget, one error mapping.
 *
 * - `steps()` turns a task nobody can start into the two or three actions that
 *   would start it.
 * - `planDay()` turns a day nobody can face into a handful of proposed blocks
 *   in its free gaps.
 * - `planFromMaterial()` turns a brief, a thread or a dropped PDF into the
 *   tasks it is asking for.
 *
 * ⚠️ ALL THREE SUGGEST AND STOP. Not one of them writes anything: each answers
 * with proposals a reader ticks, edits and drops, and what survives goes
 * through the ordinary create every other composer in the product uses. There is
 * no AI-specific write path anywhere, and that is the shape of the play rather
 * than a stage it has not reached.
 *
 * ⚠️ BOTH LIVE HERE RATHER THAN BESIDE THEIR SUBJECTS, and that is the whole
 * reason this controller exists. The planner's own controller holds the day's
 * facts, so `planDay()` could have gone there — but what it would then need
 * copied is {@see aiError()}, {@see assertRateLimit()} and the usable-gate,
 * and those three are shared BY IDENTITY: one `tasks-ai:{admin}` budget across
 * both buttons ("asked the model" is one thing a reader does), one status per
 * failure slug so a single browser-side handler serves every surface, one
 * `AiSettings::forModule('tasks')` switch on the settings tab. A second copy
 * of that trio is three rules with two homes. The FACTS travel instead, through
 * {@see \App\Http\Controllers\Concerns\ReadsPlannerFacts} — which is the
 * cheaper thing to move, because it is a composition of services rather than a
 * policy.
 *
 * @package App\Http\Controllers
 */

namespace App\Http\Controllers;

use App\Contracts\HostAi;
use App\Contracts\HostClock;
use App\Http\Controllers\Controller;
use App\Http\Controllers\Concerns\AnswersAiCalls;
use App\Http\Controllers\Concerns\ReadsPlannerFacts;
use App\Http\Controllers\Concerns\ResolvesTaskAccess;
use App\Models\Label;
use App\Models\Task;
use App\Models\SpaceMember;
use App\Services\Ai\AiAssistException;
use App\Services\Ai\AiSettings;
use App\Services\Ai\TaskDayPlanner;
use App\Services\Ai\TaskPlanExtractor;
use App\Services\Ai\TaskPlanPrompts;
use App\Services\Ai\TaskDayPlanPrompts;
use App\Services\Ai\TaskStepSuggester;
use App\Services\CalendarWindow;
use App\Services\PlannerBacklog;
use App\Services\PlannerWeek;
use App\Services\TaskSpaceService;
use App\Services\TaskAccessDenied;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Auth;
use App\Support\Database;
use App\Support\DroppedDocument;
use App\Support\PlanWithAiLimits;
use Illuminate\Http\UploadedFile;

final class TaskAiController extends Controller
{
    use ResolvesTaskAccess;
    use ReadsPlannerFacts;
    use AnswersAiCalls;

    /**
     * Suggest the first few actions for one task.
     *
     * POST /tasks/items/{task}/steps
     *
     * ⚠️ IT SUGGESTS AND STOPS. Nothing is created here: the answer is a list of
     * strings the drawer shows for approval, and the reader's accepted ones are
     * written through the ordinary sub-task create afterwards. A button that
     * silently added seven sub-tasks would be the product doing work on somebody's
     * board without being asked, and would have to be undone by hand seven times.
     *
     * ⚠️ EDIT ON THE TASK'S SPACE IS REQUIRED, and asserted through the service
     * rather than assumed from the route gate. What this offers is the first
     * half of an act that ends in creating sub-tasks; offering it to somebody
     * who could not then accept any of them would be a button that always
     * fails, and a billed call each time it did.
     *
     * ⚠️ IT TAKES THE DESCRIPTION FROM THE REQUEST WHEN ONE IS SENT, and that
     * is not laziness about reading the row. The description saves on a blur,
     * and pressing a button is not a blur — so a reader who writes three
     * paragraphs of context and then asks for steps would, reading the stored
     * row, be answered about a task that no longer says what it says, with
     * nothing on screen to explain why. What the reader is looking at is what
     * they are asking about.
     *
     * ⚠️ IT IS THEIR OWN TEXT AND IT GOES NOWHERE BUT A PROMPT. Nothing here
     * stores it, and the same reader could put any text on this task through
     * /update in any case, so accepting it grants no capability — it removes a
     * round trip and a race. Capped, because it is prepended to a billed call.
     *
     * @param Request $request
     * @param int $task
     * @return JsonResponse
     */
    public function steps(Request $request, int $task): JsonResponse
    {
        $found = $this->findTaskOr404($task);

        // ⚠️ `canEditTask()`, NOT `canEdit($spaceId)`. A task lives on several
        // spaces at once — `task_space_links` — and asking about its HOME space
        // alone would refuse somebody who holds edit through one of the others.
        if (!$this->access()->canEditTask($found, $this->adminId())) {
            return $this->denied(TaskAccessDenied::needsRole(
                (int) $found->space_id,
                $this->adminId(),
                SpaceMember::ROLE_EDITOR
            ));
        }

        try {
            $this->assertRateLimit();

            $steps = $this->service()->suggest(
                (string) $found->title,
                $this->describedAs($request, $found),
                $this->openStepTitles($found),
                (int) Auth::id()
            );

            return response()->json(['success' => true, 'steps' => $steps]);
        } catch (AiAssistException $e) {
            return $this->aiError($e);
        }
    }

    /**
     * Propose blocks for the free gaps in one day.
     *
     * POST /tasks/plan/suggest?day=YYYY-MM-DD
     *
     * ⚠️ IT SUGGESTS AND STOPS, the steps play's contract on a second surface.
     * Nothing is written here: the answer is a list of proposals the planner
     * draws as editable, individually-droppable rows, and the ones the reader
     * accepts go through the ordinary `POST /tasks/blocks` afterwards. There is
     * no AI-specific write path, and a button that silently booked six hours of
     * somebody's Thursday would have to be undone six times by hand.
     *
     * ⚠️ NO `,edit` ON THE ROUTE, AND NO PER-TASK CHECK EITHER — the opposite
     * of {@see steps()}, and for a reason that is the mirror image of its own.
     * Steps end in CREATING sub-tasks on somebody's board, so offering them to
     * an admin who could not accept any would be a button that always fails.
     * This ends in creating BLOCKS, which are personal: `/tasks/blocks` carries
     * no edit gate, every read and write of that table is `WHERE user_id = ?`,
     * and a viewer-role admin plans their own reading exactly as an editor
     * does. The tasks it reasons about are the reader's own plate, scoped by
     * `Task::visibleTo()` inside {@see \App\Services\MyTaskQuery}, so
     * there is no id here to mis-aim: the reader cannot ask about a task they
     * cannot already see, because they do not choose the pool at all.
     *
     * ⚠️ A POST DESPITE WRITING NOTHING, for {@see steps()}'s reason: it is
     * billed and rate-limited, and a GET would be prefetchable, retried on a
     * back button and cacheable by anything in front of it — each of which
     * spends somebody's monthly cap.
     *
     * ⚠️ THE TWO CERTAIN FAILURES ARE REFUSED BEFORE THE CALL, not after it.
     * An empty backlog and a day with no gap big enough are both knowable for
     * nothing, and both would come back from the model as "no blocks" — which
     * the service treats as a failure, correctly, but only after billing for
     * it. The same discipline as the cap check: refuse first, spend second.
     *
     * @param Request $request
     * @return JsonResponse
     */
    public function planDay(Request $request): JsonResponse
    {
        $adminId = $this->adminId();

        // ⚠️ THE SAME PARSE THE PLANNER PAGE MAKES, through CalendarWindow
        // rather than by hand — so `?day=` means one thing on both, and
        // `?day=2026-02-30` lands on today rather than on 2 March or a 500.
        // ⚠️ THE READER'S CLOCK, AND BEFORE THE WINDOW — the same pairing the
        // planner page makes, and for the same reason: `$shown` and `$today`
        // have to come from one clock or the plan is written about a day the
        // reader is not in. This file already asks HostClock elsewhere.
        $now = Carbon::instance(app(HostClock::class)->nowFor($adminId));

        $calendar = CalendarWindow::from(
            CalendarWindow::MODE_DAY,
            null,
            null,
            $request->query('day'),
            null,
            null,
            $now
        );

        $shown = $calendar->anchor->format('Y-m-d');
        $today = $now->format('Y-m-d');

        try {
            $this->assertRateLimit();

            // ⚠️ THE GATE BEFORE THE QUERIES, AND BEFORE THE TWO REFUSALS
            // BELOW. An instance that has not turned this on must answer 403
            // whatever the reader's backlog looks like — deciding "you have
            // nothing to plan" first would tell somebody with an empty week
            // that the feature works, and spend two reads finding it out.
            $planner = $this->planner();

            $day = $this->dayToPlan($adminId, $shown, $today, $now, $calendar->anchor->format('l'));
            $pool = $this->planPool($adminId, $shown, $today, $now);

            if ($pool === []) {
                return $this->nothingToPlan('no_tasks', __('app.ai_plan_no_tasks'));
            }

            if (!self::hasRoom($day['gaps'])) {
                return $this->nothingToPlan('no_gaps', __('app.ai_plan_no_gaps'));
            }

            $blocks = $planner->suggest($adminId, $pool, $day);

            // ⚠️ THE THIRD REFUSAL, AND THE ONLY BILLED ONE. A well-formed
            // answer that offers nothing — the model declining, or every row
            // dying in the sanitiser — is the model saying "nothing sensible
            // fits these gaps", which 4l1's first live day produced within the
            // hour of the feature landing (a real pool, a real gap, ten output
            // tokens of `{"blocks": []}`). It is told to the reader in this
            // surface's own words beside its two free siblings above — never
            // as `ai.error_invalid`'s "check your input", which blames input
            // that was fine.
            if ($blocks === []) {
                return $this->nothingToPlan('nothing_fit', __('app.ai_plan_nothing_fit'));
            }

            return response()->json([
                'success' => true,
                // ⚠️ SAID BACK, the `/tasks/plan/head` rule: a slow answer that
                // lands after the reader has stepped to another day can be told
                // from one about the day on screen, and dropped.
                'day' => $day,
                'blocks' => $blocks,
            ]);
        } catch (AiAssistException $e) {
            return $this->aiError($e);
        }
    }

    /**
     * Propose the tasks a pile of material is asking for.
     *
     * POST /tasks/plan/extract
     *
     * ⚠️ IT SUGGESTS AND STOPS, this controller's contract on a third surface.
     * The answer is a list of proposals the review panel draws as editable,
     * individually-droppable rows, and every one the reader keeps is created
     * afterwards through `POST /tasks/spaces/{space}/items` — the same endpoint
     * quick add posts to, with the same idempotency token and the same
     * validation. A button that filed twelve tasks unasked would have to be
     * undone twelve times, and the half nobody noticed would be found in a
     * fortnight.
     *
     * ⚠️ MULTIPART, NOT JSON, because the material is the point. Notes are
     * typed, but a brief is a PDF and a whiteboard is a photograph, and both go
     * to the model as themselves — Anthropic reads them natively, and anything
     * this application did to a PDF first would be a worse copy of that. What
     * it CANNOT read — `.docx`, `.csv`, a saved web page — is turned into text
     * here instead. {@see \App\Support\DroppedDocument}.
     *
     * ⚠️ EDIT ON THE DESTINATION BOARD IS REQUIRED, {@see steps()}'s rule and
     * for its reason: this ends in creating tasks there, so offering it to
     * somebody who could not accept a single one would be a button that always
     * fails and a billed call each time it did. The board is also what decides
     * the WORKSPACE the call is charged to — `findSpaceOr404()` moves the
     * active tenant onto the row, exactly as every other write seam does.
     *
     * ⚠️ THE BOARD'S VOCABULARY IS SENT AND IT IS A CLOSED LIST. Sections and
     * labels are offered by id and re-checked by id on the way back, so nothing
     * here can invent a label or aim a task at another board's column. The DONE
     * sections are held back from the offer: filing into one COMPLETES the task
     * on arrival — `TaskService::insert()` calls `markComplete()` when the
     * section says so — and a proposal that closed work the moment it was
     * written down would be the one row a reviewer would never think to check.
     *
     * ⚠️ THE THREE CERTAIN FAILURES ARE REFUSED BEFORE THE CALL. Nothing
     * dropped, too many files, a file nothing can read: each is knowable for
     * free, and each sent anyway comes back from the provider as `invalid` —
     * "the AI request could not be completed" — having cost real money to say
     * what a comparison could have said. {@see planDay()}'s discipline: refuse
     * first, spend second.
     *
     * ⚠️ AND THE MATERIAL IS UNTRUSTED. It is a forwarded email, a supplier's
     * document, a filename somebody else chose; the prompt fences and labels
     * every block of it and says so out loud, and the reviewer approving each
     * row is the control that actually holds. {@see TaskPlanPrompts}.
     *
     * @param Request $request
     * @return JsonResponse
     */
    public function planFromMaterial(Request $request): JsonResponse
    {
        $space = $this->findSpaceOr404((int) $request->input('space_id'));

        if (!$this->access()->canEdit((int) $space->id, $this->adminId())) {
            return $this->denied(TaskAccessDenied::needsRole(
                (int) $space->id,
                $this->adminId(),
                SpaceMember::ROLE_EDITOR
            ));
        }

        try {
            $this->assertRateLimit();

            // ⚠️ THE GATE BEFORE THE FREE REFUSALS, `planDay()`'s order and for
            // its reason. A workspace that has not turned this on must answer
            // 403 whatever was dropped — telling somebody who dropped nothing
            // that they dropped nothing would report the feature as working on
            // an instance where it is off.
            $extractor = new TaskPlanExtractor(
                app(HostAi::class),
                $this->usableInstructions(),
                app()->getLocale(),
            );

            $text = trim((string) $request->input('text', ''));
            $dropped = $this->droppedFiles($request);

            if (isset($dropped['refusal'])) {
                return $this->nothingToPlan($dropped['refusal'], __('app.ai_extract_' . $dropped['refusal'], [
                    'max' => PlanWithAiLimits::files(),
                    'size' => PlanWithAiLimits::fileMegabytes(),
                    'name' => $dropped['file'],
                ]));
            }

            if ($text === '' && $dropped['files'] === [] && $dropped['documents'] === []) {
                // ⚠️ AN EMPTY REQUEST IS NOT ALWAYS AN EMPTY DROP. Past
                // `post_max_size` PHP discards the body and hands the
                // application no text, no files and no error at all — so a
                // reader who dropped ten megabytes would be told "there is
                // nothing to read yet", the most confusing sentence available.
                // The header they sent is the one thing that survives.
                if (PlanWithAiLimits::bodyWasDiscarded($request)) {
                    return $this->nothingToPlan('files_too_big', __('app.ai_extract_files_too_big'));
                }

                return $this->nothingToPlan('no_material', __('app.ai_extract_no_material'));
            }

            // ⚠️ THE READER'S OWN DAY, NOT THE SERVER'S. "by Friday" in a brief
            // is resolved against the date it is where the person reading it
            // is; `app.timezone` is the STORAGE zone and answering with it puts
            // a whole team an hour — or a day — out. The rule the product states
            // at length: ask HostClock, never config('app.timezone').
            $today = app(HostClock::class)->nowFor($this->adminId());

            // ⚠️ READ ONCE AND SPENT TWICE, deliberately: the model is offered
            // exactly the lists the panel then draws its pickers from. Two
            // reads could differ by a label somebody added between them, and
            // the panel would draw an id the model chose and cannot name.
            $vocabulary = $this->vocabularyOf($space);

            $tasks = $extractor->extract(
                $text,
                $dropped['files'],
                $dropped['documents'],
                $vocabulary,
                $today->format('Y-m-d'),
                $today->format('l'),
                $this->adminId()
            );

            // ⚠️ THE ONE BILLED REFUSAL, AND IT IS NOT AN ERROR. A well-formed
            // answer holding no tasks is the model saying "this material asks
            // for no work" — a signed invoice, a newsletter, a photograph of a
            // wall — which is a true and useful sentence. Dressed as
            // `ai.error_invalid`'s "check your input" it would blame material
            // that was perfectly fine.
            if ($tasks === []) {
                return $this->nothingToPlan('nothing_found', __('app.ai_extract_nothing_found'));
            }

            return response()->json([
                'success' => true,
                // ⚠️ SAID BACK, `/tasks/plan/suggest`'s rule: a slow answer that
                // lands after the reader has changed the destination board can
                // be told from one about the board on screen, and dropped —
                // which matters more here, because the section and label ids in
                // it belong to the board that was asked about.
                'space_id' => (int) $space->id,
                'tasks' => $tasks,
                // What the panel draws its section and label pickers from, so a
                // reader correcting a proposal chooses from the same closed
                // list the model was offered.
                'sections' => $vocabulary['sections'],
                'labels' => $vocabulary['labels'],
            ]);
        } catch (AiAssistException $e) {
            return $this->aiError($e);
        }
    }

    /**
     * What was dropped, split into what the model reads and what we read.
     *
     * ⚠️ IT ANSWERS A REFUSAL RATHER THAN THROWING. Every one of these is a
     * sentence about the reader's own drop — five files is the limit, that one
     * is too big, nothing here can read a `.pages` — and each has its own words
     * in the panel. An exception would collapse them into the AI stack's
     * generic failure, which names the wrong thing to fix.
     *
     * ⚠️ AND EACH REFUSAL NAMES ITS OWN CAUSE AND ITS OWN FILE. One slug for
     * three unrelated problems — an upload PHP refused, a format nothing here
     * reads, and a supported file that turned out to be EMPTY — told a reader
     * who had dropped a good PDF beside a blank `notes.txt` that "PDFs, images,
     * Word, text and CSV work", which is true, is about the wrong file, and
     * names the format of a file whose format was fine.
     *
     * @param Request $request
     * @return array{files: array<int, array{contents: string, media_type: string, name: string}>, documents: array<int, array{name: string, text: string}>}|array{refusal: string, file: string}
     */
    private function droppedFiles(Request $request): array
    {
        $uploads = $request->file('files');
        $uploads = $uploads === null ? [] : (is_array($uploads) ? $uploads : [$uploads]);

        if (count($uploads) > PlanWithAiLimits::files()) {
            return self::refuses('too_many_files');
        }

        $files = [];
        $documents = [];
        $total = 0;

        foreach ($uploads as $upload) {
            if (!$upload instanceof UploadedFile) {
                return self::refuses('file_unreadable');
            }

            $named = (string) $upload->getClientOriginalName();

            if (!$upload->isValid()) {
                // ⚠️ PHP'S OWN VERDICT, NOT A GUESS. `UPLOAD_ERR_INI_SIZE` and
                // `UPLOAD_ERR_FORM_SIZE` are a file too big for this machine,
                // which is a size sentence — and it is reachable on any stock
                // install, where `upload_max_filesize` is 2 MB and lower than
                // anything this surface would refuse for itself.
                $tooBig = in_array(
                    $upload->getError(),
                    [UPLOAD_ERR_INI_SIZE, UPLOAD_ERR_FORM_SIZE],
                    true
                );

                return self::refuses($tooBig ? 'file_too_big' : 'file_unreadable', $named);
            }

            $size = (int) $upload->getSize();

            if ($size > PlanWithAiLimits::fileBytes()) {
                return self::refuses('file_too_big', $named);
            }

            $total += $size;

            // ⚠️ THE TOTAL AS WELL AS EACH FILE, and the total is the one that
            // bites: base64 inflates by a third and the provider rejects the
            // WHOLE request rather than the offending attachment, so five files
            // that each fit can still be a billed 400 together.
            if ($total > PlanWithAiLimits::totalBytes()) {
                return self::refuses('files_too_big');
            }

            // ⚠️ ONE PLACE DECIDES WHAT THIS SURFACE ACCEPTS, and it is the
            // helper — which also asks the attachments' own blocked-extension
            // list. Re-deriving the same question inline is how the two come
            // to disagree.
            if (!DroppedDocument::isReadable($upload)) {
                return self::refuses('file_unreadable', $named);
            }

            if (DroppedDocument::isAttachable((string) $upload->getMimeType())) {
                $files[] = [
                    'contents' => (string) file_get_contents($upload->getRealPath()),
                    'media_type' => (string) $upload->getMimeType(),
                    'name' => $named,
                ];

                continue;
            }

            $text = DroppedDocument::text($upload);

            // ⚠️ READABLE AND YET EMPTY IS ITS OWN ANSWER. `isReadable()` has
            // already said the format is one we take, so a null here is a blank
            // file, an all-markup web page, or a `.docx` that is not a zip —
            // "this one has nothing in it", never "we do not read these".
            if ($text === null) {
                return self::refuses('file_empty', $named);
            }

            $documents[] = ['name' => $named, 'text' => $text];
        }

        return ['files' => $files, 'documents' => $documents];
    }

    /**
     * One refusal from {@see droppedFiles()}, and which file earned it.
     *
     * @param string $code
     * @param string $named The client's filename, or empty where no one file is
     *        to blame — too many of them, or too much altogether.
     * @return array{refusal: string, file: string}
     */
    private static function refuses(string $code, string $named = ''): array
    {
        return ['refusal' => $code, 'file' => $named];
    }

    /**
     * The closed lists one board offers a proposal.
     *
     * ⚠️ THE DONE SECTIONS ARE NOT IN IT — see {@see planFromMaterial()}. The
     * quick-add box takes the other decision and OFFERS them, saying out loud
     * what filing into one does; that is right for somebody typing one task and
     * wrong for a machine filling twenty rows a reader will skim.
     *
     * @param \App\Models\Space $space
     * @return array{name: string, sections: array<int, array{id: int, name: string}>, labels: array<int, array{id: int, name: string}>}
     */
    private function vocabularyOf($space): array
    {
        $sections = app(TaskSpaceService::class)->sectionsFor((int) $space->id)
            ->reject(fn ($section): bool => (bool) $section->is_done_section)
            ->take(TaskPlanPrompts::MAX_VOCABULARY)
            ->map(fn ($section): array => [
                'id' => (int) $section->id,
                'name' => (string) $section->name,
            ])->values()->all();

        // access-checked: the space was resolved through Space::visibleTo() and
        // edit was asserted above. Its own labels plus the org-wide ones, which
        // is exactly the allowlist TaskService::setLabels() builds — an offer
        // wider than that would be a proposal the create then refuses.
        // ⚠️ CAPPED, LIKE EVERY OTHER LIST THIS SURFACE SENDS. Nothing in the
        // product bounds how many labels a workspace accumulates, and every one
        // of them would be a line in a BILLED prompt on every press, plus a
        // checkbox chip on every proposed row — a board with four hundred makes
        // the review panel unusable and the call needlessly expensive. The same
        // ceiling the sections get, for the same reason MAX_TASKS has one.
        $labels = Label::query()
            ->usableOn((int) $space->id)
            ->orderBy('name')
            ->limit(TaskPlanPrompts::MAX_VOCABULARY)
            ->get(['id', 'name'])
            ->map(fn ($label): array => [
                'id' => (int) $label->id,
                'name' => (string) $label->name,
            ])->all();

        return [
            'name' => (string) $space->name,
            'sections' => $sections,
            'labels' => $labels,
        ];
    }

    /**
     * The day's shape, as the model is told it and as the panel redraws it.
     *
     * ⚠️ `now` IS THE FRAME'S START ON ANY DAY BUT TODAY. A Thursday planned on
     * Tuesday has no part that has already gone, and carrying the real clock
     * into it would cost the reader that day's whole morning. A day in the PAST
     * is treated the same way rather than refused: the manual drag plans one
     * without complaint, and a rule this surface enforced alone would be a
     * button that works on the calendar beside it and not here.
     *
     * ⚠️ AND ON TODAY IT IS ROUNDED UP TO THE STEP. Rounding down would offer a
     * block starting a minute or two ago, which `/tasks/blocks` accepts and
     * nobody can act on.
     *
     * @param int $adminId
     * @param string $shownYmd `Y-m-d`, the day being planned.
     * @param string $todayYmd `Y-m-d`.
     * @param Carbon $now The clock, read once by the caller.
     * @param string $weekday The day's name, for the prompt.
     * @return array<string, mixed>
     */
    private function dayToPlan(int $adminId, string $shownYmd, string $todayYmd, Carbon $now, string $weekday): array
    {
        $facts = $this->plannerDay($adminId, $shownYmd);
        $window = $facts['window'];

        // ⚠️ ALL THREE, MERGED — a block planned over a meeting is one hour of
        // the reader's day and two rows on the clock, and a booked timed task is
        // taken too (owner, 2026-09-29). PlannerWeek folds the overlap.
        $spans = $this->busySpans($adminId, $shownYmd, $facts);

        $clock = $shownYmd === $todayYmd
            ? self::roundUpToStep(($now->hour * 60) + $now->minute)
            : $window['start'];

        $from = max($window['start'], $clock);

        return [
            // ⚠️ `day`, THE KEY `/tasks/plan/head` ALREADY ANSWERS WITH, and
            // one key rather than two saying the same date: planner.js drops a
            // reply that names a day other than the one on screen, and a second
            // spelling here would be a second thing for it to check.
            'day' => $shownYmd,
            'weekday' => $weekday,
            'now' => $from,
            'frame_start' => $window['start'],
            'frame_end' => $window['end'],
            'spans' => $spans,
            // ⚠️ ONE IMPLEMENTATION OF THE INTERVAL ARITHMETIC, in PlannerWeek,
            // called from three places that must agree: the guard below, the
            // prompt's gap list, and the sanitiser that bounds what comes back.
            //
            // ⚠️ AND EVERY START ROUNDED UP ONTO THE STEP. A meeting ending at
            // 11:07 leaves a gap whose first minute no block may begin at: the
            // sanitiser snaps a proposed start to the nearest five, so a model
            // that took the offer literally would have 11:07 read as 11:05 —
            // inside the meeting — and its row dropped. On a day with one gap
            // that is a billed 502 for an answer that did as it was told.
            // {@see TaskDayPlanPrompts::onStep()}; the same call is made where
            // TaskDayPlanner re-derives these, so the menu, the guard below and
            // the clamp are one list. The FREE figure is deliberately not put
            // through it — see the note on that method: capacity is arithmetic
            // about the day, not a menu of places to start.
            'gaps' => TaskDayPlanPrompts::onStep(
                PlannerWeek::freeGaps($from, $window['end'], $spans)
            ),
            'free' => PlannerWeek::freeMinutes($clock, $window['start'], $window['end'], $spans),
        ];
    }

    /**
     * The tasks worth describing, in the order urgency puts them.
     *
     * ⚠️ OVERDUE, TODAY, THEN THE WEEK — AND NOT `undated`. Work nobody dated
     * is work the model should not date either; the decision is the design
     * doc's, and it is also what keeps the pool cap from being a lottery, since
     * the undated pile is usually the longest one a reader has.
     *
     * ⚠️ THE ORDER IS THE CAP. {@see TaskDayPlanner::capPool()} takes the first
     * forty of this list, so a backlog too long to describe loses its least
     * urgent rows rather than an arbitrary slice.
     *
     * ⚠️ FINISHED WORK IS ALREADY GONE — {@see PlannerBacklog::group()} drops
     * it — so nothing here has to ask again.
     *
     * ⚠️ AND SO IS WORK WHOSE HOURS ARE ALREADY FOUND. A row with as much time
     * set aside as it was thought to need has nothing left for this play to
     * place, the prompt already says so ("if that is nothing, leave it out") —
     * and a reader whose whole plate is in that state would otherwise send a
     * full pool, get `{"blocks": []}` back, and be charged for a 502 `invalid`.
     * Dropping them here turns that into the free `no_tasks` 422, which is also
     * the truer sentence: there is nothing left to plan into this day.
     *
     * ⚠️ THE PREDICATE IS THE ONE THE PAGE ALREADY DRAWS WITH, boundary for
     * boundary — `$isFullyPlanned` in tasks/plan.blade.php and
     * `TasksPlanner.fullyPlanned()` in planner.js, which is what makes a row
     * sink to the foot of its pile. With an estimate it is "at least as much
     * set aside as the work was thought to need"; with none there is no
     * remainder to measure, so the first block set aside IS the answer. Three
     * statements of one rule is two too many, and it is recorded as a residual:
     * they must move together.
     *
     * @param int $adminId
     * @param string $shownYmd `Y-m-d`, the day being planned.
     * @param string $todayYmd `Y-m-d`.
     * @param Carbon $now The clock, read once by the caller.
     * @return array<int, array<string, mixed>>
     */
    private function planPool(int $adminId, string $shownYmd, string $todayYmd, Carbon $now): array
    {
        $backlog = $this->plannerPlate($adminId, $shownYmd, $todayYmd, $now)['backlog'];
        // ⚠️ THE PLAN THAT STILL STANDS, from the day being planned forward —
        // never every day there ever was. The model is being asked what to put
        // in front of this reader, and a task whose only block sat on a Saturday
        // that came and went is not spoken for: counting it would drop the row
        // out of the pool entirely, so the one screen that could have caught up
        // on it would refuse to suggest it. The page beside this draws from the
        // same read, which is what keeps the pool and the piles one answer.
        $planned = $this->standingPlanMinutes(
            $this->standingPlanFacts($adminId, $backlog, $shownYmd)
        );

        $words = [
            PlannerBacklog::GROUP_OVERDUE => 'overdue',
            // ⚠️ THE CONSTANT, because TaskDayPlanner::capPool() matches on this
            // exact word to keep slots back for today's pile. Two spellings of
            // it would make the reservation silently stop reserving.
            PlannerBacklog::GROUP_TODAY => TaskDayPlanPrompts::GROUP_TODAY,
            PlannerBacklog::GROUP_WEEK => 'due this week',
        ];

        $pool = [];
        $aiOn = [];

        foreach ($words as $group => $said) {
            foreach ($backlog[$group] ?? [] as $task) {
                $id = (int) $task->id;

                if (self::fullyPlanned($task->duration_minutes, $planned[$id] ?? 0)) {
                    continue;
                }

                // ⚠️ THE OWNING WORKSPACE'S SWITCH, NOT THE ACTIVE ONE'S. The
                // plate spans every workspace the reader is in; a task whose
                // own workspace has the tasks AI off never reaches the model.
                $tenant = (int) $task->tenant_id;
                if (!($aiOn[$tenant] ??= AiSettings::noteActionsFor($tenant)['tasks'])) {
                    continue;
                }

                $pool[] = [
                    'id' => $id,
                    'title' => (string) $task->title,
                    'group' => $said,
                    'due' => $task->due_date?->format('Y-m-d'),
                    'priority' => $task->priority,
                    'estimate' => $task->duration_minutes,
                    'planned' => (int) ($planned[$id] ?? 0),
                ];
            }
        }

        return $pool;
    }

    /**
     * Whether a task has already found all the hours it was going to need.
     *
     * ⚠️ THE BROWSER AND THE BLADE SAY THE SAME THING, and the three must agree
     * — `TasksPlanner.fullyPlanned()` sinks the row on a drop and
     * `$isFullyPlanned` in tasks/plan.blade.php sorts the pile on a reload. A
     * fourth reading of "fully planned" here would put a task in front of the
     * model that the page beside it has already retired.
     *
     * @param mixed $estimate `duration_minutes` on the task, or null.
     * @param int $planned Minutes already set aside for it.
     * @return bool
     */
    private static function fullyPlanned($estimate, int $planned): bool
    {
        $wanted = is_numeric($estimate) ? (int) $estimate : 0;

        return $wanted > 0 ? $planned >= $wanted : $planned > 0;
    }

    /**
     * Whether any gap could hold the shortest block this surface proposes.
     *
     * @param array<int, array{0: int, 1: int}> $gaps
     * @return bool
     */
    private static function hasRoom(array $gaps): bool
    {
        foreach ($gaps as [$start, $end]) {
            if (($end - $start) >= TaskDayPlanPrompts::MIN_BLOCK_MINUTES) {
                return true;
            }
        }

        return false;
    }

    /** The next multiple of the block step at or after a minute. */
    private static function roundUpToStep(int $minutes): int
    {
        $step = TaskDayPlanPrompts::STEP_MINUTES;

        return (int) (ceil($minutes / $step) * $step);
    }

    /**
     * "There is nothing here to plan" — a refusal this surface owns.
     *
     * ⚠️ NOT ROUTED THROUGH {@see aiError()}, deliberately. Nothing failed and
     * nothing was billed: an empty backlog and a full day are facts about the
     * reader's week, not about the AI stack, and dressing them as `invalid`
     * would put "the AI request could not be completed" in front of somebody
     * whose day is simply already full. So the codes and the sentences are this
     * surface's own — the shape {@see AiAssistException} itself sanctions for a
     * surface that raises codes beside the stack's — and the status is 422
     * rather than a 5xx, because the request was fine.
     *
     * ⚠️ AND `planFromMaterial()` RAISES ITS OWN SIX THROUGH THE SAME DOOR,
     * for the same reason: five files is the limit, that document is too big,
     * nothing here can read a `.pages`, this invoice asks for no work. None of
     * them is a broken AI stack, and four of the six are refused before a penny
     * is spent.
     *
     * @param string $code `no_tasks` | `no_gaps` | one of this surface's own.
     * @param string $message
     * @return JsonResponse
     */
    private function nothingToPlan(string $code, string $message): JsonResponse
    {
        return response()->json([
            'success' => false,
            'error' => $code,
            'message' => $message,
        ], 422);
    }

    /**
     * The description to reason about: the reader's live text where they sent
     * it, the stored one otherwise.
     *
     * ⚠️ AN ABSENT KEY IS NOT AN EMPTY DESCRIPTION. A caller that sends nothing
     * — the right-click menu one day, a script — means "use what is stored";
     * only a string that was actually sent replaces it. A blank string IS a
     * real answer, though: a reader who has just cleared the box is telling us
     * the context is gone.
     *
     * @param Request $request
     * @param Task $task
     * @return string|null
     */
    private function describedAs(Request $request, Task $task): ?string
    {
        $sent = $request->input('description');

        if (!is_string($sent)) {
            return $task->description;
        }

        return mb_substr($sent, 0, self::MAX_DESCRIPTION);
    }

    /**
     * The most of a reader's description that reaches the prompt.
     *
     * ⚠️ ABOVE THE 2000 THE PROMPT ITSELF TRIMS TO, deliberately. This is the
     * bound on what the REQUEST may carry — a guard against somebody posting a
     * megabyte — and the prompt's own cap is what decides how much is worth
     * paying for. Two different questions, two different numbers.
     */
    private const MAX_DESCRIPTION = 20000;

    /**
     * The titles of the task's open sub-tasks.
     *
     * ⚠️ SENT SO A SECOND PRESS ASKS "WHAT ELSE", not "start over". A reader who
     * presses this again has usually accepted some steps and wants the rest;
     * proposing the same three back is the answer that makes the button feel
     * broken.
     *
     * ⚠️ OPEN ONES ONLY. A step already ticked off is not a step the task still
     * needs, and listing it would spend the model's attention on avoiding work
     * that is done.
     *
     * @param Task $task
     * @return array<int, string>
     */
    private function openStepTitles(Task $task): array
    {
        return $task->subtasks()
            ->open()
            ->inSiblingOrder()
            ->limit(20)
            ->pluck('title')
            ->map(static fn ($title): string => (string) $title)
            ->all();
    }

    /**
     * @return TaskStepSuggester
     * @throws AiAssistException 'disabled' where the instance has not set it up.
     */
    private function service(): TaskStepSuggester
    {
        return new TaskStepSuggester(
            app(HostAi::class),
            $this->usableInstructions(),
            app()->getLocale(),
        );
    }

    /**
     * @return TaskDayPlanner
     * @throws AiAssistException 'disabled' where the instance has not set it up.
     */
    private function planner(): TaskDayPlanner
    {
        return new TaskDayPlanner(
            app(HostAi::class),
            $this->usableInstructions(),
            app()->getLocale(),
        );
    }

    /**
     * The instance's module instructions, or a refusal.
     *
     * ⚠️ ONE SWITCH FOR BOTH SURFACES, which is what the settings tab promises:
     * `ai_tasks_enabled` plus the instance's key turns the module's AI on, and
     * there is deliberately no per-button flag to fall out of step with it.
     *
     * ⚠️ `configured()`, NOT `available()`, AND THAT DISTINCTION IS LOAD-BEARING.
     * This gate is the instance's 403 — "AI is not set up here" — and it is
     * asked BEFORE the two free 422s. The monthly cap is a 429 and belongs
     * after them, inside `suggest()`, because a reader with an empty day should
     * hear "there is nothing to plan into this day" rather than "the monthly
     * limit has been reached". Asking `available()` here collapsed the two and
     * answered 403 to a capped reader; `PlannerAutoPlanTest` caught it.
     *
     * The instructions themselves are still the module's business, because they
     * are part of its prompt rather than part of the transport.
     *
     * @return string
     * @throws AiAssistException 'disabled'
     */
    private function usableInstructions(): string
    {
        if (!app(HostAi::class)->configured()) {
            throw new AiAssistException('disabled');
        }

        return AiSettings::forModule('tasks')->instructions;
    }
}
