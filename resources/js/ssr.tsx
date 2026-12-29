/**
 * The React tree, rendered by a Node process before the browser sees it.
 *
 * ⚠️ IT IS A SIBLING OF `pages/`, NEVER A MEMBER OF IT, AND THAT IS LOAD-
 * BEARING. `vite.config.js` globs every `.tsx` in `resources/js/pages/` into
 * the CLIENT input array; an SSR entry there would be built for the browser
 * too — with `@inertiajs/react/server` and node's `http`, `node:cluster` and
 * `node:os` inside it — and `EveryViteEntryExistsTest::
 * test_every_built_entry_is_named_by_some_view` would fail it outright, since
 * an SSR entry is never `@vite`'d. It reaches this build through
 * `laravel({ ssr: … })` and nothing else. See plan §3.3.
 *
 * ⚠️ ITS OWN `setup`, AND SHARING `pages/inertia-auth.tsx`'s WOULD FAIL
 * SILENTLY AND FOR EVER. On the server Inertia calls
 * `setup({ el: null, App, props })` — `el` is null BY DESIGN — and **the
 * return value is the tree it renders**. The client entry's `setup` throws on
 * `el === null` and returns nothing; used here it would break every server
 * render, and the breakage looks like success: /render 500s, the gateway
 * returns null, the root view falls through to the client pair, the process
 * still answers /health, `SsrHealth` still reads healthy, and the only trace
 * is one `LogSsrFailure` line a minute. So this file has no `el`, no
 * `createRoot`, no `hydrateRoot` and no throw — it returns the element.
 *
 * ⚠️ THE GLOB IS THE SAME SET AS `pages/inertia-auth.tsx`'s AND NOT THE SAME
 * STRING, BECAUSE THIS FILE IS ONE DIRECTORY HIGHER. `import.meta.glob`
 * resolves its pattern against the importing file, so the client entry's
 * `../web/screens/Auth/**` written here would mean `resources/web/screens/`,
 * which does not exist — the glob would match nothing, every `resolve()` would
 * throw, and every guest page would client-render with one log line a minute
 * as the only symptom. `TheSsrEntryAgreesWithTheGuestEntryTest` therefore
 * compares the two patterns RESOLVED to repo-relative paths rather than
 * character for character; the plan (§3.3, §6) asked for the literal string
 * and the literal string is the bug.
 *
 * ⚠️ AND IT COMPARES THE GLOB ONLY. The two `setup`s are deliberately
 * different — see above — so a test that compared them would pin the exact bug
 * this file exists to avoid.
 *
 * ⚠️ REACT-NATIVE-WEB'S STYLESHEET REACHES THE DOCUMENT FROM HERE AND FROM
 * NOWHERE ELSE. RNW resolves `style` props to atomic class names backed by a
 * runtime sheet it injects on the client; server-rendered markup carries the
 * class names and none of the CSS. `AppRegistry` is not used anywhere in this
 * tree, so this file reads the sheet itself and appends it to the head array
 * `@inertiaHead` prints. `createCSSStyleSheet` on the client does
 * `root.getElementById(id)` and ADOPTS an existing element with that id, which
 * is what makes this the library's own SSR path rather than a trick — and why
 * `inertia-auth.blade.php` prints an empty `<style id="react-native-
 * stylesheet">` in its SSR-ABSENT branch only: one element, one place in the
 * cascade, whichever path served the page.
 *
 * ⚠️ THE SHEET IS A PROCESS-WIDE SINGLETON AND IT ACCUMULATES — page two
 * carries page one's rules. It plateaus at the union of the eight guest
 * screens and a superset never mis-styles, but it is not "this page's CSS".
 */

import { createInertiaApp, type ResolvedComponent } from '@inertiajs/react';
import createServer from '@inertiajs/react/server';
import { renderToString } from 'react-dom/server';
import { StyleSheet } from 'react-native-web';

import { withLocale } from './web/LocaleBoundary';
import type { ReactNode } from 'react';
import { GuestAppearance } from './web/guest/GuestAppearance';

/**
 * ⚠️ `packages/ui/react-native-web.d.ts` DECLARES THE SEVEN COMPONENTS AND NO
 * MORE, ON PURPOSE — it exists so `primitives.tsx` can narrow an untyped
 * boundary to one file. `StyleSheet.getSheet()` is the one thing outside that
 * boundary anything needs, and it is needed exactly here, so it is declared
 * exactly here rather than widening the package's own surface. The shape is
 * `react-native-web/dist/exports/StyleSheet/index.js`'s `getSheet()`.
 */
declare module 'react-native-web' {
  export const StyleSheet: {
    getSheet(): { id: string; textContent: string };
  };
}

/**
 * The root element id Inertia writes, and the one the root view expects.
 *
 * ⚠️ NOT PASSED TO `createInertiaApp` — its SSR overload types `id` as
 * `undefined` and refuses the option outright, so `'app'` here has to agree
 * with the library's own default by hand. It is used below only to find and
 * rewrite the script half of what the library produced.
 */
const ROOT_ID = 'app';

const screens = import.meta.glob<{ default: ResolvedComponent }>(
  ['./web/screens/Auth/**/*.tsx', '!./web/screens/Auth/**/__tests__/**'],
  { eager: true }
);

/**
 * The `<script data-page>` half of the document, with no character in it that
 * can start an HTML script-data escape.
 *
 * ⚠️ THE LIBRARY'S OWN VERSION HAS A HOLE NO PHP FLAG CAN REACH.
 * `buildSSRBody` is `JSON.stringify(page).replace(/\//g,'\\/')`
 * (`@inertiajs/core/dist/index.js`): escaping `/` stops a literal `</script>`
 * and nothing else. A `<!--` inside script data puts the parser into "script
 * data escaped", a following `<script` into "script data double escaped", and
 * from there the document's own `</script>` closes nothing and
 * `getElementById('app')` is null — a blank page. A workspace named
 * `<!--<script` is enough, and `/join/{token}` puts a workspace name typed by
 * somebody else into a guest's props.
 *
 * `inertia-auth.blade.php` closes the same hole on the Blade path with
 * `JSON_HEX_TAG | JSON_HEX_AMP | JSON_HEX_APOS | JSON_HEX_QUOT`. This is the
 * Node half of that pair, and it emits the same six-character escapes PHP's
 * flags do — backslash, u, 0, 0, 3, C for a less-than sign.
 *
 * ⚠️ `<`, `>`, `&` AND `'` — NEVER THE DOUBLE QUOTE. `JSON_HEX_QUOT` escapes
 * quotes inside string VALUES; a blanket replace over already-serialised text
 * would hit the delimiters too and destroy the JSON. All four characters below
 * can only ever appear inside a JSON string literal (the structural characters
 * are `{}[]",:` and the bare literals), so replacing them with their `\uXXXX`
 * form is exact — and in script data only `<` can start an escape state
 * anyway.
 *
 * ⚠️ THE APOSTROPHE IS HERE FOR AGREEMENT, NOT FOR SAFETY. `'` cannot start a
 * script-data escape state, so nothing about it is dangerous; PHP's
 * `JSON_HEX_APOS` escapes it regardless, and without the same replace here any
 * page carrying one — an Italian sentence, a workspace called `Bob's` —
 * differed byte for byte between the two paths while this file claimed they
 * did not. (Non-ASCII agrees for the mirror-image reason: the Blade pair now
 * passes `JSON_UNESCAPED_UNICODE`, which is what `JSON.stringify` already
 * does.)
 *
 * ⚠️ THE `/` ESCAPE IS KEPT THOUGH IT IS NOW REDUNDANT. PHP's `json_encode`
 * escapes slashes unless told not to, so keeping it is what makes the two
 * paths emit the same bytes for the same page — which is the only reason a
 * test can meaningfully assert "both paths" at all.
 */
export function pageScript(id: string, page: unknown): string {
  const json = JSON.stringify(page)
    .replace(/\//g, '\\/')
    .replace(/</g, '\\u003C')
    .replace(/>/g, '\\u003E')
    .replace(/&/g, '\\u0026')
    .replace(/'/g, '\\u0027');

  return `<script data-page="${id}" type="application/json">${json}</script>`;
}

/**
 * `buildSSRBody`'s output with its script half replaced by {@see pageScript}'s.
 *
 * ⚠️ THE DOCUMENT HALF IS KEPT VERBATIM AND IS FOUND BY ITS OPENING TAG, not
 * rebuilt: `<div data-server-rendered="true" id="app">` is the attribute
 * `pages/inertia-auth.tsx` branches on to call `hydrateRoot` instead of
 * `createRoot`, and re-writing it here would put the one thing that decides
 * whether the server's paint survives into a string this file assembles. If
 * the marker is not there the library has changed shape underneath us, and
 * throwing is right: a render that failed is logged and falls back to the
 * client, whereas a body silently passed through unescaped is the hole above,
 * live.
 */
export function escapeSsrBody(body: string, id: string, page: unknown): string {
  const marker = `<div data-server-rendered="true" id="${id}">`;
  const at = body.indexOf(marker);

  if (at === -1) {
    throw new Error(`Inertia's SSR body no longer starts its document at ${marker}; resources/js/ssr.tsx must be re-read against @inertiajs/core's buildSSRBody.`);
  }

  return pageScript(id, page) + body.slice(at);
}

void createServer((page) =>
  createInertiaApp({
    page,
    render: renderToString,

    resolve: (name) => {
      const found = screens[`./web/screens/${name}.tsx`];

      if (found === undefined) {
        throw new Error(`No guest screen named ${name} under resources/js/web/screens/Auth/.`);
      }

      const screen = found.default as ResolvedComponent & { layout?: (page: ReactNode) => ReactNode };
      screen.layout ??= withLocale;
      return screen;
    },

    // ⚠️ IT RETURNS. See this file's own header: on the server the return
    // value IS what `renderToString` is handed.
    setup: ({ App, props }) => (
      <GuestAppearance>
        <App {...props} />
      </GuestAppearance>
    ),
  }).then((rendered) => {
    const sheet = StyleSheet.getSheet();

    return {
      head: [...rendered.head, `<style id="${sheet.id}">${sheet.textContent}</style>`],
      body: escapeSsrBody(rendered.body, ROOT_ID, page),
    };
  })
);
