/**
 * What `resources/js/ssr.tsx` adds to what Inertia hands it: the escaped
 * script half, and react-native-web's stylesheet in the head.
 *
 * ⚠️ THE MODULE STARTS AN HTTP SERVER WHEN IT IS IMPORTED, so
 * `@inertiajs/react/server` is mocked — and the mock keeps the render callback
 * the entry passed it, which is how the composition below is exercised without
 * a socket. `createInertiaApp` is mocked too: at step 0
 * `web/screens/Auth/` does not exist, so the entry's glob matches nothing and
 * the real one would throw on every component name. What is under test here is
 * the entry's own `.then()`, and a canned `buildSSRBody` output is exactly the
 * input that has.
 *
 * ⚠️ THE ESCAPE IS ONE STRING AWAY FROM BEING WRONG AND NOTHING ELSE CHECKS
 * IT. `buildSSRBody` escapes `/` and nothing else, so a `<!--<script` in a prop
 * puts the parser into "script data escaped", the document's own `</script>`
 * then closes nothing, and `getElementById('app')` is null — a blank page, from
 * a workspace name somebody else typed. `inertia-auth.blade.php` closes the
 * same hole on the Blade path with four `JSON_HEX_*` flags; the two paths are
 * checked separately because neither can see the other.
 */

import { describe, expect, it, vi } from 'vitest';

const captured = vi.hoisted(() => ({
  render: null as ((page: unknown) => Promise<{ head: string[]; body: string }>) | null,
  head: ['<title>Sign in</title>'] as string[],
  body: '',
}));

vi.mock('@inertiajs/react/server', () => ({
  default: (callback: (page: unknown) => Promise<{ head: string[]; body: string }>) => {
    captured.render = callback;
    return callback;
  },
}));

vi.mock('@inertiajs/react', () => ({
  createInertiaApp: async () => ({ head: captured.head, body: captured.body }),
}));

const { escapeSsrBody, pageScript } = await import('../ssr');

/** `@inertiajs/core`'s own `buildSSRBody`, so the input is the real shape. */
function buildSSRBody(id: string, page: unknown, html: string): string {
  const json = JSON.stringify(page).replace(/\//g, '\\/');

  return `<script data-page="${id}" type="application/json">${json}</script><div data-server-rendered="true" id="${id}">${html}</div>`;
}

/** The JSON text between the script tags, whichever path wrote it. */
function scriptData(body: string): string {
  const opened = body.indexOf('>') + 1;

  return body.slice(opened, body.indexOf('</script>'));
}

const HOSTILE = { component: 'Auth/Join', props: { workspace: '<!--<script & "Bob\'s sales"' }, url: '/join/abc' };

describe('the page JSON the server render writes', () => {
  it('leaves no character that can start a script-data escape', () => {
    const data = scriptData(pageScript('app', HOSTILE));

    expect(data).not.toContain('<');
    expect(data).not.toContain('>');
    expect(data).not.toContain('&');
  });

  it('still parses back to the page it was given', () => {
    expect(JSON.parse(scriptData(pageScript('app', HOSTILE)))).toEqual(HOSTILE);
  });

  /**
   * ⚠️ THE DOUBLE QUOTE IS DELIBERATELY NOT ESCAPED. `JSON_HEX_QUOT` escapes
   * quotes inside string VALUES; a blanket replace over serialised text would
   * take the delimiters with it. In script data only `<` can start an escape
   * state, so the quote costs nothing.
   */
  it('leaves the JSON delimiters alone', () => {
    expect(scriptData(pageScript('app', HOSTILE))).toContain('"component"');
  });

  it('escapes slashes, as PHP\'s json_encode does, so both paths write the same bytes', () => {
    expect(scriptData(pageScript('app', HOSTILE))).toContain('Auth\\/Join');
  });

  /**
   * ⚠️ NOT A SAFETY ESCAPE — AN AGREEMENT ONE. `'` cannot start a script-data
   * escape state, but `JSON_HEX_APOS` is one of the four flags the Blade pair
   * passes, so without it here every page carrying an apostrophe (an Italian
   * sentence, a workspace called `Bob's`) differed byte for byte between the
   * two paths while `ssr.tsx` claimed they did not.
   */
  it("escapes the apostrophe too, which is JSON_HEX_APOS's half of the same pair", () => {
    const data = scriptData(pageScript('app', HOSTILE));

    expect(data).not.toContain("'");
    expect(data).toContain('\\u0027');
    expect(JSON.parse(data)).toEqual(HOSTILE);
  });
});

describe('rewriting what buildSSRBody produced', () => {
  it('replaces the script half and keeps the document half byte for byte', () => {
    const original = buildSSRBody('app', HOSTILE, '<div>hello</div>');
    const rewritten = escapeSsrBody(original, 'app', HOSTILE);

    expect(scriptData(rewritten)).not.toContain('<');
    expect(rewritten).toContain('<div data-server-rendered="true" id="app"><div>hello</div></div>');
    expect(rewritten.endsWith(original.slice(original.indexOf('<div data-server-rendered')))).toBe(true);
  });

  /**
   * ⚠️ `data-server-rendered` IS WHAT DECIDES HYDRATION. `pages/inertia-auth.tsx`
   * branches on it to call `hydrateRoot` rather than `createRoot`, and
   * `createRoot().render()` over server-rendered children REPLACES them — so
   * losing the attribute here throws the whole server render away one frame
   * later, with nothing to see but a flash.
   */
  it('refuses a body it does not recognise rather than passing it through', () => {
    expect(() => escapeSsrBody('<div id="app">hello</div>', 'app', HOSTILE)).toThrow(/buildSSRBody/);
  });
});

describe('what the entry hands back to @inertiaHead', () => {
  it('appends react-native-web\'s stylesheet under the id the root view pins', async () => {
    captured.body = buildSSRBody('app', HOSTILE, '<div>hello</div>');

    expect(captured.render).not.toBeNull();

    const rendered = await captured.render!(HOSTILE);

    // ⚠️ `react-native-stylesheet` IS RNW'S OWN `defaultId`
    // (`StyleSheet/dom/index.js`), and it is what lets `createCSSStyleSheet`
    // ADOPT the element `inertia-auth.blade.php` prints in its SSR-absent
    // branch instead of inserting a second one at the top of the head.
    const sheet = rendered.head.find((element) => element.startsWith('<style id='));

    expect(sheet).toBeDefined();
    expect(sheet).toMatch(/^<style id="react-native-stylesheet">/);
    expect(sheet).toContain('body{margin:0;}');
  });

  it('keeps whatever the head manager already put there', async () => {
    captured.body = buildSSRBody('app', HOSTILE, '<div>hello</div>');

    const rendered = await captured.render!(HOSTILE);

    expect(rendered.head[0]).toBe('<title>Sign in</title>');
    expect(rendered.head).toHaveLength(2);
  });

  it('escapes the body it returns, not only the one a caller escapes by hand', async () => {
    captured.body = buildSSRBody('app', HOSTILE, '<div>hello</div>');

    const rendered = await captured.render!(HOSTILE);

    expect(scriptData(rendered.body)).not.toContain('<');
    expect(rendered.body).toContain('data-server-rendered="true"');
  });
});
