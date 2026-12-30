import { Alert } from 'react-native';
import { mintIdempotencyKey } from '@piju/core/wire/batch';
import { OnlineError, post } from '@piju/core/wire/online';
import type { Transport } from '@piju/core/wire/types';
import { taskDetailStrings } from '@piju/ui/generated/task-detail';
import { deviceRandomBytes } from './platform';
import { APP_NAME, nativeLocale } from './strings';

/** The web's own words (`js.report*`), in the language the phone speaks now. */
export function reportWords() {
  const t = (key: string): string => (taskDetailStrings[nativeLocale()]?.[key] ?? key).replaceAll(':app', APP_NAME);
  return {
    report: t('report'), title: t('report_title'), body: t('report_body'), toAdmins: t('report_to_admins'), toTeam: t('report_to_team'),
    sentAdmins: t('report_sent_admins'), sentTeam: t('report_sent_team'), failed: t('report_failed'), cancel: t('confirm_cancel'),
  };
}

/**
 * "Report" on somebody's comment or note, as `web/reportContent.ts` asks it. The server reads the text
 * itself and has the last word on who receives it (`App\Services\ContentReports`), so what is said
 * afterwards is its answer.
 */
export function reportContent(transport: Transport | null, tenantId: number, what: { kind: 'comment' | 'note'; id: number }): void {
  const words = reportWords();
  const send = async (to: 'admins' | 'team'): Promise<void> => {
    try {
      if (!transport) throw new Error('offline');
      const answer = await post(transport, tenantId, 'content-reports', { ...what, to }, mintIdempotencyKey(deviceRandomBytes));
      Alert.alert(answer.to === 'admins' ? words.sentAdmins : words.sentTeam);
    } catch (error) {
      const said = error instanceof OnlineError ? (error.body as { error?: unknown } | null)?.error : null;
      Alert.alert(typeof said === 'string' && said !== '' ? said : words.failed);
    }
  };

  // Android draws three buttons at most, and these are three.
  Alert.alert(words.title, words.body, [
    { text: words.cancel, style: 'cancel' },
    { text: words.toTeam, onPress: () => void send('team') },
    { text: words.toAdmins, onPress: () => void send('admins') },
  ]);
}
