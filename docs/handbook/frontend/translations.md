# Translations in the browser

## Available locales

The web, desktop and mobile apps support twenty-five selectable locales:

| Locale | Language | Picker label |
|---|---|---|
| `en` | English | English |
| `it` | Italian | Italiano |
| `es` | Spanish | Español |
| `fr` | French | Français |
| `de` | German | Deutsch |
| `pt-BR` | Portuguese (Brazil) | Português (Brasil) |
| `pt-PT` | Portuguese (Portugal) | Português (Portugal) |
| `pl` | Polish | Polski |
| `ro` | Romanian | Română |
| `nl` | Dutch | Nederlands |
| `da` | Danish | Dansk |
| `el` | Greek | Ελληνικά |
| `bg` | Bulgarian | Български |
| `sv` | Swedish | Svenska |
| `nb` | Norwegian Bokmål | Norsk bokmål |
| `fi` | Finnish | Suomi |
| `cs` | Czech | Čeština |
| `sk` | Slovak | Slovenčina |
| `hu` | Hungarian | Magyar |
| `uk` | Ukrainian | Українська |
| `tr` | Turkish | Türkçe |
| `id` | Indonesian | Bahasa Indonesia |
| `ja` | Japanese | 日本語 |
| `ko` | Korean | 한국어 |
| `zh-Hans` | Simplified Chinese | 简体中文 |

`App\Support\Locales::shipped()` discovers the locale directories under
`lang/`; its result supplies the server's language pickers and validators.
Browser bundles and shared native labels are generated from these catalogues.
Desktop locale imports live in `apps/desktop/src/locale.ts` and must include
every supported locale.

Portuguese has separate Brazilian and European catalogs. Bare `pt` device
and browser preferences select `pt-PT`; `pt-BR` selects Brazilian wording.
There is no bare `pt` catalog.

Simplified Chinese uses the script tag `zh-Hans`. Browser/device `zh`,
`zh-CN`, `zh-SG` and `zh-Hans` select it. Explicit Traditional Chinese tags
(`zh-Hant`, `zh-TW`, `zh-HK`) fall through to the next supported preference;
they never silently select Simplified Chinese. Locale path validation accepts
two- or three-letter languages with optional region/script tags, and the
registered Provençal tag `oc-provenc`. Saved person preferences have room for
thirty-two characters; unsupported catalogs still cannot be selected.

RTL languages are not enabled yet. Direction helpers and platform boundaries
are in progress; layout, editing and native device acceptance remain open. See the
[right-to-left support plan](../../2026-10-04-right-to-left-support.md) for
Arabic, Hebrew and Persian across all three platforms.

Luxembourgish (`lb`), Catalan (`ca`), Galician (`gl`), Provençal
(`oc-provenc`), Neapolitan (`nap`), Sicilian (`scn`) and Sardinian (`sc`)
are requested additions, **not available locales yet**. Tag handling and
preference storage are ready; catalogues and native platform resources remain
to be built. Classical Provençal and Limba Sarda Comuna are the approved
written standards. See the
[regional language implementation plan](../../2026-10-04-regional-language-locales.md)
for the language tags, written standards and acceptance checks. Keep this
section separate from the available-locale table until the additions ship.

## Browser copy

`lang/{locale}/app.php` is the only place a browser string is written. Its
`js` group (including the legacy Portuguese alias) is projected by
**`php artisan lang:js`**
into `resources/js/lang/{locale}.js`, which the build and `pretest` run first.
The layout loads the reader's own, **first**, before any module:

```blade
@vite('resources/js/lang/' . app()->getLocale() . '.js')
```

Each browser file reads it in one line, at the top of its IIFE:

```js
var t = typeof PijuT === 'function' ? PijuT : function (key) { return key; };
```

> **A MISS RETURNS THE KEY, exactly as `__()` does. Never reintroduce a fallback
> argument.** `t('save_failed', 'Could not save')` is what this replaced, and for
> the whole life of this repository it had been answering "Could not save" to
> Italian and Spanish readers, because `window.t` was defined nowhere. A miss
> that looks like working English is a bug nobody reports. `save_failed` on
> screen is a bug report.

> **A bare `PijuT`, not `window.PijuT`.** Same object in a browser; under
> `new Function(source)` — how 106 of the 118 files in `tests/js` load a module —
> only the bare name resolves. That is also why these files are NOT ES modules
> and cannot import the store: a top-level `import` in a classic function body is
> a SyntaxError. See §9b of the separation design.

> ⚠️ **A BROWSER STRING MUST BE IN THE `js` GROUP OR IT REACHES THE SCREEN AS
> ITS KEY.** `php artisan lang:js` projects that group and no other, and the
> Blade half of these pages reads the top-level one. A sentence needed by both
> is written twice on purpose; `TranslationsAgreeTest` fails the build if the
> two copies ever disagree. The two groups are otherwise independent namespaces
> that reuse short names — `app.access` is a tab, `app.js.access` is a dialog.

> ⚠️ **A PLURAL CHOSEN IN THE BROWSER GOES THROUGH `tChoice()`.** `trans_choice`
> is a server function and a count that changes after an act cannot wait for a
> round trip, so Laravel's own `{0}|{1}|[2,*]` string crosses whole. It handles
> those two forms and nothing else: a locale whose plural rule needs more must
> have its sentence chosen on the server and passed as a finished string.

Polish, Romanian, Czech, Slovak and Ukrainian count labels use number-neutral wording where the browser
and shared native helper only distinguish one from other (for example,
“Zadania: 22”). Keep that wording valid for 1, 2, 5, 21 and 22 when editing it.

**Tests get the real English strings**, via `--import tests/js/helpers/translations.mjs`.
To override for one test, wrap the *evaluation* (not the assertion — a module
reads its translator once, as its IIFE runs): `withStrings(map, fn)`,
`withTranslator(fn, body)`, or `recordWith(into, body)` to capture which keys
were asked for. A `t:` spread onto a stub window reaches nothing any more.

`BrowserTranslationsTest` is the gate: it asserts a string that differs
**between** locales, because asserting that a string merely appears is what
passed all along.

## Native phone copy

Native-only phone labels live in `lang/{locale}/mobile.php`.
`php scripts/build-shared-ui.php` projects them into
`packages/ui/generated/native.ts`, alongside every shared view's labels for
all shipped languages. Commit the projections. `apps/mobile/src/ui/strings.ts`
reads them through live getters: the device language applies before sign-in,
then the paired account's language applies, including offline launches.

Shared RNW views also need its direction context: HTML `dir` alone does not
resolve their logical styles. Web's `LocaleBoundary` reads the Inertia locale
inside its page context, including guest SSR. Desktop's `DesktopTheme` follows
the resolved loaded catalog through `onDesktopLocale`. Both use
`@piju/ui/web/direction`, which adds no DOM wrapper or tree remount. Use logical
start/end margins for interface spacing; user-written content and editor
direction still follow the RTL plan's separate acceptance checks.
