/**
 * The post-it's port (`window.PijuPostItPort`), which a host other than the
 * web page — the desktop — sets before it imports `web/notePostIt/index.ts`,
 * and the web's own restore keeping its desk through an outage.
 *
 * `notePostIt.test.ts` covers the web's behaviour with no port and stays
 * unmodified; this file adds only what the port and the gone/not-yet split do.
 */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import type { Card, PostItPort } from '../notePostIt';
import type { NotePostItApi } from '../notePostIt';
import { richLabels } from '../../ui/app/__tests__/richLabels';

const LABELS = {
  rename: 'r', titlePlaceholder: 'tp', titleLabel: 'tl', open: 'o', shade: 's',
  unshade: 'u', close: 'c', bodyPlaceholder: 'bp', bodyLabel: 'bl', readOnly: 'ro',
  colourButton: 'cb', colourYellow: 'y', colourPink: 'p', colourBlue: 'b', colourGreen: 'g', colourOrange: 'o', colourLilac: 'l',
  colourDefault: 'cd',
};

function cardFor(id: number): Card {
  return {
    spec: {
      id: id, title: 'Runbook', body: 'Count the float.', noteHtml: '<p>Count the float.</p>',
      canWrite: true, openUrl: '', spaceName: null, postitColour: null, defaultPostitColour: 'yellow', saveUrl: '',
      richLabels: richLabels() as never,
    },
    labels: LABELS,
  };
}

const flush = async (): Promise<void> => {
  for (let i = 0; i < 20; i++) {
    await new Promise((resolve) => { setTimeout(resolve, 0); });
  }
};

function stored(): Record<string, unknown> {
  return JSON.parse(window.localStorage.getItem('app.postits') ?? '{}');
}

async function load(port?: Partial<PostItPort>): Promise<NotePostItApi> {
  vi.resetModules();
  delete (window as unknown as { TasksNotePostIt?: unknown }).TasksNotePostIt;
  (window as unknown as { PijuPostItPort?: unknown }).PijuPostItPort = port;
  await import('../notePostIt');

  return (window as unknown as { TasksNotePostIt: NotePostItApi }).TasksNotePostIt;
}

beforeEach(() => {
  window.innerWidth = 1280;
  window.localStorage.clear();
  document.body.innerHTML = '';
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  delete (window as unknown as { PijuPostItPort?: unknown }).PijuPostItPort;
  delete (navigator as unknown as { onLine?: boolean }).onLine;
});

it('a port-driven show binds the live editor nodes, saves through send, and close unwires', async () => {
  const fetching = vi.fn();
  const send = vi.fn((): Promise<Record<string, unknown>> => Promise.resolve({}));
  const unwire = vi.fn();
  let live: { box: HTMLElement; field: HTMLTextAreaElement } | null = null;

  vi.stubGlobal('fetch', fetching);

  const postit = await load({
    card: (id) => Promise.resolve(cardFor(id)),
    send: send,
    // The desktop's RichBox REPLACES the built box, so the built nodes go dead.
    editor: (host) => {
      const box = document.createElement('div');
      const field = document.createElement('textarea');

      host.replaceChildren(box, field);
      live = { box, field };

      return { box, field, unwire };
    },
  });

  postit.show(12);
  await flush();

  expect(document.querySelector('[data-postit="12"]')).not.toBeNull();
  expect(live).not.toBeNull();
  expect(fetching).not.toHaveBeenCalled();

  // The pause, on the LIVE rich box.
  vi.useFakeTimers();
  live!.field.value = 'Paused here.';
  live!.box.dispatchEvent(new Event('input'));
  vi.advanceTimersByTime(1200);
  vi.useRealTimers();
  await flush();

  expect(send).toHaveBeenCalledWith(12, { body: 'Paused here.' });

  // Close flushes what is outstanding, then unwires the port's editor.
  live!.field.value = 'Typed and closed.';
  (document.querySelector('[data-postit-close]') as HTMLElement).click();
  await flush();

  expect(send).toHaveBeenLastCalledWith(12, { body: 'Typed and closed.' });
  expect(unwire).toHaveBeenCalledTimes(1);
  expect(document.querySelector('[data-postit="12"]')).toBeNull();
});

it('restore waits for ready, then tells gone from not-yet', async () => {
  window.localStorage.setItem('app.postits', JSON.stringify({
    1: { x: 1, y: 1, open: true },
    2: { x: 2, y: 2, open: true },
    3: { x: 3, y: 3, open: true },
  }));

  let go!: () => void;
  const card = vi.fn((id: number): Promise<Card | null> => {
    if (id === 1) {
      return Promise.reject({ gone: true });
    }

    return id === 2 ? Promise.resolve(null) : Promise.reject(new Error('offline'));
  });

  await load({ card: card, ready: () => new Promise<void>((resolve) => { go = resolve; }) });
  await flush();

  expect(card).not.toHaveBeenCalled();

  go();
  await flush();

  expect(card.mock.calls.map((call) => call[0])).toEqual([1, 2, 3]);
  // Gone is forgotten; not-yet (null) and a plain failure are kept.
  expect(Object.keys(stored())).toEqual(['2', '3']);
});

it("the web's restore keeps its entries offline and on a 502, and forgets a 404", async () => {
  window.localStorage.setItem('app.postits', JSON.stringify({
    4: { x: 1, y: 1, open: true },
    5: { x: 2, y: 2, open: true },
    6: { x: 3, y: 3, open: true },
  }));
  Object.defineProperty(navigator, 'onLine', { value: false, configurable: true });

  vi.stubGlobal('fetch', vi.fn((url: string): Promise<unknown> => {
    if (url === '/notes/4/card?prose=1') {
      return Promise.reject(new TypeError('Failed to fetch'));
    }

    const status = url === '/notes/5/card?prose=1' ? 502 : 404;

    return Promise.resolve({
      status: status,
      json: (): Promise<unknown> => status === 502
        ? Promise.reject(new SyntaxError("Unexpected token '<'"))
        : Promise.resolve({ success: false, error: 'Not found' }),
    });
  }));

  await load();
  await flush();

  expect(Object.keys(stored())).toEqual(['4', '5']);
});

it('restore forgets 403 but keeps 401 and 419', async () => {
  window.localStorage.setItem('app.postits', JSON.stringify({
    7: { x: 1, y: 1, open: true },
    8: { x: 2, y: 2, open: true },
    9: { x: 3, y: 3, open: true },
  }));

  vi.stubGlobal('fetch', vi.fn((url: string): Promise<unknown> => {
    const status = url === '/notes/7/card?prose=1' ? 401 : url === '/notes/8/card?prose=1' ? 419 : 403;

    return Promise.resolve({
      status: status,
      json: (): Promise<unknown> => Promise.resolve({ success: false, error: 'no' }),
    });
  }));

  await load();
  await flush();

  // 401 and 419 are kept — this reader may simply be signed out for now;
  // 403 is gone, so it is forgotten. Flipping `response.status === 403` to
  // include 401 or 419 here would forget one of the first two instead.
  expect(Object.keys(stored())).toEqual(['7', '8']);
});

it('a transport failure while online forgets the entry', async () => {
  window.localStorage.setItem('app.postits', JSON.stringify({ 10: { x: 1, y: 1, open: true } }));
  Object.defineProperty(navigator, 'onLine', { value: true, configurable: true });

  vi.stubGlobal('fetch', vi.fn((): Promise<unknown> => Promise.reject(new TypeError('Failed to fetch'))));

  await load();
  await flush();

  // Flipping `navigator.onLine !== false` to `=== false` would keep this
  // instead of forgetting it.
  expect(Object.keys(stored())).toEqual([]);
});

it('the same transport failure offline keeps the entry', async () => {
  window.localStorage.setItem('app.postits', JSON.stringify({ 11: { x: 1, y: 1, open: true } }));
  Object.defineProperty(navigator, 'onLine', { value: false, configurable: true });

  vi.stubGlobal('fetch', vi.fn((): Promise<unknown> => Promise.reject(new TypeError('Failed to fetch'))));

  await load();
  await flush();

  // Flipping `navigator.onLine !== false` to `=== false` would forget this
  // instead of keeping it.
  expect(Object.keys(stored())).toEqual(['11']);
});

it('a press before ready opens the note, and restore neither redraws it nor steals its focus', async () => {
  window.localStorage.setItem('app.postits', JSON.stringify({
    20: { x: 1, y: 1, open: true },
  }));

  const card = vi.fn((id: number): Promise<Card | null> => Promise.resolve(cardFor(id)));
  let go!: () => void;
  let liveField: HTMLTextAreaElement | null = null;

  const postit = await load({
    card: card,
    ready: () => new Promise<void>((resolve) => { go = resolve; }),
    send: (): Promise<Record<string, unknown>> => Promise.resolve({}),
    editor: (host) => {
      const box = document.createElement('div');
      const field = document.createElement('textarea');

      host.replaceChildren(box, field);
      liveField = field;

      return { box, field, unwire: () => {} };
    },
  });

  // The press beats `ready()` to the screen.
  postit.show(20);
  await flush();

  expect(card).toHaveBeenCalledTimes(1);
  expect(document.querySelector('[data-postit="20"]')).not.toBeNull();

  // The reader is typing in the live field — this is the caret restore must
  // not steal.
  liveField!.focus();
  expect(document.activeElement).toBe(liveField);

  // Now ready() resolves and restore runs — 20 is already open and must be
  // left alone rather than raised and refocused a second time, which would
  // move focus from the field back onto the box's own root.
  go();
  await flush();

  expect(card).toHaveBeenCalledTimes(1);
  expect(document.querySelectorAll('[data-postit="20"]')).toHaveLength(1);
  expect(document.activeElement).toBe(liveField);
});

it("a ready() rejection is handled and restore still runs", async () => {
  window.localStorage.setItem('app.postits', JSON.stringify({
    21: { x: 1, y: 1, open: true },
  }));

  const card = vi.fn((id: number): Promise<Card | null> => Promise.resolve(cardFor(id)));

  // No `.catch` anywhere in this test: a rejection `bind()` left unhandled
  // fails the run on its own, through Vitest's own unhandled-rejection
  // reporting — so a rejecting `ready()` that reaches here without one is
  // itself the assertion.
  await load({ card: card, ready: () => Promise.reject(new Error('no first projection')) });
  await flush();

  expect(card).toHaveBeenCalledWith(21);
});

it('a port card with no send draws read-only: no editor is mounted, nothing is ever sent', async () => {
  const fetching = vi.fn();
  const buildEditor = vi.fn();

  vi.stubGlobal('fetch', fetching);

  const postit = await load({
    card: (id) => Promise.resolve(cardFor(id)),
    // No `send` — a card this reader cannot actually write through.
    editor: buildEditor,
  });

  postit.show(30);
  await flush();

  const box = document.querySelector('[data-postit="30"]') as HTMLElement;

  expect(box).not.toBeNull();
  expect(buildEditor).not.toHaveBeenCalled();

  const input = box.querySelector('[data-rich-input]');

  expect(input?.getAttribute('contenteditable')).toBe('false');

  vi.useFakeTimers();
  vi.advanceTimersByTime(5000);
  vi.useRealTimers();
  await flush();

  expect(fetching).not.toHaveBeenCalled();
});

it('a port card with a saveUrl but no send still refuses to post to it', async () => {
  const fetching = vi.fn();

  vi.stubGlobal('fetch', fetching);

  const postit = await load({
    card: (id) => Promise.resolve({
      ...cardFor(id),
      spec: { ...cardFor(id).spec, saveUrl: '/notes/31/update' },
    }),
    // No `send`, though this card DOES carry a `saveUrl` — the one thing a
    // port must never fall back to, per `writable()`'s docblock.
  });

  postit.show(31);
  await flush();

  const box = document.querySelector('[data-postit="31"]') as HTMLElement;

  expect(box).not.toBeNull();
  expect(box.querySelector('[data-rich-input]')?.getAttribute('contenteditable')).toBe('false');

  // A blocked note is wired with no live-save at all, so this must do
  // nothing — not even reach `write()` to be turned away there.
  const rich = document.getElementById('tasks-postit-box-31');
  const field = document.getElementById('tasks-postit-body-31') as HTMLTextAreaElement | null;

  vi.useFakeTimers();
  if (field) {
    field.value = 'Typed into a note nobody can save.';
  }
  rich?.dispatchEvent(new Event('input'));
  vi.advanceTimersByTime(5000);
  vi.useRealTimers();
  await flush();

  // The card's `saveUrl` was never posted to — flipping `writable()` back to
  // a bare `url === ''` check would send here.
  expect(fetching).not.toHaveBeenCalled();
});

it('a send that throws synchronously does not leave the next save stuck', async () => {
  let calls = 0;
  const send = vi.fn((): Promise<Record<string, unknown>> => {
    calls++;

    if (calls === 1) {
      throw new Error('boom');
    }

    return Promise.resolve({});
  });
  let live: { box: HTMLElement; field: HTMLTextAreaElement } | null = null;

  const postit = await load({
    card: (id) => Promise.resolve(cardFor(id)),
    send: send,
    editor: (host) => {
      const box = document.createElement('div');
      const field = document.createElement('textarea');

      host.replaceChildren(box, field);
      live = { box, field };

      return { box, field, unwire: () => {} };
    },
  });

  postit.show(40);
  await flush();

  vi.useFakeTimers();
  live!.field.value = 'First, throws.';
  live!.box.dispatchEvent(new Event('input'));
  vi.advanceTimersByTime(1200);
  vi.useRealTimers();
  await flush();

  expect(send).toHaveBeenCalledTimes(1);

  // A synchronous throw from `send` must land in the ordinary failure path
  // and clear `inFlight` — not stay stuck forever. Without deferring the
  // call through a resolved promise, this second pause would never send:
  // the single-flight flag would still read busy.
  vi.useFakeTimers();
  live!.field.value = 'Second, should still send.';
  live!.box.dispatchEvent(new Event('input'));
  vi.advanceTimersByTime(1200);
  vi.useRealTimers();
  await flush();

  expect(send).toHaveBeenCalledTimes(2);
  expect(send).toHaveBeenLastCalledWith(40, { body: 'Second, should still send.' });
});
