/**
 * "Marta is writing…" in the desktop drawer (live-presence plan §6): the two
 * lines come from presence, a whisper goes out only for rights KNOWN to be
 * yes, and a name never comes off the wire.
 */
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { GALA, MARTA, ME } from '@piju/core/view/__tests__/world';
import { EDITING, TYPING } from '@piju/core/wire/live';
import { openerOver } from '../../live/taskLive';
import type { LivePort, WhisperListener } from '../../live/socket';
import { richBox, typeRich } from '../../rich/__tests__/richTest';
import { readLocal } from '../../screens/localProjection';
import { workLabels } from '../../screens/workLabels';
import { DesktopTaskPanel } from '../DesktopTaskPanel';
import { localDb, ownEverything, TODAY } from './fixture';

const RETAINED = { retainCompletedSince: '2026-01-01', calendarFrom: '2026-01-01', calendarTo: '2027-01-01' };
const PEOPLE = { people: [], wiki: new Map<string, number>(), links: async () => [] };

/** A port that records what it was asked and lets the test speak as another member. */
function fakePort() {
  const listeners = new Map<number, Set<WhisperListener>>();
  const port: LivePort = {
    watch: vi.fn((space, listener) => { (listeners.get(space) ?? listeners.set(space, new Set()).get(space)!).add(listener); return () => { listeners.get(space)!.delete(listener); }; }),
    whisper: vi.fn(() => true),
  };
  const hear = (space: number, kind: typeof TYPING | typeof EDITING, taskId: number, by: number) => listeners.get(space)?.forEach(listener => listener(kind, { task_id: taskId, by }));
  return { port, hear };
}

async function panelOf(owned: boolean) {
  const db = await localDb();
  if (owned) await ownEverything(db);
  const task = await readLocal(db, { kind: 'task', tenantId: GALA, taskId: 3 }, TODAY, RETAINED);
  if (task.kind !== 'task' || !task.data) throw new Error('missing task');
  const fake = fakePort();
  render(<DesktopTaskPanel data={task.data} online panel={task.panel} today={TODAY} attachments={task.attachments} labels={workLabels()} prose={PEOPLE}
    onOpenTask={() => {}} onCommand={async () => true} onDraftChange={() => {}} openLive={openerOver(fake.port)} />);
  return { ...fake, task: task.data };
}

afterEach(() => vi.useRealTimers());

describe('the drawer\'s live notices', () => {
  it('draws the comment and description lines from whispers of other members, by their own names', async () => {
    const { hear, task } = await panelOf(true);
    await richBox('Comments');
    hear(task.card.spaceId, TYPING, task.card.id, MARTA);
    expect(await screen.findByText('Marta Rossi is writing…')).toBeTruthy();
    hear(task.card.spaceId, EDITING, task.card.id, MARTA);
    expect(await screen.findByText('Marta Rossi is editing the description…')).toBeTruthy();
  });

  it('draws nothing for an id the board does not hold, the viewer\'s own id, or another task', async () => {
    const { hear, task } = await panelOf(true);
    await richBox('Comments');
    hear(task.card.spaceId, TYPING, task.card.id, 999_999);
    hear(task.card.spaceId, TYPING, task.card.id, ME);
    hear(task.card.spaceId, TYPING, task.card.id + 100, MARTA);
    await new Promise(resolve => setTimeout(resolve, 20));
    expect(document.body.textContent).not.toMatch(/is writing…|are writing…/);
    // The control: the same port, a member the board does hold, draws.
    hear(task.card.spaceId, TYPING, task.card.id, MARTA);
    expect(await screen.findByText('Marta Rossi is writing…')).toBeTruthy();
  });

  it('whispers nothing for a blur, a commit or a box that only gets focus — only a change of words', async () => {
    const { port } = await panelOf(true);
    const description = await richBox('Description');
    const comments = await richBox('Comments');
    fireEvent.focus(description);
    fireEvent.blur(description);
    fireEvent.focus(comments);
    fireEvent.blur(comments);
    await new Promise(resolve => setTimeout(resolve, 20));
    expect(port.whisper).not.toHaveBeenCalled();
    typeRich(description, 'New words');
    await waitFor(() => expect(port.whisper).toHaveBeenCalledTimes(1));
    fireEvent.blur(description);
    await new Promise(resolve => setTimeout(resolve, 20));
    expect(port.whisper).toHaveBeenCalledTimes(1);
  });

  it('whispers typing from the comment box and editing from the description, once per throttle window', async () => {
    const { port, task } = await panelOf(true);
    typeRich(await richBox('Comments'), 'Doors');
    typeRich(await richBox('Comments'), 'Doors at');
    expect(port.whisper).toHaveBeenCalledTimes(1);
    expect(port.whisper).toHaveBeenCalledWith(task.card.spaceId, TYPING, { task_id: task.card.id, by: ME });
    typeRich(await richBox('Description'), 'New words');
    await waitFor(() => expect(port.whisper).toHaveBeenCalledWith(task.card.spaceId, EDITING, { task_id: task.card.id, by: ME }));
    expect(port.whisper).toHaveBeenCalledTimes(2);
  });

  it('whispers no typing from the comment box while the personal-note switch is on', async () => {
    const { port } = await panelOf(true);
    fireEvent.click(await screen.findByRole('switch', { name: /Personal note/ }));
    typeRich(await richBox('Comments'), 'A note to self');
    await new Promise(resolve => setTimeout(resolve, 20));
    expect(port.whisper).not.toHaveBeenCalled();
    // The control: switched off again, the next change of words is announced.
    fireEvent.click(await screen.findByRole('switch', { name: /Personal note/ }));
    typeRich(await richBox('Comments'), 'A note to self, shared');
    await waitFor(() => expect(port.whisper).toHaveBeenCalledTimes(1));
  });

  it('joins and whispers nothing while the reader\'s rights are unknown', async () => {
    const { port } = await panelOf(false);
    typeRich(await richBox('Comments'), 'Doors');
    expect(port.watch).not.toHaveBeenCalled();
    expect(port.whisper).not.toHaveBeenCalled();
  });
});

