import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { DesktopWork } from '../../screens/DesktopWork';
import { workLabels } from '../../screens/workLabels';
import { localDb, TODAY } from './fixture';
import '../../../../../resources/js/lang/en.js';

// ↑/↓ over the notes list — the web's own `web/cursor/note.ts`, on the rules
// `web/cursor/row.ts` publishes; with a note open the cursor's row follows.

/** `row.ts` walks only drawn rows (`getClientRects()`), and jsdom draws nothing. */
beforeAll(() => {
  vi.spyOn(Element.prototype, 'getClientRects').mockImplementation(function (this: Element) {
    return (this.matches('[data-note-row]') ? [{}] : []) as unknown as DOMRectList;
  });
});
afterAll(() => vi.restoreAllMocks());

const rows = () => [...document.querySelectorAll('[data-notes-list] [data-note-row]')];
const cursor = () => rows().findIndex(row => row.classList.contains('is-cursor'));
const current = () => rows().findIndex(row => row.querySelector('[aria-current="true"]') !== null);

async function notes() {
  const db = await localDb();
  render(<DesktopWork db={db} today={TODAY} online={false} />);
  fireEvent.click(screen.getByRole('button', { name: workLabels().notes }));
  await screen.findByRole('link', { name: /Committee, 2 Sep/ });
  expect(rows().length).toBeGreaterThan(2);
}

describe('the notes cursor', () => {
  it('↓ and ↑ walk the rows, and with nothing open nothing opens', async () => {
    await notes();
    fireEvent.keyDown(document.body, { key: 'ArrowDown' });
    expect(cursor()).toBe(0);
    fireEvent.keyDown(document.body, { key: 'ArrowDown' });
    expect(cursor()).toBe(1);
    fireEvent.keyDown(document.body, { key: 'ArrowUp' });
    expect(cursor()).toBe(0);
    await new Promise(done => setTimeout(done, 400));
    expect(screen.getByText('Pick a note to read it.')).toBeTruthy();
  });

  it('with a note open, the row it lands on opens after the web\'s pause', async () => {
    await notes();
    fireEvent.click(screen.getByRole('link', { name: /Committee, 2 Sep/ }));
    await waitFor(() => expect(current()).toBeGreaterThan(-1));
    const from = current();

    // The open note is the last row: ↑ is the way to a neighbour.
    fireEvent.keyDown(document.body, { key: 'ArrowUp' });
    expect(cursor()).toBe(from - 1);
    // Not at once — the web's 320 ms, so a held arrow does not open every row it passes.
    expect(current()).toBe(from);
    await waitFor(() => expect(current()).toBe(from - 1));
    expect(window.location.hash).toBe('');
  });

  it('stands down while a menu is open over the list', async () => {
    await notes();
    fireEvent.keyDown(document.body, { key: 'ArrowDown' });
    expect(cursor()).toBe(0);
    fireEvent.click(rows()[0].querySelector('[data-note-menu-open]')!);
    await screen.findByRole('menu');
    fireEvent.keyDown(document.body, { key: 'ArrowDown' });
    expect(cursor()).toBe(0);
  });

  it('leaves ↑/↓ to the page on a screen with no list to walk, so it scrolls', async () => {
    const db = await localDb();
    render(<DesktopWork db={db} today={TODAY} online={false} />);
    // Focus and Habits sit under the rail's shut More group.
    fireEvent.click(document.querySelector<HTMLElement>('[data-rail-group="more"]')!);
    for (const name of [workLabels().focus, workLabels().habits]) {
      fireEvent.click(screen.getByRole('button', { name }));
      await waitFor(() => expect(document.querySelector('[aria-current="page"]')?.textContent).toBe(name));
      expect(fireEvent.keyDown(document.body, { key: 'ArrowDown' })).toBe(true);
      expect(fireEvent.keyDown(document.body, { key: 'ArrowUp' })).toBe(true);
    }
  });

  it('drops a follow\'s hash left from before the screen opened', async () => {
    window.location.hash = '#note-99';
    await notes();
    expect(window.location.hash).toBe('');
  });
});
