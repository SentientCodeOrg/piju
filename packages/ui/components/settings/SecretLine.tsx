/**
 * A revealed-once address or token, with a copy action beside it — the
 * mail-to-task address, a calendar feed URL, a minted device token.
 *
 * ⚠️ TIER A, SO THE CLIPBOARD IS NOT HERE. `navigator.clipboard` is DOM;
 * this component only draws `copyLabel`/`copiedLabel` and calls `onCopy()`
 * on press, exactly as `ConfirmPanel` leaves the confirm/cancel wiring to
 * its container. See plan `dev-docs/2026-09-05-react-settings-dialog.md`
 * §3.5's "feed / mail address reveal + copy" row.
 *
 * ⚠️ `mono` READS `tokens['font-mono']`, THE SAME TOKEN `LogView.tsx`'s
 * detail block uses — a copy-pasted address or a token is exactly the kind
 * of string a monospace face makes easier to check character-by-character.
 *
 * ⚠️ THE VALUE CLAMPS TO ONE LINE. A feed URL or a bearer token can run long
 * enough to push the copy button off a narrow pane; `numberOfLines={1}`
 * keeps the row's height fixed and leaves the reader to widen their window
 * or copy it whole, which is what the action beside it is for.
 */

import React from 'react';
import { StyleSheet, Text, View } from '@piju/ui';

import { useTokens } from '@piju/ui/tokens';
import { Button } from '@piju/ui/components/system/Button';

export interface SecretLineProps {
  label: string;
  value: string;
  copyLabel: string;
  copiedLabel: string;
  onCopy: () => void;
  copied: boolean;
  hint?: string;
  mono?: boolean;
  testID?: string;
}

export function SecretLine(props: SecretLineProps): React.ReactElement {
  const tokens = useTokens();

  const styles = StyleSheet.create({
    field: {
      gap: 6,
    },
    label: {
      fontFamily: tokens['font-sans'],
      fontSize: 12,
      fontWeight: 600,
      color: tokens.muted,
    },
    row: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
    },
    valueBox: {
      flexGrow: 1,
      flexShrink: 1,
      minWidth: 0,
      paddingBlock: 8,
      paddingInline: 12,
      borderRadius: 8,
      borderWidth: 1,
      borderStyle: 'solid',
      borderColor: tokens.line,
      backgroundColor: tokens['surface-2'],
    },
    valueText: {
      fontFamily: tokens['font-sans'],
      fontSize: 13,
      color: tokens.ink,
    },
    valueMono: {
      fontFamily: tokens['font-mono'],
    },
    hint: {
      fontFamily: tokens['font-sans'],
      fontSize: 12,
      color: tokens.muted,
    },
  });

  return (
    <View style={styles.field} testID={props.testID}>
      <Text style={styles.label}>{props.label}</Text>

      <View style={styles.row}>
        <View style={styles.valueBox}>
          <Text style={[styles.valueText, props.mono === true && styles.valueMono]} numberOfLines={1}>
            {props.value}
          </Text>
        </View>

        <Button
          label={props.copied ? props.copiedLabel : props.copyLabel}
          tone="ghost"
          onPress={props.onCopy}
          testID={props.testID === undefined ? undefined : `${props.testID}-copy`}
        />
      </View>

      {props.hint !== undefined && <Text style={styles.hint}>{props.hint}</Text>}
    </View>
  );
}
