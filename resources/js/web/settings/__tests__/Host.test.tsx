/**
 * `Host.tsx` — the overlay: the portal target, ESC, backdrop click, the
 * focus trap, the scroll lock. `Dialog.tsx` is stubbed so this file tests
 * only what belongs to the overlay itself, the way `Workspace.test.tsx`
 * stubs `router` to isolate its own container's decisions.
 */

import { act, fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { SettingsDialogBlob } from '../Dialog';

const { closeAndRestore } = vi.hoisted(() => ({ closeAndRestore: vi.fn() }));

// ⚠️ THE MOCK RENDERS A "Back" TEXT WHEN `narrow` IS TRUE, standing in for
// what the real Tier A `SettingsDialog` would actually draw in its pane head
// once narrow and a tab is open (`SettingsDialog.test.tsx` is where that
// component's own behaviour is under test) — this file only cares whether
// `Host` computed `narrow` correctly and handed it down.
vi.mock('../Dialog', () => ({
  closeAndRestore,
  Dialog: ({ narrow }: { narrow?: boolean }): React.ReactElement => (
    <div>
      <button>First</button>
      <button>Last</button>
      {narrow === true && <span>Back</span>}
    </div>
  ),
}));

import { Host } from '../Host';
import { closeSettings, forgetSettingsOpen, openSettings } from '../open';

// Not read by the mocked Dialog above — only Host's own decisions are under test.
const SETTINGS = {} as unknown as SettingsDialogBlob;

// The one field of the blob `Host` itself reads (finding 7): the open tab's
// own `title`, for the overlay's `aria-label`.
const SETTINGS_WITH_TABS = {
  tabs: [{ key: 'account-profile', title: 'Profile' }],
} as unknown as SettingsDialogBlob;

beforeEach(() => {
  forgetSettingsOpen();
  closeAndRestore.mockClear();
  document.body.innerHTML = '<div id="piju-settings-root"></div>';

  // `Host` wraps its tree in `<Appearance>` (plan §3.2), which reads
  // `window.matchMedia` on mount — jsdom does not implement it at all.
  Object.defineProperty(window, 'matchMedia', {
    writable: true,
    configurable: true,
    value: vi.fn().mockImplementation((query: string) => ({
      matches: false,
      media: query,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    })),
  });
});

afterEach(() => {
  forgetSettingsOpen();
});

describe('while closed', () => {
  it('renders nothing', () => {
    render(<Host settings={SETTINGS} host="blade" />);

    expect(screen.queryByRole('dialog')).toBeNull();
  });
});

describe('the portal target', () => {
  it('mounts into #piju-settings-root on the Blade host', () => {
    openSettings('account-profile');
    render(<Host settings={SETTINGS} host="blade" />);

    const root = document.getElementById('piju-settings-root');
    expect(root?.querySelector('[role="dialog"]')).toBeTruthy();
  });

  it('mounts into document.body on the Inertia host, with no root div at all', () => {
    document.body.innerHTML = '';
    openSettings('account-profile');
    render(<Host settings={SETTINGS} host="inertia" />);

    expect(screen.getByRole('dialog')).toBeTruthy();
  });

  it('renders nothing on the Blade host when the root div is missing, rather than throwing', () => {
    document.body.innerHTML = '';
    openSettings('account-profile');

    expect(() => render(<Host settings={SETTINGS} host="blade" />)).not.toThrow();
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});

describe('closing', () => {
  it('keeps the panel mounted for its exit animation, then removes it', async () => {
    openSettings('account-profile');
    render(<Host settings={SETTINGS_WITH_TABS} host="blade" />);

    act(() => closeSettings());
    expect(document.querySelector('.piju-settings-backdrop.is-closing')).toBeTruthy();
    await vi.waitFor(() => expect(screen.queryByRole('dialog')).toBeNull(), { timeout: 500 });
  });

  it('Escape closes and restores', () => {
    openSettings('account-profile');
    render(<Host settings={SETTINGS} host="blade" />);

    fireEvent.keyDown(document, { key: 'Escape' });

    expect(closeAndRestore).toHaveBeenCalledTimes(1);
  });

  it('closes even when a focused field stops the keydown from bubbling — react-native-web\'s TextInput, which the rail\'s search box takes focus as on open', () => {
    openSettings('account-profile');
    render(<Host settings={SETTINGS} host="blade" />);

    const dialog = screen.getByRole('dialog');
    const field = document.createElement('input');
    dialog.appendChild(field);
    field.addEventListener('keydown', event => event.stopPropagation());

    fireEvent.keyDown(field, { key: 'Escape' });

    expect(closeAndRestore).toHaveBeenCalledTimes(1);
  });

  it('leaves Escape to an open popup (ZonePicker\'s own `aria-expanded="true"`) instead of closing the dialog', () => {
    openSettings('account-profile');
    render(<Host settings={SETTINGS} host="blade" />);

    const dialog = screen.getByRole('dialog');
    const combo = document.createElement('input');
    combo.setAttribute('aria-expanded', 'true');
    dialog.appendChild(combo);

    fireEvent.keyDown(combo, { key: 'Escape' });

    expect(closeAndRestore).not.toHaveBeenCalled();
  });

  it('a backdrop click closes and restores; a click inside the dialog never does', () => {
    openSettings('account-profile');
    render(<Host settings={SETTINGS} host="blade" />);

    const dialog = screen.getByRole('dialog');

    fireEvent.mouseDown(dialog);
    expect(closeAndRestore).not.toHaveBeenCalled();

    fireEvent.mouseDown(dialog.parentElement as HTMLElement);
    expect(closeAndRestore).toHaveBeenCalledTimes(1);
  });
});

describe('the focus trap', () => {
  it('cycles Tab and Shift+Tab within the dialog', () => {
    openSettings('account-profile');
    render(<Host settings={SETTINGS} host="blade" />);

    const first = screen.getByText('First');
    const last = screen.getByText('Last');

    last.focus();
    fireEvent.keyDown(document, { key: 'Tab' });
    expect(document.activeElement).toBe(first);

    first.focus();
    fireEvent.keyDown(document, { key: 'Tab', shiftKey: true });
    expect(document.activeElement).toBe(last);
  });

  it('focuses the first focusable element as soon as the dialog opens', () => {
    openSettings('account-profile');
    render(<Host settings={SETTINGS} host="blade" />);

    expect(document.activeElement).toBe(screen.getByText('First'));
  });
});

describe('the body scroll lock and the opener', () => {
  it('locks scroll while open and restores it, and the opener\'s focus, on close', () => {
    const opener = document.createElement('button');
    document.body.appendChild(opener);
    opener.focus();

    openSettings('account-profile');
    const { unmount } = render(<Host settings={SETTINGS} host="blade" />);

    expect(document.body.style.overflow).toBe('hidden');

    unmount();

    expect(document.body.style.overflow).toBe('');
    expect(document.activeElement).toBe(opener);
  });
});

describe('the narrow layout', () => {
  it('reads narrow from matchMedia and hands it to the Tier A dialog, with a tab open', () => {
    Object.defineProperty(window, 'matchMedia', {
      writable: true,
      configurable: true,
      value: vi.fn().mockImplementation((query: string) => ({
        matches: true,
        media: query,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      })),
    });

    openSettings('account-profile');
    render(<Host settings={SETTINGS} host="blade" />);

    expect(screen.getByText('Back')).toBeTruthy();
  });

  it('reads wide from matchMedia when it does not match', () => {
    // beforeEach's own stub already answers `matches: false` for every query.
    openSettings('account-profile');
    render(<Host settings={SETTINGS} host="blade" />);

    expect(screen.queryByText('Back')).toBeNull();
  });

  it('reads wide, without throwing, when the environment has no matchMedia at all', () => {
    const original = window.matchMedia;

    // @ts-expect-error — simulating an environment with no implementation.
    delete window.matchMedia;

    openSettings('account-profile');

    // The Inertia host, unlike Blade's, never wraps `<Appearance>` itself
    // (plan §3.2 — its own root already wraps one), and `<Appearance>` reads
    // `matchMedia` with no guard of its own — outside this file's scope to
    // add one. Inertia is the host that lets this test drop `matchMedia`
    // entirely and still exercise only `Host`'s own guard.
    expect(() => render(<Host settings={SETTINGS} host="inertia" />)).not.toThrow();
    expect(screen.queryByText('Back')).toBeNull();

    window.matchMedia = original;
  });

  it('follows a "change" event on the media query list', () => {
    let onChange: ((event: { matches: boolean }) => void) | undefined;

    Object.defineProperty(window, 'matchMedia', {
      writable: true,
      configurable: true,
      value: vi.fn().mockImplementation((query: string) => ({
        matches: false,
        media: query,
        addEventListener: (_event: string, listener: (event: { matches: boolean }) => void) => {
          onChange = listener;
        },
        removeEventListener: vi.fn(),
      })),
    });

    openSettings('account-profile');
    render(<Host settings={SETTINGS} host="blade" />);

    expect(screen.queryByText('Back')).toBeNull();

    act(() => onChange?.({ matches: true }));

    expect(screen.getByText('Back')).toBeTruthy();
  });
});

describe('the accessible name (finding 7)', () => {
  it('labels the overlay with the open tab\'s own title', () => {
    openSettings('account-profile');
    render(<Host settings={SETTINGS_WITH_TABS} host="blade" />);

    expect(screen.getByRole('dialog', { name: 'Profile' })).toBeTruthy();
  });

  it('carries no name, without throwing, when the blob has no matching tab', () => {
    openSettings('account-profile');

    expect(() => render(<Host settings={SETTINGS} host="blade" />)).not.toThrow();
    expect(screen.getByRole('dialog').hasAttribute('aria-label')).toBe(false);
  });
});

describe('inerting the page behind (finding 7)', () => {
  it('Blade host: marks every other child of body inert while open, and restores it on close', () => {
    document.body.innerHTML = '<div id="app-root">app</div><div id="piju-settings-root"></div>';
    const appRoot = document.getElementById('app-root') as HTMLElement;

    openSettings('account-profile');
    const { unmount } = render(<Host settings={SETTINGS} host="blade" />);

    expect(appRoot.hasAttribute('inert')).toBe(true);
    // The portal target itself stays reachable — the dialog lives inside it.
    expect(document.getElementById('piju-settings-root')?.hasAttribute('inert')).toBe(false);

    unmount();

    expect(appRoot.hasAttribute('inert')).toBe(false);
  });

  it('Inertia host: marks every sibling of the backdrop inert while open, and restores it on close', () => {
    document.body.innerHTML = '<div id="app-root">app</div>';
    const appRoot = document.getElementById('app-root') as HTMLElement;

    openSettings('account-profile');
    const { unmount } = render(<Host settings={SETTINGS} host="inertia" />);

    expect(appRoot.hasAttribute('inert')).toBe(true);
    // The backdrop itself — the dialog's own subtree — stays reachable.
    expect(screen.getByRole('dialog').closest('.piju-settings-backdrop')?.hasAttribute('inert')).toBe(false);

    unmount();

    expect(appRoot.hasAttribute('inert')).toBe(false);
  });

  /**
   * ⚠️ A UIkit MODAL DRAWS ABOVE THIS DIALOG, NOT UNDER IT. The confirm and
   * prompt dialogs, quick add, block-repeat, event-detail and the search modal
   * are all pushed onto `app/layouts/admin.blade.php`'s `@stack('scripts')`,
   * which `layouts/admin.blade.php:467` emits directly before `</body>` — so
   * each root is a direct child of `<body>`. Marking one inert leaves it
   * painted over the dialog and unanswerable.
   *
   * Found on `TaskPanelHost`, whose screen's own controls call `confirmThen()`;
   * latent here until a settings surface does the same.
   */
  // ⚠️ THE FIXTURE IS `[data-piju-confirm]`, NOT `#tasks-confirm-modal
  // uk-modal`, SINCE ROUND 5 (2026-09-18). The rule is unchanged, and so is
  // its subject: a question this host raised draws ABOVE it and must not be
  // inerted by it. What changed is the mark that says so.
  // `#tasks-confirm-modal` was Blade's and went at round 4a, replaced by
  // `ConfirmDialogHost.tsx`'s own portalled `[data-piju-confirm]` node; the
  // `[uk-modal]` clause in `isOverlayExempt()` outlived it by one round and
  // was retired with ITS last subject, `#tasks-merge-modal`, when the vanilla
  // task drawer's Blade partial was deleted. A fixture still wearing the bare
  // attribute would be testing an exemption no live node can claim.
  it('never inerts the question it raised, which draws above the dialog rather than under it', () => {
    document.body.innerHTML = '<div id="app-root">app</div><div data-piju-confirm></div>';
    const appRoot = document.getElementById('app-root') as HTMLElement;
    const confirm = document.querySelector('[data-piju-confirm]') as HTMLElement;

    openSettings('account-profile');
    const { unmount } = render(<Host settings={SETTINGS} host="inertia" />);

    expect(appRoot.hasAttribute('inert')).toBe(true);
    expect(confirm.hasAttribute('inert')).toBe(false);

    unmount();
  });

  /**
   * ⚠️ THE ORDERING IS THE BUG, AND jsdom CANNOT SEE IT. jsdom does not
   * implement `inert`'s focus blocking, so asserting `document.activeElement`
   * would pass against the broken code too. This records whether the opener's
   * subtree was still inert at the moment `focus()` was called.
   */
  it('restores focus to the opener only after the inert marking is released', () => {
    document.body.innerHTML = '<div id="app-root"><button id="opener">open</button></div>';
    const appRoot = document.getElementById('app-root') as HTMLElement;
    const opener = document.getElementById('opener') as HTMLButtonElement;

    opener.focus();

    let inertAtFocus: boolean | null = null;
    const realFocus = opener.focus.bind(opener);

    opener.focus = () => {
      inertAtFocus = appRoot.hasAttribute('inert');
      realFocus();
    };

    openSettings('account-profile');
    const { unmount } = render(<Host settings={SETTINGS} host="inertia" />);

    unmount();

    expect(inertAtFocus).toBe(false);
  });

  it('leaves an already-inert sibling alone, and does not un-inert it on close', () => {
    document.body.innerHTML = '<div id="app-root">app</div><div id="piju-settings-root"></div>';
    const appRoot = document.getElementById('app-root') as HTMLElement;
    appRoot.setAttribute('inert', '');

    openSettings('account-profile');
    const { unmount } = render(<Host settings={SETTINGS} host="blade" />);

    expect(appRoot.hasAttribute('inert')).toBe(true);

    unmount();

    // Still inert — this file's effect never claimed it, so it never releases it either.
    expect(appRoot.hasAttribute('inert')).toBe(true);
  });
});
