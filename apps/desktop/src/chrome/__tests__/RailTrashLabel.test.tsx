/**
 * Defect 1: the rail's bin row (T) read `t('desktop_nav_trash')` — a key in
 * no locale's `js` group — so `PijuT` answered the bare key back and the row
 * drew that instead of a translated word. `Rail.tsx` now reads the same
 * `t('trash')` the bin's own title already used (`workLabels.ts`).
 */
import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import { DesktopWork } from '../../screens/DesktopWork';
import { homeDb as localDb, TODAY } from '../../views/__tests__/fixture';

it('the rail\'s bin row, in More, is labelled Trash, not its lang key', async () => {
  render(<DesktopWork db={await localDb()} today={TODAY} online={false} />);
  await screen.findByRole('button', { name: 'Gala twelve' });
  fireEvent.click(document.querySelector('[data-nav-group="more"], [data-rail-group="more"]') ?? screen.getByRole('button', { name: 'More' }));
  const row = document.querySelector<HTMLElement>('[data-nav-key="trash"]');
  expect(row).not.toBeNull();
  expect(row?.textContent).toContain('Trash');
  expect(row?.textContent).not.toContain('desktop_nav_trash');
});
