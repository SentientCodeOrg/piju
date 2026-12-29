/**
 * My Tasks' row menu as a controlled component: `itemsFor()`'s order, words and
 * gates, the submenus' commands, and the online rows greyed with the phone's
 * reasons. Opening, one-at-a-time, focus and the dialogs are the screen's job —
 * `MineRowMenu.integration.test.tsx`.
 */

import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { MenuPanel, MineRowMenu, type MineRowMenuProps, type RowMenuState } from '../MineRowMenu';
import { DrawerFrame, DRAWER_PLACE_KEY } from '../DrawerFrame';
import { bindChromeShortcuts } from '../../chrome/shortcuts';
import { FlashHost } from '../../chrome/FlashHost';
import { PromptSlot } from '../../chrome/PromptSlot';
import '../../../../../resources/js/lang/en.js';
import { workLabels } from '../../screens/workLabels';
import type { RowFacts } from '../../actions/rowMenuPort';
import type { Card } from '@piju/core/view/cards';

function card(over: Partial<Card> = {}): Card {
  return {
    tenantId: 1, id: 42, title: 'Ship the thing', type: 'task', priority: 'medium',
    dueDate: null, dueTime: null, durationMinutes: null, completedAt: null, parentTaskId: null,
    spaceId: 11, spaceName: 'My board', workspaceName: 'Gala', pending: false, local: false,
    done: false, late: false, when: null, labels: [], assignedTo: null, assignee: null,
    blockedCount: 0, blockedTooltip: '',
    ...over,
  } as Card;
}

function facts(over: Partial<RowFacts> = {}): RowFacts {
  return {
    canEdit: true,
    people: [{ id: 502, name: 'Ada' }],
    targets: [{ spaceId: 12, name: 'Programme', isPersonal: false }],
    preview: { subtasks: 0, kept: [], asked: [], subtree: [] },
    pending: false,
    ...over,
  };
}

const at = (stage: RowMenuState['stage']): RowMenuState => ({ key: '1:42', stage, place: { right: 0, top: '100%' } });

function props(over: Partial<MineRowMenuProps> = {}): MineRowMenuProps {
  return {
    card: card(),
    labels: workLabels(),
    state: null,
    facts: facts(),
    online: true,
    loadParents: vi.fn(async () => []),
    onOpen: vi.fn(),
    onStage: vi.fn(),
    onClose: vi.fn(),
    onOpenTask: vi.fn(),
    onCommand: vi.fn(),
    onOnline: vi.fn(),
    testID: 'row-menu',
    ...over,
  };
}

const names = (panel: HTMLElement) => [...panel.querySelectorAll('[role^="menuitem"]')].map(item => item.getAttribute('aria-label'));

afterEach(() => { cleanup(); });

describe('closed', () => {
  it('draws the trigger only, and the trigger asks the parent to open', () => {
    const onOpen = vi.fn();
    render(<MineRowMenu {...props({ onOpen })} />);

    expect(screen.queryByRole('menu')).toBeNull();
    fireEvent.click(screen.getByLabelText('More actions'));
    expect(onOpen).toHaveBeenCalledTimes(1);
  });

  it('waits for the facts before drawing the panel', () => {
    render(<MineRowMenu {...props({ state: at('menu'), facts: null })} />);
    expect(screen.queryByRole('menu')).toBeNull();
  });
});

describe('the menu — itemsFor()', () => {
  it('draws the web\'s order, with separators before Open and before Delete', () => {
    render(<MineRowMenu {...props({ state: at('menu') })} />);
    const panel = screen.getByRole('menu', { name: 'More actions' });

    expect(names(panel)).toEqual([
      'Duplicate task', 'Create follow-up task', 'Mark complete', 'Convert to', 'Add to space', 'Open task details', 'Copy task link', 'Delete task',
    ]);
    const order = [...panel.children].map(node => node.getAttribute('role') === 'separator' ? '—' : node.getAttribute('aria-label'));
    expect(order.slice(-5)).toEqual(['—', 'Open task details', 'Copy task link', '—', 'Delete task']);
  });

  it('hides every write but complete when the reader cannot edit', () => {
    render(<MineRowMenu {...props({ state: at('menu'), facts: facts({ canEdit: false }) })} />);
    const panel = screen.getByRole('menu', { name: 'More actions' });

    expect(names(panel)).toEqual(['Mark complete', 'Open task details', 'Copy task link']);
    expect(within(panel).getAllByRole('separator')).toHaveLength(1);
  });

  it('reads Mark incomplete and queues task.reopen on a done card', () => {
    const onCommand = vi.fn();
    const onClose = vi.fn();
    render(<MineRowMenu {...props({ state: at('menu'), card: card({ done: true }), onCommand, onClose })} />);

    fireEvent.click(screen.getByLabelText('Mark incomplete'));

    expect(onClose).toHaveBeenCalledWith(true);
    expect(onCommand).toHaveBeenCalledWith({ type: 'task.reopen', tenantId: 1, taskId: 42 });
  });

  it('offers Approve on an approval, which opens the task rather than completing it', () => {
    const onCommand = vi.fn();
    const onOpenTask = vi.fn();
    render(<MineRowMenu {...props({ state: at('menu'), card: card({ type: 'approval' }), onCommand, onOpenTask })} />);

    expect(screen.queryByLabelText('Mark complete')).toBeNull();
    fireEvent.click(screen.getByLabelText('Approve'));

    expect(onOpenTask).toHaveBeenCalledTimes(1);
    expect(onCommand).not.toHaveBeenCalled();
  });

  describe('Make today\'s top priority', () => {
    const flags = { pinned: false, snoozedUntil: null, parked: false };
    const withFlags = (over: Partial<MineRowMenuProps> = {}) => props({ state: at('menu'), facts: facts({ flags }), ...over });

    it('is offered after Pin on an open synced task, offline too, and says Saved once the write went', async () => {
      const onCommand = vi.fn(async () => true);
      render(<><FlashHost /><MineRowMenu {...withFlags({ online: false, today: '2026-09-05', onCommand })} /></>);
      const panel = screen.getByRole('menu', { name: 'More actions' });

      const labels = names(panel);
      expect(labels.indexOf('Make today\'s top priority')).toBe(labels.indexOf('Pin') + 1);
      fireEvent.click(within(panel).getByLabelText('Make today\'s top priority'));

      expect(onCommand).toHaveBeenCalledWith({
        type: 'day.priority', tenantId: 1, day: '2026-09-05', title: 'Ship the thing', task: { tenantId: 1, id: 42 },
      });
      expect(await screen.findByText('Saved')).toBeTruthy();
    });

    it('is not offered on a done task or on a task not yet synced (negative id), and is not the rank submenu', () => {
      render(<MineRowMenu {...withFlags({ card: card({ done: true }) })} />);
      expect(screen.queryByLabelText('Make today\'s top priority')).toBeNull();
      cleanup();
      render(<MineRowMenu {...withFlags({ card: card({ id: -3 }) })} />);
      expect(screen.queryByLabelText('Make today\'s top priority')).toBeNull();
      // The rank panel is a different key and word.
      expect(screen.queryByLabelText('Priority')).toBeNull();
    });

    it('is offered to a reader who may only view, as Pin is, and hands the whole title on: core cuts it, by characters', () => {
      const onCommand = vi.fn();
      render(<MineRowMenu {...withFlags({ facts: facts({ canEdit: false, flags }), card: card({ title: 'x'.repeat(200) }), onCommand })} />);

      fireEvent.click(screen.getByLabelText('Make today\'s top priority'));

      expect(onCommand).toHaveBeenCalledWith(expect.objectContaining({ type: 'day.priority', title: 'x'.repeat(200) }));
    });
  });

  it('hands Delete to the parent\'s dialog, sending nothing itself', () => {
    const onStage = vi.fn();
    const onCommand = vi.fn();
    render(<MineRowMenu {...props({ state: at('menu'), onStage, onCommand })} />);

    fireEvent.click(screen.getByLabelText('Delete task'));

    expect(onStage).toHaveBeenCalledWith('delete');
    expect(onCommand).not.toHaveBeenCalled();
  });

  it('offers exactly a /mine list row\'s menu — no Priority, due dates or Assign (the row\'s own cells)', () => {
    render(<MineRowMenu {...props({ state: at('menu') })} />);

    for (const gone of ['Priority', 'Due date', 'Assign', 'This weekend']) expect(screen.queryByLabelText(gone)).toBeNull();
  });

  it('draws the quick dates as one strip of icons, first, as the web does', () => {
    const onCommand = vi.fn();
    render(<MineRowMenu {...props({ state: at('menu'), offers: { dates: true, ranks: false, today: '2026-10-06' }, onCommand })} />);
    const panel = screen.getByRole('menu', { name: 'More actions' });
    const strip = panel.firstElementChild as HTMLElement;

    expect(strip.getAttribute('role')).toBe('group');
    expect(within(strip).getAllByRole('menuitem')).toHaveLength(6);
    fireEvent.click(within(strip).getByLabelText('Tomorrow'));
    expect(onCommand).toHaveBeenCalledWith({ type: 'task.schedule', tenantId: 1, taskId: 42, schedule: { due_date: '2026-10-07' } });
  });

  it('drops Add to space with nowhere to add it', () => {
    render(<MineRowMenu {...props({ state: at('menu'), facts: facts({ targets: [] }) })} />);

    expect(screen.queryByLabelText('Add to space')).toBeNull();
  });
});

describe('the online rows', () => {
  it('Duplicate and Follow-up send their verb', () => {
    const onOnline = vi.fn();
    const onClose = vi.fn();
    render(<MineRowMenu {...props({ state: at('menu'), onOnline, onClose })} />);

    fireEvent.click(screen.getByLabelText('Duplicate task'));
    fireEvent.click(screen.getByLabelText('Create follow-up task'));

    expect(onOnline.mock.calls).toEqual([['duplicate', {}], ['follow-up', {}]]);
    expect(onClose).toHaveBeenCalledWith(true);
  });

  it('are greyed and say so offline, and pressing them sends nothing', () => {
    const onOnline = vi.fn();
    render(<MineRowMenu {...props({ state: at('menu'), online: false, onOnline })} />);

    const duplicate = screen.getByLabelText('Duplicate task');
    expect(duplicate.getAttribute('aria-disabled')).toBe('true');
    expect(within(duplicate).getByText('Needs a connection')).toBeTruthy();
    fireEvent.click(duplicate);

    expect(onOnline).not.toHaveBeenCalled();
    expect(screen.getByLabelText('Mark complete').getAttribute('aria-disabled')).not.toBe('true');
  });

  it('wait for the sync while something under the task is still queued', () => {
    render(<MineRowMenu {...props({ state: at('menu'), facts: facts({ pending: true }) })} />);

    const followUp = screen.getByLabelText('Create follow-up task');
    expect(followUp.getAttribute('aria-disabled')).toBe('true');
    expect(within(followUp).getByText('This task\'s changes are still going out. Try again in a moment.')).toBeTruthy();
  });
});

describe('submenus', () => {
  it('Convert queues a plain kind, asks first for a milestone, and does nothing for the current kind', () => {
    const onCommand = vi.fn();
    const onStage = vi.fn();
    const onClose = vi.fn();
    render(<MineRowMenu {...props({ state: at('convert'), onCommand, onStage, onClose })} />);
    const panel = screen.getByRole('menu', { name: 'Convert to' });

    expect(names(panel)).toEqual(['Task', 'Milestone', 'Approval', 'Subtask', 'Note', 'Space']);

    fireEvent.click(within(panel).getByLabelText('Task'));
    expect(onCommand).not.toHaveBeenCalled();
    expect(onClose).toHaveBeenCalledWith(true);

    fireEvent.click(within(panel).getByLabelText('Milestone'));
    expect(onStage).toHaveBeenLastCalledWith('milestone');
    expect(onCommand).not.toHaveBeenCalled();

    fireEvent.click(within(panel).getByLabelText('Approval'));
    expect(onCommand).toHaveBeenCalledWith({ type: 'task.convert', tenantId: 1, taskId: 42, kind: 'approval' });

    fireEvent.click(within(panel).getByLabelText('Subtask'));
    expect(onStage).toHaveBeenLastCalledWith('parent');
    fireEvent.click(within(panel).getByLabelText('Note'));
    expect(onStage).toHaveBeenLastCalledWith('note');
    fireEvent.click(within(panel).getByLabelText('Space'));
    expect(onStage).toHaveBeenLastCalledWith('space');
  });

  it('Convert\'s online verbs are greyed offline', () => {
    const onStage = vi.fn();
    render(<MineRowMenu {...props({ state: at('convert'), online: false, onStage })} />);

    fireEvent.click(screen.getByLabelText('Note'));

    expect(screen.getByLabelText('Note').getAttribute('aria-disabled')).toBe('true');
    expect(onStage).not.toHaveBeenCalled();
  });

  it('Subtask lists the server\'s parents and sends `parent` with at: end', async () => {
    const onOnline = vi.fn();
    const loadParents = vi.fn(async () => [{ id: 7, title: 'Find a spare projector' }]);
    render(<MineRowMenu {...props({ state: at('parent'), onOnline, loadParents })} />);

    fireEvent.click(await screen.findByLabelText('Find a spare projector'));

    expect(onOnline).toHaveBeenCalledWith('parent', { parent_task_id: 7, at: 'end' });
  });

  it('Add to space queues task.link, carrying the sub-task choice only when there are sub-tasks', () => {
    const onCommand = vi.fn();
    render(<MineRowMenu {...props({ state: at('spaces'), onCommand, facts: facts({ preview: { subtasks: 2, kept: [], asked: [8, 9], subtree: [8, 9] } }) })} />);

    fireEvent.click(screen.getByLabelText('Include sub-tasks'));
    fireEvent.click(screen.getByLabelText('Programme'));

    expect(onCommand).toHaveBeenCalledWith({ type: 'task.link', tenantId: 1, taskId: 42, spaceId: 12, includeSubtasks: false });
  });
});

describe('keys', () => {
  it('moves focus into the panel, walks it with the arrows, and Escape closes with focus restored', async () => {
    const onClose = vi.fn();
    render(<MineRowMenu {...props({ state: at('menu'), onClose })} />);

    await waitFor(() => expect(document.activeElement?.getAttribute('aria-label')).toBe('Duplicate task'));
    fireEvent.keyDown(document, { key: 'ArrowDown' });
    expect(document.activeElement?.getAttribute('aria-label')).toBe('Create follow-up task');
    fireEvent.keyDown(document, { key: 'ArrowUp' });
    fireEvent.keyDown(document, { key: 'ArrowUp' });
    expect(document.activeElement?.getAttribute('aria-label')).toBe('Delete task');

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledWith(true);
  });

  // `web/menu/row.ts`'s SHORTCUTS: the hinted key acts while the menu is open.
  it('each act answers its hinted key, and the key is drawn on its row', () => {
    const onOnline = vi.fn(); const onCommand = vi.fn(); const onStage = vi.fn(); const onOpenTask = vi.fn();
    render(<MineRowMenu {...props({ state: at('menu'), onOnline, onCommand, onStage, onOpenTask })} />);

    const duplicate = screen.getByLabelText('Duplicate task');
    expect(duplicate.textContent).toBe('Duplicate taskD');
    fireEvent.keyDown(document.body, { key: 'd' });
    expect(onOnline).toHaveBeenCalledWith('duplicate', {});
    fireEvent.keyDown(document.body, { key: ' ' });
    expect(onCommand).toHaveBeenCalledWith({ type: 'task.complete', tenantId: 1, taskId: 42 });
    fireEvent.keyDown(document.body, { key: 'c' });
    expect(onStage).toHaveBeenCalledWith('convert');
    fireEvent.keyDown(document.body, { key: 'Delete' });
    expect(onStage).toHaveBeenCalledWith('delete');
    fireEvent.keyDown(document.body, { key: 'o' });
    expect(onOpenTask).toHaveBeenCalledTimes(1);
    // A modifier is somebody else's shortcut.
    fireEvent.keyDown(document.body, { key: 'f', metaKey: true });
    expect(onOnline).toHaveBeenCalledTimes(1);
  });

  it('a greyed row draws no key and answers none', () => {
    const onOnline = vi.fn();
    render(<MineRowMenu {...props({ state: at('menu'), online: false, onOnline })} />);
    expect(screen.getByLabelText('Duplicate task').textContent).toBe('Duplicate taskNeeds a connection');
    fireEvent.keyDown(document.body, { key: 'd' });
    expect(onOnline).not.toHaveBeenCalled();
  });

  it('the priority flyout answers 1-4', () => {
    const onCommand = vi.fn();
    render(<MineRowMenu {...props({ state: at('priority'), onCommand })} />);
    fireEvent.keyDown(document.body, { key: '1' });
    expect(onCommand).toHaveBeenCalledWith({ type: 'task.update', tenantId: 1, taskId: 42, edits: { priority: 'urgent' } });
  });

  it('the key is the menu\'s alone — the chrome\'s bare `s` does not also open search', () => {
    const onStage = vi.fn(); const s = vi.fn();
    const unbind = bindChromeShortcuts({ q: vi.fn(), s });
    render(<MineRowMenu {...props({ state: at('menu'), onStage })} />);
    fireEvent.keyDown(document.body, { key: 's' });
    expect(onStage).toHaveBeenCalledWith('spaces');
    expect(s).not.toHaveBeenCalled();
    unbind();
  });

  it('a menu drawn without `keys` (notes, files) answers no letter', () => {
    const onPress = vi.fn();
    render(<MenuPanel bare={false} label="Note" place={{}} onClose={vi.fn()} items={[{ key: 'open', label: 'Open', onPress }]} />);
    fireEvent.keyDown(document.body, { key: 'o' });
    expect(onPress).not.toHaveBeenCalled();
  });

  it('the agenda block menu answers Space and ⌫, as `row.ts`\'s block keys', () => {
    const done = vi.fn(); const remove = vi.fn(); const both = vi.fn();
    render(<MenuPanel bare keys label="Block" place={{}} onClose={vi.fn()} items={[
      { key: 'done', label: 'Mark done', onPress: done }, { key: 'done-task', label: 'Mark done and complete', onPress: both },
      { key: 'remove', label: 'Remove', onPress: remove },
    ]} />);
    fireEvent.keyDown(document.body, { key: ' ' });
    fireEvent.keyDown(document.body, { key: 'Backspace' });
    expect(done).toHaveBeenCalledTimes(1);
    expect(remove).toHaveBeenCalledTimes(1);
    expect(both).not.toHaveBeenCalled();
  });

  it.each(['split', 'side', 'centre'])('answers its key with the drawer open (%s)', (place) => {
    window.localStorage.setItem(DRAWER_PLACE_KEY, place);
    const onOnline = vi.fn();
    render(<>
      <DrawerFrame task="7" title="Other" words={{ close: 'Close', openAsPage: 'Open as page', resize: 'Resize', placeWhere: 'Where', placeSplit: 'Split', placeSide: 'Side', placeCentre: 'Centre' }}
        onClose={vi.fn()} onFullScreen={vi.fn()}><button type="button">In the drawer</button></DrawerFrame>
      <MineRowMenu {...props({ state: at('menu'), onOnline })} />
    </>);
    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'f' });
    expect(onOnline).toHaveBeenCalledWith('follow-up', {});
    window.localStorage.removeItem(DRAWER_PLACE_KEY);
  });
});

// `web/menu/row.ts:944-949`: I and U nest the row where the list says it can, L copies its web link.
describe('Indent, Outdent and Copy link', () => {
  it('Indent and Outdent follow the list\'s answer, and I and U act', () => {
    const onNest = vi.fn();
    render(<MineRowMenu {...props({ state: at('menu'), nest: { why: null, out: true }, onNest })} />);
    const panel = screen.getByRole('menu', { name: 'More actions' });

    expect(names(panel).slice(3, 7)).toEqual(['Convert to', 'Add to space', 'Indent', 'Outdent']);
    expect(screen.getByLabelText('Indent').textContent).toBe('IndentI');
    expect(screen.getByLabelText('Outdent').textContent).toBe('OutdentU');
    fireEvent.keyDown(document.body, { key: 'i' });
    fireEvent.keyDown(document.body, { key: 'u' });
    expect(onNest.mock.calls).toEqual([['in'], ['out']]);
  });

  it('greys Indent with the web\'s reason and draws no Outdent on a top-level row', () => {
    const onNest = vi.fn();
    render(<MineRowMenu {...props({ state: at('menu'), nest: { why: 'indent_no_sibling', out: false }, onNest })} />);

    const indent = screen.getByLabelText('Indent');
    expect(indent.getAttribute('aria-disabled')).toBe('true');
    expect(indent.textContent).toBe('IndentNothing above this to nest it under.');
    expect(screen.queryByLabelText('Outdent')).toBeNull();
    fireEvent.keyDown(document.body, { key: 'i' });
    fireEvent.click(indent);
    expect(onNest).not.toHaveBeenCalled();
  });

  it('draws neither off the list, nor for a reader who cannot edit', () => {
    render(<MineRowMenu {...props({ state: at('menu') })} />);
    expect(screen.queryByLabelText('Indent')).toBeNull();
    cleanup();
    render(<MineRowMenu {...props({ state: at('menu'), facts: facts({ canEdit: false }), nest: { why: null, out: true } })} />);
    expect(screen.queryByLabelText('Indent')).toBeNull();
    expect(screen.queryByLabelText('Outdent')).toBeNull();
  });

  it('L puts the web\'s own link on the clipboard, and says so', async () => {
    const writeText = vi.fn(async () => undefined);
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    const onClose = vi.fn();
    render(<><MineRowMenu {...props({ state: at('menu'), onClose })} /><FlashHost /></>);

    expect(screen.getByLabelText('Copy task link').textContent).toBe('Copy task linkL');
    fireEvent.keyDown(document.body, { key: 'l' });
    expect(writeText).toHaveBeenCalledWith('https://web.piju.app/items/42/open');
    expect(onClose).toHaveBeenCalledWith(true);
    await waitFor(() => expect(document.body.textContent).toContain('Link copied'));
  });

  it('a task not yet synced has no link: greyed, no key', () => {
    const writeText = vi.fn(async () => undefined);
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    render(<MineRowMenu {...props({ state: at('menu'), card: card({ id: -3 }) })} />);

    const copy = screen.getByLabelText('Copy task link');
    expect(copy.getAttribute('aria-disabled')).toBe('true');
    expect(copy.textContent).toBe("Copy task linkThis task's changes are still going out. Try again in a moment.");
    fireEvent.keyDown(document.body, { key: 'l' });
    expect(writeText).not.toHaveBeenCalled();
  });

  it('greys Indent and Outdent offline, like the other online verbs', () => {
    const onNest = vi.fn();
    render(<MineRowMenu {...props({ state: at('menu'), online: false, nest: { why: null, out: true }, onNest })} />);
    for (const name of ['Indent', 'Outdent']) {
      expect(screen.getByLabelText(name).getAttribute('aria-disabled')).toBe('true');
      expect(screen.getByLabelText(name).textContent).toBe(`${name}Needs a connection`);
    }
    fireEvent.keyDown(document.body, { key: 'i' });
    fireEvent.keyDown(document.body, { key: 'u' });
    expect(onNest).not.toHaveBeenCalled();
  });

  it('a clipboard that refuses puts the link on screen, selected — `row.ts`\'s handOver()', async () => {
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: vi.fn(async () => { throw new Error('refused'); }) }, configurable: true });
    render(<><MineRowMenu {...props({ state: at('menu') })} /><PromptSlot /></>);
    fireEvent.keyDown(document.body, { key: 'l' });

    const field = await screen.findByTestId('piju-prompt-field') as HTMLInputElement;
    expect(field.value).toBe('https://web.piju.app/items/42/open');
    expect(field.readOnly).toBe(true);
    expect(screen.getByTestId('piju-prompt-title').textContent).toBe('Copy task link');
    await waitFor(() => expect(document.activeElement).toBe(field));
    fireEvent.keyDown(document, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByTestId('piju-prompt-field')).toBeNull());
  });
});
