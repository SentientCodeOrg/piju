/**
 * A2 of `dev-docs/2026-09-24-desktop-settings-and-language.md`: the four
 * `/api/v1` mirrors that need nothing more than "fetch, then mount the web's
 * own container" — Notifications, New tasks, Goals, Habits. Mail to task is its own
 * file (`SettingsEmail.tsx`): its mirror withholds the address, which none of
 * these four needs to withhold anything for.
 *
 * ⚠️ ONE GET, CACHED PER ACCOUNT AND TAB — `SettingsProfile.tsx`'s own
 * `held` pattern, restated generically. Offline shows the last read;
 * `Settings.tsx`'s `MIRRORED` set is what actually greys the pane, so this
 * file only has to skip the fetch and keep whatever it already has.
 *
 * ⚠️ ONLY THE NAMED `fields` ARE KEPT, NEVER THE WHOLE RESPONSE BODY.
 * `AnswersSettingsPanel::settingsTab()` answers the same envelope the
 * Inertia page gets (`title`, `dateline`, `url`, `bodyClass`, `flash`,
 * alongside the tab's own fields), none of which any container reads — this
 * file picks only the caller's own prop keys before caching or mounting, so
 * the cache is exactly the container's own prop shape and nothing this file
 * did not name reaches it.
 *
 * ⚠️ THE CONTAINER MOUNTS UNCHANGED — `useSettingsForm`'s optional `send`
 * port (`resources/js/web/settings/tabs/index.ts`'s `SettingsTabContainerProps`)
 * is the only new plumbing.
 *
 * ⚠️ `onSaved` WAKES SYNC, IT DOES NOT REFRESH THIS PANE. A successful write
 * changes a row (`compose_prefs`, `habits_off`, …) the offline feed also
 * carries; `DesktopWork.tsx` passes its own `bumpAndSync` so the next pull
 * lands the same values sync would have read anyway, the same reason
 * `SettingsProfile.tsx`'s save re-seeds `held` rather than waiting on a pull.
 */

import { useEffect, useState, type ComponentType } from 'react';
import { Text, View } from '@piju/ui';
import { Button } from '@piju/ui/components/system/Button';
import type { Transport } from '@piju/core/wire/types';
import type { SettingsTabContainerProps } from '../../../../resources/js/web/settings/tabs';
import { t } from '../../../../resources/js/lang/store.js';
import { bearerSender, flashAnswer } from './Settings';

/** Keyed `${account}:${path}` — one cache per reader, per mirrored tab. */
const held = new Map<string, unknown>();

/** Only `fields`, off `body` — see the file's own docblock. */
function pick(body: Record<string, unknown>, fields: readonly string[]): unknown {
  const out: Record<string, unknown> = {};
  for (const field of fields) out[field] = body[field];
  return out;
}

/**
 * A THIN WRAPPER, KEYED ON `${account}:${path}` — every caller (`DesktopWork.
 * tsx`) mounts Notifications, New tasks and Habits through this SAME
 * component type, so switching between them without this key would not
 * remount at all: React reuses the fiber and its `props` state across the
 * prop change, rendering the WRONG container with the PREVIOUS tab's shape
 * for one render before the effect catches up — `NewTasksView` crashing on a
 * `values` that was actually Notifications' matrix is exactly that. Keying
 * here, once, means no call site has to remember it.
 */
export function SettingsMirrorTab(props: {
  /** The web path this tab already posts to — the mirror's GET is the same path under `/api/v1`. */
  path: string;
  account: string;
  /** The container's own top-level prop keys — the only ones ever cached or passed on. */
  fields: readonly string[];
  Container: ComponentType<SettingsTabContainerProps>;
  transport: Transport;
  online: boolean;
  /** A write that answered `ok` — wakes sync so the row it changed is not read stale until the next timed pull. */
  onSaved?(): void;
}) {
  return <Mirrored key={`${props.account}:${props.path}`} {...props} />;
}

function Mirrored({ path, account, fields, Container, transport, online, onSaved }: {
  path: string; account: string; fields: readonly string[]; Container: ComponentType<SettingsTabContainerProps>;
  transport: Transport; online: boolean; onSaved?(): void;
}) {
  const key = `${account}:${path}`;
  const [props, setProps] = useState<unknown | null>(held.get(key) ?? null);
  // ⚠️ L6 OF THE A3 REVIEW. A read that never lands (a 500, a timeout, a body
  // that is not JSON) used to leave `props` at `null` forever — a blank pane
  // with no way to tell "still loading" from "broken" apart, and no way back
  // without leaving the tab. `retry` is bumped by the button below and re-runs
  // the same effect.
  const [failed, setFailed] = useState(false);
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    if (!online) return undefined;
    let alive = true;
    void transport({ method: 'GET', path: `/api/v1${path}`, headers: { Accept: 'application/json' } }).then(answer => {
      if (answer.status !== 200 || typeof answer.body !== 'object' || answer.body === null) { if (alive) setFailed(true); return; }
      const narrowed = pick(answer.body as Record<string, unknown>, fields);
      held.set(key, narrowed);
      if (alive) { setProps(narrowed); setFailed(false); }
    }).catch(() => { if (alive) setFailed(true); });
    return () => { alive = false; };
  }, [path, key, fields, transport, online, retry]);

  if (props === null) {
    if (!failed) return null;
    return <View style={{ gap: 8 }} testID={`settings-mirror-failed-${key}`}>
      <Text role="status">{t('load_failed')}</Text>
      <Button label={t('desktop_retry')} tone="ghost" onPress={() => setRetry(n => n + 1)} />
    </View>;
  }

  return <Container props={props} send={bearerSender(transport)} onAnswer={answer => {
    flashAnswer(answer);
    if (answer.ok) onSaved?.();
  }} />;
}

/** Clears every mirrored tab's cache — `settingsCache.ts`'s `forgetSettings()`. */
export function forgetMirrorCache(): void {
  held.clear();
}
