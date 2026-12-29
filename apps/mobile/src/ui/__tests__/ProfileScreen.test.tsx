// @vitest-environment jsdom
import React from 'react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';

/**
 * ⚠️ THE DELETE ROW IS A STORE REQUIREMENT, NOT A PREFERENCE. App Store
 * 5.1.1(v) refuses an app that makes accounts and offers no way to start
 * deleting one from inside it. It was a clause in the Manage blurb until
 * 2026-09-22, which reads as a control and is not one, so these two assert the
 * row exists on its own and reaches the page that finishes the act.
 */
const { openBrowserAsync, cacheOwnPhoto } = vi.hoisted(() => ({
  openBrowserAsync: vi.fn(async () => ({})),
  cacheOwnPhoto: vi.fn(async () => 'file:///cache/own-photo/face'),
}));

vi.mock('react-native', async () => {
  const native = await vi.importActual<any>('react-native-web');
  return {
    ...native,
    Platform: { get OS() { return held.os; } },
    KeyboardAvoidingView: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  };
});
vi.mock('expo-web-browser', () => ({ openBrowserAsync }));
// D9: `KeyboardAvoidingView`'s vertical offset reads the pushed screen's real header height.
vi.mock('@react-navigation/elements', () => ({ useHeaderHeight: () => 44 }));
const held = vi.hoisted(() => ({
  transport: {} as unknown,
  /** No profile read (offline), and what the outbox still holds. */
  offline: false,
  /** The profile read never answers (still in flight). */
  pending: false,
  os: 'ios',
  languages: undefined as string[] | undefined,
  queued: null as Record<string, unknown> | null,
  fields: null as any,
  profile: {
    id: 1, name: 'Ada', initials: 'A', email: 'ada@piju.test', timezone: null,
    username: 'ada', language: null as string | null, languages: ['en'], hasPhoto: true,
    hasPassword: true, since: null, timezoneAuto: true, quickAddSuggestions: true,
    weekStart: 'monday' as 'monday' | 'sunday' | 'saturday',
    timeFormat: 'auto' as 'auto' | '24h' | '12h',
    clock: '24h' as '24h' | '12h',
  },
}));

vi.mock('../state', () => ({
  useApp: () => ({
    baseUrl: 'https://where-this-build-signs-in.test', serverUrl: 'https://piju.test',
    locale: 'en', transport: held.transport, touch: () => {}, db: { name: 'db' },
    weekStart: held.profile.weekStart, timeFormat: held.profile.timeFormat, languages: held.languages, savePreferences,
    pairing: { baseUrl: 'https://piju.test', token: 'device-token' },
  }),
  // The real contract: run the read, hand back its answer (null until it lands).
  useView: (read: (app: unknown) => Promise<unknown>, deps: unknown[] = []) => {
    const [value, setValue] = React.useState<unknown>(null);

    React.useEffect(() => {
      let alive = true;

      void read({ db: {}, transport: held.transport }).then((answer) => { if (alive) setValue(answer); });

      return () => { alive = false; };
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, deps);

    return value;
  },
}));
const { saveProfile, savePreferences } = vi.hoisted(() => ({ saveProfile: vi.fn(async () => held.profile), savePreferences: vi.fn(async () => {}) }));

vi.mock('@piju/core/wire/profile', async (original) => {
  const real = await original<typeof import('@piju/core/wire/profile')>();

  return {
    ...real, saveProfile, uploadPhoto: vi.fn(),
    profile: vi.fn(async () => { if (held.pending) await new Promise(() => {}); if (held.offline) throw Object.assign(new Error('offline'), { name: 'TransportError' }); return held.profile; }),
  };
});
vi.mock('@piju/core/wire/batch', () => ({ mintIdempotencyKey: () => 'key' }));
const { withdrawAiConsent } = vi.hoisted(() => ({ withdrawAiConsent: vi.fn(async () => true) }));
vi.mock('@piju/core/wire/aiConsent', () => ({ withdrawAiConsent }));
vi.mock('../attach', () => ({ pickMedia: vi.fn() }));
vi.mock('../platform', () => ({
  deviceRandomBytes: vi.fn(), deviceTimezone: () => 'Europe/Rome', deviceUploader: vi.fn(),
  cacheOwnPhoto, AUTH_BASE_URL: 'https://piju.app',
}));
vi.mock('../sheets/CredentialSheet', () => ({ CredentialSheet: () => null }));
// S1: the credential dialog is now a route, opened through `../sheets/host`'s
// `useSheet` — mocked here so this file stays off the real
// `@react-navigation/native` import (its theming reads `Platform.select`,
// which the trimmed `Platform` mock above does not have).
vi.mock('../sheets/host', () => ({ useSheet: () => () => {} }));
vi.mock('../SharedTokens', () => ({ SharedTokens: ({ children }: any) => children }));
vi.mock('@piju/ui/components/settings/ProfileIdentityFields', () => ({ ProfileIdentityFields: (props: unknown) => { held.fields = props; return null; } }));
const { rememberSuggestions } = vi.hoisted(() => ({ rememberSuggestions: vi.fn(async () => {}) }));
vi.mock('@piju/core/view/suggest', () => ({ rememberSuggestions }));
vi.mock('@piju/core/store/queue', () => ({ queuedProfilePreferences: vi.fn(async () => held.queued) }));
const { setOptions } = vi.hoisted(() => ({ setOptions: vi.fn() }));
vi.mock('@react-navigation/native', () => ({ useNavigation: () => ({ setOptions }) }));
// The system menu, as a list of its rows: `aria-checked` is the tick.
vi.mock('../MoreMenu', () => ({
  TitleMenu: ({ children, groups }: any) => (
    <div>{children}<ul>{groups[0].items.map((item: any) => (
      <li key={item.key}><button role="menuitemradio" aria-checked={item.on} onClick={item.onPress}>{item.label}</button></li>
    ))}</ul></div>
  ),
}));
vi.mock('../sheets/ContextMenu', () => ({
  ContextMenu: ({ groups }: any) => <ul>{groups[0].items.map((item: any) => <li key={item.key}><button role="option" onClick={item.onPress}>{item.label}</button></li>)}</ul>, pointOf: () => null, CORNER: { x: 0, y: 0 } }));
vi.mock('../icons', () => ({ Glyph: () => null, ICON: { inline: 16 } }));
vi.mock('../parts', () => ({
  AppBar: ({ title }: any) => <div>{title}</div>,
  Button: ({ label, onPress }: any) => <button onClick={onPress}>{label}</button>,
  Chip: ({ label, onPress, tone }: any) => <button data-tone={tone} onClick={onPress}>{label}</button>,
}));
vi.mock('../surface', () => ({ RAIL_CLEARANCE: 80 }));
vi.mock('../theme', () => ({
  colour: {}, radius: {}, space: {}, text: {}, themed: (factory: () => unknown) => factory(),
}));

import { ProfileScreen } from '../screens/ProfileScreen';
import { SHIPPED_LANGUAGES, languageName } from '../strings';

/** Renders, then lets the profile read land. */
const mount = async (onBack: () => void = () => {}) => { render(<ProfileScreen onBack={onBack} />); await act(async () => {}); };

afterEach(() => { cleanup(); vi.clearAllMocks(); held.profile.weekStart = 'monday'; held.profile.timeFormat = 'auto'; held.profile.languages = ['en']; held.profile.language = null; held.os = 'ios'; held.languages = undefined; held.offline = false; held.pending = false; held.queued = null; held.fields = null; });

it('says loading while the account is read, and only a failed read says it failed', async () => {
  held.pending = true;
  await mount();
  expect(screen.queryByText('Could not read your account just now.')).toBeNull();
  expect(screen.getByText('Loading…')).toBeTruthy();
  cleanup();

  held.pending = false;
  held.offline = true;
  await mount();
  expect(screen.getByText('Could not read your account just now.')).toBeTruthy();
});

it('offers deleting the account as its own row, not a sentence inside another one', async () => {
  await mount();

  expect(screen.getByRole('button', { name: /Delete your account/ })).toBeTruthy();
  // The row that stays is about the acts a bearer token may not perform; it
  // no longer claims to be where an account is closed.
  expect(screen.queryByText(/closing the account/)).toBeNull();
});

it('sends the delete row to the page that finishes it, in the system browser', async () => {
  await mount();

  fireEvent.click(screen.getByRole('button', { name: /Delete your account/ }));

  // The paired server, not the address this build signs in at.
  expect(openBrowserAsync).toHaveBeenCalledWith('https://piju.test/account/profile');
});

it('lists the privacy policy and terms as links to the public site (App Store 5.1.1(i))', async () => {
  await mount();

  fireEvent.click(screen.getByRole('link', { name: 'Privacy policy' }));
  expect(openBrowserAsync).toHaveBeenLastCalledWith('https://piju.app/privacy/');

  fireEvent.click(screen.getByRole('link', { name: 'Terms of service' }));
  expect(openBrowserAsync).toHaveBeenLastCalledWith('https://piju.app/terms/');
});

it('shows the Anthropic consent only as a sentence when it was never given, and as Withdraw once it is', async () => {
  await mount();
  expect(screen.getByText('Allow AI to use Anthropic\'s Claude')).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Withdraw permission' })).toBeNull();
  cleanup();

  Object.assign(held.profile, { aiConsent: true });
  await mount();
  expect(screen.getByRole('button', { name: 'Withdraw permission' })).toBeTruthy();
  Object.assign(held.profile, { aiConsent: undefined });
});

it('withdraws the consent with one request and then says it is off', async () => {
  Object.assign(held.profile, { aiConsent: true });
  await mount();

  fireEvent.click(screen.getByRole('button', { name: 'Withdraw permission' }));
  await act(async () => {});

  expect(withdrawAiConsent).toHaveBeenCalledWith(held.transport);
  expect(screen.queryByRole('button', { name: 'Withdraw permission' })).toBeNull();
  Object.assign(held.profile, { aiConsent: undefined });
});

it('keeps Withdraw and says so when the server will not take the withdrawal', async () => {
  Object.assign(held.profile, { aiConsent: true });
  withdrawAiConsent.mockResolvedValueOnce(false);
  await mount();

  fireEvent.click(screen.getByRole('button', { name: 'Withdraw permission' }));
  await act(async () => {});

  expect(screen.getByRole('button', { name: 'Withdraw permission' })).toBeTruthy();
  Object.assign(held.profile, { aiConsent: undefined });
});

/**
 * ⚠️ THE TOKEN GOES IN A REQUEST, NEVER ON AN `Image` SOURCE. React Native
 * takes `headers` on an image source and iOS honours them; Android's loader
 * drops them, so this screen asked the server for a face with no credential
 * and got a 401 — 200 from CFNetwork and 401 from okhttp in the same minute,
 * on the same account, in the production access log. The picture simply never
 * appeared on one of the two platforms.
 */
it('fetches its own face with the credential rather than pointing an Image at it', async () => {
  await mount(vi.fn());

  await vi.waitFor(() => expect(cacheOwnPhoto).toHaveBeenCalled());

  const [url, token] = cacheOwnPhoto.mock.calls.at(-1) as unknown as [string, string];

  expect(url).toContain('/api/v1/profile/photo');
  expect(token).toBe('device-token');

  // And what it draws is the local file that came back, not a remote address.
  // (react-native-web paints an Image as a background, so this reads the
  // rendered markup rather than an `<img>` that never exists.)
  await vi.waitFor(() =>
    expect(document.body.innerHTML).toContain('file:///cache/own-photo/face'));

  expect(document.body.innerHTML).not.toContain('/api/v1/profile/photo');
});

/**
 * ⚠️ "FOLLOW THE PRODUCT" WAS A QUESTION NOBODY ON A PHONE COULD ANSWER. It
 * offered to inherit a language and a clock from a chain five deep — a
 * workspace `locale`, then a session, then a header, then `piju.timezone` —
 * none of which a handset can show you, while the handset itself has both
 * answers and its owner set them on purpose. `phoneEdits` is what keeps the
 * promise this screen now makes by saying nothing.
 */
it('offers the handset instead of a product default it cannot explain', async () => {
  await mount();

  expect(screen.queryByRole('button', { name: /Follow the product/ })).toBeNull();
  expect(screen.getByText('Europe/Rome')).toBeTruthy();
  expect(screen.getByText(/Following this phone/)).toBeTruthy();
  // And nothing offers to adopt a zone that is already the one in effect.
  expect(screen.queryByRole('button', { name: /Use this phone/ })).toBeNull();
});

/**
 * Week start / time format — plan
 * `dev-docs/2026-09-25-week-start-and-time-format.md` §6: each row saves its
 * own field the moment it is tapped, never batched with the Save button
 * below (which holds name/username/zone/language until pressed). Since
 * `2026-10-04-offline-profile-preferences.md` that is a queued
 * `profile.preferences` row through `app.savePreferences`, not a PATCH.
 */
it('draws the suggestions switch on, queues only that key when flipped, and tells this device’s store', async () => {
  await mount();
  const toggle = screen.getByRole('switch', { name: /Suggest finished tasks/ }) as HTMLInputElement;
  expect(toggle.checked).toBe(true);
  expect(rememberSuggestions).toHaveBeenCalledWith({}, true);

  fireEvent.click(toggle);
  await act(async () => {});
  expect(savePreferences).toHaveBeenCalledExactlyOnceWith({ quickAddSuggestions: false });
  expect(rememberSuggestions).toHaveBeenLastCalledWith({ name: 'db' }, false);
  expect((screen.getByRole('switch', { name: /Suggest finished tasks/ }) as HTMLInputElement).checked).toBe(false);
});

it('shows the switch off when a queued pick is still waiting, over the server’s on', async () => {
  held.queued = { quick_add_suggestions: false };
  await mount();
  expect((screen.getByRole('switch', { name: /Suggest finished tasks/ }) as HTMLInputElement).checked).toBe(false);
});

it('queues only week start when a week-start row is tapped', async () => {
  await mount();

  fireEvent.click(screen.getByText('Sunday'));

  await vi.waitFor(() => expect(savePreferences).toHaveBeenCalledExactlyOnceWith({ weekStart: 'sunday' }));
  expect(saveProfile).not.toHaveBeenCalled();
});

it('queues only the clock when a time-format row is tapped', async () => {
  await mount();

  fireEvent.click(screen.getByText('24-hour (14:05)'));

  await vi.waitFor(() => expect(savePreferences).toHaveBeenCalledExactlyOnceWith({ timeFormat: '24h' }));
  expect(saveProfile).not.toHaveBeenCalled();
});

it('marks the reader’s own stored week start and time format as chosen', async () => {
  held.profile.weekStart = 'saturday';
  held.profile.timeFormat = '12h';

  await mount();

  expect(screen.getByText('Saturday').getAttribute('data-tone')).toBe('accent');
  expect(screen.getByText('Monday').getAttribute('data-tone')).toBe('plain');
  expect(screen.getByText('12-hour (2:05 PM)').getAttribute('data-tone')).toBe('accent');
});

const headerItem = () => {
  const options = setOptions.mock.calls.at(-1)![0] as any;

  return { options, item: options.unstable_headerRightItems()[0] };
};

it('lists every language in one menu row, the one the app draws ticked', async () => {
  held.profile.languages = ['en', 'it', 'de'];
  held.profile.language = 'it';

  await mount();

  const rows = screen.getAllByRole('menuitemradio');

  expect(rows.map((row) => row.textContent)).toEqual(['English', 'Italiano', 'Deutsch']);
  expect(rows.map((row) => row.getAttribute('aria-checked'))).toEqual(['false', 'true', 'false']);
  // The closed control is one row, not a chip per language.
  expect(screen.queryAllByRole('button', { name: 'Deutsch' })).toHaveLength(0);
});

it('ticks what the app draws when the account names no language', async () => {
  held.profile.languages = ['en', 'it'];
  held.profile.language = null;

  await mount();

  expect(screen.getByRole('menuitemradio', { name: 'English' }).getAttribute('aria-checked')).toBe('true');
});

it('keeps Save in the header, not at the foot, and a picked language is sent by it', async () => {
  held.profile.languages = ['en', 'it'];
  held.profile.language = null;
  const onBack = vi.fn();

  await mount(onBack);

  expect(screen.queryByText('Save')).toBeNull();

  fireEvent.click(screen.getByRole('menuitemradio', { name: 'Italiano' }));

  const { options, item } = headerItem();

  expect(options.headerRight).toBeTypeOf('function');
  expect(item).toMatchObject({ label: 'Save', variant: 'done', disabled: false });

  await act(async () => { item.onPress(); });

  expect(savePreferences).toHaveBeenCalledWith({ language: 'it' });
  expect(saveProfile).not.toHaveBeenCalled();
  expect(onBack).toHaveBeenCalled();
});

it('still draws language, week start and clock with no profile read, and saves a pick with no signal', async () => {
  held.offline = true;
  const onBack = vi.fn();

  await mount(onBack);

  // No identity fields to edit, but every shipped language is on offer.
  expect(held.fields).toBeNull();
  expect(screen.getAllByRole('menuitemradio').map((row) => row.textContent)).toEqual(SHIPPED_LANGUAGES.map(languageName));

  fireEvent.click(screen.getByRole('menuitemradio', { name: 'Italiano' }));

  const { item } = headerItem();

  expect(item.disabled).toBe(false);
  await act(async () => { item.onPress(); });

  expect(savePreferences).toHaveBeenCalledWith({ language: 'it' });
  expect(saveProfile).not.toHaveBeenCalled();
  expect(onBack).toHaveBeenCalled();
});

it('sends a changed name to the server, and no preference with it', async () => {
  const onBack = vi.fn();

  await mount(onBack);
  held.fields.onName('Ada Lovelace');

  await act(async () => { headerItem().item.onPress(); });

  expect(saveProfile).toHaveBeenCalledWith(held.transport, { name: 'Ada Lovelace' });
  expect(savePreferences).not.toHaveBeenCalled();
  expect(onBack).toHaveBeenCalled();
});

it('says a name needs a connection when the server cannot be reached, after queuing the preference', async () => {
  saveProfile.mockRejectedValueOnce(Object.assign(new Error('offline'), { name: 'TransportError' }));
  const onBack = vi.fn();

  await mount(onBack);
  held.fields.onName('Ada Lovelace');
  fireEvent.click(screen.getByRole('menuitemradio', { name: 'English' }));
  await act(async () => { headerItem().item.onPress(); });

  expect(savePreferences).toHaveBeenCalledWith({ language: 'en' });
  expect(await screen.findByText('Needs a connection')).toBeTruthy();
  expect(onBack).not.toHaveBeenCalled();
});

it('draws a queued zone over the server\'s', async () => {
  held.queued = { timezone: 'America/New_York', timezone_auto: false };

  await mount();

  expect(screen.getByText('America/New_York')).toBeTruthy();
});

it('offers the last list the server sent, not the built-in one, before a read', async () => {
  held.offline = true;
  held.languages = ['en', 'de'];

  await mount();

  expect(screen.getAllByRole('menuitemradio').map((row) => row.textContent)).toEqual(['English', 'Deutsch']);
});

it('queues nothing for a pick of the language already stored', async () => {
  held.profile.languages = ['en', 'it'];
  held.profile.language = 'it';

  await mount();
  fireEvent.click(screen.getByRole('menuitemradio', { name: 'Italiano' }));
  await act(async () => { headerItem().item.onPress(); });

  expect(savePreferences).not.toHaveBeenCalled();
});

it('queues nothing for a tap on the week start already chosen', async () => {
  await mount();
  fireEvent.click(screen.getByText('Monday'));
  await act(async () => {});

  expect(savePreferences).not.toHaveBeenCalled();
});

it('on Android picks the language from the context menu and saves from the header Pressable', async () => {
  held.os = 'android';
  held.profile.languages = ['en', 'it'];
  const onBack = vi.fn();

  await mount(onBack);

  fireEvent.click(screen.getByRole('button', { name: 'Language' }));
  fireEvent.click(await screen.findByRole('option', { name: 'Italiano' }));

  const options = setOptions.mock.calls.at(-1)![0] as any;

  expect(options.unstable_headerRightItems).toBeUndefined();
  await act(async () => { options.headerRight().props.onPress(); });

  expect(savePreferences).toHaveBeenCalledWith({ language: 'it' });
  expect(onBack).toHaveBeenCalled();
});
