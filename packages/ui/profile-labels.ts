import { profileStrings } from './generated/profile';

export function profileLabels(locale: string) {
  const t = (key: string): string => profileStrings[locale]?.[key] ?? key;
  return {
    identity: {
      name: t('full_name'), username: t('username'), usernameHint: t('username_hint'),
      usernameChange: t('username_change'), usernameNone: t('username_none'),
    },
    // ⚠️ NO `default` LABEL ANY MORE. `shared_profile_default` said "Follow the
    // product", which was the only reader of this key and which the phone no
    // longer offers: a handset follows the handset. The web's own blank option
    // is a Tier B prop with words of its own and is untouched by this.
    aiConsent: { title: t('ai_consent'), on: t('ai_consent_on'), off: t('ai_consent_off'), withdraw: t('ai_consent_withdraw') },
    language: t('language'), languageHint: t('shared_profile_language_hint'),
    timezone: t('timezone'), useThisPhone: t('shared_profile_use_phone'),
    region: {
      weekStart: t('week_start'), weekStartHint: t('week_start_hint'),
      weekStartMonday: t('week_start_monday'), weekStartSunday: t('week_start_sunday'), weekStartSaturday: t('week_start_saturday'),
      timeFormat: t('time_format'), timeFormatHint: t('time_format_hint'),
      timeFormatAuto: t('time_format_auto'), timeFormat24h: t('time_format_24h'), timeFormat12h: t('time_format_12h'),
    },
  };
}
