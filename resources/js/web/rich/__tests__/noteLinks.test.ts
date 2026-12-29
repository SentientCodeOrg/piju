// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import layoutSource from '../../../pages/app-layouts-admin-6.js?raw';
import rowSource from '../../cursor/row.ts?raw';
import noteCursorSource from '../../cursor/note.ts?raw';

import { noteIdOf, wireNoteLinks } from '../noteLinks';

const show = vi.fn();
const closeThen = vi.fn();
let editing = false;

beforeEach(() => {
  document.body.innerHTML =
    '<div id="p"><a id="n" href="/notes/7/open">N</a><a id="abs" href="' + location.origin + '/notes/8/open">A</a>' +
    '<a id="pi" data-postit-note="3" href="/notes/3/open">P</a><div data-testid="notepane-backlinks"><a id="bl" href="/notes/4/open">B</a></div>' +
    '<a id="x" href="/tasks/1">T</a><div contenteditable="true"><a id="ed" href="/notes/9/open">E</a></div></div>';
  editing = false;
  show.mockReset();
  closeThen.mockReset();
  window.TasksNotePostIt = { tooNarrow: () => false, beingEdited: () => editing, show };
  window.TasksNotesPane = { closeThenOpenPostIt: closeThen } as never;
});
afterEach(() => { document.querySelector('[data-note-link-menu]')?.remove(); });

const click = (id: string, init: MouseEventInit = {}) => {
  const e = new MouseEvent('click', { bubbles: true, cancelable: true, button: 0, ...init });
  document.getElementById(id)!.dispatchEvent(e);
  return e;
};
const rows = () => [...document.querySelectorAll<HTMLButtonElement>('[data-note-link-menu] [role=menuitem]')];

describe('noteIdOf', () => {
  it('accepts relative and same-origin, rejects the rest', () => {
    expect(noteIdOf('/notes/12/open')).toBe(12);
    expect(noteIdOf('/notes/12/open?x=1')).toBe(12);
    expect(noteIdOf(location.origin + '/notes/12/open')).toBe(12);
    expect(noteIdOf('https://evil.example/notes/12/open')).toBeNull();
    expect(noteIdOf('/notes/12')).toBeNull();
    expect(noteIdOf(null)).toBeNull();
  });
});

describe('wireNoteLinks', () => {
  it('plain click opens the menu and does not navigate', () => {
    wireNoteLinks(document);
    const e = click('n');
    expect(e.defaultPrevented).toBe(true);
    expect(rows().map((r) => r.textContent)).toHaveLength(2);
  });

  it('leaves modified clicks, other links and editable links alone', () => {
    wireNoteLinks(document);
    expect(click('n', { metaKey: true }).defaultPrevented).toBe(false);
    expect(click('n', { button: 1 }).defaultPrevented).toBe(false);
    expect(click('x').defaultPrevented).toBe(false);
    expect(click('ed').defaultPrevented).toBe(false);
    expect(rows()).toHaveLength(0);
  });

  it('Open uses window.open _blank, or options.open', () => {
    const open = vi.spyOn(window, 'open').mockReturnValue(null);
    wireNoteLinks(document);
    click('abs');
    rows()[0].click();
    expect(open).toHaveBeenCalledWith(location.origin + '/notes/8/open', '_blank', 'noopener');
    expect(rows()).toHaveLength(0);
    open.mockRestore();
  });

  it('post-it row shows it, or closes the pane first when being edited; Escape closes', () => {
    wireNoteLinks(document);
    click('n');
    rows()[1].click();
    expect(show).toHaveBeenCalledWith(7);
    editing = true;
    click('n');
    rows()[1].click();
    expect(closeThen).toHaveBeenCalledWith(7);
    click('n');
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(rows()).toHaveLength(0);
  });

  it('hides the post-it row when too narrow', () => {
    window.TasksNotePostIt = { tooNarrow: () => true, beingEdited: () => false, show };
    wireNoteLinks(document);
    click('n');
    expect(rows()).toHaveLength(1);
  });
});

describe('round two', () => {
  const key = (k: string) => {
    const e = new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true });
    (document.activeElement ?? document.body).dispatchEvent(e);
    return e;
  };

  it('wiring is present in the layout script', () => {
    expect(layoutSource).toMatch(/^wireNoteLinks\(document\);$/m);
  });

  it('options.open, label and origin', () => {
    const open = vi.fn();
    expect(noteIdOf('https://web.piju.app/notes/2/open')).toBeNull();
    expect(noteIdOf('https://web.piju.app/notes/2/open', 'https://web.piju.app')).toBe(2);
    document.body.insertAdjacentHTML('beforeend', '<a id="o" href="https://web.piju.app/notes/2/open">O</a>');
    wireNoteLinks(document.body, { open, label: 'Open in browser', origin: 'https://web.piju.app' });
    click('o');
    expect(rows()[0].textContent).toBe('Open in browser');
    rows()[0].click();
    expect(open).toHaveBeenCalledWith(2, 'https://web.piju.app/notes/2/open');
  });

  it('skips data-postit-note and backlinks', () => {
    wireNoteLinks(document);
    expect(click('pi').defaultPrevented).toBe(false);
    expect(click('bl').defaultPrevented).toBe(false);
  });

  it('Escape and arrows never reach page listeners; Tab closes; arrows wrap across rows', () => {
    const page = vi.fn();
    wireNoteLinks(document);
    click('n');
    // Registered after the menu opened: a panel listener on window (capture) or document.
    window.addEventListener('keydown', page, true);
    document.addEventListener('keydown', page);
    expect(document.activeElement).toBe(rows()[0]);
    key('ArrowRight');
    expect(document.activeElement).toBe(rows()[1]);
    key('ArrowDown');
    expect(document.activeElement).toBe(rows()[0]);
    key('Escape');
    expect(rows()).toHaveLength(0);
    expect(document.activeElement).toBe(document.getElementById('n'));
    expect(page).not.toHaveBeenCalled();
    click('n');
    key('Tab');
    expect(rows()).toHaveLength(0);
    window.removeEventListener('keydown', page, true);
    document.removeEventListener('keydown', page);
  });

  it('is fenced from the list cursors', () => {
    expect(rowSource).toContain('[data-note-link-menu]');
    expect(noteCursorSource).toContain('[data-note-link-menu]');
  });
});
