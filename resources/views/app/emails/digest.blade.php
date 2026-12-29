{{--
    The daily task digest.

    ⚠️ EVERYTHING HERE IS ESCAPED BY BLADE. Task titles are staff-written free
    text and reach an HTML mail body, so `{!! !!}` must never appear in this
    file.

    ⚠️ A TABLE BECAUSE IT IS A TABLE, not because email needs one. Three columns
    of the same three facts per row is the one place in these mails where a
    grid earns its keep — the envelope's own table layout is a separate matter
    and lives in `components.mail-shell`.

    The overdue row is the only coloured thing in the card: an overdue task and
    one due on Friday are different news, and a reader scanning eight rows
    finds the red ones first.
--}}
@php
    $swatch = \App\Support\MailPalette::pair([
        'ink', 'ink-soft', 'muted', 'faint', 'accent', 'line-soft', 'brick-tint', 'brick-ink',
    ]);
    $light = $swatch['light'];
    $sans = "-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";
    $serif = "Georgia,'Iowan Old Style','Palatino Linotype','Times New Roman',serif";
    $intro = __('app.digest_intro', ['count' => count($deadlines)]);
@endphp
<x-mail-shell :preheader="$intro">

    <p class="m-muted" style="margin:0 0 6px;font-family:{{ $sans }};font-size:14px;color:{{ $light['muted'] }};">
        {{ __('app.digest_greeting', ['name' => $name]) }}
    </p>

    <p class="m-ink" style="margin:0 0 20px;font-family:{{ $serif }};font-size:20px;line-height:1.35;font-weight:700;color:{{ $light['ink'] }};">
        {{ $intro }}
    </p>

    <table role="presentation" cellpadding="0" cellspacing="0" border="0" style="width:100%;border-collapse:collapse;">
        <thead>
            <tr>
                <th class="m-faint m-rule" align="left" style="padding:0 8px 8px 0;border-bottom:1px solid {{ $light['line-soft'] }};font-family:{{ $sans }};font-size:10px;font-weight:700;letter-spacing:.9px;text-transform:uppercase;color:{{ $light['faint'] }};">{{ __('app.tasks') }}</th>
                <th class="m-faint m-rule" align="left" style="padding:0 8px 8px;border-bottom:1px solid {{ $light['line-soft'] }};font-family:{{ $sans }};font-size:10px;font-weight:700;letter-spacing:.9px;text-transform:uppercase;color:{{ $light['faint'] }};">{{ __('app.space') }}</th>
                <th class="m-faint m-rule" align="right" style="padding:0 0 8px 8px;border-bottom:1px solid {{ $light['line-soft'] }};font-family:{{ $sans }};font-size:10px;font-weight:700;letter-spacing:.9px;text-transform:uppercase;color:{{ $light['faint'] }};">{{ __('app.due') }}</th>
            </tr>
        </thead>
        <tbody>
            @foreach ($deadlines as $deadline)
                @php $overdue = ($deadline['days_remaining'] ?? 0) < 0; @endphp
                <tr>
                    <td class="m-ink m-rule" style="padding:12px 8px 12px 0;border-bottom:1px solid {{ $light['line-soft'] }};font-family:{{ $sans }};font-size:15px;font-weight:600;line-height:1.4;color:{{ $light['ink'] }};">{{ $deadline['name'] }}</td>
                    <td class="m-muted m-rule" style="padding:12px 8px;border-bottom:1px solid {{ $light['line-soft'] }};font-family:{{ $sans }};font-size:13px;color:{{ $light['muted'] }};">{{ $deadline['context'] ?? '' }}</td>
                    <td class="m-rule" align="right" style="padding:12px 0 12px 8px;border-bottom:1px solid {{ $light['line-soft'] }};font-family:{{ $sans }};font-size:13px;white-space:nowrap;">
                        @if ($overdue)
                            <span class="m-chip" style="display:inline-block;padding:3px 9px;border-radius:999px;background:{{ $light['brick-tint'] }};color:{{ $light['brick-ink'] }};font-weight:700;">
                                {{ $deadline['date_formatted'] ?? '' }} · {{ __('app.digest_overdue') }}
                            </span>
                        @else
                            <span class="m-muted" style="color:{{ $light['muted'] }};">{{ $deadline['date_formatted'] ?? '' }}</span>
                        @endif
                    </td>
                </tr>
            @endforeach
        </tbody>
    </table>

    {{--
        ⚠️ SAME NOTICE AS THE TASK EMAIL, and for the same reason: the digest has
        gone to everybody entitled since before there was a screen to say no on
        (absent means ON — TaskNotificationPreferences::DIGEST_KEY), so nobody
        receiving this asked for it either. The link is optional; the sentence
        is not.
    --}}
    <x-slot:footer>
        {{ __('app.digest_footer', ['app' => config('app.name')]) }}
        @if (!empty($settingsUrl))
            <a class="m-accent" href="{{ $settingsUrl }}" style="color:{{ $light['accent'] }};">{{ __('app.notify_email_manage', ['app' => config('app.name')]) }}</a>
        @else
            {{ __('app.notify_email_manage', ['app' => config('app.name')]) }}
        @endif
    </x-slot:footer>

</x-mail-shell>
