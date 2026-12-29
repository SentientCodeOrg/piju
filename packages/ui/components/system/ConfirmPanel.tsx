/**
 * The inline stand-in for the `/system` screens' UIkit modals — the "type the
 * workspace's name to confirm" dialog that guards an account delete, an
 * erasure, a plan change with money attached.
 *
 * ⚠️ TIER A, SO THIS IS NOT A MODAL. React Native has no `<dialog>` and no
 * portal target a Tier A component may reach for (see `TrashView.tsx` on why
 * the app's own confirm dialog stays a web-only seam). `open` therefore just
 * toggles this panel's own presence in the tree — the web container decides
 * whether that reads as an overlay, an inline reveal, or a sheet, by where it
 * mounts this component.
 *
 * ⚠️ THE TYPED TEXT IS READ THROUGH A REF AND RESET WHEN `open` TURNS TRUE,
 * NOT WHEN IT TURNS FALSE. A caller may leave this component mounted the
 * whole time and only flip `open` — unmounting `Field` on close would lose
 * nothing, but resetting on OPEN is what stops a second "delete this" from
 * starting pre-filled with a name typed for the first one.
 *
 * ⚠️ WITH NO `typedLabel`, `onConfirm` ALWAYS GETS `''`. A plain yes/no
 * question ("Empty the trash?") has nothing to type and nothing to read back;
 * a caller that ignores the argument is exactly as correct as one that reads
 * it, which is what makes leaving the typed text out of a plain confirm safe.
 */

import React, { useEffect, useRef } from 'react';
import { StyleSheet, Text, View } from '@piju/ui';

import { useTokens } from '@piju/ui/tokens';
import { Button } from '@piju/ui/components/system/Button';
import { Field } from '@piju/ui/components/system/Field';

export interface ConfirmPanelProps {
  open: boolean;
  title: string;
  body?: string;
  note?: string;
  typedLabel?: string;
  typedPlaceholder?: string;
  confirmLabel: string;
  cancelLabel: string;
  danger?: boolean;
  onConfirm: (typed: string) => void;
  onCancel: () => void;
  testID?: string;
}

export function ConfirmPanel(props: ConfirmPanelProps): React.ReactElement | null {
  const tokens = useTokens();
  const typed = useRef('');

  // Reset on open, not on close — see the file's own docblock.
  useEffect(() => {
    if (props.open) typed.current = '';
  }, [props.open]);

  const styles = StyleSheet.create({
    panel: {
      gap: 12,
      padding: 16,
      borderRadius: 12,
      borderWidth: 1,
      borderStyle: 'solid',
      borderColor: tokens.line,
      backgroundColor: tokens['surface-2'],
    },
    title: {
      fontFamily: tokens['font-sans'],
      fontSize: 15,
      fontWeight: 700,
      color: tokens.ink,
    },
    body: {
      fontFamily: tokens['font-sans'],
      fontSize: 13,
      color: tokens.ink,
      lineHeight: 18,
    },
    note: {
      fontFamily: tokens['font-sans'],
      fontSize: 12,
      color: tokens.muted,
    },
    actions: {
      flexDirection: 'row',
      justifyContent: 'flex-end',
      gap: 8,
    },
  });

  if (!props.open) return null;

  const confirm = (): void => props.onConfirm(props.typedLabel === undefined ? '' : typed.current);

  return (
    <View style={styles.panel} testID={props.testID}>
      <Text style={styles.title}>{props.title}</Text>

      {props.body !== undefined && <Text style={styles.body}>{props.body}</Text>}

      {props.note !== undefined && <Text style={styles.note}>{props.note}</Text>}

      {props.typedLabel !== undefined && (
        <Field
          label={props.typedLabel}
          placeholder={props.typedPlaceholder}
          onChangeText={(next) => {
            typed.current = next;
          }}
        />
      )}

      <View style={styles.actions}>
        <Button label={props.cancelLabel} tone="ghost" onPress={props.onCancel} />
        <Button label={props.confirmLabel} tone={props.danger === true ? 'danger' : 'primary'} onPress={confirm} />
      </View>
    </View>
  );
}
