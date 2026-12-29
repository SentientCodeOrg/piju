import { act, cleanup, fireEvent, render, renderHook, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { openUrl } from '@tauri-apps/plugin-opener';
import { httpTransport } from '@piju/core/wire/transport';
import { ProfileError, readProfile, uploadPhoto } from '@piju/core/wire/profile';
import { saveProfilePreferences } from '@piju/core/actions/write';
import { DesktopTheme } from '../../DesktopTheme';
import { DesktopWork } from '../DesktopWork';
import { Settings, bearerSender, settingsTransport, type SettingsTab } from '../Settings';
import { SettingsProfile } from '../SettingsProfile';
import type { ProfilePreferenceEdits } from '@piju/core/actions/write';
import type { LocaleSwitch } from '../../App';
import { Shortcuts } from '../Shortcuts';
import { flash } from '../../chrome/FlashHost';
import { DEFAULT_LOOK } from '../../look';
import { GALA } from '@piju/core/view/__tests__/world';
import { localDb, TODAY } from '../../views/__tests__/fixture';
import { useSettingsForm } from '../../../../../resources/js/web/settings/useSettingsForm';

/** A1 of `dev-docs/2026-09-24-desktop-settings-and-language.md`: the frame, the sender port, Profile and the Desktop tab. */
vi.mock('@tauri-apps/plugin-opener', () => ({ openUrl: vi.fn(async () => {}), openPath: vi.fn(async () => {}) }));
vi.mock('../../chrome/FlashHost', async importOriginal => ({ ...await importOriginal<typeof import('../../chrome/FlashHost')>(), flash: vi.fn() }));
const rust = vi.hoisted(() => ({ login: false, refuse: false, calls: [] as unknown[], heard: new Map<string, (event: { payload: unknown }) => void>() }));
vi.mock('@tauri-apps/api/core', async importOriginal => ({
  ...await importOriginal<typeof import('@tauri-apps/api/core')>(),
  invoke: async (command: string, args?: { on?: boolean }) => {
    rust.calls.push([command, args]);
    if (command === 'shortcuts') return [];
    if (command === 'focus_alerts') return true;
    if (command === 'autostart_get') return rust.login;
    if (command === 'autostart_set') {
      if (rust.refuse) throw 'unchanged';
      rust.login = args?.on === true;
      return rust.login;
    }
    return null;
  },
}));
vi.mock('@tauri-apps/api/event', () => ({
  emitTo: async () => {},
  listen: async (name: string, callback: (event: { payload: unknown }) => void) => { rust.heard.set(name, callback); return () => rust.heard.delete(name); },
}));

const PERSON = { id: 7, name: 'Ada', initials: 'A', email: 'ada@example.test', timezone: 'Europe/Rome', timezone_auto: false, username: 'ada',
  language: 'en', languages: ['en', 'it', 'es'], has_photo: false, week_start: 'monday', time_format: 'auto' };

/** The real bearer transport over a recorded `fetch`. */
function wire(answer: (url: string, init: RequestInit) => Response = () => new Response(JSON.stringify({ profile: PERSON }))) {
  const sent: { url: string; method: string; auth: string | undefined; key: string | undefined; body: unknown }[] = [];
  const fetch = vi.fn(async (url: string, init: RequestInit) => {
    const headers = init.headers as Record<string, string>;
    sent.push({ url, method: init.method ?? 'GET', auth: headers.Authorization, key: headers['X-Idempotency-Key'], body: init.body ? JSON.parse(init.body as string) : undefined });
    return answer(url, init);
  });
  const park = vi.fn();
  const bare = httpTransport({ baseUrl: 'https://web.piju.app', token: 'tok', fetch: fetch as never });
  return { sent, park, bare, transport: settingsTransport(bare, park) };
}

let accounts = 0;
beforeEach(() => { rust.login = false; rust.refuse = false; rust.calls = []; rust.heard.clear(); vi.mocked(flash).mockClear(); accounts += 1; });
afterEach(() => { cleanup(); vi.mocked(openUrl).mockClear(); });

function frame(tab: SettingsTab, online: boolean, onTab = vi.fn()) {
  const panes = {
    'account-profile': <p>profile pane</p>, 'account-appearance': <p>appearance pane</p>, desktop: <p>desktop pane</p>,
    'account-notifications': <p>notifications pane</p>, 'account-new-tasks': <p>new tasks pane</p>, 'account-goals': <p>goals pane</p>,
    'account-habits': <p>habits pane</p>, 'account-email': <p>email pane</p>, 'account-focus': <p>focus pane</p>,
    'account-calendar-feeds': <p>calendars pane</p>,
  };
  return render(<DesktopTheme><Settings tab={tab} onTab={onTab} online={online} panes={panes} onClose={vi.fn()} /></DesktopTheme>);
}

describe('the settings frame', () => {
  it('draws the web\'s rail — its sections and its order — plus the desktop\'s own tab', () => {
    frame('account-appearance', true);
    const rows = [...document.querySelector('[data-testid="settings-rail-tabs"]')!.children].map(one => one.textContent);
    expect(rows).toEqual(['Account', 'Profile', 'Security', 'Preferences', 'Appearance', 'Notifications', 'New tasks', 'Goals', 'Focus', 'Habits',
      'Desktop app', 'Connections', 'Calendars', 'Email to task']);
    expect(screen.getByRole('dialog', { name: 'Appearance' })).toBeTruthy();
    expect(screen.getByText('How your screens look — yours alone')).toBeTruthy();
    // The web's head: the dateline and the ✕ — and no "open as a page", which this app has no page for.
    expect(screen.getByTestId('settings-close')).toBeTruthy();
    expect(screen.queryByText('Open as a page')).toBeNull();
  });

  it('a browser row opens the web, an app row opens here', () => {
    const onTab = vi.fn();
    frame('account-appearance', true, onTab);
    fireEvent.click(screen.getByText('Security'));
    expect(openUrl).toHaveBeenCalledExactlyOnceWith('https://web.piju.app/account/security');
    // Calendars is mirrored as of A3 — it mounts here now, like Desktop app, rather than opening the browser.
    fireEvent.click(screen.getByText('Calendars'));
    expect(onTab).toHaveBeenCalledWith('account-calendar-feeds');
    fireEvent.click(screen.getByText('Goals'));
    expect(onTab).toHaveBeenCalledWith('account-goals');
    expect(openUrl).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByText('Desktop app'));
    expect(onTab).toHaveBeenCalledWith('desktop');
  });

  it('offline, greys a mirrored tab under "Needs a connection"; the Desktop tab stays live', () => {
    const { unmount } = frame('account-notifications', false);
    const pane = document.querySelector('[data-settings-pane="account-notifications"]')!;
    expect(pane.hasAttribute('inert')).toBe(true);
    expect(screen.getByText('Needs a connection')).toBeTruthy();
    expect(pane.textContent).toBe('notifications pane');
    unmount();

    frame('desktop', false);
    expect(document.querySelector('[data-settings-pane="desktop"]')!.hasAttribute('inert')).toBe(false);
    expect(screen.queryByText('Needs a connection')).toBeNull();
    cleanup();
    frame('account-profile', true);
    expect(document.querySelector('[data-settings-pane="account-profile"]')!.hasAttribute('inert')).toBe(false);
  });

  it('offline, the Profile tab is NOT mirrored: no inert pane, no frame-level sentence (the tab greys its own identity fields)', () => {
    frame('account-profile', false);
    expect(document.querySelector('[data-settings-pane="account-profile"]')!.hasAttribute('inert')).toBe(false);
    expect(screen.queryByText('Needs a connection')).toBeNull();
  });

  it('offline, greys every A2 mirrored tab (Notifications, New tasks, Goals, Habits, Mail to task) — Focus stays live', () => {
    for (const tab of ['account-notifications', 'account-new-tasks', 'account-goals', 'account-habits', 'account-email'] as const) {
      const { unmount } = frame(tab, false);
      expect(document.querySelector(`[data-settings-pane="${tab}"]`)!.hasAttribute('inert')).toBe(true);
      expect(screen.getByText('Needs a connection')).toBeTruthy();
      unmount();
    }

    frame('account-focus', false);
    expect(document.querySelector('[data-settings-pane="account-focus"]')!.hasAttribute('inert')).toBe(false);
    expect(screen.queryByText('Needs a connection')).toBeNull();
  });
});

describe('the modal\'s Escape (M1, L1, L2)', () => {
  function frameWithPane(pane: React.ReactNode, online = true, onClose = vi.fn(), tab: SettingsTab = 'account-profile') {
    const panes = {
      'account-profile': <p>profile pane</p>, 'account-notifications': <p>notifications pane</p>, [tab]: pane, 'account-appearance': <p>appearance pane</p>, desktop: <p>desktop pane</p>,
      'account-new-tasks': <p>new tasks pane</p>, 'account-goals': <p>goals pane</p>,
      'account-habits': <p>habits pane</p>, 'account-email': <p>email pane</p>, 'account-focus': <p>focus pane</p>,
      'account-calendar-feeds': <p>calendars pane</p>,
    };
    render(<DesktopTheme><Settings tab={tab} onTab={vi.fn()} online={online} panes={panes} onClose={onClose} /></DesktopTheme>);
    return { onClose };
  }

  it('with the timezone list open, the first Escape closes only the list — an unsaved edit survives; the second closes the modal', async () => {
    const { transport } = wire();
    const onClose = vi.fn();
    frameWithPane(<SettingsProfile transport={transport} account={`account-esc-${accounts}`} online languages={[]} />, true, onClose);
    const name = await screen.findByTestId('account-profile-full-name');
    fireEvent.change(name, { target: { value: 'Ada L' } });
    const zone = screen.getByTestId('account-profile-timezone');
    fireEvent.focus(zone);
    expect(screen.getByRole('listbox')).toBeTruthy();

    fireEvent.keyDown(zone, { key: 'Escape' });
    expect(screen.queryByRole('listbox')).toBeNull();
    expect(onClose).not.toHaveBeenCalled();
    expect((screen.getByTestId('account-profile-full-name') as HTMLInputElement).value).toBe('Ada L');

    fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('a bare Escape (⌘W\'s own synthetic one, dispatched on the active element) closes the modal too', () => {
    const onClose = vi.fn();
    frameWithPane(<p>profile pane</p>, true, onClose);
    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape', bubbles: true, cancelable: true });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('stops the keystroke from also reaching a document-capture Escape listener underneath (Habits\' panels, ReleasePanel)', () => {
    const onClose = vi.fn();
    const underneath = vi.fn();
    // Habits' own listeners bind on `document` in BUBBLE — `Habits.tsx`'s
    // `sheet`/`pauseId`/`note` effects, none of which pass `true`.
    document.addEventListener('keydown', underneath);
    frameWithPane(<p>profile pane</p>, true, onClose);
    // ⚠️ NOT `document.activeElement` (the rail's search box, focused on
    // open): `react-native-web`'s `TextInput` already stops every keydown it
    // sees at the target, which would pass this test even without the fix
    // under review — it never reaches document's bubble phase either way.
    // The close button carries no such behaviour of its own.
    fireEvent.keyDown(screen.getByTestId('settings-close'), { key: 'Escape' });
    document.removeEventListener('keydown', underneath);
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(underneath).not.toHaveBeenCalled();
  });

  it('the Tab trap skips an element inside an `inert` mirrored pane — offline, greyed — when cycling to the last focusable', () => {
    const onClose = vi.fn();
    frameWithPane(<button>inside the stale pane</button>, false, onClose, 'account-notifications');
    // `account-notifications` is mirrored (`MIRRORED`), so offline its pane wears `inert`.
    const staleButton = screen.getByText('inside the stale pane');
    expect(staleButton.closest('[inert]')).not.toBeNull();
    // The mount effect already focused the box's first focusable element.
    const first = document.activeElement;
    fireEvent.keyDown(first!, { key: 'Tab', shiftKey: true });
    // Without the `[inert]` filter, Shift+Tab from the first focusable element
    // wraps to the stale button (which `querySelectorAll` still sees, though
    // jsdom does not implement `inert`'s own focus refusal) instead of a
    // genuinely reachable one.
    expect(document.activeElement).not.toBe(staleButton);
  });
});

describe('the sender port', () => {
  const form = (action: string, transport: ReturnType<typeof wire>['transport'], onAnswer = vi.fn()) => renderHook(() => useSettingsForm({
    tab: `a1-${action}`, initial: { quiet: true, days: ['mon', 'tue'] }, action, onAnswer, send: bearerSender(transport),
  }));

  it('sends to /api/v1 + the path and query — never the action\'s host — with the bearer, a key, as JSON', async () => {
    const { sent, transport } = wire(() => new Response(JSON.stringify({ ok: true, message: 'Saved.', status: 'success' })));
    const onAnswer = vi.fn();
    const { result } = form('https://elsewhere.example/account/calendar-feeds?section=google', transport, onAnswer);
    await act(async () => { await result.current.submit(); });
    expect(sent).toEqual([{ url: 'https://web.piju.app/api/v1/account/calendar-feeds?section=google', method: 'POST', auth: 'Bearer tok',
      key: expect.stringMatching(/^[0-9a-f-]{36}$/), body: { quiet: '1', days: ['mon', 'tue'] } }]);
    expect(onAnswer).toHaveBeenCalledWith({ ok: true, message: 'Saved.', status: 'success' });
  });

  it('a read-only pairing\'s 403 says so', async () => {
    const { transport } = wire(() => new Response('Forbidden', { status: 403 }));
    const onAnswer = vi.fn();
    const { result } = form('/account/habits', transport, onAnswer);
    await act(async () => { await result.current.submit(); });
    expect(onAnswer).toHaveBeenCalledWith({ ok: false, message: 'This device was paired to read only, so it cannot change settings.' });
  });

  it('a 401 parks — never a sign-out — and never navigates the window', async () => {
    const { park, transport } = wire(() => new Response('{}', { status: 401 }));
    const was = window.location;
    const assign = vi.fn();
    Object.defineProperty(window, 'location', { value: { assign }, writable: true, configurable: true });
    const { result } = form('/account/habits', transport);
    await act(async () => { expect(await result.current.submit()).toEqual({ ok: false, message: null }); });
    expect(park).toHaveBeenCalledTimes(1);
    expect(assign).not.toHaveBeenCalled();
    Object.defineProperty(window, 'location', { value: was, writable: true, configurable: true });
  });

  it('in the app, Settings\' 401 parks the coordinator and keeps the account', async () => {
    const { bare } = wire(() => new Response('{}', { status: 401 }));
    const onCredentialRejected = vi.fn();
    const onSignOut = vi.fn();
    render(<DesktopWork db={await localDb()} today={TODAY} online look={DEFAULT_LOOK} onLook={() => undefined} transport={bare}
      onSignOut={onSignOut} onCredentialRejected={onCredentialRejected} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Signed in' }));
    fireEvent.click(screen.getByRole('link', { name: 'Profile' }));
    await waitFor(() => expect(onCredentialRejected).toHaveBeenCalled());
    expect(onSignOut).not.toHaveBeenCalled();
  });
});

describe('Settings › Profile', () => {
  const mount = (transport: ReturnType<typeof wire>['transport'], extra: Partial<Parameters<typeof SettingsProfile>[0]> = {}) => {
    const onPreferences = vi.fn(async (_edits: ProfilePreferenceEdits) => 'switched' as LocaleSwitch);
    const props = { transport, account: `account-${accounts}`, online: true, onPreferences, languages: [{ value: 'en', label: 'English' }, { value: 'it', label: 'Italiano' }], ...extra };
    const view = render(<DesktopTheme><SettingsProfile {...props} /></DesktopTheme>);
    return { onPreferences: props.onPreferences, rerender: (more: Partial<typeof props>) => view.rerender(<DesktopTheme><SettingsProfile {...props} {...more} /></DesktopTheme>) };
  };

  it('withdraws the Anthropic consent with one bearer DELETE and then shows it off', async () => {
    const { sent, transport } = wire((url, init) => init.method === 'DELETE' ? new Response(JSON.stringify({ success: true })) : new Response(JSON.stringify({ profile: { ...PERSON, ai_consent: true } })));
    mount(transport);
    fireEvent.click(await screen.findByTestId('account-profile-ai-consent-withdraw'));
    await waitFor(() => expect(screen.queryByTestId('account-profile-ai-consent-withdraw')).toBeNull());
    expect(sent.map(({ url, method, auth }) => ({ url, method, auth })).at(-1)).toEqual({ url: 'https://web.piju.app/api/v1/ai-consent', method: 'DELETE', auth: 'Bearer tok' });
  });

  it('reads the profile and saves an edit through the bearer transport', async () => {
    const { sent, transport } = wire((_url, init) => new Response(JSON.stringify({ profile: init.method === 'PATCH' ? { ...PERSON, name: 'Ada L' } : PERSON })));
    const { onPreferences } = mount(transport);
    fireEvent.change(await screen.findByTestId('account-profile-full-name'), { target: { value: 'Ada L' } });
    fireEvent.click(screen.getByTestId('account-profile-save'));
    await waitFor(() => expect(sent).toHaveLength(2));
    expect(sent.map(({ url, method, auth, body }) => ({ url, method, auth, body }))).toEqual([
      { url: 'https://web.piju.app/api/v1/profile', method: 'GET', auth: 'Bearer tok', body: undefined },
      { url: 'https://web.piju.app/api/v1/profile', method: 'PATCH', auth: 'Bearer tok', body: { name: 'Ada L' } },
    ]);
    expect(onPreferences).not.toHaveBeenCalled();
    expect(flash).toHaveBeenCalledWith('Your profile is saved.', 'success');
    // The address is the browser's (decision 3): no field for it here.
    expect(screen.queryByTestId('account-profile-email')).toBeNull();
    fireEvent.click(screen.getByText('Change in your browser'));
    expect(openUrl).toHaveBeenCalledWith('https://web.piju.app/account/profile');
  });

  it('changes the language through onPreferences, never the PATCH', async () => {
    const { sent, transport } = wire();
    const { onPreferences } = mount(transport);
    fireEvent.click(await screen.findByTestId('account-profile-language-control'));
    fireEvent.click(screen.getByTestId('account-profile-language-option-it'));
    fireEvent.click(screen.getByTestId('account-profile-save'));
    await waitFor(() => expect(onPreferences).toHaveBeenCalledExactlyOnceWith({ language: 'it' }));
    expect(sent.map(one => one.method)).toEqual(['GET']);
  });

  it('draws the suggestions switch on (the server says nothing), and a flip saves through onPreferences', async () => {
    const { sent, transport } = wire();
    const { onPreferences } = mount(transport);
    const toggle = await screen.findByRole('switch', { name: /Suggest finished tasks/ }) as HTMLInputElement;
    expect(toggle.checked).toBe(true);
    fireEvent.click(toggle);
    fireEvent.click(screen.getByTestId('account-profile-save'));
    await waitFor(() => expect(onPreferences).toHaveBeenCalledExactlyOnceWith({ quickAddSuggestions: false }));
    expect(sent.map(one => one.method)).toEqual(['GET']);
  });

  it('a combined save says each part: the name saved, the language refused while quick add is busy — and keeps the pick', async () => {
    const { sent, transport } = wire((_url, init) => new Response(JSON.stringify({ profile: init.method === 'PATCH' ? { ...PERSON, name: 'Ada L' } : PERSON })));
    const onPreferences = vi.fn(async (_edits: ProfilePreferenceEdits) => 'busy' as LocaleSwitch);
    mount(transport, { onPreferences });
    fireEvent.change(await screen.findByTestId('account-profile-full-name'), { target: { value: 'Ada L' } });
    fireEvent.click(screen.getByTestId('account-profile-language-control'));
    fireEvent.click(screen.getByTestId('account-profile-language-option-it'));
    fireEvent.click(screen.getByTestId('account-profile-save'));
    await waitFor(() => expect(flash).toHaveBeenCalledTimes(2));
    expect(vi.mocked(flash).mock.calls).toEqual([['Your profile is saved.', 'success'],
      ['Finish or close quick add first — attachments may still be uploading.', 'danger']]);
    // The pick is still there: Save again tries the language alone.
    fireEvent.click(screen.getByTestId('account-profile-save'));
    await waitFor(() => expect(onPreferences).toHaveBeenCalledTimes(2));
    expect(onPreferences.mock.calls).toEqual([[{ language: 'it' }], [{ language: 'it' }]]);
    expect(sent.map(one => one.method)).toEqual(['GET', 'PATCH']);
  });

  it('a 401 on the read parks', async () => {
    const { park, transport } = wire(() => new Response('{}', { status: 401 }));
    mount(transport);
    await waitFor(() => expect(park).toHaveBeenCalledTimes(1));
  });

  it('reads again when the connection returns', async () => {
    const { sent, transport } = wire();
    const { rerender } = mount(transport, { online: false });
    await act(async () => {});
    expect(sent).toEqual([]);
    expect(screen.queryByTestId('account-profile-full-name')).toBeNull();
    rerender({ online: true });
    expect(await screen.findByTestId('account-profile-full-name')).toBeTruthy();
    expect(sent.map(one => one.method)).toEqual(['GET']);
  });

  it('offline, shows the last values this ACCOUNT read — whatever wraps its transport, and never another account\'s', async () => {
    const first = wire();
    mount(first.transport, { account: 'account-held' });
    await screen.findByTestId('account-profile-full-name');
    cleanup();
    mount(wire().transport, { account: 'account-held', online: false });
    // Name is identity: shown, but as a plain line with no input behind it.
    expect(screen.getByTestId('account-profile-full-name-locked').textContent).toBe('Ada');
    expect(screen.queryByTestId('account-profile-full-name')).toBeNull();
    cleanup();
    mount(wire().transport, { account: 'account-other', online: false });
    expect(screen.queryByTestId('account-profile-full-name-locked')).toBeNull();
  });
});

describe('Settings › Profile offline (offline profile preferences, step 4)', () => {
  const languages = [{ value: 'en', label: 'English' }, { value: 'it', label: 'Italiano' }];
  const base = (extra: Partial<Parameters<typeof SettingsProfile>[0]> = {}) => {
    const onPreferences = vi.fn(async (_edits: ProfilePreferenceEdits) => 'switched' as LocaleSwitch);
    const { sent, transport } = wire();
    const props = { transport, account: `account-offline-${accounts}`, online: false, languages, onPreferences, ...extra };
    return { sent, onPreferences, props, ui: (more: Partial<typeof props> = {}) => <DesktopTheme><SettingsProfile {...props} {...more} /></DesktopTheme> };
  };
  /** One online read first, so `held` has the account's row. */
  async function prime(extra: Partial<Parameters<typeof SettingsProfile>[0]> = {}) {
    const one = base(extra);
    const view = render(one.ui({ online: true }));
    await screen.findByTestId('account-profile-full-name');
    view.unmount();
    one.sent.length = 0;
    return one;
  }

  it('is not inert offline: the week-start select changes, and Save sends onPreferences({weekStart}) and no PATCH', async () => {
    const { ui, sent, onPreferences } = await prime();
    const { container } = render(ui());
    expect(container.querySelector('[inert]')).toBeNull();
    fireEvent.click(screen.getByTestId('account-profile-week-start-control'));
    fireEvent.click(screen.getByTestId('account-profile-week-start-option-sunday'));
    fireEvent.click(screen.getByTestId('account-profile-save'));
    await waitFor(() => expect(onPreferences).toHaveBeenCalledExactlyOnceWith({ weekStart: 'sunday' }));
    expect(sent).toEqual([]);
  });

  it('offline, a name edited while online is not sent: save() drops identity whatever the form holds', async () => {
    const one = await prime();
    const view = render(one.ui({ online: true }));
    // The held row draws at once; the fresh read re-seeds the form, so edit only after it landed.
    await waitFor(() => expect(one.sent.map(each => each.method)).toEqual(['GET']));
    await act(async () => {});
    fireEvent.change(await screen.findByTestId('account-profile-full-name'), { target: { value: 'Ada L' } });
    // Going offline keeps the form (same `reads`); the name is now a locked line, but the dirty value is still in the state.
    view.rerender(one.ui({ online: false }));
    one.sent.length = 0;
    fireEvent.click(screen.getByTestId('account-profile-save'));
    await act(async () => {});
    expect(one.sent).toEqual([]);
    expect(one.onPreferences).not.toHaveBeenCalled();
  });

  it('a save becomes the base: Sunday saved and drained, choosing Monday again is a change', async () => {
    const db = await localDb();
    const one = base({ account: `account-base-${accounts}`, online: true, db });
    render(one.ui());
    await screen.findByTestId('account-profile-full-name');
    const choose = async (day: string) => {
      fireEvent.click(screen.getByTestId('account-profile-week-start-control'));
      fireEvent.click(screen.getByTestId(`account-profile-week-start-option-${day}`));
      fireEvent.click(screen.getByTestId('account-profile-save'));
      await act(async () => {});
    };
    await choose('sunday');
    await choose('monday');
    expect(one.onPreferences.mock.calls).toEqual([[{ weekStart: 'sunday' }], [{ weekStart: 'monday' }]]);
  });

  it('the queue going empty while online reads the profile again: the form shows what the server holds', async () => {
    const db = await localDb();
    await saveProfilePreferences(db, { weekStart: 'sunday' });
    const one = base({ account: `account-drain-${accounts}`, online: true, db, revision: 0 });
    const view = render(one.ui());
    await screen.findByTestId('account-profile-full-name');
    expect(screen.getByTestId('account-profile-week-start-control').textContent).toContain('Sunday');
    expect(one.sent.map(each => each.method)).toEqual(['GET']);
    await db.run("delete from queue where type = 'profile.preferences'");
    view.rerender(one.ui({ revision: 1 }));
    await waitFor(() => expect(one.sent.map(each => each.method)).toEqual(['GET', 'GET']));
    await waitFor(() => expect(screen.getByTestId('account-profile-week-start-control').textContent).toContain('Monday'));
  });

  it('greys only the photo and identity group: data-locked around them, the upload button disabled, no file input, the sentence drawn', async () => {
    const { ui } = await prime();
    render(ui());
    expect(screen.getByTestId('account-profile-identity-locked').textContent).toBe('Needs a connection');
    const photo = screen.getByTestId('account-profile-photo').closest('[data-locked="true"]');
    expect(photo).not.toBeNull();
    expect(screen.getByTestId('account-profile-full-name-locked').closest('[data-locked="true"]')).not.toBeNull();
    expect(screen.getByTestId('account-profile-language').closest('[data-locked="true"]')).toBeNull();
    expect(screen.getByTestId('account-profile-week-start').closest('[data-locked="true"]')).toBeNull();
    // Keyboard-unreachable, not merely un-clickable: nothing focusable is left in the greyed groups.
    expect(document.querySelector('[data-testid="account-profile-avatar-input"]')).toBeNull();
    const upload = screen.getByTestId('account-profile-photo-upload') as HTMLButtonElement;
    expect(upload.disabled).toBe(true);
    expect(screen.queryByText('Change in your browser')).toBeNull();
    expect(screen.queryByTestId('account-profile-username-change')).toBeNull();
  });

  it('online, the identity group is live (an input, the file input, no sentence)', async () => {
    const one = base({ online: true });
    render(one.ui());
    expect(await screen.findByTestId('account-profile-full-name')).toBeTruthy();
    expect(screen.getByTestId('account-profile-avatar-input')).toBeTruthy();
    expect(screen.queryByTestId('account-profile-identity-locked')).toBeNull();
  });

  it('offline with no held row and no seed shows "Needs a connection", not a blank pane', async () => {
    const { ui } = base({ account: 'account-never-read', heldProfile: async () => null });
    const { container } = render(ui());
    expect((await screen.findByRole('status')).textContent).toBe('Needs a connection');
    expect(container.textContent).toContain('Needs a connection');
  });

  it('offline, "follow the workspace" is not an option unless it is the current value', async () => {
    const { ui } = await prime();
    render(ui());
    fireEvent.click(screen.getByTestId('account-profile-language-control'));
    expect(screen.getByTestId('account-profile-language-option-it')).toBeTruthy();
    expect(screen.queryByTestId('account-profile-language-option-')).toBeNull();
    cleanup();

    // Current value null: it stays, so the Select can show it.
    const none = base({ account: `account-none-${accounts}`, online: true, transport: wire(() => new Response(JSON.stringify({ profile: { ...PERSON, language: null } }))).transport });
    const view = render(none.ui());
    await screen.findByTestId('account-profile-full-name');
    view.unmount();
    render(none.ui({ online: false }));
    fireEvent.click(screen.getByTestId('account-profile-language-control'));
    expect(screen.getByTestId('account-profile-language-option-')).toBeTruthy();
  });

  it('online, "follow the workspace" is offered', async () => {
    const one = base({ online: true });
    render(one.ui());
    fireEvent.click(await screen.findByTestId('account-profile-language-control'));
    expect(screen.getByTestId('account-profile-language-option-')).toBeTruthy();
  });

  it('after a restart (empty held) renders from heldProfile() with the queued values on top', async () => {
    const db = await localDb();
    await saveProfilePreferences(db, { weekStart: 'saturday', language: 'it' });
    const seed = readProfile({ profile: PERSON });
    const heldProfile = vi.fn(async () => seed);
    const { ui } = base({ account: 'account-restarted', db, heldProfile });
    render(ui());
    expect((await screen.findByTestId('account-profile-full-name-locked')).textContent).toBe('Ada');
    expect(heldProfile).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(screen.getByTestId('account-profile-week-start-control').textContent).toContain('Saturday'));
    expect(screen.getByTestId('account-profile-language-control').textContent).toContain('Italiano');
  });

  it('a pending value stays on screen over whatever the tab fetched (the GET says Monday, the queue says Sunday)', async () => {
    const db = await localDb();
    await saveProfilePreferences(db, { weekStart: 'sunday', timeFormat: '24h' });
    const one = base({ account: `account-rev-${accounts}`, online: true, db, revision: 0 });
    render(one.ui());
    await screen.findByTestId('account-profile-full-name');
    expect(screen.getByTestId('account-profile-week-start-control').textContent).toContain('Sunday');
    expect(screen.getByTestId('account-profile-time-format-control').textContent).toContain('24-hour');
    // Saving the pending value again is no change: the shown row already holds it.
    fireEvent.click(screen.getByTestId('account-profile-save'));
    await act(async () => {});
    expect(one.onPreferences).not.toHaveBeenCalled();
  });

  it('parked (mutationsLocked): the whole tab is inert', async () => {
    const { ui } = await prime();
    const { container } = render(ui({ locked: true }));
    expect(container.querySelector('[inert]')).not.toBeNull();
  });
});

describe('Settings › Profile photo', () => {
  const picture = (bytes = 10) => {
    const file = new File(['x'], 'me.png', { type: 'image/png' });
    Object.defineProperty(file, 'size', { value: bytes });
    return file;
  };
  const choose = async (file: File) => {
    fireEvent.change(await screen.findByTestId('account-profile-avatar-input'), { target: { files: [file] } });
  };
  const mountWith = (uploadPhoto: (file: unknown) => Promise<unknown>, loadPhoto: () => Promise<Blob | null>) => {
    render(<DesktopTheme><SettingsProfile transport={wire().transport} account={`account-photo-${accounts}`} online languages={[]}
      uploadPhoto={uploadPhoto as never} loadPhoto={loadPhoto} /></DesktopTheme>);
  };
  let made = 0;
  beforeEach(() => { URL.createObjectURL = vi.fn(() => `blob:face-${made += 1}`); URL.revokeObjectURL = vi.fn(); });

  it('refuses a picture over 5 MB before reading it', async () => {
    const uploadPhoto = vi.fn();
    mountWith(uploadPhoto, async () => null);
    await choose(picture(5 * 1024 * 1024 + 1));
    expect((await screen.findByTestId('account-profile-photo-error')).textContent).toBe('That picture is too large to use.');
    expect(uploadPhoto).not.toHaveBeenCalled();
  });

  it('uploads, then draws the stored face; a face that cannot be read back keeps the one on screen', async () => {
    const uploadPhoto = vi.fn(async () => ({ ...PERSON, hasPhoto: true }));
    const loadPhoto = vi.fn<() => Promise<Blob | null>>(async () => new Blob(['1']));
    mountWith(uploadPhoto, loadPhoto);
    await choose(picture());
    await waitFor(() => expect(document.querySelector('img.profile-avatar')?.getAttribute('src')).toMatch(/^blob:face-/));
    const shown = document.querySelector('img.profile-avatar')!.getAttribute('src');
    expect(uploadPhoto).toHaveBeenCalledWith(expect.objectContaining({ name: 'me.png', type: 'image/png' }));

    loadPhoto.mockResolvedValue(null);
    await choose(picture());
    await waitFor(() => expect(uploadPhoto).toHaveBeenCalledTimes(2));
    await act(async () => {});
    expect(document.querySelector('img.profile-avatar')!.getAttribute('src')).toBe(shown);
  });

  it('the wire carries the server\'s refusal sentence under `file`', async () => {
    const refused = uploadPhoto(async () => ({ status: 422, body: { success: false, error: 'That photo could not be used.' } }),
      { baseUrl: 'https://web.piju.app', token: 'tok', file: { uri: 'x', name: 'me.png', type: 'image/png' }, idempotencyKey: 'k' });
    await expect(refused).rejects.toMatchObject({ fields: { file: 'That photo could not be used.' } });
  });

  it('says the server\'s own sentence for a refused picture', async () => {
    mountWith(async () => { throw new ProfileError('The server would not take that picture.', { file: 'That photo could not be used.' }); }, async () => null);
    await choose(picture());
    expect((await screen.findByTestId('account-profile-photo-error')).textContent).toBe('That photo could not be used.');
  });
});

describe('Settings › Desktop app', () => {
  it('shows Open at Login as the OS holds it, switches it, and follows the tray\'s toggle', async () => {
    render(<DesktopTheme><Shortcuts /></DesktopTheme>);
    fireEvent.click(await screen.findByTestId('desktop-section-general'));
    const row = within(await screen.findByTestId('open-at-login'));
    expect(row.getAllByText('Open at Login').length).toBe(2);
    const toggle = row.getByRole('switch') as HTMLInputElement;
    expect(toggle.checked).toBe(false);
    fireEvent.click(toggle);
    await waitFor(() => expect(toggle.checked).toBe(true));
    expect(rust.calls).toContainEqual(['autostart_set', { on: true }]);
    act(() => rust.heard.get('autostart:changed')!({ payload: false }));
    expect(toggle.checked).toBe(false);
  });

  it('says so when the OS refuses the switch, and keeps the state it holds', async () => {
    rust.refuse = true;
    render(<DesktopTheme><Shortcuts /></DesktopTheme>);
    fireEvent.click(await screen.findByTestId('desktop-section-general'));
    const row = within(await screen.findByTestId('open-at-login'));
    const toggle = row.getByRole('switch') as HTMLInputElement;
    fireEvent.click(toggle);
    expect((await row.findByRole('alert')).textContent).toBe('That could not be changed. Try again.');
    expect(toggle.checked).toBe(false);
  });
});

describe('the account menu\'s Settings rows', () => {
  it('fall back to the browser when their pane cannot draw here (no transport, no look)', async () => {
    render(<DesktopWork db={await localDb()} today={TODAY} online={false} />);
    const open = async () => fireEvent.click(await screen.findByRole('button', { name: 'Signed in' }));
    await open();
    fireEvent.click(screen.getByRole('link', { name: 'Profile' }));
    expect(openUrl).toHaveBeenLastCalledWith('https://web.piju.app/account/profile');
    await open();
    fireEvent.click(screen.getByRole('link', { name: 'Appearance' }));
    expect(openUrl).toHaveBeenLastCalledWith('https://web.piju.app/account/appearance');
    expect(document.querySelector('[data-settings-pane]')).toBeNull();
  });
});

describe('Settings over the route', () => {
  const menu = (name: string, payload?: unknown) => act(() => { rust.heard.get(`menu://${name}`)?.({ payload }); });
  const pane = () => document.querySelector('[data-settings-pane]')?.getAttribute('data-settings-pane') ?? null;
  const lit = () => document.querySelector('.app-sidebar [aria-current="page"]')?.textContent ?? null;
  const row = () => document.querySelector(`[data-task-row][data-tenant-id="${GALA}"][data-task-id="6"]`);

  it('is a modal over My tasks: the list stays mounted, Escape closes it, focus goes back', async () => {
    render(<DesktopWork db={await localDb()} today={TODAY} online={false} look={DEFAULT_LOOK} onLook={() => undefined} />);
    await waitFor(() => expect(rust.heard.has('menu://go')).toBe(true));
    await menu('go', 'mine');
    await waitFor(() => expect(row()).not.toBeNull());
    const opener = screen.getByRole('button', { name: 'My tasks' });
    opener.focus();

    await menu('settings');
    const dialog = await screen.findByRole('dialog', { name: 'Appearance' });
    expect(dialog.getAttribute('aria-modal')).toBe('true');
    expect(dialog.closest('.piju-settings-backdrop')!.parentElement).toBe(document.body);
    // The route underneath is still drawn, the same row node, behind an inert page.
    const under = row()!;
    expect(under.closest('[inert]')).not.toBeNull();
    expect(dialog.contains(document.activeElement)).toBe(true);
    expect(lit()).toBe('My tasks');

    fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(row()).toBe(under);
    expect(under.closest('[inert]')).toBeNull();
    expect(document.activeElement).toBe(opener);
  });

  it('is never a place in ⌘[ ⌘], and survives a keyed remount (a language switch) on its tab', async () => {
    const db = await localDb();
    const draw = () => render(<DesktopWork db={db} profileId="account-kept" today={TODAY} online={false} look={DEFAULT_LOOK} onLook={() => undefined} />);
    draw();
    await waitFor(() => expect(rust.heard.has('menu://go')).toBe(true));
    await menu('go', 'mine');
    await waitFor(() => expect(lit()).toBe('My tasks'));
    await menu('settings');
    await waitFor(() => expect(pane()).toBe('account-appearance'));
    // Under the dialog the Go keys stand down, as under any dialog.
    await menu('back');
    expect(pane()).toBe('account-appearance');
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    await waitFor(() => expect(pane()).toBeNull());
    // Closing it went nowhere: back from My tasks is Home, and Settings is not on the way.
    await menu('back');
    await waitFor(() => expect(lit()).toBe('Home'));
    expect(pane()).toBeNull();
    await menu('forward');
    await waitFor(() => expect(lit()).toBe('My tasks'));
    expect(pane()).toBeNull();

    await menu('settings');
    await waitFor(() => expect(pane()).toBe('account-appearance'));
    fireEvent.click(screen.getByText('Desktop app'));
    await waitFor(() => expect(pane()).toBe('desktop'));
    cleanup();
    draw();
    await waitFor(() => expect(pane()).toBe('desktop'));
    expect(screen.getByRole('dialog', { name: 'Desktop app' })).toBeTruthy();
    await waitFor(() => expect(lit()).toBe('My tasks'));
  });
});
