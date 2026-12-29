import { syncStrings } from './generated/sync';
import { choice } from './mine-labels';

/**
 * The Sync page and the Inbox's one-line refusal notice — the phone's own
 * copy that used to live in `strings.ts` (frontend/react handbook: a browser
 * string belongs in `lang/{locale}/app.php`'s `js` group). `SyncScreen.tsx`
 * and `InboxScreen.tsx` read it here, locale-aware, the way they already
 * read `taskDetailLabels`/`tabBarLabels`.
 */
export function syncLabels(locale: string) {
  const t = (key: string): string => syncStrings[locale]?.[key] ?? syncStrings.en[key] ?? key;

  return {
    nothingWaiting: t('mobile_sync_nothing_waiting'),
    lostNotice: (count: number) => choice(t('mobile_sync_lost_notice'), count),
    lostGenericHeadline: t('mobile_sync_lost_generic'),
    preferencesLostHeadline: t('desktop_sync_lost_preferences'),
    lostNamedHeadline: (title: string) => t('mobile_sync_lost_named').replaceAll(':title', title),
    lostUnreachable: t('mobile_sync_lost_unreachable'),
    lostExhausted: t('mobile_sync_lost_exhausted'),
    lostOrphaned: t('mobile_sync_lost_orphaned'),
    lostRefused: t('mobile_sync_lost_refused'),
    pinLostHeadline: (title: string) => t('mobile_sync_pin_lost').replaceAll(':title', title),
    leaveAll: t('mobile_sync_leave_all'),
  };
}
