import { useEffect, useSyncExternalStore } from 'react';
import { PromptDialog } from '../../../../resources/js/ui/app/PromptDialog';
import { answerPrompt, readPendingPrompt, subscribePrompt } from '../../../../resources/js/web/chrome/promptStore';
import { t } from '../../../../resources/js/web/t';
import { workLabels } from '../screens/workLabels';
import { ModalLayer } from '../views/shared';

const TEST_ID = 'piju-prompt';
const field = () => document.querySelector<HTMLInputElement>(`[data-testid="${TEST_ID}-field"]`);

/**
 * The web's prompt (`promptStore.ts`, which publishes `window.TasksPrompt`)
 * drawn on the desktop — `PromptDialogHost.tsx` less Inertia, in the desktop's
 * own `ModalLayer`. Copy link's way out when the clipboard refuses, as
 * `row.ts`'s `handOver()`: the link on screen, selected.
 */
export function PromptSlot() {
  const pending = useSyncExternalStore(subscribePrompt, readPendingPrompt);
  useEffect(() => {
    if (pending === null) return;
    field()?.focus();
    field()?.select();
  }, [pending]);
  if (pending === null) return null;
  return <ModalLayer labels={workLabels()} onCancel={() => answerPrompt(null)}>
    <PromptDialog titleId={`${TEST_ID}-title`} title={pending.title ?? ''} body={[pending.body ?? []].flat()}
      label={pending.label ?? ''} value={pending.value ?? ''} placeholder={pending.placeholder ?? ''} readOnly={!!pending.readonly}
      maxLength={pending.maxlength ?? null} choices={pending.choices ?? null}
      confirmLabel={pending.confirm || t('prompt_go')} cancelLabel={pending.cancel || t('confirm_cancel')} closeLabel={t('close')}
      icon={pending.icon ? <i className={`fas ${pending.icon}`} aria-hidden="true" /> : null}
      onSubmit={(value, choice) => answerPrompt(choice === null ? value : { text: value, choice })}
      onEmpty={() => field()?.focus()}
      onCopy={() => {
        try { field()?.select(); document.execCommand?.('copy'); } catch { /* the link stays on screen */ }
        answerPrompt(pending.value ?? '');
      }}
      onCancel={() => answerPrompt(null)} busy={false} testID={TEST_ID} />
  </ModalLayer>;
}
