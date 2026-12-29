import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { createSavedView } from '@piju/core/actions/write';
import { GALA, ME } from '@piju/core/view/__tests__/world';
import { entries } from '@piju/core/store/queue';
import { presetsFor } from '@piju/core/view/presets';
import { readViewState, writeViewState } from '@piju/core/view/mine';
import { DesktopSavedViews, type SavedViewPlace } from '../DesktopSavedViews';
import { localDb } from './fixture';

const mine: SavedViewPlace = {
  kind: 'mine', view: 'list', mode: null, scope: 'all', narrow: {}, sorts: [], group: 'section', filter: null, me: ME,
};

it('opens only My Tasks views and queues a new one', async () => {
  const db = await localDb();
  await createSavedView(db, { name: 'Mine only', view: 'list', scope: 'all', state: 'due=week' });
  await createSavedView(db, { name: 'Space only', view: 'list', scope: null, spaceId: 10, state: 'done=hide' });
  const apply = vi.fn();
  const changed = vi.fn();
  render(<DesktopSavedViews db={db} place={mine} revision={0} locked={false} openDefault={false} locale="en"
    icon={glyph => <i className={glyph} />} onApply={apply} onChanged={changed} />);
  fireEvent.click(screen.getByTestId('desktop-saved-views-trigger'));
  await screen.findByText('Mine only');
  expect(screen.queryByText('Space only')).toBeNull();
  fireEvent.click(screen.getByText('Mine only'));
  expect(apply).toHaveBeenCalledWith(expect.objectContaining({ name: 'Mine only', state: 'due=week' }));
  if (!screen.queryByTestId('desktop-saved-views-add-name')) fireEvent.click(screen.getByTestId('desktop-saved-views-trigger'));
  fireEvent.change(screen.getByTestId('desktop-saved-views-add-name'), { target: { value: 'Fresh view' } });
  fireEvent.click(screen.getByTestId('desktop-saved-views-add-go'));
  await waitFor(() => expect(changed).toHaveBeenCalled());
  expect((await entries(db)).at(-1)?.type).toBe('view.create');
});

it('opens a space view without showing My Tasks views', async () => {
  const db = await localDb();
  await createSavedView(db, { name: 'Mine only', view: 'list', scope: 'all', state: 'due=week' });
  await createSavedView(db, { name: 'Space only', view: 'board', scope: null, spaceId: 10, state: 'done=hide' });
  const apply = vi.fn();
  render(<DesktopSavedViews db={db} place={{ ...mine, kind: 'board', tenantId: GALA, spaceId: 10 }}
    revision={0} locked={false} openDefault={false} locale="en" icon={glyph => <i className={glyph} />}
    onApply={apply} onChanged={vi.fn()} />);
  fireEvent.click(screen.getByTestId('desktop-saved-views-trigger'));
  await screen.findByText('Space only');
  expect(screen.queryByText('Mine only')).toBeNull();
  expect(screen.getByTestId('desktop-saved-views-preset-mine')).toBeTruthy();
  fireEvent.click(screen.getByText('Space only'));
  expect(apply).toHaveBeenCalledWith(expect.objectContaining({ name: 'Space only', view: 'board', state: 'done=hide' }));
});

it('opens a saved default once on a fresh visit', async () => {
  const db = await localDb();
  await createSavedView(db, { name: 'Start here', view: 'board', scope: 'all', state: 'done=hide', isDefault: true });
  const apply = vi.fn();
  const props = { db, place: mine, locked: false, openDefault: true, locale: 'en',
    icon: (glyph: string) => <i className={glyph} />, onApply: apply, onChanged: vi.fn() };
  const shown = render(<DesktopSavedViews {...props} revision={0} />);
  await waitFor(() => expect(apply).toHaveBeenCalledWith(expect.objectContaining({ name: 'Start here' })));
  shown.rerender(<DesktopSavedViews {...props} revision={1} />);
  await waitFor(() => expect(apply).toHaveBeenCalledTimes(1));
});

it('offers core\'s smart lists for the screen: Mine\'s on My tasks, a board\'s on a board', async () => {
  const db = await localDb();
  const props = { db, locked: false, openDefault: false, locale: 'en', icon: (glyph: string) => <i className={glyph} />, onApply: vi.fn(), onChanged: vi.fn(), revision: 0 };
  const shown = render(<DesktopSavedViews {...props} place={mine} />);
  fireEvent.click(screen.getByTestId('desktop-saved-views-trigger'));
  await waitFor(() => expect(screen.getByTestId('desktop-saved-views-preset-pinned')).toBeTruthy());
  expect([...document.querySelectorAll('[data-saved-preset]')].map(node => node.getAttribute('data-saved-preset'))).toEqual(presetsFor('mine').map(one => one.key));
  expect(screen.getByText('Snoozed & someday')).toBeTruthy();
  expect(screen.queryByText('Waiting on others')).toBeNull();
  shown.unmount();

  render(<DesktopSavedViews {...props} place={{ ...mine, kind: 'board', tenantId: GALA, spaceId: 10 }} />);
  fireEvent.click(screen.getByTestId('desktop-saved-views-trigger'));
  await waitFor(() => expect(screen.getByTestId('desktop-saved-views-preset-waiting')).toBeTruthy());
  expect([...document.querySelectorAll('[data-saved-preset]')].map(node => node.getAttribute('data-saved-preset'))).toEqual(presetsFor('board').map(one => one.key));
  expect(screen.queryByText('Snoozed & someday')).toBeNull();
});

it('applies a smart list\'s state as written: pinned and held set their narrow, Others names the reader', async () => {
  const db = await localDb();
  const apply = vi.fn();
  render(<DesktopSavedViews db={db} place={mine} revision={0} locked={false} openDefault={false} locale="en"
    icon={glyph => <i className={glyph} />} onApply={apply} onChanged={vi.fn()} />);
  fireEvent.click(screen.getByTestId('desktop-saved-views-trigger'));
  fireEvent.click(await screen.findByText('Pinned'));
  expect(readViewState(apply.mock.calls[0][0].state, ME).narrow).toMatchObject({ pinned: true });
  fireEvent.click(screen.getByText('Snoozed & someday'));
  expect(readViewState(apply.mock.calls[1][0].state, ME).narrow).toMatchObject({ held: true });
});

it('every smart list is the canonical form of its own state, so the picker can tell which one is on', () => {
  for (const preset of [...presetsFor('mine'), ...presetsFor('board')]) {
    const read = readViewState(preset.state, ME);
    expect(writeViewState({ sort: read.sort, group: read.group, narrow: read.narrow, filter: read.filter }, ME)).toBe(preset.state);
  }
});
