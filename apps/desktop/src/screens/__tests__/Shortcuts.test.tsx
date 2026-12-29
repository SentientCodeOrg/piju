import { readFileSync } from 'node:fs';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { deviceClock } from '@piju/core/when/clock';
import { world } from '@piju/core/view/__tests__/world';
import { DesktopTheme } from '../../DesktopTheme';
import { forgetSection, Shortcuts } from '../Shortcuts';
import { CALENDAR_PRIVACY } from '../MacCalendars';
import { forgetPick, loadPick } from '../../chrome/localEvents';
import { notesInWindow } from '../../platform/notesInWindow';
import { spotlightOn } from '../../chrome/spotlight';

/** Q2 of `dev-docs/2026-09-24-desktop-post-its.md`: a Settings row per global shortcut, Rust played by the test. */
const rust = vi.hoisted(() => ({
  rows: [] as { which: string; keys: string; problem: string | null }[],
  sets: [] as { which: string; keys: string }[],
  held: new Set<string>(),
  alerts: true,
  reminders: true,
  /** S2b: the centre's answer and why nothing rings (`reminders_status`), and the Allow button's presses. */
  notes: { bundled: true, auth: 'allowed', pending: 3 as number | null, lastError: null as string | null },
  asks: 0,
  /** S2b: [the Dock's overdue count, the tray's Today rows]. */
  glance: [true, true] as [boolean, boolean],
  opened: [] as string[],
  /** The config cannot be written. */
  unsaved: false,
  /** S1a: this profile's Mac calendars, and what EventKit answers. */
  pick: { on: false, ids: [] as string[] },
  found: { status: 'granted', calendars: [] as { id: string; title: string; color: string | null; source: string }[] },
  /** `local_calendars` reads asked, each held until `hold` settles; the events main listens to. */
  listed: 0,
  hold: Promise.resolve() as Promise<void>,
  heard: new Map<string, Set<() => void>>(),
  cache: [250, 1_048_576, []] as [number, number, unknown[]],
  cacheClears: 0,
}));
vi.mock('@tauri-apps/api/event', async importOriginal => ({
  ...await importOriginal<typeof import('@tauri-apps/api/event')>(),
  listen: async (name: string, handler: () => void) => {
    const set = rust.heard.get(name) ?? new Set();
    set.add(handler);
    rust.heard.set(name, set);
    return () => { set.delete(handler); };
  },
}));
vi.mock('@tauri-apps/plugin-opener', () => ({ openUrl: async (url: string) => { rust.opened.push(url); } }));
const spotlightClears = vi.hoisted((): unknown[] => []);
vi.mock('@tauri-apps/api/core', async importOriginal => ({
  ...await importOriginal<typeof import('@tauri-apps/api/core')>(),
  invoke: async (command: string, args: { which: string; keys: string; on?: boolean; badge?: boolean; tray?: boolean; ids?: string[]; mb?: number }) => {
    if (command === 'spotlight_clear') { spotlightClears.push(args); return null; }
    if (command === 'attachment_cache_status') return [...rust.cache];
    if (command === 'attachment_cache_limit_set') { rust.cache[0] = args.mb ?? rust.cache[0]; return null; }
    if (command === 'attachment_cache_clear') { rust.cache[1] = 0; rust.cacheClears += 1; return null; }
    if (command === 'local_pick') return rust.pick;
    if (command === 'local_pick_set') { rust.pick = { on: args.on === true, ids: args.ids ?? [] }; return null; }
    if (command === 'local_calendars') { rust.listed += 1; await rust.hold; return rust.found; }
    if (command === 'glance_on') return rust.glance;
    if (command === 'glance_on_set') { rust.glance = [args.badge === true, args.tray === true]; return null; }
    if (command === 'shortcuts') return rust.rows.map(row => ({ ...row }));
    if (command === 'focus_alerts') return rust.alerts;
    if (command === 'reminders_on') return [rust.reminders, false];
    if (command === 'reminders_status') return { ...rust.notes };
    if (command === 'reminders_allow') { rust.asks += 1; rust.notes.auth = 'allowed'; return null; }
    if (command === 'reminders_on_set') { rust.reminders = args.on === true; return null; }
    // S1b: Reminders import — denied, so the row draws with nothing further to mock.
    if (command === 'reminder_access') return 'denied';
    if (command === 'reminder_lists') return { status: 'denied', lists: [] };
    if (command === 'reminder_items') return [];
    if (command === 'reminder_access_request') return null;
    if (command === 'focus_alerts_set') {
      if (rust.unsaved) throw 'unsaved';
      rust.alerts = args.on === true;
      return null;
    }
    expect(command).toBe('shortcut_set');
    rust.sets.push(args);
    // Keys another app holds: refused, and the old binding stays.
    if (rust.held.has(args.keys)) throw 'taken';
    if (args.keys === 'Super+KeyQ') throw 'reserved';
    rust.rows = rust.rows.map(row => (row.which === args.which ? { ...row, keys: args.keys, problem: null } : row));
    return null;
  },
}));

afterEach(cleanup);
const row = (which: string) => within(screen.getByTestId(`shortcut-${which}`));
/** Switches to a sub-tab by its pill, as a reader clicking it would. */
const goTo = (section: string) => fireEvent.click(screen.getByTestId(`desktop-section-${section}`));

beforeEach(() => {
  forgetSection();
  rust.rows = [{ which: 'task', keys: 'control+alt+KeyT', problem: null }, { which: 'note', keys: 'control+alt+KeyN', problem: 'taken' }];
  rust.sets = [];
  rust.held = new Set(['Ctrl+Alt+KeyK']);
  rust.alerts = true;
  rust.reminders = true;
  rust.notes = { bundled: true, auth: 'allowed', pending: 3, lastError: null };
  rust.asks = 0;
  rust.glance = [true, true];
  rust.opened = [];
  rust.unsaved = false;
  rust.cache = [250, 1_048_576, []];
  rust.cacheClears = 0;
  render(<DesktopTheme><Shortcuts /></DesktopTheme>);
});

describe('the shortcut settings', () => {
  it("draws each shortcut, and says one another app holds", async () => {
    await waitFor(() => expect(row('task').getByText(/Quick add task: Ctrl\+Alt\+T/)).toBeTruthy());
    expect(row('note').getByText(/Quick add note: Ctrl\+Alt\+N/)).toBeTruthy();
    expect(row('note').getByRole('alert').textContent).toBe('Ctrl+Alt+N is in use by another app.');
    expect(row('task').queryByRole('alert')).toBeNull();
  });

  it('Change records the next keys (a lone modifier is not them) and saves them at once', async () => {
    fireEvent.click(await waitFor(() => row('note').getByRole('button', { name: 'Change' })));
    expect(row('note').getByText(/Press the new keys/)).toBeTruthy();
    fireEvent.keyDown(document.body, { key: 'Control', code: 'ControlLeft', ctrlKey: true });
    fireEvent.keyDown(document.body, { key: 'm', code: 'KeyM', ctrlKey: true, altKey: true });
    await waitFor(() => expect(row('note').getByText(/Quick add note: Ctrl\+Alt\+M/)).toBeTruthy());
    expect(rust.sets).toEqual([{ which: 'note', keys: 'Ctrl+Alt+KeyM' }]);
    expect(row('note').queryByRole('alert')).toBeNull();
  });

  it('keys another app holds keep the old binding, and the row says so', async () => {
    fireEvent.click(await waitFor(() => row('task').getByRole('button', { name: 'Change' })));
    fireEvent.keyDown(document.body, { key: 'k', code: 'KeyK', ctrlKey: true, altKey: true });
    await waitFor(() => expect(row('task').getByRole('alert').textContent).toBe('Ctrl+Alt+K is in use by another app.'));
    expect(row('task').getByText(/Quick add task: Ctrl\+Alt\+T/)).toBeTruthy();
  });

  it("a stored binding that cannot be used says so, not that another app holds it; the menu's keys are refused", async () => {
    cleanup();
    rust.rows = [{ which: 'task', keys: 'Ctrl+Nope', problem: 'invalid' }, { which: 'note', keys: '', problem: null }];
    render(<DesktopTheme><Shortcuts /></DesktopTheme>);
    await waitFor(() => expect(row('task').getByRole('alert').textContent).toBe('Ctrl+Nope cannot be used as a shortcut.'));
    fireEvent.click(row('note').getByRole('button', { name: 'Change' }));
    fireEvent.keyDown(document.body, { key: 'q', code: 'KeyQ', metaKey: true });
    await waitFor(() => expect(row('note').getByRole('alert').textContent).toBe('Win+Q belongs to the PiJu menu.'));
    expect(row('note').getByText('Quick add note: Off')).toBeTruthy();
  });

  it('Q3: the focus alerts switch, beside the shortcuts; what the OS may still block is said, and a failed save too', async () => {
    goTo('notifications');
    const alerts = within(await screen.findByTestId('focus-alerts'));
    expect(alerts.getAllByText('Tell me when a focus or a break ends').length).toBe(2);
    expect(alerts.getByText(/system settings can still block/)).toBeTruthy();
    const alertsSwitch = alerts.getByRole('switch') as HTMLInputElement;
    expect(alertsSwitch.checked).toBe(true);
    fireEvent.click(alertsSwitch);
    await waitFor(() => expect(alertsSwitch.checked).toBe(false));
    expect(rust.alerts).toBe(false);
    rust.unsaved = true;
    fireEvent.click(alertsSwitch);
    await waitFor(() => expect(alerts.getByRole('alert').textContent).toBe('That could not be changed. Try again.'));
    expect(alertsSwitch.checked).toBe(false);
    rust.unsaved = false;
    fireEvent.click(alertsSwitch);
    await waitFor(() => expect(alertsSwitch.checked).toBe(true));
    expect(alerts.queryByRole('alert')).toBeNull();
  });

  it("S2a: Remind me on this computer (Windows wording), on by default; its own channel, which never silences email or push, and says which clock it rings on", async () => {
    goTo('notifications');
    const reminders = within(await screen.findByTestId('reminders-on'));
    expect(reminders.getAllByText('Remind me on this computer').length).toBe(2);
    expect(reminders.getByText(/never silences your email or phone reminders/)).toBeTruthy();
    expect(reminders.getByText(`Rings on this computer's clock (${deviceClock().zone}).`)).toBeTruthy();
    const remindersSwitch = reminders.getByRole('switch') as HTMLInputElement;
    expect(remindersSwitch.checked).toBe(true);
    fireEvent.click(remindersSwitch);
    await waitFor(() => expect(remindersSwitch.checked).toBe(false));
    expect(rust.reminders).toBe(false);
  });

  it("S2b: on macOS the Mac rings too — its own wording, and a link to the system's Notifications settings", async () => {
    cleanup();
    vi.spyOn(navigator, 'platform', 'get').mockReturnValue('MacIntel');
    render(<DesktopTheme><Shortcuts /></DesktopTheme>);
    goTo('notifications');
    const reminders = within(await screen.findByTestId('reminders-on'));
    expect(reminders.getAllByText('Remind me on this Mac').length).toBe(2);
    expect((reminders.getByRole('switch') as HTMLInputElement).checked).toBe(true);
    fireEvent.click(reminders.getByRole('button', { name: 'Notification settings' }));
    await waitFor(() => expect(rust.opened).toEqual(['x-apple.systempreferences:com.apple.Notifications-Settings.extension']));
    expect(reminders.queryByText(/blocked/)).toBeNull();
    vi.restoreAllMocks();
  });

  it('S2b: notifications blocked in System Settings say so, beside the button that opens them', async () => {
    cleanup();
    rust.notes.auth = 'blocked';
    vi.spyOn(navigator, 'platform', 'get').mockReturnValue('MacIntel');
    render(<DesktopTheme><Shortcuts /></DesktopTheme>);
    goTo('notifications');
    const reminders = within(await screen.findByTestId('reminders-on'));
    expect(await reminders.findByText('Notifications are blocked in System Settings.')).toBeTruthy();
    expect(reminders.getAllByText('Remind me on this Mac').length).toBe(2);
    vi.restoreAllMocks();
  });

  it('S2b: Windows links to its own Notifications settings', async () => {
    goTo('notifications');
    fireEvent.click(within(await screen.findByTestId('reminders-on')).getByRole('button', { name: 'Notification settings' }));
    await waitFor(() => expect(rust.opened).toEqual(['ms-settings:notifications']));
    expect(screen.queryByTestId('reminders-status')).toBeNull();
  });

  it('S2b: not asked yet, "Allow notifications" asks macOS at once; back in the window the row reads the answer', async () => {
    cleanup();
    rust.notes.auth = 'notAsked';
    vi.spyOn(navigator, 'platform', 'get').mockReturnValue('MacIntel');
    render(<DesktopTheme><Shortcuts /></DesktopTheme>);
    goTo('notifications');
    const notes = within(await screen.findByTestId('reminders-status'));
    expect(notes.getByText('Notifications: not asked yet.')).toBeTruthy();
    expect(notes.getByText('Waiting in macOS: 3 · Last error: none')).toBeTruthy();
    fireEvent.click(notes.getByRole('button', { name: 'Allow notifications' }));
    await waitFor(() => expect(rust.asks).toBe(1));
    fireEvent.focus(window);
    expect(await notes.findByText('Notifications: allowed.')).toBeTruthy();
    expect(notes.queryByRole('button', { name: 'Allow notifications' })).toBeNull();
    vi.restoreAllMocks();
  });

  it('S2b: the diagnostic says why nothing rings — the last refusal, or no bundle at all', async () => {
    cleanup();
    rust.notes = { bundled: true, auth: 'notAsked', pending: 0, lastError: 'UNErrorDomain 1: Notifications are not allowed for this application' };
    vi.spyOn(navigator, 'platform', 'get').mockReturnValue('MacIntel');
    render(<DesktopTheme><Shortcuts /></DesktopTheme>);
    goTo('notifications');
    const notes = within(await screen.findByTestId('reminders-status'));
    expect(notes.getByText('Waiting in macOS: 0 · Last error: UNErrorDomain 1: Notifications are not allowed for this application')).toBeTruthy();
    expect(screen.queryByText('Notifications are blocked in System Settings.')).toBeNull();
    cleanup();
    rust.notes = { bundled: false, auth: 'unknown', pending: null, lastError: null };
    render(<DesktopTheme><Shortcuts /></DesktopTheme>);
    goTo('notifications');
    expect(await screen.findByText('Not running from PiJu.app: this build cannot ring reminders.')).toBeTruthy();
    vi.restoreAllMocks();
  });

  it('S2b: the Dock badge and Today in the menu bar, on by default, each turned off alone (Rust applies them)', async () => {
    cleanup();
    vi.spyOn(navigator, 'platform', 'get').mockReturnValue('MacIntel');
    render(<DesktopTheme><Shortcuts /></DesktopTheme>);
    goTo('notifications');
    const badge = within(await screen.findByTestId('dock-badge'));
    const today = within(screen.getByTestId('tray-today'));
    expect(badge.getAllByText('Show overdue count on the Dock').length).toBe(2);
    expect(today.getAllByText('Menu bar icon and panel').length).toBe(2);
    const badgeSwitch = badge.getByRole('switch') as HTMLInputElement;
    const todaySwitch = today.getByRole('switch') as HTMLInputElement;
    expect(badgeSwitch.checked).toBe(true);
    expect(todaySwitch.checked).toBe(true);
    fireEvent.click(badgeSwitch);
    await waitFor(() => expect(badgeSwitch.checked).toBe(false));
    expect(rust.glance).toEqual([false, true]);
    fireEvent.click(todaySwitch);
    await waitFor(() => expect(todaySwitch.checked).toBe(false));
    expect(rust.glance).toEqual([false, false]);
    vi.restoreAllMocks();
  });

  it('S2b: Windows has no Dock badge, and says tray rather than menu bar', async () => {
    goTo('notifications');
    const today = within(await screen.findByTestId('tray-today'));
    expect(today.getAllByText('System tray icon and panel').length).toBe(2);
    expect((today.getByRole('switch') as HTMLInputElement).checked).toBe(true);
    expect(screen.queryByTestId('dock-badge')).toBeNull();
  });

  it('S1a: Mac calendars, off by default; on, the checklist, each tick saved for this profile', async () => {
    cleanup();
    rust.pick = { on: false, ids: [] };
    rust.found = { status: 'granted', calendars: [{ id: 'cal-home', title: 'Home', color: '#ff9500', source: 'iCloud' }, { id: 'cal-work', title: 'Work', color: null, source: 'Exchange' }] };
    await loadPick('account-7');
    vi.spyOn(navigator, 'platform', 'get').mockReturnValue('MacIntel');
    render(<DesktopTheme><Shortcuts /></DesktopTheme>);
    goTo('calendars');
    const mac = within(await screen.findByTestId('mac-calendars'));
    expect(mac.getAllByText('Mac calendars').length).toBe(2);
    const macSwitch = mac.getByRole('switch') as HTMLInputElement;
    expect(macSwitch.checked).toBe(false);
    expect(mac.queryByRole('checkbox')).toBeNull();
    fireEvent.click(macSwitch);
    await waitFor(() => expect(macSwitch.checked).toBe(true));
    const home = await mac.findByRole('checkbox', { name: /Home — iCloud/ });
    expect((home as HTMLInputElement).checked).toBe(false);
    fireEvent.click(home);
    await waitFor(() => expect(rust.pick).toEqual({ on: true, ids: ['cal-home'] }));
    await waitFor(() => expect((home as HTMLInputElement).checked).toBe(true));
    await forgetPick('account-7');
    vi.restoreAllMocks();
  });

  it('S1a: two quick ticks are two calendars, and a burst of store changes is two reads, not five', async () => {
    cleanup();
    rust.pick = { on: true, ids: [] };
    rust.found = { status: 'granted', calendars: [{ id: 'cal-home', title: 'Home', color: null, source: 'iCloud' }, { id: 'cal-work', title: 'Work', color: null, source: 'Exchange' }] };
    await loadPick('account-7');
    vi.spyOn(navigator, 'platform', 'get').mockReturnValue('MacIntel');
    render(<DesktopTheme><Shortcuts /></DesktopTheme>);
    goTo('calendars');
    const mac = within(await screen.findByTestId('mac-calendars'));
    const home = await mac.findByRole('checkbox', { name: /Home/ });
    fireEvent.click(home);
    fireEvent.click(mac.getByRole('checkbox', { name: /Work/ }));
    await waitFor(() => expect(rust.pick).toEqual({ on: true, ids: ['cal-home', 'cal-work'] }));

    let open: () => void = () => undefined;
    rust.hold = new Promise(done => { open = done; });
    const before = rust.listed;
    for (let i = 0; i < 5; i++) rust.heard.get('local-events:changed')?.forEach(handler => handler());
    expect(rust.listed).toBe(before + 1);
    rust.hold = Promise.resolve();
    open();
    await waitFor(() => expect(rust.listed).toBe(before + 2));
    await new Promise(done => setTimeout(done, 20));
    expect(rust.listed).toBe(before + 2);
    await forgetPick('account-7');
    vi.restoreAllMocks();
  });

  it.each([
    ['denied', 'Calendar access is turned off for PiJu in System Settings › Privacy & Security › Calendars.'],
    ['restricted', 'Calendar access is restricted on this Mac, by a device profile or Screen Time.'],
  ])('S1a: calendar access %s says why, beside the button to the Calendars privacy pane', async (status, words) => {
    cleanup();
    rust.pick = { on: true, ids: [] };
    rust.found = { status, calendars: [] };
    await loadPick('account-7');
    vi.spyOn(navigator, 'platform', 'get').mockReturnValue('MacIntel');
    render(<DesktopTheme><Shortcuts /></DesktopTheme>);
    goTo('calendars');
    const blocked = within(await screen.findByTestId('mac-calendars-blocked'));
    expect(blocked.getByRole('alert').textContent).toBe(words);
    fireEvent.click(blocked.getByRole('button', { name: 'Calendar privacy settings' }));
    await waitFor(() => expect(rust.opened).toEqual([CALENDAR_PRIVACY]));
    expect(CALENDAR_PRIVACY).toBe('x-apple.systempreferences:com.apple.preference.security?Privacy_Calendars');
    await forgetPick('account-7');
    vi.restoreAllMocks();
  });

  it('S1a: Windows has no Mac calendars, and no Calendars & Reminders sub-tab at all', async () => {
    goTo('notifications');
    await screen.findByTestId('tray-today');
    expect(screen.queryByTestId('mac-calendars')).toBeNull();
    expect(screen.queryByTestId('desktop-section-calendars')).toBeNull();
  });

  it('S3a: the clipboard shortcut draws its own row, beside task and note', async () => {
    cleanup();
    rust.rows = [
      { which: 'task', keys: 'control+alt+KeyT', problem: null },
      { which: 'note', keys: 'control+alt+KeyN', problem: null },
      { which: 'clipboard', keys: 'control+alt+KeyV', problem: null },
    ];
    render(<DesktopTheme><Shortcuts /></DesktopTheme>);
    const clipboard = within(await screen.findByTestId('shortcut-clipboard'));
    expect(clipboard.getByText(/Quick add from clipboard: Ctrl\+Alt\+V/)).toBeTruthy();
    fireEvent.click(clipboard.getByRole('button', { name: 'Change' }));
    fireEvent.keyDown(document.body, { key: 'b', code: 'KeyB', ctrlKey: true, altKey: true });
    await waitFor(() => expect(clipboard.getByText(/Quick add from clipboard: Ctrl\+Alt\+B/)).toBeTruthy());
    expect(rust.sets).toEqual([{ which: 'clipboard', keys: 'Ctrl+Alt+KeyB' }]);
  });

  it('Escape stops recording without a change; Turn off lets the keys go', async () => {
    fireEvent.click(await waitFor(() => row('task').getByRole('button', { name: 'Change' })));
    fireEvent.keyDown(document.body, { key: 'Escape', code: 'Escape' });
    expect(row('task').getByText(/Quick add task: Ctrl\+Alt\+T/)).toBeTruthy();
    expect(rust.sets).toEqual([]);
    fireEvent.click(row('task').getByRole('button', { name: 'Turn off' }));
    await waitFor(() => expect(row('task').getByText('Quick add task: Off')).toBeTruthy());
    expect(rust.sets).toEqual([{ which: 'task', keys: '' }]);
    expect(row('task').queryByRole('button', { name: 'Turn off' })).toBeNull();
  });

  it('S1b: draws the Reminders import row when given a db, on macOS', async () => {
    cleanup();
    const db = await world();
    vi.spyOn(navigator, 'platform', 'get').mockReturnValue('MacIntel');
    render(<DesktopTheme><Shortcuts db={db} profileId="account-1" /></DesktopTheme>);
    goTo('calendars');
    expect(await screen.findByTestId('reminders-import')).toBeTruthy();
    vi.restoreAllMocks();
  });

  it('sub-tabs switch content, only one section drawn at a time', async () => {
    await waitFor(() => expect(screen.getByTestId('shortcuts-section')).toBeTruthy());
    expect(screen.queryByTestId('notifications-section')).toBeNull();
    goTo('notifications');
    expect(await screen.findByTestId('notifications-section')).toBeTruthy();
    expect(screen.queryByTestId('shortcuts-section')).toBeNull();
    expect(screen.getByTestId('desktop-section-notifications').getAttribute('aria-selected')).toBe('true');
    goTo('general');
    expect(await screen.findByTestId('general-section')).toBeTruthy();
    expect(screen.queryByTestId('notifications-section')).toBeNull();
  });

  it('General settings show offline file usage, save the cache limit, and clear cached files', async () => {
    goTo('general');
    expect(await screen.findByText('Using 1.0 MB')).toBeTruthy();
    const limit = screen.getByRole('combobox', { name: 'Maximum cache size' }) as HTMLSelectElement;
    expect(limit.value).toBe('250');
    fireEvent.change(limit, { target: { value: '100' } });
    await waitFor(() => expect(rust.cache[0]).toBe(100));
    await waitFor(() => expect(limit.value).toBe('100'));
    fireEvent.click(screen.getByRole('button', { name: 'Clear cached files' }));
    await waitFor(() => expect(rust.cacheClears).toBe(1));
    expect(await screen.findByText('Using 0.0 MB')).toBeTruthy();
    expect(screen.getByRole('status').textContent).toBe('Cached files cleared.');
  });

  it('General: "Open notes in a new window", off by default, kept on this device', async () => {
    goTo('general');
    const group = within(await screen.findByTestId('notes-in-window'));
    const toggle = group.getByRole('switch') as HTMLInputElement;
    expect(toggle.checked).toBe(false);
    fireEvent.click(toggle);
    await waitFor(() => expect(toggle.checked).toBe(true));
    expect(notesInWindow()).toBe(true);
    fireEvent.click(toggle);
    await waitFor(() => expect(notesInWindow()).toBe(false));
  });

  it('General on a Mac: "Show notes and tasks in Spotlight", on by default; off clears the index', async () => {
    cleanup();
    vi.spyOn(navigator, 'platform', 'get').mockReturnValue('MacIntel');
    render(<DesktopTheme><Shortcuts /></DesktopTheme>);
    goTo('general');
    const toggle = within(await screen.findByTestId('spotlight')).getByRole('switch') as HTMLInputElement;
    expect(toggle.checked).toBe(true);
    fireEvent.click(toggle);
    await waitFor(() => expect(spotlightClears).toEqual([{ domain: null }]));
    expect(spotlightOn()).toBe(false);
    fireEvent.click(toggle);
    await waitFor(() => expect(spotlightOn()).toBe(true));
    vi.restoreAllMocks();
  });

  it('Windows has no Calendars & Reminders sub-tab, since neither Mac calendars nor Reminders import applies there', async () => {
    await waitFor(() => expect(screen.getByTestId('shortcuts-section')).toBeTruthy());
    expect(screen.queryByTestId('desktop-section-calendars')).toBeNull();
  });
});

it('grants the native cache commands used by General and offline file opening', () => {
  const capability = JSON.parse(readFileSync('src-tauri/capabilities/default.json', 'utf8'));
  const build = readFileSync('src-tauri/build.rs', 'utf8');
  for (const command of ['attachment_cache_status', 'attachment_cache_limit_set', 'attachment_cache_clear', 'cached_attachment_path']) {
    expect(capability.permissions).toContain(`allow-${command.replaceAll('_', '-')}`);
    expect(build).toContain(`"${command}"`);
  }
});
