import { afterEach, describe, expect, it, vi } from 'vitest';
import { bindChromeShortcuts, openPalette } from '../shortcuts';

afterEach(() => {
  document.body.innerHTML = '';
});

describe('bindChromeShortcuts', () => {
  it('opens the global search modal on a bare `s` with no page field opted in', () => {
    const s = vi.fn();
    const off = bindChromeShortcuts({ q: vi.fn(), s });

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 's' }));

    expect(s).toHaveBeenCalledOnce();
    off();
  });

  // M9 — `s` on the search page focuses the page's own field
  // (`[data-search-shortcut]`) instead of opening the modal, the same split
  // `resources/js/web/shortcuts.ts`'s own `search()`/`pageSearch()` makes.
  it('focuses the page\'s own search field instead of opening the modal, when one opts in', () => {
    const field = document.createElement('input');
    field.setAttribute('data-search-shortcut', '');
    field.value = 'seating';
    document.body.appendChild(field);

    const s = vi.fn();
    const off = bindChromeShortcuts({ q: vi.fn(), s });

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 's' }));

    expect(s).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(field);
    off();
  });

  // My Tasks' toolbar box wears the attribute on a collapsible wrapper; the
  // web's `search()` opens it through `window.TasksSearchBox`, never a focus.
  it('opens My Tasks\' search box through its seam when the opted-in control is a search box', () => {
    const box = document.createElement('div');
    box.setAttribute('data-search-shortcut', '');
    box.setAttribute('data-search-box', '');
    document.body.appendChild(box);
    const open = vi.fn();
    (window as unknown as { TasksSearchBox?: { open(): void } }).TasksSearchBox = { open };

    const s = vi.fn();
    const off = bindChromeShortcuts({ q: vi.fn(), s });

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 's' }));

    expect(open).toHaveBeenCalledOnce();
    expect(s).not.toHaveBeenCalled();
    delete (window as unknown as { TasksSearchBox?: unknown }).TasksSearchBox;
    off();
  });

  it('still opens quick add on `q`, whether or not a search field opted in', () => {
    const field = document.createElement('input');
    field.setAttribute('data-search-shortcut', '');
    document.body.appendChild(field);

    const q = vi.fn();
    const off = bindChromeShortcuts({ q, s: vi.fn() });

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'q' }));

    expect(q).toHaveBeenCalledOnce();
    off();
  });

  it('ignores `s` while the reader is already typing', () => {
    const target = document.createElement('input');
    document.body.appendChild(target);
    target.focus();

    const s = vi.fn();
    const off = bindChromeShortcuts({ q: vi.fn(), s });

    target.dispatchEvent(new KeyboardEvent('keydown', { key: 's', bubbles: true }));

    expect(s).not.toHaveBeenCalled();
    off();
  });

  it('ignores `s` under a modifier — a shortcut somebody else owns', () => {
    const s = vi.fn();
    const off = bindChromeShortcuts({ q: vi.fn(), s });

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 's', metaKey: true }));

    expect(s).not.toHaveBeenCalled();
    off();
  });

  it('ignores `s` while a dialog is open', () => {
    const dialog = document.createElement('div');
    dialog.setAttribute('role', 'dialog');
    document.body.appendChild(dialog);

    const s = vi.fn();
    const off = bindChromeShortcuts({ q: vi.fn(), s });

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 's' }));

    expect(s).not.toHaveBeenCalled();
    off();
  });
});

describe('openPalette', () => {
  it('opens the search overlay through the shell\'s own `s` handler, even from a field', () => {
    const s = vi.fn();
    const off = bindChromeShortcuts({ q: vi.fn(), s });
    const field = document.createElement('input');
    document.body.appendChild(field);
    field.focus();

    openPalette();

    expect(s).toHaveBeenCalledOnce();
    off();
  });

  it('does nothing under a dialog, and after the shell has unbound', () => {
    const s = vi.fn();
    const off = bindChromeShortcuts({ q: vi.fn(), s });
    const dialog = document.createElement('div');
    dialog.setAttribute('role', 'dialog');
    document.body.appendChild(dialog);

    openPalette();
    expect(s).not.toHaveBeenCalled();

    dialog.remove();
    off();
    openPalette();
    expect(s).not.toHaveBeenCalled();
  });
});
