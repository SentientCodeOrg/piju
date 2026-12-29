{{--
    The two mails the framework sends — the password reset and the sign-in
    code — drawn on the product's own envelope.

    ⚠️ THE DATA IS A `MailMessage`'S, NOT A CONTROLLER'S. Both notifications
    still build themselves with `->greeting()`, `->line()` and `->action()`;
    handing `->view()` a template only changes who RENDERS that, so
    `$introLines`, `$outroLines`, `$actionText` and `$actionUrl` arrive here
    already assembled. Keeping the builder is not decoration:
    `PasswordResetTest` reads `$mail->actionUrl` to pin the reset link to the
    sign-in host, and a template that took the URL as its own parameter would
    leave that assertion pointing at nothing.

    ⚠️ AND NOT LARAVEL'S MARKDOWN THEME, which is what these two used. It ships
    a different card, a different button, a different footer and its own
    "© year, all rights reserved" — so a reader who got a task mail and a reset
    in the same hour saw two products. There is no `resources/views/vendor/mail`
    here on purpose: one shell renders all five.

    ⚠️ A LINE IS TEXT, NOT MARKDOWN. `Illuminate\Mail\Markdown` is not in this
    path, so `**bold**` in a `->line()` would arrive with its asterisks. The
    sign-in code was written that way and is now `$code`, which is a better
    thing to look at than bold body text anyway.

    $greeting    string|null
    $introLines  string[]
    $outroLines  string[]
    $actionText  string|null
    $actionUrl   string|null
    $code        string|null  A sign-in code, shown as a code rather than a line.
--}}
@php
    $swatch = \App\Support\MailPalette::pair([
        'ink', 'ink-soft', 'muted', 'accent', 'accent-tint', 'on-accent', 'surface-2', 'line',
    ]);
    $light = $swatch['light'];
    $sans = "-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";
    $serif = "Georgia,'Iowan Old Style','Palatino Linotype','Times New Roman',serif";
    $mono = "ui-monospace,SFMono-Regular,Menlo,Consolas,'Liberation Mono',monospace";
    $intro = $introLines ?? [];
    $outro = $outroLines ?? [];
    $code = $code ?? null;
@endphp
{{-- ⚠️ THE FIRST LINE, NOT THE SUBJECT. Both subjects say what the mail is;
     the preheader says what it wants, which is the sentence under the
     greeting. --}}
<x-mail-shell :preheader="$intro[0] ?? ''">

    @if (!empty($greeting))
        <p class="m-ink" style="margin:0 0 14px;font-family:{{ $serif }};font-size:22px;line-height:1.3;font-weight:700;color:{{ $light['ink'] }};">
            {{ $greeting }}
        </p>
    @endif

    @foreach ($intro as $line)
        <p class="m-soft" style="margin:0 0 14px;font-family:{{ $sans }};font-size:15px;line-height:1.6;color:{{ $light['ink-soft'] }};">
            {{ $line }}
        </p>

        {{-- ⚠️ UNDER THE FIRST LINE, NOT UNDER ALL OF THEM. That line is
             "Your code for signing in is:" — it announces the code, so
             anything between the two makes it announce the wrong thing. The
             lines after it say how long the code lasts and what an unexpected
             one means, and both read as notes on a code already shown. --}}
        @if ($loop->first && !empty($code))
            {{-- ⚠️ SELECTABLE TEXT, NOT A PICTURE OF A CODE. It is carried to
                 another window by hand — that is what makes it a second factor
                 — so it has to be copyable, and spaced wide enough to be read
                 aloud. --}}
            <table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:4px 0 20px;width:100%;border-collapse:collapse;">
                <tr>
                    <td class="m-panel" align="center"
                        style="padding:18px 12px;background:{{ $light['surface-2'] }};border:1px solid {{ $light['line'] }};border-radius:12px;">
                        <span class="m-ink" style="font-family:{{ $mono }};font-size:30px;font-weight:700;letter-spacing:.28em;color:{{ $light['ink'] }};">{{ $code }}</span>
                    </td>
                </tr>
            </table>
        @endif
    @endforeach

    {{-- ⚠️ AND STILL DRAWN IF THERE IS NO LINE TO PUT IT UNDER. The block above
         hangs off `$loop->first`, so a message with a code and no intro lines
         would send somebody a sign-in mail with no code in it. --}}
    @if (empty($intro) && !empty($code))
        <table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:4px 0 20px;width:100%;border-collapse:collapse;">
            <tr>
                <td class="m-panel" align="center"
                    style="padding:18px 12px;background:{{ $light['surface-2'] }};border:1px solid {{ $light['line'] }};border-radius:12px;">
                    <span class="m-ink" style="font-family:{{ $mono }};font-size:30px;font-weight:700;letter-spacing:.28em;color:{{ $light['ink'] }};">{{ $code }}</span>
                </td>
            </tr>
        </table>
    @endif

    @if (!empty($actionUrl) && !empty($actionText))
        {{-- A table rather than a styled `<a>`: Outlook draws padding on an
             inline element as a hairline, so the button would arrive as
             underlined text. The cell is the button; the link fills it. --}}
        <table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:6px 0 20px;border-collapse:separate;">
            <tr>
                <td class="m-btn" style="background:{{ $light['accent'] }};border-radius:10px;">
                    <a href="{{ $actionUrl }}"
                       style="display:inline-block;padding:12px 22px;font-family:{{ $sans }};font-size:14px;font-weight:600;line-height:1;color:{{ $light['on-accent'] }};text-decoration:none;">
                        {{ $actionText }}
                    </a>
                </td>
            </tr>
        </table>
    @endif

    @foreach ($outro as $line)
        <p class="m-muted" style="margin:0 0 10px;font-family:{{ $sans }};font-size:13px;line-height:1.6;color:{{ $light['muted'] }};">
            {{ $line }}
        </p>
    @endforeach

    @if (!empty($actionUrl))
        {{-- ⚠️ THE ADDRESS IN FULL, BELOW THE CARD. A button is a link whose
             destination is invisible, and this is a mail about a password —
             the one place a reader should be able to see where they are being
             sent before they go. It is also the fallback for a client that
             draws the button as nothing at all. --}}
        <x-slot:footer>
            {{ __('app.email_link_fallback') }}<br>
            <a class="m-accent" href="{{ $actionUrl }}" style="color:{{ $light['accent'] }};word-break:break-all;">{{ $actionUrl }}</a>
        </x-slot:footer>
    @endif

</x-mail-shell>
