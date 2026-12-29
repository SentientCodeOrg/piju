/**
 * The name and the handle, with the handle behind a deliberate act.
 *
 * ⚠️ A HANDLE IS NOT A FIELD YOU WANDER INTO. It is how colleagues type
 * somebody into a mention, so changing it rewrites an address other people
 * already use — and it sat open beside the display name, one stray tap from
 * being edited by a thumb scrolling a form. A display name is a label on a
 * person and changes freely; a handle is closer to an address, and asking for
 * one deliberate press before it becomes editable is the whole difference.
 * Both platforms draw this component, so both get the gate.
 *
 * ⚠️ AND IT IS A DISCLOSURE, NOT A DIALOG. The value stays on screen and
 * readable the whole time — somebody who came to LOOK at their handle should
 * not have to enter an editing mode to see it. "Change" only turns the same
 * line into a field.
 */

import React from 'react';
import { StyleSheet, Text, View } from '@piju/ui';

import { Field, type FieldSize } from '@piju/ui/components/system/Field';
import { Button } from '@piju/ui/components/system/Button';
import { useTokens } from '@piju/ui/tokens';

export function ProfileIdentityFields(props: {
  name: string; username: string;
  labels: {
    name: string; username: string; usernameHint: string;
    /** The button that turns the handle into a field. */
    usernameChange: string;
    /** What the line reads when no handle has been chosen yet. */
    usernameNone: string;
  };
  errors?: { name?: string; username?: string };
  onName: (value: string) => void; onUsername: (value: string) => void;
  children?: React.ReactNode; size?: FieldSize;
}): React.ReactElement {
  const tokens = useTokens();
  const [open, setOpen] = React.useState(false);

  // ⚠️ A SERVER REFUSAL OPENS IT TOO. A handle that came back "already taken"
  // has to be fixable without hunting for the button that reveals the field
  // again — and the error belongs under the box it is about.
  const editing = open || props.errors?.username !== undefined;

  const styles = StyleSheet.create({
    row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
    held: { flexShrink: 1 },
    label: { fontFamily: tokens['font-sans'], fontSize: 13, color: tokens.muted },
    value: { fontFamily: tokens['font-sans'], fontSize: 15, color: tokens.ink },
  });

  return <>
    <Field label={props.labels.name} defaultValue={props.name} maxLength={191}
      error={props.errors?.name} onChangeText={props.onName} size={props.size}
      autoCapitalize="words" spellCheck={false} testID="account-profile-full-name" />
    {props.children}
    {editing ? (
      <Field label={props.labels.username} defaultValue={props.username} maxLength={64}
        hint={props.labels.usernameHint} error={props.errors?.username} onChangeText={props.onUsername}
        autoCapitalize="none" spellCheck={false} size={props.size} testID="account-profile-username" />
    ) : (
      <View style={styles.row} testID="account-profile-username-held">
        <View style={styles.held}>
          <Text style={styles.label}>{props.labels.username}</Text>
          <Text style={styles.value} numberOfLines={1}>
            {props.username === '' ? props.labels.usernameNone : props.username}
          </Text>
        </View>
        <Button
          label={props.labels.usernameChange}
          tone="ghost"
          onPress={() => setOpen(true)}
          testID="account-profile-username-change"
        />
      </View>
    )}
  </>;
}
