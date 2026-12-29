import { useEffect, useSyncExternalStore } from 'react';
import { App } from './App';
import type { DesktopRuntime } from './session/runtime';
import { t } from '../../../resources/js/web/t';

/** Runtime ownership belongs to the native process, not StrictMode effects. */
export function DesktopRoot({ runtime }: { runtime: DesktopRuntime }) {
  const state = useSyncExternalStore(runtime.subscribe, runtime.getSnapshot);
  useEffect(() => { void runtime.start(); }, [runtime]);
  if (state.kind === 'loading') return <main aria-live="polite"><h1>PiJu</h1><p>{t('desktop_opening_workspace')}</p></main>;
  if (state.kind === 'failed') return <main><h1>PiJu</h1><p role="alert">{t('desktop_workspace_open_failed')}</p><button onClick={() => void runtime.retry()}>{t('desktop_retry')}</button><button onClick={() => void runtime.beginBrowserSignIn()}>{t('desktop_sign_in_browser')}</button></main>;
  // Keyed on the locale: a changed one remounts the signed-in tree (the web reloads). Queue and SQLite live in the runtime.
  return <App key={state.locale} session={state.session} />;
}
