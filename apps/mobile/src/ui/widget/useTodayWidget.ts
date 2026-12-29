/**
 * Keeps the home-screen widget in step (D18b): drains its ticks and rewrites
 * its snapshot on launch, on every foreground, and on every revision — which
 * every sync ends with, so "after each pull" needs no hook of its own. Signed
 * out, it clears the snapshot and every pending tick: no title outlives its
 * account. A drain that queued anything `touch()`es, which also schedules the
 * sync that sends it.
 *
 * While the app is alive it also refreshes on each widget tap (a tick drains at
 * once, and a snapshot the tick's own write clobbered is written again — see
 * `host.ts`), and redraws the Android widget on a light/dark switch.
 * ponytail: a switch with no JS alive leaves the Android colours stale until
 * the next redraw (a tick, midnight, the next launch); expo-widgets emits no
 * day/night colour pairs for the launcher to swap on its own.
 */
import { useEffect, useRef } from 'react';
import { Appearance, AppState } from 'react-native';

import type { App } from '../state';
import { deviceWidgetHost, onWidgetInteraction, redrawWidget } from './host';
import { refreshWidget, widgetOwner } from './today';

export function useTodayWidget(app: Pick<App, 'db' | 'pairing' | 'today' | 'locale' | 'revision' | 'touch'>): void {
  const owner = app.pairing ? widgetOwner(app.pairing) : null;
  const refresh = useRef(() => {});

  refresh.current = () => {
    void deviceWidgetHost()
      .then((host) => (host ? refreshWidget(host, app.db, owner ? { owner, today: app.today, locale: app.locale } : null) : 0))
      .then((queued) => { if (queued > 0) app.touch(); })
      .catch(() => {});
  };

  useEffect(() => refresh.current(), [app.db, owner, app.revision, app.today, app.locale]);

  useEffect(() => {
    const sub = AppState.addEventListener('change', (next) => { if (next === 'active') refresh.current(); });
    const tapped = onWidgetInteraction(() => refresh.current());
    const scheme = Appearance.addChangeListener(() => { void redrawWidget().catch(() => {}); });

    return () => {
      sub.remove();
      tapped();
      scheme.remove();
    };
  }, []);
}
