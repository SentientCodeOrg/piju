import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { homeDb, TODAY } from '../../views/__tests__/fixture';
import { DesktopWork } from '../DesktopWork';
import { flash } from '../../chrome/FlashHost';
import { entries } from '@piju/core/store/queue';

/** A real click, bypassing `disabled` — for two presses that must land in
 * the SAME task with no React flush between them: `fireEvent.click` is its
 * own `act()`, which already flushes `reschedule()`'s synchronous
 * `setWriting(true)` (disabling every other busy-gated control) before a
 * second `fireEvent.click` could ever fire — so two presses that must both
 * be admitted before either settles need one shared `act()` and a bare
 * `dispatchEvent`, not two of react-testing-library's own. */
function click(node: Element): void {
  node.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
}

vi.mock('../../chrome/FlashHost', async (original) => ({ ...(await original<typeof import('../../chrome/FlashHost')>()), flash: vi.fn() }));

/**
 * Item 3 of the c4396021 review: `command()`'s early `false` for
 * `admissionBusy`/`locked` used to return silently — no toast, no revert
 * explanation. It now shows the same single refusal toast every other
 * admission failure does. `fixture.ts` registers its own `afterEach` for
 * `localDb()`'s db and DOM cleanup; this file adds none of its own.
 */
beforeEach(() => vi.mocked(flash).mockClear());

describe('DesktopWork — command() while reschedule holds admission', () => {
  it('refuses a second write with one toast while Reschedule is in flight, and queues nothing for it', async () => {
    const db = await homeDb();
    render(<DesktopWork db={db} today={TODAY} online={false} />);

    // "Gala twelve" (task 12) is late and assigned to the reader (`homeDb()`);
    // the shift dialog's go is what starts the reschedule.
    fireEvent.click(await screen.findByRole('button', { name: /^Reschedule \d+ late…$/ }));
    const rescheduleButton = await screen.findByTestId('home-shift-go');
    const completeButton = screen.getByTestId('home-late-rows-complete-12');

    // One `act()`, no React flush between them: the second press lands
    // while `reschedule()` still holds `admissionBusy.current` — its own
    // `await rescheduleLate(...)` has not settled yet.
    act(() => {
      click(rescheduleButton);
      click(completeButton);
    });

    await waitFor(() => expect(flash).toHaveBeenCalledTimes(1));
    expect(vi.mocked(flash).mock.calls[0][1]).toBe('danger');
    // The refused command queued nothing; only the reschedule's own writes may land.
    await waitFor(async () => expect((await entries(db)).some((entry) => entry.type === 'task.complete')).toBe(false));
  });
});
