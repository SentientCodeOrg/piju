/**
 * Email or username and password, on a screen of their own.
 *
 * Keep typing local to the native fields. Read their final editing events too:
 * autofill/composition can finish after the last change event seen by JavaScript.
 * A button press blurs the active field and waits for that final value before
 * sending credentials, rather than submitting an older ref.
 */

import React, { useRef, useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';

import { Button } from '../parts';
import { Glyph, ICON } from '../icons';
import { colour, radius, space, text, themed, activeScheme } from '../theme';
import { strings } from '../strings';
import { useApp } from '../state';

export function EmailSignInScreen({ onBack }: { onBack: () => void }): React.ReactElement {
  const app = useApp();
  const identifier = useRef('');
  const password = useRef('');
  const identifierInput = useRef<TextInput>(null);
  const passwordInput = useRef<TextInput>(null);
  /** Whether the password is legible — see the field's own ⚠️. */
  const [shown, setShown] = useState(false);
  const pendingSubmit = useRef(false);
  const submitting = useRef(false);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);

  const submit = async () => {
    if (submitting.current) return;
    submitting.current = true;
    setBusy(true);
    setFailed(null);

    try {
      await app.signInWithPassword(identifier.current.trim(), password.current);
    } catch (error) {
      // ⚠️ THE SERVER'S OWN SENTENCE. "These credentials do not match" is the
      // same words the web form uses, and it is the same sentence for a wrong
      // password and an address with no account — telling those apart is a way
      // to ask which addresses are real.
      setFailed(error instanceof Error ? error.message : String(error));
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  };

  const requestSubmit = () => {
    if (submitting.current || pendingSubmit.current) return;
    const focused = identifierInput.current?.isFocused() ? identifierInput.current
      : passwordInput.current?.isFocused() ? passwordInput.current : null;
    if (focused) {
      pendingSubmit.current = true;
      focused.blur();
    } else {
      void submit();
    }
  };
  const endEditing = (field: 'identifier' | 'password', value: string) => {
    (field === 'identifier' ? identifier : password).current = value;
    if (pendingSubmit.current) {
      pendingSubmit.current = false;
      void submit();
    }
  };

  return (
    <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={styles.screen}>
      <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
        <Pressable onPress={onBack} hitSlop={12} style={styles.back}>
          <Glyph name="back" size={ICON.rail} color={colour.accentDeep} />
        </Pressable>

        <Text style={text.display}>{strings.signInTitle}</Text>
        <Text style={text.body}>{strings.signInBlurb}</Text>

        <Text style={text.label}>{strings.signInIdentifier}</Text>
        <TextInput
          ref={identifierInput}
          defaultValue=""
          onEndEditing={(event) => endEditing('identifier', event.nativeEvent.text)}
          onSubmitEditing={(event) => { identifier.current = event.nativeEvent.text; passwordInput.current?.focus(); }}
          submitBehavior="submit"
          onChangeText={(next) => { identifier.current = next; }}
          autoCapitalize="none"
          autoCorrect={false}
          spellCheck={false}
          accessibilityLabel={strings.signInIdentifier}
          autoFocus
          keyboardType="email-address"
          textContentType="username"
          returnKeyType="next"
          keyboardAppearance={activeScheme()}
          selectionColor={colour.accentDeep}
          style={[text.body, styles.field]}
        />

        <Text style={text.label}>{strings.password}</Text>

        {/* ⚠️ A PASSWORD YOU CANNOT CHECK IS A PASSWORD YOU TYPE TWICE. On a
            phone keyboard, with autocorrect off and every character a dot,
            the only way to find out a long passphrase went in wrong was to be
            refused by the server — which is also how an account gets locked.
            Every platform's own sign-in offers this; so does the web's.

            ⚠️ AND THE EYE SITS INSIDE THE BOX. A control beside the field
            would move the field's own width and read as a second, unrelated
            thing; this is one input with a button in its trailing padding,
            which is where both platforms put it. */}
        <View style={styles.secret}>
          <TextInput
            ref={passwordInput}
            defaultValue=""
            onEndEditing={(event) => endEditing('password', event.nativeEvent.text)}
            accessibilityLabel={strings.password}
            onChangeText={(next) => { password.current = next; }}
            secureTextEntry={!shown}
            autoCapitalize="none"
            autoCorrect={false}
            textContentType="password"
            returnKeyType="go"
            onSubmitEditing={(event) => { password.current = event.nativeEvent.text; requestSubmit(); }}
            keyboardAppearance={activeScheme()}
            selectionColor={colour.accentDeep}
            style={[text.body, styles.field, styles.secretField]}
          />
          <Pressable
            onPress={() => setShown((was) => !was)}
            hitSlop={12}
            accessibilityRole="button"
            accessibilityLabel={shown ? strings.hidePassword : strings.showPassword}
            accessibilityState={{ selected: shown }}
            testID="sign-in-reveal"
            style={styles.reveal}
          >
            <Glyph
              name={shown ? 'conceal' : 'reveal'}
              size={ICON.inline}
              color={shown ? colour.accentDeep : colour.faint}
            />
          </Pressable>
        </View>

        {failed ? <Text style={[text.small, { color: colour.brickInk }]}>{failed}</Text> : null}

        <Button
          tone="solid"
          label={busy ? strings.signingIn : strings.signInAction}
          onPress={requestSubmit}
        />
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = themed(() => ({
  screen: { flex: 1, backgroundColor: colour.paper },
  body: { padding: space.xl, gap: space.sm, paddingTop: space.lg },
  back: { alignSelf: 'flex-start', paddingBottom: space.md },
  // ⚠️ THE BOX IS THE FIELD'S, AND THE EYE FLOATS IN IT. `position: absolute`
  // over the input rather than a row beside it, so revealing changes nothing
  // about the field's width and the two never disagree about their height.
  secret: { justifyContent: 'center' },
  secretField: { paddingRight: space.xxl },
  reveal: { position: 'absolute', right: space.md, bottom: space.md + space.sm },
  field: {
    color: colour.ink,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colour.lineStrong,
    borderRadius: radius.md,
    backgroundColor: colour.surface,
    paddingHorizontal: space.md,
    paddingVertical: space.md - 2,
    marginBottom: space.sm,
  },
}));
