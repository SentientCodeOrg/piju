import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Db } from '@piju/core/store/db';
import { GALA, STUDIO, TODAY, world } from '@piju/core/view/__tests__/world';
import { SearchSlot, type SearchSlotSource } from '../SearchSlot';

const { quickAdd } = vi.hoisted(() => ({ quickAdd: vi.fn() }));
vi.mock('@piju/ui/components/app/quickAdd/quickAddState', async importOriginal => ({
  ...(await importOriginal<typeof import('@piju/ui/components/app/quickAdd/quickAddState')>()),
  openQuickAdd: quickAdd,
}));
// The palette words ship in the generated bundle; the real ones win once it is rebuilt.
vi.mock('@piju/ui/generated/search', async importOriginal => {
  const real = await importOriginal<typeof import('@piju/ui/generated/search')>();
  const words = {
    paletteGoTo: 'Go to', paletteDo: 'Do', paletteNewTask: 'New task', paletteNewNote: 'New note', paletteHome: 'Home',
    paletteMine: 'My tasks', palettePlan: 'Plan', paletteHeld: 'Snoozed & someday', paletteSettings: 'Settings', paletteTheme: 'Switch theme',
  };
  return { searchChrome: Object.fromEntries(Object.entries(real.searchChrome).map(([locale, one]) => [locale, { ...one, labels: { ...words, ...one.labels } }])) };
});

const opened: Db[] = [];
afterEach(async () => {
  cleanup();
  quickAdd.mockClear();
  await Promise.all(opened.splice(0).map(db => db.close()));
});

async function setup(over: Partial<SearchSlotSource> = {}) {
  const db = await world();
  opened.push(db);
  const onOpenTask = vi.fn();
  const onOpenNote = vi.fn();
  const onAdvanced = vi.fn();
  const source: SearchSlotSource = { db, today: TODAY, onOpenTask, onOpenNote, onAdvanced, ...over };
  const onClose = vi.fn();
  render(<SearchSlot open onClose={onClose} source={source} />);
  const field = await screen.findByRole('searchbox', { name: 'Search' });
  return { db, source, onOpenTask, onOpenNote, onAdvanced, onClose, field };
}

describe('SearchSlot', () => {
  it('finds and opens the space itself with its workspace identity', async () => {
    const onOpenSpace = vi.fn();
    const { field, db, onClose, onOpenTask } = await setup({ onOpenSpace });
    await db.run("update spaces set name = 'Navigation board' where tenant_id = ? and id = 10", [GALA]);
    fireEvent.change(field, { target: { value: 'navigation' } });
    fireEvent.click(await screen.findByText('Navigation board'));
    expect(onOpenSpace).toHaveBeenCalledWith({ tenantId: GALA, spaceId: 10 });
    expect(onOpenTask).not.toHaveBeenCalled();
    expect(onClose).toHaveBeenCalledOnce();
  });

  it('lists matching local tasks, notes and files as the term narrows', async () => {
    const { field } = await setup();

    fireEvent.change(field, { target: { value: 'side room' } });
    expect(await screen.findByText('Book the hall for the rehearsal')).toBeTruthy();

    fireEvent.change(field, { target: { value: 'doors' } });
    expect(await screen.findByText('Running order')).toBeTruthy();

    fireEvent.change(field, { target: { value: 'floor' } });
    expect(await screen.findByText('Floor plan.pdf')).toBeTruthy();
  });

  it('opens a task row locally, with no server route to follow', async () => {
    const { field, onOpenTask, onClose } = await setup();

    fireEvent.change(field, { target: { value: 'side room' } });
    fireEvent.click(await screen.findByText('Book the hall for the rehearsal'));

    expect(onOpenTask).toHaveBeenCalledWith({ tenantId: GALA, taskId: 3 });
    expect(onClose).toHaveBeenCalledOnce();
  });

  // H3: a note row used to leave the modal open behind the note it opened —
  // the one branch that fell through without the task branch's own `onClose()`.
  it('opens a note row locally, and closes the modal like a task row', async () => {
    const { field, onOpenNote, onClose } = await setup();

    fireEvent.change(field, { target: { value: 'doors' } });
    fireEvent.click(await screen.findByText('Running order'));

    expect(onOpenNote).toHaveBeenCalledWith({ tenantId: GALA, spaceId: 10, id: 700 });
    expect(onClose).toHaveBeenCalledOnce();
  });

  it('opens a file row at its parent task, and closes the modal like a task row', async () => {
    const { field, onOpenTask, onClose } = await setup();

    fireEvent.change(field, { target: { value: 'floor' } });
    fireEvent.click(await screen.findByText('Floor plan.pdf'));

    expect(onOpenTask).toHaveBeenCalledWith({ tenantId: GALA, taskId: 3 });
    expect(onClose).toHaveBeenCalledOnce();
  });

  it('carries the query and the assignee/space pills to the advanced page — one route state', async () => {
    const { field, onAdvanced } = await setup();

    fireEvent.change(field, { target: { value: 'seating' } });
    fireEvent.click(screen.getByRole('button', { name: /any space/i }));
    fireEvent.click(await screen.findByRole('button', { name: /Studio/ }));

    fireEvent.click(screen.getByRole('button', { name: /Advanced search/ }));

    await waitFor(() => expect(onAdvanced).toHaveBeenCalledOnce());
    const [state] = onAdvanced.mock.calls[0];
    expect(state).toMatchObject({ query: 'seating', find: 'tasks', spaceId: 20, assigneeId: null });
  });

  it('offers no bin — local search has no `/trash` route to send the ✕ empty state to', async () => {
    const { field } = await setup();

    fireEvent.change(field, { target: { value: 'nothing matches this at all' } });
    await screen.findByTestId('search-slot-overlay-hint-empty');

    expect(screen.queryByTestId('search-slot-overlay-bin')).toBeNull();
  });

  it('closes on Escape', async () => {
    const { onClose } = await setup();

    fireEvent.keyDown(document, { key: 'Escape' });

    expect(onClose).toHaveBeenCalledOnce();
  });

  // M8: Escape inside an open picker closes the picker only, the same rule
  // `resources/js/web/chrome/SearchOverlayHost.tsx`'s two Escape registrations state.
  it('closes only the open picker on Escape, leaving the modal up', async () => {
    const { onClose } = await setup();

    fireEvent.click(screen.getByRole('button', { name: /any space/i }));
    expect(await screen.findByTestId('search-slot-overlay-picker')).toBeTruthy();

    fireEvent.keyDown(document, { key: 'Escape' });

    expect(screen.queryByTestId('search-slot-overlay-picker')).toBeNull();
    expect(onClose).not.toHaveBeenCalled();

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledOnce();
  });

  // H4: focus + select the term field on open.
  it('focuses and selects the term field on open', async () => {
    const { field } = await setup();

    expect(document.activeElement).toBe(field);
  });

  // H4: focus moves into a picker's filter and back to the term when it closes.
  it('moves focus into a picker\'s filter, and back to the term when it closes', async () => {
    const { field } = await setup();

    fireEvent.click(screen.getByRole('button', { name: /any space/i }));
    const pickFilter = await screen.findByTestId('search-slot-overlay-pick-filter');
    expect(document.activeElement).toBe(pickFilter);

    fireEvent.click(await screen.findByTestId('search-slot-overlay-pick-back'));
    expect(document.activeElement).toBe(field);
  });

  // H4: the backdrop press closes the modal, same as `QuickAddSlot.tsx`'s own.
  it('closes on a backdrop press', async () => {
    const { onClose } = await setup();

    fireEvent.mouseDown(screen.getByTestId('search-slot'));

    expect(onClose).toHaveBeenCalledOnce();
  });

  // H4: restores focus to whatever opened it, on close.
  it('restores focus to the opener on close', async () => {
    const opener = document.createElement('button');
    document.body.appendChild(opener);
    opener.focus();

    const db = await world();
    opened.push(db);
    const onClose = vi.fn();
    const { rerender } = render(<SearchSlot open onClose={onClose} source={{ db, today: TODAY, onOpenTask: vi.fn(), onOpenNote: vi.fn(), onAdvanced: vi.fn() }} />);
    await screen.findByRole('searchbox', { name: 'Search' });

    rerender(<SearchSlot open={false} onClose={onClose} source={{ db, today: TODAY, onOpenTask: vi.fn(), onOpenNote: vi.fn(), onAdvanced: vi.fn() }} />);

    expect(document.activeElement).toBe(opener);
    opener.remove();
  });

  // L15: Font Awesome classes, never the emoji stand-ins `Mine.tsx` still
  // draws — matching the web overlay's own glyphs.
  it('draws Font Awesome glyphs, not emoji', async () => {
    await setup();

    const magnifier = document.querySelector('i.fa-magnifying-glass');
    expect(magnifier).toBeTruthy();
    expect(screen.queryByText('🔍')).toBeNull();
  });

  describe('the palette', () => {
    it('offers New task and only the Go to rows the shell wired', async () => {
      await setup({ go: { mine: vi.fn() } });

      expect(await screen.findByTestId('search-slot-overlay-palette-mine')).toBeTruthy();
      expect(screen.getByTestId('search-slot-overlay-palette-new-task')).toBeTruthy();
      expect(screen.queryByTestId('search-slot-overlay-palette-plan')).toBeNull();
      expect(screen.queryByTestId('search-slot-overlay-palette-theme')).toBeNull();
    });

    it('a Go to row closes the box and runs the shell\'s route change; Return runs the selected one', async () => {
      const mine = vi.fn();
      const plan = vi.fn();
      const { field, onClose } = await setup({ go: { mine, plan } });

      fireEvent.click(await screen.findByTestId('search-slot-overlay-palette-mine'));
      expect(mine).toHaveBeenCalledOnce();
      expect(onClose).toHaveBeenCalledOnce();

      fireEvent.change(field, { target: { value: 'plan' } });
      await waitFor(() => expect(screen.queryByTestId('search-slot-overlay-palette-mine')).toBeNull());
      fireEvent.keyDown(field, { key: 'Enter' });
      expect(plan).toHaveBeenCalledOnce();
    });

    it('New task closes the box and opens the quick-add engine', async () => {
      const { onClose } = await setup();
      fireEvent.click(await screen.findByTestId('search-slot-overlay-palette-new-task'));
      expect(onClose).toHaveBeenCalledOnce();
      await waitFor(() => expect(quickAdd).toHaveBeenCalledOnce());
    });

    it('a space whose name matches is a row ahead of the results, with no minimum length', async () => {
      const onOpenSpace = vi.fn();
      const { field, db } = await setup({ onOpenSpace });
      await db.run("update spaces set name = 'Navigation board' where tenant_id = ? and id = 10", [GALA]);
      fireEvent.change(field, { target: { value: 'n' } });
      fireEvent.click(await screen.findByText('Navigation board'));
      expect(onOpenSpace).toHaveBeenCalledWith({ tenantId: GALA, spaceId: 10 });
    });
  });
});
