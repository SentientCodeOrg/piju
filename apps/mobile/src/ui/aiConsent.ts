/**
 * The phone's "Allow" before the first AI send (App Store 5.1.2(i)): a native
 * Alert, the phone's idiom for a confirm. `@piju/core/wire/aiConsent` calls it
 * when the server answers `ai_consent_required`, stores the yes, and re-sends.
 * Registered once in `state.tsx`; the words are the web's, read at ask time in
 * the language the phone speaks now.
 */

import { Alert } from 'react-native';

import { taskDetailT } from '@piju/ui/task-detail-labels';

import { nativeLocale } from './strings';

/** Resolves true on Allow, false on Not now or a dismissed Alert. */
export function askAiConsent(): Promise<boolean> {
  const t = taskDetailT(nativeLocale());

  return new Promise((resolve) => {
    Alert.alert(t('ai_consent_title'), t('ai_consent_body'), [
      { text: t('ai_consent_decline'), style: 'cancel', onPress: () => resolve(false) },
      { text: t('ai_consent_allow'), onPress: () => resolve(true) },
    ], { cancelable: true, onDismiss: () => resolve(false) });
  });
}
