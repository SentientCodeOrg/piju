import { act, fireEvent, waitFor } from '@testing-library/react';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  clearQuickAdd, closeQuickAdd, forgetQuickAdd, readQuickAdd, setQuickAddChrome,
} from '@piju/ui/components/app/quickAdd/quickAddState';
import { quickAddChrome } from '@piju/ui/generated/quick-add';

/**
 * S3a of `dev-docs/2026-09-25-desktop-os-integration.md`, and the review that
 * followed it: `quick.tsx`'s own side of the clipboard prefill. The URL/text
 * split is `clipboardPrefill.test.ts`'s job; this is what the window DOES
 * with the parsed result — the initial open through the `takePrefill` relay
 * (M3), a REPEAT ⌃⌥V while the window is already open through the
 * `quick:prefill` event (M3), the untouched-prefill draft guard (H1), and the
 * "do not re-attach a link the reader removed" guard (M1).
 *
 * ⚠️ THE FIELD IS RE-QUERIED AFTER EVERY WRITE THAT DID NOT COME FROM TYPING.
 * `QuickAddBox.tsx`'s own docblock: an uncontrolled `TextInput` only takes a
 * NEW `defaultValue` behind a changed `key`, so a picker write (or, here, the
 * title arriving) remounts the `<input>` rather than mutating the one a test
 * already holds a reference to.
 */
const calls = vi.hoisted(() => [] as { method: string; args: unknown[] }[]);
const heard = vi.hoisted(() => new Map<string, (event: { payload: unknown }) => unknown>());
const BOARD = vi.hoisted(() => ({ id: 70, name: 'My tasks' }));
/** What `takePrefill` answers the window's own `start()` with, once. */
const bootPrefill = vi.hoisted(() => ({ value: null as string | null }));
/** `linkTitle`'s answer, held until a test releases it — the offline/slow-network case. */
const linkTitle = vi.hoisted(() => ({
  hold: false, held: null as null | (() => void),
  found: { title: 'Annual report 2026', url: 'https://example.com/annual-report' } as { title: string; url: string } | null,
  fail: false,
}));

vi.mock('@tauri-apps/api/core', async importOriginal => ({
  ...await importOriginal<typeof import('@tauri-apps/api/core')>(),
  invoke: async (command: string, { payload }: { payload: { method: string; args: unknown[]; nonce: number } }) => {
    expect(command).toBe('quick_emit');
    calls.push({ method: payload.method, args: payload.args });
    if (payload.method === 'takePrefill') {
      setTimeout(() => heard.get('quick:reply')!({ payload: { nonce: payload.nonce, value: bootPrefill.value, look: { theme: 'light', accent: 'indigo' } } }));
      return;
    }
    if (payload.method === 'linkTitle') {
      const settle = () => {
        if (linkTitle.fail) heard.get('quick:reply')!({ payload: { nonce: payload.nonce, error: 'offline', look: { theme: 'light', accent: 'indigo' } } });
        else heard.get('quick:reply')!({ payload: { nonce: payload.nonce, value: linkTitle.found, look: { theme: 'light', accent: 'indigo' } } });
      };
      if (linkTitle.hold) linkTitle.held = settle;
      else setTimeout(settle);
      return;
    }
    const value = {
      loadBoards: { personal: BOARD, boards: [], preferred: null, defaults: null },
      loadVocabulary: { sections: [], labels: [], users: [] },
    }[payload.method];
    setTimeout(() => heard.get('quick:reply')!({ payload: { nonce: payload.nonce, value, look: { theme: 'light', accent: 'indigo' } } }));
  },
}));
const win = vi.hoisted(() => ({
  close: vi.fn(async () => {}),
  setSize: vi.fn(async (_: { width: number; height: number }) => {}),
  setPosition: vi.fn(async (_: { x: number; y: number }) => {}),
  show: vi.fn(async () => {}),
  setFocus: vi.fn(async () => {}),
  at: { x: 1600, y: 900 },
  outerPosition: vi.fn(async () => ({ ...win.at })),
  scaleFactor: vi.fn(async () => 2),
  listen: async (event: string, handler: (event: { payload: unknown }) => unknown) => { heard.set(event, handler); return () => {}; },
}));
vi.mock('@tauri-apps/api/webviewWindow', () => ({ getCurrentWebviewWindow: () => win }));
vi.mock('@tauri-apps/api/window', () => ({
  currentMonitor: async () => ({ scaleFactor: 2, workArea: { position: { x: 0, y: 50 }, size: { width: 2880, height: 1800 } } }),
}));

const field = () => waitFor(() => {
  const found = document.querySelector<HTMLInputElement>('[data-testid="piju-quick-add"] input[aria-label="Add a task"]');
  if (!found) throw new Error('not yet');
  return found;
});
/** Wait for the (possibly remounted) field to carry this value. */
const fieldHas = (value: string) => waitFor(() => {
  const found = document.querySelector<HTMLInputElement>('[data-testid="piju-quick-add"] input[aria-label="Add a task"]');
  if (!found || found.value !== value) throw new Error('not yet');
  return found;
});

beforeAll(async () => {
  localStorage.clear();
  document.body.innerHTML = '<div id="root"></div>';
  await (await import('../quick')).started;
});

beforeEach(() => {
  calls.length = 0;
  linkTitle.hold = false;
  linkTitle.held = null;
  linkTitle.found = { title: 'Annual report 2026', url: 'https://example.com/annual-report' };
  linkTitle.fail = false;
  act(() => { clearQuickAdd(); });
});

/** A REPEAT ⌃⌥V while the window is already open — main's `quick:prefill` event, not `takePrefill`. */
function press(prefill: string | { title: string; url: string } | null): void {
  act(() => { heard.get('quick:prefill')!({ payload: { prefill } }); });
}

/**
 * Escape, THEN the window destroyed and rebuilt — `forgetQuickAdd()` is the
 * silent reset a fresh module load performs (no `put()`, no draw, no
 * `keepDraft()`): unlike `clearQuickAdd()`, it does not itself touch the
 * stored draft, which is the whole point of the H1 tests using it.
 */
function simulateFreshWindow(): void {
  closeQuickAdd();
  forgetQuickAdd();
  setQuickAddChrome(quickAddChrome.en);
}

describe('S3a: the quick window applies what the clipboard held', () => {
  it('a plain sentence prefills the title, and a second line the note', async () => {
    await field();
    press('Buy milk\nAnd eggs');
    await fieldHas('Buy milk');
    expect(readQuickAdd().note).toBe('And eggs');
  });

  it('a lone URL is put in the box at once, and the title — and its landing address — replace it once it arrives', async () => {
    linkTitle.hold = true;
    linkTitle.found = { title: 'The post', url: 'https://blog.example.com/the-post' };
    press('https://sho.rt/abc');
    await fieldHas('https://sho.rt/abc');
    expect(readQuickAdd().link).toMatchObject({ url: 'https://sho.rt/abc', asking: true });
    act(() => { linkTitle.held!(); });
    await fieldHas('The post');
    // LOW-6: the link now points at where the redirect LANDED, not the address pasted.
    expect(readQuickAdd().link).toMatchObject({ url: 'https://blog.example.com/the-post', title: 'The post', asking: false });
    expect(calls.some(call => call.method === 'linkTitle' && call.args[0] === 'https://sho.rt/abc')).toBe(true);
  });

  it('does not overwrite what the reader has already typed over the pasted url', async () => {
    linkTitle.hold = true;
    press('https://example.com/annual-report');
    const box = await fieldHas('https://example.com/annual-report');
    fireEvent.change(box, { target: { value: 'Something I typed instead' } });
    act(() => { linkTitle.held!(); });
    await waitFor(() => expect(calls.filter(call => call.method === 'linkTitle')).toHaveLength(1));
    await new Promise(resolve => setTimeout(resolve, 20));
    expect((await field()).value).toBe('Something I typed instead');
  });

  /** M1: a late title must not re-attach a link the reader removed. */
  it('a late-arriving title does not re-attach a link the reader has removed', async () => {
    linkTitle.hold = true;
    press('https://example.com/annual-report');
    const box = await fieldHas('https://example.com/annual-report');
    // Typing over the address so it no longer contains the held link's own
    // title (still the bare url at this point) drops `link` — the box's own
    // existing rule, `changeQuickAddValue`'s guard.
    fireEvent.change(box, { target: { value: 'Nothing to do with it' } });
    expect(readQuickAdd().link).toBeNull();
    act(() => { linkTitle.held!(); });
    await new Promise(resolve => setTimeout(resolve, 20));
    expect(readQuickAdd().link).toBeNull();
    expect((await field()).value).toBe('Nothing to do with it');
  });

  it('offline, or a refusal: the bare url stays', async () => {
    linkTitle.fail = true;
    press('https://example.com/annual-report');
    await fieldHas('https://example.com/annual-report');
    await waitFor(() => expect(readQuickAdd().link?.asking).toBe(false));
    expect((await field()).value).toBe('https://example.com/annual-report');
  });

  it('S3b: a selection with its link — the words are the title, the link held as is, no title asked for', async () => {
    press({ title: 'Read this\nand that', url: 'https://example.com/a' });
    await fieldHas('Read this');
    expect(readQuickAdd().note).toBe('and that');
    expect(readQuickAdd().link).toMatchObject({ url: 'https://example.com/a', title: 'Read this', asking: false });
    expect(calls.some(call => call.method === 'linkTitle')).toBe(false);
    // Words that are themselves an address: S3a's url, its title asked for.
    press({ title: 'https://sho.rt/x', url: 'https://example.com/a' });
    await waitFor(() => expect(calls.some(call => call.method === 'linkTitle' && call.args[0] === 'https://example.com/a')).toBe(true));
  });

  it("S3b: Finder's files are listed under the box, each removable and all at once — main told what is kept", async () => {
    act(() => { heard.get('quick:prefill')!({ payload: { prefill: 'plan.pdf', files: ['plan.pdf', 'b.png', 'c.txt'] } }); });
    await fieldHas('plan.pdf');
    const strip = await waitFor(() => {
      const found = document.querySelector('[data-testid="quick-service-files"]');
      if (!found) throw new Error('not yet');
      return found as HTMLElement;
    });
    expect(strip.textContent).toContain('plan.pdf');
    expect(strip.textContent).toContain('b.png');
    fireEvent.click(strip.querySelector('button[aria-label="Remove b.png"]')!);
    await waitFor(() => expect(calls).toContainEqual({ method: 'keepFiles', args: [['plan.pdf', 'c.txt']] }));
    expect(document.querySelector('[data-testid="quick-service-files"]')!.textContent).not.toContain('b.png');
    fireEvent.click(Array.from(document.querySelectorAll<HTMLButtonElement>('[data-testid="quick-service-files"] button')).find(button => button.textContent === 'Remove all')!);
    await waitFor(() => expect(calls).toContainEqual({ method: 'keepFiles', args: [[]] }));
    expect(document.querySelector('[data-testid="quick-service-files"]')).toBeNull();
  });

  it('empty or non-text clipboard opens quick add empty', async () => {
    press(null);
    await fieldHas('');
    expect(readQuickAdd().link).toBeNull();
  });

  describe('H1: an untouched prefill is never persisted as a draft', () => {
    it('⌃⌥V with sensitive text, then Escape, then a plain ⌃⌥T shows nothing — the draft was never written', async () => {
      localStorage.removeItem('desktop.quickTask.draft');
      press('super secret password');
      await fieldHas('super secret password');
      // The draft key was never written while the box still reads the untouched prefill.
      expect(localStorage.getItem('desktop.quickTask.draft')).toBeNull();
      act(() => { simulateFreshWindow(); });
      expect(localStorage.getItem('desktop.quickTask.draft')).toBeNull();
      // A fresh, ordinary open (no prefill) reads back nothing.
      press(null);
      await fieldHas('');
    });

    it('a previously kept draft survives a discarded prefill (M2)', async () => {
      localStorage.setItem('desktop.quickTask.draft', JSON.stringify({ title: 'Buy real thing', note: '' }));
      press('super secret password');
      await fieldHas('super secret password');
      act(() => { simulateFreshWindow(); });
      // The old draft is exactly as it was — the prefill never touched it.
      expect(localStorage.getItem('desktop.quickTask.draft')).toContain('Buy real thing');
      press(null);
      await fieldHas('Buy real thing');
    });

    it('once the reader edits the prefill, the draft starts saving again', async () => {
      localStorage.removeItem('desktop.quickTask.draft');
      press('super secret password');
      const box = await fieldHas('super secret password');
      fireEvent.change(box, { target: { value: 'super secret password!' } });
      await waitFor(() => expect(localStorage.getItem('desktop.quickTask.draft')).toContain('super secret password!'));
    });
  });
});
