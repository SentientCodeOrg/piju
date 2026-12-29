// The differential harness (collaborative-editing plan §3 "D", §7 P0).
//
// Every script in scripts/*.json runs on BOTH engines (`rich`, `prose`) in BOTH
// browsers (Chrome — the installed channel — and WebKit). Per browser, the
// prose run must end with the same hidden-field Markdown, `input` count and
// `change` count as the rich run, unless allow.json settles the difference.
// Exits non-zero on anything else. Run by hand, never in the suite, and only
// when no other suite is running on this machine.
//
//   PLAYWRIGHT_DIR=<scratchpad dir with `npm i playwright` and
//                   `npx playwright install webkit` done there, never the repo>
//   node tools/editor-diff/run.mjs [--no-build] [--only=<name substring>] [--browser=chrome|webkit] [--verbose]
//
// A script: { "name", "seed", "chrome": "description|comment|commentEdit|note",
//   "editable"?: bool, "spec"?: { ...overrides of the chrome spec, e.g. "uploads": "inline" }, "steps": [ ... ] }, each step ONE of:
//   { "type": "words" }                      keyboard.type
//   { "key": "ControlOrMeta+b" }             keyboard.press (Playwright key names)
//   { "click": "<selector>" }                inside the box, e.g. [data-rich-do=\"bold\"]
//   { "click": "<selector>", "choose": { "name", "type" } }  the click opens a file dialog: answer it with one file
//   { "hover": "<selector>" }                the mouse over it (the gutter controls show on hover)
//   { "select": "start" | "end" | "all" | { "text": "word" } }  a DOM selection in the input
//   { "focus": true } | { "blur": true }     the input
//   { "paste": { "html"?: "...", "text"?: "..." } }   a ClipboardEvent with a DataTransfer
//   { "drop": { "text": "..." } }            a DragEvent carrying text
//   { "drag": { "from": "<selector>", "to": "<selector>", "dy"?: n } }  page.mouse, real pointer events
//   { "fill": { "md": "...", "editable"?: bool } }   the roster's fill()
//   { "unmount": true } | { "wait": ms }
//
// allow.json: [{ "script": "<name>", "browser"?: "chrome|webkit", "prose": { "field"?, "input"?, "change"? },
//   "reason": "...", "settled": "<who, when>" }] — the prose result it accepts in place of rich's.
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import { createServer } from 'node:http';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = fileURLToPath(new URL('.', import.meta.url));
const root = fileURLToPath(new URL('../../', import.meta.url));
const out = join(root, 'public/_preview/editor-diff');
const args = Object.fromEntries(process.argv.slice(2).map((a) => a.replace(/^--/, '').split('=')).map(([k, v]) => [k, v ?? true]));

if (!process.env.PLAYWRIGHT_DIR) {
  console.error('Set PLAYWRIGHT_DIR to a scratchpad directory holding playwright (never install it in the repo).');
  process.exit(2);
}

const { chromium, webkit } = createRequire(join(process.env.PLAYWRIGHT_DIR, 'node_modules/'))('playwright');

if (!args['no-build']) {
  execFileSync('npx', ['vite', 'build', '--config', join(here, 'vite.config.mjs')], { cwd: root, stdio: 'inherit' });
}

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.woff2': 'font/woff2', '.svg': 'image/svg+xml' };
const server = createServer((req, res) => {
  const path = join(out, decodeURIComponent(new URL(req.url, 'http://x').pathname));

  if (!path.startsWith(out) || !existsSync(path)) {
    res.writeHead(404).end();

    return;
  }

  res.writeHead(200, { 'content-type': TYPES[extname(path)] ?? 'application/octet-stream' }).end(readFileSync(path));
});

await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));

const base = `http://127.0.0.1:${server.address().port}/fixture.html`;
const scripts = readdirSync(join(here, 'scripts')).filter((f) => f.endsWith('.json')).sort()
  .map((f) => JSON.parse(readFileSync(join(here, 'scripts', f), 'utf8')))
  .filter((s) => !s.template && (!args.only || s.name.includes(args.only)));
const allow = JSON.parse(readFileSync(join(here, 'allow.json'), 'utf8'));
const browsers = [['chrome', () => chromium.launch({ channel: 'chrome' })], ['webkit', () => webkit.launch()]]
  .filter(([name]) => !args.browser || args.browser === name);

const INPUT = '#box [data-rich-input]';

async function step(page, s) {
  if (s.type !== undefined) return page.keyboard.type(s.type);
  if (s.key !== undefined) return page.keyboard.press(s.key);
  if (s.click !== undefined && s.choose) {
    const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.click('#box ' + s.click)]);

    return chooser.setFiles({ name: s.choose.name, mimeType: s.choose.type, buffer: Buffer.from('x') });
  }
  if (s.click !== undefined) return page.click('#box ' + s.click);
  if (s.hover !== undefined) return page.hover('#box ' + s.hover);
  if (s.focus) return page.focus(INPUT);
  if (s.blur) return page.evaluate(() => document.activeElement?.blur());
  if (s.fill) return page.evaluate(([md, editable]) => window.harness.fill(md, editable), [s.fill.md, s.fill.editable ?? true]);
  if (s.unmount) return page.evaluate(() => window.harness.unmount());
  if (s.wait) return page.waitForTimeout(s.wait);
  if (s.select !== undefined) {
    return page.evaluate(([sel, where]) => {
      const input = document.querySelector(sel);
      const walker = document.createTreeWalker(input, NodeFilter.SHOW_TEXT);
      const texts = [];

      for (let n = walker.nextNode(); n; n = walker.nextNode()) texts.push(n);

      const range = document.createRange();

      if (where === 'all') range.selectNodeContents(input);
      else if (where === 'start' || where === 'end') {
        const node = where === 'start' ? texts[0] : texts[texts.length - 1];

        if (node) range.setStart(node, where === 'start' ? 0 : node.length);
        else range.selectNodeContents(input);

        range.collapse(true);
      } else {
        const node = texts.find((t) => t.data.includes(where.text));
        const at = node.data.indexOf(where.text);

        range.setStart(node, at);
        range.setEnd(node, at + where.text.length);
      }

      input.focus();
      getSelection().removeAllRanges();
      getSelection().addRange(range);
    }, [INPUT, s.select]).then(() => page.waitForTimeout(30));
  }
  if (s.paste) {
    return page.evaluate(([sel, paste]) => {
      const data = new DataTransfer();

      if (paste.html !== undefined) data.setData('text/html', paste.html);
      if (paste.text !== undefined) data.setData('text/plain', paste.text);

      document.querySelector(sel).dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
    }, [INPUT, s.paste]);
  }
  if (s.drop) {
    return page.evaluate(([sel, text]) => {
      const data = new DataTransfer();

      data.setData('text/plain', text);
      document.querySelector(sel).dispatchEvent(new DragEvent('drop', { dataTransfer: data, bubbles: true, cancelable: true }));
    }, [INPUT, s.drop.text]);
  }
  if (s.drag) {
    const from = await page.locator('#box ' + s.drag.from).first().boundingBox();
    const to = await page.locator('#box ' + s.drag.to).first().boundingBox();

    await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
    await page.mouse.down();
    await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2 + (s.drag.dy ?? 0), { steps: 12 });
    await page.mouse.up();

    return;
  }

  throw new Error('Unknown step ' + JSON.stringify(s));
}

async function play(browser, engine, script) {
  const page = await browser.newPage();

  try {
    await page.goto(`${base}?engine=${engine}`);
    await page.waitForFunction(() => window.harness !== undefined);
    await page.evaluate(([md, kind, editable, spec]) => window.harness.mount(md, kind, editable, spec), [script.seed, script.chrome ?? 'description', script.editable ?? true, script.spec ?? {}]);

    for (const s of script.steps) {
      await step(page, s);
    }

    await page.waitForTimeout(50);

    const { field, input, change } = await page.evaluate(() => window.harness.state());

    return { field, input, change };
  } catch (error) {
    return { error: String(error.message ?? error).split('\n')[0] };
  } finally {
    await page.close();
  }
}

let failed = 0;
const rows = [];

for (const [name, launch] of browsers) {
  const browser = await launch();

  for (const script of scripts) {
    const rich = await play(browser, 'rich', script);
    const prose = await play(browser, 'prose', script);
    const settled = allow.find((a) => a.script === script.name && (!a.browser || a.browser === name));
    const expected = settled ? { ...rich, ...settled.prose } : rich;
    const same = JSON.stringify(prose) === JSON.stringify(expected) && !rich.error;

    if (!same) failed++;

    rows.push({ browser: name, script: script.name, ok: same ? (settled ? 'allowed' : 'ok') : 'DIFF', rich, prose });
  }

  await browser.close();
}

server.close();

for (const row of rows) {
  console.log(`${row.ok.padEnd(7)} ${row.browser.padEnd(7)} ${row.script}`);

  if (row.ok === 'DIFF' || args.verbose) {
    console.log('        rich ', JSON.stringify(row.rich));
    console.log('        prose', JSON.stringify(row.prose));
  }
}

console.log(`\n${rows.length - failed}/${rows.length} passing`);
process.exit(failed ? 1 : 0);
