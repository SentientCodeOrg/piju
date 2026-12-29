{{--
    The envelope every one of this product's own emails is written on.

    ⚠️ ONE SHELL, FIVE MAILS, AND IT USED TO BE FIVE SHELLS. The three task
    mails were bare `<div>`s carrying a hard-coded #667eea, and the two the
    framework sends (the password reset and the sign-in code) were Laravel's
    stock markdown theme — so a reader who got a task email and a reset in the
    same hour saw two unrelated products. This file is what makes them one, and
    `resources/views/vendor/mail/html/themes/piju.css` is the same palette
    spelled for the framework's own markdown renderer.

    ⚠️ LITERAL COLOURS, FROM `config/theme.php` VIA {@see App\Support\MailPalette}.
    A mail cannot carry `var(--accent)`: webmail rewrites the body it is handed
    and DROPS a declaration whose value it cannot resolve, which is how ink and
    ground end up the same colour rather than erroring. Never hard-code a hex
    here — the palette is decided in one file and this is not it.

    ⚠️ TABLES, INLINE STYLES, AND `role="presentation"`. Outlook renders through
    Word: no flexbox, no grid, and a `<div>` layout collapses to a single
    column at full window width. The `<style>` block is for the dark-mode
    overrides ALONE, because inline styles beat a class selector everywhere —
    which is why every rule in it carries `!important`.

    ⚠️ THE PREHEADER IS NOT DECORATION EITHER. Absent, a mail client fills the
    line beside the subject with whatever text comes first, which here is the
    greeting — so every mail in the list would read "Hello Ada,". It is hidden
    twice over (`display:none` and a zero height) and followed by a run of
    zero-width spaces, so nothing of the body leaks into that line.

    $preheader  string  The line shown beside the subject in an inbox list.
    $footer     slot    The notice saying why this arrived and where to stop it.
--}}
@props(['preheader' => ''])
@php
    $swatch = \App\Support\MailPalette::pair([
        'paper', 'surface', 'surface-2', 'ink', 'ink-soft', 'muted', 'faint',
        'line', 'line-soft', 'accent', 'accent-deep', 'accent-tint', 'on-accent',
        'brick', 'brick-tint', 'brick-ink',
    ]);
    $light = $swatch['light'];
    $dark = $swatch['dark'];

    $sans = "-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";
    // The wordmark is set in a serif on purpose: `--font-display` is Fraunces,
    // no mail client loads a webfont, and Georgia is the fallback the logo file
    // itself names for exactly this reason.
    $serif = "Georgia,'Iowan Old Style','Palatino Linotype','Times New Roman',serif";
@endphp
<!DOCTYPE html>
<html lang="{{ str_replace('_', '-', app()->getLocale()) }}" dir="{{ \App\Support\Locales::direction(app()->getLocale()) }}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light dark">
<meta name="supported-color-schemes" content="light dark">
<title>{{ config('app.name') }}</title>
<style>
    @media (prefers-color-scheme: dark) {
        .m-ground { background: {{ $dark['paper'] }} !important; }
        .m-card { background: {{ $dark['surface'] }} !important; border-color: {{ $dark['line'] }} !important; }
        .m-panel { background: {{ $dark['surface-2'] }} !important; border-color: {{ $dark['line'] }} !important; }
        .m-ink { color: {{ $dark['ink'] }} !important; }
        .m-soft { color: {{ $dark['ink-soft'] }} !important; }
        .m-muted { color: {{ $dark['muted'] }} !important; }
        .m-faint { color: {{ $dark['faint'] }} !important; }
        .m-accent { color: {{ $dark['accent'] }} !important; }
        .m-rule { border-color: {{ $dark['line'] }} !important; }
        .m-btn { background: {{ $dark['accent'] }} !important; }
        .m-btn a { color: {{ $dark['on-accent'] }} !important; }
        .m-danger { color: {{ $dark['brick-ink'] }} !important; }
        .m-chip { background: {{ $dark['brick-tint'] }} !important; color: {{ $dark['brick-ink'] }} !important; }
    }
    @media only screen and (max-width: 620px) {
        .m-card td.m-pad { padding: 24px 20px !important; }
    }
</style>
</head>
<body class="m-ground" style="margin:0;padding:0;width:100%;background:{{ $light['paper'] }};">

<div class="m-faint" style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent;font-size:1px;line-height:1px;mso-hide:all;">
    {{ $preheader }}
    {{-- Zero-width non-joiners and hard spaces, so nothing after the preheader
         is pulled into the inbox line beside it. Written as the characters
         themselves rather than as `&zwnj;` entities, because the rule the three
         bodies state — no `{!! !!}` in a mail template, ever — is worth keeping
         true of the file they are wrapped in as well, and `{{ }}` leaves a
         non-ASCII character alone. --}}
    {{ str_repeat("\u{200C}\u{00A0}", 60) }}
</div>

<table role="presentation" cellpadding="0" cellspacing="0" border="0" class="m-ground"
       style="width:100%;background:{{ $light['paper'] }};border-collapse:collapse;">
    <tr>
        <td align="center" style="padding:32px 12px 40px;">

            <table role="presentation" cellpadding="0" cellspacing="0" border="0"
                   style="width:100%;max-width:600px;border-collapse:collapse;">

                {{-- The mark and the wordmark. The cat is a curve no table of
                     cells can draw, so it is fetched: a client that holds images
                     back shows the wordmark alone, which is why `alt` is empty. From
                     `app.url`, never `asset()`: a mail sent by a request on the
                     sign-in host would point at a file WordPress answers 404. --}}
                <tr>
                    <td align="center" style="padding:0 0 22px;">
                        <table dir="ltr" role="presentation" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;">
                            <tr>
                                <td width="34" height="34" style="width:34px;height:34px;">
                                    <img src="{{ rtrim(config('app.url'), '/') }}/{{ versionedAsset('icon-192.png') }}" width="34" height="34" alt="" style="display:block;border:0;width:34px;height:34px;">
                                </td>
                                <td class="m-ink" style="padding-left:10px;font-family:{{ $serif }};font-size:21px;font-weight:700;letter-spacing:-.2px;color:{{ $light['ink'] }};">PiJu</td>
                            </tr>
                        </table>
                    </td>
                </tr>

                <tr>
                    <td class="m-card"
                        style="background:{{ $light['surface'] }};border:1px solid {{ $light['line'] }};border-radius:16px;">
                        <table role="presentation" cellpadding="0" cellspacing="0" border="0" style="width:100%;border-collapse:collapse;">
                            <tr>
                                <td class="m-pad" style="padding:32px;font-family:{{ $sans }};font-size:15px;line-height:1.55;color:{{ $light['ink-soft'] }};">
                                    {{ $slot }}
                                </td>
                            </tr>
                        </table>
                    </td>
                </tr>

                @isset($footer)
                    <tr>
                        <td class="m-muted"
                            style="padding:20px 12px 0;font-family:{{ $sans }};font-size:12px;line-height:1.6;color:{{ $light['muted'] }};text-align:center;">
                            {{ $footer }}
                        </td>
                    </tr>
                @endisset

                {{-- ⚠️ ON EVERY MAIL, INCLUDING THE ONES WITH NO NOTICE ABOVE
                     IT. The sign-in code carries no footer slot — there is
                     nothing to unsubscribe from — and a mail whose last line is
                     a six-digit number reads like a fragment of something else.

                     ⚠️ AND NOT ONE WORD OF IT IS WRITTEN HERE. The holder is
                     `app.copyright_holder`, which is deliberately NOT
                     `app.name` — the software is PiJu and the rights are the
                     operator's — and the year is `date('Y')` at render, so
                     nothing needs editing each January. This is the same line
                     `components.admin-footer` and the sign-in layout draw. --}}
                <tr>
                    <td class="m-faint"
                        style="padding:14px 12px 0;font-family:{{ $sans }};font-size:11px;line-height:1.6;color:{{ $light['faint'] }};text-align:center;">
                        &copy; {{ date('Y') }}
                        <a class="m-faint" href="{{ config('app.website') }}" style="color:{{ $light['faint'] }};text-decoration:none;">{{ config('app.copyright_holder') }}</a>
                    </td>
                </tr>

            </table>

        </td>
    </tr>
</table>

</body>
</html>
