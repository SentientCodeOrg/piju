import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import type { Db } from '@piju/core/store/db';
import { claim, settle } from '@piju/core/store/queue';
import { world, GALA } from '@piju/core/view/__tests__/world';
import { readQuickAdd } from '@piju/ui/components/app/quickAdd/quickAddState';
import { DesktopWork } from '../DesktopWork';
import '../../__tests__/wholeScreen';

/** The drawer's title — a box now that unknown rights read as editable, a heading where a role says no. */
const titleIs = (name: string) => waitFor(() => {
  const node = screen.getByTestId('task-detail-title');
  expect(node instanceof HTMLTextAreaElement || node instanceof HTMLInputElement ? node.value : node.textContent).toBe(name);
});

const opened: Db[] = [];
afterEach(async () => {
  cleanup();
  await Promise.all(opened.splice(0).map((db) => db.close()));
});

describe('DesktopWork — quick add', () => {
  it('"Open it" still opens a quick-add task after a sync has adopted its server id', async () => {
    const db = await world();
    opened.push(db);
    render(<DesktopWork db={db} today="2026-09-05" online={false} />);

    fireEvent.click(await screen.findByRole('button', { name: 'Add task' }));
    const field = await waitFor(() => {
      const found = screen.getByTestId('piju-quick-add').querySelector<HTMLInputElement>('input[aria-label="Add a task"]');
      if (!found) throw new Error('not yet');
      return found;
    });
    fireEvent.change(field, { target: { value: 'Order the name badges' } });
    fireEvent.keyDown(field, { key: 'Enter' });
    await waitFor(() => expect(readQuickAdd().status?.open).toBeTruthy());

    // The sync lands between the save and the press: the row is renamed from
    // its local id to the server's, so a lookup by the local id finds nothing.
    const batch = (await claim(db, { tenantId: GALA }))!;
    await settle(db, batch, {
      verdict: 'applied',
      replayed: false,
      results: batch.commands.map((command) => ({ id: command.id, type: command.type, status: 'ok' as const, data: {} })),
      minted: new Map([[batch.commands[0].temp_id!, 9001]]),
    });

    act(() => readQuickAdd().status!.open!.onPress());

    await titleIs('Order the name badges');
  });

  // The desktop used to draw a SECOND add-task control of its own in the app
  // bar (`chrome/AppBar.tsx`'s old `.app-bar-add`), beside the web's masthead
  // button every page already renders — two ways to do the one thing. Now the
  // app bar draws none, and My Tasks' own masthead (`MineMastActions`) draws
  // exactly one.
  it('draws exactly one add-task button, on My Tasks\' own masthead — none of the app bar\'s own', async () => {
    const db = await world();
    opened.push(db);
    render(<DesktopWork db={db} today="2026-09-05" online={false} />);

    fireEvent.click(screen.getByRole('button', { name: 'My tasks' }));
    await waitFor(() => expect(screen.getByTestId('mine-toolbar')).toBeTruthy());

    // The dead app-bar control is gone outright, not merely relabelled.
    expect(document.querySelector('.app-bar-add')).toBeNull();

    // `AppBarPage` portals My Tasks' masthead into the app bar's own DOM, so
    // the one true add-task button lives inside `.app-bar` too — the point
    // is there is only ONE across the whole page, and it is that masthead's.
    const button = screen.getByRole('button', { name: /add.*task/i });
    expect(button.getAttribute('data-testid')).toBe('mine-mast-quick-add');
  });
});
