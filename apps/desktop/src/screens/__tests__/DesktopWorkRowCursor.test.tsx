import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { GALA, ME, STUDIO } from '@piju/core/view/__tests__/world';
import type { Db } from '@piju/core/store/db';
import { rememberHomeFold } from '@piju/core/store/store';
import { DesktopWork } from '../DesktopWork';
import { homeDb, localDb, TODAY } from '../../views/__tests__/fixture';
import { richBox } from '../../rich/__tests__/richTest';

// With the panel open, ↑/↓ move to the neighbouring row and the panel follows —
// the web's own `web/cursor/row.ts`, hosted by `views/rowCursor.ts`.

/** `row.ts` walks only drawn rows (`getClientRects()`), and jsdom draws nothing. */
beforeAll(() => {
  vi.spyOn(Element.prototype, 'getClientRects').mockImplementation(function (this: Element) {
    return (this.matches('[data-task-row]') ? [{}] : []) as unknown as DOMRectList;
  });
});
afterAll(() => vi.restoreAllMocks());
beforeEach(() => { try { window.localStorage.clear(); } catch { /* none */ } });

const ROWS = '[data-task-row][data-task-id]';
const panelNode = () => document.querySelector('[data-task-panel]');
const openId = () => panelNode()?.getAttribute('data-panel-task') ?? null;
/**
 * The row drawn after (or before) the one the panel holds, in document order
 * — `row.ts`'s own `rows()` walk.
 *
 * ⚠️ FILTERED BY `data-subtask-row`, NOT BY "IS IT INSIDE THE PANEL" — the
 * production fix's own exclusion (`row.ts`'s `rows()`), and the reason this
 * used to hide finding 3 rather than catch it: `!panelNode()?.contains(row)`
 * threw out every row of the panel wholesale, so this helper's own idea of
 * "the next row" already agreed with the fixed behaviour no matter what the
 * unfixed `rows()` actually did — a press past the last row could walk into
 * a sub-task and this assertion would never see it happen.
 */
function neighbour(delta: number): Element {
  const rows = [...document.querySelectorAll(ROWS)].filter(row => !row.hasAttribute('data-subtask-row'));
  const at = rows.findIndex(row => row.classList.contains('is-open'));
  expect(at).toBeGreaterThan(-1);
  return rows[at + delta];
}
const title = async (db: Db, row: Element) => (await db.get<{ title: string }>('select title from tasks where tenant_id = ? and id = ?',
  [Number(row.getAttribute('data-tenant-id') ?? GALA), Number(row.getAttribute('data-task-id'))]))!.title;
const settle = () => new Promise(done => setTimeout(done, 250));

async function mine() {
  const db = await localDb();
  render(<DesktopWork db={db} today={TODAY} online={false} revision={0} />);
  fireEvent.click(screen.getByRole('button', { name: 'My tasks' }));
  await waitFor(() => { if (!document.querySelector(`[data-task-row][data-tenant-id="${GALA}"][data-task-id="6"]`)) throw new Error('rows not drawn'); });
  fireEvent.keyDown(document.querySelector(`[data-task-row][data-tenant-id="${GALA}"][data-task-id="6"]`)!, { key: 'Enter' });
  await waitFor(() => expect(openId()).toBe('6'));
  await waitFor(() => expect(document.querySelector('[data-task-row].is-open')).toBeTruthy());
  return db;
}

describe('DesktopWork — the row cursor', () => {
  it('My Tasks: ↓ moves to the next row and the panel shows its task; ↑ comes back', async () => {
    const db = await mine();
    const next = neighbour(1);

    fireEvent.keyDown(document.body, { key: 'ArrowDown' });
    expect(next.classList.contains('is-cursor')).toBe(true);
    await waitFor(() => expect(openId()).toBe(next.getAttribute('data-task-id')));
    await screen.findByRole('region', { name: await title(db, next) });

    fireEvent.keyDown(document.body, { key: 'ArrowUp' });
    await waitFor(() => expect(openId()).toBe('6'));
    await screen.findByRole('region', { name: 'Draft the running order' });
  });

  it('Home: ↓ from the open row opens the next one', async () => {
    const db = await homeDb();
    // Rows behind a shut fold are not on the page, so the cursor skips them: Coming up's rows are shown here.
    await rememberHomeFold(db, 'soon', true);
    // The Studio approval shares Gala twelve's id and would be the next row under it: this test follows Coming up's.
    // ponytail: Home's rows carry no tenant attribute and the cursor (`web/cursor/row.ts`, `data-panel-task`) keys on the bare id,
    // so a same-id neighbour in another workspace cannot be followed yet; a tenant on the row and on the panel is the upgrade.
    await db.run('update tasks set assigned_to = null where tenant_id = ? and id = 12', [STUDIO]);
    render(<DesktopWork db={db} today={TODAY} online={false} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Gala twelve' }, { timeout: 10_000 }));
    await screen.findByRole('region', { name: 'Gala twelve' });
    await waitFor(() => expect(document.querySelector('[data-task-row].is-open')).toBeTruthy());
    const next = neighbour(1);
    expect(next.getAttribute('data-task-id')).not.toBe('12');

    fireEvent.keyDown(document.body, { key: 'ArrowDown' });
    await waitFor(() => expect(openId()).toBe(next.getAttribute('data-task-id')));
    await screen.findByRole('region', { name: await title(db, next) });
  });

  it('does not move while typing in the panel\'s editor or a textarea', async () => {
    await mine();
    const box = await richBox('Description');
    expect(box.getAttribute('contenteditable')).toBe('true');
    // jsdom implements no `isContentEditable`; a browser answers it off the attribute above.
    Object.defineProperty(box, 'isContentEditable', { value: true });
    box.focus();
    fireEvent.keyDown(box, { key: 'ArrowDown' });
    const area = document.body.appendChild(document.createElement('textarea'));
    area.focus();
    fireEvent.keyDown(area, { key: 'ArrowDown' });
    await settle();
    expect(openId()).toBe('6');
    expect([...document.querySelectorAll('.is-cursor')].map(row => row.getAttribute('data-task-id'))).toEqual(['6']);
    area.remove();
  });

  it('does not move while a menu is open', async () => {
    await mine();
    const row = document.querySelector(`[data-task-row][data-tenant-id="${GALA}"][data-task-id="6"]`)!;
    fireEvent.contextMenu(row, { clientX: 40, clientY: 20 });
    const menu = await screen.findByRole('menu');
    fireEvent.keyDown(document.activeElement ?? menu, { key: 'ArrowDown' });
    await settle();
    expect(openId()).toBe('6');
    expect([...document.querySelectorAll('.is-cursor')].map(row => row.getAttribute('data-task-id'))).toEqual(['6']);
  });

  /**
   * ⚠️ FINDING 3. `TaskDetailView.tsx` marks each sub-task row
   * `data-subtask-row` alongside the same `data-task-row`/`data-task-id` pair
   * `ROWS` matches — its own drag engine's `itemSelector`, not a claim about
   * being a row of the LIST — and the panel is portalled last in `<body>`, so
   * an unfiltered walk put its sub-tasks straight after the list's own last
   * row. ↓ past the end used to land the cursor on one of them instead of
   * staying put.
   */
  it('↓ past the last row does not walk into the open panel\'s own subtask rows', async () => {
    const db = await localDb();
    // Task 3 ('Book the hall for the rehearsal') carries two subtasks (8, 9)
    // in the shared world fixture — assign it to the reader so it is listed.
    await db.run('update tasks set assigned_to = ? where tenant_id = ? and id = 3', [ME, GALA]);
    render(<DesktopWork db={db} today={TODAY} online={false} revision={0} />);
    fireEvent.click(screen.getByRole('button', { name: 'My tasks' }));
    await waitFor(() => { if (!document.querySelector(`[data-task-row][data-tenant-id="${GALA}"][data-task-id="3"]`)) throw new Error('rows not drawn'); });
    fireEvent.keyDown(document.querySelector(`[data-task-row][data-tenant-id="${GALA}"][data-task-id="3"]`)!, { key: 'Enter' });
    await waitFor(() => expect(openId()).toBe('3'));
    // The panel's own subtask rows are now on the document too, wearing the
    // list's own mark — see the docblock above.
    await waitFor(() => expect(document.querySelector('[data-subtask-row]')).toBeTruthy());

    const listRows = [...document.querySelectorAll(ROWS)].filter(row => !row.hasAttribute('data-subtask-row'));
    const last = listRows[listRows.length - 1];

    for (let at = 0; at < listRows.length + 2; at++) fireEvent.keyDown(document.body, { key: 'ArrowDown' });
    await settle();

    const cursorRow = document.querySelector('.is-cursor');
    expect(cursorRow?.getAttribute('data-task-id')).toBe(last.getAttribute('data-task-id'));
    expect(cursorRow?.hasAttribute('data-subtask-row')).toBe(false);
  });

  /**
   * ⚠️ FINDING 8(b). `rowCursor.ts` fences arrows off with `[role="dialog"]`
   * (its own `PijuRowCursorOverlays`) MINUS `.piju-task-panel-box` — the
   * panel's own class, worn whether it is docked (`role="region"`) or, below
   * `WIDE_QUERY`, drawn as a narrow side sheet (`role="dialog"`). Without
   * that `:not()` a narrow panel would count as "a dialog is up" and arrows
   * would stop working the moment the window got narrow enough to cover the
   * list, which is the one case this exclusion exists for.
   */
  it('a narrow side-sheet panel (role="dialog") does not fence the arrows off', async () => {
    const real = window.matchMedia;

    window.matchMedia = ((query: string) => ({
      matches: false, media: query, onchange: null,
      addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {}, dispatchEvent: () => false,
    })) as unknown as typeof window.matchMedia;

    try {
      const db = await mine();

      await waitFor(() => expect(document.querySelector('.piju-task-panel-box')?.getAttribute('role')).toBe('dialog'));

      const next = neighbour(1);

      fireEvent.keyDown(document.body, { key: 'ArrowDown' });
      expect(next.classList.contains('is-cursor')).toBe(true);
      await waitFor(() => expect(openId()).toBe(next.getAttribute('data-task-id')));
    } finally {
      window.matchMedia = real;
    }
  });
});
