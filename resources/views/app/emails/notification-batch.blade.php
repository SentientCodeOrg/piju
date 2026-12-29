{{--
    One reader's held notifications, as a single message.

    ⚠️ EVERYTHING HERE IS ESCAPED BY BLADE — task titles and admin names are
    staff-written free text reaching an HTML body, so `{!! !!}` must never
    appear in this file.

    ⚠️ ONE LINE PER ITEM, NOT ONE CARD. The whole point of the reader asking for
    these together is that they are scanned in one pass; a summary that repeats
    the single mail's layout eight times is eight mails in one envelope. The
    rows are hairline-separated for that reason and carry no button of their
    own — the title IS the link.

    The envelope and the palette live in `components.mail-shell`.

    $name         string
    $rows         [['headline','title','actorName','url'], …] in order.
    $alsoWaiting  int — items left for the next sweep, usually nought.
    $settingsUrl  string|null
--}}
@php
    $swatch = \App\Support\MailPalette::pair(['ink', 'ink-soft', 'muted', 'faint', 'accent', 'line-soft']);
    $light = $swatch['light'];
    $sans = "-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";
    $serif = "Georgia,'Iowan Old Style','Palatino Linotype','Times New Roman',serif";
    $intro = trans_choice('app.notify_batch_intro', count($rows), ['count' => count($rows)]);
@endphp
<x-mail-shell :preheader="$intro">

    <p class="m-muted" style="margin:0 0 6px;font-family:{{ $sans }};font-size:14px;color:{{ $light['muted'] }};">
        {{ __('app.digest_greeting', ['name' => $name]) }}
    </p>

    <p class="m-ink" style="margin:0 0 8px;font-family:{{ $serif }};font-size:20px;line-height:1.35;font-weight:700;color:{{ $light['ink'] }};">
        {{ $intro }}
    </p>

    <table role="presentation" cellpadding="0" cellspacing="0" border="0" style="width:100%;border-collapse:collapse;">
        @foreach ($rows as $row)
            <tr>
                <td class="m-rule" style="padding:14px 0;border-top:1px solid {{ $light['line-soft'] }};">
                    <span class="m-faint" style="font-family:{{ $sans }};font-size:10px;font-weight:700;letter-spacing:.9px;text-transform:uppercase;color:{{ $light['faint'] }};">{{ $row['headline'] }}</span><br>
                    @if (!empty($row['url']))
                        <a class="m-accent" href="{{ $row['url'] }}" style="font-family:{{ $sans }};font-size:15px;font-weight:600;color:{{ $light['accent'] }};text-decoration:none;">{{ $row['title'] }}</a>
                    @else
                        <span class="m-ink" style="font-family:{{ $sans }};font-size:15px;font-weight:600;color:{{ $light['ink'] }};">{{ $row['title'] }}</span>
                    @endif
                    @if (!empty($row['actorName']))
                        <br><span class="m-muted" style="font-family:{{ $sans }};font-size:12px;color:{{ $light['muted'] }};">{{ __('app.notify_email_by', ['name' => $row['actorName']]) }}</span>
                    @endif
                </td>
            </tr>
        @endforeach
    </table>

    {{-- ⚠️ SAID RATHER THAN SILENTLY TRUNCATED. A reader whose backlog is
         larger than one message can hold has to be told the rest exists, or the
         cap is indistinguishable from losing them. --}}
    @if ($alsoWaiting > 0)
        <p class="m-muted" style="margin:18px 0 0;font-family:{{ $sans }};font-size:13px;color:{{ $light['muted'] }};">
            {{ __('app.notify_batch_more', ['count' => $alsoWaiting]) }}
        </p>
    @endif

    {{--
        ⚠️ THE NOTICE IS NOT DECORATION — the same rule the single notification
        states. Task emails are ON by default, so most people receiving this
        never asked for it, and this paragraph is the only place they are told
        where to say no. The link is optional: `getFullUrl()` does not exist in
        every bootstrap, and the sentence has to read on its own without it.
    --}}
    <x-slot:footer>
        {{ __('app.notify_email_footer', ['app' => config('app.name')]) }}
        @if (!empty($settingsUrl))
            <a class="m-accent" href="{{ $settingsUrl }}" style="color:{{ $light['accent'] }};">{{ __('app.notify_email_manage', ['app' => config('app.name')]) }}</a>
        @else
            {{ __('app.notify_email_manage', ['app' => config('app.name')]) }}
        @endif
    </x-slot:footer>

</x-mail-shell>
