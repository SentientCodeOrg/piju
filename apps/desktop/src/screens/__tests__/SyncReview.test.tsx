import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Db } from '@piju/core/store/db';
import { readMark, writeMark } from '@piju/core/store/store';
import { buried } from '@piju/core/store/queue';
import { GALA, world } from '@piju/core/view/__tests__/world';

import { QUICK_ADD_HELD_FILES_MARK, useLostQuickAddFiles } from '../../chrome/quickAddPort';
import { SyncReview } from '../SyncReview';

/** `App.tsx`'s own wiring: the hook reads the mark once, the strip names it. */
function Launched({ db }: { db: Db }) {
  return <SyncReview state={{ kind: 'idle', mutationsLocked: false }} onRefresh={vi.fn()} lostFiles={useLostQuickAddFiles(db)} />;
}

describe('SyncReview', () => {
  afterEach(cleanup);

  it('offers browser sign-in and sign-out while a credential is parked', () => {
    // Showing ordinary sync controls here would invite another mutation with a
    // credential the server has already refused.
    const onSignIn = vi.fn();
    const onSignOut = vi.fn();

    render(
      <SyncReview
        state={{ kind: 'parked', mutationsLocked: true }}
        onRefresh={vi.fn()}
        onSignIn={onSignIn}
        onSignOut={onSignOut}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Sign in in your browser' }));
    fireEvent.click(screen.getByRole('button', { name: 'Sign out' }));

    expect(onSignIn).toHaveBeenCalledWith();
    expect(onSignOut).toHaveBeenCalledWith();
    expect(screen.queryByRole('button', { name: 'Sync now' })).toBeNull();
  });

  it('keeps command and server detail out of the review while preserving the recovery fact', () => {
    // Rendering the durable queue's args or server message could put an
    // accidental credential into React; the reader only needs the action and
    // why it now needs review.
    render(
      <SyncReview
        state={{
          kind: 'review',
          mutationsLocked: false,
          commands: [{ id: 1, type: 'task.update', reason: 'refused' }],
        }}
        onRefresh={vi.fn()}
      />,
    );

    expect(screen.getByRole('heading', { name: 'Sync review' })).toBeTruthy();
    expect(screen.getByText('A change didn’t save — The server refused it.')).toBeTruthy();
    expect(screen.queryByText(/task\.update/)).toBeNull();
    expect(screen.queryByText(/never-render-this/)).toBeNull();
  });

  it('names the files a quit left behind once, then forgets them', async () => {
    const db = await world();
    await writeMark(db, QUICK_ADD_HELD_FILES_MARK, JSON.stringify(['a.pdf', 'b.png']));

    const first = render(<Launched db={db} />);
    await waitFor(() => expect(screen.getByRole('status').textContent).toContain('a.pdf, b.png'));
    await waitFor(async () => expect(await readMark(db, QUICK_ADD_HELD_FILES_MARK)).toBe(''));
    first.unmount();

    // The next launch has nothing to say.
    render(<Launched db={db} />);
    await new Promise((wake) => setTimeout(wake, 30));
    expect(screen.queryByRole('status')).toBeNull();
    await db.close();
  });

  it('lets the lost-files notice be dismissed, matching the screen\'s other notices', () => {
    render(
      <SyncReview
        state={{ kind: 'idle', mutationsLocked: false }}
        onRefresh={vi.fn()}
        lostFiles={['a.pdf']}
      />,
    );

    expect(screen.getByRole('status').textContent).toContain('a.pdf');
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }));
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('names why a refused change did not save, folds repeats into one line, and leaves them', async () => {
    const db = await world();
    const bury = (seq: number, args: string, message: string) => db.run(
      `insert into dead (tenant_id, seq, type, args, target_task_id, reason, code, message, http_status, detail, at)
       values (?,?,?,?,?,?,?,?,?,?,?)`,
      [GALA, seq, 'space.pin', args, null, 'refused', 'rule_violation', message, 422, null, 1],
    );
    await bury(1, '{"space_id":72,"pinned":true}', 'The sidebar holds 12 spaces. Unpin one to add another.');
    await bury(2, '{"space_id":72,"pinned":true}', 'The sidebar holds 12 spaces. Unpin one to add another.');
    await bury(3, '{"space_id":73,"pinned":true}', 'Something else.');
    const onRefresh = vi.fn();
    const commands = (await buried(db)).map(({ id, type, reason }) => ({ id, type, reason }));

    render(<SyncReview state={{ kind: 'review', mutationsLocked: false, commands }} onRefresh={onRefresh} db={db} today="2026-09-05" />);

    await waitFor(() => expect(screen.getAllByText('The sidebar holds 12 spaces. Unpin one to add another.')).toHaveLength(1));
    expect(screen.getByText('×2', { exact: false })).toBeTruthy();
    fireEvent.click(screen.getAllByRole('button', { name: 'Leave it' })[0]);
    await waitFor(async () => expect(await buried(db)).toHaveLength(1));
    expect(onRefresh).toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Leave them all' }));
    await waitFor(async () => expect(await buried(db)).toHaveLength(0));
    await db.close();
  });

  it('a refused profile.preferences row says the preferences did not save; a refused task command keeps the generic heading', async () => {
    const db = await world();
    const bury = (seq: number, type: string, args: string) => db.run(
      `insert into dead (tenant_id, seq, type, args, target_task_id, reason, code, message, http_status, detail, at)
       values (?,?,?,?,?,?,?,?,?,?,?)`,
      [GALA, seq, type, args, null, 'refused', 'invalid_args', 'The language is not available.', 422, null, 1],
    );
    await bury(1, 'profile.preferences', '{"language":"xx"}');
    const commands = (await buried(db)).map(({ id, type, reason }) => ({ id, type, reason }));
    const view = render(<SyncReview state={{ kind: 'review', mutationsLocked: false, commands }} onRefresh={vi.fn()} db={db} today="2026-09-05" />);

    expect(await screen.findByText('Your language and region settings didn’t save')).toBeTruthy();
    expect(screen.queryByText('A change didn’t save')).toBeNull();
    expect(screen.getByText('The language is not available.')).toBeTruthy();
    view.unmount();

    await db.run('delete from dead');
    await bury(2, 'task.update', '{"note":1}');
    const other = (await buried(db)).map(({ id, type, reason }) => ({ id, type, reason }));
    render(<SyncReview state={{ kind: 'review', mutationsLocked: false, commands: other }} onRefresh={vi.fn()} db={db} today="2026-09-05" />);
    expect(await screen.findByText('A change didn’t save')).toBeTruthy();
    expect(screen.queryByText('Your language and region settings didn’t save')).toBeNull();
    await db.close();
  });
});
