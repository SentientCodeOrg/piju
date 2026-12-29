/**
 * Changing the password, or the address, from the phone.
 *
 * ⚠️ THE CURRENT PASSWORD IS ON THIS SHEET AND THAT IS THE WHOLE DESIGN. Both
 * acts were refused by this API on the grounds that a device token is a
 * standing credential in a keychain — true, and only half the story: the token
 * is what a stolen handset has, and the password is what it does not. Asking
 * for it puts knowledge back in the path, which is exactly what a browser
 * session and a second factor were doing on the web.
 *
 * ⚠️ AND THE PASSWORD FIELD SAYS WHAT PRESSING IT COSTS. Every other paired
 * device and every browser session goes — that is the server's rule and the
 * reason to have the control at all — so it is written above the button rather
 * than discovered afterwards by somebody wondering why their tablet asked to be
 * paired again.
 *
 * ⚠️ ONE SHEET FOR TWO ACTS, BECAUSE THEY ARE THE SAME SHAPE. A current
 * password, one new value, one refusal line. Two components would be two places
 * to get the 422 handling right.
 *
 * ⚠️ AND THE CURRENT PASSWORD IS ALWAYS ASKED FOR. The first version left the
 * field out for an account that had none yet, so that somebody who arrived over
 * Google could SET one from here — which let the token alone mint a password,
 * and the address one tap below made that the whole account. The server now
 * refuses such an account, and the profile page opens the web for it instead
 * of this sheet; so by the time this is on screen there IS a password to type.
 */

import React, { useRef, useState } from 'react';
import { Text, TextInput, View } from 'react-native';

import { Button } from '../parts';
import { GlassButton } from './SheetHeader';
import { colour, radius, space, text, themed } from '../theme';
import { strings } from '../strings';
import { useApp } from '../state';
import { ProfileError, changeEmail, changePassword } from '@piju/core/wire/profile';
import { mintIdempotencyKey } from '@piju/core/wire/batch';
import { deviceRandomBytes } from '../platform';
import { useSheetRoute } from './host';

export interface CredentialSheetProps {
  what: 'password' | 'email';
  /** The address as it stands, so the field opens on it rather than empty. */
  email: string;
  onClose: () => void;
  onDone: () => void;
}

/** No `Modal` of its own (D20, D23): S1's `formSheet` route draws the sheet chrome, and resizes for the keyboard on its own. */
export function CredentialSheet({ what, email, onClose, onDone, hold = (work) => work() }: CredentialSheetProps & {
  /** Blocks the route's removal while the save is in flight (host.ts). */
  hold?: (work: () => Promise<void>) => Promise<void>;
}): React.ReactElement {
  const app = useApp();
  const [saving, setSaving] = useState(false);
  const [trouble, setTrouble] = useState<string | null>(null);
  const current = useRef('');
  const wanted = useRef(what === 'email' ? email : '');

  const title = what === 'password' ? strings.passwordChange : strings.emailChange;

  const save = async () => {
    if (!app.transport) {
      return;
    }

    setSaving(true);
    setTrouble(null);

    try {
      const key = mintIdempotencyKey(deviceRandomBytes);

      if (what === 'password') {
        await changePassword(app.transport, { current: current.current, password: wanted.current, key });
      } else {
        await changeEmail(app.transport, { current: current.current, email: wanted.current.trim(), key });
      }

      app.touch();
      onDone();
    } catch (error) {
      setTrouble(error instanceof ProfileError ? error.message : strings.profileFailed);
    } finally {
      setSaving(false);
    }
  };

  return (
        <View style={styles.sheet}>
          <View style={styles.head}>
            <Text style={text.heading}>{title}</Text>
            {/* ⚠️ IGNORED WHILE SAVING, like When's ✕: the change may already have landed. */}
            <GlassButton glyph="close" color={colour.faint} label={strings.cancel} onPress={onClose} disabled={saving} />
          </View>

          <Text style={[text.label, styles.field]}>{strings.passwordCurrent}</Text>
          <TextInput
            onChangeText={(value) => {
              current.current = value;
            }}
            style={[text.body, styles.input]}
            secureTextEntry
            autoCapitalize="none"
            autoCorrect={false}
            textContentType="password"
          />

          <Text style={[text.label, styles.field]}>
            {what === 'password' ? strings.passwordNew : strings.emailNew}
          </Text>
          <TextInput
            defaultValue={what === 'email' ? email : ''}
            onChangeText={(value) => {
              wanted.current = value;
            }}
            style={[text.body, styles.input]}
            secureTextEntry={what === 'password'}
            autoCapitalize="none"
            autoCorrect={false}
            keyboardType={what === 'email' ? 'email-address' : 'default'}
            textContentType={what === 'password' ? 'newPassword' : 'emailAddress'}
          />

          <Text style={[text.small, styles.hint]}>
            {what === 'password' ? strings.passwordRules : strings.emailHint}
          </Text>

          {trouble ? <Text style={[text.small, styles.trouble]}>{trouble}</Text> : null}

          <View style={styles.act}>
            <Button
              tone="solid"
              label={saving ? strings.saving : strings.save}
              onPress={() => void hold(save)}
            />
          </View>
        </View>
  );
}

/** The root-stack route (D20: `formSheet`, `fitToContents`, the keyboard). */
export function CredentialSheetRoute(): React.ReactElement | null {
  const { props, settle, hold } = useSheetRoute<CredentialSheetProps>();

  if (!props) return null;

  return (
    <CredentialSheet
      {...props}
      hold={hold}
      onDone={() => settle(props.onDone)}
      onClose={() => settle(props.onClose)}
    />
  );
}

const styles = themed(() => ({
  // ⚠️ NO KEYBOARD AVOIDING AND NO `flex: 1`: iOS lifts a formSheet for the
  // keyboard itself, and a full-height box would defeat `fitToContents`.
  sheet: {
    backgroundColor: colour.surface,
    paddingTop: space.lg,
    paddingBottom: space.xxl,
  },
  head: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: space.lg,
    paddingBottom: space.md,
  },
  field: { paddingHorizontal: space.lg, paddingTop: space.md },
  input: {
    marginHorizontal: space.lg,
    marginTop: space.xs,
    paddingVertical: space.md - 2,
    paddingHorizontal: space.md,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colour.lineStrong,
    backgroundColor: colour.surface,
  },
  hint: { paddingHorizontal: space.lg, paddingTop: space.md },
  trouble: { paddingHorizontal: space.lg, paddingTop: space.md, color: colour.brickInk },
  act: { padding: space.lg },
}));
