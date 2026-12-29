/**
 * The first screen: which way in, not a form.
 *
 * ⚠️ A CHOICE, THEN A FORM — WHICH IS WHAT TODOIST DOES AND WHY. Most arrivals
 * are not typing a password: they are tapping the provider they signed up with,
 * and putting two empty fields in front of them makes the fast path the small
 * link underneath the slow one. The email form is one tap away, on its own
 * screen, where it has the room to say what went wrong.
 *
 * ⚠️ GOOGLE AND APPLE OPEN THE SYSTEM BROWSER, and this process never sees an
 * `id_token`. That is what keeps `config/social.php`'s standing rule true:
 * nothing verifies a token's signature, on purpose, because every one of them
 * is fetched by the server itself from the provider's own endpoint.
 *
 * ⚠️ THE MARKS ARE THE OFFICIAL ONES, NOT `phosphor-react-native`'s
 * `GoogleLogo`/`AppleLogo` — those are one icon family's single-colour take,
 * not either company's own mark, and Google's sign-in guidelines specifically
 * want the four-colour "G" undistorted. `../brandIcons` draws both with
 * `react-native-svg`, already a dependency; decorative only
 * (`accessible={false}`), because the row's own `Text` carries the name.
 */

import React, { useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import * as WebBrowser from 'expo-web-browser';

import { Button } from '../parts';
import { AppleIcon, GoogleIcon } from '../brandIcons';
import { colour, font, radius, space, text, themed } from '../theme';
import { APP_NAME, strings } from '../strings';
import { AUTH_BASE_URL } from '../platform';
import { useApp } from '../state';

// App Store 5.1.1(i): the policy is reachable before an account exists. Public pages on the marketing host.
const LEGAL = [
  { path: '/privacy/', label: () => strings.privacyPolicy },
  { path: '/terms/', label: () => strings.termsOfService },
];

export function SignInScreen({ onUseEmail, onUseACode }: {
  onUseEmail: () => void;
  onUseACode: () => void;
}): React.ReactElement {
  const app = useApp();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);

  const attempt = async (open: () => Promise<void>) => {
    setBusy(true);
    setFailed(null);

    try {
      await open();
    } catch (error) {
      setFailed(error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(false);
    }
  };

  return (
    <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
      <View style={styles.top}>
        <Text style={styles.wordmark}>{APP_NAME}</Text>
        <Text style={styles.pitch}>{strings.signInPitch}</Text>
      </View>

      <View style={styles.choices}>
        {failed ? <Text style={[text.small, { color: colour.brickInk }]}>{failed}</Text> : null}

        <Button tone="solid" label={strings.continueWithEmail} onPress={onUseEmail} />

        {/* ⚠️ THE SAME BROWSER DOOR AS APPLE AND GOOGLE, ASKING FOR A DIFFERENT
            CONTROL ON THE PAGE BEHIND IT. `&hint=passkey` makes the sign-in
            page lead with its passkey button, so what a person sees is the
            platform's own Face ID sheet rather than a password form with a
            passkey four controls down. A server that does not know the hint,
            or a browser that cannot do WebAuthn, answers with the ordinary
            page — which is why this button is safe to draw unconditionally
            and why nothing here asks whether a passkey exists. */}
        <Button label={strings.useAPasskey} onPress={() => void attempt(() => app.signInWithPasskey())} />

        <Pressable
          onPress={() => void attempt(() => app.signInWith('apple'))}
          disabled={busy}
          style={({ pressed }) => [styles.apple, styles.providerRow, { opacity: pressed || busy ? 0.7 : 1 }]}
        >
          <AppleIcon color={colour.onAccent} />
          <Text style={[text.body, styles.appleLabel]}>{strings.continueWithApple}</Text>
        </Pressable>

        <Pressable
          onPress={() => void attempt(() => app.signInWith('google'))}
          disabled={busy}
          style={({ pressed }) => [styles.google, styles.providerRow, { opacity: pressed || busy ? 0.75 : 1 }]}
        >
          <GoogleIcon />
          <Text style={[text.body, styles.googleLabel]}>{strings.continueWithGoogle}</Text>
        </Pressable>

        {/* ⚠️ A DOOR OF ITS OWN, NOT A FOLD. Pairing from a code was the one
            option behind "More ways to sign in" — and it is the only one that
            does not need a password, a browser or an account provider: the
            reader is already signed in on a computer, looking at the QR this
            scans. Hiding the shortest path behind a link, under the three
            longest, is the wrong way round. */}
        <Button label={strings.useACode} onPress={onUseACode} />

        <Text style={[text.small, styles.accept]}>{strings.termsAccept}</Text>
      </View>

      <View style={styles.legal}>
        {LEGAL.map(({ path, label }) => (
          <Pressable
            key={path}
            accessibilityRole="link"
            accessibilityLabel={label()}
            onPress={() => void WebBrowser.openBrowserAsync(AUTH_BASE_URL + path)}
            hitSlop={8}
          >
            <Text style={[text.small, styles.legalLink]}>{label()}</Text>
          </Pressable>
        ))}
      </View>
    </ScrollView>
  );
}

const styles = themed(() => ({
  body: { flexGrow: 1, padding: space.xl, justifyContent: 'space-between' },
  top: { paddingTop: space.xxl * 2, gap: space.md },
  wordmark: { fontFamily: font.display, fontSize: 34, lineHeight: 40, color: colour.ink },
  pitch: { fontFamily: font.display, fontSize: 22, lineHeight: 30, color: colour.inkSoft },
  choices: { gap: space.md, paddingBottom: space.xl },
  accept: { textAlign: 'center' },
  legal: { flexDirection: 'row', justifyContent: 'center', gap: space.lg, paddingBottom: space.md },
  legalLink: { textDecorationLine: 'underline' },
  providerRow: { flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: space.sm },
  apple: {
    backgroundColor: colour.ink,
    borderRadius: radius.md,
    paddingVertical: space.md,
  },
  appleLabel: { color: colour.onAccent, fontWeight: '600' },
  google: {
    backgroundColor: colour.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colour.lineStrong,
    paddingVertical: space.md - 2,
  },
  googleLabel: { color: colour.inkSoft, fontWeight: '600' },
}));
