/**
 * `applyAnswer` — the seam every settings tab's `onAnswer` goes through.
 * `@inertiajs/react`'s `router` is stubbed the way `Workspace.test.tsx`
 * stubs it.
 *
 * ⚠️ PHASE 8 SEAM #2 MOVED THIS OFF `window.TasksFlash`. `applyAnswer` calls
 * `flash()` — `../seams.ts`'s own print-now door — which calls
 * `chrome/flashStore.ts`'s `showFlash()` DIRECTLY now. The stub this file
 * used to assign only ever defined `.set()` (the QUEUE-for-next-load door,
 * `flashOnNextPage`'s own shim member) — `applyAnswer` has never called
 * `.set`/`flashOnNextPage` at all, on this or any earlier version of this
 * seam, so that stub was mismatched even before the port; it merely failed
 * to matter while `window.TasksFlash` was still the one thing `flash()` read.
 * `captureFlashes()` (`chrome/__tests__/flashes.ts`) reads the real store's
 * print-now half instead, the one `applyAnswer` actually reaches.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { reload, flushAll } = vi.hoisted(() => ({ reload: vi.fn(), flushAll: vi.fn() }));

vi.mock('@inertiajs/react', () => ({ router: { reload, flushAll } }));

import { captureFlashes, queuedFlash, type SaidFlash } from '../../chrome/__tests__/flashes';
import { subscribeFlash } from '../../chrome/flashStore';
import { applyAnswer, restoreAppearance } from '../answers';

let said: SaidFlash[];

beforeEach(() => {
  said = captureFlashes();

  // ⚠️ `captureFlashes()` resets the STORE, and `flashOnNextPage` does not
  // write to the store — it writes `sessionStorage`, which `queuedFlash()`
  // reads without consuming (deliberately, so a test can assert it twice).
  // Nothing else clears it, so one navigating answer's message would still be
  // sitting there for the next test to find.
  window.sessionStorage.clear();

  document.documentElement.removeAttribute('data-theme');
  document.documentElement.removeAttribute('data-accent');
  document.documentElement.removeAttribute('data-black');
  document.body.className = '';
  document.body.innerHTML = '';
  reload.mockClear();
  flushAll.mockClear();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('the message', () => {
  it('flashes it with the given status', () => {
    applyAnswer({ ok: true, message: 'Saved.', status: 'success' }, { host: 'blade', currentTab: 'account-profile' });

    expect(said).toEqual([{ message: 'Saved.', status: 'success' }]);
  });

  it('falls back to danger when ok is false and no status is given', () => {
    applyAnswer({ ok: false, message: 'Nope.' }, { host: 'blade', currentTab: null });

    expect(said).toEqual([{ message: 'Nope.', status: 'danger' }]);
  });

  it('falls back to success when ok is true and no status is given', () => {
    applyAnswer({ ok: true, message: 'Fine.' }, { host: 'blade', currentTab: null });

    expect(said).toEqual([{ message: 'Fine.', status: 'success' }]);
  });

  it('says nothing when there is no message', () => {
    applyAnswer({ ok: true, message: null }, { host: 'blade', currentTab: null });

    expect(said).toEqual([]);
  });
});

describe('shell.managed / shell.classes', () => {
  it('removes every managed class and adds every new one', () => {
    document.body.className = 'no-motion reduced-contrast';

    applyAnswer(
      { ok: true, message: null, shell: { managed: 'no-motion reduced-contrast', classes: 'high-density' } },
      { host: 'blade', currentTab: null }
    );

    expect(document.body.className.trim().split(/\s+/).sort()).toEqual(['high-density']);
  });

  it('leaves body classes alone when shell carries neither key', () => {
    document.body.className = 'app-chrome';

    applyAnswer({ ok: true, message: null, shell: { theme: 'dark' } }, { host: 'blade', currentTab: null });

    expect(document.body.className).toBe('app-chrome');
  });
});

describe('shell.theme / shell.accent', () => {
  it('sets the attribute for a named value', () => {
    applyAnswer({ ok: true, message: null, shell: { theme: 'dark', accent: 'forest' } }, { host: 'blade', currentTab: null });

    expect(document.documentElement.getAttribute('data-theme')).toBe('dark');
    expect(document.documentElement.getAttribute('data-accent')).toBe('forest');
  });

  it('removes the attribute for null — system/default, never the literal word', () => {
    document.documentElement.setAttribute('data-theme', 'dark');
    document.documentElement.setAttribute('data-accent', 'forest');

    applyAnswer({ ok: true, message: null, shell: { theme: null, accent: null } }, { host: 'blade', currentTab: null });

    expect(document.documentElement.hasAttribute('data-theme')).toBe(false);
    expect(document.documentElement.hasAttribute('data-accent')).toBe(false);
  });

  it('leaves the attribute alone when shell says nothing about it', () => {
    document.documentElement.setAttribute('data-theme', 'dark');

    applyAnswer({ ok: true, message: null, shell: { classes: 'high-density' } }, { host: 'blade', currentTab: null });

    expect(document.documentElement.getAttribute('data-theme')).toBe('dark');
  });
});

describe('shell.black', () => {
  // ⚠️ `true`, NEVER A STRING — `AppearancePreference::blackAttribute()`'s
  // own shape. `data-black` is a boolean attribute with no value to set.
  it('sets data-black with no value when shell.black is true', () => {
    applyAnswer({ ok: true, message: null, shell: { black: true } }, { host: 'blade', currentTab: null });

    expect(document.documentElement.getAttribute('data-black')).toBe('');
  });

  it('removes data-black when shell.black is null', () => {
    document.documentElement.setAttribute('data-black', '');

    applyAnswer({ ok: true, message: null, shell: { black: null } }, { host: 'blade', currentTab: null });

    expect(document.documentElement.hasAttribute('data-black')).toBe(false);
  });

  it('leaves data-black alone when shell says nothing about it', () => {
    document.documentElement.setAttribute('data-black', '');

    applyAnswer({ ok: true, message: null, shell: { classes: 'high-density' } }, { host: 'blade', currentTab: null });

    expect(document.documentElement.hasAttribute('data-black')).toBe(true);
  });
});

describe('shell.avatar', () => {
  it('reloads only the chrome prop on the Inertia host', () => {
    applyAnswer({ ok: true, message: null, shell: { avatar: 'https://example.test/a.png' } }, { host: 'inertia', currentTab: null });

    expect(reload).toHaveBeenCalledWith({ only: ['chrome'] });
  });

  it('creates the <img> before the letters on the Blade host, on a first upload', () => {
    document.body.innerHTML = '<span data-account-avatar><span class="user-avatar-letters">AR</span></span>';

    applyAnswer({ ok: true, message: null, shell: { avatar: 'https://example.test/a.png' } }, { host: 'blade', currentTab: null });

    const span = document.querySelector('[data-account-avatar]');
    expect(span?.classList.contains('is-photo')).toBe(true);
    expect(span?.firstElementChild?.tagName).toBe('IMG');
    expect((span?.firstElementChild as HTMLImageElement).src).toBe('https://example.test/a.png');
    expect(span?.lastElementChild?.className).toBe('user-avatar-letters');
  });

  it('updates an existing <img>`s src without touching the letters', () => {
    document.body.innerHTML =
      '<span data-account-avatar class="is-photo">' +
      '<img class="user-avatar-img" src="https://example.test/old.png">' +
      '<span class="user-avatar-letters">AR</span>' +
      '</span>';

    applyAnswer({ ok: true, message: null, shell: { avatar: 'https://example.test/new.png' } }, { host: 'blade', currentTab: null });

    const span = document.querySelector('[data-account-avatar]');
    expect(span?.querySelectorAll('img').length).toBe(1);
    expect((span?.querySelector('img') as HTMLImageElement).src).toBe('https://example.test/new.png');
  });

  it('removes the <img> on the Blade host when the avatar is cleared', () => {
    document.body.innerHTML =
      '<span data-account-avatar class="is-photo">' +
      '<img class="user-avatar-img" src="https://example.test/old.png">' +
      '<span class="user-avatar-letters">AR</span>' +
      '</span>';

    applyAnswer({ ok: true, message: null, shell: { avatar: null } }, { host: 'blade', currentTab: null });

    const span = document.querySelector('[data-account-avatar]');
    expect(span?.classList.contains('is-photo')).toBe(false);
    expect(span?.querySelector('img')).toBeNull();
  });

  it('does nothing when shell carries no avatar key at all', () => {
    applyAnswer({ ok: true, message: null, shell: { theme: 'dark' } }, { host: 'inertia', currentTab: null });

    expect(reload).not.toHaveBeenCalled();
  });
});

describe('reload', () => {
  /**
   * ⚠️ STORED, NOT SAID — AND THE OLD TEST HERE PINNED THE DEFECT.
   * It asserted the store was notified before `assign` ran
   * (`expect(calls).toEqual(['flash', 'assign'])`), which was the right
   * question while `flash()` reached `UIkit.notification` and appended in
   * the same tick. Since Phase 8 seam #2 the notify only schedules a React
   * render, and `assign` on the next line does not wait for it — so that
   * assertion stayed green over a message the reader never saw, which is
   * precisely the vanilla defect `applyAnswer` exists to not repeat.
   */
  it('stores the message for the document it is navigating to, rather than saying it here', () => {
    const notified = vi.fn();

    subscribeFlash(notified);

    const assign = vi.fn();
    Object.defineProperty(window, 'location', { writable: true, value: { ...window.location, assign } });

    applyAnswer({ ok: true, message: 'Account deleted.', reload: '/' }, { host: 'blade', currentTab: null });

    expect(queuedFlash()).toEqual({ message: 'Account deleted.', status: 'success' });
    // Nothing was drawn into the document being torn down.
    expect(said).toEqual([]);
    expect(notified).not.toHaveBeenCalled();
    expect(assign).toHaveBeenCalledWith('/');
  });

  it('says it here, and stores nothing, when the answer does not navigate', () => {
    // `reload` OMITTED, not `null` — `SettingsAnswer.reload` is `reload?: string`
    // (`useSettingsForm.ts:73`), and an answer that does not navigate is one that
    // does not carry the key. `null` type-checked nowhere and shipped in
    // `a9642f2c` because `tsc` ran before this test was written and only vitest
    // ran after it, which does not typecheck.
    applyAnswer({ ok: true, message: 'Saved.' }, { host: 'blade', currentTab: null });

    expect(said).toEqual([{ message: 'Saved.', status: 'success' }]);
    expect(queuedFlash()).toBeNull();
  });

  it('does not navigate on an empty reload string', () => {
    const assign = vi.fn();
    Object.defineProperty(window, 'location', { writable: true, value: { ...window.location, assign } });

    applyAnswer({ ok: true, message: null, reload: '' }, { host: 'blade', currentTab: null });

    expect(assign).not.toHaveBeenCalled();
  });
});

describe('the prefetch cache', () => {
  it('is emptied by a successful save, so a prefetched page cannot serve the old reader.region', () => {
    applyAnswer({ ok: true, message: null }, { host: 'blade', currentTab: null });

    expect(flushAll).toHaveBeenCalledTimes(1);
  });

  it('is left alone by a refused save and by one that navigates away anyway', () => {
    applyAnswer({ ok: false, message: 'No.' }, { host: 'blade', currentTab: null });

    const assign = vi.fn();
    Object.defineProperty(window, 'location', { writable: true, value: { ...window.location, assign } });
    applyAnswer({ ok: true, message: null, reload: '/' }, { host: 'blade', currentTab: null });

    expect(flushAll).not.toHaveBeenCalled();
  });
});

describe('restoreAppearance', () => {
  it('is callable and does nothing, for now — batch 4 fills it in', () => {
    expect(() => restoreAppearance()).not.toThrow();
  });
});
