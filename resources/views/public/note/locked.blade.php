{{--
    The passphrase in front of a published note or folder.

    ⚠️ THE PAGE SAYS NOTHING ABOUT THE PROSE BEHIND IT except the name its
    publisher chose. No note count, no workspace, no folder name unless that IS
    the name — whoever is looking has not answered yet, and a gate that
    describes what it is guarding is half of the thing it guards.

    ⚠️ AND THE WRONG-PASSPHRASE MESSAGE IS THE ONLY DIFFERENCE between a first
    visit and a failed one. It never says whether the passphrase was close, how
    long it is, or how many tries are left.

    Expects: $published, $title, $wrong, $edit.
--}}
@extends('public.board.layout')

@section('content')
<div class="pb-gate">
    <h1>{{ $title }}</h1>
    <p>{{ __('app.publish_locked_hint') }}</p>

    @if ($wrong)
        <p class="pb-wrong">{{ __('app.publish_locked_wrong') }}</p>
    @endif

    <form method="POST" action="{{ route('public.note.unlock', ['token' => $published->token]) }}">
        @csrf
        {{-- `current-password`, so the one the reader saved beside the link is
             offered — see the board's own gate for why that matters. --}}
        <input type="password" name="passphrase" autocomplete="current-password"
               autofocus required
               aria-label="{{ __('app.publish_passphrase') }}"
               placeholder="{{ __('app.publish_passphrase') }}">

        <button type="submit">{{ __('app.publish_locked_open') }}</button>
    </form>

    {{-- ⚠️ A MEMBER DOES NOT NEED THE PASSPHRASE. Same offer as the board gate. --}}
    @if ($edit !== null)
        <p class="pb-gate-edit"><a href="{{ $edit['href'] }}">{{ $edit['label'] }}</a></p>
    @endif
</div>
@endsection
