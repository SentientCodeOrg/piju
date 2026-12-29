import { useState } from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { openUrl } from '@tauri-apps/plugin-opener';
import { storedAppearance } from '@piju/core/store/store';
import { DesktopWork } from '../../screens/DesktopWork';
import { DEFAULT_LOOK, parseLook, saveLook, type DesktopLook } from '../../look';
import { localDb, TODAY } from '../../views/__tests__/fixture';
import type { LocaleSwitch } from '../../App';

vi.mock('@tauri-apps/plugin-opener', () => ({ openUrl: vi.fn(async () => {}), openPath: vi.fn(async () => {}) }));

afterEach(() => { cleanup(); vi.mocked(openUrl).mockClear(); });

type LocalDb = Awaited<ReturnType<typeof localDb>>;

// `hr`: a tag the server knows and this build cannot draw — never offered.
const LOCALES = { locale: 'en', languages: ['en', 'es', 'it', 'hr'], language_names: { en: 'English', es: 'Español', it: 'Italiano', hr: 'Hrvatski' } };
// Settings › Profile's read (A1) — the account's own transport, which the Profile row needs to open here.
const PROFILE = async () => ({ status: 200, headers: {}, body: { profile: { id: 7, name: 'Ada Lovelace', email: 'ada@example.test', timezone: null } } });
type Languages = { online?: boolean; mutationsLocked?: boolean; onLanguage?(tag: string): Promise<LocaleSwitch>; reportBug?: Parameters<typeof DesktopWork>[0]['reportBug'] };

function Host({ db, onSignOut, online = false, mutationsLocked, onLanguage, reportBug }: { db: LocalDb; onSignOut(): void } & Languages) {
  const [look, setLook] = useState<DesktopLook>(DEFAULT_LOOK);
  return <DesktopWork db={db} today={TODAY} online={online} mutationsLocked={mutationsLocked} accountLabel="Ada Lovelace" onSignOut={onSignOut} locales={LOCALES} onLanguage={onLanguage} transport={PROFILE} reportBug={reportBug}
    look={look} onLook={async wanted => { setLook(await saveLook(db, null, look, wanted)); }} />;
}

async function open(onSignOut = vi.fn(), languages: Languages = {}) {
  const db = await localDb();
  render(<Host db={db} onSignOut={onSignOut} {...languages} />);
  const trigger = await screen.findByRole('button', { name: 'Ada Lovelace' });
  fireEvent.click(trigger);
  return { db, trigger, menu: document.querySelector('.user-menu-dropdown')! };
}

/** A row's own words: the language row's, not its submenu's too. */
const said = (item: Element) => (item.querySelector('.current-language') ?? item).textContent?.trim();
const row = (text: string) => [...document.querySelectorAll<HTMLElement>('.user-menu .menu-item')].find(item => said(item) === text)!;

describe('the account menu', () => {
  it('is the web\'s card at the rail\'s foot, listing the web\'s rows — and the old label and foot rows are gone', async () => {
    const { trigger, menu } = await open();

    expect(trigger.closest('[data-rail-user-slot]')).not.toBeNull();
    expect(trigger.textContent).toContain('AL');
    expect(menu.classList.contains('open')).toBe(true);
    expect([...document.querySelectorAll('.user-menu .menu-item')].map(said))
      .toEqual(['Profile', 'Security', 'Appearance', 'Stats', 'Workspace settings', 'Take the tour', 'English', 'Sign out']);
    expect([...document.querySelectorAll('.theme-segment-item')].map(item => item.textContent?.trim())).toEqual(['System', 'Light', 'Dark']);

    expect(screen.getByRole('banner').textContent).not.toContain('Ada Lovelace');
    expect(document.querySelector('.desktop-account')).toBeNull();
    expect(document.querySelector('[data-rail-link][data-nav-key="appearance"], [data-rail-link][data-nav-key="sign-out"]')).toBeNull();
  });

  it('offers the bug report only with somewhere to send it, and opens the dialog in place — never the browser', async () => {
    // The row replaced the floating button that sat over every row's actions.
    await open(vi.fn(), { reportBug: vi.fn(async () => ({ status: 201, body: { ok: true } })) });
    const report = document.querySelector<HTMLButtonElement>('.user-menu .bug-report-item')!;
    expect(report.querySelector('i.fa-bug')).not.toBeNull();
    expect(document.querySelector('.bug-report-fab')).toBeNull();

    fireEvent.click(report);

    expect(await screen.findByTestId('bug-report-modal')).toBeTruthy();
    expect(openUrl).not.toHaveBeenCalled();
    expect(document.querySelector('.user-menu-dropdown')?.classList.contains('open')).toBe(false);
  });

  it('starts the walkthrough with the desktop\'s own card in it, and gives the focus back', async () => {
    const { trigger } = await open();
    fireEvent.click(document.querySelector('.user-menu .tour-item')!);

    expect(await screen.findByTestId('tour')).toBeTruthy();
    expect(screen.getByText('1 of 9')).toBeTruthy();
    fireEvent.click(screen.getByTestId('tour-leave'));
    expect(screen.queryByTestId('tour')).toBeNull();
    expect(document.activeElement).toBe(trigger);
  });

  it('shuts on Escape with focus back on the card, and on an outside click', async () => {
    const { trigger, menu } = await open();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(menu.classList.contains('open')).toBe(false);
    expect(document.activeElement).toBe(trigger);

    fireEvent.click(trigger);
    expect(menu.classList.contains('open')).toBe(true);
    fireEvent.click(document.body);
    expect(menu.classList.contains('open')).toBe(false);
  });

  it('opens Security, a browser row (decision 8), in the browser; Profile opens this app\'s own Settings', async () => {
    const { trigger, menu } = await open();
    expect(fireEvent.click(row('Security'))).toBe(false);
    expect(openUrl).toHaveBeenLastCalledWith('https://web.piju.app/account/security');
    expect(menu.classList.contains('open')).toBe(false);

    fireEvent.click(trigger);
    expect(fireEvent.click(row('Profile'))).toBe(false);
    expect(await screen.findByRole('dialog', { name: 'Profile' })).toBeTruthy();
    expect(document.querySelector('[data-settings-pane="account-profile"]')).not.toBeNull();
    expect(openUrl).toHaveBeenCalledTimes(1);
  });

  // B3: the web's language submenu, answered by this app's own switch.
  const answers = () => [...document.querySelectorAll<HTMLButtonElement>('.language-submenu-item')];

  it('lists the cached languages by their own names, the drawn one marked, and switches on a press', async () => {
    const onLanguage = vi.fn(async () => 'switched' as const);
    const { menu } = await open(vi.fn(), { online: true, onLanguage });
    fireEvent.click(row('English'));
    expect(row('English').getAttribute('aria-expanded')).toBe('true');
    expect(answers().map(item => [item.textContent?.trim(), item.getAttribute('aria-current'), item.disabled])).toEqual([
      ['English', 'true', false], ['Español', null, false], ['Italiano', null, false],
    ]);
    // A form submit on the web: here it must not post, nor open the browser.
    expect(fireEvent.click(answers()[2]!)).toBe(false);
    expect(onLanguage).toHaveBeenCalledExactlyOnceWith('it');
    expect(openUrl).not.toHaveBeenCalled();
    expect(menu.classList.contains('open')).toBe(false);
  });

  it('offline, the answers are enabled and a press still calls switchLocale (queued, not a server write)', async () => {
    const onLanguage = vi.fn(async () => 'switched' as const);
    await open(vi.fn(), { online: false, onLanguage });
    fireEvent.click(row('English'));
    expect(answers().map(item => [item.disabled, item.title])).toEqual([[false, ''], [false, ''], [false, '']]);
    fireEvent.click(answers()[2]!);
    expect(onLanguage).toHaveBeenCalledExactlyOnceWith('it');
  });

  it('parked (mutationsLocked), every answer is disabled and says it needs a connection', async () => {
    const onLanguage = vi.fn(async () => 'switched' as const);
    await open(vi.fn(), { online: false, mutationsLocked: true, onLanguage });
    fireEvent.click(row('English'));
    expect(answers().map(item => [item.disabled, item.title])).toEqual([
      [true, 'Needs a connection'], [true, 'Needs a connection'], [true, 'Needs a connection'],
    ]);
    fireEvent.click(answers()[2]!);
    expect(onLanguage).not.toHaveBeenCalled();
  });

  it('says why a switch was refused (quick add busy) or failed (the web\'s failed-save line)', async () => {
    const onLanguage = vi.fn<(tag: string) => Promise<LocaleSwitch>>(async () => 'busy');
    const { trigger } = await open(vi.fn(), { online: true, onLanguage });
    fireEvent.click(row('English'));
    fireEvent.click(answers()[2]!);
    expect(await screen.findByText('Finish or close quick add first — attachments may still be uploading.')).toBeTruthy();
    onLanguage.mockResolvedValueOnce('failed');
    fireEvent.click(trigger);
    fireEvent.click(row('English'));
    fireEvent.click(answers()[1]!);
    expect(await screen.findByText('That could not be saved. Check your connection and try again.')).toBeTruthy();
    expect(onLanguage.mock.calls).toEqual([['it'], ['es']]);
  });

  it('answers Stats with the desktop\'s own screen, not the browser', async () => {
    await open();
    expect(fireEvent.click(row('Stats'))).toBe(false);
    expect(await screen.findByTestId(/^stats-(tile-|offline)/)).toBeTruthy(); // the bar names it, no second <h1>
    expect(openUrl).not.toHaveBeenCalledWith('https://web.piju.app/stats');
  });

  it('answers Appearance with the desktop\'s own screen, and the theme segment with the desktop\'s own write', async () => {
    const { db } = await open();
    expect(fireEvent.click(row('Appearance'))).toBe(false);
    expect(await screen.findByRole('dialog', { name: 'Appearance' })).toBeTruthy();
    expect(openUrl).not.toHaveBeenCalled();

    fireEvent.click(document.querySelector('.theme-segment-item[value="dark"]')!);
    await waitFor(async () => expect(parseLook(await storedAppearance(db))).toEqual({ ...DEFAULT_LOOK, theme: 'dark' }));
    await waitFor(() => expect(document.querySelector('.theme-segment-item[value="dark"]')?.getAttribute('aria-current')).toBe('true'));
  });

  it('signs out through the desktop\'s own flow', async () => {
    const onSignOut = vi.fn();
    await open(onSignOut);
    expect(fireEvent.click(row('Sign out'))).toBe(false);
    expect(onSignOut).toHaveBeenCalledOnce();
    expect(openUrl).not.toHaveBeenCalled();
  });
});
