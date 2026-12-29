{{--
    The timeline screen, published: one bar per dated task across the window the
    board actually spans.

    ⚠️ THE WINDOW IS COMPUTED FROM THE WORK, not from a fixed quarter.
    PublishedBoard::span() takes the earliest start or due date and the latest,
    with a one-week floor so a board with a single dated task is not one bar
    filling the page.

    ⚠️ PERCENTAGES, NOT PIXELS, so the same markup is a wallboard and a phone.
    The bar's offset and width are the only inline styles on this page and both
    are numbers this template computed.

    ⚠️ A TASK WITH ONE DATE STILL GETS A BAR. A start with no deadline, or a
    deadline with no start, is a day — drawn as a marker rather than dropped,
    because "when is this" is the question the screen exists to answer.

    Expects: $tasks, $span, $facts.
--}}
@if ($span === null)
    <p class="pb-empty">{{ __('app.publish_no_dates') }}</p>
@else
    @php
        [$from, $to] = $span;

        // Inclusive: a window from Monday to Monday is seven days wide, not
        // zero. Guarded at one so nothing can divide by it.
        $days = max(1, $from->diffInDays($to) + 1);

        $dated = $tasks->filter(fn ($task) => $task->start_date !== null || $task->due_date !== null);
        $undated = $tasks->filter(fn ($task) => $task->start_date === null && $task->due_date === null);
    @endphp

    <div class="pb-scale">
        <span>{{ $from->translatedFormat('j M Y') }}</span>
        <span>{{ $to->translatedFormat('j M Y') }}</span>
    </div>

    <div class="pb-timeline">
        @foreach ($dated as $task)
            @php
                $starts = $task->start_date ?? $task->due_date;
                $ends = $task->due_date ?? $task->start_date;

                // ⚠️ CLAMPED TO THE WINDOW, not merely computed inside it. A
                // task can start before the earliest date the window was built
                // from only if the two disagree — but a negative offset is a bar
                // hanging outside its own track, which is a rendering bug that
                // looks like a data bug.
                $offset = max(0, min($days - 1, $from->diffInDays($starts, false)));
                $width = max(1, min($days - $offset, $from->diffInDays($ends, false) - $offset + 1));

                // The same derivation the card and the list read.
                $done = $facts[(int) $task->id]['done'];
                $overdue = $facts[(int) $task->id]['overdue'];
            @endphp
            <div class="pb-bar-row">
                <span class="pb-bar-name" title="{{ $task->title }}">{{ $task->title }}</span>
                <div class="pb-bar-track">
                    <span class="pb-bar{{ $done ? ' pb-bar--done' : ($overdue ? ' pb-bar--overdue' : '') }}"
                          style="left: {{ round($offset / $days * 100, 3) }}%; width: {{ round($width / $days * 100, 3) }}%"></span>
                </div>
            </div>
        @endforeach
    </div>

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
@endif
