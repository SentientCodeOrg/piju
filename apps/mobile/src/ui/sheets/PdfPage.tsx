/**
 * A PDF, drawn by whatever this platform has for drawing one.
 *
 * ⚠️ TWO RENDERERS, AND NEITHER IS A CHOICE. iOS gets `WKWebView`, which has
 * rendered PDFs natively for as long as it has existed. Android gets
 * `PdfRenderer` through this app's own module, because Android's WebView has
 * never had a PDF viewer at any Chromium version — Chrome's belongs to Chrome,
 * and a WebView handed a PDF draws a blank page and reports success.
 *
 * ⚠️ THE NATIVE MODULE IS REQUIRED LAZILY, INSIDE A `try`, exactly as the
 * rail's glass is in {@link ../surface}. A dev client that has not been
 * rebuilt since this landed has the JavaScript and not the Kotlin, and this
 * file is loaded by suites that have neither.
 *
 * ⚠️ AND ITS ABSENCE IS ASKED ABOUT DIRECTLY, BECAUSE NOTHING THROWS.
 * `requireNativeViewManager` does not fail on a module that is not in the
 * build: it warns to the console and hands back a component whose only
 * property is a class name that does not exist, which then draws nothing and
 * reports no error. `requireOptionalNativeModule` is the question with a
 * truthful answer, and a `try` alone would have shipped the blank page this
 * whole change exists to remove.
 */

import React from 'react';
import { Platform, type StyleProp, type ViewStyle } from 'react-native';
import { WebView } from 'react-native-webview';

interface NativeProps {
  uri: string;
  style?: StyleProp<ViewStyle>;
  /** Expo delivers a view's event as an object, whose payload here is empty. */
  onFailed?: (event: unknown) => void;
  testID?: string;
}

interface Core {
  requireOptionalNativeModule: (name: string) => unknown;
  requireNativeViewManager: (module: string, view: string) => React.ComponentType<NativeProps>;
}

const MODULE = 'PijuPdfPage';

const native: React.ComponentType<NativeProps> | null = (() => {
  if (Platform.OS !== 'android') {
    return null;
  }

  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const core = require('expo-modules-core') as Core;

    if (core.requireOptionalNativeModule(MODULE) == null) {
      return null;
    }

    return core.requireNativeViewManager(MODULE, `${MODULE}View`);
  } catch {
    return null;
  }
})();

export function PdfPage({ uri, style, onFailed }: {
  /** A `file://` URI — the bytes are already on this device. */
  uri: string;
  style?: StyleProp<ViewStyle>;
  /** Told when this build cannot draw the file after all. */
  onFailed: () => void;
}): React.ReactElement | null {
  const Native = native;
  // An Android build from before the module existed: nothing here can draw it.
  const unbuilt = Platform.OS === 'android' && Native === null;

  React.useEffect(() => {
    if (unbuilt) {
      onFailed();
    }
    // ⚠️ `uri` IS IN HERE BECAUSE THE SHEET IS REUSED. `unbuilt` never changes
    // — it is decided at import — so keying on it alone fires once per mount,
    // and a second file opened without unmounting would be refused silently:
    // no verdict recorded against ITS uri, so nothing drawn and nothing said.
    // `onFailed` is left out on purpose; a new identity re-running this is
    // harmless, but it is not what decides the question.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [unbuilt, uri]);

  if (unbuilt) {
    return null;
  }

  if (Native !== null) {
    // The event object Expo hands back carries nothing this needs to know.
    return <Native uri={uri} style={style} onFailed={() => onFailed()} testID="file-preview-pdf" />;
  }

  // ⚠️ `file://` ONLY. This view never loads a remote page: the bytes are
  // already on this device, fetched with the bearer token, and a whitelist that
  // allowed anything else would make a PDF able to pull the network from
  // inside the app.
  return <WebView
    source={{ uri }}
    originWhitelist={['file://']}
    javaScriptEnabled={false}
    style={style}
    testID="file-preview-pdf"
  />;
}
