/**
 * Account › Notifications: which task events reach this reader, on which
 * channel, and the hours nothing may arrive in.
 *
 * ⚠️ TIER A. `resources/js/web/settings/tabs/Notifications.tsx` owns
 * `useSettingsForm`, the two quiet-hours time fields (DOM, Tier B) and the
 * whole-matrix submit; this file owns nothing but the props and callbacks it
 * is handed. See `resources/js/ui/system/MailboxView.tsx` for the same split.
 *
 * ⚠️ EVERY STRING ARRIVES TRANSLATED, INCLUDING THE CROSS PRODUCT.
 * `NotificationSettingsController::show()` builds `events`/`channels` with
 * `__('app.notify_event_' . $event)`/`__('app.notify_channel_' . $channel)`
 * already resolved — this file concatenates no key.
 *
 * ⚠️ THE "TOGETHER" COLUMN IS A COLUMN OF THIS SAME `Matrix`, NOT A SECOND
 * GRID. `columns` is `channels` with one more entry appended
 * (`batchedColumnKey`), and `batchExempt` disables that one cell per exempt
 * event through `Matrix`'s own `disabled(row, col)` — the closest this
 * shared, unowned component gets to the Blade's dash-and-tooltip glyph
 * (`notifications-body.blade.php:50-59`). `Matrix` always draws a `Switch`,
 * never an icon, so an exempt cell is a disabled switch with an
 * accessibility label carrying `app.notify_batched_never` rather than the
 * Blade's `<i class="fas fa-minus">` — a deliberate, documented loss of the
 * exact glyph, not of the rule it draws.
 *
 * ⚠️ AND `Matrix`'S CORNER CELL DRAWS NO TEXT. The Blade table's row-header
 * column carries its own heading, `__('app.notify_event')` ("Event") — a
 * caption `Matrix` (shared, unowned vocabulary) has no slot for. `labels`
 * still carries `eventColumn` in case a later version of `Matrix` grows one.
 *
 * ⚠️ THE TWO TIME FIELDS ARE NODE PROPS, THE PATTERN `UsageView.picker`
 * TAKES (`resources/js/web/screens/System/Usage.tsx`'s own docblock) — Tier A
 * may not draw `<input type="time">`, and they must keep their own typed
 * values live while `quietOn` is off (`notifications-body.blade.php:96-100`),
 * which only a container holding real form state can do.
 *
 * ⚠️ `highlight` TONES ONE SECTION; SEE `AppearanceView.tsx`'S OWN NOTE ON
 * WHY IT DOES NOT SCROLL. `HIGHLIGHTS` are the three anchors
 * `TasksSettingsIndex` names for this tab — not `notify-live`, which carries
 * no index entry despite having its own heading in the Blade original.
 */

import React from 'react';
import { StyleSheet, View, type StyleProp } from '@piju/ui';

import { Notice } from '@piju/ui/components/system/Notice';
import { Button } from '@piju/ui/components/system/Button';
import { useTokens } from '@piju/ui/tokens';

import { Matrix, type MatrixColumn, type MatrixRow } from './Matrix';
import { SettingsGroup } from '@piju/ui/components/settings/SettingsGroup';
import { Toggle } from '@piju/ui/components/settings/Toggle';

export const HIGHLIGHTS = ['notify-events', 'notify-quiet', 'notify-digest'] as const;

/** The extra column appended to `channels` for the "together" switch. */
const BATCHED_COLUMN = 'batched';

export interface NotificationsLabels {
  eventsHeading: string;
  eventsHint: string;
  eventColumn: string;
  batchedColumn: string;
  batchedHint: string;
  batchedNever: string;
  quietHeading: string;
  quietHint: string;
  quietLabel: string;
  quietFromLabel: string;
  quietToLabel: string;
  quietHeld: string;
  quietReminder: string;
  liveHeading: string;
  liveHint: string;
  liveLabel: string;
  liveHeld: string;
  liveDrawer: string;
  digestHeading: string;
  digestHint: string;
  digestLabel: string;
  save: string;
}

export interface NotificationsViewProps {
  events: MatrixRow[];
  channels: MatrixColumn[];
  /** `matrix[event][channel]` — every key present, absent-means-off already resolved. */
  matrix: Record<string, Record<string, boolean>>;
  /** `batched[event]` — a separate answer from the channel matrix. */
  batched: Record<string, boolean>;
  /** Events the batched column is skipped for — `TaskNotificationBatch::EXEMPT_EVENTS`. */
  batchExempt: string[];
  quietOn: boolean;
  liveHold: boolean;
  digestEnabled: boolean;
  labels: NotificationsLabels;
  /** The Tier B `<input type="time">` leaf for "from" — see the file's own docblock. */
  quietFromField: React.ReactNode;
  /** The Tier B `<input type="time">` leaf for "until". */
  quietToField: React.ReactNode;
  onToggleMatrix: (event: string, channel: string, next: boolean) => void;
  onToggleBatched: (event: string, next: boolean) => void;
  onQuietOnChange: (next: boolean) => void;
  onLiveHoldChange: (next: boolean) => void;
  onDigestChange: (next: boolean) => void;
  onSave: () => void;
  highlight?: string;
  saveIcon?: React.ReactNode;
}

export function NotificationsView(props: NotificationsViewProps): React.ReactElement {
  const tokens = useTokens();
  const { labels } = props;

  const styles = StyleSheet.create({
    root: {
      gap: 16,
    },
    ring: {
      borderRadius: 14,
    },
    ringOn: {
      borderWidth: 2,
      borderStyle: 'solid',
      borderColor: tokens.accent,
    },
    quietRow: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      alignItems: 'flex-end',
      gap: 16,
    },
    quietField: {
      gap: 4,
    },
    actions: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
    },
  });

  const tone = (anchor: string): StyleProp => [styles.ring, props.highlight === anchor && styles.ringOn];

  const columns: MatrixColumn[] = [...props.channels, { key: BATCHED_COLUMN, label: labels.batchedColumn }];

  const value: Record<string, Record<string, boolean>> = {};
  for (const row of props.events) {
    value[row.key] = { ...props.matrix[row.key], [BATCHED_COLUMN]: props.batched[row.key] ?? false };
  }

  const rowLabel = (row: string): string => props.events.find((event) => event.key === row)?.label ?? row;
  const columnLabel = (column: string): string => columns.find((candidate) => candidate.key === column)?.label ?? column;

  const disabled = (row: string, column: string): boolean => column === BATCHED_COLUMN && props.batchExempt.includes(row);

  const cellLabel = (row: string, column: string): string =>
    disabled(row, column) ? `${rowLabel(row)} — ${labels.batchedNever}` : `${rowLabel(row)} — ${columnLabel(column)}`;

  const onToggle = (row: string, column: string, next: boolean): void => {
    if (column === BATCHED_COLUMN) {
      props.onToggleBatched(row, next);

      return;
    }

    props.onToggleMatrix(row, column, next);
  };

  return (
    <View style={styles.root} testID="account-notifications-view">
      <View style={tone('notify-events')} testID="notify-events">
        <SettingsGroup title={labels.eventsHeading} hint={labels.eventsHint}>
          <Matrix
            rows={props.events}
            columns={columns}
            value={value}
            onToggle={onToggle}
            disabled={disabled}
            labels={cellLabel}
            testID="notify-matrix"
          />

          <Notice tone="info">{labels.batchedHint}</Notice>
        </SettingsGroup>
      </View>

      <View style={tone('notify-quiet')} testID="notify-quiet">
        <SettingsGroup title={labels.quietHeading} hint={labels.quietHint}>
          <Toggle
            label={labels.quietLabel}
            value={props.quietOn}
            onChange={props.onQuietOnChange}
            testID="notify-quiet-on"
          />

          <View style={styles.quietRow}>
            <View style={styles.quietField} testID="notify-quiet-from">
              {props.quietFromField}
            </View>
            <View style={styles.quietField} testID="notify-quiet-to">
              {props.quietToField}
            </View>
          </View>

          <Notice tone="info">{labels.quietHeld}</Notice>
          <Notice tone="info">{labels.quietReminder}</Notice>
        </SettingsGroup>
      </View>

      <SettingsGroup title={labels.liveHeading} hint={labels.liveHint} testID="notify-live">
        <Toggle label={labels.liveLabel} value={props.liveHold} onChange={props.onLiveHoldChange} testID="notify-live-hold" />

        <Notice tone="info">{labels.liveHeld}</Notice>
        <Notice tone="info">{labels.liveDrawer}</Notice>
      </SettingsGroup>

      <View style={tone('notify-digest')} testID="notify-digest">
        <SettingsGroup title={labels.digestHeading} hint={labels.digestHint}>
          <Toggle
            label={labels.digestLabel}
            value={props.digestEnabled}
            onChange={props.onDigestChange}
            testID="notify-digest-toggle"
          />
        </SettingsGroup>
      </View>

      <View style={styles.actions}>
        <Button label={labels.save} icon={props.saveIcon} onPress={props.onSave} testID="notifications-save" />
      </View>
    </View>
  );
}
