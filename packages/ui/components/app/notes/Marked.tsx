import React from 'react';
import { markRange } from '@piju/core/prose/fold';
import { StyleSheet, Text } from '../../../index';
import { useTokens } from '../../../tokens';

/**
 * `text` with the first folded match of `query` drawn bold on a tint — the
 * search's mark (dev-docs/2026-09-30-notes-improvements.md D6). Text nodes
 * only, never markup, so a note's own `<b>` stays text. No query, or no
 * match, draws `text` unchanged.
 */
export function Marked({ text, query }: { text: string; query?: string | null }): React.ReactElement {
  const tokens = useTokens();
  const range = query ? markRange(text, query) : null;

  if (range === null) {
    return <>{text}</>;
  }

  const styles = StyleSheet.create({
    mark: { fontWeight: 700, color: tokens.ink, backgroundColor: tokens['accent-tint'] },
  });

  return <>
    {text.slice(0, range[0])}
    <Text style={styles.mark} dataSet={{ searchMark: '' }}>{text.slice(range[0], range[1])}</Text>
    {text.slice(range[1])}
  </>;
}
