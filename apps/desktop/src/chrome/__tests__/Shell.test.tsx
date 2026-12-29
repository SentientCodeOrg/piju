import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import type { Db } from '@piju/core/store/db';
import { world } from '@piju/core/view/__tests__/world';
import { closeQuickAdd, readQuickAdd } from '@piju/ui/components/app/quickAdd/quickAddState';
import { createTaskActions } from '../../actions/commands';
import type { DesktopQuickAddContext } from '../quickAddPort';
import { Shell } from '../Shell';
import { askPrompt } from '../../../../../resources/js/web/chrome/promptStore';
import { LostFilesNotice } from '../../screens/SyncReview';
import { installTooltips } from '../../../../../resources/js/web/tooltip';
import mainSource from '../../main.tsx?raw';
import type { DesktopChrome } from '../types';
import { chromeFixture } from '../../../../../resources/js/web/chrome/__tests__/fixture';

// The native menu carries no state of its own (`src-tauri/src/lib.rs`'s
// `menu_event_channel`) — this stands in for it, the same double `AppUpdater
// .test.tsx` already uses for `menu://about` and friends.
const { handlers } = vi.hoisted(() => ({ handlers: new Map<string, Set<() => void>>() }));
vi.mock('@tauri-apps/api/event', () => ({
  // A sign-out closes the quick window (`quickRelay.ts`).
  emitTo: async () => {},
  listen: async (name: string, callback: () => void) => {
    const set = handlers.get(name) ?? new Set<() => void>();
    set.add(callback);
    handlers.set(name, set);
    return () => { set.delete(callback); };
  },
}));
function emitMenu(name: 'new-task' | 'find') {
  handlers.get(`menu://${name}`)?.forEach(callback => callback());
}

function chrome(partial: Partial<DesktopChrome> = {}): DesktopChrome {
  return {
    brandLabel: 'PiJu',
    brandWide: '/logo.svg',
    destinations: [
      { key: 'home', label: 'Home', icon: 'fas fa-house', onSelect: vi.fn() },
      { key: 'mine', label: 'My Tasks', icon: 'fas fa-user', onSelect: vi.fn() },
    ],
    pins: [],
    lens: null,
    pinnedLabel: 'Pinned',
    pinnedEmpty: 'No pins',
    expandLabel: 'Expand',
    collapseLabel: 'Collapse',
    lit: 'home',
    litPin: null,
    title: 'Home',
    account: { user: chromeFixture().user, onSignOut: vi.fn() },
    onHome: vi.fn(),
    ...partial,
  };
}

describe('Shell', () => {
  afterEach(() => { cleanup(); vi.restoreAllMocks(); handlers.clear(); });

  it('draws the syncStrip slot — LostFilesNotice included — inside the app shell, not floating outside it', () => {
    const { container } = render(
      <Shell chrome={chrome()} syncStrip={<LostFilesNotice lostFiles={['draft.png']} />}>
        <p>work</p>
      </Shell>,
    );

    const notice = screen.getByRole('status');
    expect(notice.textContent).toContain('draft.png');
    expect(container.querySelector('.app-shell')?.contains(notice)).toBe(true);
  });

  it('lights the current destination and routes a press', () => {
    const onMine = vi.fn();
    const props = chrome({
      destinations: [
        { key: 'home', label: 'Home', icon: 'fas fa-house', onSelect: vi.fn() },
        { key: 'mine', label: 'My Tasks', icon: 'fas fa-user', onSelect: onMine },
      ],
    });
    render(<Shell chrome={props}><p>work</p></Shell>);

    expect(screen.getByRole('button', { name: 'Home' }).getAttribute('aria-current')).toBe('page');
    fireEvent.click(screen.getByRole('button', { name: 'My Tasks' }));
    expect(onMine).toHaveBeenCalledOnce();
    expect(screen.getByRole('banner').textContent).toContain('Home');
    expect(screen.getByText('work')).toBeTruthy();
    // ⚠️ THE NAV LIST KEEPS ITS NAME. The desktop's own rail was
    // `<ul className="app-sidebar-menu" aria-label="Task views">`; the shared
    // rail has no label of its own and takes one through `labels.nav`, so
    // without this the landmark quietly goes unnamed on the next port.
    expect(screen.getByRole('navigation', { name: 'Task views' })).toBeTruthy();
  });

  it('shows the web\'s own tooltip on a shut rail\'s pin, installed by main.tsx', () => {
    expect(mainSource).toMatch(/^installTooltips\(\);$/m);
    installTooltips();
    vi.useFakeTimers();
    onTestFinished(() => { vi.useRealTimers(); });
    localStorage.setItem('sentientos.app-rail.collapsed', '1');
    render(<Shell chrome={chrome({
      pins: [{ tenantId: 1, spaceId: 7, name: 'Marketing site', workspace: 'Acme', color: null, icon: null, emoji: null, image: null, onSelect: vi.fn() }],
    })}><p>work</p></Shell>);
    localStorage.removeItem('sentientos.app-rail.collapsed');

    const pin = document.querySelector('[data-rail-pin-link]')!;
    pin.dispatchEvent(new PointerEvent('pointerover', { bubbles: true, pointerType: 'mouse' }));
    vi.advanceTimersByTime(0);
    expect(document.querySelector('.piju-tip')?.textContent).toBe('Marketing site');
    expect(pin.getAttribute('aria-describedby')).toBe(document.querySelector('.piju-tip')?.id);

    pin.dispatchEvent(new PointerEvent('pointerout', { bubbles: true, pointerType: 'mouse', relatedTarget: document.body }));
    expect(document.querySelector('.piju-tip')).toBeNull();
  });

  it('opens the search modal from the rail\'s Search row, as the web does, instead of leaving for the page', () => {
    const toPage = vi.fn();
    localStorage.setItem('sentientos.app-rail.collapsed', '1'); // shut, so the row carries its tooltip
    render(<Shell chrome={chrome({
      destinations: [{ key: 'search', label: 'Search', icon: 'fas fa-magnifying-glass', shortcut: 'Ctrl+K / S', onSelect: toPage }],
    })}><p>work</p></Shell>);
    localStorage.removeItem('sentientos.app-rail.collapsed');

    const row = screen.getByRole('button', { name: 'Search' });
    expect(row.getAttribute('data-tip')).toBe('Search · Ctrl+K / S');
    fireEvent.click(row);
    expect(screen.getByRole('dialog', { name: 'Search' })).toBeTruthy();
    expect(toPage).not.toHaveBeenCalled();
    expect(screen.getByText('work')).toBeTruthy();
  });

  it('draws no add-task button of its own in the app bar — quick add opens only from `q` or a page\'s masthead', () => {
    render(<Shell chrome={chrome()}><p>work</p></Shell>);
    expect(screen.queryByRole('button', { name: /add.*task/i })).toBeNull();
  });

  it('opens quick add on the bare `q` key, and search from the bare `s` key', () => {
    render(<Shell chrome={chrome()}><p>work</p></Shell>);

    expect(screen.queryByRole('dialog', { name: 'Add a task' })).toBeNull();
    fireEvent.keyDown(document, { key: 'q' });
    expect(screen.getByRole('dialog', { name: 'Add a task' })).toBeTruthy();
    // Close it before trying search — a second dialog would otherwise be
    // `covered()` by the first, which is the next test's own point.
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('dialog', { name: 'Add a task' })).toBeNull();

    expect(screen.queryByRole('dialog', { name: 'Search' })).toBeNull();
    fireEvent.keyDown(document, { key: 's' });
    expect(screen.getByRole('dialog', { name: 'Search' })).toBeTruthy();
  });

  it('ignores a hidden dialog (the lightbox, kept once built) but not an open menu', () => {
    render(<Shell chrome={chrome()}><div role="dialog" hidden /><div role="menu" /></Shell>);

    // The open menu covers the page, as on the web.
    fireEvent.keyDown(document, { key: 'q' });
    expect(screen.queryByRole('dialog', { name: 'Add a task' })).toBeNull();

    // Menu gone; the hidden dialog left behind covers nothing.
    document.querySelector('[role="menu"]')!.setAttribute('hidden', '');
    fireEvent.keyDown(document, { key: 'q' });
    expect(screen.getByRole('dialog', { name: 'Add a task' })).toBeTruthy();
  });

  it('opens quick add on the bare `q` key, ignored while typing, with a modifier, or under a dialog', () => {
    render(<Shell chrome={chrome()}><input aria-label="a field" /></Shell>);

    // Typing in a field: the letter is a letter, not a shortcut.
    fireEvent.keyDown(screen.getByLabelText('a field'), { key: 'q' });
    expect(screen.queryByRole('dialog', { name: 'Add a task' })).toBeNull();

    // A modifier held: somebody else's shortcut.
    fireEvent.keyDown(document, { key: 'q', metaKey: true });
    expect(screen.queryByRole('dialog', { name: 'Add a task' })).toBeNull();

    // Search already open: covered(), so `q` does nothing over it.
    fireEvent.keyDown(document, { key: 's' });
    expect(screen.getByRole('dialog', { name: 'Search' })).toBeTruthy();
    fireEvent.keyDown(document, { key: 'q' });
    expect(screen.queryByRole('dialog', { name: 'Add a task' })).toBeNull();

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('dialog', { name: 'Search' })).toBeNull();

    fireEvent.keyDown(document, { key: 'q' });
    expect(screen.getByRole('dialog', { name: 'Add a task' })).toBeTruthy();
  });

  it('opens quick add and search from the native menu', async () => {
    render(<Shell chrome={chrome()}><p>work</p></Shell>);

    await waitFor(() => expect(handlers.has('menu://new-task')).toBe(true));
    emitMenu('new-task');
    await waitFor(() => expect(screen.getByRole('dialog', { name: 'Add a task' })).toBeTruthy());
    fireEvent.keyDown(document, { key: 'Escape' });

    await waitFor(() => expect(handlers.has('menu://find')).toBe(true));
    emitMenu('find');
    await waitFor(() => expect(screen.getByRole('dialog', { name: 'Search' })).toBeTruthy());
  });

  describe('wired to a profile', () => {
    const opened: Db[] = [];
    afterEach(async () => { cleanup(); await Promise.all(opened.splice(0).map((db) => db.close())); });

    async function wired() {
      const db = await world();
      opened.push(db);
      const actions = createTaskActions({ db, locked: () => false, today: '2026-09-05' });
      const quickAdd: DesktopQuickAddContext = {
        db, execute: (command) => actions.execute(command), openTask: vi.fn(), onChanged: vi.fn(), pageBoard: null, revision: 0,
      };
      render(<Shell chrome={chrome()} quickAdd={quickAdd}><p>work</p></Shell>);
      return quickAdd;
    }

    const sentence = () => screen.queryByTestId('piju-quick-add')?.querySelector<HTMLInputElement>('input[aria-label="Add a task"]') ?? null;

    it('opens on the `q` key and, closed by the box itself ("Open it"), is gone — and `q` opens it again', async () => {
      const quickAdd = await wired();

      fireEvent.keyDown(document, { key: 'q' });
      expect(readQuickAdd().open).toBe(true);
      const field = await waitFor(() => { const found = sentence(); if (!found) throw new Error('not yet'); return found; });

      fireEvent.change(field, { target: { value: 'Ring the caterer' } });
      fireEvent.keyDown(field, { key: 'Enter' });
      await waitFor(() => expect(readQuickAdd().status?.open).toBeTruthy());

      // The engine's own close: `openQuickAddTask()` shuts the box, then opens the task.
      act(() => readQuickAdd().status!.open!.onPress());
      expect(quickAdd.openTask).toHaveBeenCalledOnce();
      expect(screen.queryByRole('dialog')).toBeNull();

      // Nothing left `covered()`, so the bare key works — and opens ONE box.
      fireEvent.keyDown(document, { key: 'q' });
      expect(screen.getAllByRole('dialog', { name: 'Add a task' })).toHaveLength(1);
      act(() => closeQuickAdd());
      expect(screen.queryByRole('dialog')).toBeNull();
    });

    it('puts the page behind it out of reach, and focus back where it was when it closes', async () => {
      await wired();
      expect(document.activeElement).toBe(document.body);

      fireEvent.keyDown(document, { key: 'q' });
      await waitFor(() => expect(sentence()).not.toBeNull());
      expect(screen.getByRole('navigation', { name: 'Task views' }).closest('[inert]')).not.toBeNull();
      expect(screen.getByText('work').closest('[inert]')).not.toBeNull();
      expect(screen.getByRole('dialog').closest('[inert]')).toBeNull();

      fireEvent.keyDown(document, { key: 'Escape' });
      expect(screen.queryByRole('dialog')).toBeNull();
      expect(document.querySelector('[inert]')).toBeNull();
      expect(document.activeElement).toBe(document.body);
    });

    it('does not stack a second modal from the native menu', async () => {
      await wired();
      await waitFor(() => expect(handlers.has('menu://find')).toBe(true));

      fireEvent.keyDown(document, { key: 's' });
      emitMenu('new-task');
      expect(readQuickAdd().open).toBe(false);
      expect(screen.queryByRole('dialog', { name: 'Add a task' })).toBeNull();
      fireEvent.keyDown(document, { key: 'Escape' });

      fireEvent.keyDown(document, { key: 'q' });
      emitMenu('find');
      expect(screen.queryByRole('dialog', { name: 'Search' })).toBeNull();
      expect(screen.getAllByRole('dialog')).toHaveLength(1);
    });
  });

  it('draws the web\'s prompt (`window.TasksPrompt`) — Copy link\'s way out when the clipboard refuses', async () => {
    render(<Shell chrome={chrome()}><p>work</p></Shell>);
    void act(() => { void askPrompt({ title: 'Copy task link', value: 'https://web.piju.app/items/1/open', readonly: true }); });
    expect(((await screen.findByTestId('piju-prompt-field')) as HTMLInputElement).value).toBe('https://web.piju.app/items/1/open');
    fireEvent.keyDown(document, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByTestId('piju-prompt-field')).toBeNull());
  });
});
