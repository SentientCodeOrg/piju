{{--
    The calendar screen, published: the month a board's work is due in.

    ⚠️ THE MONTH IS THE ONE THING A VISITOR MAY CHANGE, and it is two links.
    `?m=YYYY-MM`, validated in PublishedBoard::month() and ignored when it is
    anything else — the only query parameter this page reads. A published board
    has no filters, no order and no grouping: those are a reader's, and there is
    no reader here.

    ⚠️ AND WHOSE MONTH IT IS COMES FROM HostClock, ASKED FOR THE PUBLISHER.
    AGENTS.md's rule, and this page is exactly the case it was written for: "no
    person in scope is the finding, not the exception". A board drawn against
    the server's midnight would put a Monday's work on Sunday for half the
    world.

    ⚠️ WEEKS START ON MONDAY, which is what the product does everywhere else.

    Expects: $tasks, $month, $today, $facts.
--}}
@php
    $first = $month->startOfMonth();
    $last = $month->endOfMonth();

    // The grid runs from the Monday on or before the 1st to the Sunday on or
    // after the last — so every row is seven cells and no month starts mid-row.
    $gridStart = $first->startOfWeek(\Carbon\CarbonInterface::MONDAY);
    $gridEnd = $last->endOfWeek(\Carbon\CarbonInterface::SUNDAY);

    // ⚠️ KEYED BY THE DATE'S OWN `Y-m-d`, never by a timestamp. `due_date` and
    // `start_date` are date columns (cast `date:Y-m-d`): they have no hour, so
    // comparing either as a moment is inventing one.
    //
    // ⚠️ AND THE DEADLINE FIRST, THE START AFTER IT — a task with a start date
    // and no deadline HAS a date, and filing it under "No date" was the page
    // saying something untrue about it while the same board's timeline drew it
    // a bar. `$undated` is now what the timeline means by the word: neither
    // date, nowhere to draw it.
    $byDay = [];

    foreach ($tasks as $task) {
        $on = $task->due_date ?? $task->start_date;

        if ($on === null) {
            continue;
        }

        $byDay[$on->format('Y-m-d')][] = $task;
    }

    $undated = $tasks->filter(
        fn ($task) => $task->due_date === null && $task->start_date === null
    );
@endphp

<nav class="pb-month">
    <a class="pb-step" rel="nofollow"
       href="?m={{ $month->subMonth()->format('Y-m') }}"
       aria-label="{{ __('app.previous_month') }}">&larr;</a>

    <h2 class="pb-month-name">{{ $month->translatedFormat('F Y') }}</h2>

    <a class="pb-step" rel="nofollow"
       href="?m={{ $month->addMonth()->format('Y-m') }}"
       aria-label="{{ __('app.next_month') }}">&rarr;</a>
</nav>

<div class="pb-grid">
    @for ($i = 0; $i < 7; $i++)
        <div class="pb-weekday">{{ $gridStart->addDays($i)->translatedFormat('D') }}</div>
    @endfor

    @php $cursor = $gridStart; @endphp
    @while ($cursor->lessThanOrEqualTo($gridEnd))
        @php
            $key = $cursor->format('Y-m-d');
            $outside = $cursor->month !== $month->month;
            $isToday = $key === $today->format('Y-m-d');
        @endphp
        <div class="pb-day{{ $outside ? ' pb-day--outside' : '' }}{{ $isToday ? ' pb-day--today' : '' }}">
            <span class="pb-daynum">{{ $cursor->day }}</span>

            @foreach ($byDay[$key] ?? [] as $task)
                <span class="pb-day-item{{ $facts[(int) $task->id]['done'] ? ' pb-day-item--done' : '' }}">
                    {{ $task->title }}
                </span>
            @endforeach
        </div>
        @php $cursor = $cursor->addDay(); @endphp
    @endwhile
</div>

{{-- ⚠️ THE UNDATED WORK IS LISTED UNDER THE GRID rather than dropped. A
     calendar has nowhere to draw a task with no date — the feed's own edge —
     but silently omitting a third of a board from a page whose masthead counts
     the whole board is the page lying about itself. --}}
@if ($undated->isNotEmpty())
    <h2 class="pb-column-head" style="margin-top:24px">
        {{ __('app.publish_undated') }}
        <span class="pb-column-count">{{ $undated->count() }}</span>
    </h2>

    <div class="pb-stack">
        @foreach ($undated as $task)
            @include('public.board.card', ['task' => $task])
        @endforeach
    </div>
@endif
