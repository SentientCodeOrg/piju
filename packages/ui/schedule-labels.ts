import { scheduleStrings } from './generated/schedule';
import type {
  SchedulePickerChrome,
  SchedulePickerWords,
} from './components/app/schedule/SchedulePicker';

export function scheduleLabels(locale: string, appName = 'PiJu') {
  const t = (key: string): string => (scheduleStrings[locale]?.[key] ?? key).replaceAll(':app', appName);
  return {
    saving: t('saving'),
    quickToday: t('quick_today'),
    quickTomorrow: t('quick_tomorrow'),
    quickNextWeek: t('quick_next_week'),
    saveFailed: t('schedule_save_failed'),
    invalidTime: t('schedule_invalid_time'),
    invalidDuration: t('schedule_invalid_duration'),
    noReminder: t('reminder_none'),
    useValue: t('schedule_use_value'),
    /** The four sentences `SchedulePickerHost` puts under the buttons. */
    endBeforeStart: t('schedule_end_before_start'),
    endTooSoon: (minutes: number): string =>
      t('schedule_end_too_soon').replaceAll(':minutes', String(minutes)),
    durationCapped: t('schedule_duration_capped'),
    reminderGoneBy: t('reminder_past'),
    timesOnDueDay: t('schedule_times_on_due_day'),
    // R2p: the mobile drawer's own Reminders panel — the clock face field's
    // three ordinary words, off the same generated bundle `ScheduleTimeList`
    // and `schedulePickerChrome()` already read.
    dueTime: t('due_time'),
    noTime: t('schedule_no_time'),
    timeNotUnderstood: t('schedule_time_not_understood'),
    /** The phone's local reminders: the push's own title, the Android channel, WhenSheet's one note. */
    reminderTitle: t('notify_event_reminder'),
    reminderChannel: t('mobile_reminder_channel'),
    reminderNotificationsOff: t('mobile_reminder_notifications_off'),
    reminderOpenSettings: t('mobile_reminder_open_settings'),
    reminderPushOff: t('mobile_reminder_push_off'),
    reminderExactOff: t('mobile_reminder_exact_off'),
    reminderExactAllow: t('mobile_reminder_exact_allow'),
    previousMonth: t('previous_month'),
    thisMonth: t('this_month'),
    nextMonth: t('next_month'),
    /**
     * `September 2026`, in the account's own language.
     *
     * ⚠️ THE ORDER IS A TRANSLATION, NOT A TEMPLATE LITERAL. Spanish writes
     * "septiembre de 2026"; a `${month} ${year}` built here would drop the
     * word and no test would ever say so, because both halves are present.
     * `schedule_month_year` carries the join.
     */
    monthName: (year: number, month: number): string =>
      t('schedule_month_year')
        .replaceAll(':month', t(`schedule_month_${month}`))
        .replaceAll(':year', String(year)),
    /** `Mon`. The calendar's header slices it to two, as the web's does. */
    weekdayName: (iso: number): string => t(`schedule_weekday_${iso}`),
    /**
     * `August`, 1-12. ponytail: the bundle carries no abbreviated month word
     * (the web's own repeat label uses `Intl`'s `short` style for "27 Aug"),
     * so a repeat row here reads "27 August" — the full name, correct in
     * every language, never truncated by a fixed slice a locale might not
     * agree with. Add a `schedule_month_short_N` set if the longer form
     * measurably crowds the row.
     */
    monthNameOnly: (month: number): string => t(`schedule_month_${month}`),
    /** D2 (fix round): the Start row's own label — `schedulePickerChrome()` reads this exact key too, off the identical raw bundle. */
    start: t('start'),
    // The repeat menu's own row labels (mobile web-parity A2, D1) — a host
    // composes `repeatLabel()` over these and `@piju/core/when/recurrence`'s
    // `repeatChoiceOf()`, `picker.ts:861`'s own sentences.
    repeat: t('repeat'),
    repeatNone: t('repeat_none'),
    repeatDaily: t('repeat_daily'),
    repeatWeekdays: t('repeat_weekdays'),
    repeatCustom: t('repeat_custom'),
    repeatWeeklyOn: (day: string): string => t('repeat_weekly_on').replaceAll(':day', day),
    repeatMonthlyOn: (day: number): string => t('repeat_monthly_on').replaceAll(':day', String(day)),
    repeatYearlyOn: (dayMonth: string): string => t('repeat_yearly_on').replaceAll(':day', dayMonth),
    repeatEvery: t('repeat_every'),
    repeatOnDays: t('repeat_on_days'),
    repeatMode: t('repeat_mode'),
    repeatOnSchedule: t('repeat_on_schedule'),
    repeatAfterCompletion: t('repeat_after_completion'),
    repeatEndsNever: t('repeat_ends_never'),
    repeatEndsOn: t('repeat_ends_on'),
    repeatMaxOccurrences: t('repeat_max_occurrences'),
  };
}

/**
 * `App\Services\ScheduleChrome::for()`, for a client that cannot ask a server.
 *
 * ⚠️ THE SAME 26 KEYS, READ RATHER THAN RE-WORDED. The web builds this bundle
 * on the server out of the ROOT `app.*` group; the projection carries copies of
 * those exact strings in the `js` group, held against the originals by
 * `TranslationsAgreeTest`. A host inventing its own English here is the third
 * dictionary batch 4 already refused.
 *
 * ⚠️ `zone` IS THE CALLER'S, AND ON AN OFFLINE CLIENT IT IS THE DEVICE'S.
 * `ScheduleChrome`'s own note warns a BROWSER off naming the device's zone,
 * because the web has `users.timezone` and the sentence exists to distinguish
 * the two. A client with no signal has only one answer — the same one its
 * `today` already comes from (`@piju/core/when/clock`'s "the one place in the
 * client that asks") — so naming it is honest rather than a guess.
 *
 * @param allDayHour `TaskSettings::allDayHour()`, never assumed by the panel.
 */
export function schedulePickerChrome(
  locale: string,
  zone: string,
  allDayHour: number
): SchedulePickerChrome {
  const t = (key: string): string => scheduleStrings[locale]?.[key] ?? key;

  return {
    allDayHour,
    labels: {
      due: t('due'),
      start: t('start'),
      end: t('schedule_end'),
      dueTime: t('due_time'),
      zoneNote: t('schedule_zone_note').replaceAll(':zone', zone),
      allDay: t('all_day'),
      tabDate: t('schedule_tab_date'),
      tabDuration: t('schedule_tab_duration'),
      quickToday: t('quick_today'),
      quickTomorrow: t('quick_tomorrow'),
      quickNextWeek: t('quick_next_week'),
      quickTonight: t('quick_tonight'),
      previousMonth: t('previous_month'),
      thisMonth: t('this_month'),
      nextMonth: t('next_month'),
      reminder: t('schedule_reminder'),
      clear: t('schedule_clear'),
      ok: t('schedule_ok'),
      repeat: t('repeat'),
      repeatEvery: t('repeat_every'),
      repeatOnDays: t('repeat_on_days'),
      repeatMode: t('repeat_mode'),
      repeatOnSchedule: t('repeat_on_schedule'),
      repeatAfterCompletion: t('repeat_after_completion'),
      repeatEndsNever: t('repeat_ends_never'),
      repeatEndsOn: t('repeat_ends_on'),
      repeatMaxOccurrences: t('repeat_max_occurrences'),
    },
  };
}

/**
 * `ReminderList`'s `nameFor` — the seven offsets said in the product's own
 * words, which is what that prop's docblock asks Tier B for.
 *
 * ⚠️ NOT `core/when/format.ts`'s `reminderLabel()`. That one is English-only
 * and says "5 minutes before" where `lang/{locale}/app.php` says "5 minutes
 * early"; beside `schedule_reminder` and `reminder_none`, which DO come from
 * `lang/`, six of the seven rows would be saying something the product does
 * not say.
 *
 * ⚠️ AND THE LAST BRANCH DOES NOT SWALLOW AN UNKNOWN NUMBER.
 * `TaskReminder::OFFSETS` is what the requests validate against, so nothing
 * else can be stored today — but a chain whose tail absorbs every other value
 * would one day mislabel an eighth offset rather than showing it.
 */
export function reminderNames(locale: string): (offset: number | null) => string {
  const t = (key: string): string => scheduleStrings[locale]?.[key] ?? key;
  const said: Record<number, string> = {
    0: t('reminder_on_time'),
    5: t('reminder_5_min'),
    30: t('reminder_30_min'),
    60: t('reminder_1_hour'),
    1440: t('reminder_1_day'),
    2880: t('reminder_2_days'),
    10080: t('reminder_1_week'),
  };

  return (offset) => (offset === null ? t('reminder_none') : said[offset] ?? String(offset));
}

/** The panel's three composed sentences — the `js` group's own business. */
export function schedulePickerWords(locale: string): SchedulePickerWords {
  const t = (key: string): string => scheduleStrings[locale]?.[key] ?? key;

  return {
    noTime: t('schedule_no_time'),
    timeNotUnderstood: t('schedule_time_not_understood'),
    repeatCustom: t('repeat_custom'),
  };
}
