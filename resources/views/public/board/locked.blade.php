{{--
    The passphrase in front of a published board.

    ⚠️ THE PAGE SAYS NOTHING ABOUT THE BOARD BEHIND IT except the name its
    publisher chose to give the publication. No task count, no workspace, no
    section names — whoever is looking has not answered yet, and a gate that
    describes what it is guarding is half of the thing it guards.

    ⚠️ AND THE WRONG-PASSPHRASE MESSAGE IS THE ONLY DIFFERENCE between a first
    visit and a failed one. It never says whether the passphrase was close, how
    long it is, or how many tries are left.

    Expects: $published, $title, $wrong.
--}}
@extends('public.board.layout')

@section('content')
<div class="pb-gate">
    <h1>{{ $title }}</h1>
    <p>{{ __('app.publish_locked_hint') }}</p>

    @if ($wrong)
        <p class="pb-wrong">{{ __('app.publish_locked_wrong') }}</p>
    @endif

    <form method="POST" action="{{ route('public.board.unlock', ['token' => $published->token]) }}">
        @csrf
        {{-- ⚠️ `current-password`, NOT `new-password` OR `off`. It tells a
             password manager this is a secret being ENTERED, so the one the
             reader saved beside the link is offered — which is the difference
             between a lock people use and a lock people work around by
             forwarding the passphrase in plain text. --}}
        <input type="password" name="passphrase" autocomplete="current-password"
               autofocus required
               aria-label="{{ __('app.publish_passphrase') }}"
               placeholder="{{ __('app.publish_passphrase') }}">

        <button type="submit">{{ __('app.publish_locked_open') }}</button>
    </form>

    {{-- ⚠️ A MEMBER DOES NOT NEED THE PASSPHRASE. The gate is for strangers;
         somebody who can edit the board signs in and lands on it directly. --}}
    @if ($edit !== null)
        <p class="pb-gate-edit"><a href="{{ $edit['href'] }}">{{ $edit['label'] }}</a></p>
    @endif
</div>
@endsection
