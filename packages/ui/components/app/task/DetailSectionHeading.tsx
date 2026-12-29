import React from 'react';
import { Platform, Pressable, StyleSheet, Text, View } from '../../../index';
import { useTokens } from '../../../tokens';

/** Shared section caption and count; the host owns folding and its body. */
export function DetailSectionHeading(props: {
  label: string;
  /** Pre-formatted, or `''` to draw no badge — `task-drawer.js`'s own `countOn()`: "`n > 0 ? String(n) : ''`", never "0". */
  count: string;
  /**
   * ⚠️ THE DEPENDENCIES BADGE IS A WARNING, NOT A TALLY —
   * `.tasks-drawer-count--blocked` (`app-drawer.css:2472-2477`) recolours the
   * plain grey base to `--brick` on `--brick-tint`, in its own words, because
   * the number it carries is how many things are stopping this task rather
   * than how many things are in a list. Only that one section passes it;
   * `undefined` is the grey every other fold already wore.
   */
  countTone?: 'warning';
  open?: boolean;
  onToggle?: () => void;
  icon?: (glyph: string) => React.ReactNode;
  testID?: string;
}): React.ReactElement {
  const tokens = useTokens();
  const bodyId = props.testID === undefined ? undefined : `${props.testID}-body`;

  const styles = StyleSheet.create({
    row: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
    },
    toggle: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      flexShrink: 1,
      // A caption is ~14pt tall; a thumb needs 44. Native only: the web fold keeps its look.
      ...(Platform.OS !== 'web' ? { minHeight: 44 } : {}),
    },
    caret: {
      width: 10,
      fontFamily: tokens['font-sans'],
      fontSize: 9.6,
      lineHeight: 9.6,
      color: tokens.ink,
    },
    // Same "section caption" signature (10.88/800/uppercase/0.76 tracking) as
    // `SectionCaption`'s own `label` — see its docblock for the measured
    // Blade rule (`.tasks-drawer-section`, `app-drawer.css:1270-1280`) both
    // share.
    label: {
      fontFamily: tokens['font-sans'],
      fontSize: 10.88,
      fontWeight: 800,
      letterSpacing: 0.76,
      textTransform: 'uppercase',
      color: tokens.ink,
    },
    countWarning: {
      color: tokens.brick,
      backgroundColor: tokens['brick-tint'],
      borderColor: tokens['brick-tint'],
    },
    count: {
      fontFamily: tokens['font-sans'],
      fontSize: 10.88,
      fontWeight: 800,
      fontVariant: ['tabular-nums'],
      color: tokens.muted,
      backgroundColor: tokens['surface-2'],
      borderWidth: 1,
      borderStyle: 'solid',
      borderColor: tokens.line,
      borderRadius: 999,
      paddingVertical: 0.32,
      paddingHorizontal: 5.12,
    },
  });

  const badge = props.count !== '' && (
    <Text style={props.countTone === 'warning' ? [styles.count, styles.countWarning] : styles.count}>
      {props.count}
    </Text>
  );

  return (
    <View style={styles.row} testID={props.testID}>
      {props.onToggle ? <Pressable
        role="button"
        style={styles.toggle}
        accessibilityLabel={props.count === '' ? props.label : `${props.label}, ${props.count}`}
        accessibilityState={{ expanded: props.open }}
        aria-controls={bodyId}
        onPress={props.onToggle}
        testID={props.testID === undefined ? undefined : `${props.testID}-toggle`}
      >
        <Text style={styles.caret} aria-hidden>
          {props.icon?.(props.open ? 'fas fa-chevron-down' : 'fas fa-chevron-right')}
        </Text>
        <Text style={styles.label}>{props.label}</Text>
        {badge}
      </Pressable> : <Text role="heading" style={styles.label}>{props.label}</Text>}

      {props.onToggle ? null : badge}
    </View>
  );
}
