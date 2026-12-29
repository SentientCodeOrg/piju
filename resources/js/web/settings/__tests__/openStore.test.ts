/**
 * `openStore.ts` — the module-level store `capture.ts` writes and both the
 * host and a phone's `MoreSheet` read, the shape `../chrome/here.ts` uses.
 * No React import here, on purpose (see the file's own docblock);
 * `useSettingsOpen` itself is covered in `open.test.ts`.
 */

import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  closeSettings,
  forgetSettingsOpen,
  openSettings,
  readSettingsOpen,
  subscribeSettingsOpen,
} from '../openStore';

afterEach(() => {
  forgetSettingsOpen();
});

describe('readSettingsOpen', () => {
  it('starts closed', () => {
    expect(readSettingsOpen()).toEqual({ tab: null });
  });
});

describe('openSettings / closeSettings', () => {
  it('opens on a tab, with no anchor', () => {
    openSettings('account-security');

    expect(readSettingsOpen()).toEqual({ tab: 'account-security' });
  });

  it('carries the anchor when one is given', () => {
    openSettings('account-security', 'passkeys');

    expect(readSettingsOpen()).toEqual({ tab: 'account-security', anchor: 'passkeys' });
  });

  it('closes back to the closed shape', () => {
    openSettings('account-security');
    closeSettings();

    expect(readSettingsOpen()).toEqual({ tab: null });
  });
});

describe('subscribeSettingsOpen', () => {
  it('notifies a listener on open and on close', () => {
    const listener = vi.fn();
    const unsubscribe = subscribeSettingsOpen(listener);

    openSettings('account-profile');
    closeSettings();

    expect(listener).toHaveBeenCalledTimes(2);

    unsubscribe();
  });

  it('notifies nobody once unsubscribed', () => {
    const listener = vi.fn();
    const unsubscribe = subscribeSettingsOpen(listener);

    unsubscribe();
    openSettings('account-profile');

    expect(listener).not.toHaveBeenCalled();
  });

  it('a repeat close, already closed, notifies nobody', () => {
    const listener = vi.fn();
    const unsubscribe = subscribeSettingsOpen(listener);

    closeSettings();

    expect(listener).not.toHaveBeenCalled();

    unsubscribe();
  });
});
