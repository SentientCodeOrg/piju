import React from 'react';
import { Pressable, StyleSheet, Text, View } from '../../../index';
import { useTokens } from '../../../tokens';
/** Selection identity stays opaque: a null section is different from id zero. */
export function SectionChoices<Key extends string | number | null>({ choices, selected, onSelect, wrap = true, onLongPress, actions, trailing }: {
  choices: readonly { key: Key; label: string; accessibilityLabel?: string; count?: number; leading?: React.ReactNode }[];
  selected: Key; onSelect(key: Key): void; wrap?: boolean;
  /** A hold on a chip. */
  onLongPress?(key: Key): void;
  /** A chip's screen-reader actions; `run` answers the chosen one. An empty list draws none. */
  actions?(key: Key): readonly { name: string; label: string; run(): void }[];
  /** Drawn after the last chip, in the same row. */
  trailing?: React.ReactNode;
}) {
  const t = useTokens();
  const styles = StyleSheet.create({
    row: { flexDirection: 'row', flexWrap: wrap ? 'wrap' : 'nowrap', gap: 8 },
    choice: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12, paddingVertical: 10, borderWidth: 1, borderColor: t.line, borderRadius: 8 },
    selected: { borderColor: t.accent, backgroundColor: t['accent-tint'] },
    text: { fontFamily: t['font-sans'], fontSize: 13, lineHeight: 20, color: t.ink },
  });
  return <View style={styles.row}>{choices.map(choice => { const own = actions?.(choice.key) ?? []; return <Pressable key={choice.key === null ? 'null' : String(choice.key)}
    role="button" accessibilityState={{ selected: choice.key === selected }} aria-pressed={choice.key === selected} accessibilityLabel={choice.accessibilityLabel}
    accessibilityActions={own.length ? own.map(({ name, label }) => ({ name, label })) : undefined}
    onAccessibilityAction={own.length ? (name) => own.find(one => one.name === name)?.run() : undefined}
    onLongPress={onLongPress ? () => onLongPress(choice.key) : undefined}
    onPress={() => onSelect(choice.key)} style={({ focused }) => [styles.choice, choice.key === selected && styles.selected, focused && { borderWidth: 2 }]}>
    {choice.leading}
    <Text style={styles.text}>{choice.label}{choice.count === undefined ? '' : ` (${choice.count})`}</Text>
  </Pressable>; })}{trailing}</View>;
}
