# Assets

Every stylesheet and script this application wrote lives under `resources/` and
is served by Vite. Views name **entries**, not files:

```blade
@vite('resources/js/pages/app-space-1.js')
@vite(['resources/css/app.css', 'resources/css/gantt.css'])
```

`vite.config.js` globs its inputs from `resources/css/*.css` and
`resources/js/pages/*.js`, so a new stylesheet or entry needs no config edit.
The 108 modules under `resources/js/app/` are **not** entries — an entry
imports them, which is what lets Rollup bundle and share them.

> **`public/build` is gitignored, so a deploy has to run `npm run build`.** The
> page throws `Vite manifest not found` without it. This is the opposite of
> Sentient OS, where the build is committed because a deploy is a git push to a
> bare repo that runs no npm.

**A page entry's import order is the contract.** These files were `<script src>`
tags executed top to bottom and they talk through `window.Tasks*` seams written
at load. Rollup runs side-effect imports in statement order, so the list *is*
that order — reordering it is a behaviour change.

**What is still on plain tags in `public/`:** UIkit's stylesheet and script,
Font Awesome, Tom Select. UIkit has to be linked **first** so it loses every tie
to a rule of ours; bundling it would hand that order to Rollup. `versionedAsset()`
serves these and nothing else.

**The mark is `App\Support\Mark`, and every file that shows it is written from
there.** `php scripts/build-icons.php` writes `favicon.svg`, `logo-square.svg`,
`logo.svg`, `logo-dark.svg`, the four PNGs and `favicon.ico`; commit what it writes.
`IconsMatchTheMarkTest` reads each one back — the SVGs byte for byte, the PNGs
by sampling pixels where the shapes should be — and checks the class's hexes
against `config/theme.php`, so a number changed without the script is a red
build rather than a tab icon that disagrees with the home screen. The SVGs
carry their dark twin in a `prefers-color-scheme` rule that follows the in-app
toggle; the PNGs are light only, because no manifest icon has a dark variant.

**The mails fetch the mark.** The cat is a curve no table of cells can draw, so
`components/mail-shell.blade.php` links `icon-192.png`. A client that holds
images back shows the wordmark alone, hence the empty `alt`.

**And the script stamps `site.webmanifest`'s icon paths with a hash of each
file's bytes** — `App\Support\IconManifest`, `src` only, everything else in
that JSON left as written. ⚠️ **CLOUDFLARE CACHES `public/` FOR FOUR HOURS,
SEPARATELY PER HOST.** On 2026-09-05, after `d8716c2` replaced the whole icon
set, `web.piju.app/icon-192.png` and `/icon-maskable-512.png` went on answering
the PREVIOUS files — `cf-cache-status: HIT`, `age: 4444` — while `piju.app` and
every `?v=` URL served the new ones. The pages were never exposed, because
`versionedAsset()` stamps every icon a layout links and the manifest itself;
these three `src` values inside a static file were the only bare paths left,
and a home screen that has already installed the app re-reads them only when
the manifest changes. The version is a hash rather than `versionedAsset()`'s
mtime because this file is COMMITTED: an mtime would rewrite it on every
checkout and every rebuild that drew the same icon.

**`@vite` always emits `type="module"`, which defers.** There is no way to say
"run this before the parser moves on", so an inline `<script>` that issues a
request would slip past `transport-interceptor.js`'s `onRequest`/`onResponse`/
`onNetworkError` hooks — which `offline-outbox.js` uses to stamp a queued
request, not to attach a token — without erroring. There are currently zero
such inline scripts, and that is load-bearing.

**Nothing attaches a CSRF token; nothing has to.** Laravel 13's
`PreventRequestForgery` accepts a same-origin `fetch` on its Fetch Metadata
alone (`Sec-Fetch-Site: same-origin`) — a wrong token passes too, measured
(`dev-docs/2026-09-05-pijuapp-react-frontend.md` §20). The header is sent
anyway, belt and braces, by the two React callers that write it themselves
from `<meta name="csrf-token">`: `resources/js/web/chrome/Rail.tsx:91`,
`resources/js/web/screens/Trash.tsx:108`.

**Tests render views with `withoutVite()`**, guarded by
`EveryViteEntryExistsTest` — see [writing tests](../testing/writing-tests.md).

**`resources/js/package.json` no longer pins `"type": "commonjs"`.** It used to
exist purely so Node's `require()` would read these as browser scripts rather
than as ESM (the root package is `"type": "module"`, under which top-level
`this` is `undefined` and the UMD tail hands the IIFE nothing). Every
`tests/js/` suite now loads its browser module with `readFileSync` + `new
Function`, which never consults `package.json` either way; the two files that
still need a `require()`-shaped `module.exports` — `offline-outbox.js` and
`offline-store.js` — get one from `tests/js/helpers/commonjs.mjs` instead.
