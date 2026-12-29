// @vitest-environment jsdom
/**
 * A note's row (owner decision 5): Pin/Unpin to the right, Move and Delete to
 * the left, the same list as its screen-reader actions; no swipe while
 * selecting or on a row the reader cannot edit.
 */
import React from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { mobileLabels } from '@piju/ui/mobile-labels';
import type { NoteCard } from '@piju/core/view/notes';

const host = vi.hoisted(() => ({ row: {} as any, box: null as any, swipe: null as any, knock: vi.fn() }));
vi.mock('react-native', async () => {
  const ui = await import('@piju/ui');
  return {
    ...ui,
    Pressable: (props: any) => { host.row = props; return <ui.Pressable {...props} />; },
    View: (props: any) => { if (props.testID === 'note-row-checkbox') host.box = props; return <ui.View {...props} />; },
  };
});
vi.mock('../SharedTokens', () => ({ SharedTokens: ({ children }: any) => children }));
vi.mock('../state', () => ({ useApp: () => ({ locale: 'it', today: '2026-10-13', clockFormat: '24h' }) }));
vi.mock('../parts', () => ({ Swipeable: (props: any) => { host.swipe = props; return props.children; } }));
vi.mock('../haptics', () => ({ knock: host.knock }));
vi.mock('../sheets/ContextMenu', () => ({
  pointOf: (event?: { nativeEvent?: { pageX?: number; pageY?: number } }) => (event ? { x: event.nativeEvent?.pageX ?? 0, y: event.nativeEvent?.pageY ?? 0 } : undefined),
}));
vi.mock('../theme', () => ({ colour: {}, space: {}, themed: (factory: () => unknown) => factory() }));
vi.mock('../icons', () => ({ Glyph: ({ name }: { name: string }) => <i data-testid="glyph" data-name={name} />, ICON: { tiny: 12 } }));

import { NoteSwipeRow } from '../NoteSwipeRow';

afterEach(() => { cleanup(); vi.clearAllMocks(); host.swipe = null; host.row = {}; host.box = null; });

const note: NoteCard = { tenantId: 7, id: 12, title: 'Rota', preview: null, pinned: false, updatedAt: null, folderId: null, folderName: null };
const words = mobileLabels('it');
const props = () => ({
  note, canEdit: true, selecting: false, selected: false, pinnedLabel: 'Pinned',
  onOpen: vi.fn(), onToggleSelect: vi.fn(), onPin: vi.fn(), onMove: vi.fn() as (() => void) | undefined, onDelete: vi.fn(),
});

it('swipes right to Pin (Unpin once pinned), left to Move and Delete — Delete alone with nowhere to move', () => {
  const given = props();
  const view = render(<NoteSwipeRow {...given} />);

  expect(host.swipe.leading.map((one: any) => [one.key, one.glyph, one.label])).toEqual([['pin', 'pin', words.swipePin]]);
  expect(host.swipe.trailing.map((one: any) => [one.key, one.glyph])).toEqual([['move', 'folder'], ['delete', 'bin']]);
  host.swipe.leading[0].onPress();
  expect(given.onPin).toHaveBeenCalledWith(true);
  host.swipe.trailing[0].onPress();
  host.swipe.trailing[1].onPress();
  expect(given.onMove).toHaveBeenCalledOnce();
  expect(given.onDelete).toHaveBeenCalledOnce();

  view.rerender(<NoteSwipeRow {...given} note={{ ...note, pinned: true }} onMove={undefined} />);
  expect(host.swipe.leading.map((one: any) => [one.key, one.glyph, one.label])).toEqual([['pin', 'unpin', words.swipeUnpin]]);
  expect(host.swipe.trailing.map((one: any) => one.key)).toEqual(['delete']);
  host.swipe.leading[0].onPress();
  expect(given.onPin).toHaveBeenLastCalledWith(false);
});

it('draws no swipe on a row the reader cannot edit, nor while selecting', () => {
  render(<NoteSwipeRow {...props()} canEdit={false} />);
  expect(host.swipe).toBeNull();
  expect(host.row.accessibilityActions).toBeUndefined();
  cleanup();

  render(<NoteSwipeRow {...props()} selecting />);
  expect(host.swipe).toBeNull();
});

it('a pinned note draws the phone\'s pin glyph, not the shared fallback diamond', () => {
  const view = render(<NoteSwipeRow {...props()} note={{ ...note, pinned: true }} />);

  expect(screen.getByTestId('glyph').getAttribute('data-name')).toBe('pin');
  expect(view.container.textContent).not.toContain('◆');
});

it('says when the note was last saved: the clock today, the day otherwise, nothing when it never was', () => {
  const at = (iso: string | null) => render(<NoteSwipeRow {...props()} note={{ ...note, updatedAt: iso }} />).container.textContent;
  const todayAt = new Date(2026, 9, 13, 14, 32).toISOString();
  const yesterdayAt = new Date(2026, 9, 12, 9, 5).toISOString();

  expect(at(todayAt)).toContain('14:32');
  cleanup();
  expect(at(yesterdayAt)).toContain('Ieri');
  cleanup();
  expect(at('2026-09-03T10:00:00Z')).toContain('3 set');
  cleanup();
  expect(at(null)).toBe('Rota');
});

it('the spanning tab\'s "Workspace · Space" line carries the task rows\' workspace mark', () => {
  render(<NoteSwipeRow {...props()} board="Alessandro · Sviluppo" />);

  expect(screen.getByTestId('glyph').getAttribute('data-name')).toBe('workspace');
});

it('a press opens; while selecting a press toggles, and the checkbox says whether it is ticked', () => {
  const given = props();
  const view = render(<NoteSwipeRow {...given} />);

  fireEvent.click(screen.getByText('Rota'));
  expect(given.onOpen).toHaveBeenCalledOnce();
  expect(screen.queryByTestId('note-row-checkbox')).toBeNull();

  view.rerender(<NoteSwipeRow {...given} selecting selected />);
  fireEvent.click(screen.getByText('Rota'));
  expect(given.onToggleSelect).toHaveBeenCalledOnce();
  expect(given.onOpen).toHaveBeenCalledOnce();
  expect(host.box.accessibilityState).toEqual({ checked: true });

  view.rerender(<NoteSwipeRow {...given} selecting selected={false} />);
  expect(host.box.accessibilityState).toEqual({ checked: false });
});

it('offers the swipe keys as accessibility actions, after activate, with the same labels', () => {
  const given = props();
  render(<NoteSwipeRow {...given} />);

  expect(host.row.accessibilityActions).toEqual([
    { name: 'activate' },
    { name: 'pin', label: words.swipePin },
    { name: 'move', label: words.swipeMove },
    { name: 'delete', label: words.delete },
  ]);
  host.row.onAccessibilityAction({ nativeEvent: { actionName: 'delete' } });
  expect(given.onDelete).toHaveBeenCalledOnce();
  host.row.onAccessibilityAction({ nativeEvent: { actionName: 'activate' } });
  expect(given.onOpen).toHaveBeenCalledOnce();
});

it('a JS long press knocks, then hands the press point on — never while selecting', () => {
  const menu = vi.fn();
  const view = render(<NoteSwipeRow {...props()} onLongPress={menu} />);

  expect(host.row.delayLongPress).toBe(600);
  host.row.onLongPress({ nativeEvent: { pageX: 40, pageY: 300 } });
  expect(host.knock).toHaveBeenCalledOnce();
  expect(menu).toHaveBeenCalledWith({ x: 40, y: 300 });

  view.rerender(<NoteSwipeRow {...props()} onLongPress={menu} selecting />);
  expect(host.row.onLongPress).toBeUndefined();
});
