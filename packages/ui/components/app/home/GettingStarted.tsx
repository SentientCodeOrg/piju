/** The new-account checklist. Server-made words; a step not yet done is a link. Tier A. */
import React from 'react';
import { Pressable, StyleSheet, Text, View } from '../../../index';
import { useTokens } from '../../../tokens';

export interface GettingStartedStep { key: 'space' | 'task' | 'due' | 'plan' | 'invite'; label: string; done: boolean; href: string }
export interface GettingStartedShape {
  title: string; steps: GettingStartedStep[]; dismiss: string; doneCount: string; guide?: { label: string; href: string };
  /** The day sheet's strip: "Getting set up: 3 of 5 done." beside a button for the next step. Present, the checklist draws as one line; absent, as the card. */
  line?: string;
}
export interface GettingStartedProps {
  data: GettingStartedShape;
  onDismiss: () => void;
  icon: (glyph: string) => React.ReactNode;
  onOpen?: (href: string) => void;
  testID?: string;
}

export function GettingStarted(props: GettingStartedProps): React.ReactElement {
  const tokens = useTokens();
  const { data } = props;
  const text = { fontFamily: tokens['font-sans'], fontSize: 13.6, lineHeight: 20.4 };
  const styles = StyleSheet.create({
    box: { gap: 8, padding: 12, borderRadius: 12, borderWidth: 1, borderColor: tokens.line },
    head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
    title: { ...text, fontWeight: 700, color: tokens.ink },
    muted: { ...text, color: tokens.muted },
    step: { flexDirection: 'row', alignItems: 'center', gap: 8 },
    link: { ...text, color: tokens.accent },
    done: { ...text, color: tokens.faint, textDecorationLine: 'line-through' },
  });
  const open = (href: string) => (props.onOpen ? { onPress: () => props.onOpen?.(href) } : { href });

  if (data.line) {
    const next = data.steps.find(step => !step.done);
    const strip = StyleSheet.create({
      strip: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 14, paddingVertical: 10, paddingLeft: 18, paddingRight: 8, borderRadius: 12, backgroundColor: tokens['accent-tint'] },
      line: { ...text, fontSize: 15, lineHeight: 22.5, fontWeight: 600, color: tokens.ink, flexGrow: 1, flexShrink: 1, flexBasis: 200, minWidth: 180 },
      next: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 14, borderRadius: 8, backgroundColor: tokens['accent-deep'] },
      nextText: { ...text, fontSize: 14, lineHeight: 21, fontWeight: 600, color: tokens['on-accent'] },
      guide: { minHeight: 44, justifyContent: 'center' },
      guideText: { ...text, fontSize: 14, lineHeight: 21, fontWeight: 600, color: tokens['accent-deep'] },
      dismiss: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
    });

    return (
      <View style={strip.strip} dataSet={{ gettingStarted: '' }} testID={props.testID}>
        <Text style={strip.line}>{data.line}</Text>
        {next ? (
          <Pressable style={strip.next} {...open(next.href)} dataSet={{ gettingStartedStep: next.key }}>
            <Text style={strip.nextText}>{next.label}</Text>
          </Pressable>
        ) : null}
        {data.guide ? (
          <Pressable style={strip.guide} {...open(data.guide.href)} dataSet={{ gettingStartedGuide: '' }}>
            <Text style={strip.guideText}>{data.guide.label}</Text>
          </Pressable>
        ) : null}
        <Pressable style={strip.dismiss} role="button" accessibilityLabel={data.dismiss} onPress={props.onDismiss} dataSet={{ gettingStartedDismiss: '' }}>
          <Text aria-hidden style={strip.guideText}>{props.icon('fas fa-xmark')}</Text>
        </Pressable>
      </View>
    );
  }

  return (
    <View style={styles.box} dataSet={{ gettingStarted: '' }} testID={props.testID}>
      <View style={styles.head}>
        <Text role="heading" aria-level={2} style={styles.title}>{data.title}</Text>
        <Text style={styles.muted}>{data.doneCount}</Text>
        <Pressable role="button" accessibilityLabel={data.dismiss} hitSlop={14} onPress={props.onDismiss} dataSet={{ gettingStartedDismiss: '' }}>
          <Text aria-hidden>{props.icon('fas fa-xmark')}</Text>
        </Pressable>
      </View>
      {data.steps.map(step => (
        <View key={step.key} style={styles.step} dataSet={{ gettingStartedStep: step.key }}>
          <Text aria-hidden style={styles.muted}>{step.done ? '✓' : '○'}</Text>
          {step.done ? (
            <Text style={styles.done}>{step.label}</Text>
          ) : (
            <Pressable href={props.onOpen ? undefined : step.href} onPress={props.onOpen ? () => props.onOpen?.(step.href) : undefined}>
              <Text style={styles.link}>{step.label}</Text>
            </Pressable>
          )}
        </View>
      ))}
      {data.guide ? (
        <View style={styles.step} dataSet={{ gettingStartedGuide: '' }}>
          <Pressable href={props.onOpen ? undefined : data.guide.href} onPress={props.onOpen ? () => props.onOpen?.(data.guide!.href) : undefined}>
            <Text style={styles.link}>{data.guide.label}</Text>
          </Pressable>
        </View>
      ) : null}
    </View>
  );
}
