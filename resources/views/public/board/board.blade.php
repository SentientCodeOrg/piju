{{--
    The kanban screen, published.

    ⚠️ THE COLUMNS ARE THE BOARD'S SECTIONS, IN THE BOARD'S ORDER, and the
    unsectioned bucket is drawn FIRST — which is TaskGrouping's rule (`?? 0`)
    and therefore the same place a card sits on the signed-in board. A published
    board that grouped its cards differently from the board it publishes would
    be a second answer to "where is this card".

    ⚠️ AN EMPTY COLUMN IS STILL DRAWN. A section with nothing in it is a fact
    about the board — "nothing is in review" — and dropping it would make the
    page silently disagree with the board its publisher is looking at.

    Expects: $sections, $bySection, $facts.
--}}
@php
    // ⚠️ THE BUCKET IS ONLY OFFERED WHERE IT HAS SOMETHING IN IT, unlike the
    // named sections above. "No section" is not part of how somebody arranged
    // their board — it is where the product puts a card nobody filed — so an
    // empty one is a column about the software rather than about the work.
    $unsectioned = $bySection[0] ?? [];
@endphp

<div class="pb-board">
    @if ($unsectioned !== [])
        <section class="pb-column">
            <h2 class="pb-column-head">
                <span class="pb-column-dot"></span>
                {{ __('app.unsectioned') }}
                <span class="pb-column-count">{{ count($unsectioned) }}</span>
            </h2>

            <div class="pb-stack">
                @foreach ($unsectioned as $task)
                    @include('public.board.card', ['task' => $task])
                @endforeach
            </div>
        </section>
    @endif

    @foreach ($sections as $section)
        @php $inColumn = $bySection[(int) $section->id] ?? []; @endphp
        <section class="pb-column">
            <h2 class="pb-column-head">
                @php $dot = \App\Services\PublishedBoard::hex($section->color); @endphp
                {{-- ⚠️ RE-CHECKED BEFORE IT REACHES A `style`, for the reason
                     app.public.board.card gives: escaping stops a value
                     breaking OUT of the attribute, not from adding declarations
                     inside it. --}}
                <span class="pb-column-dot" @if ($dot) style="background: {{ $dot }}" @endif></span>
                {{ $section->name }}
                <span class="pb-column-count">{{ count($inColumn) }}</span>
            </h2>

            {{-- ⚠️ THE SECTION'S DESCRIPTION IS DRAWN, and it is the one piece
                 of prose on a published board. It is the board owner's own
                 sentence about what a column MEANS — written for the people who
                 work on it, and exactly what a stranger looking at a column
                 called "Blocked" needs. --}}
            @if ($section->description)
                <p class="pb-column-note">{{ $section->description }}</p>
            @endif

            <div class="pb-stack">
                @foreach ($inColumn as $task)
                    @include('public.board.card', ['task' => $task])
                @endforeach
            </div>
        </section>
    @endforeach
</div>
