/**
 * Pairing by code: point the phone at the browser.
 *
 * ⚠️ THE CAMERA FIRST, AND THE PASTE UNDERNEATH IT. The link and the QR carry
 * exactly the same string — `piju://pair?url=…&token=…`, one format read from
 * both ends, which is what keeps the two from drifting — but they are not
 * equally easy: holding a phone up to a screen is one movement, and copying a
 * hundred-character link between two devices is a small ordeal. The link stays
 * because a simulator has no camera, because somebody may have refused the
 * permission, and because a person signing in on the phone's own browser cannot
 * photograph their own screen.
 *
 * ⚠️ AND THE CODE IS A BEARER CREDENTIAL, so nothing here writes it anywhere but
 * the keychain and nothing draws it back on screen after it is accepted.
 */

import React, { useRef, useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { CameraView, useCameraPermissions } from 'expo-camera';

import { Button } from '../parts';
import { Glyph, ICON } from '../icons';
import { colour, radius, space, text, themed } from '../theme';
import { strings } from '../strings';
import { useApp } from '../state';

export function ScanScreen({ onBack }: { onBack: () => void }): React.ReactElement {
  const app = useApp();
  const [permission, ask] = useCameraPermissions();
  const [pasting, setPasting] = useState(false);
  const link = useRef('');
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);

  // ⚠️ ONE READING, NOT EVERY FRAME. A QR in view scans many times a second, and
  // each of those would be a second pairing attempt against a token the first
  // one has already spent.
  const [taken, setTaken] = useState(false);

  const accept = async (raw: string) => {
    setBusy(true);
    setFailed(null);

    try {
      await app.pair(raw.trim());
    } catch (error) {
      setFailed(error instanceof Error ? error.message : strings.pairFailed);
      setTaken(false);
    } finally {
      setBusy(false);
    }
  };

  const header = (
    <View style={styles.head}>
      <Pressable onPress={onBack} hitSlop={12}>
        <Glyph name="back" size={ICON.rail} color={colour.accentDeep} />
      </Pressable>
      <Text style={text.display}>{pasting ? strings.pasteTitle : strings.scanTitle}</Text>
    </View>
  );

  if (pasting) {
    return (
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={styles.screen}>
        <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
          {header}
          <Text style={text.body}>{strings.pasteBlurb}</Text>

          <TextInput
            defaultValue=""
            onChangeText={(next) => { link.current = next; }}
            placeholder="piju://pair?url=…&token=…"
            placeholderTextColor={colour.faint}
            autoCapitalize="none"
            autoCorrect={false}
            multiline
            style={[text.body, styles.field]}
          />

          {failed ? <Text style={[text.small, { color: colour.brickInk }]}>{failed}</Text> : null}

          <Button
            tone="solid"
            label={busy ? strings.pairing : strings.pairAction}
            onPress={() => void accept(link.current)}
          />

          <Pressable onPress={() => setPasting(false)} style={styles.quiet}>
            <Text style={[text.small, { color: colour.accentDeep }]}>{strings.scanInstead}</Text>
          </Pressable>
        </ScrollView>
      </KeyboardAvoidingView>
    );
  }

  return (
    <View style={styles.screen}>
      <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
        {header}
        <Text style={text.body}>{strings.scanBlurb}</Text>

        <View style={styles.viewfinder}>
          {permission?.granted ? (
            <CameraView
              style={StyleSheet.absoluteFill as never}
              facing="back"
              barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
              onBarcodeScanned={({ data }) => {
                if (taken || busy) {
                  return;
                }

                setTaken(true);
                void accept(String(data));
              }}
            />
          ) : (
            <View style={styles.asking}>
              <Text style={[text.small, styles.centred]}>
                {permission?.canAskAgain === false ? strings.scanNoCamera : strings.scanAsking}
              </Text>
              {permission?.canAskAgain === false ? null : (
                <Button label={strings.scanAllow} onPress={() => void ask()} />
              )}
            </View>
          )}
        </View>

        {failed ? <Text style={[text.small, { color: colour.brickInk }]}>{failed}</Text> : null}

        {failed && !taken ? (
          <Button label={strings.scanAgain} onPress={() => setFailed(null)} />
        ) : null}

        <Pressable onPress={() => setPasting(true)} style={styles.quiet}>
          <Text style={[text.small, { color: colour.accentDeep }]}>{strings.pasteInstead}</Text>
        </Pressable>
      </ScrollView>
    </View>
  );
}

const styles = themed(() => ({
  screen: { flex: 1, backgroundColor: colour.paper },
  body: { padding: space.xl, gap: space.md, paddingTop: space.xxl },
  head: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  viewfinder: {
    aspectRatio: 1,
    borderRadius: radius.lg,
    overflow: 'hidden',
    backgroundColor: colour.surface2,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colour.lineStrong,
    alignItems: 'center',
    justifyContent: 'center',
  },
  asking: { padding: space.xl, gap: space.md, alignItems: 'center' },
  centred: { textAlign: 'center' },
  field: {
    minHeight: 90,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colour.lineStrong,
    borderRadius: radius.md,
    backgroundColor: colour.surface,
    padding: space.md,
    textAlignVertical: 'top',
  },
  quiet: { alignItems: 'center', paddingVertical: space.md },
}));
