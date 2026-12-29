/**
 * T of dev-docs/2026-09-24-desktop-focus-plan-habits-stats-activity.md: the
 * desktop's own bin, self-fetching online and able to undo an unsent delete offline.
 */
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { WireRequest, WireResponse } from '@piju/core/wire/types';
import { deleteTask } from '@piju/core/actions/write';
import { GALA } from '@piju/core/view/__tests__/world';
import { flash } from '../../chrome/FlashHost';
import { askConfirm } from '../../../../../resources/js/web/chrome/confirmStore';
import { Trash } from '../Trash';
import { workLabels } from '../../screens/workLabels';
import { localDb } from './fixture';

vi.mock('../../chrome/FlashHost', async (original) => ({
  ...(await original<typeof import('../../chrome/FlashHost')>()),
  flash: vi.fn(),
}));
vi.mock('../../../../../resources/js/web/chrome/confirmStore', () => ({ askConfirm: vi.fn() }));

beforeEach(() => {
  vi.mocked(flash).mockClear();
  vi.mocked(askConfirm).mockReset();
});

const item = (over: Partial<{ id: number; title: string; days_left: number | null; viewer_can_restore: boolean }> = {}) => ({
  id: over.id ?? 1,
  title: over.title ?? 'Book the venue',
  space_name: 'Gala',
  subtask_count: 0,
  deleted_by: null,
  deleted_by_you: true,
  days_left: over.days_left ?? 6,
  viewer_can_restore: over.viewer_can_restore ?? true,
});

/** The bulk bar's own buttons, scoped away from the identically-labelled row ones — the web test's own idiom. */
function bulkBar(): ReturnType<typeof within> {
  return within(screen.getByTestId('trash-bulk-bar'));
}

/** The masthead's count chip, by its whole text — drawn into an `#app-bar-page` the test renders. */
const chip = (text: string) => screen.getByText((_, el) => el?.tagName === 'SPAN' && el.textContent === text);

describe('the desktop\'s own bin (T)', () => {
  it('restores an unsent local delete without a connection', async () => {
    const db = await localDb();
    const task = await db.get<{ id: number; title: string }>('select id, title from tasks where tenant_id = ? order by id limit 1', [GALA]);
    expect(task).not.toBeNull();
    await deleteTask(db, GALA, task!.id);
    const onChanged = vi.fn();
    render(<Trash db={db} online={false} labels={workLabels()} onChanged={onChanged} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Restore' }));
    await waitFor(() => expect(onChanged).toHaveBeenCalled());
    expect(await db.get('select id from tasks where tenant_id = ? and id = ?', [GALA, task!.id])).toBeTruthy();
  });

  it('draws no rows offline, only the shared note', async () => {
    const db = await localDb();
    render(<Trash db={db} online={false} labels={workLabels()} />);

    expect((await screen.findByTestId('trash-offline')).textContent).toBe('Needs a connection');
    expect(screen.queryByLabelText(/^Select /)).toBeNull();
  });

  it('a bulk restore reports the tally sentence', async () => {
    const db = await localDb();
    let posted: WireRequest | null = null;
    const transport = async (request: WireRequest): Promise<WireResponse> => {
      if (request.method === 'GET') {
        return {
          status: 200, headers: {},
          body: { items: [item({ id: 1, title: 'Book the venue' }), item({ id: 2, title: 'Print the menus' })], term: null, retentionDays: 90, maxSearch: 100 },
        };
      }
      posted = request;
      return { status: 200, headers: {}, body: { success: true, restored: 2, skipped: 0, reason: null } };
    };

    render(<><div id="app-bar-page" /><Trash db={db} online transport={transport} labels={workLabels()} onChanged={vi.fn()} /></>);

    fireEvent.click(await screen.findByLabelText('Select Book the venue'));
    expect(chip('2 tasks')).toBeTruthy();
    fireEvent.click(screen.getByLabelText('Select Print the menus'));
    fireEvent.click(bulkBar().getByText('Restore'));

    await waitFor(() => expect(flash).toHaveBeenCalled());
    expect(flash).toHaveBeenCalledWith('2 restored.', 'success');
    expect(posted).not.toBeNull();
    expect((posted as unknown as WireRequest).path).toBe('/api/v1/trash/bulk');
  });

  it('a refused bulk purge keeps the selection', async () => {
    const db = await localDb();
    vi.mocked(askConfirm).mockReturnValue(Promise.resolve(true));
    const transport = async (request: WireRequest): Promise<WireResponse> => {
      if (request.method === 'GET') {
        return { status: 200, headers: {}, body: { items: [item({ id: 1, title: 'Book the venue' })], term: null, retentionDays: 90, maxSearch: 100 } };
      }
      return { status: 200, headers: {}, body: { success: true, purged: 0, skipped: 1, reason: 'Two boards refused.' } };
    };

    render(<Trash db={db} online transport={transport} labels={workLabels()} onChanged={vi.fn()} />);

    fireEvent.click(await screen.findByLabelText('Select Book the venue'));
    fireEvent.click(bulkBar().getByText('Delete permanently'));

    await waitFor(() => expect(askConfirm).toHaveBeenCalled());
    await waitFor(() => expect(flash).toHaveBeenCalledWith('Two boards refused.', 'danger'));

    // Still ticked — a refusal must not take the reader's aim away.
    expect(screen.getByLabelText('Select Book the venue').getAttribute('aria-checked')).toBe('true');
  });

  /**
   * H1 of the review: searching (or clearing a search) reads a DIFFERENT
   * list than the one the reader ticked rows on. A selection carried across
   * that narrow let a bulk purge reach ids the reader could no longer see —
   * a row hidden by the search term, bulk-purged along with the visible ones.
   */
  it('H1: a search clears the selection, and clearing the search does too', async () => {
    const db = await localDb();
    const transport = async (request: WireRequest): Promise<WireResponse> => {
      if (request.method === 'GET') {
        const q = new URLSearchParams(request.path.split('?')[1] ?? '').get('q');
        return {
          status: 200, headers: {},
          body: { items: [item({ id: 1, title: 'Book the venue' }), item({ id: 2, title: 'Print the menus' })], term: q, retentionDays: 90, maxSearch: 100 },
        };
      }
      return { status: 200, headers: {}, body: { success: true, purged: 1 } };
    };

    render(<Trash db={db} online transport={transport} labels={workLabels()} onChanged={vi.fn()} />);

    fireEvent.click(await screen.findByLabelText('Select Print the menus'));
    expect(screen.getByTestId('trash-bulk-bar')).toBeTruthy();

    fireEvent.change(screen.getByPlaceholderText('Search the bin'), { target: { value: 'venue' } });
    fireEvent.click(screen.getByText('Search'));

    expect(screen.queryByTestId('trash-bulk-bar')).toBeNull();

    // Selecting again, then clearing the search, clears it just the same.
    fireEvent.click(await screen.findByLabelText('Select Book the venue'));
    expect(screen.getByTestId('trash-bulk-bar')).toBeTruthy();
    fireEvent.click(screen.getByLabelText('Clear the search'));
    expect(screen.queryByTestId('trash-bulk-bar')).toBeNull();
  });

  it('lists notes (kinds asked for) and restores one through its own route', async () => {
    const db = await localDb();
    const asked: WireRequest[] = [];
    const transport = async (request: WireRequest): Promise<WireResponse> => {
      asked.push(request);
      if (request.method === 'GET') {
        return { status: 200, headers: {}, body: { items: [{ ...item({ id: 5, title: 'Rota' }), kind: 'note' }], term: null, retentionDays: 90, maxSearch: 100 } };
      }
      return { status: 200, headers: {}, body: { success: true } };
    };

    render(<><div id="app-bar-page" /><Trash db={db} online transport={transport} labels={workLabels()} onChanged={vi.fn()} /></>);

    await screen.findByText('Rota');
    expect(asked[0].path).toBe('/api/v1/trash?kinds=task,note');
    // G4: a bin holding notes counts items, not tasks.
    expect(chip('1 item')).toBeTruthy();
    expect(screen.getByText('Note')).toBeTruthy();

    fireEvent.click(screen.getByLabelText('Restore'));

    await waitFor(() => expect(asked.some((one) => one.path === '/api/v1/notes/5/restore')).toBe(true));
    expect(flash).toHaveBeenCalledWith('Note restored.');
  });

  it('opens filtered to notes, asks for exactly that kind, and Empty names it only', async () => {
    const db = await localDb();
    vi.mocked(askConfirm).mockReturnValue(Promise.resolve(true));
    const asked: WireRequest[] = [];
    const transport = async (request: WireRequest): Promise<WireResponse> => {
      asked.push(request);
      if (request.method === 'GET') {
        return { status: 200, headers: {}, body: { items: [{ ...item({ id: 5, title: 'Rota' }), kind: 'note' }], term: null, retentionDays: 90, maxSearch: 100 } };
      }
      return { status: 200, headers: {}, body: { success: true, purged: 1 } };
    };

    render(<><div id="app-bar-page" /><div id="app-bar-page-actions" /><Trash initialKind="note" db={db} online transport={transport} labels={workLabels()} onChanged={vi.fn()} /></>);

    await screen.findByText('Rota');
    expect(asked[0].path).toBe('/api/v1/trash?kinds=note');
    expect(chip('1 note')).toBeTruthy();

    fireEvent.click(screen.getByText('Empty the trash'));
    await waitFor(() => expect(asked.some((one) => one.method === 'POST')).toBe(true));
    expect(asked.find((one) => one.method === 'POST')!.body).toMatchObject({ kinds: ['note'] });

    fireEvent.click(screen.getByTestId('trash-kind-task'));
    await waitFor(() => expect(asked.at(-1)!.path).toBe('/api/v1/trash?kinds=task'));
  });
});
