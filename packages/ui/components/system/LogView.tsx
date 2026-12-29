/**
 * System › Log: the last entries of the application log, newest first.
 *
 * ⚠️ TIER A. See dev-docs/2026-09-05-pijuapp-react-frontend.md §18 and
 * `TrashView.tsx` for the container/view split this follows:
 * `resources/js/web/screens/System/Log.tsx` owns Inertia, the filter form —
 * real DOM `<select>`/`<input>` the Blade page also drew, class-for-class —
 * and the app bar; this file owns nothing but the props and callbacks it is
 * handed.
 *
 * ⚠️ EVERY STRING ARRIVES TRANSLATED AND FORMATTED. `SystemLogController::
 * show()` builds `windowNote`, `cappedNote` and every label with `__()` and
 * the Blade partial's own `$mb` closure; there is no translator import here
 * and there must never be one.
 *
 * ⚠️ EACH ENTRY STANDS IN FOR THE BLADE `<details>`. React Native has no
 * disclosure element, so a `Pressable` summary row toggles this component's
 * own `open` state per entry, and the detail — a `<pre>` in Blade — becomes a
 * monospace `Text` block shown only while that row is open.
 *
 * ⚠️ AND ANY NUMBER OF THEM AT ONCE, MATCHING NATIVE `<details>`. Each Blade
 * `<details>` is independent — nothing closed one when another opened — so
 * the open rows are a `Set`, not a single "which one" value; this is not an
 * accordion.
 *
 * ⚠️ `levelTone` ARRIVES ALREADY DECIDED, the same three-way mapping
 * `system-log-body.blade.php`'s own `$tone` closure made (emergency/alert/
 * critical/error → error, warning/notice → warning, anything else → null) —
 * this file only draws the `Chip` it is told to, `muted` rather than toned
 * when there is nothing wrong, mirroring `.tasks-log-level--info`.
 *
 * ⚠️ THE PURGE PANEL IS `ConfirmPanel`, NOT A SECOND INLINE BUILD. Unlike
 * `NonprofitsView`'s refuse note (which needs a multiline field
 * `ConfirmPanel` cannot offer), emptying a log is a plain yes/no with a name
 * to read back — exactly the shape `ConfirmPanel` was built for. The typed
 * file name is not asked for here: the Blade modal did not ask for one
 * either, only named the file it would empty in its body text.
 */

import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from '@piju/ui';

import { useTokens } from '@piju/ui/tokens';
import { Button, Chip, ConfirmPanel, Hint } from './index';

export interface LogEntry {
  at: string;
  level: string;
  levelTone: 'error' | 'warning' | null;
  message: string;
  detail: string;
}

export interface LogLabels {
  fileLabel: string;
  levelLabel: string;
  levelAny: string;
  queryPlaceholder: string;
  filter: string;
  purge: string;
  /** `:file` already substituted. */
  purgeBody: string;
  purgeNote: string;
  cancel: string;
  empty: string;
  /** Accessible name of the entry toggle only — never printed. */
  showDetail: string;
  hideDetail: string;
}

export interface LogViewProps {
  entries: LogEntry[];
  /** The file the purge button empties — the one the filter is currently showing. */
  file: string;
  windowNote: string;
  cappedNote: string | null;
  labels: LogLabels;
  purgeIcon: React.ReactNode;
  noteIcon: React.ReactNode;
  emptyIcon: React.ReactNode;
  onPurge: (file: string) => void;
}

export function LogView(props: LogViewProps): React.ReactElement {
  const tokens = useTokens();
  const [purgeOpen, setPurgeOpen] = useState(false);
  const [openIndexes, setOpenIndexes] = useState<ReadonlySet<number>>(() => new Set());

  const styles = StyleSheet.create({
    root: {
      gap: 12,
    },
    purgeBlock: {
      gap: 8,
      alignItems: 'flex-start',
    },
    noteRow: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: 8,
    },
    noteText: {
      flex: 1,
      gap: 2,
    },
    list: {
      gap: 6,
    },
    entry: {
      borderWidth: 1,
      borderStyle: 'solid',
      borderColor: tokens.line,
      borderRadius: 8,
      backgroundColor: tokens.surface,
    },
    summary: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
      paddingBlock: 8,
      paddingInline: 10,
    },
    at: {
      fontFamily: tokens['font-sans'],
      width: 150,
      flexShrink: 0,
      fontSize: 12,
      color: tokens.muted,
    },
    message: {
      fontFamily: tokens['font-sans'],
      flex: 1,
      fontSize: 13,
      color: tokens.ink,
    },
    detail: {
      fontFamily: tokens['font-mono'],
      fontSize: 12,
      lineHeight: 17,
      color: tokens.ink,
      backgroundColor: tokens['surface-2'],
      padding: 10,
      borderRadius: 8,
      borderWidth: 1,
      borderStyle: 'solid',
      borderColor: tokens.line,
      marginInline: 10,
      marginBlockEnd: 10,
    },
    empty: {
      alignItems: 'center',
      paddingBlock: 24,
      gap: 8,
    },
    emptyText: {
      fontFamily: tokens['font-sans'],
      fontSize: 13,
      color: tokens.muted,
    },
  });

  const confirmPurge = (): void => {
    props.onPurge(props.file);
    setPurgeOpen(false);
  };

  const toggleEntry = (index: number): void => {
    setOpenIndexes((was) => {
      const next = new Set(was);

      if (next.has(index)) {
        next.delete(index);
      } else {
        next.add(index);
      }

      return next;
    });
  };

  return (
    <View style={styles.root}>
      <View style={styles.purgeBlock}>
        <Button
          label={props.labels.purge}
          tone="danger"
          icon={props.purgeIcon}
          onPress={() => setPurgeOpen(true)}
          testID="system-log-purge-open"
        />

        <ConfirmPanel
          open={purgeOpen}
          danger
          title={props.labels.purge}
          body={props.labels.purgeBody}
          note={props.labels.purgeNote}
          confirmLabel={props.labels.purge}
          cancelLabel={props.labels.cancel}
          onConfirm={confirmPurge}
          onCancel={() => setPurgeOpen(false)}
          testID="system-log-purge-panel"
        />
      </View>

      <View style={styles.noteRow}>
        {props.noteIcon}
        <View style={styles.noteText}>
          <Hint>{props.windowNote}</Hint>
          {props.cappedNote !== null && <Hint>{props.cappedNote}</Hint>}
        </View>
      </View>

      {props.entries.length === 0 ? (
        <View style={styles.empty}>
          {props.emptyIcon}
          <Text style={styles.emptyText}>{props.labels.empty}</Text>
        </View>
      ) : (
        <View style={styles.list}>
          {props.entries.map((entry, index) => {
            const open = openIndexes.has(index);

            return (
              <View key={index} style={styles.entry}>
                <Pressable
                  onPress={() => toggleEntry(index)}
                  accessibilityLabel={open ? props.labels.hideDetail : props.labels.showDetail}
                  title={open ? props.labels.hideDetail : props.labels.showDetail}
                  style={styles.summary}
                  testID={`system-log-entry-${index}`}
                >
                  <Text style={styles.at} numberOfLines={1}>
                    {entry.at}
                  </Text>

                  <Chip label={entry.level} tone={entry.levelTone ?? undefined} muted={entry.levelTone === null} />

                  <Text style={styles.message} numberOfLines={open ? undefined : 1}>
                    {entry.message}
                  </Text>
                </Pressable>

                {open && entry.detail !== '' && (
                  <Text style={styles.detail} testID={`system-log-detail-${index}`}>
                    {entry.detail}
                  </Text>
                )}
              </View>
            );
          })}
        </View>
      )}
    </View>
  );
}
