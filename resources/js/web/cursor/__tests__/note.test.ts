import { afterEach, describe, expect, it, vi } from 'vitest';

import { installNoteCursor, NOTE_FOLLOW_AFTER } from '../note';

afterEach(() => {
  document.body.innerHTML = '';
  vi.restoreAllMocks();
});

describe('note cursor', () => {
  it('uses the row-cursor rules and follows a classless current note row', () => {
    const row = document.createElement('div');
    row.setAttribute('data-note-row', '');
    const link = document.createElement('a');
    link.href = '/notes/2';
    row.appendChild(link);
    document.body.appendChild(row);
    document.body.setAttribute('data-note-read', '');
    const assign = vi.fn();
    const host = Object.assign(window, {
      TasksNoteCursor: undefined,
      TasksRowCursor: {
        isNavigable: () => true,
        isPlainArrow: () => true,
        consumesArrows: () => false,
        // Generic to match `RowCursorApi.step<T>` — this mock always hands
        // back the one row under test regardless of `T`.
        step: <T,>(): T => row as unknown as T,
      },
      location: { assign },
    });

    installNoteCursor(host);
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true }));

    expect(row.classList.contains('is-cursor')).toBe(true);
    expect(NOTE_FOLLOW_AFTER).toBe(320);
  });

  /** Its own document and host, so no listener from another case answers here. */
  function world(step: (rows: Element[], current: Element | null, direction: number) => Element | null) {
    const doc = document.implementation.createHTMLDocument('');
    const assign = vi.fn();
    const host = {
      TasksNoteCursor: undefined,
      TasksRowCursor: { isNavigable: () => true, isPlainArrow: () => true, consumesArrows: () => false, step },
      location: { assign },
      setTimeout: (run: () => void) => { run(); return 1; },
      clearTimeout: () => undefined,
    } as unknown as Parameters<typeof installNoteCursor>[0];
    installNoteCursor(host, doc);
    const press = () => doc.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true }));
    return { doc, assign, press };
  }

  it('leaves the arrow to the page where there is nothing to land on — no list, or its end', () => {
    const none = world(() => null);
    expect(none.press()).toBe(true);
    const row = none.doc.createElement('div');
    row.setAttribute('data-note-row', '');
    none.doc.body.innerHTML = '<div data-notes-list></div>';
    none.doc.querySelector('[data-notes-list]')!.appendChild(row);
    expect(none.press()).toBe(true);
    expect(row.classList.contains('is-cursor')).toBe(false);
  });

  it('follows nowhere once the row it landed on has gone', () => {
    const { doc, assign, press } = world(rows => rows[0] ?? null);
    doc.body.innerHTML = '<div data-note-read></div><div data-notes-list><div data-note-row><a href="#note-2">Two</a></div></div>';
    const row = doc.querySelector('[data-note-row]')!;
    const gone = world(() => { row.remove(); return row; });
    expect(press()).toBe(false);
    expect(assign).toHaveBeenCalledWith('#note-2');
    gone.doc.body.innerHTML = '<div data-note-read></div>';
    gone.press();
    expect(gone.assign).not.toHaveBeenCalled();
  });
});
