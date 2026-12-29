import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { TaskRowContent, type TaskRowDisplay } from '../components/app/task/TaskRowContent';
import { taskRowLabels } from '../task-row-labels';

const task = (overrides: Partial<TaskRowDisplay> = {}): TaskRowDisplay => ({
  title: 'Ship the quarterly report', kind: 'task', done: false, labels: [], assignee: null, due: null, ...overrides,
});
/** Fixture matrix covers ordinary, completed, milestone, long title, overdue,
 * multiple labels, absent directory person, read-only, pending and colliding IDs. */
describe('shared task facts and controls', () => {
  it.each(['en', 'it', 'es'])('announces controls and pending status in %s', locale => {
    const labels = taskRowLabels(locale), open = vi.fn(), toggle = vi.fn();
    render(<TaskRowContent task={task({ pending: true })} labels={labels} onOpen={open} openLabel="Open report" onToggle={toggle} />);
    expect(screen.getByText(labels.pending)).toBeTruthy();
    expect(screen.getByText(labels.unassigned)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: `${labels.complete}: Ship the quarterly report` }));
    expect(toggle).toHaveBeenCalledOnce(); expect(open).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Open report' })); expect(open).toHaveBeenCalledOnce();
  });
  it('keeps rich facts, assignee names, overdue dates, labels and a long title', () => {
    const title = 'A deliberately long title '.repeat(15);
    render(<TaskRowContent task={task({ title, kind: 'approval', kindLabel: 'Approval',
      labels: [{ id: 1, name: 'Design', color: '#abc' }, { id: 2, name: 'Launch', color: null }],
      due: { text: 'Yesterday', title: '20/09/2026', tone: 'overdue' }, assignee: { name: 'Ada Lovelace', initials: 'AL' },
      board: 'Marketing', workspace: 'Acme', priority: { label: 'Urgent', tone: 'urgent' },
      facts: [{ label: 'Approved' }, { label: 'Custom answer', color: '#123456' }], trailing: 'Also on Roadmap',
    })} labels={taskRowLabels('en')} />);
    for (const fact of ['Design', 'Launch', 'Yesterday', 'Marketing', 'Urgent', 'Approved', 'Custom answer', 'Also on Roadmap']) expect(screen.getByText(fact)).toBeTruthy();
    expect(screen.getByText(/Acme/)).toBeTruthy(); expect(screen.getByText(title.trim())).toBeTruthy();
    expect(screen.getByLabelText('Ada Lovelace')).toBeTruthy(); expect(screen.getByLabelText('Approval')).toBeTruthy();
  });
  /** ⚠️ THE TICK IS 20 POINTS AND THE TARGET IS 44, and the first port of this
   * row drew the target: a tile beside the title, reported from a phone. The
   * reach is `hitSlop`'s, which no style can show, so the drawn box is what is
   * asserted here. */
  it('draws a tick the size of a tick', () => {
    const labels = taskRowLabels('en');
    render(<TaskRowContent task={task()} labels={labels} onToggle={vi.fn()} />);
    const style = screen.getByRole('button', { name: `${labels.complete}: Ship the quarterly report` }).getAttribute('style') ?? '';
    expect(style).toContain('width: 20px');
    expect(style).toContain('height: 20px');
  });
  it('rings an open urgent or high tick in its priority colour, and no other', () => {
    const labels = taskRowLabels('en'), tick = () => screen.getByRole('button').getAttribute('style') ?? '';
    const view = render(<TaskRowContent task={task({ priority: { label: 'Urgent', tone: 'urgent' } })} labels={labels} onToggle={vi.fn()} />);
    expect(tick()).toContain('border-top-color: rgb(220, 74, 79)');
    view.rerender(<TaskRowContent task={task({ priority: { label: 'Medium', tone: 'medium' } })} labels={labels} onToggle={vi.fn()} />);
    expect(tick()).not.toContain('rgb(220, 74, 79)');
    view.rerender(<TaskRowContent task={task({ done: true, priority: { label: 'Urgent', tone: 'urgent' } })} labels={labels} onToggle={vi.fn()} />);
    expect(tick()).not.toContain('rgb(220, 74, 79)');
  });
  it('reopens completed tasks but never toggles milestones or read-only tasks', () => {
    const labels = taskRowLabels('en'), toggle = vi.fn();
    const view = render(<TaskRowContent task={task({ done: true })} labels={labels} onToggle={toggle} />);
    const reopen = screen.getByRole('button', { name: `${labels.reopen}: Ship the quarterly report` });
    expect(reopen.getAttribute('aria-pressed')).toBe('true'); fireEvent.click(reopen); expect(toggle).toHaveBeenCalledOnce();
    view.rerender(<TaskRowContent task={task({ kind: 'milestone', kindLabel: labels.milestone })} labels={labels} onToggle={toggle} />);
    expect(screen.queryByRole('button')).toBeNull(); expect(screen.getByLabelText(labels.milestone)).toBeTruthy();
    view.rerender(<TaskRowContent task={task({ readOnly: true })} labels={labels} onToggle={toggle} />);
    expect(screen.queryByRole('button')).toBeNull(); expect(screen.getByText(labels.readOnly)).toBeTruthy();
  });
  it('draws the check mark only once done, never an empty Text on an open tick', () => {
    const labels = taskRowLabels('en');
    const view = render(<TaskRowContent task={task()} labels={labels} onToggle={vi.fn()} />);
    expect(screen.queryByText('✓')).toBeNull();
    view.rerender(<TaskRowContent task={task({ done: true })} labels={labels} onToggle={vi.fn()} />);
    expect(screen.getByText('✓')).toBeTruthy();
  });
  it('draws the sub-task glyph only for an open, undone task, with the count in the label', () => {
    const labels = taskRowLabels('en');
    const view = render(<TaskRowContent task={task({ openSubtasks: 2 })} labels={labels} onToggle={vi.fn()} />);
    expect(screen.getByRole('button', { name: `${labels.complete}: Ship the quarterly report, ${labels.openSubtasks(2)}` })).toBeTruthy();
    view.rerender(<TaskRowContent task={task({ openSubtasks: 0 })} labels={labels} onToggle={vi.fn()} />);
    expect(screen.getByRole('button', { name: `${labels.complete}: Ship the quarterly report` })).toBeTruthy();
    view.rerender(<TaskRowContent task={task({ done: true, openSubtasks: 2 })} labels={labels} onToggle={vi.fn()} />);
    expect(screen.getByRole('button', { name: `${labels.reopen}: Ship the quarterly report` })).toBeTruthy();
  });
  it('falls back to the text kind glyphs when a supplied icon answers null (milestone draws no tick at all)', () => {
    const labels = taskRowLabels('en'), icon = vi.fn(() => null);
    render(<TaskRowContent task={task({ kind: 'milestone', kindLabel: 'Milestone' })} labels={labels} onToggle={vi.fn()} icon={icon} />);
    expect(screen.getByText('◆')).toBeTruthy();
    expect(icon).toHaveBeenCalled();
  });
  it('falls back to the sub-task tick glyph when a supplied icon answers null', () => {
    const labels = taskRowLabels('en'), icon = vi.fn(() => null);
    render(<TaskRowContent task={task({ openSubtasks: 3 })} labels={labels} onToggle={vi.fn()} icon={icon} />);
    expect(screen.getByText('≡')).toBeTruthy();
    expect(screen.getByRole('button', { name: `${labels.complete}: Ship the quarterly report, ${labels.openSubtasks(3)}` })).toBeTruthy();
    expect(icon).toHaveBeenCalled();
  });
  /** D-phone-redesign: every new prop defaults to today's behaviour — web/desktop pass none of them. */
  it('draws exactly as before when no phone-only prop is passed', () => {
    render(<TaskRowContent task={task({ due: { text: 'Tomorrow', title: '20/09/2026', tone: 'plain' }, board: 'Marketing', workspace: 'Acme',
      priority: { label: 'Urgent', tone: 'urgent' }, labels: [{ id: 1, name: 'Ops', color: '#abc' }] })} labels={taskRowLabels('en')} />);
    expect(screen.getByText('Urgent')).toBeTruthy();
    expect(screen.getByText('Ops')).toBeTruthy();
  });
  it('compact draws one line: title, a label dot, a plain date word and no priority text', () => {
    render(<TaskRowContent compact task={task({ due: { text: 'Tomorrow', title: '20/09/2026', tone: 'overdue' },
      priority: { label: 'Urgent', tone: 'urgent' }, labels: [{ id: 1, name: 'Ops', color: '#abc' }] })} labels={taskRowLabels('en')} />);
    expect(screen.getByText('Ship the quarterly report')).toBeTruthy();
    expect(screen.getByText('Tomorrow')).toBeTruthy();
    expect(screen.queryByText('Urgent')).toBeNull();
    expect(screen.queryByText('Ops')).toBeNull();
  });
  it('labelsInline draws a dot and the name on the meta line, not a LabelChip row', () => {
    render(<TaskRowContent labelsInline task={task({ labels: [{ id: 1, name: 'Ops', color: '#abc' }] })} labels={taskRowLabels('en')} />);
    expect(screen.getByText('Ops')).toBeTruthy();
  });
  it('hidePriorityWord drops the word but keeps the ring colour', () => {
    const labels = taskRowLabels('en');
    render(<TaskRowContent hidePriorityWord task={task({ priority: { label: 'Urgent', tone: 'urgent' } })} labels={labels} onToggle={vi.fn()} />);
    expect(screen.queryByText('Urgent')).toBeNull();
    const style = screen.getByRole('button', { name: `${labels.complete}: Ship the quarterly report` }).getAttribute('style') ?? '';
    expect(style).toContain('rgb(220, 74, 79)');
  });
  it('hidden drops the item outright, and hiding priority drops the ring too', () => {
    const labels = taskRowLabels('en');
    render(<TaskRowContent hidden={new Set(['due', 'priority'] as const)} task={task({
      due: { text: 'Tomorrow', title: '20/09/2026', tone: 'plain' }, priority: { label: 'Urgent', tone: 'urgent' },
    })} labels={labels} onToggle={vi.fn()} />);
    expect(screen.queryByText('Tomorrow')).toBeNull();
    const style = screen.getByRole('button', { name: `${labels.complete}: Ship the quarterly report` }).getAttribute('style') ?? '';
    expect(style).not.toContain('rgb(220, 74, 79)');
  });
  /** The wire key is `'label'` (singular, `TaskSort::LABEL`) — a hidden set
   * built from the server's own answer must drop the label row by that key. */
  it('hides labels on the wire key "label", not "labels"', () => {
    render(<TaskRowContent hidden={new Set(['label'] as const)} task={task({
      labels: [{ id: 1, name: 'Ops', color: '#abc' }],
    })} labels={taskRowLabels('en')} />);
    expect(screen.queryByText('Ops')).toBeNull();
  });
  it('compact keeps sub-task progress, and marks pending/read-only as small glyphs', () => {
    const labels = taskRowLabels('en');
    render(<TaskRowContent compact task={task({ pending: true, readOnly: true, trailing: '2 of 5' })} labels={labels} />);
    expect(screen.getByText('2 of 5')).toBeTruthy();
    expect(screen.getByLabelText(labels.pending)).toBeTruthy();
    expect(screen.getByLabelText(labels.readOnly)).toBeTruthy();
  });
  it('assigneeAvatarEnd draws the assignee at the end of the title line, not in the meta row', () => {
    render(<TaskRowContent assigneeAvatarEnd task={task({ assignee: { name: 'Ada Lovelace', initials: 'AL' } })} labels={taskRowLabels('en')} />);
    expect(screen.getByLabelText('Ada Lovelace')).toBeTruthy();
    expect(screen.getByText('AL')).toBeTruthy();
  });
  it('keeps full caller identity for same-numbered tasks and disables busy completion', () => {
    const labels = taskRowLabels('en'), open = vi.fn(), toggle = vi.fn();
    const identities = [{ tenantId: 7, id: 12 }, { tenantId: 8, id: 12 }];
    render(<>{identities.map(identity => <TaskRowContent key={identity.tenantId} task={task({ title: String(identity.tenantId) })} labels={labels}
      onOpen={() => open(identity)} openLabel={`Open ${identity.tenantId}`} onToggle={() => toggle(identity)} toggleDisabled={identity.tenantId === 8} />)}</>);
    fireEvent.click(screen.getByRole('button', { name: 'Open 8' })); expect(open).toHaveBeenCalledWith(identities[1]);
    fireEvent.click(screen.getByRole('button', { name: `${labels.complete}: 7` })); expect(toggle).toHaveBeenCalledExactlyOnceWith(identities[0]);
    fireEvent.click(screen.getByRole('button', { name: `${labels.complete}: 8` })); expect(toggle).toHaveBeenCalledOnce();
  });
  // P2 (phone rows): the one-line meta ellipsises its texts, the compact row says High, and accessibility hears the word once.
  it('numberOfLines and shrink appear only with metaOneLine', () => {
    const labels = taskRowLabels('en'), row = { board: 'A very long board name', workspace: 'Acme', trailing: 'Also on Roadmap', facts: [{ label: 'Approved' }] };
    const clipped = (node: HTMLElement) => (node.getAttribute('class') ?? '').includes('r-textOverflow');
    const { unmount } = render(<TaskRowContent task={task(row)} labels={labels} />);
    for (const word of ['A very long board name', /Acme/, 'Also on Roadmap', 'Approved']) expect(clipped(screen.getByText(word))).toBe(false);
    unmount();
    render(<TaskRowContent metaOneLine task={task(row)} labels={labels} />);
    for (const word of ['A very long board name', /Acme/, 'Also on Roadmap', 'Approved']) expect(clipped(screen.getByText(word))).toBe(true);
  });
  it('compact draws the priority word only when hidePriorityWord is false', () => {
    const labels = taskRowLabels('en'), priority = { label: 'High', tone: 'high' as const };
    const { unmount } = render(<TaskRowContent compact hidePriorityWord task={task({ priority })} labels={labels} />);
    expect(screen.queryByText('High')).toBeNull();
    unmount();
    render(<TaskRowContent compact hidePriorityWord={false} task={task({ priority })} labels={labels} />);
    expect(screen.getByText('High')).toBeTruthy();
  });
  it('hides the drawn priority word from accessibility only when the caller passed hidePriorityWord', () => {
    const labels = taskRowLabels('en'), priority = { label: 'High', tone: 'high' as const };
    const { unmount } = render(<TaskRowContent task={task({ priority })} labels={labels} />);
    expect(screen.getByText('High').getAttribute('aria-hidden')).toBeNull();
    unmount();
    render(<TaskRowContent hidePriorityWord={false} task={task({ priority })} labels={labels} />);
    expect(screen.getByText('High').getAttribute('aria-hidden')).toBe('true');
  });
});
