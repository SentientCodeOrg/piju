import React, { useRef, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { mintIdempotencyKey } from '@piju/core/wire/batch';
import { deviceRandomBytes } from '../platform';
import { resendConfirmation } from '../../session/runtime';
import { strings } from '../strings';
import { useApp } from '../state';
import { colour, space, text } from '../theme';

export function ConfirmEmailScreen(): React.ReactElement {
  const app = useApp();
  const [message, setMessage] = useState('');
  const resendKey = useRef<string | null>(null);
  const sending = useRef(false);
  const [busy, setBusy] = useState(false);
  const resend = async () => {
    if (!app.transport || sending.current) return;
    sending.current = true;
    resendKey.current ??= mintIdempotencyKey(deviceRandomBytes);
    setBusy(true);
    try {
      await resendConfirmation(app.transport, resendKey.current);
      resendKey.current = null;
      setMessage(strings.confirmationSent);
    } catch {
      setMessage(strings.confirmationFailed);
    } finally { sending.current = false; setBusy(false); }
  };
  return <View style={{ padding: space.lg, gap: space.lg }}>
    <Text style={text.display}>{strings.confirmationTitle}</Text>
    <Text style={text.body}>{strings.confirmationBody(app.confirmationEmail ?? '')}</Text>
    {message ? <Text accessibilityLiveRegion="polite" style={text.body}>{message}</Text> : null}
    <Pressable accessibilityRole="button" disabled={busy} onPress={() => void resend()}><Text style={{ ...text.body, color: colour.accentDeep }}>{busy ? strings.confirmationSending : strings.confirmationResend}</Text></Pressable>
    <Pressable accessibilityRole="button" disabled={app.syncing} onPress={() => void app.syncNow()}><Text style={{ ...text.body, color: colour.accentDeep }}>{app.syncing ? strings.confirmationChecking : strings.confirmationCheck}</Text></Pressable>
    <Pressable accessibilityRole="button" onPress={() => void app.unpair()}><Text style={text.body}>{strings.confirmationSignOut}</Text></Pressable>
  </View>;
}
