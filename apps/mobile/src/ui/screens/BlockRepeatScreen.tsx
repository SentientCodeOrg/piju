/**
 * Repeat a time block — the shared `BlockRepeatDialog`, hosted as a screen.
 *
 * ⚠️ `resources/js/web/chrome/blockRepeatStore.ts` IS THE REFERENCE (the draft
 * moves, `refusalOf` before any request), `useBlockMenu.tsx`'s `saveRepeat` the
 * write: an existing rule POSTs `block-recurrences/{id}/update`, a new one
 * `blocks/{id}/repeat`, both with the same four keys (`payloadOf`).
 *
 * ⚠️ ONLINE ONLY, NO QUEUE — the server materialises the series, so this posts
 * and the caller syncs (`onDone`). A 422's own `error` is shown in place.
 *
 * "Until" is a row opening `whenSheet` `dateOnly`; the dialog's own head and
 * Cancel are off (`bare`) because the stack's native head carries ✕.
 */

import React, { useMemo, useState } from 'react';
import { Pressable, ScrollView, Text } from 'react-native';

import { BlockRepeatDialog } from '@piju/ui/components/app/BlockRepeatDialog';
import type { BlockRepeatDraft, BlockRepeatLabels } from '@piju/ui/components/app/blockRepeatSpec';
import {
  FREQUENCIES, draftFrom, isFrequency, payloadOf, refusalOf, weekdayName, weekdaysToggle,
} from '@piju/ui/components/app/blockRepeatDraft';
import { planCloseT } from '@piju/ui/plan-close-labels';
import { taskDetailLabels } from '@piju/ui/task-detail-labels';
import { OnlineError, post } from '@piju/core/wire/online';
import { mintIdempotencyKey } from '@piju/core/wire/batch';
import { datedDay } from '@piju/core/when/format';

import { SharedTokens } from '../SharedTokens';
import { deviceRandomBytes } from '../platform';
import { colour, radius, space, text, themed } from '../theme';
import { useApp } from '../state';
import { useSheet } from '../sheets/host';
import type { WhenSheetProps } from '../sheets/WhenSheet';
import { Unavailable, planGlyph, useFootPad } from './PlanCloseScreen';

/** `FeedBlockMeta['recurrence']`: the rule a block already repeats by. */
export type BlockRepeatRule = { id: number; frequency: string; interval: number; weekdays: string | null; ends_on: string | null };

export function BlockRepeatScreen({ block, rule, labels, onDone }: {
  block: { id: number };
  /** The block's existing rule, or `null` for a new repeat. */
  rule: BlockRepeatRule | null;
  labels: BlockRepeatLabels;
  /** After a save lands (the caller syncs and closes) or on cancel with `saved` false. */
  onDone: (saved: boolean) => void;
}): React.ReactElement {
  const app = useApp();
  const t = useMemo(() => planCloseT(app.locale), [app.locale]);
  const transport = app.offline ? null : app.transport;
  const foot = useFootPad();
  const openWhen = useSheet<WhenSheetProps>('whenSheet');
  const [draft, setDraft] = useState<BlockRepeatDraft>(() => draftFrom(rule));
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const weekdayNames = useMemo(() => Array.from({ length: 7 }, (_, i) => weekdayName(i + 1, app.locale)), [app.locale]);
  const edit = (patch: Partial<BlockRepeatDraft>): void => setDraft((was) => ({ ...was, ...patch }));
  const setEnds = (value: string): void => { edit({ ends_on: value }); setError(null); };

  if (transport === null) {
    return (
      <SharedTokens>
        <Unavailable testID="block-repeat-unavailable" line={taskDetailLabels(app.locale).needsConnection} />
      </SharedTokens>
    );
  }

  function save(): void {
    if (busy || transport === null) return;

    const why = refusalOf(draft, app.today);

    if (why !== null) { setError(t(why)); return; }

    setBusy(true);
    setError(null);
    post(transport, null, rule ? `block-recurrences/${rule.id}/update` : `blocks/${block.id}/repeat`,
      { ...payloadOf(draft) }, mintIdempotencyKey(deviceRandomBytes))
      .then(() => { app.touch(); void app.syncNow(); onDone(true); })
      .catch((caught: unknown) => {
        setBusy(false);
        setError(caught instanceof OnlineError ? caught.message : t('save_failed'));
      });
  }

  const pickEnds = (): void => {
    openWhen({
      today: app.today, dateOnly: true,
      value: { due_date: draft.ends_on || null, due_time: null, duration_minutes: null },
      onSet: (schedule) => { if (schedule.due_date !== undefined) setEnds(schedule.due_date ?? ''); },
      onClose: () => {},
    });
  };

  return (
    <SharedTokens>
      <ScrollView style={styles.screen} contentContainerStyle={{ paddingBottom: foot }} keyboardShouldPersistTaps="handled" testID="block-repeat-screen">
        <BlockRepeatDialog
          bare
          titleId="block-repeat-title"
          title={t(rule ? 'time_block_recur_edit_title' : 'time_block_recur_new_title')}
          body={t(rule ? 'time_block_recur_edit_body' : 'time_block_recur_new_body')}
          labels={labels}
          frequencies={FREQUENCIES}
          draft={draft}
          weekdayNames={weekdayNames}
          firstDay={app.first}
          error={error}
          goLabel={t('prompt_go')}
          cancelLabel={t('confirm_cancel')}
          closeLabel={t('close')}
          icon={planGlyph('fas fa-rotate', true)}
          endsOnPicker={(
            <Pressable onPress={pickEnds} disabled={busy} accessibilityRole="button" accessibilityLabel={labels.repeatEndsOn} style={styles.until} testID="block-repeat-until">
              <Text style={draft.ends_on === '' ? styles.untilNever : styles.untilValue}>{draft.ends_on === '' ? labels.repeatEndsNever : datedDay(draft.ends_on, app.today)}</Text>
            </Pressable>
          )}
          onFrequencyChange={(next) => {
            const frequency = isFrequency(next) ? next : 'weekly';

            edit({ frequency, weekdays: frequency === 'weekly' ? draft.weekdays : '' });
          }}
          onIntervalCommit={(typed) => edit({ interval: draftFrom({ frequency: draft.frequency, interval: typed }).interval })}
          onToggleWeekday={(iso) => edit({ weekdays: weekdaysToggle(draft.weekdays, iso) })}
          onEndsCommit={setEnds}
          onSubmit={save}
          onCancel={() => onDone(false)}
          busy={busy}
          testID="block-repeat"
        />
      </ScrollView>
    </SharedTokens>
  );
}

const styles = themed(() => ({
  screen: { flex: 1, backgroundColor: colour.surface },
  until: {
    minHeight: 44, justifyContent: 'center', paddingHorizontal: space.md, borderRadius: radius.md,
    borderWidth: 1, borderColor: colour.line, backgroundColor: colour.surface,
  },
  untilValue: { ...text.body, color: colour.ink },
  untilNever: { ...text.body, color: colour.muted },
}));
