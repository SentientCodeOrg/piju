import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Appearance } from '../../screens/Appearance';
import { DEFAULT_LOOK } from '../../look';
import { restoreAppIcon, storedAppIcon } from '../appIcon';

const invoked = vi.hoisted(() => [] as [string, unknown][]);
vi.mock('@tauri-apps/api/core', async importOriginal => ({
  ...await importOriginal<typeof import('@tauri-apps/api/core')>(),
  isTauri: () => true,
  invoke: async (command: string, args: unknown) => { invoked.push([command, args]); },
}));

beforeEach(() => { invoked.length = 0; localStorage.clear(); vi.spyOn(navigator, 'platform', 'get').mockReturnValue('MacIntel'); });
afterEach(() => vi.restoreAllMocks());

describe('the Dock icon (per device, local)', () => {
  it('Settings › Appearance sets it now and keeps it on this device only', async () => {
    render(<Appearance look={DEFAULT_LOOK} onLook={() => undefined} />);
    fireEvent.click(await screen.findByTestId('appearance-app-icon-choice-mono'));
    await waitFor(() => expect(invoked).toEqual([['app_icon_set', { variant: 'mono' }]]));
    expect(storedAppIcon()).toBe('mono');
    expect(screen.getByTestId('appearance-app-icon-choice-mono').getAttribute('aria-checked')).toBe('true');
  });

  it('a launch puts the stored one back — and sends nothing for the bundle\'s own', () => {
    restoreAppIcon();
    expect(invoked).toEqual([]);
    localStorage.setItem('desktop.appIcon', 'mono');
    restoreAppIcon();
    expect(invoked).toEqual([['app_icon_set', { variant: 'mono' }]]);
  });
});
