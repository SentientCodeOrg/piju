{{--
    The list screen, published: one row per card, under its section.

    ⚠️ GROUPED BY SECTION AND ORDERED WITHIN IT, exactly as the board above is.
    A flat list would be a third arrangement of the same cards — the signed-in
    list groups, the signed-in board groups, and only the published page would
    not.

    ⚠️ NO SUB-TASKS, AND THE SIGNED-IN LIST NESTS THEM. That is deliberate
    rather than unfinished: the disclosure that opens a branch is JavaScript,
    and a page with no script would have to draw every branch open — which on a
    board with deep trees is a page of indented rows nobody asked for. The
    count on the row says how many steps there are.

    Expects: $sections, $bySection, $published, $facts.
--}}
@php
    $columns = [];

    $unsectioned = $bySection[0] ?? [];

    if ($unsectioned !== []) {
        $columns[] = ['name' => __('app.unsectioned'), 'tasks' => $unsectioned];
    }

    foreach ($sections as $section) {
        $columns[] = [
            'name' => $section->name,
            'tasks' => $bySection[(int) $section->id] ?? [],
        ];
    }
@endphp

<div class="pb-table-wrap">
    <table class="pb-table">
        <thead>
            <tr>
                <th>{{ __('app.tasks') }}</th>
                <th>{{ __('app.due') }}</th>
                <th>{{ __('app.priority') }}</th>
                <th>{{ __('app.labels') }}</th>
                @if ($published->show_assignees)
                    <th>{{ __('app.assignee') }}</th>
                @endif
            </tr>
        </thead>
        <tbody>
            @foreach ($columns as $column)
                {{-- ⚠️ A HEADING ROW EVEN WHERE THE SECTION IS EMPTY, for the
                     reason the board draws an empty column: the shape of the
                     board is a fact about it. --}}
                <tr class="pb-group-row">
                    <td colspan="{{ $published->show_assignees ? 5 : 4 }}">
                        {{ $column['name'] }} <span class="pb-column-count">{{ count($column['tasks']) }}</span>
                    </td>
                </tr>

                @foreach ($column['tasks'] as $task)
                    {{-- ⚠️ THE SAME `$facts` THE CARD READS, and not a second
                         derivation of it. This block computed done, due,
                         overdue, the step count and the assignee for itself
                         until the overdue comparison had to be fixed in three
                         files. {@see \App\Services\PublishedBoard::factsFor()}. --}}
                    @php $f = $facts[(int) $task->id]; @endphp
                    <tr class="{{ $f['done'] ? 'pb-row--done' : '' }}">
                        <td>
                            <span class="pb-row-title">{{ $task->title }}</span>
                            @if ($f['steps'] > 0)
                                <span class="pb-chip">{{ $f['stepsDone'] }}/{{ $f['steps'] }}</span>
                            @endif
                            @if ($f['done'])
                                <span class="pb-chip pb-chip--done">{{ __('app.completed') }}</span>
                            @endif
                        </td>
                        <td>
                            @if ($f['due'] !== null)
                                <span class="pb-chip pb-chip--due{{ $f['overdue'] ? ' pb-chip--overdue' : '' }}">
                                    {{ $f['due']->translatedFormat('j M Y') }}
                                </span>
                            @endif
                        </td>
                        <td>
                            @if (in_array($f['priority'], ['high', 'urgent'], true))
                                <span class="pb-chip pb-chip--{{ $f['priority'] }}">
                                    {{ __('app.priority_' . $f['priority']) }}
                                </span>
                            @endif
                        </td>
                        <td>
                            @foreach ($task->labels as $label)
                                @php $chip = \App\Services\PublishedBoard::hex($label->color); @endphp
                                <span class="pb-chip pb-chip--label"
                                      @if ($chip) style="--chip: {{ $chip }}" @endif>{{ $label->name }}</span>
                            @endforeach
                        </td>
                        @if ($published->show_assignees)
                            <td>{{ $f['assignee'] }}</td>
                        @endif
                    </tr>
                @endforeach
            @endforeach
        </tbody>
    </table>
</div>
