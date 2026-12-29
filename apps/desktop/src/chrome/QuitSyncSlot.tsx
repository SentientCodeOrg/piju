import { useSyncExternalStore } from 'react';
import { Text, View } from '@piju/ui';
import { useTokens } from '@piju/ui/tokens';
import { t } from '../../../../resources/js/web/t';
import { workLabels } from '../screens/workLabels';
import { Button, ModalLayer } from '../views/shared';
import { pressQuitNow, readQuitSync, subscribeQuitSync } from './quitSyncStore';

/**
 * The quit-wait modal — `platform/quitSync.ts`'s own words, drawn in
 * `ModalLayer` (`ConfirmSlot.tsx`/`PromptSlot.tsx`'s own host: the portal, the
 * backdrop, Escape). Escape and the backdrop are no-ops here rather than
 * `askConfirm`'s "answer false": there is nothing to cancel back to — quitting
 * is already under way — so the safe default is to keep waiting, exactly as
 * pressing neither button would. Only "Quit now" ends the wait early.
 */
export function QuitSyncSlot() {
  const pending = useSyncExternalStore(subscribeQuitSync, readQuitSync);
  const tokens = useTokens();
  if (pending === null) return null;
  const body = pending.stuck ? t('desktop_quit_sync_stuck') : t('desktop_quit_sync_waiting', { count: pending.remaining });
  return <ModalLayer labels={workLabels()} onCancel={() => undefined}>
    <View testID="desktop-quit-sync" style={{ gap: 16, padding: 20, backgroundColor: tokens.surface, borderRadius: 12 }}>
      <Text role="heading" style={{ fontFamily: tokens['font-sans'], fontSize: 17, lineHeight: 24, fontWeight: '700', color: tokens.ink }}>
        {body}
      </Text>
      <View style={{ flexDirection: 'row', justifyContent: 'flex-end' }}>
        <Button label={t('desktop_quit_now')} onPress={pressQuitNow}>{t('desktop_quit_now')}</Button>
      </View>
    </View>
  </ModalLayer>;
}
