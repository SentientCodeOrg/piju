/**
 * The notifications tab's Tier B container — shared by the dialog's pane and
 * `resources/js/web/screens/Account/Notifications.tsx`'s full page.
 *
 * ⚠️ EVERY MATRIX KEY IS A LARAVEL BRACKET PATH, NOT A NESTED OBJECT.
 * `useSettingsForm`'s `toFormData()` (`resources/js/web/settings/
 * useSettingsForm.ts`, frozen by step 0) knows how to encode a boolean, an
 * array and a string — nothing about a two-level matrix. So this container's
 * own `values` type is a FLAT `Record<string, boolean | string>` whose keys
 * are the literal strings PHP already reads: `` `notify[${event}][${channel}]` ``
 * and `` `batched[${event}]` `` — `form.append()` never parses its own key,
 * it only writes it, and `$request->input('notify')` reads the bracket
 * syntax back into a nested array exactly as the Blade `name="notify[…][…]"`
 * inputs always did. No change to `useSettingsForm.ts` was needed or made.
 *
 * ⚠️ ABSENT MEANS OFF, SO EVERY KEY IS ALWAYS PRESENT IN `values`, NEVER
 * OMITTED — `NotificationSettingsController.php:90-95`. `toFormData()` sends
 * a `false` boolean as the string `'0'`, which PHP's own `!empty('0')` reads
 * as falsy exactly like an absent field — so a full, explicit matrix on every
 * submit is both what the server needs and what `useSettingsForm` already
 * does for a plain boolean field; nothing here has to withhold a key to get
 * "off" across the wire.
 *
 * ⚠️ AN EXEMPT EVENT'S `batched[…]` KEY IS NOT IN `values` AT ALL, matching
 * the Blade original drawing no checkbox for it (`notifications-body.blade.
 * php:50-59`) — `TaskNotificationBatch::normalize()` would drop it either
 * way, but not sending it keeps the wire payload the same shape the Blade
 * form always posted.
 */

import React from 'react';

import { NotificationsView, type NotificationsLabels } from '@piju/ui/components/settings/NotificationsView';
import type { MatrixColumn, MatrixRow } from '@piju/ui/components/settings/Matrix';
import { TimeField } from '../leaves/TimeField';
import { useSettingsOpen } from '../open';
import { useSettingsForm } from '../useSettingsForm';

import type { SettingsTabContainerProps } from './index';

const TAB = 'account-notifications';

type FormValues = Record<string, boolean | string>;

export interface NotificationsTabProps {
  events: MatrixRow[];
  channels: MatrixColumn[];
  matrix: Record<string, Record<string, boolean>>;
  batched: Record<string, boolean>;
  batchExempt: string[];
  digestEnabled: boolean;
  quietHours: { from: string; to: string } | null;
  liveHold: boolean;
  labels: NotificationsLabels;
}

function asNotificationsTabProps(value: unknown): NotificationsTabProps {
  return value as NotificationsTabProps;
}

const matrixKey = (event: string, channel: string): string => `notify[${event}][${channel}]`;
const batchedKey = (event: string): string => `batched[${event}]`;

function buildValues(data: NotificationsTabProps): FormValues {
  const values: FormValues = {};

  for (const event of data.events) {
    for (const channel of data.channels) {
      values[matrixKey(event.key, channel.key)] = data.matrix[event.key]?.[channel.key] ?? false;
    }

    if (!data.batchExempt.includes(event.key)) {
      values[batchedKey(event.key)] = data.batched[event.key] ?? false;
    }
  }

  values.digest = data.digestEnabled;
  values.live_hold = data.liveHold;
  values.quiet_on = data.quietHours !== null;
  values.quiet_from = data.quietHours?.from ?? '22:00';
  values.quiet_to = data.quietHours?.to ?? '08:00';

  return values;
}

export default function Notifications(containerProps: SettingsTabContainerProps): React.ReactElement {
  const data = asNotificationsTabProps(containerProps.props);
  const open = useSettingsOpen();

  const form = useSettingsForm<FormValues>({
    tab: TAB,
    initial: buildValues(data),
    action: '/account/notifications',
    onAnswer: containerProps.onAnswer,
    send: containerProps.send,
  });

  const matrixValue: Record<string, Record<string, boolean>> = {};
  const batchedValue: Record<string, boolean> = {};

  for (const event of data.events) {
    matrixValue[event.key] = {};

    for (const channel of data.channels) {
      matrixValue[event.key][channel.key] = Boolean(form.values[matrixKey(event.key, channel.key)]);
    }

    batchedValue[event.key] = Boolean(form.values[batchedKey(event.key)]);
  }

  const onToggleMatrix = (event: string, channel: string, next: boolean): void => {
    form.setData(matrixKey(event, channel), next);
  };

  const onToggleBatched = (event: string, next: boolean): void => {
    form.setData(batchedKey(event), next);
  };

  const onSave = (): void => {
    void form.submit();
  };

  const quietFromField = (
    <TimeField
      label={data.labels.quietFromLabel}
      value={String(form.values.quiet_from)}
      onChange={(next) => form.setData('quiet_from', next)}
      testID="notify-quiet-from-field"
    />
  );

  const quietToField = (
    <TimeField
      label={data.labels.quietToLabel}
      value={String(form.values.quiet_to)}
      onChange={(next) => form.setData('quiet_to', next)}
      testID="notify-quiet-to-field"
    />
  );

  const labels: NotificationsLabels = data.labels;

  return (
    <NotificationsView
      events={data.events}
      channels={data.channels}
      matrix={matrixValue}
      batched={batchedValue}
      batchExempt={data.batchExempt}
      quietOn={Boolean(form.values.quiet_on)}
      liveHold={Boolean(form.values.live_hold)}
      digestEnabled={Boolean(form.values.digest)}
      labels={labels}
      quietFromField={quietFromField}
      quietToField={quietToField}
      onToggleMatrix={onToggleMatrix}
      onToggleBatched={onToggleBatched}
      onQuietOnChange={(next) => form.setData('quiet_on', next)}
      onLiveHoldChange={(next) => form.setData('live_hold', next)}
      onDigestChange={(next) => form.setData('digest', next)}
      onSave={onSave}
      highlight={open.tab === TAB ? open.anchor : undefined}
    />
  );
}
