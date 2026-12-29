/**
 * A list of rows with per-row action buttons — the shape the vanilla draws
 * four different ways for feeds, passkeys, devices, subscriptions and linked
 * identities, collapsed into one component here.
 *
 * ⚠️ TIER A. Reuses `resources/js/ui/system/Button.tsx` for each action and
 * `Chip.tsx` for the optional badge, the same way `SystemTable`'s cells take
 * whatever a caller hands them rather than growing their own button or pill.
 *
 * ⚠️ ONE EMPTY STATE, DRAWN INSTEAD OF THE LIST, NOT ALONGSIDE IT. `rows.
 * length === 0` never renders a hairline with nothing under it — the same
 * rule `SystemTable`'s own empty row follows, restated here as an early
 * return because this component has no header row to keep.
 */

import React from 'react';
import { StyleSheet, Text, View } from '@piju/ui';

import { useTokens } from '@piju/ui/tokens';
import { Button, type ButtonProps } from '@piju/ui/components/system/Button';
import { Chip } from '../system/Chip';

export interface SettingsListAction {
  key: string;
  label: string;
  tone?: ButtonProps['tone'];
  onPress: () => void;
  disabled?: boolean;
}

export interface SettingsListRow {
  key: string;
  title: string;
  detail?: string;
  meta?: string;
  actions: SettingsListAction[];
  badge?: string;
  badgeTone?: 'error' | 'warning';
}

export interface SettingsListProps {
  rows: SettingsListRow[];
  empty: string;
  testID?: string;
}

export function SettingsList(props: SettingsListProps): React.ReactElement {
  const tokens = useTokens();

  const styles = StyleSheet.create({
    empty: {
      alignItems: 'center',
      paddingBlock: 24,
    },
    emptyText: {
      fontFamily: tokens['font-sans'],
      fontSize: 13,
      color: tokens.muted,
    },
    list: {
      gap: 0,
    },
    row: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 12,
      paddingBlock: 12,
    },
    rowDivider: {
      borderTopWidth: 1,
      borderStyle: 'solid',
      borderColor: tokens.line,
    },
    main: {
      flexGrow: 1,
      flexShrink: 1,
      minWidth: 0,
      gap: 3,
    },
    titleRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
    },
    title: {
      fontFamily: tokens['font-sans'],
      fontSize: 13,
      fontWeight: 600,
      color: tokens.ink,
    },
    detail: {
      fontFamily: tokens['font-sans'],
      fontSize: 12,
      color: tokens.muted,
    },
    meta: {
      fontFamily: tokens['font-sans'],
      fontSize: 11.5,
      color: tokens.faint,
    },
    actions: {
      flexDirection: 'row',
      flexShrink: 0,
      gap: 8,
    },
  });

  if (props.rows.length === 0) {
    return (
      <View style={styles.empty} testID={props.testID}>
        <Text style={styles.emptyText}>{props.empty}</Text>
      </View>
    );
  }

  return (
    <View style={styles.list} testID={props.testID}>
      {props.rows.map((row, index) => (
        <View key={row.key} style={[styles.row, index > 0 && styles.rowDivider]}>
          <View style={styles.main}>
            <View style={styles.titleRow}>
              <Text style={styles.title}>{row.title}</Text>
              {row.badge !== undefined && <Chip label={row.badge} tone={row.badgeTone} />}
            </View>

            {row.detail !== undefined && <Text style={styles.detail}>{row.detail}</Text>}
            {row.meta !== undefined && <Text style={styles.meta}>{row.meta}</Text>}
          </View>

          <View style={styles.actions}>
            {row.actions.map((action) => (
              <Button
                key={action.key}
                label={action.label}
                tone={action.tone}
                onPress={action.onPress}
                disabled={action.disabled}
                testID={props.testID === undefined ? undefined : `${props.testID}-${row.key}-${action.key}`}
              />
            ))}
          </View>
        </View>
      ))}
    </View>
  );
}
