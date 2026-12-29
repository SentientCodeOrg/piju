import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import type { Db } from '@piju/core/store/db';
import { world } from '@piju/core/view/__tests__/world';
import { DesktopWork } from '../DesktopWork';
import { listFirst } from '../../views/__tests__/fixture';

const opened: Db[] = [];
afterEach(async () => {
  cleanup();
  await Promise.all(opened.splice(0).map((db) => db.close()));
});

// B0a: a queued command bumps `revision`/`localRevision`, which used to
// change `DesktopWork`'s `key` and unmount `Mine` entirely while the fresh
// read caught up — throwing away any half-typed cell, open picker or scroll
// position on the WHOLE list, not just the row that changed. These are
// behavioural, DOM-identity checks: reference equality survives only if the
// `Mine` subtree was never torn down and rebuilt.
describe('DesktopWork — My Tasks survives a queued command', () => {
  it('keeps the toolbar\'s own DOM node across a queued write, and the write actually lands', async () => {
    const db = await world();
    await listFirst(db);
    opened.push(db);
    render(<DesktopWork db={db} today="2026-09-05" online={false} />);

    fireEvent.click(screen.getByRole('button', { name: 'My tasks' }));

    // world()'s only ME-assigned task is 6 ("Draft the running order") — its
    // tick queues task.complete. The toolbar, untouched by that write, proves
    // the surrounding tree, not only the clicked row, survives the revision
    // bump `command()` triggers.
    const untouchedControl = await waitFor(() => {
      const node = document.querySelector('[data-testid="mine-toolbar"]');
      if (!node) throw new Error('toolbar not yet rendered');
      return node;
    });

    const toggledRow = screen.getByTestId('mine-row-row-6');
    expect(within(toggledRow).getByDisplayValue('Draft the running order')).toBeTruthy();
    const tick = within(toggledRow).getByRole('checkbox', { name: 'Mark complete' });
    expect(tick.getAttribute('aria-checked')).toBe('false');

    fireEvent.click(tick);

    // Wait for the write to be admitted (localRevision bumps synchronously
    // inside `command()`, which changes `key` and, pre-fix, unmounted `Mine`
    // until the next `readLocal` resolved). Done flips the tick's own label
    // from "Mark complete" to "Mark incomplete", so re-find it by its test id.
    await waitFor(() => expect(screen.getByTestId('mine-row-checkbox-6').getAttribute('aria-checked')).toBe('true'));

    // The toolbar node is the SAME element instance — proof `Mine` was never
    // torn down and rebuilt by the write, only re-rendered in place.
    const stillThere = document.querySelector('[data-testid="mine-toolbar"]');
    expect(stillThere).toBe(untouchedControl);
    expect(stillThere?.isConnected).toBe(true);
  });

  it('never draws the kept list on coming back: leaving and returning before the new read lands shows no stale row', async () => {
    const db = await world();
    await listFirst(db);
    opened.push(db);
    render(<DesktopWork db={db} today="2026-09-05" online={false} />);

    fireEvent.click(screen.getByRole('button', { name: 'My tasks' }));
    await waitFor(() => expect(screen.getByTestId('mine-row-row-6')).toBeTruthy());

    fireEvent.click(screen.getByRole('button', { name: 'Home' }));
    await waitFor(() => expect(screen.queryByTestId('mine-row-row-6')).toBeNull());
    // While away, the row changes under the same route: renamed, and its id
    // gone — what a create settling to its server id does.
    await db.run("update tasks set id = 66, title = 'Renamed while away' where id = 6");
    await db.run('update links set task_id = 66 where task_id = 6');

    // Back, the SAME route: the kept data would match it. Before the fresh
    // read resolves, nothing from before may be drawn — no old title, no old id.
    fireEvent.click(screen.getByRole('button', { name: 'My tasks' }));
    expect(screen.queryByDisplayValue('Draft the running order')).toBeNull();
    expect(screen.queryByTestId('mine-row-row-6')).toBeNull();

    expect(await screen.findByTestId('mine-row-row-66')).toBeTruthy();
    expect(screen.getByDisplayValue('Renamed while away')).toBeTruthy();
    expect(screen.queryByTestId('mine-row-row-6')).toBeNull();
  });
});

// Every screen, not only My Tasks: a sync bumps `revision`, and Home used to
// fall out of the kept-last key — each pull unmounted it, losing its folds,
// scroll and dialogs, which read as the page reloading every few seconds.
describe('DesktopWork — Home survives a sync', () => {
  it('keeps Home\'s own DOM across a revision bump', async () => {
    const db = await world();
    await listFirst(db);
    opened.push(db);
    const { rerender } = render(<DesktopWork db={db} today="2026-09-05" online={false} revision={0} />);
    fireEvent.click(screen.getByRole('button', { name: 'Home' }));
    const before = await waitFor(() => {
      const node = document.querySelector('[data-testid^="home-"]');
      if (!node) throw new Error('home not yet rendered');
      return node;
    });

    rerender(<DesktopWork db={db} today="2026-09-05" online={false} revision={1} />);
    expect(screen.queryByText('Reading saved tasks…')).toBeNull();
    await new Promise(resolve => setTimeout(resolve, 50));
    expect(document.querySelector('[data-testid^="home-"]')).toBe(before);
    expect(before.isConnected).toBe(true);
  });
});
