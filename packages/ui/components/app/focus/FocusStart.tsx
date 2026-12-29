/** A duration for the next run, independent of saved Focus preferences. */
import React, { useState } from 'react';
import { Pressable, Text, View } from '../../../index';
import { useTokens } from '../../../tokens';
import { Button } from '../../system/Button';
import { Field } from '../../system/Field';

export function FocusStart({ minutes, min, max, labels, icon, busy, onStart, children, renderStart, running, choices }: {
  minutes: number; min: number; max: number;
  labels: { duration: string; hint: string; invalid: string; start: string; custom?: string };
  icon: React.ReactNode; busy: boolean; onStart(minutes: number): void;
  children?: (duration: React.ReactNode, start: React.ReactNode) => React.ReactNode;
  /** A host's own Start (the phone's Liquid Glass one), handed the minutes typed so far; replaces the button. */
  renderStart?: (chosen: { minutes: number; valid: boolean }) => React.ReactNode;
  /** A run is live: the field goes, the host's Start stays mounted (it morphs into the clock). */
  running?: boolean;
  /** ⚠️ PHONE-ONLY — the duration chips. Web and desktop pass none and keep the number field. */
  choices?: readonly number[];
}) {
  const tokens = useTokens();
  const [value, setValue] = useState(String(minutes));
  const chosen = Number(value);
  const valid = Number.isInteger(chosen) && chosen >= min && chosen <= max;
  const start = () => { if (valid && !busy) onStart(chosen); };
  const [custom, setCustom] = useState(false);
  const chips = choices ? [...new Set([...choices, minutes])].sort((a, b) => a - b) : [];
  const field = <View style={{ width: 124 }}>
    <Field label={labels.duration} defaultValue={value} type="number" min={min} max={max}
      onChangeText={setValue} onSubmitEditing={start} testID="focus-run-duration" />
  </View>;
  // One row, never wrapped: the minutes share the whole width (Custom is the heading's link, so a long word never squeezes them).
  const chip = (label: string, selected: boolean, onPress: () => void, id: string) => (
    <Pressable key={id} role="button" accessibilityState={{ selected }} onPress={onPress} testID={id}
      style={{ flex: 1, alignItems: 'center', paddingVertical: 8, borderRadius: 999, borderWidth: 1,
        borderColor: selected ? tokens.accent : tokens.line, backgroundColor: selected ? tokens['accent-tint'] : 'transparent' }}>
      <Text style={{ fontFamily: tokens['font-sans'], fontSize: 15, lineHeight: 22, color: selected ? tokens['accent-deep'] : tokens.ink }}>{label}</Text>
    </Pressable>
  );
  const picker = <View style={{ gap: 8 }}>
    {/* Headed like the card's own STEPS (`StepList`'s `head`), Custom at its end. */}
    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
      <Text aria-hidden style={{ fontFamily: tokens['font-sans'], fontSize: 12, lineHeight: 18, color: tokens.muted, textTransform: 'uppercase', letterSpacing: 0.48 }}>{labels.duration}</Text>
      {labels.custom ? (
        <Pressable role="button" accessibilityState={{ selected: custom }} onPress={() => setCustom(true)} hitSlop={10} testID="focus-run-custom">
          <Text style={{ fontFamily: tokens['font-sans'], fontSize: 13, lineHeight: 18, fontWeight: custom ? 700 : 500, color: tokens['accent-deep'] }}>{labels.custom}</Text>
        </Pressable>
      ) : null}
    </View>
    <View role="group" accessibilityLabel={labels.duration} style={{ flexDirection: 'row', gap: 6 }}>
      {chips.map((n) => chip(String(n), !custom && valid && chosen === n, () => { setCustom(false); setValue(String(n)); }, `focus-run-${n}`))}
    </View>
    {custom ? field : null}
  </View>;
  const button = <Button tone={choices ? 'primary' : 'ghost'} size={children || choices ? 'md' : 'sm'} icon={icon} disabled={busy || !valid} onPress={start}
    label={labels.start.replaceAll(':minutes', valid ? String(chosen) : String(minutes))} testID="focus-timer-start" />;
  const startNode = renderStart ? renderStart({ minutes: valid ? chosen : minutes, valid }) : button;
  const hint = <Text style={{ fontFamily: tokens['font-sans'], fontSize: 12, color: valid ? tokens.muted : tokens['brick-ink'] }}>
    {valid ? labels.hint : labels.invalid.replaceAll(':min', String(min)).replaceAll(':max', String(max))}
  </Text>;
  if (children) return <>{children(running ? null : choices ? picker : <View style={{ gap: 8 }}>{field}{hint}</View>, startNode)}</>;
  if (choices) return <View style={{ gap: 12 }}>{picker}{button}</View>;
  return <View style={{ gap: 8 }}>
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'flex-end', gap: 10 }}>{field}{button}</View>
    {hint}
  </View>;
}
