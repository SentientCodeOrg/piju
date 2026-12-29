import React from 'react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  addPanel,
  addRow,
  armChord,
  armShortcutSeams,
  chord,
  click,
  disarmFences,
  press,
  rowInside,
} from '../../../chrome/__tests__/fences';
import { sweepInert } from '../../../chrome/overlayInert';
import { ConfirmDialogHost } from '../../../chrome/ConfirmDialogHost';
import { answerConfirm, askConfirm, forgetPendingConfirm } from '../../../chrome/confirmStore';
import { SpaceSettingsModal } from '../SpaceSettingsModal';

const visit = vi.hoisted(() => vi.fn());
vi.mock('@inertiajs/react', () => ({ router: { visit }, usePage: () => ({ url: '/mine' }) }));
vi.mock('../../../screens/App/SpaceSettings', () => ({ default: ({ onChanged, embedded }: { onChanged: () => void; embedded: boolean }) => <button onClick={onChanged}>{embedded ? 'Save embedded settings' : 'Page'}</button> }));
vi.mock('../../../t', () => ({ t: (key: string, params?: { name: string }) => params ? `${key}: ${params.name}` : key }));
beforeEach(() => {
  visit.mockClear();
  forgetPendingConfirm();
  HTMLDialogElement.prototype.showModal = function () { this.setAttribute('open', ''); };
  const seed = document.createElement('script');
  seed.type = 'application/json';
  seed.dataset.page = '';
  seed.textContent = JSON.stringify({ version: 'test-version' });
  document.body.append(seed);
});
afterEach(() => { cleanup(); document.querySelector('script[data-page]')?.remove(); vi.unstubAllGlobals(); forgetPendingConfirm(); });
it('loads the named embedded settings with the current Inertia version and refreshes after a write', async () => {
  const fetcher = vi.fn().mockResolvedValue({ ok: true, headers: new Headers({ 'X-Inertia': 'true' }), json: async () => ({ component: 'App/SpaceSettings', props: { crumb: 'My tasks' } }) });
  vi.stubGlobal('fetch', fetcher);
  const close = vi.fn();
  render(<SpaceSettingsModal href="/mine/settings" label="Settings" onClose={close} />);
  await screen.findByRole('button', { name: 'Save embedded settings' });
  expect(fetcher).toHaveBeenCalledWith('/mine/settings', expect.objectContaining({ headers: expect.objectContaining({ 'X-Inertia-Version': 'test-version', 'X-Inertia': 'true' }) }));
  expect(screen.getByRole('heading').textContent).toBe('settings_for: My tasks');
  expect(screen.getByRole('link', { name: 'open_in_page' }).getAttribute('data-tip')).toBe('open_in_page');
  fireEvent.click(screen.getByRole('button', { name: 'Save embedded settings' }));
  fireEvent.click(screen.getByRole('button', { name: 'close_panel' }));
  expect(close).toHaveBeenCalledOnce();
  expect(visit).toHaveBeenCalledWith(window.location.href, { preserveState: true, preserveScroll: true });
});
it('ignores a response after the dialog unmounts', async () => {
  let resolve!: (value: unknown) => void;
  vi.stubGlobal('fetch', vi.fn(() => new Promise((done) => { resolve = done; })));
  const view = render(<SpaceSettingsModal href="/mine/settings" label="Settings" onClose={vi.fn()} />);
  view.unmount();
  await act(async () => resolve({ ok: true, headers: new Headers({ 'X-Inertia': 'true' }), json: async () => ({ component: 'App/SpaceSettings', props: { crumb: 'My tasks' } }) }));
  expect(screen.queryByRole('dialog')).toBeNull();
});

it('initially focuses the heading and restores the opener without disabling action focus', async () => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, headers: new Headers({ 'X-Inertia': 'true' }), json: async () => ({ component: 'App/SpaceSettings', props: { crumb: 'My tasks' } }) }));
  // Match native dialog focus: showModal chooses the first focusable action.
  HTMLDialogElement.prototype.showModal = function () {
    this.setAttribute('open', '');
    this.querySelector<HTMLElement>('a[href], button')?.focus();
  };
  const opener = document.createElement('button');
  document.body.append(opener);
  opener.focus();
  const view = render(<SpaceSettingsModal href="/mine/settings" label="Settings" onClose={vi.fn()} />);
  expect(document.activeElement).toBe(screen.getByRole('heading'));
  await screen.findByRole('button', { name: 'Save embedded settings' });
  expect(document.activeElement).toBe(screen.getByRole('heading'));
  const openPage = screen.getByRole('link', { name: 'open_in_page' });
  openPage.focus();
  expect(document.activeElement).toBe(openPage);
  expect(openPage.tabIndex).toBe(0);
  view.unmount();
  expect(document.activeElement).toBe(opener);
  opener.remove();
});

// ---------------------------------------------------------------------------
// The overlay seam — round 5's adversarial review, finding 4.
//
// ⚠️ A NATIVE `<dialog>` NEEDS THE MARK MORE THAN A PORTALLED `<div>` DOES,
// NOT LESS. `showModal()` puts this element in the browser's TOP LAYER, above
// every `z-index` on the document. With no mark, `shortcuts.ts`'s `covered()`
// answered false, `q` opened quick add into `<body>` — which paints BELOW the
// top layer — and quick add's own `sweepInert()` walked `document.body
// .children` and marked this open `<dialog>` `inert`. Both halves dead to the
// pointer at once, with only Escape to recover and nothing on screen saying so.
//
// ⚠️ THE ACCEPTANCE CHECK IS THE MUTATION. Take `{...{ [OVERLAY_ATTR]: '' }}`
// off the `<dialog>` and every test below must fail.
// ---------------------------------------------------------------------------

function openModal(): HTMLElement {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, headers: new Headers({ 'X-Inertia': 'true' }), json: async () => ({ component: 'App/SpaceSettings', props: { crumb: 'My tasks' } }) }));
  render(<SpaceSettingsModal href="/mine/settings" label="Settings" onClose={vi.fn()} />);

  return document.querySelector('.piju-space-settings-modal') as HTMLElement;
}

describe('the overlay seam', () => {
  afterEach(() => {
    disarmFences();
  });

  it("is seen by shortcuts.ts's covered(): q and s are swallowed while it is up", () => {
    const opened = armShortcutSeams();

    openModal();

    press('q');
    press('s');

    expect(opened).toEqual([]);
  });

  /** The control: the same two keys reach their seams once the modal is gone. */
  it('and lets both through again the moment it unmounts', () => {
    const opened = armShortcutSeams();

    openModal();
    press('q');
    expect(opened).toEqual([]);

    cleanup();

    press('q');
    press('s');

    expect(opened).toEqual(['q', 's']);
  });

  it("is seen by shortcuts.ts's drawerOnTop(): a Tab-held chord is refused over the panel", () => {
    const fired = armChord();

    addPanel();
    openModal();

    chord();

    expect(fired).toEqual([]);
  });

  it("is seen by cursor/row.ts's elsewhereIsOpen(): an arrow moves nothing on the page", () => {
    const row = addRow();

    openModal();
    press('ArrowDown');

    expect(row.classList.contains('is-cursor')).toBe(false);
  });

  it("is seen by cursor/row.ts's click listener: a press inside it is not a press on the page", () => {
    const pageRow = addRow();
    const inDialog = rowInside(openModal());

    click(inDialog);

    expect(inDialog.classList.contains('is-cursor')).toBe(false);
    expect(pageRow.classList.contains('is-cursor')).toBe(false);
  });

  /**
   * ⚠️ AND THE SWEEP, WHICH IS THE HALF THAT MADE THIS A DEAD SCREEN RATHER
   * THAN A SWALLOWED KEYSTROKE. Driven through the real `sweepInert()`: an
   * overlay that opens over this one walks `document.body.children`, and this
   * `<dialog>` is one of them.
   */
  it('a sweep that runs while it is open leaves it answerable', () => {
    const dialog = openModal();
    const marked = sweepInert(null);

    try {
      expect(dialog.hasAttribute('inert')).toBe(false);
      expect(marked).not.toContain(dialog);
    } finally {
      marked.forEach((node) => node.removeAttribute('inert'));
    }
  });

  /**
   * Item 4 — the live bug: `confirmThen` (delete label/field, regenerate/
   * revoke the publish link, delete space, all raised from inside this
   * modal's own `SpaceSettingsPanes.tsx`) used to portal to `document.body`
   * unconditionally, painting UNDER this `<dialog>`'s browser top layer —
   * present, but unclickable. `ConfirmDialogHost`'s own `confirmHost()` now
   * portals inside the open modal dialog instead.
   *
   * ⚠️ THE ACCEPTANCE CHECK IS THE MUTATION, this describe block's own rule
   * — see this file's own note above `openModal()`.
   */
  it('a confirm raised while it is open mounts INSIDE this dialog, not beside it', async () => {
    const dialog = openModal();
    render(<ConfirmDialogHost />);
    let promise!: Promise<boolean>;

    act(() => { promise = askConfirm({ title: 'Delete this label?' }); });
    const question = await screen.findByTestId('piju-confirm-dialog');

    expect(dialog.contains(question)).toBe(true);
    expect(document.body.contains(question)).toBe(true);

    act(() => { answerConfirm(false); });
    await promise;
  });
});
