import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { openQuickAdd, openQuickAddPanel, readQuickAdd } from '@piju/ui/components/app/quickAdd/quickAddState';

/** Q1 of `dev-docs/2026-09-24-desktop-post-its.md`: `quick.html`'s side of the relay, with main played by the test. */
const calls = vi.hoisted(() => [] as { method: string; args: unknown[] }[]);
const heard = vi.hoisted(() => new Map<string, (event: { payload: unknown }) => unknown>());
const BOARD = vi.hoisted(() => ({ id: 70, name: 'My tasks' }));
/** A create main has not answered yet, while a test holds it. */
const main = vi.hoisted(() => ({ hold: false, held: null as null | (() => void) }));
vi.mock('@tauri-apps/api/core', async importOriginal => ({
  ...await importOriginal<typeof import('@tauri-apps/api/core')>(),
  invoke: async (command: string, { payload }: { payload: { method: string; args: unknown[]; nonce: number } }) => {
    // Everything to main goes through Rust's `quick_emit`; main answers as `quickRelay.ts` does.
    expect(command).toBe('quick_emit');
    calls.push({ method: payload.method, args: payload.args });
    const value = {
      loadBoards: { personal: BOARD, boards: [], preferred: null, defaults: null },
      loadVocabulary: { sections: [], labels: [], users: [] },
      suggest: [{ title: 'Call the florist again', spaceId: 1, priority: null, labelNames: [] }],
      create: { ok: true, answer: { success: true, task_id: -1 } },
      // S3a: no clipboard capture in this file's own scenarios.
      takePrefill: null,
    }[payload.method];
    const reply = () => heard.get('quick:reply')!({ payload: { nonce: payload.nonce, value, look: { theme: 'light', accent: 'indigo' } } });
    if (payload.method === 'create' && main.hold) main.held = reply;
    else setTimeout(reply);
  },
}));
// Heard as this window alone (no global `listen` is mocked): it must not hear what main tells a post-it.
const win = vi.hoisted(() => ({
  close: vi.fn(async () => {}),
  setSize: vi.fn(async (_: { width: number; height: number }) => {}),
  setPosition: vi.fn(async (_: { x: number; y: number }) => {}),
  show: vi.fn(async () => {}),
  setFocus: vi.fn(async () => {}),
  /** Where Rust put it, in physical pixels, on a 2× screen: logically (800, 450). */
  at: { x: 1600, y: 900 },
  outerPosition: vi.fn(async () => ({ ...win.at })),
  scaleFactor: vi.fn(async () => 2),
  listen: async (event: string, handler: (event: { payload: unknown }) => unknown) => { heard.set(event, handler); return () => {}; },
}));
vi.mock('@tauri-apps/api/webviewWindow', () => ({ getCurrentWebviewWindow: () => win }));
// The cursor's monitor: a 900-tall work area (logically), under a 25-tall menu bar.
vi.mock('@tauri-apps/api/window', () => ({
  currentMonitor: async () => ({ scaleFactor: 2, workArea: { position: { x: 0, y: 50 }, size: { width: 2880, height: 1800 } } }),
}));

const field = () => waitFor(() => {
  const found = document.querySelector<HTMLInputElement>('[data-testid="piju-quick-add"] input[aria-label="Add a task"]');
  if (!found) throw new Error('not yet');
  return found;
});
const creates = () => calls.filter(one => one.method === 'create');

beforeAll(async () => {
  localStorage.clear();
  document.body.innerHTML = '<div id="root"></div>';
  await (await import('../quick')).started;
});

describe('the quick-add task window', () => {
  it("draws with main's own stylesheet, and quick.html carries no inline style (Tauri's nonce would switch off 'unsafe-inline')", () => {
    const page = readFileSync('quick.html', 'utf8').replace(/<!--[\s\S]*?-->/g, '');
    expect(page).not.toMatch(/<style|\sstyle=/i);
    const source = readFileSync('src/quick.tsx', 'utf8');
    expect(source).toMatch(/^import '\.\/quick\.css';$/m);
    // Main's sheet comes in FIRST inside quick.css, so its overrides follow it in the built page.
    expect(readFileSync('src/quick.css', 'utf8')).toMatch(/^@import '\.\/styles\.css';/);
    // The page is marked, so `quick.css`'s opaque stand-in is off.
    expect(document.documentElement.classList.contains('quick-task')).toBe(true);
  });

  it('draws the title field one line tall while it is still empty (owner: the window showed no field)', async () => {
    const input = await field();
    expect(input.value).toBe('');
    // The field is absolute over its mirror, and the mirror's text is all
    // that gives it a height: an empty mirror was 0 tall, and so was the field.
    expect(input.style.position).toBe('absolute');
    expect(input.previousElementSibling!.textContent).not.toBe('');
  });

  it('is shown and focused only once its card is drawn and fitted (M6), and its padding drags the window', async () => {
    await field();
    // Nothing laid out yet (jsdom draws nothing): not shown.
    expect(win.show).not.toHaveBeenCalled();
    const rect = vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
      const bottom = this.matches('.app-modal-backdrop') ? 150 : 60;
      return { bottom, top: 0, left: 0, right: 600, width: 600, height: bottom, x: 0, y: 0, toJSON: () => ({}) } as DOMRect;
    });
    act(() => { document.querySelector('.app-modal')!.setAttribute('data-drawn', ''); });
    await waitFor(() => expect(win.show).toHaveBeenCalledTimes(1));
    rect.mockRestore();
    expect(win.setSize.mock.invocationCallOrder[0]).toBeLessThan(win.show.mock.invocationCallOrder[0]);
    expect(win.setFocus).toHaveBeenCalledTimes(1);
    // Where Rust put it, it stays: 450 + 150 fits above the 905 foot (read
    // in logical pixels — as physical, 900 + 150 would not, and it would move).
    expect(win.setPosition).not.toHaveBeenCalled();
    expect(document.querySelector('.app-modal')!.hasAttribute('data-tauri-drag-region')).toBe(true);
    expect(document.querySelector('input[aria-label="Add a task"]')!.hasAttribute('data-tauri-drag-region')).toBe(false);
  });

  it("moves up by what a tall picker lacks below it, from where Tauri says it is, in logical pixels", async () => {
    // Rust put it lower this time: logically (800, 700), its foot room ending at 25 + 900 − 20 = 905.
    win.at = { x: 1600, y: 1400 };
    win.setPosition.mockClear();
    win.setSize.mockClear();
    const rect = vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
      const bottom = this.matches('.app-modal-backdrop') ? 170 : this.matches('[data-probe]') ? 400 : 60;
      return { bottom, top: 0, left: 0, right: 600, width: 600, height: bottom, x: 0, y: 0, toJSON: () => ({}) } as DOMRect;
    });
    const probe = document.createElement('div');
    probe.setAttribute('data-probe', '');
    act(() => { document.querySelector('.app-modal')!.appendChild(probe); });
    // 420 tall from 700 would end at 1120: up to 905 − 420 = 485, then taller.
    await waitFor(() => expect(win.setPosition).toHaveBeenCalledWith(expect.objectContaining({ x: 800, y: 485 })));
    await waitFor(() => expect(win.setSize).toHaveBeenLastCalledWith(expect.objectContaining({ width: 600, height: 420 })));
    expect(win.setPosition.mock.invocationCallOrder[0]).toBeLessThan(win.setSize.mock.invocationCallOrder.at(-1)!);
    act(() => { probe.remove(); });
    rect.mockRestore();
    win.at = { x: 1600, y: 900 };
  });

  it('grows down from where it is, moving up only by what the room below lacks (M5)', async () => {
    const { placement } = await import('../quick');
    // A 900-tall screen starting at 25 (the menu bar): its foot is 925, less the 20 margin.
    expect(placement(160, 300, 25, 900)).toEqual({ height: 160, top: 300 });
    expect(placement(605, 300, 25, 900)).toEqual({ height: 605, top: 300 });
    // 700 from 300 would end at 1000: up to 905 − 700 = 205.
    expect(placement(700, 300, 25, 900)).toEqual({ height: 700, top: 205 });
    // Taller than the screen: as tall as it can be, from its top.
    expect(placement(2000, 300, 25, 900)).toEqual({ height: 860, top: 45 });
  });


  it('opens on the box, asking main for the boards', async () => {
    await field();
    await waitFor(() => expect(calls.map(one => one.method)).toContain('loadBoards'));
  });

  it("asks main for the reader's own finished tasks as the title is typed, and draws them", async () => {
    fireEvent.change(await field(), { target: { value: 'Call the flo' } });
    await waitFor(() => expect(calls.filter(one => one.method === 'suggest').map(one => one.args)).toEqual([['Call the flo']]));
    expect(await screen.findByText('Call the florist again')).toBeTruthy();
  });

  it('Escape closes the window without writing; the words wait as its draft', async () => {
    fireEvent.change(await field(), { target: { value: 'Call the florist' } });
    fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
    await waitFor(() => expect(win.close).toHaveBeenCalled());
    expect(creates()).toEqual([]);
    expect(localStorage.getItem('desktop.quickTask.draft')).toContain('Call the florist');
  });

  it("Enter sends the create to main, on main's first board, and the window closes once it is in", async () => {
    win.close.mockClear();
    act(() => { openQuickAdd(); });
    const box = await field();
    await waitFor(() => expect(box.value).toBe('Call the florist'));
    fireEvent.keyDown(box, { key: 'Enter' });
    await waitFor(() => expect(win.close).toHaveBeenCalled());
    expect(creates()).toHaveLength(1);
    expect(creates()[0].args).toMatchObject([{ spaceId: BOARD.id }, { title: 'Call the florist' }]);
  });

  it('offers no files: no Attachment row, no picker, and a dropped file is not held', async () => {
    win.close.mockClear();
    act(() => { openQuickAdd(); });
    await field();
    act(() => { openQuickAddPanel('more'); });
    await waitFor(() => expect(screen.getAllByRole('button', { name: 'Priority' }).length).toBeGreaterThan(0));
    expect(screen.queryByRole('button', { name: 'Attachment' })).toBeNull();
    expect(document.querySelector('input[type="file"]')).toBeNull();
    act(() => { openQuickAddPanel('more'); });
    const file = new File(['x'], 'plan.pdf', { type: 'application/pdf' });
    fireEvent.drop(screen.getByTestId('quick-add-slot'), { dataTransfer: { types: ['Files'], files: [file] } });
    await new Promise(resolve => setTimeout(resolve, 20));
    expect(readQuickAdd().files).toEqual([]);
  });

  it('Escape or ✕ while a create is on its way does nothing: the words are not left to be sent twice', async () => {
    win.close.mockClear();
    main.hold = true;
    const box = await field();
    fireEvent.change(box, { target: { value: 'Book the band' } });
    fireEvent.keyDown(box, { key: 'Enter' });
    await waitFor(() => expect(main.held).not.toBeNull());
    fireEvent.keyDown(box, { key: 'Escape' });
    fireEvent.mouseDown(screen.getByTestId('quick-add-slot'));
    expect(readQuickAdd().open).toBe(true);
    expect(win.close).not.toHaveBeenCalled();
    main.held!();
    await waitFor(() => expect(win.close).toHaveBeenCalled());
    expect(creates()).toHaveLength(2);
    expect(localStorage.getItem('desktop.quickTask.draft') ?? '').not.toContain('Book the band');
    main.hold = false;
  });

  it('main closing it (a sign-out) forgets the draft', async () => {
    win.close.mockClear();
    localStorage.setItem('desktop.quickTask.draft', '{"title":"Somebody else"}');
    await heard.get('quick:close')!({ payload: {} });
    expect(win.close).toHaveBeenCalled();
    expect(localStorage.getItem('desktop.quickTask.draft')).toBeNull();
  });

  it('is a card whose window is fitted to it: taller while a picker hangs below, back again after', async () => {
    expect(document.documentElement.classList.contains('quick-task')).toBe(true);
    // jsdom lays nothing out: the card ends at 160px, and a picker (the probe) at 400px.
    const rect = vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
      const bottom = this.matches('.app-modal-backdrop') ? 160 : this.matches('[data-probe]') ? 400 : 60;
      return { bottom, top: 0, left: 0, right: 600, width: 600, height: bottom, x: 0, y: 0, toJSON: () => ({}) } as DOMRect;
    });
    const height = () => win.setSize.mock.calls.at(-1)?.[0].height;
    act(() => { openQuickAdd(); });
    await field();
    await waitFor(() => expect(height()).toBe(160));
    expect(win.setSize.mock.calls.at(-1)?.[0].width).toBe(600);
    const probe = document.createElement('div');
    probe.setAttribute('data-probe', '');
    act(() => { document.querySelector('.app-modal')!.appendChild(probe); });
    await waitFor(() => expect(height()).toBe(420));
    act(() => { probe.remove(); });
    await waitFor(() => expect(height()).toBe(160));
    rect.mockRestore();
  });
});
