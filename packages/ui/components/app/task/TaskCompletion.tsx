import React from 'react';
import { Pressable, StyleSheet, Text } from '../../../index';
import { useTokens } from '../../../tokens';

export function TaskCompletion(props: {
  done: boolean;
  label: string;
  onToggle: () => void;
  icon?: (glyph: string) => React.ReactNode;
  disabled?: boolean;
  testID?: string;
}): React.ReactElement {
  const tokens = useTokens();

  const styles = StyleSheet.create({
    base: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      paddingVertical: 7,
      paddingHorizontal: 13,
      borderRadius: 8,
      borderWidth: 1,
      borderStyle: 'solid',
    },
    done: {
      backgroundColor: tokens['forest-tint'],
      borderColor: tokens['forest-tint'],
    },
    notDone: {
      backgroundColor: tokens.forest,
      borderColor: tokens.forest,
    },
    glyph: {
      fontFamily: tokens['font-sans'],
      fontSize: 12.5,
      lineHeight: 16.4,
    },
    text: {
      fontFamily: tokens['font-sans'],
      fontSize: 12.5,
      lineHeight: 16.4,
      fontWeight: 700,
    },
  });

  const toneColor = props.done ? tokens.forest : tokens['on-accent'];

  return (
    <Pressable
      role="button"
      aria-pressed={props.done}
      disabled={props.disabled}
      onPress={props.onToggle}
      style={[styles.base, props.done ? styles.done : styles.notDone]}
      testID={props.testID ? `${props.testID}-toggle` : undefined}
    >
      <Text style={[styles.glyph, { color: toneColor }]} aria-hidden>
        {props.icon?.(props.done ? 'fas fa-circle-check' : 'far fa-circle-check') ?? (props.done ? '✓' : '○')}
      </Text>
      <Text style={[styles.text, { color: toneColor }]}>{props.label}</Text>
    </Pressable>
  );
}
