/**
 * Account › Focus, pushed from More — how long a run is, how long the break
 * after it is, and whether a finished run files a time entry.
 *
 * ⚠️ OFFLINE-SAFE, LIKE EVERY OTHER WRITE ON THIS PHONE: `saveFocusPreferences`
 * and `resetFocusPreferences` (`@piju/core/actions/write`) queue locally and
 * return at once — there is no `fetch`, no submit and nothing here waits on
 * the network. Validation is the server's own clamps, `FOCUS_CLAMPS`, read
 * back rather than duplicated.
 *
 * ⚠️ `packages/ui/focus-labels.ts` HANDS BACK RAW TEMPLATES (`:min`, `:max`,
 * `:minutes`), NOT INTERPOLATED STRINGS — unlike `task-detail-labels.ts`'s own
 * functions for a parametrised label. This file does the `.replaceAll` itself
 * rather than growing that module, which Phase 3 (L) owns.
 */

import React, { useEffect, useRef, useState } from 'react';
import { Platform, Pressable, ScrollView, Text, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { ArrowsClockwise } from 'phosphor-react-native';

import { FocusView, type FocusFormValues } from '@piju/ui/components/settings/FocusView';
import { FOCUS_CLAMPS, resetFocusPreferences, saveFocusPreferences } from '@piju/core/actions/write';
import { storedFocusPrefs } from '@piju/core/store/store';
import { focusLabels } from '@piju/ui/focus-labels';

import { SharedTokens } from '../SharedTokens';
import { AppBar, Muted } from '../parts';
import { RAIL_CLEARANCE } from '../surface';
import { colour, space, text, themed } from '../theme';
import { useApp, useView } from '../state';

type Field = keyof FocusFormValues;

export function FocusSettingsScreen(): React.ReactElement {
  const app = useApp();
  const navigation = useNavigation();
  const labels = focusLabels(app.locale);
  const prefs = useView((held) => storedFocusPrefs(held.db));

  const [edited, setEdited] = useState<FocusFormValues | null>(null);
  const [errors, setErrors] = useState<Partial<Record<Field, string>>>({});
  const [status, setStatus] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const values: FocusFormValues = edited ?? {
    focus_minutes: String(prefs?.focusMinutes ?? 25),
    break_minutes: String(prefs?.breakMinutes ?? 5),
    log_time: prefs?.logTime ?? false,
  };

  const onChange = <K extends Field>(field: K, value: FocusFormValues[K]): void => {
    setEdited({ ...values, [field]: value });
    setStatus(null);
  };

  const onSave = async (): Promise<void> => {
    // Whole minutes only, the server's `integer` rule: '' / '12.5' / '1e1' are refused, not coerced.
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

    if (Object.keys(nextErrors).length > 0) {
      setStatus(labels.focusSettingsFailed);

      return;
    }

    setSaving(true);

    try {
      await saveFocusPreferences(app.db, { focusMinutes, breakMinutes, logTime: values.log_time });
    } finally {
      setSaving(false);
    }

    app.touch();
    setEdited(null);
    setStatus(labels.focusSettingsSaved);
  };

  const onReset = async (): Promise<void> => {
    await resetFocusPreferences(app.db);
    app.touch();
    setEdited(null);
    setErrors({});
    setStatus(labels.focusSettingsReset);
  };

  // Save is in the header, where a thumb reaches it; `saveNow` keeps the item pointed at this render's draft.
  const saveNow = useRef(onSave);
  saveNow.current = onSave;
  // ⚠️ PRESSABLE UNTOUCHED: saving the defaults as they stand makes them the reader's choice (`prefs.chosen`).
  const blocked = saving;
  useEffect(() => {
    navigation.setOptions({
      headerRight: () => (
        <Pressable testID="focus-save" accessibilityRole="button" accessibilityState={{ disabled: blocked }}
          disabled={blocked} onPress={() => void saveNow.current()} hitSlop={12}>
          <Text style={[text.body, styles.save, blocked && styles.off]}>{labels.focusSettingsSave}</Text>
        </Pressable>
      ),
      // iOS draws bar items from these, so the text button above shows only when they are cleared.
      unstable_headerRightItems: Platform.OS !== 'ios' ? undefined : () => [{ type: 'button' as const, label: labels.focusSettingsSave, variant: 'done' as const, tintColor: colour.accent, disabled: blocked, onPress: () => void saveNow.current() }],
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [navigation, blocked, app.locale]);

  const defaultMinutes = prefs?.defaultFocusMinutes ?? 25;
  const note = (prefs?.chosen ? labels.focusChosenNote : labels.focusDefaultNote).replaceAll(':minutes', String(defaultMinutes));

  return (
    <ScrollView style={styles.screen} contentInsetAdjustmentBehavior="automatic">
      {/* ⚠️ THE TITLE IS THE NATIVE HEADER'S NOW (D9); only the dateline stays. */}
      <AppBar note={labels.focusSettingsDateline} />

      <View style={styles.content}>
        <Muted>{labels.focusSettingsIntro}</Muted>

        <SharedTokens>
          <FocusView
            chosen={prefs?.chosen ?? false}
            labels={{
              runHeading: labels.focusSettingsRunHeading,
              focusLabel: labels.focusMinutesLabel,
              focusHint: labels.focusMinutesHint
                .replaceAll(':min', String(FOCUS_CLAMPS.minMinutes))
                .replaceAll(':max', String(FOCUS_CLAMPS.maxMinutes)),
              breakLabel: labels.focusBreakLabel,
              breakHint: labels.focusBreakHint.replaceAll(':max', String(FOCUS_CLAMPS.maxBreak)),
              logHeading: labels.focusLogHeading,
              logLabel: labels.focusLogLabel,
              // Joined, as `FocusSettingsController` joins them for its one `hint`.
              logHint: `${labels.focusLogHint} ${labels.focusLogWarning}`.trim(),
              note: status ?? note,
              save: labels.focusSettingsSave,
              resetButton: labels.focusSettingsResetButton,
            }}
            values={values}
            errors={errors}
            onChange={onChange}
            onSave={() => void onSave()}
            onReset={() => void onReset()}
            hideSave
            resetIcon={<ArrowsClockwise size={14} color={colour.ink} />}
            testID="focus-settings-screen"
          />
        </SharedTokens>
      </View>

      <View style={styles.tail} />
    </ScrollView>
  );
}

const styles = themed(() => ({
  screen: { flex: 1, backgroundColor: colour.paper },
  content: { padding: space.lg, gap: space.md },
  tail: { height: RAIL_CLEARANCE },
  save: { color: colour.accentDeep, fontWeight: '600' },
  off: { color: colour.faint },
}));
