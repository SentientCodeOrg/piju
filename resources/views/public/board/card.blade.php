{{--
    One card on a published board: the facts, and nothing that could be pressed.

    ⚠️ CARD FACTS ONLY, AND THE LIST IS DELIBERATELY SHORT. Title, whether it is
    done, when it is due, how urgent, its labels, how many steps it has — and
    the person it belongs to only where the publisher said so. No description,
    no comments, no attachments, no time logged, no history: publishing a board
    is publishing what the work IS, not the conversation around it. See
    dev-docs/2026-09-04-pijuapp-publishing-a-board.md.

    ⚠️ THE ASSIGNEE IS THE ONE FACT ABOUT A PERSON, and it is off unless the
    publisher turned it on. Everything else here is a fact about the work, which
    is what they asked to publish; a colleague's name on the open web is a fact
    about somebody who was not asked.

    ⚠️ IT DERIVES NOTHING. Done, due, overdue, the step count and the assignee
    come from `$facts`, which PublishedBoard::factsFor() computed once for the
    whole page — the three screens each worked them out for themselves until one
    of the three got the overdue comparison wrong.

    Expects: $task, $facts.
--}}
@php $f = $facts[(int) $task->id]; @endphp

<article class="pb-card{{ $f['done'] ? ' pb-card--done' : '' }}">
    <p class="pb-card-title">{{ $task->title }}</p>

    <div class="pb-facts">
        @if ($f['done'])
            <span class="pb-chip pb-chip--done">{{ __('app.completed') }}</span>
        @endif

        @if ($f['due'] !== null)
            <span class="pb-chip pb-chip--due{{ $f['overdue'] ? ' pb-chip--overdue' : '' }}">
                {{ $f['due']->translatedFormat('j M') }}
            </span>
        @endif

        @if (in_array($f['priority'], ['high', 'urgent'], true))
            <span class="pb-chip pb-chip--{{ $f['priority'] }}">{{ __('app.priority_' . $f['priority']) }}</span>
        @endif

        @foreach ($task->labels as $label)
            {{-- ⚠️ THE COLOUR IS RE-CHECKED BEFORE IT REACHES A `style`, which
                 is what app.partials.label-chip does with the same column and
                 the same regex. Blade escapes quotes but not `;` or `:`, so an
                 unguarded value would not be a colour in a declaration — it
                 would be more declarations, on the one page in this product
                 served to strangers. {@see PublishedBoard::hex()}. --}}
            @php $chip = \App\Services\PublishedBoard::hex($label->color); @endphp
            <span class="pb-chip pb-chip--label"
                  @if ($chip) style="--chip: {{ $chip }}" @endif>{{ $label->name }}</span>
        @endforeach

        @if ($f['steps'] > 0)
            <span class="pb-chip">{{ $f['stepsDone'] }}/{{ $f['steps'] }}</span>
        @endif

        @if ($f['assignee'] !== '')
            <span class="pb-chip">{{ $f['assignee'] }}</span>
        @endif
    </div>
</article>
