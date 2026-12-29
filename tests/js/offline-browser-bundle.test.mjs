import { it } from 'node:test';
import assert from 'node:assert/strict';
import { rolldown } from 'rolldown';
import { JSDOM } from 'jsdom';
import { resolve, dirname } from 'node:path';
import { readFileSync } from 'node:fs';

it('the actual browser entries install offline capture and session recovery', async () => {
  const bundle = await rolldown({
    input: 'offline-browser-test',
    plugins: [{
      name: 'browser-fixture-entry',
      resolveId(id) { return id === 'offline-browser-test' ? '\0offline-browser-test' : null; },
      load(id) {
        if (id !== '\0offline-browser-test') return null;
        const layout = resolve('resources/js/pages/app-layouts-admin-6.js');
        const offlineImports = [...readFileSync(layout, 'utf8').matchAll(/^import ['"]([^'"]*offline[^'"]*)['"];$/gm)]
          .map(match => resolve(dirname(layout), match[1]))
          .filter(path => !/offline-(?:cache|view)\.js$/.test(path));
        return [resolve('resources/js/pages/head-transport.js'), ...offlineImports, resolve('resources/js/pages/components-auth-modal.js')]
          .map(path => `import ${JSON.stringify(path)};`).join('\n');
      },
    }],
  });
  const { output } = await bundle.generate({ format: 'iife' });
  await bundle.close();
  const dom = new JSDOM('<meta name="current-admin-id" content="4"><div id="auth-modal" hidden data-admin-id="4"><div class="auth-modal__dialog" tabindex="-1"></div><iframe id="auth-modal-frame"></iframe></div>', {
    url: 'http://localhost:8173/mine?view=board', runScripts: 'outside-only',
  });
  const win = dom.window;
  win.Headers = Headers;
  win.Response = Response;
  let serverAvailable = false;
  win.fetch = () => serverAvailable ? Promise.resolve(new Response('{}', { status: 401 })) : Promise.reject(new TypeError('Failed to fetch'));
  win.PijuT = (key) => key;
  try {
    for (const chunk of output) if (chunk.type === 'chunk') win.eval(chunk.code);
    assert.ok(win.SentientTransport);
    assert.ok(win.SentientOfflineStore);
    assert.ok(win.SentientOutboxInstance);
    const response = await win.fetch('/items/568/delete', {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Offline-Queue': '1' },
      body: JSON.stringify({ subtasks: 'delete' }),
    });
    assert.deepEqual(await response.json(), { success: true, queued: true });
    assert.ok(dom.window.document.querySelector('.tasks-outbox-pill'));
    serverAvailable = true;
    await win.fetch('/items/568');
    assert.equal(dom.window.document.getElementById('auth-modal').hidden, false);
    await new Promise(done => win.setTimeout(done, 0));
    win.dispatchEvent(new win.MessageEvent('message', {
      origin: win.location.origin,
      source: dom.window.document.getElementById('auth-modal-frame').contentWindow,
      data: { source: 'sentient-auth', ok: true, adminId: 4 },
    }));
    assert.equal(dom.window.document.getElementById('auth-modal').hidden, true);
  } finally {
    dom.window.close();
  }
});
