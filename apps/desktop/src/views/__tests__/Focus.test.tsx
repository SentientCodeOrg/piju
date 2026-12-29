/**
 * F of `dev-docs/2026-09-24-desktop-focus-plan-habits-stats-activity.md`:
 * the desktop's own `/focus`, mounted from the web's `FocusView` over the
 * shared `useFocusController` (D1). The four tests the plan's own F step
 * names, plus one showing the rail row and "Open in focus" reach the same
 * route.
 */
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DRAWER_PLACE_KEY } from '../DrawerFrame';
import { readFocusRun } from '@piju/core/store/store';
import { entries } from '@piju/core/store/queue';
import { createTask } from '@piju/core/actions/write';
import type { Db } from '@piju/core/store/db';
import { surfaceLabels } from '@piju/ui/surface-labels';
import { DesktopWork } from '../../screens/DesktopWork';
import { workLabels, desktopLocale } from '../../screens/workLabels';
import { GALA, STUDIO } from '@piju/core/view/__tests__/world';
import { localDb, TODAY } from './fixture';
import { setImageSource } from '../../rich/images';

/** `focus_prefs` has one row, `limit 1` — a run files only once this exists and says so. */
async function enableLogTime(db: Db) {
  await db.run(
    'insert into focus_prefs (tenant_id, focus_minutes, break_minutes, log_time, chosen, default_focus_minutes, default_break_minutes) values (?,?,?,?,?,?,?)',
    [GALA, 25, 5, 1, 0, 25, 5]
  );
}

/** My tasks' row menu, right-click, then "Open in focus" — the real entry point, not a route built by hand. */
async function openInFocusFrom(taskId: number) {
  fireEvent.click(screen.getByRole('button', { name: workLabels().mine }));
  const row = await screen.findByTestId(`mine-row-row-${taskId}`);
  fireEvent.contextMenu(row, { clientX: 40, clientY: 20 });
  const menu = await screen.findByRole('menu', { name: 'More actions' });
  fireEvent.click(within(menu).getByRole('menuitem', { name: 'Open in focus' }));
  await screen.findByTestId('focus-screen');
}

const lensButton = () => document.querySelector<HTMLElement>('[data-rail-lens-btn]');
const lensMenu = () => document.querySelector<HTMLElement>('.app-rail-lens-menu');

// Focus and Habits sit under the rail's More group, shut by default.
beforeEach(() => { localStorage.setItem('app.rail.more', '1'); });

describe('the desktop\'s own Focus (F)', () => {
  it('uses a per-run duration, keeps the default, and opens the task in a drawer', async () => {
    const db = await localDb();
    await enableLogTime(db);
    render(<DesktopWork db={db} today={TODAY} online={false} />);
    await openInFocusFrom(6);
    fireEvent.click(screen.getByTestId('focus-open'));
    await waitFor(() => expect(document.querySelector('.piju-task-panel-box')).not.toBeNull());
    expect(screen.getByTestId('focus-screen')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    fireEvent.change(screen.getByTestId('focus-run-duration'), { target: { value: '4' } });
    expect(screen.getByTestId('focus-timer-start').getAttribute('aria-disabled')).toBe('true');
    fireEvent.change(screen.getByTestId('focus-run-duration'), { target: { value: '45' } });
    fireEvent.click(screen.getByTestId('focus-timer-start'));
    await waitFor(async () => expect((await readFocusRun(db))?.minutes).toBe(45));
    expect((await db.get<{ focus_minutes: number }>('select focus_minutes from focus_prefs'))?.focus_minutes).toBe(25);
    fireEvent.click(await screen.findByTestId('focus-timer-stop'));
    await waitFor(() => expect((screen.getByTestId('focus-run-duration') as HTMLInputElement).value).toBe('25'));
  });

  it('opens an inline drawer from Focus even when other tasks use detached windows', async () => {
    const db = await localDb();
    localStorage.setItem(DRAWER_PLACE_KEY, 'centre');
    const runtime = globalThis as { isTauri?: boolean };
    const wasNative = runtime.isTauri;
    runtime.isTauri = true;
    try {
      render(<DesktopWork db={db} today={TODAY} online={false} />);
      await openInFocusFrom(6);
      fireEvent.click(screen.getByTestId('focus-open'));
      await waitFor(() => expect(document.querySelector('.piju-task-panel-box')).not.toBeNull());
      expect(document.querySelector('.piju-task-panel-box--centre')).toBeNull();
      expect(screen.getByTestId('focus-screen')).toBeTruthy();
      expect(localStorage.getItem(DRAWER_PLACE_KEY)).toBe('centre');
    } finally { localStorage.removeItem(DRAWER_PLACE_KEY); runtime.isTauri = wasNative; }
  });

  it('can return to the exact card and description after going forward', async () => {
    const db = await localDb();
    await db.run("update tasks set description = 'Another task brief'");
    await db.run("update tasks set description = 'Running order brief' where id = 6");
    render(<DesktopWork db={db} today={TODAY} online={false} />);
    await openInFocusFrom(6);
    const title = screen.getByTestId('focus-title').textContent;
    expect(within(screen.getByTestId('focus-card')).getByText('Running order brief')).toBeTruthy();
    expect(screen.getByTestId('focus-previous').getAttribute('aria-disabled')).toBe('true');
    fireEvent.click(screen.getByTestId('focus-another'));
    await waitFor(() => expect(screen.getByTestId('focus-title').textContent).not.toBe(title));
    expect(within(screen.getByTestId('focus-card')).queryByText('Running order brief')).toBeNull();
    expect(within(screen.getByTestId('focus-card')).getByText('Another task brief')).toBeTruthy();
    fireEvent.click(screen.getByTestId('focus-previous'));
    await waitFor(() => expect(screen.getByTestId('focus-title').textContent).toBe(title));
    expect(within(screen.getByTestId('focus-card')).getByText('Running order brief')).toBeTruthy();
    expect(within(screen.getByTestId('focus-card')).queryByText('Another task brief')).toBeNull();
  });

  it('the rail row opens /focus and picks a task', async () => {
    const db = await localDb();
    render(<DesktopWork db={db} today={TODAY} online={false} />);
    fireEvent.click(screen.getByRole('button', { name: workLabels().focus }));
    await screen.findByTestId('focus-screen');
    // The GALA candidate due 2026-09-08 ("soon") outranks the STUDIO one
    // (undated) — `FocusPick`'s own DueBucket order, ported.
    expect(screen.getByTestId('focus-title').textContent).toBe('Draft the running order');
  });

  // Layout parity with the web: `.tasks-focus` (`styles.css`) is the reading
  // measure — `app.css`'s own `max-width: 40rem`, copied verbatim because
  // this sheet does not import app.css. Structural only: jsdom ignores
  // stylesheets, so this checks the class is on the surface, not the computed width.
  it('wears .tasks-focus, the web\'s reading-measure class, on the surface', async () => {
    const db = await localDb();
    render(<DesktopWork db={db} today={TODAY} online={false} />);
    fireEvent.click(screen.getByRole('button', { name: workLabels().focus }));
    const surface = await screen.findByTestId('focus-surface');
    expect(surface.classList.contains('tasks-focus')).toBe(true);
  });

  it('Done at 12 m 59 s files 12 minutes, floored', async () => {
    const db = await localDb();
    await enableLogTime(db);
    render(<DesktopWork db={db} today={TODAY} online={false} />);
    await openInFocusFrom(6);

    fireEvent.click(screen.getByTestId('focus-timer-start'));
    await screen.findByTestId('focus-timer-running');

    // 12 minutes 59 seconds in, without waiting for it: the run's own
    // deadline is arithmetic over a stored `started_at` (`focusRun.ts`'s own
    // docblock), never a count of ticks.
    await db.run('update focus_run set started_at = started_at - ?', [(12 * 60 + 59) * 1000]);

    fireEvent.click(screen.getByTestId('focus-done'));

    await waitFor(async () => {
      const filed = (await entries(db, GALA)).filter(entry => entry.type === 'task.log_time');
      expect(filed).toHaveLength(1);
      expect((filed[0]!.args as { minutes: number }).minutes).toBe(12);
    });
  });

  it('"Not now" keeps the named task, never swaps it for another candidate', async () => {
    const db = await localDb();
    // ⚠️ A CANDIDATE THAT OUTRANKS TASK 6 EVEN AFTER IT IS DEFERRED TO TODAY —
    // without one, deferring the sole other candidate (the undated STUDIO
    // task) can never lose to task 6 either way, and this test could not
    // distinguish "the name survived" from "the automatic pick landed on it
    // again anyway". Overdue beats every dated bucket, "today" included.
    await createTask(db, GALA, {
      spaceId: 10, title: 'Overdue and unrelated', due_date: '2026-09-01', assigned_to: 501,
      due_time: null, duration_minutes: null, priority: null,
    });

    render(<DesktopWork db={db} today={TODAY} online={false} />);
    // Named explicitly, even though it is not the automatic top pick.
    await openInFocusFrom(6);
    expect(screen.getByTestId('focus-title').textContent).toBe('Draft the running order');

    fireEvent.click(screen.getByTestId('focus-not-now'));
    fireEvent.click(await screen.findByTestId('focus-defer-today'));

    await waitFor(() => {
      expect(screen.getByTestId('focus-title').textContent).toBe('Draft the running order');
    });
  });

  it('an overdue candidate wins the automatic pick over "soon", with no run and nothing named', async () => {
    const db = await localDb();
    await createTask(db, GALA, {
      spaceId: 10, title: 'Overdue and unrelated', due_date: '2026-09-01', assigned_to: 501,
      due_time: null, duration_minutes: null, priority: null,
    });

    render(<DesktopWork db={db} today={TODAY} online={false} />);
    fireEvent.click(screen.getByRole('button', { name: workLabels().focus }));

    await waitFor(() => {
      expect(screen.getByTestId('focus-title').textContent).toBe('Overdue and unrelated');
    });
  });

  it('reopening during a run shows its own task, over a more overdue candidate', async () => {
    const db = await localDb();
    // A candidate that would otherwise win outright — overdue beats "soon" —
    // seeded through the real write so it is a schema-correct row.
    await createTask(db, GALA, {
      spaceId: 10, title: 'Overdue and unrelated', due_date: '2026-09-01', assigned_to: 501,
      due_time: null, duration_minutes: null, priority: null,
    });

    render(<DesktopWork db={db} today={TODAY} online={false} />);
    await openInFocusFrom(6);
    fireEvent.click(screen.getByTestId('focus-timer-start'));
    await screen.findByTestId('focus-timer-running');

    // Away, and back with no task named — `asked` resets on remount, but the run persists.
    fireEvent.click(screen.getByRole('button', { name: workLabels().home }));
    fireEvent.click(screen.getByRole('button', { name: workLabels().focus }));

    await waitFor(() => {
      expect(screen.getByTestId('focus-title').textContent).toBe('Draft the running order');
    });
  });

  it('a lens narrows the pick to its own workspace', async () => {
    const db = await localDb();
    render(<DesktopWork db={db} today={TODAY} online={false} />);
    fireEvent.click(screen.getByRole('button', { name: workLabels().focus }));
    expect(await screen.findByTestId('focus-title')).toHaveProperty('textContent', 'Draft the running order');

    fireEvent.click(lensButton()!);
    fireEvent.click(within(lensMenu()!).getByRole('link', { name: 'Studio' }));

    await waitFor(() => {
      expect(screen.getByTestId('focus-title').textContent).toBe('Sign off the seating plan');
    });

    // Parity with the web's Focus.tsx:649 — a lens narrows Focus too, and the
    // reader is told so the same way `/mine`/Home/Boards already do.
    expect(screen.getByRole('link', { name: surfaceLabels(desktopLocale()).lens.clear })).toBeTruthy();
  });

  it('a write in Focus pushes through onCommitted, waking sync — not just its own local re-read', async () => {
    const db = await localDb();
    const onCommitted = vi.fn();
    render(<DesktopWork db={db} today={TODAY} online={false} onCommitted={onCommitted} />);
    await openInFocusFrom(6);
    onCommitted.mockClear(); // the mount's own reconcile (D2) already called it once.

    fireEvent.click(screen.getByTestId('focus-timer-start'));
    await screen.findByTestId('focus-timer-running');

    await waitFor(() => expect(onCommitted).toHaveBeenCalled());
  });

  it('a run that ended while the reader was elsewhere is reconciled when the window regains focus', async () => {
    const db = await localDb();
    await enableLogTime(db);
    render(<DesktopWork db={db} today={TODAY} online={false} />);
    await openInFocusFrom(6);

    fireEvent.click(screen.getByTestId('focus-timer-start'));
    await screen.findByTestId('focus-timer-running');

    // Away — Focus's own 1 Hz reconcile stops the moment it unmounts.
    fireEvent.click(screen.getByRole('button', { name: workLabels().home }));

    // The run ended while the reader was on another screen entirely —
    // `focus_ends_at`/`break_ends_at` are stored, not derived from
    // `started_at` at read time (`schema.ts`'s own note on V20).
    await db.run('update focus_run set focus_ends_at = ?, break_ends_at = ?', [Date.now() - 6 * 60 * 1000, Date.now() - 1000]);

    window.dispatchEvent(new Event('focus'));

    await waitFor(async () => {
      const filed = (await entries(db, GALA)).filter((entry) => entry.type === 'task.log_time');
      expect(filed).toHaveLength(1);
    });
  });

  it('the break phase still updates the window title, not just the focus phase', async () => {
    const originalTitle = document.title;

    try {
      const db = await localDb();
      render(<DesktopWork db={db} today={TODAY} online={false} />);
      await openInFocusFrom(6);

      fireEvent.click(screen.getByTestId('focus-timer-start'));
      await screen.findByTestId('focus-timer-running');

      // ⚠️ `focus_ends_at`/`break_ends_at` ARE STORED, NOT DERIVED FROM
      // `started_at` AT READ TIME (`schema.ts`'s own note on V20) — moving
      // the deadlines themselves, not `started_at`, is what actually crosses
      // `phaseAt` into `'break'`.
      await db.run('update focus_run set focus_ends_at = ?, break_ends_at = ?', [Date.now() - 1000, Date.now() + 4 * 60 * 1000]);

      await waitFor(() => {
        expect(document.title).toMatch(/^\d{1,2}:\d{2}/);
        // Not immersed — a break is exactly when the reader is likely to have
        // switched away to check the title of another window.
        expect(document.body.classList.contains('tasks-focus-immersed')).toBe(false);
      }, { timeout: 3000 });
    } finally {
      document.title = originalTitle;
    }
  });

  it('the focus phase hides the rail and app bar behind body.tasks-focus-immersed; leaving clears it', async () => {
    const db = await localDb();
    render(<DesktopWork db={db} today={TODAY} online={false} />);
    await openInFocusFrom(6);

    expect(document.body.classList.contains('tasks-focus-immersed')).toBe(false);

    fireEvent.click(screen.getByTestId('focus-timer-start'));
    await screen.findByTestId('focus-timer-running');

    await waitFor(() => expect(document.body.classList.contains('tasks-focus-immersed')).toBe(true));

    fireEvent.click(screen.getByRole('button', { name: workLabels().home }));

    expect(document.body.classList.contains('tasks-focus-immersed')).toBe(false);
  });

  it('an attachment image in the brief draws for real (phase I)', async () => {
    setImageSource(async (tenantId, id) => `asset://localhost/${tenantId}/${id}`);
    try {
      const db = await localDb();
      await db.run('update tasks set description = ? where tenant_id = ? and id = ?', ['![hall](/attachments/5/preview)', GALA, 6]);
      render(<DesktopWork db={db} today={TODAY} online={false} />);
      await openInFocusFrom(6);
      const body = await screen.findByTestId('focus-description-body');
      const img = await waitFor(() => { const found = body.querySelector('img'); if (!found) throw new Error('no image yet'); return found; });
      await waitFor(() => expect(img.getAttribute('srcset')).toBe(`asset://localhost/${GALA}/5`));
      expect(img.getAttribute('src')).toBe('/attachments/5/preview');
    } finally {
      setImageSource(null);
    }
  });

  it('a checkbox in the brief ticks through the web\'s own RenderedProse', async () => {
    const db = await localDb();
    await db.run('update tasks set description = ? where tenant_id = ? and id = ?', ['- [ ] Pack the projector', GALA, 6]);

    render(<DesktopWork db={db} today={TODAY} online={false} />);
    await openInFocusFrom(6);

    const body = await screen.findByTestId('focus-description-body');
    const checkbox = body.querySelector<HTMLInputElement>('input[type="checkbox"]');

    expect(checkbox).toBeTruthy();
    expect(checkbox!.disabled).toBe(false);

    fireEvent.click(checkbox!);

    await waitFor(async () => {
      const row = await db.get<{ description: string }>('select description from tasks where tenant_id = ? and id = ?', [GALA, 6]);
      expect(row?.description).toMatch(/\[x\]/i);
    });
  });

  it('clicking the rail row while already on Focus goes back to the automatic pick', async () => {
    const db = await localDb();
    await createTask(db, GALA, {
      spaceId: 10, title: 'Overdue and unrelated', due_date: '2026-09-01', assigned_to: 501,
      due_time: null, duration_minutes: null, priority: null,
    });

    render(<DesktopWork db={db} today={TODAY} online={false} />);
    await openInFocusFrom(6);
    expect(screen.getByTestId('focus-title').textContent).toBe('Draft the running order');

    fireEvent.click(screen.getByRole('button', { name: workLabels().focus }));

    await waitFor(() => {
      expect(screen.getByTestId('focus-title').textContent).toBe('Overdue and unrelated');
    });
  });
});
