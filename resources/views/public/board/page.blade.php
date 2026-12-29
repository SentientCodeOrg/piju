{{--
    One published board, on the one screen it was published as.

    ⚠️ NO VIEW SWITCHER, AND THAT IS THE PUBLISHER'S DECISION RENDERED. Which
    screen a stranger sees was chosen when the board was published; offering the
    other three would show them arrangements of the work its publisher never
    looked at — a timeline of a board kept as a list is a picture nobody has
    checked. See App\Services\SpacePublication.

    ⚠️ THE LOGIN LINK IS THE ONE CONTROL, AND IT LEAVES. It does not change
    anything on this page — it parks a session intent and sends the reader to
    sign-in, then to the real board. Every task below is still text: no drawer,
    no checkbox, no menu, no drag. Read-only is the absence of board endpoints
    (there are none under /p) and the absence of script, not a flag on a button.

    Expects PublishedBoard::forPage()'s keys, plus $edit (href + label, or null for a
    signed-in reader who cannot open the board).
--}}
@extends('public.board.layout')

@section('content')
<header class="pb-head">
    <div>
        <h1 class="pb-title">{{ $title }}</h1>
        <p class="pb-dateline">
            {{ trans_choice('app.publish_card_count', $tasks->count(), ['count' => $tasks->count()]) }}
            @if ($truncated)
                &middot; {{ __('app.publish_truncated', ['max' => \App\Services\PublishedBoard::MAX_CARDS]) }}
            @endif
        </p>
    </div>

    <div class="pb-head-actions">
        <span class="pb-readonly">{{ __('app.publish_read_only') }}</span>
        @if ($edit !== null)
            <a class="pb-edit" href="{{ $edit['href'] }}">{{ $edit['label'] }}</a>
        @endif
    </div>
</header>

@if ($tasks->isEmpty())
    <p class="pb-empty">{{ __('app.publish_nothing') }}</p>
@else
    @include('public.board.' . $published->view)
@endif
@endsection
