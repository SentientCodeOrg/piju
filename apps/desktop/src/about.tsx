/**
 * "About PiJu" in a window of its own (`about.html`; `about_open` builds it).
 *
 * It owns the updater: the `release_*` commands run from here. Main is asked
 * for one thing — the install guard. Before an install the window sends
 * `about:hold {token}`; main answers `about:hold-reply {ok, token}` (refusing
 * while its session migrates or syncs) and keeps sync held until the window
 * reports `about:installed {installed, token}` — or Rust does, token-less, when
 * this window is gone. Main is `App.tsx`'s `ReleaseSurface`.
 */
import { StrictMode, useEffect, useState, useSyncExternalStore } from 'react';
import { createRoot } from 'react-dom/client';
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { DesktopTheme } from './DesktopTheme';
import { applyLocale, LOCALE_CHANGED, mirroredLocale } from './locale';
import { mirroredLook, publishLook } from './look';
import { DesktopUpdater, nativeUpdatePort } from './platform/updater';
import { AboutView, type ReleaseMetadata } from './screens/ReleasePanel';
import { t } from '../../../resources/js/lang/store.js';
import './about.css';

const toMain = (event: string, payload: object = {}) => invoke('about_emit', { event, payload }).catch(() => undefined);

/** A reply main has not given by now is a failure: the window never hangs on a main that is gone. */
export const HOLD_TIMEOUT_MS = 5_000;
let waiting: { token: string; answer(ok: boolean): void } | null = null;

/** The hold's token when main grants it, null when it refuses; throws when main never answers. */
function askHold(): Promise<string | null> {
  const token = crypto.randomUUID();
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      waiting = null;
      // A hold main granted after we gave up would never be released otherwise.
      void toMain('about:installed', { installed: false, token });
      reject(new Error('Main did not answer the hold.'));
    }, HOLD_TIMEOUT_MS);
    waiting = { token, answer: ok => { clearTimeout(timer); waiting = null; resolve(ok ? token : null); } };
    void toMain('about:hold', { token });
  });
}

/** Main refuses the hold while a sync is in flight; syncs are short, so the window asks again for this long before deferring. */
export const HOLD_RETRY_MS = 30_000;

/** Main's hold around the install: refused for HOLD_RETRY_MS → nothing runs; else the result is reported so main can lift it (or keep it till restart). */
async function exclusive(work: () => Promise<boolean>): Promise<boolean> {
  const until = Date.now() + HOLD_RETRY_MS;
  let token = await askHold();
  while (token === null && Date.now() < until) {
    await new Promise(resolve => setTimeout(resolve, 1_000));
    token = await askHold();
  }
  if (token === null) return false;
  let installed = false;
  try { installed = await work(); return installed; }
  finally { void toMain('about:installed', { installed, token }); }
}

// Sync safety is main's to judge, when it answers the hold.
export const updater = new DesktopUpdater(nativeUpdatePort, () => ({ migrating: false, syncing: false }), exclusive);
// What a check found, told to main so its menu label and notice follow the window.
updater.subscribe(() => {
  if (updater.state.kind === 'available') void toMain('about:checked', { version: updater.state.version, urgent: updater.state.urgent === true });
  else if (updater.state.kind === 'current') void toMain('about:checked', { version: null });
});

/** Before the restart main saves what a quit would (`about:restart`, at most about 9 s); a reply it never gives does not keep the window from restarting. */
export const RESTART_TIMEOUT_MS = 12_000;
let restarting: { token: string; answer(): void } | null = null;
function askRestart(): Promise<void> {
  const token = crypto.randomUUID();
  return new Promise(resolve => {
    const done = () => { clearTimeout(timer); restarting = null; resolve(); };
    const timer = setTimeout(done, RESTART_TIMEOUT_MS);
    restarting = { token, answer: done };
    void toMain('about:restart', { token });
  });
}
const restart = async () => { await askRestart(); await updater.restart(); };

// Reopened after an install it did not restart from: the window offers the restart, and checks nothing.
const metadataLoaded = invoke<ReleaseMetadata & { installed?: boolean }>('release_metadata')
  .then(value => { if (value.installed) updater.markInstalled(); return value; });
const title = () => toMain('about:title', { title: t('desktop_about_title', { app: 'PiJu' }) });

function About() {
  const update = useSyncExternalStore(updater.subscribe, () => updater.state);
  const [metadata, setMetadata] = useState<ReleaseMetadata | null>(null);
  const [, redraw] = useState(0);
  // Opened for an update main found: the window confirms it (`?update=1`, or `about:update` when already open).
  const [confirm, setConfirm] = useState(() => new URLSearchParams(location.search).get('update') === '1');
  useEffect(() => {
    let active = true;
    void metadataLoaded.then(value => { if (active) setMetadata(value); }).catch(() => undefined);
    const stops = [
      listen<{ ok: boolean; token?: string }>('about:hold-reply', ({ payload }) => { if (waiting && payload.token === waiting.token) waiting.answer(payload.ok === true); }),
      listen<{ token?: string }>('about:restart-reply', ({ payload }) => { if (restarting && payload?.token === restarting.token) restarting.answer(); }),
      listen('about:check', () => { void updater.check(); }),
      listen('about:update', () => { setConfirm(true); void updater.check(); }),
      listen<string>(LOCALE_CHANGED, ({ payload }) => { void applyLocale(payload, { mirror: false }).then(() => { redraw(n => n + 1); void title(); }); }),
    ];
    const syncLook = () => publishLook(mirroredLook());
    window.addEventListener('storage', syncLook);
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') void toMain('about:close'); };
    document.addEventListener('keydown', onKey);
    return () => {
      active = false;
      stops.forEach(stop => { void stop.then(off => off()).catch(() => undefined); });
      window.removeEventListener('storage', syncLook);
      document.removeEventListener('keydown', onKey);
    };
  }, []);
  useEffect(() => { void title(); }, []);
  // One step: install, and restart at once when it went through (a failed restart offers "Restart PiJu").
  const install = async () => { if ((await updater.installWhenSafe()).installed) await restart(); };
  return metadata ? <AboutView update={update} metadata={metadata} confirm={confirm} onCheck={() => { void updater.check(); }}
    onInstall={() => { void install(); }} onRestart={() => { void restart(); }} onDismiss={() => { void toMain('about:close'); }} /> : null;
}

export const started = (async () => {
  await applyLocale(mirroredLocale(), { mirror: false }).catch(() => undefined);
  createRoot(document.getElementById('root')!).render(<StrictMode><DesktopTheme><About /></DesktopTheme></StrictMode>);
  // `about_open` with `check`: a window it builds is told by its address.
  // After the metadata, so a window reopened over an installed update checks nothing.
  const query = new URLSearchParams(location.search);
  if (query.get('check') === '1' || query.get('update') === '1') void metadataLoaded.catch(() => null).then(() => updater.check());
})();
