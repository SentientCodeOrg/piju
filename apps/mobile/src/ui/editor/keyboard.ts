import { useEffect, useState } from 'react';
import { Keyboard, Platform } from 'react-native';

/**
 * Whether the keyboard is up. iOS says so before it moves (`Will`), Android
 * only after (`Did`). The drawer's bottom bar, the full-page editor's bar and
 * `RichEditorView`'s focus retry all read this one hook.
 */
export function useKeyboardShown(): boolean {
  // A bar mounted while the keyboard is already up (the note's, which appears
  // with it) must not wait for a show event that has already fired.
  const [shown, setShown] = useState(() => Keyboard.isVisible?.() ?? false);

  useEffect(() => {
    const ios = Platform.OS === 'ios';
    const show = Keyboard.addListener(ios ? 'keyboardWillShow' : 'keyboardDidShow', () => setShown(true));
    const hide = Keyboard.addListener(ios ? 'keyboardWillHide' : 'keyboardDidHide', () => setShown(false));

    return () => { show.remove(); hide.remove(); };
  }, []);

  return shown;
}
