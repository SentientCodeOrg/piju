/**
 * The second factor, on the phone.
 *
 * ⚠️ THE CHALLENGE IS THE ONLY THING THAT SAYS WHO THIS IS. There is no address
 * on this screen and none in the request it makes: an endpoint that took a code
 * beside an email would be a second way to guess codes against any account,
 * with no password in the way.
 */

import React, { useRef, useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';

import { Button } from '../parts';
import { colour, radius, space, text, themed } from '../theme';
import { strings } from '../strings';
import { useApp } from '../state';

export function TwoFactorScreen({ onBack }: { onBack: () => void }): React.ReactElement {
  const app = useApp();
  // ⚠️ UNCONTROLLED, FOR THE REASON `EmailSignInScreen` SPELLS OUT: a field
  // that re-renders between one character and the next drops the events it was
  // in the middle of reporting, and a six-digit code typed quickly is exactly
  // that burst.
  const code = useRef('');
  const [recovery, setRecovery] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  const [mailed, setMailed] = useState(false);

  const methods = app.awaiting?.methods ?? [];

  const attempt = async (run: () => Promise<void>) => {
    setBusy(true);
    setFailed(null);

    try {
      await run();
    } catch (error) {
      setFailed(error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(false);
    }
  };

  return (
    <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={styles.screen}>
      <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
        <Text style={text.display}>{strings.twoFactorTitle}</Text>
        <Text style={text.body}>{app.awaiting?.message ?? ''}</Text>

        <Text style={text.label}>{strings.codeLabel}</Text>
        <TextInput
          key={recovery ? 'recovery' : 'code'}
          defaultValue=""
          onChangeText={(next) => { code.current = next; }}
          autoFocus
          autoCapitalize="none"
          autoCorrect={false}
          // ⚠️ A RECOVERY CODE IS NOT DIGITS. Locking the keyboard to a number
          // pad would make the one control somebody reaches for when they have
          // lost their phone impossible to type.
          keyboardType={recovery ? 'default' : 'number-pad'}
          textContentType={recovery ? 'none' : 'oneTimeCode'}
          style={[text.body, styles.field]}
          onSubmitEditing={() => void attempt(() => app.answerTwoFactor(code.current.trim(), recovery))}
        />

        {failed ? <Text style={[text.small, { color: colour.brickInk }]}>{failed}</Text> : null}
        {mailed ? <Text style={[text.small, { color: colour.forestInk }]}>{strings.mailed}</Text> : null}

        <Button
          tone="solid"
          label={busy ? strings.verifying : strings.verify}
          onPress={() => void attempt(() => app.answerTwoFactor(code.current.trim(), recovery))}
        />

        {methods.includes('email') ? (
          <Pressable
            onPress={() => void attempt(async () => {
              await app.mailTwoFactorCode();
              setMailed(true);
            })}
            style={styles.quiet}
          >
            <Text style={[text.small, { color: colour.accentDeep }]}>{strings.mailACode}</Text>
          </Pressable>
        ) : null}

        <Pressable
          onPress={() => {
            // ⚠️ THE `key` ON THE FIELD IS WHAT EMPTIES IT. An uncontrolled
            // input cannot be cleared by setting state, so switching between a
            // six-digit code and a recovery code remounts the box — which is
            // the one moment a fresh field is what somebody wants.
            code.current = '';
            setRecovery((was) => !was);
          }}
          style={styles.quiet}
        >
          <Text style={[text.small, { color: colour.accentDeep }]}>
            {recovery ? strings.useCode : strings.useRecovery}
          </Text>
        </Pressable>

        <Pressable onPress={onBack} style={styles.quiet}>
          <Text style={[text.small, { color: colour.faint }]}>{strings.backToSignIn}</Text>
        </Pressable>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = themed(() => ({
  screen: { flex: 1, backgroundColor: colour.paper },
  body: { padding: space.xl, gap: space.md, paddingTop: space.xxl },
  field: {
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colour.lineStrong,
    borderRadius: radius.md,
    backgroundColor: colour.surface,
    paddingHorizontal: space.md,
    paddingVertical: space.md - 2,
    letterSpacing: 2,
  },
  quiet: { alignItems: 'center', paddingVertical: space.sm },
}));
