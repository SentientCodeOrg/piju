{{--
    One published note, or one folder of them, read by a stranger with a link.

    ⚠️ IT WEARS THE BOARD'S LAYOUT ON PURPOSE. `public.board.layout` is not
    board-specific — it is the shell every published page wears: no script, no
    session, the product's palette inline, `noindex` in the markup as well as
    the header. A second copy of it for notes would be a second place to
    remember when the robots meta or the footer's landing-page link changes.

    ⚠️ THE LOGIN LINK IS THE ONE CONTROL, AND IT LEAVES — same rule as the
    published board. Every note below is still text. Read-only is the absence
    of note endpoints under `/n` and the absence of script, not a flag on a
    button.

    ⚠️ THE BODIES ARE ALREADY HTML, rendered by `TaskMarkdown` with
    `html_input: strip` — which is the whole reason `{!! !!}` is safe here and
    the only place on this page it appears. Nothing else printed below is
    unescaped, and a colour or a title interpolated raw would be the hole the
    published board's own header warns about.

    Expects: $published, $title, $isSet, $truncated, $notes, $edit.
--}}
@extends('public.board.layout')

@section('content')
<header class="pb-head">
    <div>
        <h1 class="pb-title">{{ $title }}</h1>

        @if ($isSet)
            <p class="pb-dateline">
                {{ trans_choice('app.share_note_count', count($notes), ['count' => count($notes)]) }}
                {{-- ⚠️ THE CONTROLLER SAYS SO, AND THIS VIEW CANNOT WORK IT
                     OUT. The count here has already been capped at MAX_NOTES
                     by SQL, so `count($notes) >= MAX_NOTES` could only ever be
                     `==` — a folder holding exactly 200 notes announced it was
                     showing "the first 200" of more while it was showing every
                     one of them. Knowing takes the row the cap left out, which
                     is a fact about the QUERY. --}}
                @if ($truncated)
                    &middot; {{ __('app.share_truncated', ['max' => \App\Services\NotePublication::MAX_NOTES]) }}
                @endif
            </p>
        @endif
    </div>

    <div class="pb-head-actions">
        <span class="pb-readonly">{{ __('app.publish_read_only') }}</span>
        @if ($edit !== null)
            <a class="pb-edit" href="{{ $edit['href'] }}">{{ $edit['label'] }}</a>
        @endif
    </div>
</header>

@if ($notes === [])
    {{-- A folder emptied since it was published. It is not an error and does
         not read as one: the address still belongs to somebody. --}}
    <p class="pn-empty">{{ __('app.share_nothing_here') }}</p>
@endif

{{-- ⚠️ THE CONTENTS OF A SET IS A LIST OF NOTES, and it is drawn only for a
     folder holding more than one. For a single note the page IS the note, and
     a list of one entry above it says nothing. --}}
@if ($isSet && count($notes) > 1)
    {{-- ⚠️ `<details>`, AND THAT IS NOT A STYLE CHOICE. This page loads NO
         application JavaScript — that absence is what makes it read-only, and
         the layout's own header says so — so a fold here cannot be a click
         handler. `<details>`/`<summary>` is the disclosure the browser
         already has, it works with scripting switched off entirely, and it
         keeps its state for the reader without anything storing it.

         ⚠️ `open` BY DEFAULT, matching the signed-in pane. A contents list is
         drawn at all only where there is more than one thing in it, so the
         common case is somebody who wants to see it. --}}
    <details class="pn-index" open>
        <summary class="pn-index-head">{{ __('app.note_contents') }}</summary>
        <ul>
            @foreach ($notes as $note)
                <li><a href="#note-{{ $note['id'] }}">{{ $note['title'] }}</a></li>
            @endforeach
        </ul>
    </details>
@endif

@php($shelfNow = null)
@foreach ($notes as $note)
    {{-- A published folder's subfolder heading, once per run of its notes (D4):
         by id, since cousins may share a name, and drawn as its path. --}}
    @if (($note['shelf'] ?? null) !== null && $note['shelf']['id'] !== $shelfNow)
        <h2 class="pn-shelf">{{ $note['shelf']['path'] }}</h2>
    @endif
    @php($shelfNow = $note['shelf']['id'] ?? null)
    <article class="pn-note" id="note-{{ $note['id'] }}">
        {{-- ⚠️ NOT FOR A SINGLE NOTE. The page IS the note there, and its name
             is already the heading at the top; printing it again is the same
             words twice with nothing between them. A SET needs one per note,
             because that is what separates them. --}}
        @if ($isSet)
            <h2 class="pn-note-title">{{ $note['title'] }}</h2>
        @endif

        @if ($note['editedBy'] !== null || $note['when'] !== null)
            <p class="pn-note-meta">
                @if ($note['editedBy'] !== null)
                    {{ __('app.note_edited_by', ['name' => $note['editedBy']]) }}
                @endif
                @if ($note['when'] !== null)
                    &middot; {{ $note['when'] }}
                @endif
            </p>
        @endif

        {{-- The note's own headings, where it has more than one. Same
             fragments the signed-in pane uses, from the same render.

             ⚠️ `depth`, WHICH IS RELATIVE TO THIS NOTE'S TOP HEADING and not
             the heading's own level — the rule NotePane.renderContents()
             states and PublicNoteController::contents() now applies. A note
             written entirely in `##`/`###` drew flush in the pane and one step
             to the right here. The `+ 1` is the stylesheet's numbering: the
             first step is `pn-toc-1`, which has no margin of its own. --}}
        @if ($note['headings'] !== [])
            <details class="pn-toc-box" open>
                <summary class="pn-index-head">{{ __('app.note_contents') }}</summary>
                <ul class="pn-toc">
                    @foreach ($note['headings'] as $heading)
                        <li class="pn-toc-{{ (int) $heading['depth'] + 1 }}">
                            <a href="#{{ $heading['id'] }}">{{ $heading['text'] }}</a>
                        </li>
                    @endforeach
                </ul>
            </details>
        @endif

        <div class="pn-body tasks-markdown">{!! $note['html'] !!}</div>
    </article>
@endforeach
@endsection
