/**
 * Account › Focus — A2 of `dev-docs/2026-09-24-desktop-settings-and-
 * language.md`: the one settings tab that is a queued command, not a
 * bearer mirror, so it works offline. Ports
 * `apps/mobile/src/ui/screens/FocusSettingsScreen.tsx`, which already hosts
 * the same Tier A `FocusView` over the same queued writers.
 *
 * ⚠️ `saveFocusPreferences`/`resetFocusPreferences` (`@piju/core/actions/
 * write`) QUEUE LOCALLY AND RETURN AT ONCE — no `fetch`, nothing here waits
 * on the network. `focus.preferences`/`focus.reset` are the same commands
 * the sync coordinator already replays online (`TaskCommandRegistry.php`).
 *
 * ⚠️ SELF-FETCHING ON `revision`, `Habits.tsx`'s/`Focus.tsx`'s own reason:
 * `DesktopWork.tsx` hands this only `db`/`revision`; a queued write bumps
 * `revision` (`onChanged`) and this re-reads `storedFocusPrefs(db)` rather
 * than trusting an echo that does not exist for a local queue.
 *
 * ⚠️ VALIDATION IS THE SERVER'S OWN CLAMPS, READ BACK (`FOCUS_CLAMPS`), NOT
 * DUPLICATED — the mobile screen's own rule.
 */

import { useEffect, useState } from 'react';
import type { Db } from '@piju/core/store/db';
import { FOCUS_CLAMPS, resetFocusPreferences, saveFocusPreferences } from '@piju/core/actions/write';
import { storedFocusPrefs, type StoredFocusPrefs } from '@piju/core/store/store';
import { FocusView, type FocusFormValues } from '@piju/ui/components/settings/FocusView';
import { focusLabels } from '@piju/ui/focus-labels';
import { desktopLocale } from '../locale';
import { flash } from '../chrome/FlashHost';

type Field = keyof FocusFormValues;

export function SettingsFocus({ db, revision, onChanged, locked = false }: { db: Db; revision: number; onChanged(): void; locked?: boolean }) {
  const labels = focusLabels(desktopLocale());
  const [prefs, setPrefs] = useState<StoredFocusPrefs | null>(null);
  const [edited, setEdited] = useState<FocusFormValues | null>(null);
  const [errors, setErrors] = useState<Partial<Record<Field, string>>>({});

  useEffect(() => {
    let alive = true;
    void storedFocusPrefs(db).then(found => { if (alive) setPrefs(found); }).catch(() => undefined);
    return () => { alive = false; };
  }, [db, revision]);

  const values: FocusFormValues = edited ?? {
    focus_minutes: String(prefs?.focusMinutes ?? 25),
    break_minutes: String(prefs?.breakMinutes ?? 5),
    log_time: prefs?.logTime ?? false,
  };

  const onChange = <K extends Field>(field: K, value: FocusFormValues[K]): void => {
    setEdited({ ...values, [field]: value });
  };

  const onSave = async (): Promise<void> => {
    if (locked) return;
    // Whole minutes only, the server's `integer` rule — `FocusSettingsScreen.tsx`'s own parse.
    const whole = (raw: string): number => (/^\d+$/.test(raw.trim()) ? Number(raw.trim()) : NaN);
    const focusMinutes = whole(values.focus_minutes);
    const breakMinutes = whole(values.break_minutes);
    const nextErrors: Partial<Record<Field, string>> = {};

    if (!Number.isFinite(focusMinutes) || focusMinutes < FOCUS_CLAMPS.minMinutes || focusMinutes > FOCUS_CLAMPS.maxMinutes) {
      nextErrors.focus_minutes = labels.focusMinutesInvalid
        .replaceAll(':min', String(FOCUS_CLAMPS.minMinutes))
        .replaceAll(':max', String(FOCUS_CLAMPS.maxMinutes));
    }
    if (!Number.isFinite(breakMinutes) || breakMinutes < FOCUS_CLAMPS.minBreak || breakMinutes > FOCUS_CLAMPS.maxBreak) {
      nextErrors.break_minutes = labels.focusBreakInvalid.replaceAll(':max', String(FOCUS_CLAMPS.maxBreak));
    }
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) { flash(labels.focusSettingsFailed, 'danger'); return; }

    try {
      await saveFocusPreferences(db, { focusMinutes, breakMinutes, logTime: values.log_time });
      onChanged();
      flash(labels.focusSettingsSaved, 'success');
    } catch {
      flash(labels.focusSettingsFailed, 'danger');
    }
  };

  const onReset = async (): Promise<void> => {
    if (locked) return;
    try {
      await resetFocusPreferences(db);
      onChanged();
      setEdited(null);
      setErrors({});
      flash(labels.focusSettingsReset, 'success');
    } catch {
      flash(labels.focusSettingsFailed, 'danger');
    }
  };

  const defaultMinutes = prefs?.defaultFocusMinutes ?? 25;
  const note = (prefs?.chosen ? labels.focusChosenNote : labels.focusDefaultNote).replaceAll(':minutes', String(defaultMinutes));
  const icon = (glyph: string) => <i className={glyph} aria-hidden="true" />;

  return <FocusView
    chosen={prefs?.chosen ?? false}
    labels={{
      runHeading: labels.focusSettingsRunHeading,
      focusLabel: labels.focusMinutesLabel,
      focusHint: labels.focusMinutesHint.replaceAll(':min', String(FOCUS_CLAMPS.minMinutes)).replaceAll(':max', String(FOCUS_CLAMPS.maxMinutes)),
      breakLabel: labels.focusBreakLabel,
      breakHint: labels.focusBreakHint.replaceAll(':max', String(FOCUS_CLAMPS.maxBreak)),
      logHeading: labels.focusLogHeading,
      logLabel: labels.focusLogLabel,
      logHint: `${labels.focusLogHint} ${labels.focusLogWarning}`.trim(),
      note,
      save: labels.focusSettingsSave,
      resetButton: labels.focusSettingsResetButton,
    }}
    values={values}
    errors={errors}
    onChange={onChange}
    onSave={() => void onSave()}
    onReset={() => void onReset()}
    disabled={locked}
    saveIcon={icon('fas fa-check')}
    resetIcon={icon('fas fa-rotate-left')}
    testID="desktop-focus-settings"
  />;
}
