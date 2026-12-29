<?php

namespace App\Services;

use App\Contracts\HostClock;
use App\Models\PublishedSpace;
use App\Models\Task;
use App\Services\Ordering\RankOrder;
use Carbon\CarbonImmutable;
use Illuminate\Support\Collection;

/**
 * What a published board actually draws.
 *
 * ⚠️ NOT SpaceController. That method is a thousand lines because a board page
 * has filters, an order, a grouping, saved views, remembered state, promoted
 * sub-tasks, custom fields, dependencies and a drawer — every one of them a
 * fact about a READER, and a published board has no reader. It has a
 * publisher, one screen chosen when it was published, and a stranger. Reusing
 * that pipeline would mean answering "which of this visitor's preferences
 * applies" thirty times with "none", and each of those thirty answers would be
 * a place for a signed-in assumption to survive into a page served to the open
 * web.
 *
 * ⚠️ EVERY QUERY IS AS THE PUBLISHER. `Task::visibleTo($published->user_id)`,
 * with the tenant context {@see SpacePublication::resolve()} applied before
 * this class is reached. A visitor sees precisely what that person sees on
 * that board — a task on a private sub-board they cannot open is not on this
 * page either.
 *
 * ⚠️ AND THE PAGE IS CAPPED. This is the product's one unauthenticated HTML
 * endpoint that renders rows out of the database, and a board with forty
 * thousand cards on it would render forty thousand — once per request, from
 * anybody, with no session to rate-limit by. The ceiling is a product
 * decision as much as a defence: a public board is something somebody reads,
 * and nobody reads the eight hundredth card.
 *
 * @package App\Services
 */
final class PublishedBoard
{
    /**
     * The most cards one published board will draw.
     *
     * ⚠️ APPLIED IN SQL, not after loading. A `->take()` on a collection
     * already in memory is a cap on the render and not on the query, which is
     * the half that costs.
     */
    public const MAX_CARDS = 500;

    /**
     * @param TaskSpaceService $spaces
     * @param HostClock $clock
     */
    public function __construct(
        private readonly TaskSpaceService $spaces,
        private readonly HostClock $clock
    ) {
    }

    /**
     * Everything one published page needs, in the shape the views read.
     *
     * @param PublishedSpace $published
     * @param array<string, mixed> $query The request's query string — read for
     *        the calendar's month and for nothing else. A published board has
     *        no filters: see the header.
     * @return array<string, mixed>
     */
    public function forPage(PublishedSpace $published, array $query = []): array
    {
        $spaceId = (int) $published->space_id;
        $view = (string) $published->view;

        // ⚠️ ONE CLOCK READING FOR THE WHOLE PAGE. Asked twice — once for
        // "today" and once for the calendar's default month — a request that
        // straddles midnight in the publisher's zone draws a grid for one day
        // and a highlight for the next, which is unreproducible from a bug
        // report.
        $now = $this->clock->nowFor((int) $published->user_id);
        $today = $now->startOfDay();

        // ⚠️ ONE MORE ROW THAN THE PAGE DRAWS, WHICH IS HOW IT KNOWS. A board
        // holding exactly MAX_CARDS was telling every visitor it was showing
        // "the first 500" of more when it was showing all of them.
        $rows = $this->tasks($published);
        $truncated = $rows->count() > self::MAX_CARDS;
        $tasks = $truncated ? $rows->take(self::MAX_CARDS)->values() : $rows;

        // ⚠️ THE TWO SCREENS THAT HAVE COLUMNS, AND ONLY THOSE. `bySection()`
        // walks the whole collection, and `sectionsFor()` is a query — the
        // calendar and the timeline read neither, so paying for both on every
        // unauthenticated fetch of one is the exact waste app.space's own
        // header warns about ("a walk of the whole collection whose result
        // nothing looks at").
        $columned = in_array($view, ['board', 'list'], true);

        return [
            'published' => $published,
            'space' => $published->space,
            'title' => $this->title($published),
            'sections' => $columned ? $this->spaces->sectionsFor($spaceId) : collect(),
            'tasks' => $tasks,
            'truncated' => $truncated,
            // The board's columns, by the same rule the signed-in board uses —
            // TaskGrouping's `?? 0`, so an unsectioned card lands in the bucket
            // drawn first rather than in a column of its own.
            'bySection' => $columned ? TaskGrouping::bySection($tasks) : [],
            // ⚠️ DERIVED ONCE, FOR EVERY SCREEN. The card, the list row and the
            // timeline bar each state the same five facts about a task, and
            // each of them derived those facts itself until one of the three
            // copies got the overdue comparison wrong. {@see factsFor()}.
            'facts' => self::factsFor($tasks, $today, $published),
            'month' => $this->month($published, $query['m'] ?? null, $now),
            'today' => $today,
            'span' => $this->span($tasks),
        ];
    }

    /**
     * The facts every screen states about a card, derived once.
     *
     * ⚠️ OVERDUE IS A COMPARISON OF DATES, NEVER OF MOMENTS, and getting that
     * wrong is invisible from a UTC desk. `due_date` is cast `date:Y-m-d`, so
     * it is midnight in the STORAGE zone; `$today` is midnight in the
     * PUBLISHER's. West of UTC the second is later than the first, so
     * `$due->lessThan($today)` calls a task due TODAY overdue — a red chip on
     * work that is not late, on the day it is due, for every publisher in the
     * Americas. Comparing `Y-m-d` strings asks the question the reader is
     * actually asking, and lexicographic order on that format is chronological
     * order.
     *
     * ⚠️ AND THE SIGNED-IN SIDE IS THE SAME COMPARISON NOW. This paragraph
     * used to end "while the signed-in board (`Task::isOverdue()`) says the
     * opposite about the same task" — true when it was written, because that
     * method compared against `Carbon::today()`, a zone-naive process
     * midnight, so the mismatch could not arise there. The moment the reader's
     * own day was threaded into it the identical trap opened, and
     * {@see \App\Models\Task::isOverdue()} was fixed by copying this method:
     * two `'Y-m-d'` strings, for the reasons above. Nothing here changed, and
     * the two surfaces agree about a card again.
     *
     * @param Collection<int, Task> $tasks
     * @param CarbonImmutable $today Midnight in the publisher's zone.
     * @param PublishedSpace $published
     * @return array<int, array<string, mixed>> Keyed by task id.
     */
    public static function factsFor(Collection $tasks, CarbonImmutable $today, PublishedSpace $published): array
    {
        $stamp = $today->format('Y-m-d');
        $names = (bool) $published->show_assignees;
        $facts = [];

        foreach ($tasks as $task) {
            $due = $task->due_date;
            $done = $task->completed_at !== null;

            $facts[(int) $task->id] = [
                'done' => $done,
                'due' => $due,
                'overdue' => !$done && $due !== null && $due->format('Y-m-d') < $stamp,
                'steps' => (int) ($task->subtasks_count ?? 0),
                'stepsDone' => (int) ($task->completed_subtasks_count ?? 0),
                'priority' => (string) $task->priority,
                // ⚠️ `full_name` FIRST AND `username` AFTER IT, the fallback
                // app.partials.card uses — an account made by an invitation may
                // have no name yet, and a blank chip reads as a bug rather than
                // as an absence.
                'assignee' => $names
                    ? (trim((string) ($task->assignee?->full_name ?? ''))
                        ?: trim((string) ($task->assignee?->username ?? '')))
                    : '',
            ];
        }

        return $facts;
    }

    /**
     * A colour that may be written into a `style` attribute, or null.
     *
     * ⚠️ THE COLUMN IS NOT TRUSTED AT RENDER TIME, and that is the product's
     * existing decision rather than a new one: app.partials.label-chip runs
     * this same regex before emitting `--label-color`. Blade's `e()` escapes
     * quotes but not `;` or `:`, so an unguarded value is not a string in a
     * declaration — it is more declarations. The write paths validate
     * (`LabelRequest`, `SpaceColours::CHOICES`), which is exactly why the
     * second check costs nothing and is worth having on the one page in this
     * product served to strangers.
     *
     * @param mixed $colour
     * @return string|null
     */
    public static function hex($colour): ?string
    {
        return is_string($colour) && preg_match('/^#[0-9a-fA-F]{6}$/', $colour) === 1
            ? $colour
            : null;
    }

    /**
     * The cards, ordered exactly as the signed-in board orders them.
     *
     * ⚠️ `link_rank` THEN `tasks.id`, which is the read that makes a wrong rank
     * draw — the same three terms SpaceController uses, because a published
     * board that ordered its cards differently from the board it publishes
     * would be a second answer to "what order is this in".
     *
     * @param PublishedSpace $published
     * @return Collection<int, Task>
     */
    public function tasks(PublishedSpace $published): Collection
    {
        $query = Task::visibleTo((int) $published->user_id)
            ->inSpace((int) $published->space_id)
            ->topLevel()
            // ⚠️ `assignee` IS EAGER EVEN WHEN IT IS NOT DRAWN. The cost is one
            // query for the page; the alternative is a relation loaded lazily
            // inside a template that has already decided not to print it,
            // which is a query per card on precisely the boards where somebody
            // turned the names off.
            ->with(['labels', 'assignee'])
            ->withCount([
                'subtasks',
                'subtasks as completed_subtasks_count' => fn ($q) => $q->whereNotNull('completed_at'),
            ]);

        // ⚠️ FINISHED WORK IS OFF BY DEFAULT, and this is where that means
        // something. A board published as a roadmap is what is ahead; a year of
        // done cards is the loudest thing on it and says least.
        if (!$published->show_completed) {
            $query = $query->whereNull('completed_at');
        }

        // ⚠️ ONE MORE THAN THE PAGE DRAWS. The extra row is how forPage() can
        // tell a board of exactly MAX_CARDS from one that was cut, without a
        // second COUNT over the same predicate.
        return RankOrder::of()
            ->by($query, 'space_links', 'link_rank', 'tasks.id')
            ->limit(self::MAX_CARDS + 1)
            ->get();
    }

    /**
     * What the page calls itself.
     *
     * @param PublishedSpace $published
     * @return string
     */
    public function title(PublishedSpace $published): string
    {
        $title = $published->title;

        if (is_string($title) && trim($title) !== '') {
            return $title;
        }

        return (string) ($published->space->name ?? '');
    }

    /**
     * The month the calendar opens on.
     *
     * ⚠️ THE PUBLISHER'S DAY, NOT THE VISITOR'S AND NOT THE SERVER'S. Whose
     * "today" a board is drawn against is a question AGENTS.md answers by name:
     * ask {@see HostClock}, never `config('app.timezone')`. There is no person
     * in scope on this request, which is the finding rather than the
     * exception — the board belongs to the publisher's workspace, so it is
     * their week the page is about.
     *
     * ⚠️ AND `?m=` IS VALIDATED, NEVER PARSED LOOSELY. It is the one query
     * parameter a stranger can put on this page; anything that is not exactly
     * `YYYY-MM` is this month.
     *
     * @param PublishedSpace $published
     * @param mixed $asked
     * @param CarbonImmutable|null $now The page's one clock reading; asked for
     *        when a caller has none of its own.
     * @return CarbonImmutable First day of the month, at midnight.
     */
    public function month(PublishedSpace $published, $asked, ?CarbonImmutable $now = null): CarbonImmutable
    {
        $now = $now ?? $this->clock->nowFor((int) $published->user_id);

        if (is_string($asked) && preg_match('/^(\d{4})-(\d{2})$/', $asked, $bits) === 1) {
            $year = (int) $bits[1];
            $month = (int) $bits[2];

            if ($year >= 1970 && $year <= 2200 && $month >= 1 && $month <= 12) {
                return $now->setDate($year, $month, 1)->startOfDay();
            }
        }

        return $now->startOfMonth()->startOfDay();
    }

    /**
     * The window the timeline draws, as [first, last].
     *
     * ⚠️ NULL WHEN NOTHING IS DATED, and the template says so rather than
     * drawing an empty grid. A timeline of undated work is a blank rectangle
     * that reads as a broken page.
     *
     * @param Collection<int, Task> $tasks
     * @return array{0: CarbonImmutable, 1: CarbonImmutable}|null
     */
    public function span(Collection $tasks): ?array
    {
        $first = null;
        $last = null;

        foreach ($tasks as $task) {
            foreach ([$task->start_date, $task->due_date] as $date) {
                if ($date === null) {
                    continue;
                }

                $moment = CarbonImmutable::parse($date)->startOfDay();

                if ($first === null || $moment->lessThan($first)) {
                    $first = $moment;
                }

                if ($last === null || $moment->greaterThan($last)) {
                    $last = $moment;
                }
            }
        }

        if ($first === null || $last === null) {
            return null;
        }

        // ⚠️ A FLOOR ON THE WIDTH. One task due on one day is a window of zero
        // days, and every bar in it would be the whole width of the page.
        if ($first->diffInDays($last) < 6) {
            $last = $first->addDays(6);
        }

        return [$first, $last];
    }
}
