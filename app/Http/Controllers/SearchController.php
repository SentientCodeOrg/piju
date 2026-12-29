<?php

/**
 * Search Controller
 *
 * "Where is that task" — across every space the reader may see, rather than
 * inside the one they happen to be looking at.
 *
 * ⚠️ AND "WHERE IS THAT NOTE", which is the same question about the other half
 * of a board. Both are searched, and both are labelled: a result list that
 * mixed them would offer two things that behave differently — one opens a
 * drawer over your work, the other opens a page of the board's knowledge —
 * under one undifferentiated heading.
 *
 * ⚠️ AND "WHERE IS THAT FILE", which is the third thing a board holds. The
 * file cabinet answers it one board at a time ({@see \App\Services\SpaceFileLister});
 * nothing answered it across boards, and a receipt somebody remembers the month
 * of and not the card is exactly what a module-wide search is for.
 *
 * ⚠️ NOTES AND FILES ANSWER TO THE TERM AND TO THE BOARD, AND TO NOTHING ELSE.
 * The rest of the task filters are about work — an assignee, a priority, a
 * deadline — and neither a note nor an attachment has any of them, so a search
 * narrowed by one of those is a question about tasks and the other two sections
 * stand down rather than ignoring the narrowing and looking broken.
 *
 * ⚠️ THE BOARD IS THE ONE EXCEPTION, and it is the exception because a note and
 * a file both HAVE one. `?space=` is the pill a reader reaches for first — "the
 * thing I am after is on that board" — and a filter that silently emptied two of
 * the three sections would answer a question nobody asked. {@see SpaceFilters::narrowsBeyond()}
 * is that line — asked here with `['space']` — and {@see SpaceFilters::isActive()}
 * is the coarser one it replaced. Neither counts the search itself.
 *
 * ⚠️ AND A CALLER MAY ASK FOR FEWER THAN THREE. `?kinds=note,file` is what the
 * quick-search modal's pills send, and it is a narrowing of the WORK DONE rather
 * than of the answer: a section nobody asked for costs no query. An absent
 * parameter is all three, so every existing link keeps its meaning.
 * {@see kinds()}.
 *
 * ⚠️ A FILE IS REACHED THROUGH ITS TASK, and that is its whole access story:
 * {@see Attachment::scopeVisibleTo()} selects through `Task::visibleTo()`,
 * so a file on a private board cannot be searched into view by anybody holding
 * the module — the same 404-by-construction scope the other two halves use.
 *
 * @package App\Http\Controllers
 */

namespace App\Http\Controllers;

use App\Services\SpaceNavigation;

use App\Support\LikeSearch;
use App\Contracts\HostClock;
use App\Contracts\HostDirectory;
use App\Http\Controllers\Controller;
use App\Http\Controllers\Concerns\RendersAppScreen;
use App\Http\Controllers\Concerns\ResolvesTaskAccess;
use App\Models\Task;
use App\Models\Attachment;
use App\Models\Label;
use App\Models\Note;
use App\Models\Space;
use App\Services\Admin\AvatarService;
use App\Services\PersonInitials;
use App\Services\SearchScreen;
use App\Services\SpaceFilters;
use App\Services\ViewState;
use App\Support\Tenancy\Workspaces;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Inertia\Response as InertiaResponse;

class SearchController extends Controller
{
    use ResolvesTaskAccess;
    use RendersAppScreen;

    /**
     * The most results one page shows.
     *
     * ⚠️ A cap the reader is TOLD about. A silently truncated result list reads
     * as "that is everything", which is the one thing a search must never say
     * when it is not true — the view prints the limit when it is reached.
     */
    private const LIMIT = 100;

    /**
     * The three halves of a board a search can answer with.
     *
     * ⚠️ THE ORDER IS THE ANSWER'S ORDER, and it is not alphabetical: tasks,
     * then notes, then files — see the notes in {@see results()}. Naming it once
     * is what keeps {@see kinds()} from having to restate it.
     *
     * @var array<int, string>
     */
    private const KINDS = ['task', 'note', 'file'];

    /**
     * GET /search
     *
     * ⚠️ ANSWERS INERTIA NOW (work surfaces page 6). Every query this method
     * runs is unchanged — the same over-fetch-by-one, the same per-space
     * `canEdit` map, the same `kindPills()`/`spaceHeadings()`/
     * `filterVocabulary()` calls — {@see SearchScreen::for()} and
     * {@see SearchScreen::filterPanel()} only re-read what is already sitting
     * in memory by the time they run. See `scratchpad/search-props-contract.md`.
     *
     * @param Request $request
     * @return InertiaResponse
     */
    public function index(Request $request): InertiaResponse
    {
        $adminId = $this->adminId();
        $filters = SpaceFilters::from($request->query());
        // ⚠️ THE SAME `?kinds=` THE MODAL SENDS, answered by the same method.
        // This page is where a reader lands when the quick box was not enough,
        // and arriving to find the narrowing they had quietly dropped is the
        // trip costing them the thing it was for.
        $kinds = $this->kinds($request);
        $found = $this->answer($filters, $kinds, $adminId);

        $results = $found['tasks'];

        // One over the limit was fetched purely to answer "is there more?".
        $truncated = $results->count() > self::LIMIT;
        $page = $results->take(self::LIMIT);

        // Which of these the reader may act on, one answer per SPACE rather
        // than per row: this page spans spaces they may hold different roles
        // in, and the right-click menu has to draw itself against the right one
        // or it offers acts the server would refuse. TaskAccessService caches
        // per space, so a hundred results cost as many lookups as there are
        // distinct boards among them.
        $editableSpaces = $page->pluck('space_id')
            ->unique()
            ->mapWithKeys(fn ($spaceId): array => [
                (int) $spaceId => $this->access()->canEdit((int) $spaceId, $adminId),
            ])
            ->all();

        $notes = $found['notes'];
        $files = $found['files'];

        $notePage = $notes->take(self::LIMIT);
        $filePage = $files->take(self::LIMIT);
        $notesTruncated = $notes->count() > self::LIMIT;
        $filesTruncated = $files->count() > self::LIMIT;

        // ⚠️ THE ONE NARROWING THE PANEL BELOW DOES NOT CARRY, which is why
        // it is drawn as pills of its own rather than added to it. Every
        // other filter on this page has a control in
        // partials/filters.blade.php; `kinds` has none, and a search that
        // could only be told "files" by typing the parameter into the
        // address bar was the same gap the panel itself was built to close.
        $kindPills = $this->kindPills($filters, $kinds, [
            'task' => $page->count(),
            'note' => $notePage->count(),
            'file' => $filePage->count(),
        ]);

        // How to head each board's group, and how to say which board a note
        // or a file is on. {@see spaceHeadings()}.
        $spaceHeadings = $this->spaceHeadings($page, $notePage, $filePage, $adminId);

        // ⚠️ THE FILTER PANEL'S OWN VOCABULARY, and it is why this page is
        // more than a box now. Every one of these filters has ALWAYS been
        // applied here — matches() runs $filters->apply() — and the only
        // way to reach one was to type it into the address bar. The panel
        // that a board carries is the control that was missing, not the
        // narrowing behind it. {@see filterVocabulary()}.
        $vocabulary = $this->filterVocabulary($adminId);

        // ⚠️ `liveSpaceIds` IS NO LONGER A PROP OF THIS PAGE. It becomes the
        // shared `live` prop on every Inertia visit ({@see \App\Http\Middleware\HandleInertiaRequests}
        // — 6d's file), so it is not read here at all any more.
        return $this->appScreen($request, 'App/Search', __('app.search'), [
            'spaces' => $found['spaces']->take(self::LIMIT)->values()->all(),
            ...SearchScreen::for(
                $filters,
                $kinds,
                $page,
                $notePage,
                $filePage,
                $truncated,
                $notesTruncated,
                $filesTruncated,
                $editableSpaces,
                $spaceHeadings,
                $kindPills,
                self::LIMIT,
                // ⚠️ THE READER'S OWN NOW, NEVER `Carbon::now()` — a due date
                // on this page said "Today" or "3 days ago" is a question
                // about whoever is reading it. {@see SearchScreen::for()}'s
                // own note; only `taskRows()` reads it.
                Carbon::instance(app(HostClock::class)->nowFor($adminId)),
            ),
            'filters' => fn (): array => SearchScreen::filterPanel($filters, $vocabulary),
        ]);
    }

    /**
     * The same search, for the modal that opens over whatever you were doing.
     *
     * GET /search/results
     *
     * ⚠️ A READ, and gated exactly like the page it mirrors: same scope, same
     * cap, same refusal to answer an empty term. It is not a second search —
     * it is {@see matches()} with a different envelope, so the two cannot come
     * to disagree about what the reader may see.
     *
     * ⚠️ NO SPACE NAMES WITHOUT A TERM. An empty query answers with nothing
     * rather than with everything, or a modal opened by accident would list the
     * whole workspace's work.
     *
     * @param Request $request
     * @return JsonResponse
     */
    public function results(Request $request): JsonResponse
    {
        $adminId = $this->adminId();
        $filters = SpaceFilters::from($request->query());
        $kinds = $this->kinds($request);
        $found = $this->answer($filters, $kinds, $adminId);

        $results = $found['tasks'];
        $notes = $found['notes'];
        $files = $found['files'];

        $truncated = $results->count() > self::LIMIT;

        $page = $results->take(self::LIMIT);
        // ⚠️ CAPPED ONCE, COUNTED FROM THE CAPPED SET. `$notes` holds one over
        // the limit on purpose — that spare row answers "is there more?" and is
        // not a result, so a count taken before the take() would overstate every
        // truncated search by exactly one.
        $notePage = $notes->take(self::LIMIT);
        $filePage = $files->take(self::LIMIT);

        // ⚠️ THE SAME PER-SPACE ANSWER {@see index()} BUILDS, and it is here for
        // the same reason: the modal draws a ⋯ on every task row now, and the
        // menu behind it has to be drawn against what THIS reader may do on THAT
        // board. The modal opens over every screen in the product and spans every
        // board the reader belongs to, so there is no single answer to send —
        // one per distinct space among the rows, cached by TaskAccessService.
        $editableSpaces = $page->pluck('space_id')
            ->unique()
            ->mapWithKeys(fn ($spaceId): array => [
                (int) $spaceId => $this->access()->canEdit((int) $spaceId, $adminId),
            ])
            ->all();

        // ⚠️ WHICH WORKSPACE EACH BOARD IS IN, for the same reason the page
        // needs it: this list spans every workspace the reader belongs to,
        // and "My tasks" or "Marketing" on three rows names three different
        // boards. Null throughout for an account in one workspace.
        $headings = $this->spaceHeadings($page, $notePage, $filePage, $adminId);

        return $this->ok([
            'truncated' => $truncated || $found['spaces']->count() > self::LIMIT
                || $notes->count() > self::LIMIT
                || $files->count() > self::LIMIT,
            'limit' => self::LIMIT,
            // ⚠️ HOW MANY OF EACH, and the modal writes them onto the pills.
            // The rows arrive as ONE list — see below — so the browser could
            // only recover these by counting `kind` over three hundred rows it
            // has already been handed the shape of. A pill saying nothing is a
            // pill a reader presses to find out.
            //
            // ⚠️ A KIND NOBODY ASKED FOR COUNTS ZERO, not null: its query never
            // ran, and "0" beside a pill that is switched off is read as "off",
            // which is what it is.
            'counts' => [
                'task' => $page->count(),
                'note' => $notePage->count(),
                'file' => $filePage->count(),
            ],
            // ⚠️ ONE LIST, AND EVERY ROW SAYS WHAT IT IS. The modal is a
            // keyboard list somebody walks with the arrow keys; two lists would
            // be two walks. `kind` is what the browser draws the badge from —
            // it never guesses from the shape of the row.
            'results' => $found['spaces']->take(self::LIMIT)->map(fn (array $space): array => [
                'kind' => 'space', 'id' => $space['id'], 'title' => $space['name'],
                'space' => '', 'workspace' => $space['workspace'], 'done' => false, 'url' => $space['href'],
            ])->concat($page->map(fn (Task $task): array => [
                'kind' => 'task',
                'id' => (int) $task->id,
                'title' => (string) $task->title,
                // ⚠️ WHAT THE ROW'S ⋯ MAY OFFER, and it is presentation only —
                // every endpoint behind the menu refuses on its own. Sent per
                // row because this list spans boards the reader may hold
                // different roles in. {@see $editableSpaces}.
                'can_edit' => !empty($editableSpaces[(int) $task->space_id]),
                // ⚠️ NOT `kind`, WHICH IS ALREADY TAKEN by "task / note / file"
                // one line up. This is what the task IS — a plain task, a
                // milestone, an approval — and the menu draws a different row
                // for each: an approval is answered, not completed. The page's
                // own rows carry it as `data-task-type`.
                'task_type' => (string) $task->kind(),
                // Which board it is on: "where is that task" is the question
                // that opened this.
                'space' => (string) ($task->space?->name ?? ''),
                'workspace' => $headings[(int) $task->space?->id]['workspace'] ?? null,
                'done' => $task->completed_at !== null,
                // ⚠️ AND NO `due`. This carried one until round 4b-i and no
                // browser ever had a member to put it in: the vanilla driver's
                // own `interface Result` never named it, and the quick box
                // draws a title, a kind badge and the board — there is no
                // column for a date in a 680px row, and inventing one would be
                // a design change made by a port. `SearchScreen`'s own rows
                // are where a due chip belongs and where one already is. The
                // field is dropped rather than left shipping to nobody.
                // The product's one stable link to a task — it redirects to the
                // board with the drawer open, so a result lands ON the task
                // rather than near it.
                'url' => '/items/' . (int) $task->id . '/open',
            ])->values())
                // ⚠️ NOTES AFTER TASKS, always. The box is opened to find work
                // far more often than to find what was written about it, and a
                // list whose order changed with the term would be a list nobody
                // can learn.
                ->concat($notePage->map(fn (Note $note): array => [
                    'kind' => 'note',
                    'id' => (int) $note->id,
                    'title' => (string) $note->title,
                    'space' => (string) ($note->space?->name ?? ''),
                    'workspace' => $headings[(int) $note->space_id]['workspace'] ?? null,
                    'done' => false,
                    // The counterpart stable link: it resolves the note to the
                    // board's notes tab with that note open.
                    'url' => '/notes/' . (int) $note->id . '/open',
                ]))
                // ⚠️ AND FILES LAST, for the reason notes come second: the box
                // is opened to find work far more often than to find what was
                // attached to it, and a list whose order changed with the term
                // would be a list nobody can learn.
                ->concat($filePage->map(fn (Attachment $file): array => [
                    'kind' => 'file',
                    'id' => (int) $file->id,
                    'title' => (string) $file->original_name,
                    // ⚠️ THE BOARD, THROUGH THE TASK. An attachment has no space
                    // of its own — it hangs off a task, which hangs off a board
                    // — which is also the whole of why it is visible here.
                    // A note-owned file (a converted task's, plan 2026-10-02
                    // D1 A0) names its board through the note.
                    'space' => (string) ($file->task?->space?->name ?? $file->note?->space?->name ?? ''),
                    'workspace' => $headings[(int) ($file->task?->space?->id ?? $file->note?->space_id ?? 0)]['workspace'] ?? null,
                    'done' => false,
                    // ⚠️ THE FILE ITSELF, not the task it is on. Somebody who
                    // searched a filename wants the file; the task is one click
                    // further and named on the row.
                    'url' => '/attachments/' . (int) $file->id,
                ]))
                ->values()
                ->all(),
        ]);
    }

    /**
     * What each of the three halves has to say, running only what was asked.
     *
     * ⚠️ ONE FAN-OUT FOR BOTH SCREENS. The page and the modal ask the same
     * question of the same scope with the same cap — that is the whole reason
     * {@see results()} was built on {@see matches()} rather than on a second
     * query — and the `?kinds=` guard is part of that question. Two copies of
     * these three ternaries is how the two come to disagree about what a
     * switched-off section means.
     *
     * ⚠️ A PILL TURNED OFF IS A QUERY NEVER RUN, not a section drawn empty. A
     * reader narrowed to files pays for one LIKE rather than three.
     *
     * ⚠️ AND EACH COLLECTION STILL HOLDS ONE OVER THE LIMIT. The spare row is
     * how every caller answers "is there more?"; capping here would take that
     * away from both of them at once.
     *
     * ⚠️ PUBLIC FOR THE MCP `search` TOOL ({@see \App\Mcp\Tools\Search}), so
     * an agent's search and the modal's are one recipe.
     *
     * @param SpaceFilters $filters
     * @param array<int, string> $kinds
     * @param int $adminId
     * @return array{tasks: \Illuminate\Support\Collection, notes: \Illuminate\Support\Collection, files: \Illuminate\Support\Collection}
     */
    public function answer(SpaceFilters $filters, array $kinds, int $adminId): array
    {
        return [
            'spaces' => collect(SpaceNavigation::matching($filters, $adminId)),
            'tasks' => in_array('task', $kinds, true)
                ? $this->matches($filters, $adminId)
                : collect(),
            'notes' => in_array('note', $kinds, true)
                ? $this->noteMatches($filters, $adminId)
                : collect(),
            'files' => in_array('file', $kinds, true)
                ? $this->fileMatches($filters, $adminId)
                : collect(),
        ];
    }

    /**
     * GET /search/facets
     *
     * What the quick-search modal's two picking pills may offer.
     *
     * ⚠️ A SECOND ENDPOINT RATHER THAN TWO MORE VIEW VARIABLES. The modal is
     * included by the LAYOUT — it opens over every screen in the product — so
     * rendering the people and the boards into it would put two queries on every
     * page load in Tasks to fill a control most of those loads never open. This
     * is fetched once, the first time somebody opens the box, and held in the
     * tab from then on.
     *
     * ⚠️ NO LABELS AND NO FIELDS, which is why it does not simply return
     * {@see filterVocabulary()}. The modal offers a person and a board and
     * nothing else — everything past that is what the foot's "Advanced search"
     * link is for — and a label query run to be thrown away is a query.
     *
     * ⚠️ ACCESS-CHECKED THE SAME WAY THE PAGE'S PANEL IS. `visibleSpaceIds()`
     * is the scope every read here goes through, and the names come only from
     * boards inside it: a picker built from the whole `admins` table would name
     * people the reader shares no work with.
     *
     * @return JsonResponse
     */
    public function facets(): JsonResponse
    {
        $adminId = $this->adminId();

        return $this->ok([
            // ⚠️ RE-KEYED FROM 0. assignableAcross() keys by nothing in
            // particular today, but it is built from a map and one `array_filter`
            // away from being sparse — and a sparse PHP array is a JSON OBJECT,
            // which the browser would iterate in a different shape.
            'people' => array_values($this->assignableAcross(
                $this->access()->visibleSpaceIds($adminId)
            )),
            // ⚠️ WHICH WORKSPACE EACH BOARD IS IN, and null where there is
            // only one. Reads span every workspace the reader belongs to, so
            // this picker listed two "Marketing"s and — a personal space being
            // per workspace — their own board once per workspace, all
            // named "My tasks". The modal draws the workspace under the name
            // and matches its typing against both.
            //
            // Ordered by workspace first so the repeats sit together rather
            // than three identical rows apart in one alphabetical list.
            'spaces' => $this->spaceFacet($adminId),
        ]);
    }

    /**
     * The three kind pills, as links that toggle one each.
     *
     * ⚠️ LINKS, NOT A SCRIPT. Filters on this page are server-side and the URL
     * is the state — the rule at the head of {@see SpaceFilters} — so these
     * work with no JavaScript, are bookmarkable, and middle-click into a tab
     * like everything else here. The modal's pills are buttons because the
     * modal is a thing that opens over a page it must not navigate away from.
     *
     * ⚠️ AND EVERY OTHER FILTER RIDES ALONG. {@see SpaceFilters::toArray()} is
     * the whole state; a pill that dropped it would widen the page on the way
     * to narrowing it, which is the mirror of the note on the search form's own
     * hidden fields.
     *
     * ⚠️ THE LAST ONE ON HAS NO LINK. Turning the third off is a page that
     * answers with nothing whatever the reader typed, which reads as broken
     * rather than as narrowed — the same refusal {@see kinds()} makes of an
     * empty `?kinds=` and the same one the modal's toggle makes. `url` is null
     * there and the view draws it as a pressed control that is not a link.
     *
     * ⚠️ AND ALL THREE IS AN ABSENT PARAMETER, never `kinds=task,note,file`.
     * The unnarrowed URL has to stay the one this page has always had, or every
     * link copied out of it pins the reader to today's three.
     *
     * @param SpaceFilters $filters
     * @param array<int, string> $kinds
     * @param array<string, int> $counts How many each one found.
     * @return array<int, array{kind: string, on: bool, count: int, url: ?string}>
     */
    private function kindPills(SpaceFilters $filters, array $kinds, array $counts): array
    {
        $pills = [];

        foreach (self::KINDS as $kind) {
            $on = in_array($kind, $kinds, true);

            // ⚠️ REBUILT IN KINDS' ORDER rather than appended to. The parameter
            // is read back by array_intersect against the same constant, so an
            // order of its own would survive one round trip and be normalised
            // on the next — two URLs for one state.
            $next = $on
                ? array_values(array_diff($kinds, [$kind]))
                : array_values(array_intersect(self::KINDS, array_merge($kinds, [$kind])));

            $pills[] = [
                'kind' => $kind,
                'on' => $on,
                'count' => (int) ($counts[$kind] ?? 0),
                'url' => $next === [] ? null : '/search' . ViewState::query(array_merge(
                    $filters->toArray(),
                    ['kinds' => count($next) === count(self::KINDS) ? null : implode(',', $next)]
                )),
            ];
        }

        return $pills;
    }

    /**
     * Which of the three halves this caller asked for.
     *
     * ⚠️ AN ABSENT PARAMETER IS ALL THREE, and so is a junk one. Every link
     * written before the pills existed carries no `kinds` and must keep meaning
     * what it meant; and a search that silently answered with nothing because a
     * bookmark spelled a kind wrong is indistinguishable from a search that
     * found nothing. The same rule {@see SpaceFilters::from()} follows.
     *
     * ⚠️ AND SO IS AN EMPTY ONE. `?kinds=` and three pills switched off are the
     * same keystroke away from each other, and a box answering with nothing at
     * all reads as broken rather than as narrowed — the modal keeps at least one
     * pill on for the same reason.
     *
     * @param Request $request
     * @return array<int, string>
     */
    private function kinds(Request $request): array
    {
        // ⚠️ THE VALUE MAY NOT BE A STRING. `?kinds[]=note` hands this an
        // array, and casting one emits "Array to string conversion" on every
        // such request — a crafted URL writing to the log. Junk is junk either
        // way and lands on all three, which is the rule this method already
        // follows; SpaceFilters::from() guards every parameter the same way,
        // and the point is to do it without warning.
        $asked = $request->query('kinds', '');

        if (!is_string($asked)) {
            return self::KINDS;
        }

        $asked = array_filter(array_map('trim', explode(',', $asked)));

        $known = array_values(array_intersect(self::KINDS, $asked));

        return $known === [] ? self::KINDS : $known;
    }

    /**
     * What the filter panel may offer on a page that spans every board.
     *
     * ⚠️ THE SAME THREE LISTS My tasks BUILDS, and for the same reason: a page
     * that is not one board cannot ask a board's question. What is deliberately
     * NOT here is `fields` — a custom field belongs to one board and the same
     * id means nothing on the next, so the panel draws no field control where
     * this array has none. {@see resources/views/app/partials/filters.blade.php}.
     *
     * ⚠️ AND THE PEOPLE ARE EVERY BOARD'S, NOT JUST THE READER. My tasks offers
     * one name because every card on it is the reader's own; this page lists
     * other people's work by design — "who is that with" is one of the questions
     * that brings somebody here — so the offer is the union of who can view each
     * visible board. TaskAccessService caches per space, so the loop costs one
     * lookup per board the reader can see rather than one per task found.
     *
     * ⚠️ ACCESS-CHECKED THROUGHOUT. `visibleSpaceIds()` is the same scope every
     * read on this page goes through, and the names come only from boards
     * inside it: a picker is a list of colleagues, and one built from the whole
     * `admins` table would name people the reader shares no work with.
     *
     * @param int $adminId
     * @return array<string, mixed>
     */
    private function filterVocabulary(int $adminId): array
    {
        $spaceIds = $this->access()->visibleSpaceIds($adminId);

        return [
            'assignable' => $this->assignableAcross($spaceIds),
            // Org-wide labels and those of every visible board — exactly the
            // set a task on this page could be carrying.
            'labels' => Label::query()
                ->usableOn($spaceIds)
                ->orderBy('name')
                ->get(),
            // ⚠️ THE ONE CONTROL THIS PAGE WANTS MOST. "Which board is that on"
            // is the question that brought the reader here, and until now the
            // only answer was to read the headings.
            // ⚠️ `tenant_id` TRAVELS WITH EACH BOARD, and the partial groups
            // on it. This list spans every workspace the reader is in — two
            // "Marketing"s, and their personal board once per workspace, all
            // three called "My tasks" — so a flat list of names is a control
            // whose options cannot be told apart. See app.partials.filters.
            'spaces' => Space::visibleTo($adminId)
                ->orderBy('name')
                ->get(['id', 'name', 'tenant_id']),
        ];
    }

    /**
     * Everybody who can view any of these boards, once each.
     *
     * ⚠️ THE PHOTO COLUMN IS OPTIONAL, and asking for one that is not there is
     * a SQL error rather than a missing face — a deploy checks the code out and
     * then migrates, so new code runs against the old schema for as long as
     * that takes. SpaceController::assignableAdmins() guards it the same way,
     * and this returns the same four keys it does: a list short of any of them
     * draws one person differently from the rest.
     *
     * @param array<int, int> $spaceIds
     * @return array<int, array{id: int, name: string, initials: string, avatar: ?string}>
     */
    private function assignableAcross(array $spaceIds): array
    {
        $ids = [];

        foreach ($spaceIds as $spaceId) {
            foreach ($this->access()->adminsWhoCanView((int) $spaceId) as $id) {
                $ids[(int) $id] = true;
            }
        }

        if ($ids === []) {
            return [];
        }

        // ⚠️ SORTED ON THE NAME AS DRAWN, not on the raw `full_name` this used
        // to ORDER BY — they differ only for an admin with no full name, who
        // now sorts under the handle the list actually shows.
        $people = array_values(app(HostDirectory::class)->users(array_keys($ids)));

        usort($people, static fn (array $a, array $b): int => strcasecmp($a['name'], $b['name']));

        return array_map(static fn (array $person): array => [
            'id' => $person['id'],
            'name' => $person['name'],
            'initials' => PersonInitials::of($person['name']),
            'avatar' => $person['avatar_url'],
        ], $people);
    }

    /**
     * The notes that match, scoped to what the reader may see.
     *
     * ⚠️ THE SAME 404-BY-CONSTRUCTION SCOPE the rest of the product uses:
     * `Note::visibleTo()` resolves through the boards, so a private board's
     * knowledge cannot be searched into view by anybody holding the module.
     *
     * ⚠️ TITLE AND BODY BOTH. A note is prose — what somebody remembers about
     * one is a phrase from the middle of it far more often than its heading.
     *
     * ⚠️ ONE OVER THE LIMIT, purely to answer "is there more?", exactly as the
     * task half does.
     *
     * @param SpaceFilters $filters
     * @param int $adminId
     * @return \Illuminate\Support\Collection<int, Note>
     */
    private function noteMatches(SpaceFilters $filters, int $adminId)
    {
        // No term, no query — and no notes at all under a filter that is about
        // work: see the note at the head of this class.
        // ⚠️ `workspace` STANDS BESIDE `space` IN THE EXCEPTIONS, and for the
        // same reason the class docblock gives about the board: a note HAS an
        // workspace. It is the one other narrowing all three sections can
        // answer, so excluding it here would have made "everything in Ripa
        // Network" a question about tasks alone.
        if ($filters->search === null || $filters->narrowsBeyond(['space', 'workspace'])) {
            return collect();
        }

        $needle = $this->needle($filters->search);

        $query = Note::visibleTo($adminId)
            ->with('space')
            ->where(function ($inner) use ($needle) {
                $inner->whereRaw(LikeSearch::folded('notes.title'), [$needle])
                    ->orWhereRaw(LikeSearch::folded('notes.body'), [$needle]);
            });

        // ⚠️ THE ONE TASK FILTER A NOTE CAN ANSWER. A note belongs to exactly
        // one board — `task_notes.space_id`, and there is no note-level access
        // rule to keep in step ({@see Note}) — so this is a plain column
        // test rather than the EXISTS over `task_space_links` a task needs,
        // where "on that board" and "homed there" are two different things.
        if ($filters->space !== null) {
            $query->where('notes.space_id', $filters->space);
        }

        // The other filter a note can answer; see the exceptions above.
        if ($filters->workspace !== null) {
            $query->where('notes.tenant_id', $filters->workspace);
        }

        return $query
            // Pinned first, then most recently edited: the same order the
            // board's own list draws them in.
            ->orderByRaw('CASE WHEN notes.pinned_at IS NULL THEN 1 ELSE 0 END')
            ->orderByDesc('notes.updated_at')
            ->orderByDesc('notes.id')
            ->limit(self::LIMIT + 1)
            ->get();
    }

    /**
     * The files that match, scoped to what the reader may see.
     *
     * ⚠️ THE NAME SOMEBODY GAVE IT, not the one on disk. `filename` is the
     * stored name — a hash with an extension — and searching it would answer
     * nobody; `original_name` is what was typed into the upload dialog and what
     * a reader remembers.
     *
     * ⚠️ THE SAME STAND-DOWN THE NOTES MAKE. A file has no assignee, no
     * priority and no deadline, so a search narrowed by one of those is a
     * question about tasks — see the note at the head of this class.
     *
     * ⚠️ AND THE TASK COMES WITH IT. The row names the board and offers the way
     * to the work the file is attached to, and both are reached through the
     * task — eager-loaded, or a hundred results are a hundred queries.
     *
     * @param SpaceFilters $filters
     * @param int $adminId
     * @return \Illuminate\Support\Collection<int, Attachment>
     */
    private function fileMatches(SpaceFilters $filters, int $adminId)
    {
        // `workspace` beside `space`, for the reason noteMatches() gives: a
        // file has a workspace, through its task, and can answer for it.
        if ($filters->search === null || $filters->narrowsBeyond(['space', 'workspace'])) {
            return collect();
        }

        $query = Attachment::visibleTo($adminId)
            ->with(['task.space', 'note.space'])
            ->where('attachments.original_name', LikeSearch::operator(), $this->needle($filters->search));

        // ⚠️ THE BOARD, THROUGH THE TASK — and by the SAME test the task filter
        // makes, which is `task_space_links` and not `tasks.space_id`. A task
        // put on a second board is on it, and a receipt attached to that task is
        // findable from either; narrowing on the home board alone would hide a
        // file from the very board the reader is looking at.
        if ($filters->space !== null) {
            $spaceId = $filters->space;

            // A note-owned file is on its note's one board. Grouped, for
            // the reason Attachment::visibleTo() gives.
            $query->where(fn ($owned) => $owned
                ->whereHas('task', function ($task) use ($spaceId): void {
                    $task->whereExists(function ($linked) use ($spaceId): void {
                        $linked->from('space_links')
                            ->whereColumn('space_links.task_id', 'tasks.id')
                            ->where('space_links.space_id', $spaceId)
                            ->where('space_links.is_listed', true);
                    });
                })
                ->orWhereHas('note', fn ($note) => $note->where('notes.space_id', $spaceId)));
        }

        // ⚠️ THE ATTACHMENT'S OWN COLUMN, not the task's. An attachment is
        // tenant-scoped in its own right — it could not hang off a task in
        // another workspace — so this is one predicate rather than a second
        // whereHas over the same relation.
        if ($filters->workspace !== null) {
            $query->where('attachments.tenant_id', $filters->workspace);
        }

        return $query
            ->orderByDesc('attachments.created_at')
            ->orderByDesc('attachments.id')
            ->limit(self::LIMIT + 1)
            ->get();
    }

    /**
     * One term as a LIKE pattern, with the wildcards it may contain escaped.
     *
     * ⚠️ `\`, `%` AND `_`, IN THAT ORDER. The backslash first, or the escapes
     * added for the other two would themselves be escaped — and a reader
     * searching for "50%" would otherwise match every file on the instance.
     *
     * @param string $term
     * @return string
     */
    private function needle(string $term): string
    {
        return '%' . str_replace(
            ['\\', '%', '_'],
            ['\\\\', '\\%', '\\_'],
            $term
        ) . '%';
    }

    /**
     * What matches, scoped to what the reader may see.
     *
     * ⚠️ One over the limit is fetched on purpose, purely to answer "is there
     * more?" — a silently truncated list reads as "that is everything".
     *
     * @param SpaceFilters $filters
     * @param int $adminId
     * @return \Illuminate\Support\Collection<int, Task>
     */
    private function matches(SpaceFilters $filters, int $adminId)
    {
        // No term, no query: an empty search is not "everything", it is a page
        // that has not been used yet — and running it would list the whole
        // workspace's work by accident.
        if ($filters->search === null) {
            return collect();
        }

        return $filters->apply(
            Task::visibleTo($adminId)
                ->with(['space', 'spaces', 'labels', 'assignee']),
            $adminId
        )
            ->orderByRaw('completed_at IS NOT NULL')
            ->orderByRaw('due_date IS NULL')
            ->orderBy('due_date')
            ->orderBy('id')
            ->limit(self::LIMIT + 1)
            ->get();
    }
    /**
     * The boards the quick-search picker offers, said with their workspace.
     *
     * ⚠️ THE NAME ALONE IS NOT AN ANSWER HERE. Every read in this controller
     * spans every workspace the reader belongs to — that is the product —
     * and two workspaces may each have a "Marketing", while the personal
     * space exists once per workspace and is called the same thing in all of
     * them. A flat list of names is a control whose options cannot be told
     * apart, and the reader picks one of three at random.
     *
     * ⚠️ NULL FOR THE COMMONEST ACCOUNT, in one workspace, where naming the
     * only workspace there is would be noise on every row.
     * {@see \App\Support\Tenancy\Workspaces::several()} is that line, and it
     * is the same one {@see \App\Services\TaskSpaceService::writableFor()} draws.
     *
     * @param int $adminId
     * @return array<int, array{id: int, name: string, workspace: string|null}>
     */
    private function spaceFacet(int $adminId): array
    {
        $workspaces = Workspaces::names();
        $several = Workspaces::several($workspaces);

        return Space::visibleTo($adminId)
            ->orderBy('name')
            ->get(['id', 'name', 'tenant_id'])
            ->map(fn (Space $space): array => [
                'id' => (int) $space->id,
                'name' => (string) $space->name,
                'workspace' => $several
                    ? ($workspaces[(int) $space->tenant_id] ?? null)
                    : null,
            ])
            // Workspace first, so the repeats sit together; the query has
            // already ordered by name within each.
            ->sortBy(fn (array $row): string => (string) $row['workspace'])
            ->values()
            ->all();
    }
    /**
     * What each board on this page is called, and where it is.
     *
     * ⚠️ THE ANSWER THIS PAGE COULD NOT GIVE. Results span every workspace
     * the reader belongs to — that is what a module-wide search is — and until
     * now every row said only a board's name. A reader in three workspaces
     * read "My tasks" three times and "Marketing" twice with nothing to tell
     * them apart, which on a page whose entire job is "where is that task" is
     * the one question left unanswered.
     *
     * ⚠️ THE WORKSPACE IS NULL FOR AN ACCOUNT IN ONE, for the reason
     * {@see \App\Support\Tenancy\Workspaces::several()} gives: naming the
     * only workspace there is would be noise on every row of every screen.
     *
     * @param \Illuminate\Support\Collection<int, Task> $tasks
     * @param \Illuminate\Support\Collection<int, Note> $notes
     * ⚠️ AND IT PINS EACH TASK'S `space` TO THE BOARD THIS READER CAN SEE,
     * before anything on this page names one. {@see Task::visibleTo()} admits a
     * task through any board it is on, so its home may be private — and every
     * row, heading, group key and file below reads `->space`. After this call
     * `->space` is {@see Task::shownSpace()}'s answer and `space_id` is still
     * the home (what `can_edit` asks about): key a board by `->space->id`.
     *
     * @param \Illuminate\Support\Collection<int, Attachment> $files
     * @param int $adminId
     * @return array<int, array{name: string, workspace: string|null}>
     */
    private function spaceHeadings($tasks, $notes, $files, int $adminId): array
    {
        $workspaces = Workspaces::names();
        $several = Workspaces::several($workspaces);
        $visible = $this->access()->visibleSpaceIds($adminId);

        foreach ($tasks->concat($files->pluck('task')->filter()) as $task) {
            $task->setRelation('space', $task->shownSpace($visible));
        }

        $spaces = $tasks->map(fn (Task $task) => $task->space)
            ->merge($notes->map(fn (Note $note) => $note->space))
            ->merge($files->map(fn (Attachment $file) => $file->task?->space ?? $file->note?->space))
            ->filter()
            ->unique('id');

        $headings = [];

        foreach ($spaces as $space) {
            $headings[(int) $space->id] = [
                'name' => (string) $space->name,
                'workspace' => $several
                    ? ($workspaces[(int) $space->tenant_id] ?? null)
                    : null,
            ];
        }

        return $headings;
    }
}
