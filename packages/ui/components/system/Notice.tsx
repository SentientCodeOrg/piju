/**
 * A bordered, tinted box for a sentence that has to stand out from the
 * paragraph around it — the Blade original's `uk-alert uk-alert-warning`
 * (see `Banner.tsx`'s own copy of it) and the `.tasks-settings-hint
 * .tasks-usage-note` callouts scattered through the system screens, both
 * collapsed into one component with a `tone` instead of a class name.
 *
 * ⚠️ TIER A. The four tints are the same token pairs `uikit-theme.css`
 * assigns to `.uk-alert-success` / `-warning` / `-danger` (info has no
 * `uk-alert` counterpart — it is the plain `.uk-alert`'s own
 * `surface-2`/`ink-soft`), so a screen ported from Blade picks its tone by
 * reading which class the original used, not by guessing a new palette.
 *
 * ⚠️ `icon` IS A NODE, NOT A NAME, BECAUSE TIER A DOES NOT KNOW FONT AWESOME.
 * The web container passes the same `<i className="fas fa-…" />` the Blade
 * partial used to render; native passes nothing at all rather than a Tier A
 * component reaching for an icon font it cannot import. See `Chip.tsx`'s
 * `title` prop for the same shape of split.
 *
 * ⚠️ A STRING CHILD IS WRAPPED IN `Text`; A NODE IS WRAPPED IN A COLUMN
 * `body` — the outer row is only for `icon` beside content. Callers that
 * pass several lines (title + body + QR + token) used to sit side-by-side
 * and crush each other; the body column is the fix, and `minWidth: 0` lets
 * a long monospace secret shrink instead of blowing past the card edge.
 */

import React from 'react';
import { StyleSheet, Text, View } from '../../index';

import { useTokens } from '../../tokens';

export interface NoticeProps {
  tone?: 'info' | 'success' | 'warning' | 'danger';
  /** The container passes an `<i>` node; native passes nothing. */
  icon?: React.ReactNode;
  children: React.ReactNode;
  testID?: string;
}

export function Notice(props: NoticeProps): React.ReactElement {
  const tokens = useTokens();
  const tone = props.tone ?? 'info';

  const styles = StyleSheet.create({
    base: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: 8,
      paddingBlock: 10,
      paddingInline: 12,
      borderRadius: 8,
      borderWidth: 1,
      borderStyle: 'solid',
    },
    body: {
      flexDirection: 'column',
      flexGrow: 1,
      flexShrink: 1,
      minWidth: 0,
      gap: 8,
    },
    info: {
      backgroundColor: tokens['surface-2'],
      borderColor: tokens.line,
    },
    success: {
      backgroundColor: tokens['forest-tint'],
      borderColor: tokens['forest-tint'],
    },
    warning: {
      backgroundColor: tokens['gold-tint'],
      borderColor: tokens['gold-tint'],
    },
    danger: {
      backgroundColor: tokens['brick-tint'],
      borderColor: tokens['brick-tint'],
    },
    text: {
      fontFamily: tokens['font-sans'],
      flexShrink: 1,
      fontSize: 13,
      lineHeight: 18,
    },
    infoText: {
      color: tokens['ink-soft'],
    },
    successText: {
      color: tokens['forest-ink'],
    },
    warningText: {
      color: tokens['gold-ink'],
    },
    dangerText: {
      color: tokens['brick-ink'],
    },
  });

  const toneStyle =
    tone === 'success' ? styles.success : tone === 'warning' ? styles.warning : tone === 'danger' ? styles.danger : styles.info;

  const textStyle =
    tone === 'success'
      ? styles.successText
      : tone === 'warning'
        ? styles.warningText
        : tone === 'danger'
          ? styles.dangerText
          : styles.infoText;

  return (
    <View style={[styles.base, toneStyle]} testID={props.testID}>
      {props.icon}
      {typeof props.children === 'string' ? (
        <Text style={[styles.text, textStyle]}>{props.children}</Text>
      ) : (
        <View style={styles.body}>{props.children}</View>
      )}
    </View>
  );
}
