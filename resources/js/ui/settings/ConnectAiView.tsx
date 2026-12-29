/**
 * Connecting an AI app to PiJu, whichever app it is: the box inside the
 * dialog — the app switcher, the numbered steps, a window-shaped card with the
 * two values to paste, and the footer that says whether the app has connected.
 *
 * ⚠️ TIER A: props and callbacks. The `<dialog>`, the polling, the clipboard
 * and opening the app in a new tab are `resources/js/web/settings/ConnectAi.tsx`'s
 * job; the app marks arrive as nodes because Tier A draws no `<svg>`.
 */

import React from 'react';
import { StyleSheet, Text, View } from '@piju/ui';

import { useTokens } from '@piju/ui/tokens';
import { Button } from '@piju/ui/components/system/Button';
import { SecretLine } from '@piju/ui/components/settings/SecretLine';

export interface ConnectAiProvider {
  id: string;
  name: string;
  steps: string[];
  /** Where the app's own connector settings are; absent for "Other apps". */
  openUrl?: string;
  icon?: React.ReactNode;
}

export interface ConnectAiCommand {
  key: string;
  label: string;
  text: string;
}

export type ConnectAiState = 'waiting' | 'connected' | 'gave-up';

export interface ConnectAiViewProps {
  titleId: string;
  title: string;
  lead: string;
  providers: ConnectAiProvider[];
  provider: ConnectAiProvider;
  onSelect: (id: string) => void;
  /** The connector's name in the app, and the address it connects to. */
  appName: string;
  endpoint: string;
  nameLabel: string;
  urlLabel: string;
  /** Shown for "Other apps" in place of the window card. */
  commands: ConnectAiCommand[];
  copyLabel: string;
  copiedLabel: string;
  /** The key of the value last copied (`name`, `url` or a command's key). */
  copied: string | null;
  onCopy: (key: string, text: string) => void;
  state: ConnectAiState;
  waitingLabel: string;
  connectedLabel: string;
  gaveUpLabel: string;
  openLabel: string;
  doneLabel: string;
  closeLabel: string;
  onOpen: () => void;
  onDone: () => void;
  onClose: () => void;
}

const DOTS = ['#FF5F57', '#FEBC2E', '#28C840'];

export function ConnectAiView(props: ConnectAiViewProps): React.ReactElement {
  const tokens = useTokens();
  const current = props.provider;

  const styles = StyleSheet.create({
    box: { gap: 16, padding: 20, backgroundColor: tokens.surface },
    head: { flexDirection: 'row', alignItems: 'flex-start', gap: 12 },
    mark: {
      width: 44,
      height: 44,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: 12,
      borderWidth: 1,
      borderStyle: 'solid',
      borderColor: tokens.line,
    },
    headText: { flexGrow: 1, flexShrink: 1, minWidth: 0, gap: 4 },
    title: { fontFamily: tokens['font-sans'], fontSize: 17, lineHeight: 24, fontWeight: 700, color: tokens.ink },
    lead: { fontFamily: tokens['font-sans'], fontSize: 13, lineHeight: 19, color: tokens.muted },
    tabs: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
    steps: { gap: 8 },
    step: { flexDirection: 'row', alignItems: 'flex-start', gap: 10 },
    number: {
      width: 22,
      height: 22,
      borderRadius: 11,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: tokens['surface-2'],
    },
    numberText: { fontFamily: tokens['font-sans'], fontSize: 12, fontWeight: 600, color: tokens['ink-soft'] },
    stepText: {
      flexGrow: 1,
      flexShrink: 1,
      minWidth: 0,
      paddingTop: 2,
      fontFamily: tokens['font-sans'],
      fontSize: 13,
      lineHeight: 19,
      color: tokens.ink,
    },
    window: {
      borderRadius: 10,
      borderWidth: 1,
      borderStyle: 'solid',
      borderColor: tokens.line,
      overflow: 'hidden',
    },
    bar: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      paddingBlock: 8,
      paddingInline: 12,
      backgroundColor: tokens['surface-2'],
      borderBottomWidth: 1,
      borderBottomStyle: 'solid',
      borderBottomColor: tokens.line,
    },
    dots: { flexDirection: 'row', gap: 6 },
    dot: { width: 10, height: 10, borderRadius: 5 },
    barTitle: {
      flexGrow: 1,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 6,
      paddingRight: 46,
    },
    barText: { fontFamily: tokens['font-sans'], fontSize: 12, color: tokens.muted },
    fields: { gap: 12, padding: 12 },
    foot: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: 12,
      padding: 12,
      borderRadius: 10,
      backgroundColor: tokens['surface-2'],
    },
    status: { fontFamily: tokens['font-sans'], fontSize: 13, lineHeight: 19, color: tokens.muted, flexShrink: 1 },
    connected: { color: tokens.forest, fontWeight: 600 },
    footButtons: { flexDirection: 'row', gap: 8 },
  });

  const line = (key: string, label: string, value: string): React.ReactElement => (
    <SecretLine
      key={key}
      label={label}
      value={value}
      copyLabel={props.copyLabel}
      copiedLabel={props.copiedLabel}
      copied={props.copied === key}
      onCopy={() => props.onCopy(key, value)}
      mono={key !== 'name'}
      testID={`connect-ai-${key}`}
    />
  );

  return (
    <View style={styles.box} testID="connect-ai">
      <View style={styles.head}>
        <View style={styles.mark}>{current.icon}</View>
        <View style={styles.headText}>
          <Text style={styles.title} id={props.titleId}>
            {props.title}
          </Text>
          <Text style={styles.lead}>{props.lead}</Text>
        </View>
        <Button label="✕" accessibilityLabel={props.closeLabel} tone="ghost" size="sm" onPress={props.onClose} testID="connect-ai-close" />
      </View>

      <View style={styles.tabs} role="tablist">
        {props.providers.map((p) => (
          <Button
            key={p.id}
            label={p.name}
            icon={p.icon}
            size="sm"
            tone={p.id === current.id ? 'primary' : 'ghost'}
            onPress={() => props.onSelect(p.id)}
            testID={`connect-ai-tab-${p.id}`}
          />
        ))}
      </View>

      <View style={styles.steps} testID="connect-ai-steps">
        {current.steps.map((step, i) => (
          <View key={step} style={styles.step}>
            <View style={styles.number}>
              <Text style={styles.numberText}>{String(i + 1)}</Text>
            </View>
            <Text style={styles.stepText}>{step}</Text>
          </View>
        ))}
      </View>

      {current.openUrl === undefined ? (
        <View style={[styles.window, styles.fields]} testID="connect-ai-commands">
          {line('url', props.urlLabel, props.endpoint)}
          {props.commands.map((command) => line(command.key, command.label, command.text))}
        </View>
      ) : (
        <View style={styles.window} testID="connect-ai-window">
          <View style={styles.bar}>
            <View style={styles.dots}>
              {DOTS.map((color) => (
                <View key={color} style={[styles.dot, { backgroundColor: color }]} />
              ))}
            </View>
            <View style={styles.barTitle}>
              {current.icon}
              <Text style={styles.barText}>{current.name}</Text>
            </View>
          </View>
          <View style={styles.fields}>
            {line('name', props.nameLabel, props.appName)}
            {line('url', props.urlLabel, props.endpoint)}
          </View>
        </View>
      )}

      <View style={styles.foot} role="status" testID="connect-ai-foot">
        <Text style={[styles.status, props.state === 'connected' && styles.connected]} testID="connect-ai-status">
          {props.state === 'connected' ? `✓ ${props.connectedLabel}` : props.state === 'gave-up' ? props.gaveUpLabel : props.waitingLabel}
        </Text>
        <View style={styles.footButtons}>
          {props.state === 'connected' ? (
            <Button label={props.doneLabel} tone="primary" onPress={props.onDone} testID="connect-ai-done" />
          ) : (
            current.openUrl !== undefined && (
              <Button label={`${props.openLabel} ↗`} tone="primary" onPress={props.onOpen} testID="connect-ai-open" />
            )
          )}
        </View>
      </View>
    </View>
  );
}
