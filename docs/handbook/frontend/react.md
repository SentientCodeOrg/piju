# The frontend is moving to React, one screen at a time

Blade and 199 hand-written browser modules are being replaced by **React on
Inertia**, so the web and `piju-mobile` share one core instead of writing the
queue twice. The plan, its phases and every trap found so far are in
[the React frontend plan](../../2026-09-05-pijuapp-react-frontend.md);
operational state lives in [HANDOFF.md](../../../HANDOFF.md). Most authenticated
screens are React inside a React shell (the rail, the bar, the bottom bar, the
sections, the account menu — plan §20): `/system`, `/account`, `/workspace`,
auth, and work surfaces 1–9, 11 and 14 (including My tasks in production). What
is still Blade is the space (`/spaces/{space}` core views), Plan (`/plan`), the
task drawer's Blade half on remaining Blade pages, and — by design — the
landing and public documents. Those Blade pages still work exactly as the rest
of this handbook describes.

> **THE PRODUCT IS UNIFYING ON REACT NATIVE, STAGED — plan §18.** `@piju/ui`
> (below) wraps real `react-native-web` as of 2026-09-05, not a hand-rolled DOM
> stand-in of it. This does not change what a Blade page or an existing Tier A
> component needs to do differently today; it changes what a NEW screen must be
> shaped like before it crosses. Read plan §18 before writing one.

> **MANDATORY, ON EVERY SCREEN FROM HERE: a screen is a Tier A view that takes
> props and callbacks and knows no transport.** Inertia — `router.reload()`,
> `fetch`, the CSRF `<meta>` tag — lives in a web-only *container* that
> supplies them; on native the same view is fed by `@piju/core`'s local store.
> Trash proved the split: `resources/js/web/screens/Trash.tsx` is the
> container, `resources/js/ui/TrashView.tsx` is the view, and neither imports
> anything the other owns. Retrofitting this at screen ten is a rewrite;
> writing a new screen this way from the start is a paragraph's worth of
> discipline.

```bash
npm run test:web           # vitest over resources/js, under jsdom
npm run typecheck:core
```

> **A CONTROLLER RETURNS `Inertia::render('Trash', [...])` AND NOTHING ELSE
> CHANGES.** Routes, middleware, the tenant context, the host split, the lens
> and the superadmin gate are untouched — that is why Inertia was chosen over a
> JSON SPA. The root view is `resources/views/inertia.blade.php`, which still
> extends `app.layouts.admin` for the document and the machinery, and passes
> `reactShell` so the layout draws nothing between `<body>` and the page.

> ⚠️ **A VALIDATION FAILURE ON AN INERTIA POST MUST REDIRECT BACK, NEVER ANSWER
> JSON.** Inertia's axios call expects a redirect carrying `errors` in the
> session, or a full Inertia response; handed a plain JSON error body instead,
> it reads the answer as an external redirect and blanks the page.
> `App\Http\Requests\FormRequest::wantsJsonFailure()` now returns false for any
> request carrying `X-Inertia`, whatever `$respondsWithJson` says on the
> request class — so the 18 classes marked `$respondsWithJson = false` still
> answer a `fetch()` caller with JSON while an Inertia caller gets the
> redirect. Found on the Mailbox form; pinned by
> `SystemMailboxTest::test_an_inertia_post_gets_a_redirect_and_a_fetch_post_still_gets_json`.

> ⚠️ **THE ROOT VIEW'S PAGE JSON IS SCRIPT DATA, NOT JUST A STRING.** A prop may
> hold anything a person typed, including `<!--<script>`, and `json_encode`'s
> default `\/` escaping only stops a literal `</script>` — that sequence flips
> the HTML tokenizer into "script data double escaped", so the real closing
> tag stops closing and everything after it renders as markup instead of
> ending the script. The root view encodes the page object with
> `JSON_HEX_TAG | JSON_HEX_AMP | JSON_HEX_APOS | JSON_HEX_QUOT`. Found on the
> Log screen, which renders raw request bodies; pinned by
> `SystemLogTest::test_the_tokenizer_trap_cannot_blank_the_page_and_the_prop_survives`.

> **THE CHROME AROUND A REACT SCREEN IS `resources/js/web/chrome/`, DRAWN FROM
> ONE PROP.** `App\Services\Chrome::props()` builds `chrome` — nav items with
> their gates, pins, the workspace lens, the section sidebars, the tab strip,
> the account menu, the footer, the deletion banner — from the same tables the
> Blade components read, and `HandleInertiaRequests` shares it as a closure
> with every page. `Shell.tsx` is Inertia's persistent layout, set on every
> screen by `pages/inertia.tsx`; a visit swaps the screen inside it. Every
> string arrives translated and every href built; `types.ts` is the contract
> and `ChromePropsTest` pins it. Tier B, on purpose: it reuses the chrome's
> 3,000 lines of CSS class for class, and the phone has its own chrome.

> ⚠️ **A LINK IS A `<Link>` ONLY IF ITS DESTINATION IS REACT.** `Chrome::REACT`
> lists the Inertia paths; every row carries `inertia: true|false` from it and
> the components never guess. A screen added under Inertia goes in that list
> in the same commit, or its rail item full-loads it and tears the shell down.

> ⚠️ **THE BLADE CHROME IS STILL DRAWN, TWICE OVER.** On every Blade page as
> before, and INSIDE the Inertia root as the first paint of a React page —
> `app/partials/chrome-side.blade.php` plus `<x-app-bar>` and the footer —
> which `createRoot().render()` clears when the shell mounts. A class renamed
> on one side and not the other is a flash on every cold load. Phase 8 deletes
> the Blade side. And the Inertia client reads a `<script data-page>`, not an
> attribute on the div: the root view writes exactly what the directive would.

> ⚠️ **THE APPLICATION BAR IS SPLIT IN TWO, AND ONLY ONE HALF IS THE SCREEN'S.**
> Right of its rule sits the account menu — the application's, drawn once by
> the shell. Left of it sits the page's title, chips and actions: `AppBar.tsx`
> renders two empty anchors and `AppBarPage.tsx` portals a screen's masthead
> into them, so a screen never touches the bar. The anchors are
> `display: contents`, or the masthead stacks instead of sitting on one line.

> ⚠️ **`useChrome(url, title, keys)` PUBLISHES WHERE THE SCREEN IS; THE SHELL
> LIGHTS ITSELF.** It writes the tab's title and puts the path and the keys in
> a store (`chrome/here.ts`); `chrome/lights.ts` turns that into what is lit —
> the named keys when a screen names them, the link's own path as a prefix
> when it does not, the server's `chrome.active` before any screen has spoken;
> a pin is always lit by its space's path. Every screen calls it; none reads
> the DOM.
>
> ⚠️ **GLOBAL MODALS AND PANELS ARE MOUNTED BY `Shell.tsx` AND KEPT ACROSS VISITS.**
> `SettingsHost` (`resources/js/web/settings/Host.tsx`), `TaskPanelHost`
> (`resources/js/web/app/task/TaskPanelHost.tsx`), and `PlanWithAiHost`
> (`resources/js/web/app/plan/PlanWithAiHost.tsx`) are rendered persistently
> inside `Shell.tsx`. Each reads a pure external store (`openStore.ts`) via
> `useSyncExternalStore` and portals to `document.body` with its own Tier A view
> (`PlanWithAiModal.tsx`). `seams.ts` routes `planWithAi().open()` and document-level
> `[data-plan-ai-open]` clicks to `openPlanWithAi()`.

> ⚠️ **THE VANILLA MODULES ARE GONE — DELETED IN ROUND 6 (2026-09-18) — AND THE
> ATTRIBUTES THAT USED TO KEEP THE SHELL OUT OF THEIR WAY STAY ABSENT ANYWAY.**
> `space-pin.js`, `activity-badge.js` and `user-menu.js` used to act through
> delegated listeners on `[data-pin-id]`, `[data-unpin]`, an element id and a
> class. The React rows still carry none of those attributes, the badge still
> has no id, and the account menu's root still carries `data-chrome-react` —
> now the record of that dead contract rather than a live guard against it; see
> `resources/js/web/chrome/Rail.tsx:12-19` and `:182-198`, and
> `resources/js/web/chrome/UserMenu.tsx:4-14`. `space-identity.js` is gone too —
> it went earlier, with the Blade space (`b2dd408d`), and nothing renders
> `[data-identity-space]` any more either. Do not add those attributes to React
> markup; do not remove them.

> **Two tiers, and a tier is a directory.** `resources/js/ui/` is Tier A —
> `@piju/ui` primitives only, no DOM, no class names, no HTML elements — which
> is what let it start running on real react-native-web without the components
> changing. `resources/js/web/` is Tier B and may use anything.
> `TierAStaysPortableTest` enforces the boundary, and `@piju/ui`'s
> `StyleSheet.create` throws on a style property React Native does not have.

> ⚠️ **AND A TIER A COMPONENT CANNOT READ `var(--accent)`.** It has no
> stylesheet and no cascade, so `php artisan theme:css` emits a THIRD projection
> of `config/theme.php` — `resources/js/tokens.ts`, generated and gitignored
> beside `resources/css/tokens.css` — and components read `useTokens()`.

Browser strings still come from the `js` group — see
[translations](translations.md).

> **A READ-MOSTLY SCREEN GETS ITS SENTENCES FROM ITS CONTROLLER, NOT FROM THE
> `js` GROUP.** The twelve `/system` screens carry 270 `app.system_*` strings
> between them and change nothing in the browser after an act — every verb is
> a `router.post` the server answers with a redirect. Projecting those strings
> into the `js` group would have meant writing each of them a second time in
> three locales for `TranslationsAgreeTest` to police, so the controller builds
> every sentence with `__()`/`trans_choice()` and every date and number with
> `Formatter`, and passes finished strings as props (a flat `labels` map for
> the fixed ones, the rest inside each row). A Tier A view then has nothing to
> translate and nothing to format, which is what §18's "every string arrives
> translated" wanted anyway. The four latest — Usage, AI spend, Mailbox, Log —
> carry the Usage picker's URLs and the Mailbox form's errors as props too, the
> same way. Trash is the other case: its masthead count changes after an act
> without a round trip, so its sentences are chosen in the browser through
> `t()`/`tChoice()`. Decide by whether a sentence can change before the server
> speaks again.

> **THE `/system` SCREENS SHARE ONE VOCABULARY, `resources/js/ui/system/`.**
> `SystemTable`, `Pager`, `SearchBar`, `Button`, `Chip`, `Hint`/`Detail`/
> `Heading`, `StatCard`/`StatGrid`, `Field`, `TextLink`, `RowMenu`,
> `ConfirmPanel` — Tier A, tokens only, one docblock each. A ninth list screen builds with these and
> adds nothing; a UIkit modal in the Blade original becomes an inline
> `ConfirmPanel` with the typed-name field where the dialog had one. On the
> PHP side `App\Http\Controllers\Concerns\RendersSystemScreen::systemScreen()`
> supplies `title`, `url`, `bodyClass` and the redirect's `flash` (printed once
> by `resources/js/web/system/useFlash.ts`), and a paged list passes
> `$pager->props($path, $query)` under the prop name `pager`.

> ⚠️ **A `SystemTable` COLUMN IS SIZED BY `flex`/`minWidth`, NEVER BY ITS
> CONTENT.** There is no `<table>` under these screens, so every row is its own
> flex container: a column left at the default `flexBasis: auto` is sized by
> the text in THAT row, and the columns drift row by row — which is how
> /system/users came to print an address under the "Created" heading. Columns
> declare a weight and a floor; the table stops shrinking at the floors and
> scrolls sideways instead. A cell that opens something over the rows below it
> (the ⋯ `RowMenu`) also needs `raised` on its row: react-native-web gives
> every `View` `z-index: 0`, so each row is a stacking context a popup cannot
> paint out of.

> ⚠️ **A SORTABLE COLUMN'S URL IS THE SERVER'S, THE WIDTH IS THE SCREEN'S.** A
> heading arrives as `{ key, label, sortUrl, sort }` — `/system/usage` and
> `/system/users` both — and the container reissues `sortUrl` as one
> `router.get`. The controller maps `?sort=` through its own allow-list of
> columns (never interpolating the term), carries the search with it, and drops
> the page number; the view keeps the pixels.

> ⚠️ **`useChrome` TAKES A SET OF KEYS, BECAUSE `/system` LIGHTS TWO THINGS.**
> The section is a rail item keyed `system` plus a tab strip keyed
> `system-users`, `system-audit` and so on. A screen there calls
> `useChrome(url, title, ['system', 'system-audit'])`. Every `/system` tab is
> an Inertia visit now; a link to a Blade page (a space, an account page) is a
> full load; same-screen re-queries (search, pager, filter) are `router.get`
> visits.

> ⚠️ **`lineHeight` IS PIXELS.** react-native-web appends `px` to every number
> outside its unitless list and `lineHeight` is not on it, so the CSS habit
> `lineHeight: 1.4` renders as `line-height: 1.4px` and the glyphs stand taller
> than their line box. Four of the vocabulary's components and the shipped
> `TrashRow` said it; `@piju/ui`'s `StyleSheet.create` now throws on any
> `lineHeight` under 4. Write the pixel height (a 13px face at 1.4 is 18).

## Porting a Blade screen: the traps that have actually bitten

Every one of these cost a shipped defect or a rewritten batch during the
2026-09 migration, most of them under a fully green build. Ordered by how
often they recur. The per-page detail was in the work-surfaces sub-plan,
deleted 2026-09-15 once every page had crossed —
`git log -p -- dev-docs/2026-09-06-pijuapp-work-surfaces.md` is the archive.

- **READ THE BLADE YOU ARE REPLACING; NEVER INVENT.** Glyphs chosen *on meaning* (`fa-floppy-disk` where
  Blade saves with `fa-check`, `far fa-star` where it uses `fas fa-house`), `uk-tooltip` → a native `title`,
  `.tasks-icon-button` → a bare glyph. Nothing here compares a glyph, a paint order or an inherited colour
  to what Blade drew. **Say it in the batch's own prompt — grep the glyph or the class out of the view.**
- **A TIER B ICON NODE BESIDE A TIER A LABEL NEEDS `flexDirection: 'row'` AND `color` ON THE CONTAINER.**
  RNW's `View` defaults to `column`, so the icon draws ON TOP of the label; a raw `<i>` inherits CSS colour
  while a Tier A `<Text>` colours only itself, so every icon on every coloured button drew BLACK.
- **RAISING A ROW'S `zIndex` IS INERT INSIDE ANOTHER RNW `View`** — every `View` is a stacking context, so
  each ancestor up to the common parent must rise. The leaf reads as correctly fixed; jsdom computes no
  stacking and `.click()` skips hit testing, so only a real pointer finds it.
- **RNW's `Pressable` STOPS EVERY CLICK** — `stopPropagation()` before it even checks for an `onPress`, and
  the same for Enter/Space. Signature: `document` listeners reading capture 1 / bubble 0. **Invert the
  bridge** — React owns the press and calls the module through `web/seams.ts`. Its `{hovered, focused}`
  reaches you only through the STYLE function, and RNW `Text` does not inherit a parent `View`'s colour, so
  a hover that recolours text needs `onHoverIn`/`onHoverOut` state instead.
- **A VANILLA MODULE BINDS BY CLASS, AND A TIER A ROW HAS NONE.** Before porting rows, grep the
  layout-loaded modules for `classList.contains`, `closest('.`, `querySelector('.` and
  `addEventListener('click'` on `document`; turn each into an opt-in attribute (`[data-task-row]`, never a
  bare `[data-task-id]`). Expect two selectors in one module.
- **HOSTING THE VANILLA RICH EDITOR NEEDS FOUR THINGS, NOT THREE** — `markup`, `seededHtml`, `markdown` and
  **the hidden `data-rich-value` field itself**, which `rich-editor.js` looks up behind a silent
  `if (field !== null)`. Miss it and the editor saves nothing, in silence. `TaskRichBox.tsx` and
  `NotePane.tsx:612` are the two correct examples.
- **A `js` LANG KEY MISSING FROM ALL THREE LOCALES PASSES EVERY TEST** — `TranslationsAgreeTest` compares
  locales against each other, so equal absence is green and `t()` has no fallback. ⚠️ **A key in the ROOT
  group is not in the `js` group**: the browser is handed only the `js` block, so `t('place_where')` printed
  `place_where` on screen. And `t()` reads `PijuT` **at call time** — a module-scope constant is evaluated
  before a deferred chunk's store is published, so read labels during a render.
- **`assertSee` SURVIVES A CROSSING AND LIES** (Inertia props are escaped JSON in `data-page`) — **and the
  stale-write guard then flags every `assertSee`→`assertInertia` rewrite as a revert.** ⚠️ **Read the
  flagged commit before overriding**: on page 14 that false positive sat on a real regression.
- **`tsc` SEES WHAT THE SUITES CANNOT** — a prop a component reads and a controller never sends is invisible
  to vitest (own fixture), to `assertInertia` (asserts only named keys) and to PHPUnit. Page 9 shipped five.
- **EVERY "DELETED AT THE FLIP" LIST MUST BE RE-COMPUTED, NEVER COPIED**, and grep `tests/js` for the paths
  too — one composed from a loop variable never matches a plain grep.
- **`accessibilityState.disabled` IS INERT** in `packages/ui/primitives.tsx`, and `disabled` drops the node
  out of the tab order. "Present but not pressable, still focusable" needs the Pressable's ref.
- **A screen's view goes inside `.tasks-pane.tasks-pane--stack`** — ⚠️ but **never inside a portalled
  panel**, where `app-shell.css:653`'s split rule matches it and computes the column to zero width. And a
  Tier A `<Text>` draws in `-apple-system` unless it names `tokens['font-sans']`, with `lineHeight` pinned
  to the body's 1.5 or rows come out 10–14% shorter.
- **Flatten every model before it hits the wire** — `task.assignee` and `comments[].author` were eager-loaded
  raw, so `email` and `is_superadmin` reached anyone who could open a task.
- **`tests/js` is NOT green and is not yours** — 59 fail at HEAD and the same 59 before the Search port.
  Judge a page's own files individually, never the suite total. **Never "fix" one by asserting on the key.**
