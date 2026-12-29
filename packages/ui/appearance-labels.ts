/** Offline projection of the same PHP sentences the web controller supplies. */
import { appearanceStrings } from './generated/appearance';
import { notePostItLabels } from './generated/note-postit';
import { accents, defaultAccent, light, type AccentName, type ThemeName, type TokenName } from './palette';

export function appearanceLabels(locale: string, scheme: ThemeName, appName = 'PiJu') {
  const t = (key: string) => (appearanceStrings[locale]?.[key] ?? key).replaceAll(':app', appName);
  return {
    title: t('appearance'),
    labels: {
      themeHeading: t('appearance_theme'), themeHint: t('appearance_theme_hint'),
      accentHeading: t('appearance_accent'), accentHint: t('appearance_accent_hint'),
      densityHeading: t('appearance_density'), densityHint: t('appearance_density_hint'),
      colourHeading: t('appearance_colour'),
      muteLabel: t('appearance_mute_label'), muteHint: t('appearance_mute_hint'), muteKept: t('appearance_mute_kept'),
      contrastLabel: t('appearance_contrast_label'), contrastHint: t('appearance_contrast_hint'),
      contrastHintDevice: t('appearance_contrast_hint_device'),
      blackLabel: t('appearance_black_label'), blackHint: t('appearance_black_hint'),
      textSizeHeading: t('appearance_text_size'), textSizeHint: t('appearance_text_size_hint'),
      motionHeading: t('appearance_motion'), motionLabel: t('appearance_motion_label'),
      motionHint: t('appearance_motion_hint'), motionOs: t('appearance_motion_os'),
      motionOsDevice: t('appearance_motion_os_device'),
      appIconHeading: t('appearance_app_icon'), appIconHint: t('appearance_app_icon_hint'),
      postitHeading: t('appearance_postit'), postitHint: t('appearance_postit_hint'),
    },
    densities: ['comfortable', 'compact'].map(value => ({ value, label: t(`appearance_density_${value}`) })),
    textSizes: ['small', 'default', 'large', 'larger'].map(value => ({ value, label: t(`appearance_text_size_${value}`) })),
    themes: ['system', 'light', 'dark'].map(value => ({ value, label: t(`appearance_theme_${value}`) })),
    appIcons: ['default', 'mono'].map(value => ({ value, label: t(`appearance_app_icon_${value}`) })),
    // `AppearanceSettingsController::show()`'s own list: each paper's light bar, yellow the default.
    postits: (['yellow', 'pink', 'blue', 'green', 'orange', 'lilac'] as const).map(value => {
      const names = (notePostItLabels[locale as keyof typeof notePostItLabels] ?? notePostItLabels.en) as Record<string, string>;
      return {
        value,
        label: names[`colour${value[0].toUpperCase()}${value.slice(1)}`] + (value === 'yellow' ? ` · ${t('appearance_accent_default')}` : ''),
        hex: light[(value === 'yellow' ? 'note-paper-bar' : `postit-${value}-paper-bar`) as TokenName],
        isDefault: value === 'yellow',
      };
    }),
    accents: (Object.keys(accents) as AccentName[]).map(value => ({
      value,
      label: t(`appearance_accent_${value}`) + (value === defaultAccent ? ` · ${t('appearance_accent_default')}` : ''),
      hex: accents[value][scheme].accent,
      isDefault: value === defaultAccent,
    })),
  };
}
