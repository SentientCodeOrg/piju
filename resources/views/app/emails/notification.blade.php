{{--
    One task notification, by mail.

    ⚠️ EVERYTHING HERE IS ESCAPED BY BLADE — task titles and admin names are
    staff-written free text reaching an HTML body, so `{!! !!}` must never
    appear in this file.

    The envelope, the palette and the reason both are tables rather than
    stylesheets all live in `components.mail-shell`; this file is the card's
    contents and nothing else.
--}}
@php
    $swatch = \App\Support\MailPalette::pair(['ink', 'ink-soft', 'muted', 'accent', 'on-accent', 'line-soft']);
    $light = $swatch['light'];
    $sans = "-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";
    $serif = "Georgia,'Iowan Old Style','Palatino Linotype','Times New Roman',serif";
@endphp
{{-- ⚠️ THE PREHEADER IS NOT THE SUBJECT AGAIN. The subject already reads
     ":event: :title"; repeating it would spend the one extra line an inbox
     gives on nothing. Who did it is the fact the subject has no room for. --}}
<x-mail-shell :preheader="!empty($actorName) ? __('app.notify_email_by', ['name' => $actorName]) : $headline">

    <p class="m-muted" style="margin:0 0 22px;font-family:{{ $sans }};font-size:14px;color:{{ $light['muted'] }};">
        {{ __('app.digest_greeting', ['name' => $name]) }}
    </p>

    <p class="m-accent" style="margin:0 0 6px;font-family:{{ $sans }};font-size:11px;font-weight:700;letter-spacing:.9px;text-transform:uppercase;color:{{ $light['accent'] }};">
        {{ $headline }}
    </p>

    <p class="m-ink" style="margin:0;font-family:{{ $serif }};font-size:22px;line-height:1.3;font-weight:700;color:{{ $light['ink'] }};">
        {{ $title }}
    </p>

    @if (!empty($actorName))
        <p class="m-muted" style="margin:10px 0 0;font-family:{{ $sans }};font-size:13px;color:{{ $light['muted'] }};">
            {{ __('app.notify_email_by', ['name' => $actorName]) }}
        </p>
    @endif

    @if (!empty($url))
        {{-- A table rather than a styled `<a>`: Outlook draws padding on an
             inline element as a hairline, so the button would arrive as
             underlined text. The cell is the button; the link fills it. --}}
        <table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:26px 0 0;border-collapse:separate;">
            <tr>
                <td class="m-btn" style="background:{{ $light['accent'] }};border-radius:10px;">
                    <a href="{{ $url }}"
                       style="display:inline-block;padding:12px 22px;font-family:{{ $sans }};font-size:14px;font-weight:600;line-height:1;color:{{ $light['on-accent'] }};text-decoration:none;">
                        {{ __('app.notify_email_open') }}
                    </a>
                </td>
            </tr>
        </table>
    @endif

    {{--
        ⚠️ THE NOTICE IS NOT DECORATION. Task emails are ON by default
        (TaskNotificationPreferences::defaults()), so most people receiving this
        never asked for it — this paragraph is the only place they are told
        where to say no. Removing it turns an opt-out default into mail with no
        way out. The link is optional: `getFullUrl()` does not exist in every
        bootstrap, and the sentence has to read on its own without it.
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
