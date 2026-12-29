/**
 * The appearance tab's Tier B container — shared by the dialog's pane and by
 * `resources/js/web/screens/Account/Appearance.tsx`'s full page. Holds the
 * form (`useSettingsForm`), a second one for Reset, the live preview
 * (`../appearancePreview`) and the highlight this tab reads from the dialog's
 * own open state.
 *
 * ⚠️ THE SHELL ANSWER IS WHAT EVERY OTHER SCREEN WEARS — do not change what
 * `AppearanceSettingsController::shellAnswer()` sends or how it is read here.
 * `answer.shell` is already `{theme, accent}` in the exact attribute-ready
 * shape `commit()` takes (`string | null` — see `appearancePreview.ts`), so
 * neither save path below converts anything; only the live `onChange` path
 * does, because that one only has the reader's raw, unsaved choice.
 *
 * ⚠️ `chosen` IS LOCAL STATE, NOT A PROP READ ON EVERY RENDER. Nothing in
 * step 0 re-fetches a tab's props after a write (`Dialog.tsx`'s own
 * `handleAnswer` only calls `applyAnswer` — no refetch), unlike the vanilla
 * modal `appearance-preview.js`'s own docblock describes ("after a save the
 * modal re-fetches the panel"). Without local state the Reset button would
 * stay hidden until the dialog was closed and reopened after a reader's very
 * first save, and would stay drawn after a reset until the same round trip —
 * both wrong on a screen whose whole point is a repaint with no reload.
 *
 * ⚠️ RESET REWRITES THE MAIN FORM'S OWN FIELDS TO THE PRODUCT'S DEFAULTS,
 * because the reset route's answer carries only the shell attributes, not the
 * five raw values — `AppearancePreference::normalize(null)`'s own shape is
 * what `DEFAULTS` below mirrors. `preview()` is called with those same
 * defaults right after, so the page repaints at once; the reset route's own
 * shell answer would produce the identical `{theme: null, accent: null}`,
 * but reaching for the raw defaults here is simpler than branching on
 * whether `answer.shell` is present.
 */

import React, { useEffect, useState } from 'react';

import {
  AppearanceView,
  type AppearanceAccentOption,
  type AppearanceLabels,
  type AppearanceValues,
} from '../../../ui/settings/AppearanceView';
import type { ChoiceOption } from '../../../ui/system/Choice';
import { commit, preview, toAttributes } from '../appearancePreview';
import { useSettingsOpen } from '../open';
import { useSettingsForm, type SettingsAnswer } from '../useSettingsForm';

import type { SettingsTabContainerProps } from './index';

const TAB = 'account-appearance';

/**
 * `AppearancePreference::normalize(null)`'s own shape, minus `accent` —
 * which has no fixed literal, since it is `config('theme.default_accent')`
 * and travels as `data.defaultAccent` instead. See the file's own docblock.
 */
const DEFAULTS: Omit<AppearanceValues, 'accent'> = {
  theme: 'system',
  density: 'comfortable',
  mute_colours: false,
  reduce_motion: false,
  high_contrast: false,
  postit_colour: 'yellow',
  text_size: 'default',
  pure_black: false,
};

export interface AppearanceTabProps {
  values: AppearanceValues;
  chosen: boolean;
  defaultAccent: string;
  themes: ChoiceOption[];
  accents: AppearanceAccentOption[];
  postits: AppearanceAccentOption[];
  densities: ChoiceOption[];
  textSizes: ChoiceOption[];
  labels: AppearanceLabels;
}

function asAppearanceTabProps(value: unknown): AppearanceTabProps {
  return value as AppearanceTabProps;
}

function shellAttributes(
  answer: SettingsAnswer
): { theme: string | null; accent: string | null; contrast: string | null; textSize: string | null; black: boolean } | null {
  if (answer.shell === undefined) return null;

  return {
    theme: (answer.shell.theme as string | null) ?? null,
    accent: (answer.shell.accent as string | null) ?? null,
    contrast: (answer.shell.contrast as string | null) ?? null,
    textSize: (answer.shell.textSize as string | null) ?? null,
    black: answer.shell.black === true,
  };
}

export default function Appearance(containerProps: SettingsTabContainerProps): React.ReactElement {
  const data = asAppearanceTabProps(containerProps.props);
  const open = useSettingsOpen();

  const [chosen, setChosen] = useState(data.chosen);

  // ⚠️ ONCE, ON MOUNT — the document already carries the SAVED answer (the
  // layout composer wrote it before this component existed), so this is not
  // a repaint, only the baseline `restore()` puts back if nothing changes.
  useEffect(() => {
    commit(
      toAttributes(
        data.values.theme,
        data.values.accent,
        data.defaultAccent,
        data.values.high_contrast,
        data.values.text_size,
        data.values.pure_black
      )
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const form = useSettingsForm<AppearanceValues>({
    tab: TAB,
    initial: data.values,
    action: '/account/appearance',
    onAnswer: (answer) => {
      if (answer.ok) {
        setChosen(true);

        const attrs = shellAttributes(answer);

        if (attrs !== null) commit(attrs);
      }

      containerProps.onAnswer(answer);
    },
  });

  const resetForm = useSettingsForm<Record<string, never>>({
    tab: `${TAB}-reset`,
    initial: {},
    action: '/account/appearance/reset',
    onAnswer: (answer) => {
      if (answer.ok) {
        setChosen(false);

        (Object.keys(DEFAULTS) as Array<keyof typeof DEFAULTS>).forEach((key) => {
          form.setData(key, DEFAULTS[key]);
        });
        form.setData('accent', data.defaultAccent);

        commit({ theme: null, accent: null, contrast: null, textSize: null, black: false });
        preview(
          DEFAULTS.theme,
          data.defaultAccent,
          data.defaultAccent,
          DEFAULTS.high_contrast,
          DEFAULTS.text_size,
          DEFAULTS.pure_black
        );
      }

      containerProps.onAnswer(answer);
    },
  });

  const onChange = <K extends keyof AppearanceValues>(field: K, value: AppearanceValues[K]): void => {
    form.setData(field, value);

    if (
      field === 'theme' || field === 'accent' || field === 'high_contrast' ||
      field === 'text_size' || field === 'pure_black'
    ) {
      const nextTheme = field === 'theme' ? (value as string) : form.values.theme;
      const nextAccent = field === 'accent' ? (value as string) : form.values.accent;
      const nextContrast = field === 'high_contrast' ? (value as boolean) : form.values.high_contrast;
      const nextTextSize = field === 'text_size' ? (value as string) : form.values.text_size;
      const nextBlack = field === 'pure_black' ? (value as boolean) : form.values.pure_black;

      preview(nextTheme, nextAccent, data.defaultAccent, nextContrast, nextTextSize, nextBlack);
    }
  };

  const onSave = (): void => {
    void form.submit();
  };

  const onReset = (): void => {
    void resetForm.submit();
  };

  return (
    <AppearanceView
      values={form.values}
      errors={form.errors}
      themes={data.themes}
      accents={data.accents}
      postits={data.postits}
      densities={data.densities}
      textSizes={data.textSizes}
      chosen={chosen}
      labels={data.labels}
      highlight={open.tab === TAB ? open.anchor : undefined}
      onChange={onChange}
      onSave={onSave}
      onReset={chosen ? onReset : undefined}
    />
  );
}
