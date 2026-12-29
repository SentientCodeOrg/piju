/**
 * M2 and L3 of the S0 review: what the settings modal must never draw under
 * or make unreachable — an in-app post-it, and the two other overlay hosts
 * `Shell.tsx` mounts once for the whole app (`FlashHost`, and `ConfirmSlot`/
 * `PromptSlot` through `ModalLayer`).
 */

import { readFileSync } from 'node:fs';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DesktopTheme } from '../../DesktopTheme';
import { Settings } from '../Settings';
import { flash, FlashHost } from '../../chrome/FlashHost';
import { ModalLayer } from '../../views/shared';
import { workLabels } from '../workLabels';

afterEach(() => cleanup());

function frame(onClose = vi.fn()) {
  const panes = {
    'account-profile': <p>profile pane</p>, 'account-appearance': <p>appearance pane</p>, desktop: <p>desktop pane</p>,
    'account-notifications': <p>notifications pane</p>, 'account-new-tasks': <p>new tasks pane</p>, 'account-goals': <p>goals pane</p>,
    'account-habits': <p>habits pane</p>, 'account-email': <p>email pane</p>, 'account-focus': <p>focus pane</p>,
    'account-calendar-feeds': <p>calendars pane</p>,
  };
  render(<DesktopTheme><Settings tab="account-appearance" onTab={vi.fn()} online panes={panes} onClose={onClose} /></DesktopTheme>);
}

describe('M2 — the settings backdrop over an in-app post-it', () => {
  it('draws above `.tasks-postits` (1010), matching the desktop\'s own 1015 for dialogs', () => {
    const postits = readFileSync('../../resources/css/shared/postit.css', 'utf8');
    const desktop = readFileSync('src/styles.css', 'utf8');
    const layer = Number(/\.tasks-postits \{[^}]*z-index: (\d+)/.exec(postits)![1]);
    const backdrop = Number(/\.piju-settings-backdrop \{[^}]*z-index: (\d+)/.exec(desktop)![1]);
    expect(backdrop).toBeGreaterThan(layer);
  });
});

describe('L3 — the flash toast and ModalLayer\'s confirm/prompt stay reachable under an open settings modal', () => {
  it('a toast already on screen is not inerted when Settings opens over it', () => {
    flash('a flash while settings is open');
    render(<FlashHost />);
    const host = screen.getByTestId('desktop-flash-host');
    expect(host.parentElement).toBe(document.body);

    frame();

    expect(host.closest('[inert]')).toBeNull();
  });

  it('a ModalLayer dialog (ConfirmSlot/PromptSlot\'s own host) raised over Settings is not inerted by it either', () => {
    render(<ModalLayer labels={workLabels()} onCancel={vi.fn()}>x</ModalLayer>);
    const confirm = screen.getByTestId('desktop-delete-host');
    expect(confirm.parentElement).toBe(document.body);

    frame();

    expect(confirm.closest('[inert]')).toBeNull();
  });
});
