/**
 * Account › Mail to task — A2 of `dev-docs/2026-09-24-desktop-settings-and-
 * language.md`. A thin host, not the web's own `Email.tsx` container: that
 * one draws the address itself and posts to `/account/email/regenerate`,
 * neither of which the mirror carries — `MailSettingsController::show()`
 * withholds `mailAddress` on `api.*`, and `regenerate` is not mirrored at
 * all (decision 8, long-lived secrets stay in the browser). This file draws
 * only what the mirror answers: the intro, a "Show address" row that opens
 * the web page, and the on/off switch, which works in place.
 *
 * ⚠️ NOT `EmailView` — that Tier A component draws the secret address and
 * the regenerate row unconditionally once `mailConfigured` is true
 * (`packages/ui/components/settings/EmailView.tsx`), which is exactly the
 * shape this mirror does not have. Reusing it would mean inventing an
 * address to satisfy its props, or forking it — this file assembles the
 * same leaf components (`SettingsGroup`, `Toggle`, `Notice`) instead, the
 * way `SettingsProfile.tsx` hosts `ProfileView` directly rather than the
 * web's `Profile.tsx` container.
 *
 * ⚠️ THE SWITCH AUTO-SAVES, `Email.tsx`'s OWN REASON — the effect below fires
 * only once `form.values.enabled` has actually moved AWAY FROM THE LOADED
 * VALUE, never on a "first run" flag. A boolean ref that just remembers
 * "have I run once" is wrong under StrictMode's double-invoke: React runs
 * the same effect twice on one mount with no state change in between, so a
 * flag that flips true on the first pass sees the SECOND pass as "not the
 * mount anymore" and posts a switch nobody touched. Comparing against the
 * value this load actually seeded is correct on any number of re-runs,
 * because the value truly has not moved until a real toggle changes it.
 *
 * ⚠️ THE CACHE HOLDS ONLY `mailConfigured`/`mailEnabled`/`labels` — never
 * the whole response body. The mirror already withholds `mailAddress` on
 * `api.*` (`MailSettingsController::show()`), but this file builds `held`'s
 * entry field by field rather than trusting a type cast over the raw body,
 * so the address can never ride along even by accident.
 */

import { useEffect, useRef, useState } from 'react';
import { openUrl } from '@tauri-apps/plugin-opener';
import { Text, View } from '@piju/ui';
import { Button } from '@piju/ui/components/system/Button';
import { Notice } from '@piju/ui/components/system/Notice';
import { SettingsGroup } from '@piju/ui/components/settings/SettingsGroup';
import { Toggle } from '@piju/ui/components/settings/Toggle';
import type { Transport } from '@piju/core/wire/types';
import { useSettingsForm } from '../../../../resources/js/web/settings/useSettingsForm';
import { t } from '../../../../resources/js/lang/store.js';
import { DESKTOP_BASE_URL } from '../session/session';
import { bearerSender, flashAnswer } from './Settings';

interface EmailMirror {
  mailConfigured: boolean;
  mailEnabled: boolean;
  labels: {
    intro: string;
    addressHeading: string;
    notConfigured: string;
    switchHeading: string;
    enabledLabel: string;
    enabledHint: string;
    pausedHint: string;
  };
}

/** The last mirror each account read — what an offline tab shows, greyed by `Settings.tsx`. Field by field: see the file's own docblock. */
const held = new Map<string, EmailMirror>();

/** Only `mailConfigured`/`mailEnabled`/`labels`, off the raw body — never a type cast over the whole response. */
function narrow(body: Record<string, unknown>): EmailMirror {
  return { mailConfigured: Boolean(body.mailConfigured), mailEnabled: Boolean(body.mailEnabled), labels: body.labels as EmailMirror['labels'] };
}

/** Clears every account's cached mirror — `settingsCache.ts`'s `forgetSettings()`. */
export function forgetEmailCache(): void {
  held.clear();
}

export function SettingsEmail({ transport, online, account, onSaved }: {
  transport: Transport; online: boolean; account: string;
  /** A write that answered `ok` — wakes sync, `SettingsMirrorTab`'s own reason. */
  onSaved?(): void;
}) {
  const [data, setData] = useState<EmailMirror | null>(held.get(account) ?? null);
  // Bumped by a READ only, `SettingsProfile.tsx`'s own reason: a fresh read
  // re-seeds the switch's form, a save does not.
  const [reads, setReads] = useState(0);

  useEffect(() => {
    if (!online) return undefined;
    let alive = true;
    void transport({ method: 'GET', path: '/api/v1/account/email', headers: { Accept: 'application/json' } }).then(answer => {
      if (answer.status !== 200 || typeof answer.body !== 'object' || answer.body === null) return;
      const found = narrow(answer.body as Record<string, unknown>);
      held.set(account, found);
      if (alive) { setData(found); setReads(n => n + 1); }
    }).catch(() => undefined);
    return () => { alive = false; };
  }, [transport, account, online]);

  if (data === null) return null;

  return <Loaded key={reads} data={data} transport={transport} onSaved={onSaved} />;
}

function Loaded({ data, transport, onSaved }: { data: EmailMirror; transport: Transport; onSaved?(): void }) {
  const { labels } = data;

  const form = useSettingsForm<{ enabled: boolean }>({
    tab: 'account-email-enabled',
    initial: { enabled: data.mailEnabled },
    action: '/account/email/enabled',
    send: bearerSender(transport),
    onAnswer: answer => {
      flashAnswer(answer);
      if (answer.ok) onSaved?.();
    },
  });

  // The value this MOUNT actually seeded `form` with — `useSettingsForm` can
  // seed from a leftover draft rather than `data.mailEnabled` (a reader who
  // toggled and left before a save lands one), so this is what the auto-save
  // effect below compares against, never the raw prop and never a "have I
  // run once" flag. See the file's own docblock.
  const loaded = useRef(form.values.enabled);

  useEffect(() => {
    if (form.values.enabled === loaded.current) return;
    loaded.current = form.values.enabled;
    void form.submit();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [form.values.enabled]);

  return <View style={{ gap: 20 }} testID="desktop-settings-email">
    <Notice tone="info">{labels.intro}</Notice>
    {!data.mailConfigured ? (
      <Notice tone="info" testID="desktop-email-not-configured">{labels.notConfigured}</Notice>
    ) : <>
      <SettingsGroup title={labels.addressHeading}>
        <Button label={t('desktop_settings_email_show_address')} tone="ghost"
          onPress={() => { void openUrl(`${DESKTOP_BASE_URL}/account/email`).catch(() => undefined); }}
          testID="desktop-email-show-address" />
        <Text style={{ fontSize: 12 }} testID="desktop-email-show-address-hint">{t('desktop_settings_email_show_address_hint')}</Text>
      </SettingsGroup>
      <SettingsGroup title={labels.switchHeading}>
        <Toggle label={labels.enabledLabel} hint={form.values.enabled ? labels.enabledHint : labels.pausedHint}
          value={form.values.enabled} onChange={next => form.setData('enabled', next)}
          disabled={form.processing} error={form.errors.enabled} testID="desktop-email-enabled" />
      </SettingsGroup>
    </>}
  </View>;
}
