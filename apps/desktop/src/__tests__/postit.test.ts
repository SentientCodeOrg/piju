import { readFileSync } from 'node:fs';
import { fireEvent, waitFor } from '@testing-library/react';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { notePostItLabels } from '@piju/ui/generated/note-postit';
import { palette } from '@piju/ui/palette';
import { richWords } from '../rich/ProseHtml';
import { richBox, richValue, typeRich } from '../rich/__tests__/richTest';

/** N2 of `dev-docs/2026-09-24-desktop-post-its.md`: `postit.html`'s side of D4, with main played by the test. */
const sent = vi.hoisted(() => [] as { event: string; payload: Record<string, unknown> }[]);
const heard = vi.hoisted(() => new Map<string, (event: { payload: unknown }) => unknown>());
/** Main acks every save at once, unless a test answers them itself. */
const main = vi.hoisted(() => ({ acks: true }));
/** Rust's side of `postit_emit` on this window alone: its size, pin, drag and close. */
const own = vi.hoisted(() => ({ top: vi.fn((_: unknown) => {}), size: vi.fn((_: unknown) => {}), drag: vi.fn(() => {}), close: vi.fn(() => {}) }));
const closing = () => heard.get('tauri://close-requested')!({ payload: null }) as Promise<void>;
vi.mock('@tauri-apps/api/core', async importOriginal => ({
  ...await importOriginal<typeof import('@tauri-apps/api/core')>(),
  invoke: async (command: string, args: { event: string; payload: Record<string, unknown> }) => {
    // Everything to main goes through Rust's `postit_emit`.
    expect(command).toBe('postit_emit');
    switch (args.event) {
      case 'postit:where': return { x: 200, y: 100, w: 320, h: 240 };
      case 'postit:top': own.top(args.payload.on); return null;
      case 'postit:size': own.size(args.payload); return null;
      case 'postit:drag': own.drag(); return null;
      // Rust closes the caller, which asks its close-requested listener first.
      case 'postit:close': own.close(); await closing(); return null;
    }
    sent.push(args);
    if (args.event === 'postit:save' && main.acks) setTimeout(() => ack(Number(args.payload.nonce)));
  },
}));
const win = vi.hoisted(() => ({
  label: 'postit-1-700',
  // Heard as this window alone: a post-it must not hear what main tells another window.
  listen: async (event: string, handler: (event: { payload: unknown }) => unknown) => { heard.set(event, handler); return () => {}; },
  onMoved: async () => () => {},
  onResized: async () => () => {},
}));
vi.mock('@tauri-apps/api/window', () => ({ getCurrentWindow: () => win }));

const LIGHT = { theme: 'light', accent: 'indigo' };
const card = (body: string) => ({
  spec: {
    id: 700, title: 'Running order', body, canWrite: true, openUrl: '/notes/700/open', spaceName: 'Gala',
    noteHtml: `<p>${body}</p>`, saveUrl: '', richLabels: richWords().labels,
  },
  labels: notePostItLabels.en,
});
const content = (body: string, more: Record<string, unknown> = {}) =>
  heard.get('postit:content')!({ payload: { tenant: 1, id: 700, card: card(body), people: [], wiki: [], shaded: false, onTop: false, look: LIGHT, ...more } });
const ack = (nonce: number) => heard.get('postit:reply')!({ payload: { tenant: 1, id: 700, nonce, refused: null } });
const said = (event: string) => sent.filter(one => one.event === event).map(one => one.payload);
const events = () => sent.map(one => one.event);
const boxes = () => document.querySelectorAll<HTMLElement>('[data-postit]');
const value = async () => richValue(await richBox('Note'));
const focused = vi.spyOn(document, 'hasFocus');
const pause = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

beforeAll(async () => {
  // Main's desk and the web's: a native window restores neither, and writes neither.
  localStorage.setItem('app.postits', JSON.stringify({ 701: { x: 1, y: 1, shaded: false, open: true } }));
  localStorage.setItem('app.postits:account-1', JSON.stringify({ 702: { x: 1, y: 1, shaded: false, open: true } }));
  focused.mockReturnValue(false);
  await (await import('../postit')).started;
});

describe('a native post-it window', () => {
  it('asks main for its note, and draws nothing until the answer — never a restored desk', async () => {
    expect(said('postit:ask')).toEqual([{ tenant: 1, id: 700 }]);
    await pause(200);
    expect(boxes()).toHaveLength(0);

    content('Doors at eight.', { onTop: true, made: true });
    await waitFor(() => expect(boxes()).toHaveLength(1));
    // ⌃⌥N's note: the caret is in the prose at once.
    await waitFor(() => expect(document.activeElement?.getAttribute('data-rich-wired')).toBe('1'));
    expect(boxes()[0].getAttribute('data-postit')).toBe('700');
    // The stored choice comes back with the note: the pin says it floats.
    expect(document.querySelector('[data-postit-pin]')!.getAttribute('aria-pressed')).toBe('true');
    // The bar drags this window through Rust — a single press, never on its own controls, never Tauri's drag region.
    const bar = document.querySelector<HTMLElement>('[data-postit-bar]')!;
    expect(bar.hasAttribute('data-tauri-drag-region')).toBe(false);
    fireEvent.mouseDown(document.querySelector<HTMLElement>('[data-postit-pin]')!, { button: 0, detail: 1 });
    fireEvent.mouseDown(bar, { button: 0, detail: 2 });
    fireEvent.mouseDown(bar, { button: 2, detail: 1 });
    expect(own.drag).not.toHaveBeenCalled();
    fireEvent.mouseDown(bar, { button: 0, detail: 1 });
    expect(own.drag).toHaveBeenCalledTimes(1);
    // Nothing restored asked for (or opened) another note.
    expect(said('postit:follow')).toEqual([]);
    expect(said('postit:open')).toEqual([]);
    expect(Object.keys(JSON.parse(localStorage.getItem('app.postits')!))).toEqual(['701']);
    expect(Object.keys(JSON.parse(localStorage.getItem('app.postits:account-1')!))).toEqual(['702']);
  });

  it('the prose fills the window: no cap, a flex chain from the box down, and no focus ring', async () => {
    const css = readFileSync('src/postit.css', 'utf8');
    // The editor's sheet (`.tasks-rich` is a flex column there, and its prose has `outline: none`) is loaded.
    expect(css).toContain("@import '../../../resources/css/app-drawer.css';");
    expect(css).toMatch(/\.tasks-postit \.tasks-rich-input,\s*\.tasks-postit \.tasks-postit-read \{ flex: 1 1 auto; min-height: 0; max-height: none !important; \}/);
    expect(css).toMatch(/\.tasks-postit \[contenteditable\]:focus \{ outline: none; \}/);
    const drawer = readFileSync('../../resources/css/app-drawer.css', 'utf8');
    expect(drawer).toMatch(/\.tasks-rich \{\s*display: flex;\s*flex-direction: column;/);
    // Every box from the prose up to the panel is one the chain names.
    const input = await richBox('Note');
    const chain: string[] = [];
    for (let at = input.parentElement; at && !at.classList.contains('tasks-postit-panel'); at = at.parentElement) chain.push(at.className);
    expect(chain).toEqual([expect.stringContaining('tasks-rich')]);
  });

  it("paints main's look, and repaints when main's changes", async () => {
    const root = document.documentElement;
    expect(root.style.colorScheme).toBe('light');
    const light = root.style.getPropertyValue('--paper');
    expect(light).not.toBe('');
    heard.get('postit:look')!({ payload: { tenant: 1, id: 700, look: { theme: 'dark', accent: 'indigo' } } });
    expect(root.style.colorScheme).toBe('dark');
    expect(root.style.getPropertyValue('--paper')).not.toBe(light);
    heard.get('postit:look')!({ payload: { tenant: 1, id: 701, look: LIGHT } });
    expect(root.style.colorScheme).toBe('dark');
    heard.get('postit:look')!({ payload: { tenant: 1, id: 700, look: LIGHT } });
    expect(root.style.colorScheme).toBe('light');
  });

  it("wears main's whole look: density, colours, motion, text size, and contrast and pure black in the palette", () => {
    const root = document.documentElement;
    heard.get('postit:look')!({ payload: { tenant: 1, id: 700, look: {
      theme: 'dark', accent: 'indigo', density: 'compact', muteColours: true, reduceMotion: true, highContrast: true, textSize: 'larger', pureBlack: true,
    } } });
    expect([...document.body.classList].filter(name => name.startsWith('tasks-')).sort()).toEqual(['tasks-compact', 'tasks-mute-colours', 'tasks-reduce-motion']);
    expect([root.dataset.contrast, root.dataset.textSize, root.hasAttribute('data-black')]).toEqual(['high', 'larger', true]);
    const worn = palette('dark', 'indigo', 'high', true);
    expect([root.style.getPropertyValue('--note-muted'), root.style.getPropertyValue('--paper')]).toEqual([worn['note-muted'], worn.paper]);
    heard.get('postit:look')!({ payload: { tenant: 1, id: 700, look: LIGHT } });
    expect([...document.body.classList].filter(name => name.startsWith('tasks-'))).toEqual([]);
    expect(root.hasAttribute('data-contrast')).toBe(false);
  });

  it("wears the note's own colour, and a pick is saved as the note's", async () => {
    const pink = { card: { ...card('Doors at eight.'), spec: { ...card('Doors at eight.').spec, postitColour: 'pink', defaultPostitColour: 'green' } } };
    // Unfocused: the push is asked for afresh, and the answer is drawn.
    sent.length = 0;
    content('Doors at eight.', pink);
    await waitFor(() => expect(said('postit:ask')).toHaveLength(1));
    content('Doors at eight.', pink);
    await waitFor(() => expect(boxes()[0]?.getAttribute('data-postit-colour')).toBe('pink'));
    sent.length = 0;
    fireEvent.click(document.querySelector('[data-postit-colour-toggle]')!);
    // Owner report B: this window fits the menu it just opened (`postitMenu.ts`).
    await waitFor(() => expect(document.querySelector<HTMLElement>('[data-postit-colours]')!.style.overflowY).toBe('auto'));
    fireEvent.click(document.querySelector('[data-postit-colour-option][data-value="blue"]')!);
    expect(boxes()[0].getAttribute('data-postit-colour')).toBe('blue');
    // The raw fields go over the wire (`postit_colour`, as the web module names it) — never
    // this window's own `pickEdits`, or main's own re-pick finds no `postit_colour` to read.
    await waitFor(() => expect(said('postit:save')).toEqual([expect.objectContaining({ edits: expect.objectContaining({ postit_colour: 'blue' }) })]));
  });

  it("a new reader default asks for the card afresh; the same one does not", async () => {
    sent.length = 0;
    heard.get('postit:look')!({ payload: { tenant: 1, id: 700, look: LIGHT } });
    await pause(50);
    expect(said('postit:ask')).toEqual([]);
    heard.get('postit:look')!({ payload: { tenant: 1, id: 700, look: { ...LIGHT, postitColour: 'orange' } } });
    await waitFor(() => expect(said('postit:ask')).toEqual([{ tenant: 1, id: 700 }]));
    content('Doors at eight.');
    heard.get('postit:look')!({ payload: { tenant: 1, id: 700, look: LIGHT } });
  });

  it('Float on top: the pin sets always-on-top both ways and tells main, which keeps it', async () => {
    const pin = document.querySelector<HTMLElement>('[data-postit-pin]')!;
    expect(pin.getAttribute('aria-label')).toBe('Float on top');
    fireEvent.click(pin);
    await waitFor(() => expect(own.top).toHaveBeenLastCalledWith(false));
    await waitFor(() => expect(said('postit:geometry').at(-1)).toEqual({ tenant: 1, id: 700, x: 200, y: 100, w: 320, h: 240, shaded: false, onTop: false }));
    fireEvent.click(pin);
    await waitFor(() => expect(own.top).toHaveBeenLastCalledWith(true));
    await waitFor(() => expect(said('postit:geometry').at(-1)).toMatchObject({ onTop: true }));
    expect(pin.getAttribute('aria-pressed')).toBe('true');
  });

  it('a pull held by focus never overwrites what was typed after it: the blur saves, then asks afresh', async () => {
    focused.mockReturnValue(true);
    content('Pulled while typing.');
    await pause(200);
    expect(await value()).toBe('Doors at eight.');
    typeRich(await richBox('Note'), 'Typed after the pull.');
    sent.length = 0;

    focused.mockReturnValue(false);
    window.dispatchEvent(new Event('blur'));
    // The typing is saved (and acked) BEFORE a fresh copy is asked for; the held one is never drawn.
    await waitFor(() => expect(events()).toEqual(['postit:save', 'postit:ask']));
    expect(said('postit:save')[0]).toMatchObject({ edits: { body: 'Typed after the pull.' } });
    expect(await value()).toBe('Typed after the pull.');
    // Main answers with the note as it now is.
    content('Typed after the pull.');
    await waitFor(async () => expect(await value()).toBe('Typed after the pull.'));
    expect(boxes()).toHaveLength(1);
  });

  it('an unfocused window redraws a pull — asked afresh first — and a payload for another note is not its own', async () => {
    sent.length = 0;
    content('Pulled while away.');
    await waitFor(() => expect(events()).toEqual(['postit:ask']));
    // Not the pushed copy: the answer to the ask.
    expect(await value()).toBe('Typed after the pull.');
    content('Pulled while away.');
    await waitFor(async () => expect(await value()).toBe('Pulled while away.'), { timeout: 10_000 });
    expect(boxes()).toHaveLength(1);
    // A redraw is not a close.
    expect(own.close).not.toHaveBeenCalled();

    sent.length = 0;
    content('Not mine.', { id: 701 });
    await pause(200);
    expect(events()).toEqual([]);
    expect(await value()).toBe('Pulled while away.');
  });

  it('a box in its live room takes no push: no redraw, nothing asked (collab plan §5.6)', async () => {
    const rich = boxes()[0].querySelector('[data-rich]')!;
    rich.setAttribute('data-rich-room', '');
    sent.length = 0;
    content('Pushed under the room.');
    await pause(200);
    expect(events()).toEqual([]);
    expect(await value()).toBe('Pulled while away.');
    rich.removeAttribute('data-rich-room');
  });

  it('each save carries the body it was edited from: the card it drew, then the last body it sent (notes D3)', async () => {
    // Drawn just above: "Pulled while away.".
    sent.length = 0;
    const box = await richBox('Note');
    typeRich(box, 'First edit.');
    fireEvent.blur(box);
    await waitFor(() => expect(said('postit:save')).toHaveLength(1));
    typeRich(box, 'Second edit.');
    fireEvent.blur(box);
    await waitFor(() => expect(said('postit:save')).toHaveLength(2));
    expect(said('postit:save').map(one => [(one.edits as { body?: string }).body, one.base])).toEqual([
      ['First edit.', 'Pulled while away.'],
      ['Second edit.', 'First edit.'],
    ]);
  });

  it('the base follows the room: its stores, and the word it leaves on (P5 review 4)', async () => {
    sent.length = 0;
    const box = await richBox('Note');
    const rich = document.querySelector<HTMLElement>('[data-rich]')!;
    // In a room no body is sent; the room's stores are what the server holds.
    rich.dispatchEvent(new CustomEvent('prose:stored', { detail: { markdown: 'Stored by the room.', sha: 'x', updatedAt: null } }));
    typeRich(box, 'After the store.');
    fireEvent.blur(box);
    await waitFor(() => expect(said('postit:save')).toHaveLength(1));
    // Left (the kill switch): the server's last word is the base.
    rich.dispatchEvent(new CustomEvent('prose:room', { detail: { bound: false, stored: 'The room\'s last word.', keep: false } }));
    typeRich(box, 'After the room.');
    fireEvent.blur(box);
    await waitFor(() => expect(said('postit:save')).toHaveLength(2));
    expect(said('postit:save').map(one => one.base)).toEqual(['Stored by the room.', 'The room\'s last word.']);
  });

  it('a roll-up survives the next pull', async () => {
    fireEvent.click(document.querySelector<HTMLElement>('[data-postit-shade]')!);
    await waitFor(() => expect(own.size).toHaveBeenLastCalledWith(expect.objectContaining({ w: 320, min: false })));
    own.size.mockClear();
    content('Pulled while rolled up.');
    await waitFor(() => expect(said('postit:ask').length).toBeGreaterThan(0));
    content('Pulled while rolled up.');
    await waitFor(() => expect(boxes()[0]?.querySelector('[data-rich-wired="1"]')?.textContent).toContain('Pulled while rolled up.'), { timeout: 10_000 });
    await pause(100);
    expect(boxes()[0].classList.contains('is-shaded')).toBe(true);
    // Never unrolled to 220×120 and back.
    expect(own.size).not.toHaveBeenCalled();
    fireEvent.click(document.querySelector<HTMLElement>('[data-postit-shade]')!);
    await waitFor(() => expect(own.size).toHaveBeenLastCalledWith(expect.objectContaining({ w: 320, h: 240, min: true })));
  });

  it('"Open as post-it" on another note, from inside, asks for that note\'s own window', () => {
    sent.length = 0;
    window.TasksNotePostIt!.show(701);
    expect(said('postit:open')).toEqual([{ tenant: 1, id: 700, other: 701 }]);
    expect(said('postit:follow')).toEqual([]);
    expect(boxes()).toHaveLength(1);
  });

  it('a plain press on a note link asks first: Open note goes to main, Open as post-it to its window; ⌘ goes at once', async () => {
    sent.length = 0;
    const link = document.createElement('a');
    link.href = '/notes/701/open';
    link.textContent = 'Committee';
    document.body.append(link);
    fireEvent.click(link);
    const rows = document.querySelectorAll<HTMLButtonElement>('[data-note-link-menu] button');
    expect(rows).toHaveLength(2);
    expect(said('postit:follow')).toEqual([]);
    fireEvent.click(rows[0]);
    expect(said('postit:follow')).toEqual([{ tenant: 1, id: 700, href: '/notes/701/open' }]);
    fireEvent.click(link);
    fireEvent.click(document.querySelectorAll<HTMLButtonElement>('[data-note-link-menu] button')[1]);
    expect(said('postit:open')).toEqual([{ tenant: 1, id: 700, other: 701 }]);
    fireEvent.click(link, { metaKey: true });
    expect(document.querySelector('[data-note-link-menu]')).toBeNull();
    expect(said('postit:follow')).toHaveLength(2);
    link.remove();
  });

  // Phase I: main resolves the card's attachment images; a read-only card draws them too.
  it("draws a read-only card's attachment image from the map main sent", async () => {
    const body = '![hall](/attachments/5/preview)';
    const readOnly = () => heard.get('postit:content')!({ payload: {
      tenant: 1, id: 700, people: [], wiki: [], shaded: false, onTop: false, look: LIGHT, images: { 5: 'asset://localhost/5' },
      card: { ...card(body), spec: { ...card(body).spec, canWrite: false, noteHtml: '<p><img src="/attachments/5/preview" alt="hall" /></p>' } },
    } });
    // A push is drawn only once asked afresh: the second answers that ask.
    readOnly();
    await pause(100);
    readOnly();
    const img = await waitFor(() => {
      const found = document.querySelector<HTMLImageElement>('.tasks-postit-read img[src="/attachments/5/preview"]');
      if (!found) throw new Error('no image yet');
      return found;
    });
    await waitFor(() => expect(img.getAttribute('srcset')).toBe('asset://localhost/5'));
    content('Doors at eight.');
    await pause(100);
    content('Doors at eight.');
    await richBox('Note');
  });

  it('a close within the pause, with a save in flight: every save — the follow-up too — is acked before postit:closed', async () => {
    main.acks = false;
    sent.length = 0;
    typeRich(await richBox('Note'), 'Doors at nine.');
    await waitFor(() => expect(said('postit:save')).toHaveLength(1), { timeout: 5000 });
    typeRich(await richBox('Note'), 'Doors at ten.');
    // Main's flush: the window closes itself, which writes the pause first.
    void heard.get('postit:flush')!({ payload: { tenant: 1, id: 700 } });
    await pause(100);
    expect(said('postit:closed')).toEqual([]);
    ack(Number(said('postit:save')[0].nonce));
    await waitFor(() => expect(said('postit:save')).toHaveLength(2));
    expect(said('postit:save')[1]).toMatchObject({ edits: { body: 'Doors at ten.' } });
    await pause(100);
    expect(said('postit:closed')).toEqual([]);
    ack(Number(said('postit:save')[1].nonce));
    await waitFor(() => expect(said('postit:closed')).toEqual([{ tenant: 1, id: 700 }]));
    expect(events().at(-1)).toBe('postit:closed');
    expect(own.close).toHaveBeenCalled();
  });

  it('a save main never answers is given up on, so a close cannot hang', async () => {
    sent.length = 0;
    const box = await richBox('Note');
    vi.useFakeTimers({ toFake: ['setTimeout', 'Date'] });
    try {
      typeRich(box, 'Into the void.');
      const closed = closing();
      await vi.advanceTimersByTimeAsync(7_000);
      await closed;
      // Refused on its timeout, so the save is tried again inside the bound — then given up on: the close goes on.
      expect(said('postit:save').length).toBeGreaterThan(1);
      expect(said('postit:closed')).toEqual([{ tenant: 1, id: 700 }]);
    } finally {
      vi.useRealTimers();
    }
  });
});

