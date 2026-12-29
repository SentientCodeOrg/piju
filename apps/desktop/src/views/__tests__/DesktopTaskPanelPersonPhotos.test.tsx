/**
 * Bug: the drawer's assignee chip and the "add person" picker always drew
 * initials, even for a person with a photo on the web — `DesktopTaskPanel.tsx`
 * built every `face()`/picker option with `avatar: null` hardcoded, discarding
 * the bearer-reachable URL `people.avatar` (and `Drawer.people[].avatar`,
 * `Card.assignee.avatar`) already carries off the synced directory. The CSP
 * (`tauri.conf.json`'s `img-src`) blocks that remote URL outright, so even
 * passing it straight through would draw nothing — `chrome/personPhotos.ts`'s
 * `usePersonPhotos()` is the seam that turns it into a `data:` URL through the
 * same bearer fetch `workspaceImage` already uses for a workspace's picture.
 */
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GALA, MARTA, ME } from '@piju/core/view/__tests__/world';
import { rememberPeople } from '@piju/core/store/store';
import { DesktopTaskPanel } from '../DesktopTaskPanel';
import { readLocal } from '../../screens/localProjection';
import { workLabels } from '../../screens/workLabels';
import { localDb, TODAY } from './fixture';

const RETAINED = { retainCompletedSince: '2026-01-01', calendarFrom: '2026-01-01', calendarTo: '2027-01-01' };
const MARTA_PHOTO_URL = 'https://web.piju.app/api/v1/people/502/photo';
const MARTA_DATA_URL = 'data:image/jpeg;base64,marta';

// react-native-web's `Image` preloads through a hidden `new window.Image()`
// and paints only once that settles — `packages/ui/__tests__/app/Avatar.test.tsx`'s
// own stub, reused verbatim so the chip's `<img>` actually appears here.
class FakeImage {
  onerror: (() => void) | null = null;
  onload: (() => void) | null = null;
  set src(_value: string) { queueMicrotask(() => this.onload?.()); }
}
beforeEach(() => vi.stubGlobal('Image', FakeImage));
afterEach(() => vi.unstubAllGlobals());

/** Task 2 — "Chase the venue about the loading bay" (GALA), assigned to MARTA. */
async function taskWithMartaPhoto() {
  const db = await localDb();
  // The whole directory, not MARTA alone — `rememberPeople()` is a whole-set
  // write and would otherwise delete the reader's own row out of GALA.
  await rememberPeople(db, GALA, [
    { id: ME, name: 'Owner', initials: 'O' },
    { id: MARTA, name: 'Marta Rossi', initials: 'MR', avatar: MARTA_PHOTO_URL },
  ]);
  const task = await readLocal(db, { kind: 'task', tenantId: GALA, taskId: 2 }, TODAY, RETAINED);
  if (task.kind !== 'task' || !task.data) throw new Error('missing task');
  return task;
}

describe('the drawer\'s assignee chip draws a synced photo, not just initials', () => {
  it('shows initials first, then the resolved photo once onLoadPersonPhoto settles', async () => {
    const task = await taskWithMartaPhoto();
    // A promise this test settles itself — `findByTestId`'s own polling
    // yields to microtasks, and a `fetchPhoto` that resolves immediately
    // (or on the next microtask, as the `Image` stub does) can settle before
    // that first `await` ever returns, skipping the "still loading" state
    // this assertion is about.
    let settle: (url: string | null) => void = () => {};
    const held = new Promise<string | null>(resolve => { settle = resolve; });
    const onLoadPersonPhoto = vi.fn(() => held);

    render(<DesktopTaskPanel data={task.data} panel={task.panel} today={TODAY} attachments={task.attachments} labels={workLabels()}
      onOpenTask={() => {}} onLoadPersonPhoto={onLoadPersonPhoto} />);
    const chip = await screen.findByTestId('task-detail-head-people-face-502');

    // Before the fetch settles: the initials disc, no <img>.
    // With the drawer's own workspace — a colleague's photo 404s under any other (M1).
    expect(onLoadPersonPhoto).toHaveBeenCalledWith(MARTA_PHOTO_URL, GALA);
    expect(chip.textContent).toContain('MR');
    expect(chip.querySelector('img')).toBeNull();

    settle(MARTA_DATA_URL);
    await waitFor(() => expect(chip.querySelector('img')?.getAttribute('src')).toBe(MARTA_DATA_URL));
    expect(chip.textContent).not.toContain('MR');
  });

  it('leaves the initials in place when there is no photo loader wired (older host, or offline)', async () => {
    const task = await taskWithMartaPhoto();
    render(<DesktopTaskPanel data={task.data} panel={task.panel} today={TODAY} attachments={task.attachments} labels={workLabels()}
      onOpenTask={() => {}} />);
    const chip = await screen.findByTestId('task-detail-head-people-face-502');

    expect(chip.textContent).toContain('MR');
    expect(chip.querySelector('img')).toBeNull();
  });

  it('draws a synced photo in the "add person" picker\'s options — GALA\'s own reader, the only offer once MARTA (already the assignee) is filtered out', async () => {
    const db = await localDb();
    const OWNER_PHOTO_URL = 'https://web.piju.app/api/v1/people/501/photo';
    const OWNER_DATA_URL = 'data:image/jpeg;base64,owner';
    await rememberPeople(db, GALA, [
      { id: ME, name: 'Owner', initials: 'O', avatar: OWNER_PHOTO_URL },
      { id: MARTA, name: 'Marta Rossi', initials: 'MR' },
    ]);
    const task = await readLocal(db, { kind: 'task', tenantId: GALA, taskId: 2 }, TODAY, RETAINED);
    if (task.kind !== 'task' || !task.data) throw new Error('missing task');
    const onLoadPersonPhoto = vi.fn(async (url: string) => (url === OWNER_PHOTO_URL ? OWNER_DATA_URL : null));

    render(<DesktopTaskPanel data={task.data} panel={task.panel} today={TODAY} attachments={task.attachments} labels={workLabels()}
      onOpenTask={() => {}} onLoadPersonPhoto={onLoadPersonPhoto} onCommand={() => Promise.resolve(true)} onDraftChange={() => {}} />);
    fireEvent.click(await screen.findByTestId('task-detail-head-people-add'));
    const option = await screen.findByTestId('task-detail-head-people-picker-options-501');

    await waitFor(() => expect(option.querySelector('img')?.getAttribute('src')).toBe(OWNER_DATA_URL));
  });
});
