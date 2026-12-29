import { StyleSheet } from 'react-native';
/** Metro defines __DEV__; no browser import.meta reaches Hermes. */
declare const __DEV__: boolean;
export function checking(): boolean {
  return typeof __DEV__ === 'undefined' || __DEV__;
}

export const hairlineWidth = StyleSheet.hairlineWidth;
