/**
 * `react-native-keyboard-controller` off-native: its entry imports the native
 * module and Reanimated's worklets, neither of which loads under vitest. The
 * alias in `vitest.config.ts` points here — the provider passes through, the
 * avoiding view is a plain `View` (from `react-native`, so a test's own
 * `vi.mock('react-native')` still reaches it).
 */
import React, { useEffect, useState } from 'react';
import { Keyboard, View, type ViewProps } from 'react-native';

export function KeyboardProvider({ children }: { children: React.ReactNode }): React.ReactElement {
  return <>{children}</>;
}

export function KeyboardAvoidingView({ behavior: _behavior, automaticOffset: _offset, ...props }: ViewProps & { behavior?: string; automaticOffset?: boolean }): React.ReactElement {
  return <View {...props} />;
}

/** Follows RN's own (test-mocked) keyboard events, so a test driving those drives this too. */
export function useKeyboardState<T>(selector: (state: { isVisible: boolean; height: number }) => T): T {
  const [state, setState] = useState({ isVisible: false, height: 0 });

  useEffect(() => {
    const show = Keyboard.addListener('keyboardWillShow', (event) => setState({ isVisible: true, height: event.endCoordinates.height }));
    const hide = Keyboard.addListener('keyboardWillHide', () => setState({ isVisible: false, height: 0 }));

    return () => { show.remove(); hide.remove(); };
  }, []);

  return selector(state);
}
