/**
 * Google Calendar — connect an account from the phone (D23 (c) of
 * dev-docs/2026-09-23-mobile-web-parity.md).
 *
 * ⚠️ NO TOKEN EVER REACHES THIS PROCESS. The server answers a consent URL whose
 * nonce is bound to this device token; Google sends the browser to the web
 * host's device callback, which never attaches — it bounces to
 * {@link RETURN_URL} with a single-use handoff id (or, when the state was bad
 * or Google refused, a status word). This screen claims the handoff itself,
 * over this same device's token, by posting it to `finish`; that is what
 * actually attaches, and it is only ever this device — the one that asked —
 * that can.
 *
 * The phone draws no Google events yet: they show on the web's My tasks.
 */

import React, { useState } from 'react';
import { ScrollView, View } from 'react-native';
import * as WebBrowser from 'expo-web-browser';

import { surfaceLabels } from '@piju/ui/surface-labels';
import { taskDetailLabels } from '@piju/ui/task-detail-labels';
import { OnlineError, post } from '@piju/core/wire/online';
import { mintIdempotencyKey } from '@piju/core/wire/batch';

import { Button, Muted } from '../parts';
import { deviceRandomBytes } from '../platform';
import { colour, space, themed } from '../theme';
import { useApp } from '../state';

/** The server's `GoogleCalendarDeviceController::RETURN_URL`. */
export const RETURN_URL = 'piju://google-connected';

export function GoogleCalendarScreen(): React.ReactElement {
  const app = useApp();
  const transport = app.offline ? null : app.transport;
  const words = surfaceLabels(app.locale).google;
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);

  const connect = async (): Promise<void> => {
    if (transport === null || busy) return;
    setBusy(true);
    setNote(null);
    try {
      const answer = await post(transport, null, 'account/google-calendar/connect', {}, mintIdempotencyKey(deviceRandomBytes));
      const back = await WebBrowser.openAuthSessionAsync(String(answer.url), RETURN_URL);
      // Dismissed or cancelled: they are back where they started.
      if (back.type !== 'success') return;
      const params = new URLSearchParams(back.url.split('?')[1] ?? '');
      const handoff = params.get('handoff');
      // A handoff means the callback landed cleanly: this device claims it
      // itself, over its own token — see the file header.
      const status = handoff !== null
        ? String((await post(transport, null, 'account/google-calendar/finish', { handoff }, mintIdempotencyKey(deviceRandomBytes))).status)
        : params.get('status');
      setNote(status === 'ok' ? words.connected
        : status === 'full' ? words.full(Number(answer.max))
          : status === 'invalid' ? words.unverified
            : words.failed);
    } catch (error) {
      // A refusal the server worded (the cap, no client) is said as it is.
      const worded = error instanceof OnlineError && typeof (error.body as { error?: unknown } | undefined)?.error === 'string';
      setNote(worded ? (error as OnlineError).message : words.failed);
    } finally {
      setBusy(false);
    }
  };

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.body} contentInsetAdjustmentBehavior="automatic">
      <Muted>{words.dateline}</Muted>
      {transport === null ? <Muted>{taskDetailLabels(app.locale).needsConnection}</Muted> : (
        <View style={styles.act}>
          <Button tone="solid" label={words.connect} onPress={() => void connect()} testID="google-connect" />
        </View>
      )}
      {note !== null ? <Muted>{note}</Muted> : null}
    </ScrollView>
  );
}

const styles = themed(() => ({
  screen: { flex: 1, backgroundColor: colour.paper },
  body: { padding: space.lg, gap: space.md },
  act: { paddingTop: space.sm },
}));
