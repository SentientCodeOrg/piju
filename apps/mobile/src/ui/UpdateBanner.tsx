/**
 * "An update is ready." — a persistent strip, with Restart PiJu and a dismiss,
 * once an OTA update has been downloaded (`useUpdates().isUpdatePending`).
 *
 * ⚠️ ON_LOAD ALONE ONLY CHECKS AT A COLD START (app.json `checkAutomatically`),
 * and a phone can keep the app alive for days. So coming back to the
 * foreground checks too, at most once every {@link CHECK_EVERY_MS}; the
 * download happens here and the strip follows the native state.
 *
 * ⚠️ DRAWN ON THE TABS ONLY (Shell): a reload under an open note or task
 * sheet would throw away the text it has not handed to the queue yet. The
 * queue itself is SQLite and survives the reload.
 *
 * ⚠️ DISMISS HIDES IT UNTIL THE NEXT LAUNCH: the update still applies then.
 */
import React, { useEffect, useRef, useState } from 'react';
import { AppState, Pressable, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import * as Updates from 'expo-updates';
import { mobileLabels } from '@piju/ui/mobile-labels';
import { useApp } from './state';
import { Chrome } from './surface';
import { colour, space, text, themed } from './theme';

// ponytail: a fixed throttle; a server-sent "check now" if releases need to land faster.
export const CHECK_EVERY_MS = 15 * 60_000;

export function UpdateBanner({ style }: { style?: StyleProp<ViewStyle> }): React.ReactElement | null {
  const words = mobileLabels(useApp().locale);
  const { isUpdatePending } = Updates.useUpdates();
  const [dismissed, setDismissed] = useState(false);
  const checkedAt = useRef(Date.now()); // the launch's own ON_LOAD check

  useEffect(() => {
    if (!Updates.isEnabled) return undefined;
    const sub = AppState.addEventListener('change', (state) => {
      if (state !== 'active' || Date.now() - checkedAt.current < CHECK_EVERY_MS) return;
      checkedAt.current = Date.now();
      void Updates.checkForUpdateAsync()
        .then((found) => (found.isAvailable ? Updates.fetchUpdateAsync() : undefined))
        .catch(() => {}); // offline, or the server is down: the next foreground asks again
    });
    return () => sub.remove();
  }, []);

  if (!isUpdatePending || dismissed) return null;

  return (
    <Chrome style={style} shape="rounded" tint={colour.ink} isInteractive={false}>
      <View testID="update-banner" accessibilityLiveRegion="polite" style={styles.box}>
        <Text style={[text.body, styles.line]}>{words.updateReady}</Text>
        <View style={styles.actions}>
          <Pressable accessibilityRole="button" onPress={() => void Updates.reloadAsync().catch(() => {})}>
            <Text style={[text.body, styles.act]}>{words.restartApp}</Text>
          </Pressable>
          <Pressable accessibilityRole="button" accessibilityLabel={words.invitationDismiss} onPress={() => setDismissed(true)}>
            <Text style={[text.body, styles.line]}>✕</Text>
          </Pressable>
        </View>
      </View>
    </Chrome>
  );
}

const styles = themed(() => ({
  box: { paddingHorizontal: space.lg, paddingVertical: space.md, gap: space.sm },
  line: { color: colour.paper },
  actions: { flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', gap: space.lg },
  act: { color: colour.accentTint, fontWeight: '600' },
}));
