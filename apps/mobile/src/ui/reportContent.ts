import { Alert } from 'react-native';
import { mintIdempotencyKey } from '@piju/core/wire/batch';
import { post } from '@piju/core/wire/online';
import type { Transport } from '@piju/core/wire/types';
import { deviceRandomBytes } from './platform';
import { strings } from './strings';

/**
 * Tell the product's team about something another person wrote: Google Play's
 * user-generated-content policy asks for this inside the app. It asks first,
 * because the text leaves the workspace. It goes where bug reports go: every
 * superadmin gets a letter, and `/system/bugs` lists it.
 */
export function reportContent(transport: Transport | null, tenantId: number, what: { kind: 'comment' | 'note'; id: number; author?: string | null; text: string }): void {
  const send = async (): Promise<void> => {
    try {
      if (!transport) throw new Error('offline');
      await post(transport, tenantId, 'bug-reports', {
        title: `Reported content: ${what.kind} ${what.id}`,
        // The server refuses more than 5000 characters.
        description: `${what.kind} ${what.id}, workspace ${tenantId}, author: ${what.author ?? 'unknown'}\n\n${what.text}`.slice(0, 5000),
        severity: 'high',
      }, mintIdempotencyKey(deviceRandomBytes));
      Alert.alert(strings.reportSent);
    } catch {
      Alert.alert(strings.reportFailed);
    }
  };

  Alert.alert(strings.reportAsk, strings.reportBody, [
    { text: strings.cancel, style: 'cancel' },
    { text: strings.report, style: 'destructive', onPress: () => void send() },
  ]);
}
