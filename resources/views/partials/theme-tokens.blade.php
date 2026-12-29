{{--
    The palette, inline, for the two layouts that may not depend on a build.

    ⚠️ NOT A CONVENIENCE — THE SIGN-IN PAGE AND THE ERROR PAGES CANNOT CALL
    `@vite`. errors/layout.blade.php says why in its own header: it asks the
    container for nothing but the locale, so it still renders when the build is
    the thing that broke. A 500 page that throws `Vite manifest not found`
    cannot tell anybody there was a 500. The sign-in layout is inline for the
    same reason and one more: it is served from the OTHER host.

    ⚠️ AND IT IS THE SAME RENDERER `theme:css` USES, not a copy that agrees. The
    palette used to be written down three times; a partial that restated it
    would be the fourth.

    ⚠️ `{!! !!}`, DELIBERATELY, AND SAFE FOR ONE REASON. App\Support\Theme
    validates every name and value against a narrow character allowlist and
    throws otherwise, so nothing reaching here can carry a `;`, a brace or a
    `<`. Escaping instead is not the alternative: `e()` turns the quotes in
    `'Hanken Grotesk'` into `&#039;` and the font stack stops parsing.

    ⚠️ `palette()` AND NOT `blocks()`, WHICH IS 43% SMALLER HERE. The full
    stylesheet also carries the eight per-accent blocks and a derived-ink rule
    per stored-colour variable, and neither can ever match on these two pages:
    `data-accent` is written by a composer on a layout neither of them uses, and
    nothing here carries a `--label-color` style attribute. Measured, 4,148
    bytes of accent out of 9,595 — on the page served by the host that takes the
    password, uncached and re-sent on every attempt.

    ⚠️ THESE TWO PAGES GET DARK MODE FROM THE OPERATING SYSTEM AND NOWHERE
    ELSE, which is correct rather than a shortfall. The block carries all three
    states, but `data-theme` is written by the application layout from a stored
    preference — and on the sign-in page there is nobody signed in to have one.
    A person who has chosen light and lands on a dark laptop's sign-in screen
    sees dark for as long as it takes to sign in. The alternative is a cookie
    read before authentication, which is a new surface on the host that takes
    the password, to save one screen.
--}}
<style>
{!! \App\Support\Theme::palette() !!}
</style>
