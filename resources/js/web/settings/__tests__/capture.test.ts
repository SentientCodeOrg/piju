/**
 * `capture.ts` — the capture-phase click listener that turns a plain click on
 * a settings tab's link into `openSettings()`. dev-docs/2026-09-05-react-
 * settings-dialog.md §3.1.
 */

import { afterEach, describe, expect, it, vi } from 'vitest';

import { installSettingsCapture } from '../capture';
import { forgetSettingsOpen, readSettingsOpen } from '../open';

const TABS = [
  { key: 'account-profile', path: '/account/profile' },
  { key: 'account-security', path: '/account/security' },
];

function link(href: string, attrs: Record<string, string> = {}): HTMLAnchorElement {
  const el = document.createElement('a');
  el.setAttribute('href', href);

  for (const [name, value] of Object.entries(attrs)) {
    el.setAttribute(name, value);
  }

  document.body.appendChild(el);

  return el;
}

function click(el: Element, init: MouseEventInit = {}): MouseEvent {
  const event = new MouseEvent('click', { bubbles: true, cancelable: true, button: 0, ...init });

  el.dispatchEvent(event);

  return event;
}

afterEach(() => {
  forgetSettingsOpen();
  document.body.innerHTML = '';
  delete (window as { UIkit?: unknown }).UIkit;
});

describe('installSettingsCapture', () => {
  it('opens the tab on a plain click, and claims the click', () => {
    const uninstall = installSettingsCapture(TABS);
    const el = link('/account/profile');

    const event = click(el);

    expect(event.defaultPrevented).toBe(true);
    expect(readSettingsOpen()).toEqual({ tab: 'account-profile' });

    uninstall();
  });

  it('lets a cmd/ctrl click and a middle click through, untouched', () => {
    const uninstall = installSettingsCapture(TABS);
    const el = link('/account/profile');

    const cmdClick = click(el, { metaKey: true });
    expect(cmdClick.defaultPrevented).toBe(false);

    const ctrlClick = click(el, { ctrlKey: true });
    expect(ctrlClick.defaultPrevented).toBe(false);

    const middleClick = click(el, { button: 1 });
    expect(middleClick.defaultPrevented).toBe(false);

    expect(readSettingsOpen()).toEqual({ tab: null });

    uninstall();
  });

  it('lets a shift or alt click through as well', () => {
    const uninstall = installSettingsCapture(TABS);
    const el = link('/account/profile');

    expect(click(el, { shiftKey: true }).defaultPrevented).toBe(false);
    expect(click(el, { altKey: true }).defaultPrevented).toBe(false);
    expect(readSettingsOpen()).toEqual({ tab: null });

    uninstall();
  });

  it('lets target="_blank" through, the vanilla\'s own swallowed defect', () => {
    const uninstall = installSettingsCapture(TABS);
    const el = link('/account/profile', { target: '_blank' });

    const event = click(el);

    expect(event.defaultPrevented).toBe(false);
    expect(readSettingsOpen()).toEqual({ tab: null });

    uninstall();
  });

  it('lets a download link through', () => {
    const uninstall = installSettingsCapture(TABS);
    const el = link('/account/profile', { download: '' });

    const event = click(el);

    expect(event.defaultPrevented).toBe(false);
    expect(readSettingsOpen()).toEqual({ tab: null });

    uninstall();
  });

  it('reads the hash as the anchor', () => {
    const uninstall = installSettingsCapture(TABS);
    const el = link('/account/security#passkeys');

    click(el);

    expect(readSettingsOpen()).toEqual({ tab: 'account-security', anchor: 'passkeys' });

    uninstall();
  });

  it('leaves a link whose path is no tab entirely alone', () => {
    const uninstall = installSettingsCapture(TABS);
    const el = link('/spaces');

    const event = click(el);

    expect(event.defaultPrevented).toBe(false);
    expect(readSettingsOpen()).toEqual({ tab: null });

    uninstall();
  });

  it('leaves a cross-origin link alone', () => {
    const uninstall = installSettingsCapture(TABS);
    const el = link('https://elsewhere.test/account/profile');

    const event = click(el);

    expect(event.defaultPrevented).toBe(false);
    expect(readSettingsOpen()).toEqual({ tab: null });

    uninstall();
  });

  it('removes the listener once uninstalled', () => {
    const uninstall = installSettingsCapture(TABS);
    uninstall();

    const el = link('/account/profile');
    const event = click(el);

    expect(event.defaultPrevented).toBe(false);
    expect(readSettingsOpen()).toEqual({ tab: null });
  });

  it('closes an enclosing offcanvas through a stubbed window.UIkit', () => {
    const hide = vi.fn();
    const offcanvas = vi.fn(() => ({ hide }));
    (window as unknown as { UIkit: { offcanvas: typeof offcanvas } }).UIkit = { offcanvas };

    const sheet = document.createElement('div');
    sheet.className = 'uk-offcanvas';
    document.body.appendChild(sheet);

    const el = document.createElement('a');
    el.setAttribute('href', '/account/profile');
    sheet.appendChild(el);

    const uninstall = installSettingsCapture(TABS);

    click(el);

    expect(offcanvas).toHaveBeenCalledWith(sheet);
    expect(hide).toHaveBeenCalledTimes(1);
    expect(readSettingsOpen()).toEqual({ tab: 'account-profile' });

    uninstall();
  });

  it('does not reach for UIkit when the click is outside any offcanvas', () => {
    const offcanvas = vi.fn(() => ({ hide: vi.fn() }));
    (window as unknown as { UIkit: { offcanvas: typeof offcanvas } }).UIkit = { offcanvas };

    const uninstall = installSettingsCapture(TABS);
    const el = link('/account/profile');

    click(el);

    expect(offcanvas).not.toHaveBeenCalled();

    uninstall();
  });

  it('closes an open account menu drawn as Blade markup before opening the dialog', () => {
    const menu = document.createElement('div');
    menu.className = 'user-menu-dropdown open';
    document.body.appendChild(menu);

    const button = document.createElement('button');
    button.className = 'user-menu-button';
    button.setAttribute('aria-expanded', 'true');
    menu.appendChild(button);

    const el = document.createElement('a');
    el.setAttribute('href', '/account/profile');
    menu.appendChild(el);

    const uninstall = installSettingsCapture(TABS);

    click(el);

    expect(menu.className).not.toContain('open');
    expect(button.getAttribute('aria-expanded')).toBe('false');
    expect(readSettingsOpen()).toEqual({ tab: 'account-profile' });

    uninstall();
  });

  it('closes an open account menu drawn as React markup (data-chrome-react) the same way', () => {
    const menu = document.createElement('div');
    menu.className = 'user-menu-dropdown js-user-menu open';
    menu.setAttribute('data-chrome-react', '');
    document.body.appendChild(menu);

    const button = document.createElement('button');
    button.className = 'user-menu-button';
    button.setAttribute('aria-expanded', 'true');
    menu.appendChild(button);

    const el = document.createElement('a');
    el.setAttribute('href', '/account/profile');
    menu.appendChild(el);

    const uninstall = installSettingsCapture(TABS);

    click(el);

    expect(menu.className).not.toContain('open');
    expect(button.getAttribute('aria-expanded')).toBe('false');
    expect(readSettingsOpen()).toEqual({ tab: 'account-profile' });

    uninstall();
  });
});
